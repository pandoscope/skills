// The reference list (skills#342, skills#365, skills#394).
//
// Two parts: what is open in the session, as a tree of tickets, their
// pull requests and the orders placed for them; then the same tree cut
// to what the turn named. `ledger references` writes the first part to a
// file and prints the second for the session to end its reply with, and
// the Stop hook's response check compares the reply's second part
// against the same function. Header contract: `ledger.mjs`.

import fs from "node:fs";
import path from "node:path";

import { LedgerError, TERMINAL, currentStates, transcriptReader } from "./core.mjs";
import { refreshOpen } from "./references/cache.mjs";
import { TURN_HEADING } from "./references/headings.mjs";
import { coldLists } from "./references/lists.mjs";
import { activeIn, namedFrom, openedIn, recordedIn, sessionOf } from "./references/named.mjs";
import { namedTurns } from "./references/turns.mjs";
import { reconcileLabels } from "./references/labels.mjs";
import { readOrders } from "./references/orders.mjs";
import { SECTION_LEVEL, openSections } from "./references/sections.mjs";
import { buildTree, headLookup, isOpen, lineOf, orderState, renderTree, treeKeys } from "./references/tree.mjs";

export { commitOf } from "./references/named.mjs";
export { OPEN_LINE, OPEN_TITLE, TURN_HEADING } from "./references/headings.mjs";


/** The group for references no thread claims. */
const UNTIED = "not tied to a thread";

/** The first part, when nothing is open. */
const NOTHING_OPEN = "Nothing open in the session.";

/**
 * The link to a session: the store's record of its URL, else this
 * session's URL with the id in place of its own.
 *
 * @throws {LedgerError} when neither is known
 */
function sessionLinker(root, sessionUrl) {
  return (id) => {
    const recorded = path.join(root, "ledger", `${id}.url`);
    if (fs.existsSync(recorded)) return fs.readFileSync(recorded, "utf8").split("\n")[0].trim();
    if (sessionUrl) return sessionUrl.replace(/[^/]+\/?$/, id);
    throw new LedgerError(`no URL for the session ${id}: the store records none, and this session's own URL is unknown`);
  };
}

/** `ids`, with every ancestor and every descendant of each. */
function withFamily(nodes, ids) {
  const shown = new Set();
  const down = (id) => {
    if (shown.has(id) || !nodes.has(id)) return;
    shown.add(id);
    for (const child of nodes.get(id).children) down(child);
  };
  for (const id of ids) down(id);
  // Headings after every walk: a heading marked first would stop the
  // walk of a ticket the turn named after one of its pull requests.
  for (const id of ids) {
    for (let up = nodes.get(id)?.parent; up; up = nodes.get(up)?.parent) shown.add(up);
  }
  return shown;
}

/** Every node that is open or has an open descendant. */
function openNodes(nodes, cache) {
  const shown = new Set();
  const visit = (node) => {
    let open = isOpen(node, cache);
    for (const child of node.children) if (visit(nodes.get(child))) open = true;
    if (open) shown.add(node.id);
    return open;
  };
  for (const node of nodes.values()) if (!node.parent) visit(node);
  return shown;
}

/**
 * The repositories of the session's clones that the shortcode map knows
 * (skills#402), matched by the clone's directory name, as `commitOf`
 * matches a commit's clone.
 *
 * @param {{name: string}[]} clones the session's clones
 * @param {object} repos the shortcode map's repositories, by shortcode
 * @returns {string[]} `owner/repo` of each clone the map knows, once each
 */
function clonedRepos(clones, repos) {
  const known = Object.values(repos);
  const found = clones.map((clone) => known.find((name) => name.split("/").pop() === clone.name)).filter(Boolean);
  return [...new Set(found)];
}

/** The thread of each shown root, so empty groups stay out. */
function rootThreads(nodes, shown) {
  return new Set([...nodes.values()].filter((node) => !node.parent && shown.has(node.id)).map((node) => node.thread));
}

/**
 * The result files a run could not read (skills#448): each one that does
 * not parse, whatever the list holds, and each one whose order the list
 * has a line for as `UNKNOWN`.
 *
 * DECISION:SCOPE — a result without a state is named only where its
 * order has a line in the list: an order without one has no line to lose,
 * and a result written before the review driver set `state` would
 * otherwise be named on every turn of every session. The tree holds more
 * than the list shows, as the orders under a finished thread.
 *
 * @param {string[]} unparsed the lines `readOrders` returned
 * @param {object[]} listed the order nodes either part of the list has a line for
 * @param {{refs: object}} cache titles and states
 * @returns {string[]} a line for each such file, each once
 */
function unreadResults(unparsed, listed, cache) {
  const unknown = listed
    .filter((node) => orderState(node, cache) === "UNKNOWN")
    .map((node) => node.result?.fault)
    .filter(Boolean);
  return [...new Set([...unparsed, ...unknown])];
}

/**
 * Build the reference list.
 *
 * DECISION:SCOPE — the first part holds every thread this session wrote
 * to that the ledger does not hold as finished, and under it what is
 * open: a ticket or pull request whose state is open or not yet known,
 * an order whose waybill pull request is, and anything with an open
 * reference beneath it. Commits and comments are not open things, so
 * they appear in the second part only.
 *
 * DECISION:SCOPE — the second part shows what the turn named whatever
 * its state: a named reference with everything beneath it, under the
 * references above it. So the highest level named decides the depth
 * (skills#365): a named ticket brings all its pull requests and their
 * orders, a named pull request comes alone under its ticket, a named
 * order alone under its ticket and pull request. An event the turn
 * appended names what it records, not what its thread owns (skills#376);
 * a thread appears when something under it was named, or when the turn
 * opened it.
 *
 * DECISION:SCOPE — an order whose subject is a ticket, as a build order,
 * stands under the ticket before its pull requests (skills#387): its
 * order file names no pull request.
 *
 * @param {object} turn
 * @param {object[]} turn.events the store's events
 * @param {string} turn.session this conversation's log name
 * @param {string|null} turn.sessionUrl this conversation's URL, for links to other sessions
 * @param {Date|null} turn.turnStart where the turn began
 * @param {string} [turn.transcriptText] the transcript JSONL, read when `transcript` is not given
 * @param {ReturnType<typeof transcriptReader>} [turn.transcript] the run's reader over the
 *   transcript, shared with the run's other passes (skills#456)
 * @param {{name: string, path: string}[]} turn.clones where commits are looked up
 * @param {object} turn.config the waybill's shortcode map
 * @param {string} turn.root the store
 * @param {string} turn.waybillRoot the waybill clone
 * @param {{refs: object, orders: object, turns?: object}} turn.cache titles and states, updated in place
 *   when `read` is given, and what the earlier turns named, updated in place (skills#456)
 * @param {((apiPath: string) => any) | null} turn.read the forge reader, or null to ask the forge nothing
 * @param {string} [turn.now] the time of a read
 * @param {boolean} [turn.buildLookup] false to read no head branch for a build's state
 *   (skills#395); the Stop hook, which reads nothing, leaves it out
 * @param {((method: string, apiPath: string, fields?: string[]) => void) | null} [turn.write]
 *   the forge writer that reconciles the awaits-principal label (skills#435),
 *   used only with `read`; the Stop hook leaves it out and writes nothing
 * DECISION:SCOPE — a reference the forge cannot find stands nowhere,
 * and the list goes on without it (skills#391).
 *
 * DECISION:SCOPE — the first part is the open file's sections, by who
 * has to act, with the tree among them (skills#392): `openSections`.
 *
 * DECISION:SCOPE — the awaits-principal label is reconciled on the
 * open tree's pull requests under a ticket of a thread (skills#435):
 * `reconcileLabels`.
 *
 * @returns {{open: string, tickets: number, turn: string, owed: boolean, note: string|null, unread: string[], missed: string[], lookup: ReturnType<typeof headLookup>, failed: string[], labels: string[]}}
 *   the first part's sections in markdown without the file's heading and
 *   without a trailing newline, "Nothing open in the session." when the
 *   tree is empty;
 *   how many tickets it holds; the second part in markdown with its
 *   heading and without a trailing newline, empty for a session with
 *   nothing to list; whether the turn owes the second part, because it
 *   wrote to a thread or named a reference; why no order was read, when
 *   none could be, and the lines of `unread`; a line for each result
 *   file the run could not read (skills#448); the references the forge answered this run it
 *   cannot find; how the run's build-state lookup went; a line for
 *   each forge read of a cold run's lists, the sections or the label that failed; and a line
 *   for each label added or removed
 */
export function referenceList(turn) {
  const { events, session, turnStart, transcriptText, clones, config, cache, read } = turn;
  const lookup = headLookup(turn.buildLookup !== false);
  if (!turnStart) return { open: NOTHING_OPEN, tickets: 0, turn: "", owed: false, note: null, unread: [], missed: [], lookup, failed: [], labels: [] };
  const now = turn.now ?? new Date().toISOString();
  const reading = sessionOf({ events, session, config });
  const { orders, note: noOrders, unread: unparsed } = readOrders(turn.waybillRoot);
  const orderNames = new Set([...orders.keys(), ...Object.keys(cache.orders)]);
  const waybillName = path.basename(path.resolve(turn.waybillRoot));
  const waybill = Object.values(reading.repos).find((repo) => repo.split("/").pop() === waybillName) ?? null;

  const transcript = turn.transcript ?? transcriptReader(transcriptText);
  // DECISION:SCOPE — a run is cold when the cache holds no turns of the
  // session: neither the local cache nor a stored part knows it
  // (skills#459). A later run reads the few references that are new to
  // it one by one, which is cheaper than a list page.
  const lists = read && !cache.turns?.[session] ? coldLists(read) : null;
  const windows = namedTurns({ reading, transcript, turnStart, cache, config, session });
  const commits = new Map();
  const perWindow = windows.map((window) => namedFrom(reading, window.tokens, { ...window, clones, config, orderNames, commits }));
  const current = windows[windows.length - 1];
  const turnItems = perWindow[perWindow.length - 1];
  const active = activeIn(reading, current);
  const owned = reading.threads.flatMap((slug) => reading.owned.get(slug).map((item) => ({ ...item, thread: slug })));
  const items = [...owned, ...perWindow.flat()];

  const missed = [];
  const build = () => {
    const tree = buildTree({ reading, items, cache, read, orders, waybill, now, lookup, lists });
    missed.push(...tree.missed);
    return tree;
  };
  let { nodes, idOf } = build();
  const cloned = clonedRepos(clones, reading.repos);
  if (read && refreshOpen(cache, treeKeys(nodes), read, turnStart, reading.repoOf, now, waybill, cloned)) ({ nodes, idOf } = build());

  const context = { cache, url: reading.url, sessionLink: sessionLinker(turn.root, turn.sessionUrl) };
  /** Every order either part of the list has a line for. */
  const listed = [];
  const lineIn = (form) => (node, level) => {
    if (node.type === "order") listed.push(node);
    return lineOf(node, form, level);
  };
  const line = lineIn(context);
  // DECISION:SCOPE — every section of the open file takes the file's form,
  // not the tree alone (skills#419): a ticket waiting for an answer or
  // blocked stands open there too, so its line drops OPEN as well.
  const fileLine = lineIn({ ...context, whole: true });

  const states = currentStates(events);
  const open = openNodes(nodes, cache);
  const openThreads = reading.threads.filter((slug) => !TERMINAL.includes(states[slug]));
  const openGroups = openThreads.map((slug) => ({ slug, label: slug }));
  if (rootThreads(nodes, open).has(null)) openGroups.push({ slug: null, label: UNTIED });

  const named = [...turnItems, ...recordedIn(reading, current)].map(idOf);
  const focus = withFamily(nodes, named);
  const focusThreads = rootThreads(nodes, focus);
  const openedNow = openedIn(reading, current);
  const turnGroups = reading.threads
    .filter((slug) => openedNow.has(slug) || focusThreads.has(slug))
    .map((slug) => ({ slug, label: openedNow.has(slug) ? `new thread: ${slug}` : slug }));
  if (focusThreads.has(null)) turnGroups.push({ slug: null, label: UNTIED });

  const owed = active.length > 0 || turnItems.length > 0;
  const tickets = new Set();
  const openLine = (node, level) => {
    if (node.type === "issue") tickets.add(node.id);
    return fileLine(node, level);
  };
  let openText = NOTHING_OPEN;
  const failed = [];
  let sections = null;
  let labelNote = null;
  let labels = [];
  if (openGroups.length) {
    cache.pulls ??= {};
    const tree = renderTree(nodes, open, openGroups, openLine, SECTION_LEVEL + 1).join("\n");
    sections = openSections({
      nodes, open, groups: openGroups, tree, line: fileLine, reading, events, cache, read, waybill, waybillRoot: turn.waybillRoot, now, turnStart,
    });
    openText = sections.text;
    if (sections.reader && turn.write) {
      const inMap = new Set(Object.values(reading.repos));
      const reconciled = reconcileLabels({
        nodes, open, groups: openGroups, cache, reader: sections.reader, read, write: turn.write,
        owned: (repo) => inMap.has(repo), waybillRoot: turn.waybillRoot, waybill, now, turnStart,
      });
      labels = reconciled.changes;
      labelNote = reconciled.note;
      sections.failed.push(...reconciled.failed);
    }
    failed.push(...sections.failed);
  }
  if (lists) failed.unshift(...lists.failed);
  let turnText = "";
  if (openGroups.length || turnGroups.length) {
    const turnTree = turnGroups.length ? renderTree(nodes, focus, turnGroups, line) : ["Nothing named this turn."];
    turnText = [TURN_HEADING, "", ...turnTree].join("\n");
  }
  // Read after both parts are rendered: `listed` then holds every order they name.
  const unread = [...unreadResults(unparsed, listed, cache), ...(sections?.unread ?? [])];
  const note = [noOrders, ...unread, sections?.note, labelNote].filter(Boolean).join("; ") || null;
  return { open: openText, tickets: tickets.size, turn: turnText, owed, note, unread, missed, lookup, failed, labels };
}

/**
 * The references a list names: the first link of each item line, or
 * the line's first word where it has no link. Thread lines are not
 * references, and an order's session link is not its reference.
 *
 * @param {string} list a part of the list, as `referenceList` returns it
 * @returns {string[]}
 */
export function listedReferences(list) {
  const found = [];
  for (const line of list.split("\n")) {
    const item = /^\s+- (?:[A-Z]+: )?(.*)$/.exec(line);
    if (!item) continue;
    const link = /\[[^\]\n]*\]\(([^()\s]+)\)/.exec(item[1]);
    found.push(link ? link[1] : item[1].split(" ")[0]);
  }
  return found;
}

/**
 * The references of `list` that the reply's list leaves out.
 *
 * The reply's list starts at its last **This turn** heading: the first
 * part is in a file, and the reply does not carry it (skills#394). It
 * names a reference when it carries the reference's link, or, for one
 * without a link, its text. A title or a state that differs fails
 * nothing (skills#365).
 *
 * @param {string} reply the reply's text
 * @param {string} list the second part, as `referenceList` returns it as `turn`
 * @returns {string[]} the missing references; every one of them when
 *   the reply carries no list
 */
export function missingReferences(reply, list) {
  const wanted = listedReferences(list);
  const at = reply.lastIndexOf(TURN_HEADING);
  if (at < 0) return wanted;
  const tail = reply.slice(at);
  const links = new Set([...tail.matchAll(/\[[^\]\n]*\]\(([^()\s]+)\)/g)].map((match) => match[1]));
  return wanted.filter((ref) => !links.has(ref) && !(!/^https?:/.test(ref) && tail.includes(ref)));
}
