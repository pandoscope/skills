// What a stretch of the session named (skills#342, skills#365).
//
// Reads the transcript's work and the ledger's events, and returns the
// references named in one window of the session, each tied to a thread
// when one claims it. Pure apart from the commit lookup in the clones.
// Header contract: `../ledger.mjs`.

import {
  OPENING,
  forgeOf,
  knownPrs,
  ticketOf,
  ticketWrites,
  turnEvents,
  turnWork,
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

/** The transcript without the records stamped at or after `until`. */
function before(text, until) {
  if (!until) return text;
  const end = until.getTime();
  return String(text)
    .split("\n")
    .filter((line) => {
      if (!line.trim()) return false;
      try {
        const stamp = JSON.parse(line)?.timestamp;
        return !stamp || new Date(stamp).getTime() < end;
      } catch {
        return true;
      }
    })
    .join("\n");
}

/**
 * The session's turns, as windows of time.
 *
 * Every user turn before `turnStart` opens a window; the turn itself is
 * the last, from `turnStart` on. The hook's feedback after a block is a
 * user turn inside the last window, so it opens none.
 *
 * @param {string} text the transcript JSONL
 * @param {Date} turnStart where the current turn began
 * @returns {{from: Date, to: Date|null}[]} the windows, oldest first
 */
export function turnWindows(text, turnStart) {
  const starts = [];
  for (const line of String(text).split("\n")) {
    if (!line.trim()) continue;
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isUserTurn(record) || !record.timestamp) continue;
    const at = new Date(record.timestamp);
    if (at < turnStart) starts.push(at);
  }
  starts.push(turnStart);
  return starts.map((from, i) => ({ from, to: starts[i + 1] ?? null }));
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
 * The references one window of the session named.
 *
 * DECISION:SCOPE — a window reads its WORK: the assistant's text up to
 * its last tool call, and the tickets its tool calls wrote to. The reply
 * after the last tool call is what the list is attached to, so a
 * reference only the reply names is not listed, and its form fails
 * nothing (skills#342).
 *
 * DECISION:SCOPE — a reference belongs to the session thread whose
 * ticket or pull request it is; failing that, to the one thread active
 * in the window when there is only one; failing that, to none. A bare
 * `#n` takes its repository from the reference written before it in the
 * same block of text, else from the owned tickets when they name one
 * repository; a bare number with neither is listed unlinked.
 *
 * @param {object} reading what `sessionOf` returned
 * @param {object} window
 * @param {Date} window.from where the window begins
 * @param {Date|null} window.to where it ends, null for the current turn
 * @param {string} window.transcriptText the transcript JSONL
 * @param {{name: string, path: string}[]} window.clones where commits are looked up
 * @param {object} window.config the waybill's shortcode map
 * @param {Set<string>} window.orderNames the orders the waybill clone holds
 * @returns {object[]} the items in the order named, each with `thread`
 *   (a slug or null): `ref` items for tickets and pull requests, `order`
 *   items by name, and `leaf` items for commits, comments and bare numbers
 */
export function namedIn(reading, { from, to, transcriptText, clones, config, orderNames }) {
  const { repos, base, patterns, repoOf, ref, parse, owned, threads } = reading;
  const active = activeIn(reading, { from, to });
  const ownedRepos = new Set([...owned.values()].flat().map((item) => item.repo));
  const fallbackRepo = ownedRepos.size === 1 ? [...ownedRepos][0] : null;
  const ticketShape = urlShape(patterns.ticket, base);
  const prShape = urlShape(patterns.pr, base);
  const commitShape = new RegExp(`^${escapeRe(base)}/(?<repo>[\\w.-]+/[\\w.-]+)/commit/(?<sha>[0-9a-f]{7,40})$`);
  const text = before(transcriptText, to);

  const named = [];
  for (const block of turnWork(text, from, [OPEN_LINE, TURN_HEADING])) {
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
          const item = ref(repoOf(repo), prShape.test(target) ? "!" : "#", Number(n));
          context = repoOf(repo);
          if (fragment && COMMENT_FRAGMENT.test(fragment)) {
            const line = `[${item.label} comment](${target})`;
            items.push({ pos: match.index, type: "leaf", key: item.key, url: target, line });
          } else {
            items.push({ pos: match.index, ...item });
          }
        } else if (commit?.groups) {
          items.push({ pos: match.index, hash: commit.groups.sha });
        }
      } else if (g.full) {
        context = repoOf(g.full);
        items.push({ pos: match.index, ...ref(context, g.fsig, Number(g.fnum)) });
      } else if (g.short && repos[g.short]) {
        context = repos[g.short];
        items.push({ pos: match.index, ...ref(context, g.ssig, Number(g.snum)) });
      } else if (g.bare) {
        const repo = context ?? fallbackRepo;
        items.push(
          repo
            ? { pos: match.index, ...ref(repo, "#", Number(g.bare)) }
            : { pos: match.index, type: "leaf", key: null, url: `#${g.bare}`, line: `#${g.bare} (no repository named)` },
        );
      }
    }
    // Inline code IS read for hashes and order names: prose habitually backticks both.
    const unlinked = blank(prose, /https?:\/\/[^\s<>()[\]]+/g);
    for (const match of unlinked.matchAll(HASH)) {
      if (/[a-f]/.test(match[0])) items.push({ pos: match.index, hash: match[0] });
    }
    for (const match of unlinked.replace(/`/g, " ").matchAll(ORDER_NAME)) {
      if (orderNames.has(match[0])) items.push({ pos: match.index, type: "order", name: match[0] });
    }
    named.push(...items.sort((a, b) => a.pos - b.pos));
  }
  for (const written of ticketWrites(text, from)) named.push(parse(written));

  const resolved = named.filter(Boolean).flatMap((item) => {
    if (!item.hash) return [item];
    const commit = commitOf(clones, config, item.hash);
    if (!("full" in commit)) return [];
    const link = `${base}/${commit.fullName}/commit/${commit.full}`;
    const label = `${reading.codes[commit.fullName] ?? commit.fullName}@${item.hash.slice(0, 7)}`;
    return [{ type: "leaf", key: null, url: link, line: `[${label}](${link})` }];
  });
  return resolved.map((item) => {
    const owner = item.key ? threads.find((slug) => owned.get(slug).some((own) => own.key === item.key)) : null;
    return { ...item, thread: owner ?? (active.length === 1 ? active[0] : null) };
  });
}
