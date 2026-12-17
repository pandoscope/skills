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

import { LedgerError, TERMINAL, currentStates } from "./core.mjs";
import { refreshOpen } from "./references/cache.mjs";
import { TURN_HEADING } from "./references/headings.mjs";
import { activeIn, commitOf, namedIn, openedIn, recordedIn, repliesIn, sessionOf, turnWindows } from "./references/named.mjs";
import { reconcileLabels } from "./references/labels.mjs";
import { readOrders } from "./references/orders.mjs";
import { envOf, recordOf } from "./references/recognize/index.mjs";
import { SECTION_LEVEL, openSections } from "./references/sections.mjs";
import { buildTree, headLookup, isOpen, lineOf, renderTree, treeKeys } from "./references/tree.mjs";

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

/**
 * Every node that is open or has an open descendant.
 *
 * @param {Map<string, object>} nodes the tree
 * @param {{refs: object}} cache the reference cache
 * @param {Set<string>} [skip] the keys of the items that stay out, with everything beneath them
 * @returns {Set<string>} the ids of the nodes
 */
function openNodes(nodes, cache, skip = new Set()) {
  const shown = new Set();
  const visit = (node) => {
    if (skip.has(node.key)) return false;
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

/**
 * The ticket or pull request an item names, as a key of the tree.
 *
 * @param {object} item an item, as `namedIn` returns it
 * @param {Map<string, {subject: string|null}>} orders the waybill clone's orders
 * @param {(name: string) => string} repoOf a repository's `owner/repo` from its shortcode or name
 * @returns {string|null} a `ref` item's key; an `order` item's subject,
 *   when its order file names one; null for any other item
 */
function namedKey(item, orders, repoOf) {
  if (item.type === "ref") return item.key;
  if (item.type !== "order") return null;
  const at = /^(.+)#(\d+)$/.exec(orders.get(item.name)?.subject ?? "");
  return at ? `${repoOf(at[1])}#${at[2]}` : null;
}

/**
 * The keys of every ancestor of the nodes `ids`.
 *
 * @param {Map<string, object>} nodes the tree
 * @param {string[]} ids the ids of the nodes
 * @returns {Set<string>} the key of each ancestor that has one
 */
function ancestorKeys(nodes, ids) {
  const keys = new Set();
  for (const id of ids) {
    for (let up = nodes.get(id)?.parent; up; up = nodes.get(up)?.parent) {
      const key = nodes.get(up)?.key;
      if (key) keys.add(key);
    }
  }
  return keys;
}

/** The thread of each shown root, so empty groups stay out. */
function rootThreads(nodes, shown) {
  return new Set([...nodes.values()].filter((node) => !node.parent && shown.has(node.id)).map((node) => node.thread));
}

/**
 * What the recognizers read with: the shortcode map, the session's
 * clones for commit IDs, and the waybill clone's orders with their
 * subjects, and the orders the cache knows by name alone.
 *
 * @param {object} config the waybill's shortcode map
 * @param {{name: string, path: string}[]} clones the session's clones
 * @param {Map<string, {subject: string|null}>} orders the waybill clone's orders
 * @param {{orders: object}} cache the reference cache
 * @returns {object} what `envOf` returns; each commit ID is looked up once
 */
export function readersOf(config, clones, orders, cache) {
  const subjects = new Map([...orders].map(([name, order]) => [name, order.subject]));
  for (const name of Object.keys(cache.orders)) if (!subjects.has(name)) subjects.set(name, null);
  const commits = new Map();
  const lookup = (hash) => {
    if (!commits.has(hash)) commits.set(hash, commitOf(clones, config, hash));
    return commits.get(hash);
  };
  return envOf(config, { commitOf: lookup, orders: subjects });
}

/**
 * Mark the cache entry of each item that only guesses put in the tree
 * `guessed`, and clear the mark of each item another form reaches.
 *
 * An item the cache holds as found counts as named for later replies,
 * unless only guesses put it there (skills#411): the record leaves a
 * marked entry out, so one guess does not produce the next.
 *
 * @param {{refs: object}} cache updated in place
 * @param {Map<string, object>} nodes the tree of every item, guesses too
 * @param {Map<string, object>} kept the tree of what any form but a guess named
 */
function markGuessed(cache, nodes, kept) {
  const plain = new Set([...kept.values()].map((node) => node.key).filter(Boolean));
  for (const key of new Set([...nodes.values()].map((node) => node.key).filter(Boolean))) {
    const entry = cache.refs[key];
    if (!entry || entry.missing || Boolean(entry.guessed) === !plain.has(key)) continue;
    const { guessed, ...rest } = entry;
    cache.refs[key] = plain.has(key) ? rest : { ...rest, guessed: true };
  }
}

/**
 * Build the reference list.
 *
 * DECISION:SCOPE — the first part holds every thread this session wrote
 * to that the ledger does not hold as finished, and under it what is
 * open: a ticket or pull request whose state is open or not yet known,
 * an order whose waybill pull request is, and anything with an open
 * reference beneath it. Commits and comments are not open things, so
 * they appear in the second part only, and so does an item that only
 * guesses named (skills#411), unless it heads an item another form named.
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
 * @param {string} turn.transcriptText the transcript JSONL
 * @param {{name: string, path: string}[]} turn.clones where commits are looked up
 * @param {object} turn.config the waybill's shortcode map
 * @param {string} turn.root the store
 * @param {string} turn.waybillRoot the waybill clone
 * @param {{refs: object, orders: object}} turn.cache titles and states, updated in place when `read` is given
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
 * @returns {{open: string, tickets: number, turn: string, owed: boolean, note: string|null, missed: string[], lookup: ReturnType<typeof headLookup>, failed: string[], labels: string[]}}
 *   the first part's sections in markdown without the file's heading and
 *   without a trailing newline, "Nothing open in the session." when the
 *   tree is empty;
 *   how many tickets it holds; the second part in markdown with its
 *   heading and without a trailing newline, empty for a session with
 *   nothing to list; whether the turn owes the second part, because it
 *   wrote to a thread or named a reference; why no order was read, when
 *   none could be; the references the forge answered this run it
 *   cannot find; how the run's build-state lookup went; a line for
 *   each forge read of the sections or the label that failed; and a line
 *   for each label added or removed
 */
export function referenceList(turn) {
  const { events, session, turnStart, transcriptText, clones, config, cache, read } = turn;
  const lookup = headLookup(turn.buildLookup !== false);
  if (!turnStart) return { open: NOTHING_OPEN, tickets: 0, turn: "", owed: false, note: null, missed: [], lookup, failed: [], labels: [] };
  const now = turn.now ?? new Date().toISOString();
  const reading = sessionOf({ events, session, config });
  const { orders, note } = readOrders(turn.waybillRoot);
  const waybillName = path.basename(path.resolve(turn.waybillRoot));
  const waybill = Object.values(reading.repos).find((repo) => repo.split("/").pop() === waybillName) ?? null;

  const env = readersOf(config, clones, orders, cache);
  const windows = turnWindows(transcriptText, turnStart);
  // Each window reads with the record of the replies of the windows
  // before it and of the cache (skills#411), the first one too, as the
  // prose check reads.
  let record = recordOf([], env, cache);
  const perWindow = windows.map((window) => {
    const items = namedIn(reading, { ...window, transcriptText, env, record });
    record = recordOf(repliesIn(transcriptText, window), env, cache, record);
    return items;
  });
  const current = windows[windows.length - 1];
  const turnItems = perWindow[perWindow.length - 1];
  const active = activeIn(reading, current);
  const owned = reading.threads.flatMap((slug) => reading.owned.get(slug).map((item) => ({ ...item, thread: slug })));
  const items = [...owned, ...perWindow.flat()];
  // The turn's guess keeps its mark, however earlier replies or a thread
  // named the item; the turn's own naming in another form clears it, an
  // order name's naming of its subject too (skills#411).
  const plain = new Set(turnItems.filter((item) => !item.guess).map((item) => namedKey(item, orders, reading.repoOf)));
  const guessed = new Set(turnItems.filter((item) => item.guess && !plain.has(item.key)).map((item) => item.key));

  // A guess never enters the open list (skills#411): the open part is the
  // tree of what any form but a guess named, and an item only guesses
  // named stays out of it, also where the cache puts it under a ticket.
  const plainItems = items.filter((item) => !item.guess);
  const anyNamed = new Set(plainItems.map((item) => namedKey(item, orders, reading.repoOf)));
  const onlyGuessed = new Set(items.filter((item) => item.guess && !anyNamed.has(item.key)).map((item) => item.key));

  const missedKeys = new Set();
  const build = () => {
    const tree = buildTree({ reading, items, guessed, cache, read, orders, waybill, now, lookup });
    const kept = onlyGuessed.size ? buildTree({ reading, items: plainItems, cache, read, orders, waybill, now, lookup }) : tree;
    for (const key of [...tree.missed, ...kept.missed]) missedKeys.add(key);
    return { nodes: tree.nodes, idOf: tree.idOf, openTree: kept.nodes, keptIdOf: kept.idOf };
  };
  let { nodes, idOf, openTree, keptIdOf } = build();
  const cloned = clonedRepos(clones, reading.repos);
  if (read && refreshOpen(cache, treeKeys(nodes), read, turnStart, reading.repoOf, now, waybill, cloned)) ({ nodes, idOf, openTree, keptIdOf } = build());
  // An item only guesses named that heads an item another form named
  // stays in, as that item's ticket (finding 0 of review_spec-fidelity_opus_sk413_12).
  markGuessed(cache, nodes, openTree);
  const heads = ancestorKeys(openTree, plainItems.map(keptIdOf));
  const leftOut = new Set([...onlyGuessed].filter((key) => !heads.has(key)));
  const missed = [...missedKeys];

  const context = { cache, url: reading.url, sessionLink: sessionLinker(turn.root, turn.sessionUrl) };
  const line = (node, level) => lineOf(node, context, level);
  // DECISION:SCOPE — every section of the open file takes the file's form,
  // not the tree alone (skills#419): a ticket waiting for an answer or
  // blocked stands open there too, so its line drops OPEN as well.
  const fileLine = (node, level) => lineOf(node, { ...context, whole: true }, level);

  const states = currentStates(events);
  const open = openNodes(openTree, cache, leftOut);
  const openThreads = reading.threads.filter((slug) => !TERMINAL.includes(states[slug]));
  const openGroups = openThreads.map((slug) => ({ slug, label: slug }));
  if (rootThreads(openTree, open).has(null)) openGroups.push({ slug: null, label: UNTIED });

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
  let failed = [];
  let notes = note;
  let labels = [];
  if (openGroups.length) {
    cache.pulls ??= {};
    const tree = renderTree(openTree, open, openGroups, openLine, SECTION_LEVEL + 1).join("\n");
    const sections = openSections({
      nodes: openTree, open, groups: openGroups, tree, line: fileLine, reading, events, cache, read, waybill, waybillRoot: turn.waybillRoot, now, turnStart,
    });
    openText = sections.text;
    let labelNote = null;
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
    failed = sections.failed;
    notes = [note, sections.note, labelNote].filter(Boolean).join("; ") || null;
  }
  if (!openGroups.length && !turnGroups.length) return { open: openText, tickets: 0, turn: "", owed, note: notes, missed, lookup, failed, labels };
  const lines = [TURN_HEADING, ""];
  lines.push(...(turnGroups.length ? renderTree(nodes, focus, turnGroups, line) : ["Nothing named this turn."]));
  return { open: openText, tickets: tickets.size, turn: lines.join("\n"), owed, note: notes, missed, lookup, failed, labels };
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
