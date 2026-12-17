// What a stretch of the session named (skills#342, skills#365).
//
// Reads the transcript's work and the ledger's events, and returns the
// references named in one window of the session, each tied to a thread
// when one claims it. The reply's text is read through the recognizers
// and the resolver of `recognize/` (skills#411). Pure apart from the
// commit lookup in the clones.
// Header contract: `../ledger.mjs`.

import {
  OPENING,
  forgeOf,
  knownPrs,
  ticketOf,
  ticketWrites,
  turnEvents,
  turnTexts,
  turnWork,
  isUserTurn,
} from "../core.mjs";
import { gitOrNull } from "../store/io.mjs";
import { OPEN_LINE, TURN_HEADING } from "./headings.mjs";
import { codesOf } from "../store/shortcodes.mjs";
import { GUESSES, namesOf, readReferences } from "./recognize/index.mjs";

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
 * The text of the replies of one window: every text block of the
 * assistant, without the reference list a reply ends with.
 *
 * @param {string} transcriptText the transcript JSONL
 * @param {{from: Date|null, to: Date|null}} window the window; a null `from` reads from the top
 * @returns {string[]} the text blocks, in transcript order
 */
export function repliesIn(transcriptText, { from, to }) {
  return turnTexts(before(transcriptText, to), from, [OPEN_LINE, TURN_HEADING]);
}

/**
 * The item a resolved token names, or null for a token that names none.
 *
 * @param {object} reading what `sessionOf` returned
 * @param {object} env what `envOf` of `recognize/` returns
 * @param {object} token a token, as `readReferences` returns it
 * @returns {object|null} a `ref` item, which carries `guess` for a
 *   guessed repository; an `order` item; or a `leaf` item, which for a
 *   bare number or a number after a noun without any candidate is the
 *   number as written, unlinked
 */
function itemOf(reading, env, token) {
  const { ref, repoOf, base, codes } = reading;
  if (token.kind === "order") return { type: "order", name: token.name };
  if (token.kind === "commit") {
    const found = token.full ? { fullName: token.repo, full: token.full } : env.commitOf?.(token.hash);
    if (!found || !("full" in found)) return null;
    const link = `${base}/${found.fullName}/commit/${found.full}`;
    const label = `${codes[found.fullName] ?? found.fullName}@${token.hash.slice(0, 7)}`;
    return { type: "leaf", key: null, url: link, line: `[${label}](${link})` };
  }
  if (token.repo) {
    const item = ref(repoOf(token.repo), token.sigil ?? "#", token.n);
    if (GUESSES.has(token.rule)) return { ...item, guess: true };
    if (token.kind !== "comment") return item;
    return { type: "leaf", key: item.key, url: token.url, line: `[${item.label} comment](${token.url})` };
  }
  if (token.kind !== "bare" && !(token.kind === "number" && token.noun)) return null;
  const written = `${token.sigil ?? ""}${token.n}`;
  return { type: "leaf", key: null, url: written, line: `${written} (no repository named)` };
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
 * in the window when there is only one; failing that, to none. Which
 * repository a number names, the resolver of `recognize/` decides
 * (skills#411); a guessed one is listed as a guess; a bare number or a
 * number after a noun that names none is listed unlinked, and any other
 * number that names none is not listed.
 *
 * @param {object} reading what `sessionOf` returned
 * @param {object} window
 * @param {Date} window.from where the window begins
 * @param {Date|null} window.to where it ends, null for the current turn
 * @param {string} window.transcriptText the transcript JSONL
 * @param {object} window.env what `envOf` of `recognize/` returns, with the
 *   session's commit reader and the waybill clone's orders
 * @param {{keys: Set<string>, repos: Set<string>}} window.record what the replies of the
 *   session's earlier windows named
 * @returns {object[]} the items in the order named, each with `thread`
 *   (a slug or null): `ref` items for tickets and pull requests, `order`
 *   items by name, and `leaf` items for commits, comments and bare numbers
 */
export function namedIn(reading, { from, to, transcriptText, env, record }) {
  const { parse, owned, threads } = reading;
  const active = activeIn(reading, { from, to });
  const text = before(transcriptText, to);

  const named = [];
  // The first candidate of a guess searches the turn's whole reply,
  // across its text blocks (skills#411).
  const names = [];
  for (const block of turnWork(text, from, [OPEN_LINE, TURN_HEADING])) {
    for (const token of readReferences(block, env, record, names)) named.push(itemOf(reading, env, token));
    names.push(...namesOf(block, env));
  }
  for (const written of ticketWrites(text, from)) named.push(parse(written));

  return named.filter(Boolean).map((item) => {
    const owner = item.key ? threads.find((slug) => owned.get(slug).some((own) => own.key === item.key)) : null;
    return { ...item, thread: owner ?? (active.length === 1 ? active[0] : null) };
  });
}
