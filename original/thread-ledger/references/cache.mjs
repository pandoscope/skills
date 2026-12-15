// Titles and states of references, cached in the store (skills#365).
//
// `ledger references` writes a reference's title and state when the
// reference first appears, and once per turn refreshes what the cache
// holds as open, with one list request per repository. A reference the
// cache holds as closed or merged is never asked for again. The Stop
// hook reads the cache and asks the forge nothing.
// Header contract: `../ledger.mjs`.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { LedgerError, PR_BODY_REF } from "../core.mjs";

/** Where the cache lives in the store. */
export function cacheFile(root) {
  return path.join(root, "cache", "references.json");
}

/**
 * The cache, or an empty one when the store holds none yet.
 *
 * @param {string} root the store
 * @returns {{refs: object, orders: object}} `refs` by `owner/repo#n`,
 *   `orders` maps an order's name to its waybill pull request's key
 * @throws {LedgerError} when the file does not parse
 */
export function readCache(root) {
  const file = cacheFile(root);
  if (!fs.existsSync(file)) return { refs: {}, orders: {} };
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    return { refs: data.refs ?? {}, orders: data.orders ?? {} };
  } catch (error) {
    throw new LedgerError(`cannot read the reference cache ${file}: ${error}`);
  }
}

/**
 * Write the cache back to the store.
 *
 * DECISION:SCOPE — the cache stays local to the store's clone: a
 * `.gitignore` of its own keeps it out of every commit, so two sessions
 * never race on it and an append never sweeps it up.
 */
export function writeCache(root, cache) {
  const file = cacheFile(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(path.join(path.dirname(file), ".gitignore"), "*\n");
  fs.writeFileSync(file, `${JSON.stringify(cache, null, 2)}\n`);
}

/**
 * A forge reader through `gh api`.
 *
 * @param {string} base the forge's web base, such as https://github.com
 * @returns {(apiPath: string) => any} reads one API path and returns its JSON
 */
export function ghReader(base) {
  const host = new URL(base).host;
  return (apiPath) => {
    const run = spawnSync("gh", ["api", "--hostname", host, apiPath], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    if (run.error) {
      throw new LedgerError(
        `references reads titles and states with \`gh api\`, and gh did not run (${run.error.message}); ` +
          "put gh on PATH, signed in to the forge",
      );
    }
    if (run.status !== 0) {
      throw new LedgerError(`gh api --hostname ${host} ${apiPath} failed (exit ${run.status}): ${run.stderr.trim()}`);
    }
    try {
      return JSON.parse(run.stdout);
    } catch (error) {
      throw new LedgerError(`gh api --hostname ${host} ${apiPath} did not return JSON: ${error}`);
    }
  };
}

/**
 * The tickets a pull request's body closes or advances, as keys.
 *
 * A closing keyword says which ticket the pull request builds
 * (skills#376), so the tickets it closes come first, each part in the
 * body's order; the tree places the pull request under the first.
 *
 * @param {string|null|undefined} body the pull request's body
 * @param {string} repo the pull request's repository, for a bare `#n`
 * @param {(name: string) => string} repoOf canonical spelling of a repository
 * @returns {string[]} `owner/repo#n` keys, closed tickets first
 */
function bodyTickets(body, repo, repoOf) {
  const closes = [];
  const advances = [];
  for (const match of String(body ?? "").matchAll(PR_BODY_REF)) {
    const key = `${match[1] ? repoOf(match[1]) : repo}#${match[2]}`;
    if (match[0].startsWith("ADVANCES")) advances.push(key);
    else closes.push(key);
  }
  return [...closes, ...advances];
}

/**
 * A cache entry from the forge's issues endpoint, which serves tickets
 * and pull requests alike.
 *
 * @param {object} item the endpoint's object
 * @param {string} repo its repository
 * @param {(name: string) => string} repoOf canonical spelling of a repository
 * @param {string} now the time of the read
 * @returns {{kind: string, title: string, state: string, tickets: string[], checked: string}}
 */
export function issueEntry(item, repo, repoOf, now) {
  const pull = Boolean(item.pull_request);
  const state = item.state === "open" ? "open" : pull && item.pull_request.merged_at ? "merged" : "closed";
  return {
    kind: pull ? "pull" : "issue",
    title: String(item.title ?? ""),
    state,
    tickets: pull ? bodyTickets(item.body, repo, repoOf) : [],
    checked: now,
  };
}

/** A cache entry from the forge's pulls endpoint, which also names the head branch. */
export function pullEntry(item, repo, repoOf, now) {
  return {
    kind: "pull",
    title: String(item.title ?? ""),
    state: item.state === "open" ? "open" : item.merged_at ? "merged" : "closed",
    tickets: bodyTickets(item.body, repo, repoOf),
    head: item.head?.ref ?? null,
    checked: now,
  };
}

/**
 * Refresh, once per turn, what the cache holds as open.
 *
 * A repository is asked when one of `keys` is open in the cache and was
 * last read before the turn began. One list request per repository, for
 * everything changed since the oldest read of an open entry there; the
 * answer updates every cached entry it holds, and every open entry of
 * the repository counts as read now.
 *
 * @param {{refs: object}} cache the cache, updated in place
 * @param {Iterable<string>} keys the references the list shows
 * @param {(apiPath: string) => any} read the forge reader
 * @param {Date} turnStart where the turn began
 * @param {(name: string) => string} repoOf canonical spelling of a repository
 * @param {string} now the time of the read
 * @returns {number} the repositories asked
 */
export function refreshOpen(cache, keys, read, turnStart, repoOf, now) {
  const stale = new Set();
  for (const key of keys) {
    const entry = cache.refs[key];
    if (entry?.state === "open" && new Date(entry.checked) < turnStart) stale.add(key.replace(/#\d+$/, ""));
  }
  for (const repo of stale) {
    const open = Object.entries(cache.refs).filter(([key, entry]) => key.startsWith(`${repo}#`) && entry.state === "open");
    const oldest = Math.min(...open.map(([, entry]) => new Date(entry.checked).getTime()));
    // A minute of slack for a clock that runs ahead of the forge's.
    const since = new Date(oldest - 60_000).toISOString();
    for (let page = 1; ; page += 1) {
      const items = read(`repos/${repo}/issues?state=all&since=${since}&per_page=100&page=${page}`);
      if (!Array.isArray(items)) throw new LedgerError(`the forge's issue list for ${repo} is not a list: ${JSON.stringify(items).slice(0, 200)}`);
      for (const item of items) {
        const key = `${repo}#${item.number}`;
        const known = cache.refs[key];
        if (known) cache.refs[key] = { ...issueEntry(item, repo, repoOf, now), head: known.head ?? null };
      }
      if (items.length < 100) break;
    }
    for (const [key] of open) cache.refs[key] = { ...cache.refs[key], checked: now };
  }
  return stale.size;
}
