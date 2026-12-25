// The open file's sections, by who has to act (skills#392).
//
// The file of what is open in the session answers "what do I focus on
// next" when it is ordered by who has to act: what is ready for the
// principal's approval, what waits for the principal's answer, what came
// back to the session, what runs, what is blocked, then the tree as
// before, and last the pull requests that only advance a ticket, in
// full. Header contract: `../ledger.mjs`.

import { RANK, TERMINAL, fold, referenceKind } from "../core.mjs";
import { readDispositions } from "./orders.mjs";
import { buildBranch, orderState, sortChildren, treeWalk } from "./tree.mjs";
import { readPulls } from "./pulls.mjs";

export const READY = "Ready for your approval";
export const WAITING = "Waiting for your answer";
export const RETURNED = "Returned, waiting for the session";
export const RUNNING = "Running";
export const BLOCKED = "Blocked";
export const TREE = "Everything else open";
export const ADVANCE = "Pull requests that only advance";

/** The level of a section's heading; the tree's threads stand one level below (skills#419). */
export const SECTION_LEVEL = 2;

/** The order states of an order that still runs. */
const ACTIVE = ["PLACED", "RUNNING"];
/** The states of an order that keep its pull request from being ready: running, or not known to be done. */
const UNFINISHED = [...ACTIVE, "UNKNOWN"];

/**
 * The sections of the open file.
 *
 * DECISION:SCOPE — "Everything else open" is the tree as before, whole:
 * an item of an earlier section stands there too, under its ticket, so
 * the tree keeps every item's place. The sections above repeat what
 * someone has to act on; a section without an item is left out.
 *
 * DECISION:SCOPE — a subject or an `on` the tree does not hold stands as
 * its bare link, without a state or a title: the list reads the forge
 * for what the session named, and a blocked event names no more than
 * its fields.
 *
 * @param {object} input
 * @param {Map<string, object>} input.nodes the tree
 * @param {Set<string>} input.open the ids the tree shows as open
 * @param {{slug: string|null, label: string}[]} input.groups the tree's thread lines
 * @param {string} input.tree the tree's lines, as `renderTree` printed them
 * @param {(node: object, level: number) => string} input.line a node's line at its level
 * @param {object} input.reading what `sessionOf` returned
 * @param {object[]} input.events the store's events
 * @param {{refs: object, pulls: object}} input.cache titles, states and the open pull requests' branches and checks
 * @param {((apiPath: string) => any) | null} input.read the forge reader, or null to read nothing
 * @param {string|null} input.waybill the waybill's repository, `owner/repo`, when known
 * @param {string} input.waybillRoot the waybill clone
 * @param {string} input.now the time of a read
 * @param {Date} input.turnStart where the turn began
 * @returns {{text: string, failed: string[], note: string|null, unread: string[], reader: ReturnType<typeof readPulls>|null}} the
 *   sections in markdown without a trailing newline; a line for each
 *   forge read that failed, which a later read through `reader` appends
 *   to; why a review's findings do not count as answered: no disposition
 *   file was read, or a closed review's result has no copy; a line for
 *   each copied result that does not parse (skills#448); and the run's
 *   section reader, null when `read` is
 */
export function openSections({ nodes, open, groups, tree, line, reading, events, cache, read, waybill, waybillRoot, now, turnStart }) {
  const steps = treeWalk(nodes, open, groups);
  const position = new Map();
  steps.forEach((step, at) => {
    const id = step.node ? step.node.id : `thread:${step.slug}`;
    if (!position.has(id)) position.set(id, at);
  });
  const shown = steps.filter((step) => step.node).map((step) => step.node);
  const unique = (list) => [...new Set(list)];
  const orderNodes = unique(shown.filter((node) => node.type === "order"));
  const pulls = unique(shown.filter((node) => node.type === "pull"));
  const failed = [];

  const repoOfKey = (key) => key.replace(/#\d+$/, "");
  const inMap = new Set(Object.values(reading.repos));
  const repos = unique(pulls.map((node) => repoOfKey(node.key)).filter((repo) => inMap.has(repo) && repo !== waybill));
  const reader = read ? readPulls(read, cache, now, failed, turnStart) : null;
  if (reader) for (const repo of repos) reader.list(repo);

  const branchOrders = (pull) => {
    const head = cache.pulls[pull.key]?.head;
    const under = pull.children.map((id) => nodes.get(id)).filter((node) => node?.type === "order");
    const built = head ? orderNodes.filter((node) => buildBranch(node.name) === head) : [];
    return unique([...under, ...built]);
  };
  const stateOf = (node) => orderState(node, cache);

  /**
   * The pull requests the forge calls open (skills#421).
   *
   * DECISION:SCOPE — the tree shows a merged or closed pull request
   * that has an open order under it; "Ready for your approval" and the
   * pull requests that only advance read the pull request's own state.
   * One whose state the cache lacks, as one outside the shortcode map,
   * stands in neither: only the forge's `open` counts.
   */
  const openPulls = pulls.filter((pull) => cache.refs[pull.key]?.state === "open");

  // Ready for your approval.
  const reviewsOf = (pull) => pull.children.map((id) => nodes.get(id)).filter((node) => node?.type === "order" && node.review);
  const reviews = unique(openPulls.flatMap(reviewsOf));
  const closed = reviews.filter((node) => stateOf(node) === "CLOSED");
  const owed = reviews.filter((node) => stateOf(node) === "DONE" && (node.result?.findings ?? 0) > 0);
  const { answered, copied, note, unread } = readDispositions(
    waybillRoot,
    [...owed, ...closed].map((node) => node.name),
    closed.map((node) => node.name),
  );
  /**
   * Whether a done or closed review has every finding answered.
   *
   * DECISION:SCOPE — a closed review counts as answered only through
   * its disposition file, which must answer every finding of the result
   * copied to the waybill's main (skills#421): the session closes a
   * review's order once it has copied the result, often before the
   * principal has ruled. Without a disposition file it is not answered,
   * though the copy holds no finding.
   */
  const answeredAll = (review) => {
    const isClosed = stateOf(review) === "CLOSED";
    if (isClosed && !answered.has(review.name)) return false;
    const count = isClosed ? copied.get(review.name) : review.result?.findings;
    if (count === null || count === undefined) return false;
    const done = answered.get(review.name) ?? new Set();
    return Array.from({ length: count }, (_, at) => at).every((at) => done.has(at));
  };
  const candidates = openPulls.filter((pull) => {
    const reviews = reviewsOf(pull);
    if (!reviews.length) return false;
    if (!reviews.every((review) => ["CLOSED", "DONE"].includes(stateOf(review)) && answeredAll(review))) return false;
    return !branchOrders(pull).some((order) => UNFINISHED.includes(stateOf(order)));
  });
  if (reader) for (const pull of candidates) if (repos.includes(repoOfKey(pull.key))) reader.checks(repoOfKey(pull.key), pull.key);
  const ready = candidates.filter((pull) => cache.pulls[pull.key]?.checks === "pass");

  // The edges of what waits for what.
  const folded = fold(events);
  const byName = new Map(folded.map((thread) => [thread.thread, thread]));
  /** An order's name, linked to its waybill pull request where it has one. */
  const orderLink = (node) => {
    if (!node.pr) return node.name;
    const repo = repoOfKey(node.pr);
    return `[${node.name}](${reading.url("!", repo, Number(node.pr.slice(repo.length + 1)))})`;
  };
  /**
   * A thread's name, and the ticket it was opened with where it has one (skills#421).
   *
   * DECISION:SCOPE — a ticket that is no `owner/repo#n` stands as the
   * text the thread holds: the line still names it, without a link.
   */
  const threadLink = (slug) => {
    const ticket = byName.get(slug)?.ticket;
    if (!ticket) return `${slug} (thread)`;
    return `${slug} (thread), ${referenceKind(ticket) === "ticket" ? refLink(ticket) : ticket}`;
  };
  const linkOf = (id) => {
    const node = nodes.get(id);
    if (node?.type === "order") return orderLink(node);
    if (node?.label) return `[${node.label}](${node.url})`;
    if (id.startsWith("order:")) return id.slice("order:".length);
    if (id.startsWith("thread:")) return threadLink(id.slice("thread:".length));
    const repo = repoOfKey(id);
    return reading.ref(repo, "#", Number(id.slice(repo.length + 1))).line;
  };
  const idOfRef = (ref) => {
    const kind = referenceKind(ref);
    if (kind === "order") return `order:${ref}`;
    const at = /^(.+)[#!](\d+)$/.exec(ref);
    return `${reading.repoOf(at[1])}#${at[2]}`;
  };
  /** A reference's link; a pull request the tree does not hold keeps its `!`. */
  const refLink = (ref) => {
    const id = idOfRef(ref);
    if (nodes.has(id) || referenceKind(ref) === "order") return linkOf(id);
    const at = /^(.+)([#!])(\d+)$/.exec(ref);
    return reading.ref(reading.repoOf(at[1]), at[2], Number(at[3])).line;
  };

  const live = folded.filter((thread) => !TERMINAL.includes(thread.state));
  const liveNames = new Set(live.map((thread) => thread.thread));
  const ours = reading.threads.filter((slug) => liveNames.has(slug)).map((slug) => byName.get(slug));

  const items = new Map();
  const waiters = new Map();
  let later = steps.length;
  /** The item of `id`, made once: `text` its line, `thread` the fold's record its rank comes from. */
  const itemOf = (id, text, thread) => {
    if (!items.has(id)) items.set(id, { id, text, thread, at: position.get(id) ?? later++, waits: [], answers: [] });
    return items.get(id);
  };
  const waitsFor = (from, to) => {
    if (!to) return;
    if (!waiters.has(to)) waiters.set(to, new Set());
    waiters.get(to).add(from);
  };
  const nodeText = (node) => line({ ...node, short: false }, 0);
  const threadOf = (node) => byName.get(node.thread) ?? null;

  const waiting = [];
  const blocked = [];
  for (const thread of ours) {
    const edges = [];
    const own = `thread:${thread.thread}`;
    if (thread.blocked) edges.push({ id: own, text: linkOf(own), ...thread.blocked });
    for (const [subject, block] of Object.entries(thread.subjects ?? {})) {
      edges.push({ id: idOfRef(subject), text: refLink(subject), ...block });
    }
    for (const edge of edges) {
      const node = nodes.get(edge.id);
      const item = itemOf(edge.id, node ? nodeText(node) : edge.text, thread);
      if (edge.on === "principal") {
        item.answers.push(edge.what);
        waiting.push(item);
        continue;
      }
      const target = referenceKind(edge.on) ? idOfRef(edge.on) : null;
      waitsFor(edge.id, target);
      item.waits.push(`${target ? refLink(edge.on) : edge.on}: ${edge.what}`);
      blocked.push(item);
    }
    const deps = (thread.deps ?? []).filter((dep) => liveNames.has(dep));
    if (deps.length) {
      const id = `thread:${thread.thread}`;
      const item = itemOf(id, linkOf(id), thread);
      for (const dep of deps) waitsFor(id, `thread:${dep}`);
      item.waits.push(deps.map((dep) => `${dep} (thread)`).join(", "));
      blocked.push(item);
    }
  }
  for (const pull of pulls) {
    const runs = branchOrders(pull).filter((order) => ACTIVE.includes(stateOf(order)));
    const base = cache.pulls[pull.key]?.base;
    const repo = repoOfKey(pull.key);
    const under = base
      ? Object.entries(cache.pulls).find(([key, entry]) => key !== pull.key && repoOfKey(key) === repo && entry.head === base)
      : undefined;
    if (!runs.length && !under) continue;
    const item = itemOf(pull.id, nodeText(pull), threadOf(pull));
    for (const order of runs) {
      waitsFor(pull.id, order.id);
      item.waits.push(`${linkOf(order.id)} (${stateOf(order)})`);
    }
    if (under) {
      const [key] = under;
      waitsFor(pull.id, key);
      const link = nodes.has(key) ? linkOf(key) : reading.ref(repo, "!", Number(key.slice(repo.length + 1))).line;
      item.waits.push(`${link}, whose branch is its base`);
    }
    blocked.push(item);
  }

  const asItems = (list) => list.map((node) => itemOf(node.id, nodeText(node), threadOf(node)));
  const rank = (item) => [
    -(waiters.get(item.id)?.size ?? 0),
    RANK[item.thread?.urgency ?? "normal"],
    RANK[item.thread?.importance ?? "normal"],
    item.at,
  ];
  const ordered = (list) =>
    unique(list).sort((a, b) => {
      const [ka, kb] = [rank(a), rank(b)];
      for (let i = 0; i < ka.length; i += 1) if (ka[i] !== kb[i]) return ka[i] - kb[i];
      return 0;
    });
  const lines = (list, suffix) => ordered(list).map((item) => `- ${item.text}${suffix(item)}`);
  const plain = () => "";

  const advance = openPulls.filter((pull) => pull.short && open.has(pull.id));
  const advanceLines = advance.flatMap((pull) => [
    `- ${nodeText(pull)}`,
    ...sortChildren(nodes, open, pull.children)
      .filter((node) => node.type === "order")
      .map((node) => `  - ${line(node, 1)}`),
  ]);

  const parts = [];
  const section = (title, list) => {
    if (list.length) parts.push(`${"#".repeat(SECTION_LEVEL)} ${title}`, "", ...list, "");
  };
  section(READY, lines(asItems(ready), plain));
  section(WAITING, lines(waiting, (item) => ` - ${item.answers.join("; ")}`));
  section(RETURNED, lines(asItems(orderNodes.filter((node) => stateOf(node) === "DONE")), plain));
  section(RUNNING, lines(asItems(orderNodes.filter((node) => ACTIVE.includes(stateOf(node)))), plain));
  section(BLOCKED, lines(blocked, (item) => ` - waits for ${item.waits.join("; ")}`));
  section(TREE, tree.split("\n"));
  section(ADVANCE, advanceLines);
  return { text: parts.join("\n").trimEnd(), failed, note, unread, reader };
}
