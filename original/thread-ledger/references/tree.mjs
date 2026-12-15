// The reference tree: tickets, their pull requests, and the orders
// placed for them (skills#365). Header contract: `../ledger.mjs`.
//
// Built from the items the session named, the cache's titles and
// states, and the waybill clone's orders. Every cached pull request
// whose body closes a ticket of the tree stands under that ticket
// (skills#384), and in a short form under each ticket of the tree it
// only advances (skills#387). With a forge reader, a
// reference the cache lacks is read once and cached; without one, as in
// the Stop hook, it stands without a title or a state.

import { LedgerError } from "../core.mjs";
import { issueEntry, pullEntry } from "./cache.mjs";

const STATE = { open: "OPEN", closed: "CLOSED", merged: "MERGED" };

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
 * @returns {{nodes: Map<string, object>, idOf: (item: object) => string}}
 *   the nodes by id, each with `parent`, `children` and `thread`, and the
 *   id an item maps to; a pull request that closes several tickets of
 *   the tree is a child of each, and `parent` names the first; under a
 *   ticket of the tree that it only advances, it has a node of type
 *   `advance` of its own; a pull request that closes no ticket carries
 *   `short`, and its `parent` names the first ticket it advances
 */
export function buildTree({ reading, items, cache, read, orders, waybill, now }) {
  const { repos, ref, repoOf } = reading;
  const inMap = new Set(Object.values(repos));
  const nodes = new Map();

  /** The cached entry of a ticket or pull request, read on first appearance. */
  const entryOf = (key) => {
    if (cache.refs[key] || !read) return cache.refs[key] ?? null;
    const repo = key.replace(/#\d+$/, "");
    // DECISION:SCOPE — a repository outside the shortcode map is outside
    // the org: its references stand without a title or a state, unread.
    if (!inMap.has(repo)) return null;
    const n = key.slice(repo.length + 1);
    let entry = issueEntry(read(`repos/${repo}/issues/${n}`), repo, repoOf, now);
    // Only the pulls endpoint names the head branch, which says whether
    // a waybill pull request carries an order.
    if (entry.kind === "pull" && repo === waybill) entry = pullEntry(read(`repos/${repo}/pulls/${n}`), repo, repoOf, now);
    cache.refs[key] = entry;
    return entry;
  };

  /** The key of an order's waybill pull request, looked up on first appearance. */
  const orderPr = (name) => {
    if (name in cache.orders || !read) return cache.orders[name] ?? null;
    if (!waybill) throw new LedgerError(`the order ${name} needs its waybill pull request, and no shortcode maps to the waybill clone`);
    const owner = waybill.split("/")[0];
    const found = read(`repos/${waybill}/pulls?state=all&head=${owner}:order/${name}`);
    if (!Array.isArray(found) || !found.length) return null;
    const key = `${waybill}#${found[0].number}`;
    cache.refs[key] = pullEntry(found[0], waybill, repoOf, now);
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

  /** The node of a ticket or pull request key; an order's waybill pull request becomes the order. */
  const refNode = (key, sigil, thread) => {
    const entry = entryOf(key);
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
      const ticket = (entry?.tickets ?? []).find((key) => key !== node.key);
      if (!ticket) return;
      adopt(refNode(ticket, "#", node.thread), node);
      // One that closes no ticket stands only in the short form (skills#387).
      node.short = !entry.closes.includes(ticket);
    } else if (node.type === "order") {
      const order = orders.get(node.name);
      const subject = canonical(order?.subject);
      if (!subject) return;
      const parent = refNode(subject, "#", node.thread);
      adopt(parent, node);
      // A pull request whose body names no ticket takes the order's first ticket.
      const ticket = canonical(order.tickets[0]);
      if (parent.type === "pull" && !parent.parent && ticket && !(entryOf(parent.key)?.tickets ?? []).length) {
        adopt(refNode(ticket, "#", parent.thread), parent);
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
      if (pull.type !== "pull") continue;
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
  for (const node of nodes.values()) {
    if (node.type === "order") {
      node.pr = orderPr(node.name);
      node.session = orders.get(node.name)?.session ?? null;
      node.rank = orderRank(orders.get(node.name));
    }
  }

  /** The node an item stands for. */
  const idOf = (item) => {
    if (item.type === "order") return `order:${item.name}`;
    if (item.type !== "ref") return item.url;
    const name = orderOfEntry(cache.refs[item.key]);
    return name ? `order:${name}` : item.key;
  };
  return { nodes, idOf };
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
 * A node's line, without its indent.
 *
 * @param {object} node the node
 * @param {object} context
 * @param {{refs: object}} context.cache titles and states
 * @param {(sigil: string, repo: string, n: number) => string} context.url the link builder
 * @param {(id: string) => string} context.sessionLink the link to a session
 * @returns {string} `STATE: [label](url) - title` for a ticket or pull
 *   request, `[label](url) (advances)` for a pull request in the short
 *   form, `STATE: [name](url) -> [session](link)` for an order,
 *   `name - no pull request` for an order without a waybill pull request,
 *   and the item's own line for a commit, a comment or a bare number;
 *   without a cached state, the line has no state
 */
export function lineOf(node, { cache, url, sessionLink }) {
  if (node.type === "leaf") return node.line;
  if (node.type === "advance" || node.short) return `[${node.label}](${node.url}) (advances)`;
  const stated = (entry, text) => (entry ? `${STATE[entry.state]}: ${text}` : text);
  if (node.type === "order") {
    const entry = node.pr ? cache.refs[node.pr] : null;
    const repo = node.pr?.replace(/#\d+$/, "");
    const named = node.pr
      ? `[${node.name}](${url("!", repo, Number(node.pr.replace(/^.*#/, "")))})`
      : `${node.name} - no pull request`;
    const session = node.session ? ` -> [${node.session}](${sessionLink(node.session)})` : "";
    return `${stated(entry, named)}${session}`;
  }
  const entry = cache.refs[node.key];
  const title = entry?.title ? ` - ${entry.title}` : "";
  return `${stated(entry, `[${node.label}](${node.url})`)}${title}`;
}

/**
 * Whether a node counts as open: its state is open or unknown.
 * A pull request's short line counts as the pull request does.
 *
 * An order is open only through its waybill pull request (skills#376):
 * without one, it is not.
 */
export function isOpen(node, cache) {
  if (node.type === "leaf") return false;
  const key = node.type === "order" ? node.pr : node.key;
  if (!key) return false;
  const state = cache.refs[key]?.state;
  return state === undefined || state === "open";
}

/**
 * The lines of a tree cut to `shown`, grouped by thread.
 *
 * Children follow their parent indented (skills#387): orders first,
 * reviews, then fixes, then any other, each kind by name; then tickets
 * and pull requests in full, in the order first named; then pull
 * requests in the short form, in the same order.
 *
 * @param {Map<string, object>} nodes the tree
 * @param {Set<string>} shown the ids to print
 * @param {{slug: string|null, label: string}[]} threads the thread lines, in order; a null slug is the group of untied references
 * @param {(node: object) => string} line a node's line
 * @returns {string[]}
 */
export function renderTree(nodes, shown, threads, line) {
  const out = [];
  const sorted = (ids) => {
    const list = ids.map((id) => nodes.get(id)).filter((node) => node && shown.has(node.id));
    const orders = list.filter((node) => node.type === "order").sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
    const short = list.filter((node) => node.type === "advance" || node.short);
    const full = list.filter((node) => node.type !== "order" && !short.includes(node));
    return [...orders, ...full, ...short];
  };
  const walk = (node, depth) => {
    out.push(`${"  ".repeat(depth)}- ${line(node)}`);
    for (const child of sorted(node.children)) walk(child, depth + 1);
  };
  const roots = [...nodes.values()].filter((node) => !node.parent).map((node) => node.id);
  for (const { slug, label } of threads) {
    out.push(`- ${label}`);
    for (const root of sorted(roots)) if (root.thread === slug) walk(root, 1);
  }
  return out;
}
