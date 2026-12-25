// The reference tree: tickets, their pull requests, and the orders
// placed for them (skills#365). Header contract: `../ledger.mjs`.
//
// Built from the items the session named, the cache's titles and
// states, and the waybill clone's orders. Every cached pull request
// whose body closes a ticket of the tree stands under that ticket
// (skills#384), and in a short form under each ticket of the tree it
// only advances (skills#387). With a forge reader, a
// reference the cache lacks is read once and cached, on a cold run from
// the repository's list pages (skills#459); without one, as in
// the Stop hook, it stands without a title or a state. A reference the
// forge cannot find is left out, and the cache remembers the miss
// (skills#391).

import { LedgerError } from "../core.mjs";
import { ForgeNotFound, ForgeRateLimited, issueEntry, pullEntry } from "./cache.mjs";

const STATE = { open: "OPEN", closed: "CLOSED", merged: "MERGED" };

/** The visible characters of a line at the ticket's level (skills#391). */
const BUDGET = 72;

/** How many fewer each level below the ticket's has. */
const STEP = 4;

/** The work branch of a build order `implement_build_<tier>_<code><n>_<k>`: `claude/<code><n>-implement-<k>`. */
const BUILD_NAME = /^implement_build_[^_]+_([a-z]*\d+)_(\d+)$/;

/**
 * A setting's value among `values`, matched without regard to case (skills#401).
 *
 * DECISION:FALLBACK: a value the setting does not take.
 * Missing: the user's meant value.
 * In its place: `fallback`, the value unset means.
 * Told: `notice`, the line `ledger references` prints to stderr, which names the variable,
 * its value and the values it takes.
 * Test: "exits 0, keeps the lookup on and names the variable once on stderr with
 * LEDGER_BUILD_LOOKUP=false (skills#401)" and "exits 0, still names a \"Not Found\" answer
 * and names the variable once on stderr with an unknown value (skills#401)"
 * in test_reference_build_lookup.mjs.
 * The ticket rules that a setting never fails the list: the list is what the reply owes.
 *
 * @param {string} name the variable's name
 * @param {string|undefined} value the variable's value
 * @param {string[]} values the values it takes, in lower case; the first is the default
 * @returns {{value: string, notice: string|null}} the value in lower case, or the default
 *   when unset, empty or unknown; and for an unknown value the line that names it
 */
function setting(name, value, values) {
  const fallback = values[0];
  if (value === undefined || value === "") return { value: fallback, notice: null };
  const lower = value.toLowerCase();
  if (values.includes(lower)) return { value: lower, notice: null };
  const taken = values.map((one) => `\`${one}\``).join(" or ");
  return {
    value: fallback,
    notice: `${name} is ${JSON.stringify(value)}, which it does not take; it takes ${taken}, so it stays ${fallback}`,
  };
}

/**
 * Whether the build-state lookup is on, from `LEDGER_BUILD_LOOKUP` (skills#395, skills#401).
 *
 * @param {string|undefined} value the variable's value
 * @returns {{on: boolean, notice: string|null}} false for `off` in any case, else true;
 *   the line that names an unknown value, which keeps the lookup on
 */
export function buildLookupOn(value) {
  const { value: chosen, notice } = setting("LEDGER_BUILD_LOOKUP", value, ["on", "off"]);
  return { on: chosen === "on", notice };
}

/**
 * Whether a "Not Found" answer to the build-state lookup is named on stderr,
 * from `LEDGER_BUILD_LOOKUP_NOT_FOUND` (skills#399, skills#401).
 *
 * @param {string|undefined} value the variable's value
 * @returns {{named: boolean, notice: string|null}} false for `quiet` in any case, else true;
 *   the line that names an unknown value, which keeps the answer named
 */
export function notFoundNamed(value) {
  const { value: chosen, notice } = setting("LEDGER_BUILD_LOOKUP_NOT_FOUND", value, ["named", "quiet"]);
  return { named: chosen === "named", notice };
}

/**
 * The state of one run's build-state lookup, shared by every tree the run builds (skills#395).
 *
 * @param {boolean} on whether `LEDGER_BUILD_LOOKUP` lets the run read head branches
 * @returns {{on: boolean, limited: boolean, failed: {key: string, message: string, notFound: boolean}[]}}
 *   `limited` once the forge answered a rate limit, and each read that failed,
 *   `notFound` when the forge answered "Not Found"
 */
export function headLookup(on) {
  return { on, limited: false, failed: [] };
}

/**
 * The work branch of a build order (skills#278).
 *
 * @param {string} name the order's name
 * @returns {string|null} `claude/<code><n>-implement-<k>` for
 *   `implement_build_<tier>_<code><n>_<k>`, null for any other name
 */
export function buildBranch(name) {
  const at = BUILD_NAME.exec(name);
  return at ? `claude/${at[1]}-implement-${at[2]}` : null;
}

/**
 * Where an order stands among the orders of one parent (skills#387).
 *
 * @param {{role: string|null, pass: string|null}|undefined} order the order's fields, when the waybill clone holds its file
 * @returns {number} 0 for a review, 1 for a fix, 2 for any other order
 */
function orderRank(order) {
  if (order?.role === "reviewer") return 0;
  if (order?.pass === "fix") return 1;
  return 2;
}

/**
 * The tree of one session.
 *
 * @param {object} input
 * @param {object} input.reading what `sessionOf` returned
 * @param {object[]} input.items every item the session named or owns, in order, each with `thread`
 * @param {{refs: object, orders: object}} input.cache titles and states, updated in place when `read` is given
 * @param {((apiPath: string) => any) | null} input.read the forge reader, or null to read nothing
 * @param {Map<string, object>} input.orders the waybill clone's orders by name
 * @param {string|null} input.waybill the waybill's repository, `owner/repo`, when the shortcode map names it
 * @param {string} input.now the time of a read
 * @param {ReturnType<typeof headLookup>} input.lookup the run's build-state lookup, updated in place
 * @param {ReturnType<typeof import("./lists.mjs").coldLists>|null} [input.lists] the list pages a cold run reads
 *   titles from (skills#459), or null to read each reference on its own
 * @returns {{nodes: Map<string, object>, idOf: (item: object) => string, missed: string[]}}
 *   the nodes by id, each with `parent`, `children` and `thread`, the
 *   id an item maps to, and the references the forge answered it cannot
 *   find in this build, which stand nowhere; a pull request that closes several tickets of
 *   the tree is a child of each, and `parent` names the first; under a
 *   ticket of the tree that it only advances, it has a node of type
 *   `advance` of its own; a pull request that closes no ticket carries
 *   `short`, and its `parent` names the first ticket it advances
 */
export function buildTree({ reading, items, cache, read, orders, waybill, now, lookup, lists = null }) {
  const { repos, ref, repoOf } = reading;
  const inMap = new Set(Object.values(repos));
  const nodes = new Map();
  const missed = [];

  /**
   * The entry of a ticket or pull request from the forge.
   *
   * DECISION:SCOPE — a cold run takes it from the repository's list
   * pages (skills#459). A number the list does not hold is asked for on
   * its own, once: the forge answers for a transferred ticket, which no
   * list of its old repository holds, and only its "Not Found" is a miss.
   */
  const readEntry = (repo, n) => {
    if (lists) {
      // The waybill's pull request list names the head branch, which its issue list does not.
      const pull = repo === waybill ? lists.pull(repo, n) : null;
      if (pull) return pullEntry(pull, repo, repoOf, now);
      const item = lists.issue(repo, n);
      if (item && !(item.pull_request && repo === waybill)) return issueEntry(item, repo, repoOf, now);
    }
    const entry = issueEntry(read(`repos/${repo}/issues/${n}`), repo, repoOf, now);
    // Only the pulls endpoint names the head branch, which says whether
    // a waybill pull request carries an order.
    if (entry.kind === "pull" && repo === waybill) return pullEntry(read(`repos/${repo}/pulls/${n}`), repo, repoOf, now);
    return entry;
  };

  /**
   * The cached entry of a ticket or pull request, read on first appearance.
   *
   * DECISION:FALLBACK: the forge answers that it cannot find the reference (skills#391).
   * Missing: the reference's title, state and kind.
   * In its place: an entry `{missing: true}` in the cache, so no later run asks again,
   * and the tree leaves the reference out.
   * Told: `missed`, which `ledger references` prints to stderr on the run that asked.
   * Test: "prints the known reference, leaves out the unknown one and exits 0"
   * in test_reference_not_found.mjs.
   */
  const entryOf = (key) => {
    if (cache.refs[key] || !read) return cache.refs[key] ?? null;
    const repo = key.replace(/#\d+$/, "");
    // DECISION:SCOPE — a repository outside the shortcode map is outside
    // the org: its references stand without a title or a state, unread.
    if (!inMap.has(repo)) return null;
    const n = key.slice(repo.length + 1);
    let entry;
    try {
      entry = readEntry(repo, Number(n));
    } catch (error) {
      if (!(error instanceof ForgeNotFound)) throw error;
      entry = { missing: true, checked: now };
      missed.push(key);
    }
    cache.refs[key] = entry;
    return entry;
  };

  /** Whether the forge answered that it cannot find a reference. */
  const isMissing = (key) => entryOf(key)?.missing === true;

  /** The key of an order's waybill pull request, looked up on first appearance. */
  const orderPr = (name) => {
    if (name in cache.orders || !read) return cache.orders[name] ?? null;
    if (!waybill) throw new LedgerError(`the order ${name} needs its waybill pull request, and no shortcode maps to the waybill clone`);
    // A cold run reads the waybill's list once for every order (skills#459).
    let found = lists?.pullFrom(waybill, `order/${name}`);
    if (found === undefined) {
      const owner = waybill.split("/")[0];
      const answer = read(`repos/${waybill}/pulls?state=all&head=${owner}:order/${name}`);
      found = Array.isArray(answer) ? answer[0] : null;
    }
    if (!found) return null;
    const key = `${waybill}#${found.number}`;
    cache.refs[key] = pullEntry(found, waybill, repoOf, now);
    cache.orders[name] = key;
    return key;
  };

  const orderOfEntry = (entry) => (entry?.head?.startsWith("order/") ? entry.head.slice("order/".length) : null);

  const add = (id, make) => {
    let node = nodes.get(id);
    if (!node) {
      node = { id, parent: null, children: [], thread: null, ...make() };
      nodes.set(id, node);
    }
    return node;
  };
  const adopt = (parent, child) => {
    if (child.parent || parent.id === child.id) return;
    child.parent = parent.id;
    parent.children.push(child.id);
    parent.thread ??= child.thread;
  };

  /**
   * The node of a ticket or pull request key; an order's waybill pull
   * request becomes the order. Null for a reference the forge cannot find.
   */
  const refNode = (key, sigil, thread) => {
    const entry = entryOf(key);
    if (entry?.missing) return null;
    const name = orderOfEntry(entry);
    if (name) return orderNode(name, thread);
    const [repo, n] = [key.replace(/#\d+$/, ""), Number(key.replace(/^.*#/, ""))];
    const kind = entry?.kind ?? (sigil === "!" ? "pull" : "issue");
    const item = ref(repo, kind === "pull" ? "!" : "#", n);
    const node = add(key, () => ({ type: kind, key, label: item.label, url: reading.url(item.sigil, repo, n) }));
    node.thread ??= thread;
    return node;
  };

  const orderNode = (name, thread) => {
    const node = add(`order:${name}`, () => ({ type: "order", name }));
    node.thread ??= thread;
    return node;
  };

  const canonical = (text) => {
    const at = /^(.+)#(\d+)$/.exec(text ?? "");
    return at ? `${repoOf(at[1])}#${at[2]}` : null;
  };

  /** Tie a node to its parent: a pull request to its ticket, an order to its subject. */
  const place = (node) => {
    if (node.parent) return;
    if (node.type === "pull") {
      const entry = entryOf(node.key);
      const ticket = (entry?.tickets ?? []).find((key) => key !== node.key && !isMissing(key));
      if (!ticket) return;
      adopt(refNode(ticket, "#", node.thread), node);
      // One that closes no ticket stands only in the short form (skills#387).
      node.short = !entry.closes.includes(ticket);
    } else if (node.type === "order") {
      const order = orders.get(node.name);
      const subject = canonical(order?.subject);
      if (!subject) return;
      const parent = refNode(subject, "#", node.thread);
      if (!parent) return;
      adopt(parent, node);
      // A pull request whose body names no ticket takes the order's first ticket.
      const ticket = canonical(order.tickets[0]);
      const owner = ticket ? refNode(ticket, "#", parent.thread) : null;
      if (parent.type === "pull" && !parent.parent && owner && !(entryOf(parent.key)?.tickets ?? []).length) {
        adopt(owner, parent);
      }
    }
  };

  /**
   * Put under a ticket every cached pull request whose body closes or advances it.
   *
   * DECISION:SCOPE — a pull request that closes two tickets of the tree
   * stands under both (skills#384): its own place stays the ticket it
   * closes first, which decides the headings of a turn that named it,
   * and the other ticket lists it as a child too.
   *
   * DECISION:SCOPE — under a ticket of the tree that it only advances, a
   * pull request stands as a short line of its own, which carries no
   * orders (skills#387). A ticket it advances that the tree does not
   * show stays out, as one it closes does, unless it is the ticket the
   * pull request stands under.
   */
  const ticketPulls = (ticket) => {
    for (const [key, entry] of Object.entries(cache.refs)) {
      if (entry.kind !== "pull" || key === ticket.key || !(entry.tickets ?? []).includes(ticket.key)) continue;
      const pull = refNode(key, "!", ticket.thread);
      if (pull?.type !== "pull") continue;
      place(pull);
      if (pull.parent === ticket.id) continue;
      if (!(entry.closes ?? []).includes(ticket.key)) {
        adopt(ticket, add(`advances:${key}:${ticket.key}`, () => ({ type: "advance", key, label: pull.label, url: pull.url })));
      } else if (!ticket.children.includes(pull.id)) {
        ticket.children.push(pull.id);
      }
    }
  };

  for (const item of items) {
    if (item.type === "ref") refNode(item.key, item.sigil, item.thread);
    else if (item.type === "order") orderNode(item.name, item.thread);
    else add(item.url, () => ({ type: "leaf", line: item.line })).thread ??= item.thread;
  }
  // Placing a node can add its parent, and a new ticket or pull request
  // can have orders of its own: repeat until nothing new appears.
  for (let size = -1; size !== nodes.size; ) {
    size = nodes.size;
    for (const node of [...nodes.values()]) place(node);
    for (const node of [...nodes.values()]) if (node.type === "issue") ticketPulls(node);
    for (const order of orders.values()) {
      const subject = canonical(order.subject);
      if (subject && nodes.has(subject)) place(orderNode(order.name, nodes.get(subject).thread));
    }
  }
  /**
   * Whether an open or merged pull request comes from the work branch of
   * a build order whose result stays incomplete (skills#278, skills#391).
   *
   * DECISION:SCOPE — the refresh's list is the issues endpoint, which
   * names no head branch. So the branch of each open or merged pull
   * request that closes or advances the build's subject ticket is read
   * once through the pulls endpoint and kept in the cache, where a head
   * branch never changes: one request per such pull request, ever.
   * `LEDGER_BUILD_LOOKUP=off` turns these reads off; a cached head still counts (skills#395).
   */
  /**
   * Cache the head branch of the pull request `key`, unless the lookup is off or stopped.
   *
   * DECISION:FALLBACK: the head branch of a candidate pull request of a build (skills#395).
   * Missing: the head, because `LEDGER_BUILD_LOOKUP=off`, the forge refused its read,
   * or the forge answered a rate limit earlier in the run.
   * In its place: no head, so the build order shows RUNNING unless another candidate's
   * cached head is its work branch; a failure is cached nowhere, and a later run asks again.
   * Told: each failed read in `lookup.failed`, which `ledger references` prints to stderr,
   * with a line of its own once the rate limit stopped the run's reads;
   * `LEDGER_BUILD_LOOKUP_NOT_FOUND=quiet` leaves out a "Not Found" answer (skills#399).
   * Test: "exits 0, shows RUNNING and names the failure once on stderr when the read hits
   * the rate limit" and "makes no pulls request with LEDGER_BUILD_LOOKUP=off and shows the
   * build order RUNNING" in test_reference_build_lookup.mjs; the quiet "Not Found" by
   * "prints nothing about a \"Not Found\" answer with LEDGER_BUILD_LOOKUP_NOT_FOUND=quiet,
   * exits 0 and shows RUNNING" there.
   */
  const readHead = (key, repo, entry) => {
    if (!lookup.on || lookup.limited || lookup.failed.some((failure) => failure.key === key)) return;
    try {
      cache.refs[key] = { ...entry, head: pullEntry(read(`repos/${repo}/pulls/${key.slice(repo.length + 1)}`), repo, repoOf, now).head };
    } catch (error) {
      if (!(error instanceof LedgerError)) throw error;
      lookup.failed.push({ key, message: error.message, notFound: error instanceof ForgeNotFound });
      if (error instanceof ForgeRateLimited) lookup.limited = true;
    }
  };

  const built = (order) => {
    if (order?.role !== "implementer" || order.pass !== "build" || order.result?.state !== "incomplete") return false;
    const branch = buildBranch(order.name);
    const subject = canonical(order.subject);
    if (!branch || !subject) return false;
    for (const [key, entry] of Object.entries(cache.refs)) {
      if (entry.kind !== "pull" || entry.state === "closed" || !(entry.tickets ?? []).includes(subject)) continue;
      const repo = key.replace(/#\d+$/, "");
      if (!entry.head && read && inMap.has(repo) && repo !== waybill) readHead(key, repo, entry);
      if (cache.refs[key].head === branch) return true;
    }
    return false;
  };

  for (const node of nodes.values()) {
    if (node.type === "order") {
      const order = orders.get(node.name);
      node.pr = orderPr(node.name);
      node.session = order?.session ?? null;
      node.rank = orderRank(order);
      node.review = order?.role === "reviewer";
      node.pass = order?.pass ?? null;
      node.result = order?.result ?? null;
      node.built = built(order);
    }
  }

  /** The node an item stands for. */
  const idOf = (item) => {
    if (item.type === "order") return `order:${item.name}`;
    if (item.type !== "ref") return item.url;
    const name = orderOfEntry(cache.refs[item.key]);
    return name ? `order:${name}` : item.key;
  };
  return { nodes, idOf, missed };
}

/** The keys of every ticket and pull request the tree shows, orders' pull requests included. */
export function treeKeys(nodes) {
  const keys = [];
  for (const node of nodes.values()) {
    if (node.key) keys.push(node.key);
    if (node.pr) keys.push(node.pr);
  }
  return keys;
}

/**
 * Where an order stands (skills#391).
 *
 * DECISION:SCOPE — a result whose state is neither `incomplete` nor
 * `complete` shows that state in capitals: the result schema also knows
 * `failed` and `blocked`, which skills#387 does not name, and a session
 * must not read such an order as running.
 *
 * DECISION:FALLBACK: an order's result file names no state (skills#448).
 * Missing: where the order stands.
 * In its place: `UNKNOWN`, on the order's line, which counts as unfinished: the pull request
 * under it is not ready for approval. An order whose waybill pull request is closed reads
 * `CLOSED` all the same.
 * Told: the line itself, and the line that names the file, which `ledger references` prints to
 * stderr and the Stop hook prints however the turn ends.
 * Test: "checks the turn, shows the order as UNKNOWN and names its file"
 * in test_unreadable_results_at_stop.mjs, and "leaves out a pull request with a fix order
 * whose state is UNKNOWN" in test_reference_sections.mjs.
 *
 * @param {object} node an order's node
 * @param {{refs: object}} cache titles and states
 * @returns {string} `CLOSED` when its waybill pull request is closed or
 *   merged; else `PLACED` without a result file, `DONE` for a complete
 *   result or a build whose work branch has a pull request, `RUNNING`
 *   for an incomplete result, `UNKNOWN` for a result without a state,
 *   and any other result state in capitals
 */
export function orderState(node, cache) {
  const state = node.pr ? cache.refs[node.pr]?.state : undefined;
  if (state === "closed" || state === "merged") return "CLOSED";
  const result = node.result?.state;
  if (!node.result) return "PLACED";
  if (result === "complete") return "DONE";
  if (result === "incomplete") return node.built ? "DONE" : "RUNNING";
  if (!result) return "UNKNOWN";
  return result.toUpperCase();
}

/**
 * A finished review's finding count (skills#391).
 *
 * DECISION:FALLBACK: a complete review's result file holds no `findings` list.
 * Missing: the findings to count.
 * In its place: `findings unknown`, where the count would stand.
 * Told: the order's line itself.
 * Test: "ends a finished review whose result holds no findings list with `findings unknown`"
 * in test_reference_order_states.mjs.
 *
 * @param {number|null} count the result's findings, null when it holds no list
 * @returns {string}
 */
function findingCount(count) {
  if (count === null) return "findings unknown";
  if (count === 0) return "no finding";
  if (count === 1) return "1 finding";
  return `${count} findings`;
}

/**
 * A title cut to fit `room` visible characters (skills#391).
 *
 * @param {string} title the title
 * @param {number} room the characters the line leaves the title
 * @returns {string} the title whole when it fits; else as many of its
 *   words as fit with a closing "…", which counts toward `room`, and
 *   only "…" when not even its first word fits
 */
export function cutTitle(title, room) {
  if (title.length <= room) return title;
  let kept = "";
  for (const word of title.split(" ")) {
    const next = kept ? `${kept} ${word}` : word;
    if (next.length + 1 > room) break;
    kept = next;
  }
  return `${kept}…`;
}

/**
 * A node's line, without its indent.
 *
 * In the turn's list, a title is cut to the line's budget of visible
 * characters, its text without the link's URL: 72 at the ticket's level
 * and 4 fewer at each level below (skills#391). An order's line and the
 * short form carry no title and are never cut.
 *
 * In the open file (`context.whole`), a title stands whole, and an open
 * ticket's line carries no state: every ticket there is open, unless a
 * closed one stands for an open order, which keeps `CLOSED` (skills#419).
 *
 * @param {object} node the node
 * @param {object} context
 * @param {{refs: object}} context.cache titles and states
 * @param {(sigil: string, repo: string, n: number) => string} context.url the link builder
 * @param {(id: string) => string} context.sessionLink the link to a session
 * @param {boolean} [context.whole] true for the open file's form, false or unset for the turn's list
 * @param {number} [level] the node's level, 0 for the tree's top
 * @returns {string} `STATE: [label](url) - title` for a ticket or pull
 *   request, without `OPEN: ` for an open ticket in the open file;
 *   `[label](url) (advances)` for a pull request in the short
 *   form, `STATE: [name](url) -> [session](link)` for an order, which a
 *   finished review ends with ` - <finding count>`, `CLOSED: [name](url)`
 *   for a closed order, `STATE: name - no pull request` for an order
 *   without a waybill pull request, and the item's own line for a commit,
 *   a comment or a bare number; a ticket or pull request without a
 *   cached state has no state
 */
export function lineOf(node, { cache, url, sessionLink, whole = false }, level = 0) {
  if (node.type === "leaf") return node.line;
  if (node.type === "advance" || node.short) return `[${node.label}](${node.url}) (advances)`;
  if (node.type === "order") {
    const repo = node.pr?.replace(/#\d+$/, "");
    const named = node.pr
      ? `[${node.name}](${url("!", repo, Number(node.pr.replace(/^.*#/, "")))})`
      : `${node.name} - no pull request`;
    const state = orderState(node, cache);
    if (state === "CLOSED") return `CLOSED: ${named}`;
    const session = node.session ? ` -> [${node.session}](${sessionLink(node.session)})` : "";
    const count = state === "DONE" && node.review ? ` - ${findingCount(node.result.findings)}` : "";
    return `${state}: ${named}${session}${count}`;
  }
  const entry = cache.refs[node.key];
  const unstated = !entry || (whole && node.type === "issue" && entry.state === "open");
  const stated = (text) => (unstated ? text : `${STATE[entry.state]}: ${text}`);
  const linked = stated(`[${node.label}](${node.url})`);
  if (!entry?.title) return linked;
  if (whole) return `${linked} - ${entry.title}`;
  // The visible text before the title: the state, the label and ` - `.
  const room = BUDGET - STEP * level - stated(node.label).length - 3;
  return `${linked} - ${cutTitle(entry.title, room)}`;
}

/**
 * Whether a node counts as open: its state is open or unknown.
 * A pull request's short line counts as the pull request does.
 *
 * An order is open only through its waybill pull request (skills#376):
 * without one, it is not. Its state on the line does not change that.
 */
export function isOpen(node, cache) {
  if (node.type === "leaf") return false;
  const key = node.type === "order" ? node.pr : node.key;
  if (!key) return false;
  const state = cache.refs[key]?.state;
  return state === undefined || state === "open";
}

/**
 * The children of a node cut to `shown`, in the order the tree prints them.
 *
 * Orders first (skills#387): reviews, then fixes, then any other, each
 * kind by name; then tickets and pull requests in full, in the order
 * first named; then pull requests in the short form, in the same order.
 *
 * @param {Map<string, object>} nodes the tree
 * @param {Set<string>} shown the ids to print
 * @param {string[]} ids the children's ids
 * @returns {object[]} the nodes
 */
export function sortChildren(nodes, shown, ids) {
  const list = ids.map((id) => nodes.get(id)).filter((node) => node && shown.has(node.id));
  const orders = list.filter((node) => node.type === "order").sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
  const short = list.filter((node) => node.type === "advance" || node.short);
  const full = list.filter((node) => node.type !== "order" && !short.includes(node));
  return [...orders, ...full, ...short];
}

/**
 * The steps of a tree cut to `shown`, grouped by thread, in the order
 * the tree prints them: each thread's line, then its roots, each
 * followed by its children (skills#392).
 *
 * @param {Map<string, object>} nodes the tree
 * @param {Set<string>} shown the ids to print
 * @param {{slug: string|null, label: string}[]} threads the thread lines, in order; a null slug is the group of untied references
 * @returns {{node: object|null, slug: string|null, label: string|null, depth: number}[]}
 *   a thread's line with a null `node` and depth 0; a node with its
 *   depth, 1 for a root, and a null `label`
 */
export function treeWalk(nodes, shown, threads) {
  const steps = [];
  const walk = (node, depth) => {
    steps.push({ node, slug: null, label: null, depth });
    for (const child of sortChildren(nodes, shown, node.children)) walk(child, depth + 1);
  };
  const roots = [...nodes.values()].filter((node) => !node.parent).map((node) => node.id);
  for (const { slug, label } of threads) {
    steps.push({ node: null, slug, label, depth: 0 });
    for (const root of sortChildren(nodes, shown, roots)) if (root.thread === slug) walk(root, 1);
  }
  return steps;
}

/**
 * The lines of a tree cut to `shown`, grouped by thread, as `treeWalk` orders them.
 *
 * In the turn's list a thread is a list item and its roots stand one
 * level below it. In the open file a thread is a heading, `heading` hashes
 * deep, and its roots are first-level list items (skills#419); one blank
 * line stands after each heading and before each heading but the first.
 *
 * @param {Map<string, object>} nodes the tree
 * @param {Set<string>} shown the ids to print
 * @param {{slug: string|null, label: string}[]} threads the thread lines, in order; a null slug is the group of untied references
 * @param {(node: object, level: number) => string} line a node's line at its level, 0 for the tree's top
 * @param {number|null} [heading] the level of a thread's heading, or null for a thread as a list item
 * @returns {string[]} the lines, without a trailing blank line
 */
export function renderTree(nodes, shown, threads, line, heading = null) {
  const lines = [];
  const indent = heading === null ? 0 : 1;
  for (const { node, label, depth } of treeWalk(nodes, shown, threads)) {
    if (node) lines.push(`${"  ".repeat(depth - indent)}- ${line(node, depth - 1)}`);
    else if (heading === null) lines.push(`- ${label}`);
    else {
      if (lines.length && lines[lines.length - 1] !== "") lines.push("");
      lines.push(`${"#".repeat(heading)} ${label}`, "");
    }
  }
  while (lines[lines.length - 1] === "") lines.pop();
  return lines;
}
