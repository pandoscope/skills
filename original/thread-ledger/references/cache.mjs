// Titles and states of references, cached in the store (skills#365).
//
// The cache is a file local to the store's clone, and each session's
// part of it a file the store keeps, pushed at every turn's end, which a
// new container restores (skills#459).
//
// `ledger references` writes a reference's title and state when the
// reference first appears, on a cold run in list pages (`lists.mjs`),
// and once per turn refreshes what the cache
// holds as open, with one list request per repository. That list also
// brings every open pull request whose body closes a cached ticket
// (skills#384) or advances one (skills#387). Once per turn, when the
// refresh asked a repository or the list shows an open entry, it also
// lists the open pull requests of every repository the session has
// cloned, with one list request per clone (skills#402, skills#429,
// skills#432). A reference the cache holds as closed or merged is
// never asked for again, nor one the forge answered it cannot find
// (skills#391). The Stop hook reads the cache and asks the forge nothing.
// Header contract: `../ledger.mjs`.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { LedgerError, PR_BODY_REF } from "../core.mjs";

/**
 * The cache's layout. A cache of another version is read as empty.
 *
 * DECISION:SCOPE — an entry written before skills#384 has neither the
 * ticket's opening time nor the tickets its pull request closes, so the
 * refresh could not find the pull requests of a ticket cached before.
 * Such a cache is dropped once and its references read again.
 */
const VERSION = 2;

/** Where the local cache lives in the store's clone. */
export function cacheFile(root) {
  return path.join(root, "cache", "references.json");
}

/** The path, from the store's root, of a session's part of the cache (skills#459). */
export function sessionCachePath(session) {
  return `cache/sessions/${session}.json`;
}

/** What a cache file holds, each part empty where it holds none, or null without a file of this version. */
function readParts(file) {
  if (!fs.existsSync(file)) return null;
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new LedgerError(`cannot read the reference cache ${file}: ${error}`);
  }
  if (data?.version !== VERSION) return null;
  return { refs: data.refs ?? {}, orders: data.orders ?? {}, pulls: data.pulls ?? {}, lists: data.lists ?? {}, turns: data.turns ?? {} };
}

/** An empty cache. */
function emptyParts() {
  return { refs: {}, orders: {}, pulls: {}, lists: {}, turns: {} };
}

/**
 * The cache, or an empty one when the store holds none yet.
 *
 * Where the local cache holds no turns of `session`, as in a new
 * container, the session's part in the store is restored (skills#459).
 * What the local cache already holds, from another session, stays.
 *
 * @param {string} root the store
 * @param {string|null} [session] the conversation's log name; without one, the local cache alone
 * @returns {{refs: object, orders: object, pulls: object, lists: object, turns: object}} `refs` by `owner/repo#n`,
 *   `orders` maps an order's name to its waybill pull request's key,
 *   `pulls` an open pull request's key to its branches and its checks
 *   for the open file's sections (skills#392),
 *   `lists` a repository to when its open pull requests were last listed,
 *   `turns` a session to what its ended turns named (skills#456);
 *   empty when the store holds no cache or one of another version
 * @throws {LedgerError} when a file it reads does not parse
 */
export function readCache(root, session = null) {
  const local = readParts(cacheFile(root)) ?? emptyParts();
  if (!session || local.turns[session]) return local;
  const stored = readParts(path.join(root, sessionCachePath(session)));
  if (!stored) return local;
  return {
    refs: { ...stored.refs, ...local.refs },
    orders: { ...stored.orders, ...local.orders },
    pulls: { ...stored.pulls, ...local.pulls },
    lists: { ...stored.lists, ...local.lists },
    turns: { ...stored.turns, ...local.turns },
  };
}

/**
 * Write the cache back to the store's clone.
 *
 * DECISION:SCOPE — this file stays local to the clone: a `.gitignore`
 * beside it keeps it out of every commit, so two sessions never race on
 * it, an append never sweeps it up, and the clone's tree stays clean
 * for a rebase between two turn ends. `storeSessionCache` writes the
 * part that is committed.
 */
export function writeCache(root, cache) {
  const file = cacheFile(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(path.join(path.dirname(file), ".gitignore"), "*\n");
  fs.writeFileSync(file, `${JSON.stringify({ version: VERSION, ...cache }, null, 2)}\n`);
}

/**
 * The session's part of the local cache, as `storeSessionCache` writes it.
 *
 * Reading is a step of its own, so a caller learns of a cache that does
 * not parse, and of one with nothing to store, before it writes to the
 * store (skills#124).
 *
 * @param {string} root the store
 * @param {string} session the conversation's log name
 * @returns {object|null} the part, or null when the local cache holds no
 *   turns of this session
 * @throws {LedgerError} when the local cache does not parse
 */
export function sessionPart(root, session) {
  const local = readParts(cacheFile(root));
  if (!local?.turns[session]) return null;
  return { version: VERSION, ...local, turns: { [session]: local.turns[session] } };
}

/**
 * Write the session's part of the cache to its own file in the store,
 * `cache/sessions/<session>.json` (skills#459).
 *
 * The Stop hook calls it at the turn's end and pushes the file, so a
 * new container starts with the cache the session had. Closed and
 * merged references stay in it: they no longer change, and reading them
 * again is most of a cold run's cost.
 *
 * DECISION:SCOPE — the part holds this session's turns alone, and every
 * reference of the local cache: an entry does not say which session
 * named it. A cloud session has its clone to itself; sessions that
 * share a clone each store the clone's references, which costs size and
 * changes no list.
 *
 * @param {string} root the store
 * @param {string} session the conversation's log name
 * @param {object|null} [part] what `sessionPart` returned, when the caller read it before
 * @returns {boolean} whether the file was written; false when the local
 *   cache holds no turns of this session, whose stored file then stays
 *   as it is
 * @throws {LedgerError} when the local cache does not parse
 */
export function storeSessionCache(root, session, part = sessionPart(root, session)) {
  if (!part) return false;
  const file = path.join(root, sessionCachePath(session));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(part, null, 2)}\n`);
  return true;
}

/**
 * The forge's answer that the path it was asked names nothing: the
 * reference does not exist, was deleted, or lies in a repository the
 * session cannot read (skills#391).
 */
export class ForgeNotFound extends LedgerError {
  /**
   * @param {string} apiPath the path the forge was asked
   * @param {string} message gh's report
   */
  constructor(apiPath, message) {
    super(message);
    this.apiPath = apiPath;
  }
}

/**
 * The forge's answer that the session's rate limit is reached, primary
 * or secondary (skills#395).
 */
export class ForgeRateLimited extends LedgerError {}

// gh's report of a forge that answered "Not Found" or "Gone".
const NOT_FOUND = /\(HTTP (?:404|410)\)/;

// gh's report of a forge that answered a rate limit: GitHub's 403 says
// "rate limit" in its message, and a 429 is one by its status.
const RATE_LIMITED = /rate limit|\(HTTP 429\)/i;

/**
 * A forge reader through `gh api`.
 *
 * @param {string} base the forge's web base, such as https://github.com
 * @returns {(apiPath: string) => any} reads one API path and returns its JSON
 * @throws {ForgeNotFound} when the forge answers that the path names nothing
 * @throws {ForgeRateLimited} when the forge answers that the rate limit is reached
 * @throws {LedgerError} when gh does not run, fails otherwise, or prints no JSON
 */
export function ghReader(base) {
  const host = new URL(base).host;
  return (apiPath) => {
    const stdout = runGh(host, [], apiPath);
    try {
      return JSON.parse(stdout);
    } catch (error) {
      throw new LedgerError(`gh api --hostname ${host} ${apiPath} did not return JSON: ${error}`);
    }
  };
}

/**
 * A forge writer through `gh api` (skills#435).
 *
 * @param {string} base the forge's web base, such as https://github.com
 * @returns {(method: string, apiPath: string, fields?: string[]) => void}
 *   sends one request with `method` to `apiPath`, each of `fields` as a
 *   `-f key=value` argument
 * @throws {ForgeNotFound} when the forge answers that the path names nothing
 * @throws {ForgeRateLimited} when the forge answers that the rate limit is reached
 * @throws {LedgerError} when gh does not run or fails otherwise
 */
export function ghWriter(base) {
  const host = new URL(base).host;
  return (method, apiPath, fields = []) => {
    runGh(host, ["--method", method, ...fields.flatMap((field) => ["-f", field])], apiPath);
  };
}

/**
 * Run `gh api` against one path, the path last.
 *
 * @param {string} host the forge's host
 * @param {string[]} args the arguments between the host and the path
 * @param {string} apiPath the API path
 * @returns {string} what gh printed
 * @throws {ForgeNotFound|ForgeRateLimited|LedgerError} as `ghReader` says
 */
function runGh(host, args, apiPath) {
  const run = spawnSync("gh", ["api", "--hostname", host, ...args, apiPath], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (run.error) {
    throw new LedgerError(
      `references reads titles and states with \`gh api\`, and gh did not run (${run.error.message}); ` +
        "put gh on PATH, signed in to the forge",
    );
  }
  if (run.status !== 0) {
    const shown = [...args, apiPath].join(" ");
    const message = `gh api --hostname ${host} ${shown} failed (exit ${run.status}): ${run.stderr.trim()}`;
    if (NOT_FOUND.test(run.stderr)) throw new ForgeNotFound(apiPath, message);
    if (RATE_LIMITED.test(run.stderr)) throw new ForgeRateLimited(message);
    throw new LedgerError(message);
  }
  return run.stdout;
}

/**
 * The tickets a pull request's body closes or advances, as keys.
 *
 * A closing keyword says which ticket the pull request builds
 * (skills#376), so `tickets` lists the tickets it closes first, each
 * part in the body's order; the tree places the pull request under the
 * first, and also under every other ticket of `tickets` it shows: in
 * full under one it closes (skills#384), in a short form under one it
 * only advances (skills#387).
 *
 * @param {string|null|undefined} body the pull request's body
 * @param {string} repo the pull request's repository, for a bare `#n`
 * @param {(name: string) => string} repoOf canonical spelling of a repository
 * @returns {{tickets: string[], closes: string[]}} `owner/repo#n` keys:
 *   every ticket, closed ones first, and the closed ones alone
 */
function bodyTickets(body, repo, repoOf) {
  const closes = [];
  const advances = [];
  for (const match of String(body ?? "").matchAll(PR_BODY_REF)) {
    const key = `${match[1] ? repoOf(match[1]) : repo}#${match[2]}`;
    if (match[0].startsWith("ADVANCES")) advances.push(key);
    else closes.push(key);
  }
  return { tickets: [...closes, ...advances], closes };
}

/**
 * When the forge says an item was opened.
 *
 * @throws {LedgerError} when the forge's answer carries no `created_at`
 */
function createdOf(item, repo) {
  if (typeof item.created_at !== "string" || Number.isNaN(Date.parse(item.created_at))) {
    throw new LedgerError(
      `the forge's answer for ${repo}#${item.number} carries no created_at (got ${JSON.stringify(item.created_at)}); ` +
        "the refresh needs it to find the pull requests of a ticket",
    );
  }
  return item.created_at;
}

/**
 * A cache entry from the forge's issues endpoint, which serves tickets
 * and pull requests alike.
 *
 * @param {object} item the endpoint's object
 * @param {string} repo its repository
 * @param {(name: string) => string} repoOf canonical spelling of a repository
 * @param {string} now the time of the read
 * @returns {{kind: string, title: string, state: string, tickets: string[], closes: string[], created: string, checked: string}}
 *   `tickets` and `closes` are empty for a ticket
 * @throws {LedgerError} when the item carries no `created_at`
 */
export function issueEntry(item, repo, repoOf, now) {
  const pull = Boolean(item.pull_request);
  const state = item.state === "open" ? "open" : pull && item.pull_request.merged_at ? "merged" : "closed";
  const { tickets, closes } = pull ? bodyTickets(item.body, repo, repoOf) : { tickets: [], closes: [] };
  return {
    kind: pull ? "pull" : "issue",
    title: String(item.title ?? ""),
    state,
    tickets,
    closes,
    created: createdOf(item, repo),
    checked: now,
  };
}

/** A cache entry from the forge's pulls endpoint, which also names the head branch. */
export function pullEntry(item, repo, repoOf, now) {
  return {
    kind: "pull",
    title: String(item.title ?? ""),
    state: item.state === "open" ? "open" : item.merged_at ? "merged" : "closed",
    ...bodyTickets(item.body, repo, repoOf),
    created: createdOf(item, repo),
    head: item.head?.ref ?? null,
    checked: now,
  };
}

/**
 * Where a repository's list must start to see every change to an open
 * entry since it was read, and every pull request that closes it.
 *
 * A pull request that closes a ticket was opened, or had its body
 * edited, after the ticket was opened, so a ticket no list has covered
 * yet reaches back to its opening; once a list has, to its last read.
 */
function listStart(entry) {
  return entry.kind === "issue" && !entry.listed ? entry.created : entry.checked;
}

/**
 * Refresh, once per turn, what the cache holds as open.
 *
 * A repository is asked when one of `keys` is open in the cache and was
 * last read before the turn began. One list request per repository, for
 * everything changed since the earliest `listStart` of an open entry
 * there. The answer updates every cached entry it holds, and adds each
 * open pull request whose body closes a cached ticket (skills#384) or
 * advances one (skills#387), of any repository.
 * Every open entry of the repository then counts as read and listed now.
 *
 * When the refresh asked a repository, or one of `keys` is open in the
 * cache, it also lists the open pull requests of each repository in
 * `cloned` (skills#402), as `listClonedPulls` says, unless that
 * repository was listed since the turn began. So a pull request opened
 * during the turn shows in the same turn, even when every open entry was
 * first read in it (skills#429) or the issue list found every shown
 * entry closed (skills#432), and no clone is listed twice in a turn.
 *
 * DECISION:SCOPE — the list adds no pull request of the waybill: an
 * order's waybill pull request stands as its order, and only the pulls
 * endpoint names the head branch that says which order it carries.
 *
 * @param {{refs: object}} cache the cache, updated in place
 * @param {Iterable<string>} keys the references the list shows
 * @param {(apiPath: string) => any} read the forge reader
 * @param {Date} turnStart where the turn began
 * @param {(name: string) => string} repoOf canonical spelling of a repository
 * @param {string} now the time of the read
 * @param {string|null} waybill the waybill's repository, `owner/repo`, when known
 * @param {string[]} [cloned] the repositories, `owner/repo`, of the session's
 *   clones that the shortcode map knows
 * @returns {number} the repositories asked, by either list
 * @throws {LedgerError} when the forge's answer is not a list, or an item carries no `created_at`
 */
export function refreshOpen(cache, keys, read, turnStart, repoOf, now, waybill, cloned = []) {
  const shown = [...keys];
  const stale = new Set();
  for (const key of shown) {
    const entry = cache.refs[key];
    if (entry?.state === "open" && new Date(entry.checked) < turnStart) stale.add(key.replace(/#\d+$/, ""));
  }
  for (const repo of stale) {
    const open = Object.entries(cache.refs).filter(([key, entry]) => key.startsWith(`${repo}#`) && entry.state === "open");
    const oldest = Math.min(...open.map(([, entry]) => new Date(listStart(entry)).getTime()));
    // A minute of slack for a clock that runs ahead of the forge's.
    const since = new Date(oldest - 60_000).toISOString();
    for (let page = 1; ; page += 1) {
      const items = read(`repos/${repo}/issues?state=all&since=${since}&per_page=100&page=${page}`);
      if (!Array.isArray(items)) throw new LedgerError(`the forge's issue list for ${repo} is not a list: ${JSON.stringify(items).slice(0, 200)}`);
      for (const item of items) {
        const key = `${repo}#${item.number}`;
        const known = cache.refs[key];
        if (known) {
          cache.refs[key] = { ...issueEntry(item, repo, repoOf, now), head: known.head ?? null, listed: known.listed ?? false };
        } else if (item.pull_request && item.state === "open" && repo !== waybill) {
          const entry = issueEntry(item, repo, repoOf, now);
          if (entry.tickets.some((ticket) => cache.refs[ticket]?.kind === "issue")) cache.refs[key] = { ...entry, head: null };
        }
      }
      if (items.length < 100) break;
    }
    for (const [key] of open) cache.refs[key] = { ...cache.refs[key], checked: now, listed: true };
  }
  if (stale.size === 0 && !shown.some((key) => cache.refs[key]?.state === "open")) return 0;
  const asked = new Set(stale);
  for (const repo of new Set(cloned)) {
    if (repo === waybill || listedSince(cache, repo, turnStart)) continue;
    listClonedPulls(cache, repo, read, repoOf, now);
    asked.add(repo);
  }
  return asked.size;
}

/**
 * List one cloned repository's open pull requests (skills#402).
 *
 * The issue list of `refreshOpen` asks only a repository that holds an
 * open entry, so an open pull request that only advances a listed
 * ticket of another repository was never found. One list request per
 * clone, and one more per further hundred open pull requests there,
 * finds it. The answer updates every cached entry it holds, and adds
 * each pull request whose body closes or advances a cached ticket.
 *
 * @param {{refs: object}} cache the cache, updated in place
 * @param {string} repo the cloned repository, `owner/repo`
 * @param {(apiPath: string) => any} read the forge reader
 * @param {(name: string) => string} repoOf canonical spelling of a repository
 * @param {string} now the time of the read
 * @throws {LedgerError} when the forge's answer is not a list, or an item carries no `created_at`
 */
function listClonedPulls(cache, repo, read, repoOf, now) {
  const all = [];
  for (let page = 1; ; page += 1) {
    const items = read(`repos/${repo}/pulls?state=open&per_page=100&page=${page}`);
    if (!Array.isArray(items)) throw new LedgerError(`the forge's open pull request list for ${repo} is not a list: ${JSON.stringify(items).slice(0, 200)}`);
    for (const item of items) {
      const key = `${repo}#${item.number}`;
      const known = cache.refs[key];
      const entry = pullEntry(item, repo, repoOf, now);
      if (known) {
        cache.refs[key] = { ...entry, listed: known.listed ?? false };
      } else if (entry.tickets.some((ticket) => cache.refs[ticket]?.kind === "issue")) {
        cache.refs[key] = entry;
      }
    }
    all.push(...items);
    if (items.length < 100) break;
  }
  recordPullList(cache, repo, all, now);
}

/**
 * Whether a repository's open pull requests were listed since `turnStart`,
 * by the refresh (skills#402) or by the open file's sections (skills#392).
 *
 * @param {{lists?: object}} cache the cache
 * @param {string} repo the repository, `owner/repo`
 * @param {Date} turnStart where the turn began
 * @returns {boolean}
 */
export function listedSince(cache, repo, turnStart) {
  const listed = cache.lists?.[repo];
  return Boolean(listed) && new Date(listed) >= turnStart;
}

/**
 * Keep a repository's open pull request list for the open file's
 * sections (skills#392): each one's head and base branch, and when the
 * list was read; and for the awaits-principal label (skills#435),
 * whether it is a draft and the names of its labels.
 *
 * The refresh's list of a clone (skills#402) and the sections' list ask
 * the same path; whichever reads it first in a turn records it here, and
 * the sections ask no repository listed since the turn began.
 *
 * @param {{pulls?: object, lists?: object}} cache the cache, updated in place
 * @param {string} repo the repository, `owner/repo`
 * @param {{number: number, head?: {ref?: string}, base?: {ref?: string}, draft?: boolean, labels?: {name: string}[]}[]} items
 *   every open pull request of the repository
 * @param {string} now the time of the read
 */
export function recordPullList(cache, repo, items, now) {
  cache.pulls ??= {};
  cache.lists ??= {};
  for (const key of Object.keys(cache.pulls)) if (key.startsWith(`${repo}#`)) delete cache.pulls[key];
  for (const item of items) {
    cache.pulls[`${repo}#${item.number}`] = {
      head: item.head?.ref ?? null,
      base: item.base?.ref ?? null,
      draft: item.draft === true,
      labels: (item.labels ?? []).map((label) => label.name),
      checked: now,
    };
  }
  cache.lists[repo] = now;
}
