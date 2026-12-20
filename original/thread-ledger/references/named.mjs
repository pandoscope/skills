// What a stretch of the session named (skills#342, skills#365).
//
// Reads the transcript's work and the ledger's events, and returns the
// references named in one window of the session, each tied to a thread
// when one claims it. Pure apart from the commit lookup in the clones.
// Header contract: `../ledger.mjs`.

import {
  LedgerError,
  OPENING,
  forgeOf,
  knownPrs,
  ticketOf,
  ticketWritesIn,
  turnEvents,
  turnWorkIn,
  isUserTurn,
} from "../core.mjs";
import { gitOrNull } from "../store/io.mjs";
import { OPEN_LINE, TURN_HEADING } from "./headings.mjs";
import { codesOf } from "../store/shortcodes.mjs";

const COMMENT_FRAGMENT = /^(?:issuecomment-|discussion_r|pullrequestreview-)\d+$/;

// One pass over prose, in order: a URL, a full `owner/repo#n`, a
// shortcode ref, a bare `#n`. Order matters, because a bare number
// takes its repository from the reference before it.
const TOKEN = new RegExp(
  [
    String.raw`(?<url>https?:\/\/[^\s<>()[\]]+)`,
    String.raw`(?<![\w.\/-])(?<full>[\w.-]+\/[\w.-]+)(?<fsig>[#!])(?<fnum>\d+)\b`,
    String.raw`(?<![\w\/#!])(?<short>[A-Za-z][\w-]*)(?<ssig>[#!])(?<snum>\d+)\b`,
    String.raw`(?<![\w#!\/&])#(?<bare>\d+)\b`,
  ].join("|"),
  "g",
);

const HASH = /(?<![\w\/@.-])[0-9a-f]{7,40}(?![\w-])/g;

// An order's name: lowercase parts joined by underscores (waybill README).
const ORDER_NAME = /(?<![\w\/-])[a-z][\w-]*(?:_[\w-]+)+(?![\w\/-])/g;

function escapeRe(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** `text` with every match of `re` replaced by as many spaces. */
function blank(text, re) {
  return text.replace(re, (match) => " ".repeat(match.length));
}

/** A forge URL pattern as a regex with named `repo` and `n` groups. */
function urlShape(pattern, base) {
  const body = escapeRe(pattern)
    .replace(escapeRe("{base}"), escapeRe(base))
    .replace(escapeRe("{repo}"), String.raw`(?<repo>[\w.-]+\/[\w.-]+)`)
    .replace(escapeRe("{n}"), String.raw`(?<n>\d+)`);
  return new RegExp(`^${body}(?:#(?<fragment>[^\\s]*))?$`);
}

/**
 * Resolve a commit hash across the session's clones.
 *
 * The formulation ruled on skills#126: a unique hit names the commit;
 * anything else names why not. The shortcode map, not the clone's
 * remote URL, names the repository — origin URLs come in shapes (ssh,
 * local mirrors) that no link should be derived from.
 *
 * @param {{name: string, path: string}[]} clones the session's clones
 * @param {object} config the waybill's shortcode map
 * @param {string} hash a hash as written, 7 to 40 hex digits
 * @returns {{fullName: string, full: string, clone: string} | {why: string}}
 *   the repository, the full hash and the clone's name, or why the hash
 *   resolves to no single commit
 */
export function commitOf(clones, config, hash) {
  const hits = clones.filter(
    (repo) => gitOrNull(repo.path, "cat-file", "-e", `${hash}^{commit}`) !== null,
  );
  if (hits.length === 0) return { why: "resolves in no clone" };
  if (hits.length > 1) return { why: `ambiguous — resolves in ${hits.length} clones` };
  const [repo] = hits;
  const repos = config.repos ?? config;
  const fullName = Object.values(repos).find((name) => name.split("/").pop() === repo.name);
  if (!fullName) return { why: `no shortcode maps to clone ${repo.name}` };
  const full = gitOrNull(repo.path, "rev-parse", `${hash}^{commit}`);
  return { fullName, full, clone: repo.name };
}

/**
 * The session's turns, as windows of time, each with its records, read
 * in one pass (skills#456).
 *
 * Every user turn before `turnStart` opens a window; the turn itself is
 * the last, from `turnStart` on. The hook's feedback after a block is a
 * user turn inside the last window, so it opens none.
 *
 * DECISION:SCOPE — a window holds the records stamped from its start
 * to the next window's. The records are in time order, so a record
 * without a stamp belongs to the window its position puts it in, and
 * a record before the first window to none.
 *
 * @param {object[]} records the transcript's records, in transcript order
 * @param {Date} turnStart where the current turn began
 * @returns {{from: Date, to: Date|null, records: object[]}[]} the windows, oldest first
 */
export function windowsOf(records, turnStart) {
  const bound = turnStart.getTime();
  const starts = [];
  for (const record of records) {
    if (!isUserTurn(record) || !record.timestamp) continue;
    const at = new Date(record.timestamp);
    if (at.getTime() < bound) starts.push(at);
  }
  starts.push(turnStart);
  const windows = starts.map((from, i) => ({ from, to: starts[i + 1] ?? null, records: [] }));
  let current = -1;
  for (const record of records) {
    if (record?.timestamp) {
      const at = new Date(record.timestamp).getTime();
      while (current + 1 < windows.length && windows[current + 1].from.getTime() <= at) current += 1;
    }
    if (current >= 0) windows[current].records.push(record);
  }
  return windows;
}

/**
 * The reading of a session's references: its threads, what each owns,
 * and the link builder, shared by every window.
 *
 * @param {object} input
 * @param {object[]} input.events the store's events
 * @param {string} input.session this conversation's log name
 * @param {object} input.config the waybill's shortcode map
 * @returns {object} the session's threads in the order first written,
 *   the threads the ledger marks finished, what each thread owns, and the
 *   reference builders
 */
export function sessionOf({ events, session, config }) {
  const { repos, url, base, patterns } = forgeOf(config);
  const codes = codesOf(config);
  const canonical = new Map(Object.values(repos).map((repo) => [repo.toLowerCase(), repo]));
  const repoOf = (name) => canonical.get(name.toLowerCase()) ?? name;
  const prs = knownPrs(events);

  /** A ticket or pull request item; `sigil` is `!` for a known PR. */
  const ref = (repo, sigil, n) => {
    const kind = sigil === "!" || prs.has(`${repo}#${n}`) ? "!" : "#";
    const link = url(kind, repo, n);
    const label = `${codes[repo] ?? repo}${kind}${n}`;
    return { type: "ref", key: `${repo}#${n}`, repo, n, sigil: kind, url: link, label, line: `[${label}](${link})` };
  };
  const parse = (text) => {
    const at = /^(.+)#(\d+)$/.exec(text ?? "");
    return at ? ref(repoOf(at[1]), "#", Number(at[2])) : null;
  };

  // Whose event it is, is decided in one place (skills#367): `turnEvents`,
  // here from the epoch, for the session as a whole.
  const own = turnEvents(events, session, new Date(0)).filter((event) => event.thread);
  const threads = [...new Set(own.map((event) => event.thread))];
  const owned = new Map();
  for (const slug of threads) {
    const items = [parse(ticketOf(events, slug))];
    // A recorded `pr` is in `knownPrs`, so `parse` gives it the `!` sigil.
    for (const event of events) {
      if (event.thread === slug && event.pr) items.push(parse(event.pr));
    }
    owned.set(slug, items.filter(Boolean));
  }
  return { session, events, threads, owned, repos, codes, url, base, patterns, repoOf, ref, parse };
}

/** Threads this session wrote an event to inside the window, in order. */
export function activeIn(reading, { from, to }) {
  const end = to ? to.getTime() : Infinity;
  const slugs = turnEvents(reading.events, reading.session, from)
    .filter((event) => event.thread && new Date(event.at).getTime() < end)
    .map((event) => event.thread);
  return [...new Set(slugs)];
}

/**
 * The references the events this session appended inside the window
 * record themselves: each event's `ticket` and `pr`, under its thread.
 *
 * DECISION:SCOPE — an event names what it records, not its thread's
 * history (skills#376): a progress event that records nothing names
 * nothing, though its thread owns a ticket and pull requests.
 *
 * @param {object} reading what `sessionOf` returned
 * @param {{from: Date, to: Date|null}} window the window
 * @returns {object[]} `ref` items in the order recorded, each with `thread`
 */
export function recordedIn(reading, { from, to }) {
  const end = to ? to.getTime() : Infinity;
  return turnEvents(reading.events, reading.session, from)
    .filter((event) => event.thread && new Date(event.at).getTime() < end)
    .flatMap((event) => {
      const items = [reading.parse(event.ticket), reading.parse(event.pr)].filter(Boolean);
      return items.map((item) => ({ ...item, thread: event.thread }));
    });
}

/** Threads this session opened inside the window. */
export function openedIn(reading, { from, to }) {
  const end = to ? to.getTime() : Infinity;
  return new Set(
    turnEvents(reading.events, reading.session, from)
      .filter((event) => OPENING.includes(event.ev) && new Date(event.at).getTime() < end)
      .map((event) => event.thread),
  );
}

/**
 * What one window of the session wrote, as tokens the reference cache
 * stores (skills#456): JSON, and read from the transcript alone.
 *
 * DECISION:SCOPE — a window reads its WORK: the assistant's text up to
 * its last tool call, and the tickets its tool calls wrote to. The reply
 * after the last tool call is what the list is attached to, so a
 * reference only the reply names is not listed, and its form fails
 * nothing (skills#342).
 *
 * DECISION:SCOPE — a token holds what the text says, not what the
 * session knows: a ticket's thread, a pull request's sigil, a bare
 * number's fallback repository, a commit and an order's existence are
 * read from the events, the clones and the waybill by `namedFrom` on
 * every run, so a stored turn lists what a fresh read would.
 *
 * @param {object} reading what `sessionOf` returned
 * @param {object[]} records the window's records, in transcript order
 * @returns {object[]} the tokens in the order written: `ref` and
 *   `comment` with `repo`, `sigil` and `n`, `bare` with `n` and the
 *   repository named before it or null, `hash`, `order` by name, and
 *   `written` with the key of a ticket a tool call wrote to
 */
export function scanWindow(reading, records) {
  const { repos, base, patterns, repoOf } = reading;
  const ticketShape = urlShape(patterns.ticket, base);
  const prShape = urlShape(patterns.pr, base);
  const commitShape = new RegExp(`^${escapeRe(base)}/(?<repo>[\\w.-]+/[\\w.-]+)/commit/(?<sha>[0-9a-f]{7,40})$`);

  const tokens = [];
  for (const block of turnWorkIn(records, [OPEN_LINE, TURN_HEADING])) {
    // Fenced blocks are quoted material; a link's label repeats its URL.
    const prose = blank(block, /```[\s\S]*?```/g).replace(
      /\[([^\]\n]*)\]\(([^()\s]+)\)/g,
      (whole, label, target) => `${" ".repeat(label.length + 2)}(${target})`,
    );
    const items = [];
    let context = null;
    for (const match of blank(prose, /`[^`\n]*`/g).matchAll(TOKEN)) {
      const g = match.groups ?? {};
      if (g.url) {
        const target = g.url.replace(/[.,;:!?'"]+$/, "");
        const ticket = ticketShape.exec(target) ?? prShape.exec(target);
        const commit = commitShape.exec(target);
        if (ticket?.groups) {
          const { repo, n, fragment } = ticket.groups;
          const shape = { repo: repoOf(repo), sigil: prShape.test(target) ? "!" : "#", n: Number(n) };
          context = repoOf(repo);
          if (fragment && COMMENT_FRAGMENT.test(fragment)) {
            items.push({ pos: match.index, t: "comment", ...shape, url: target });
          } else {
            items.push({ pos: match.index, t: "ref", ...shape });
          }
        } else if (commit?.groups) {
          items.push({ pos: match.index, t: "hash", hash: commit.groups.sha });
        }
      } else if (g.full) {
        context = repoOf(g.full);
        items.push({ pos: match.index, t: "ref", repo: context, sigil: g.fsig, n: Number(g.fnum) });
      } else if (g.short && repos[g.short]) {
        context = repos[g.short];
        items.push({ pos: match.index, t: "ref", repo: context, sigil: g.ssig, n: Number(g.snum) });
      } else if (g.bare) {
        items.push({ pos: match.index, t: "bare", n: Number(g.bare), repo: context });
      }
    }
    // Inline code IS read for hashes and order names: prose habitually backticks both.
    const unlinked = blank(prose, /https?:\/\/[^\s<>()[\]]+/g);
    for (const match of unlinked.matchAll(HASH)) {
      if (/[a-f]/.test(match[0])) items.push({ pos: match.index, t: "hash", hash: match[0] });
    }
    for (const match of unlinked.replace(/`/g, " ").matchAll(ORDER_NAME)) {
      items.push({ pos: match.index, t: "order", name: match[0] });
    }
    tokens.push(...items.sort((a, b) => a.pos - b.pos).map(({ pos, ...token }) => token));
  }
  for (const written of ticketWritesIn(records)) tokens.push({ t: "written", key: written });
  return tokens;
}

/**
 * The references one window of the session named, from its tokens.
 *
 * DECISION:SCOPE — a reference belongs to the session thread whose
 * ticket or pull request it is; failing that, to the one thread active
 * in the window when there is only one; failing that, to none. A bare
 * `#n` takes its repository from the reference written before it in the
 * same block of text, else from the owned tickets when they name one
 * repository; a bare number with neither is listed unlinked.
 *
 * @param {object} reading what `sessionOf` returned
 * @param {object[]} tokens what `scanWindow` read from the window
 * @param {object} window
 * @param {Date} window.from where the window begins
 * @param {Date|null} window.to where it ends, null for the current turn
 * @param {{name: string, path: string}[]} window.clones where commits are looked up
 * @param {object} window.config the waybill's shortcode map
 * @param {Set<string>} window.orderNames the orders the waybill clone holds
 * @param {Map<string, object>} [window.commits] what `commitOf` answered
 *   this run, by hash, shared by the windows of one run
 * @returns {object[]} the items in the order named, each with `thread`
 *   (a slug or null): `ref` items for tickets and pull requests, `order`
 *   items by name, and `leaf` items for commits, comments and bare numbers
 */
export function namedFrom(reading, tokens, { from, to, clones, config, orderNames, commits = new Map() }) {
  const { base, ref, parse, owned, threads } = reading;
  const active = activeIn(reading, { from, to });
  const ownedRepos = new Set([...owned.values()].flat().map((item) => item.repo));
  const fallbackRepo = ownedRepos.size === 1 ? [...ownedRepos][0] : null;
  const resolveCommit = (hash) => {
    if (!commits.has(hash)) commits.set(hash, commitOf(clones, config, hash));
    return commits.get(hash);
  };

  const resolved = tokens.flatMap((token) => {
    switch (token.t) {
      case "ref":
        return [ref(token.repo, token.sigil, token.n)];
      case "comment": {
        const item = ref(token.repo, token.sigil, token.n);
        return [{ type: "leaf", key: item.key, url: token.url, line: `[${item.label} comment](${token.url})` }];
      }
      case "bare": {
        const repo = token.repo ?? fallbackRepo;
        return [
          repo
            ? ref(repo, "#", token.n)
            : { type: "leaf", key: null, url: `#${token.n}`, line: `#${token.n} (no repository named)` },
        ];
      }
      case "order":
        return orderNames.has(token.name) ? [{ type: "order", name: token.name }] : [];
      case "written": {
        const item = parse(token.key);
        return item ? [item] : [];
      }
      case "hash": {
        const commit = resolveCommit(token.hash);
        if (!("full" in commit)) return [];
        const link = `${base}/${commit.fullName}/commit/${commit.full}`;
        const label = `${reading.codes[commit.fullName] ?? commit.fullName}@${token.hash.slice(0, 7)}`;
        return [{ type: "leaf", key: null, url: link, line: `[${label}](${link})` }];
      }
      default:
        throw new LedgerError(`a stored turn holds a token of no known kind: ${JSON.stringify(token)}`);
    }
  });
  return resolved.map((item) => {
    const owner = item.key ? threads.find((slug) => owned.get(slug).some((own) => own.key === item.key)) : null;
    return { ...item, thread: owner ?? (active.length === 1 ? active[0] : null) };
  });
}
