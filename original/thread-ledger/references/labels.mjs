// The awaits-principal label on ready pull requests (skills#435).
//
// A pull request that waits only for the principal's approval and merge
// carries the label `awaits-principal`, which GitHub Actions can also
// trigger on. `ledger references` reconciles it on the pull requests of
// the open tree that stand under a ticket of a thread: it adds the
// label where one is ready and removes it where one carrying it is not.
// pandoscope/agentic-engineering-template#330 replaces this with the
// waybill's result check; remove the reconcile then.
// Header contract: `../ledger.mjs`.

import { LedgerError } from "../core.mjs";
import { ForgeNotFound, listedSince } from "./cache.mjs";
import { readDispositionFiles } from "./orders.mjs";
import { orderState, treeWalk } from "./tree.mjs";

/** The label, defined by pandoscope/agentic-engineering-template#431. */
export const LABEL = "awaits-principal";

/** The pass of the review that must have run on a ready pull request. */
const SPEC_FIDELITY = "spec-fidelity";

/** What a verdict's check state says, for a line that removes the label. */
const CHECK_REASON = {
  fail: "a check failed",
  pending: "a check still runs",
  none: "no check ran apart from the approval gate",
};

/**
 * The pull requests whose label the reconcile owns: each one the open
 * tree shows under a ticket, in a thread's group, of a repository in
 * the shortcode map, the waybill's included (skills#449).
 *
 * DECISION:SCOPE — an order pull request of the waybill, whose head
 * branch starts with `order/`, is never in scope: the tree shows it as
 * its order, never as a pull request.
 *
 * DECISION:SCOPE — a pull request that only advances the ticket it
 * stands under counts as one that closes it: either way its subject is
 * a ticket of the thread.
 *
 * @param {Map<string, object>} nodes the tree
 * @param {Set<string>} open the ids the tree shows as open
 * @param {{slug: string|null, label: string}[]} groups the open tree's thread lines; a null slug is the group no thread claims
 * @param {(repo: string) => boolean} owned whether the reconcile may touch a repository
 * @returns {object[]} the pull requests' nodes, each once
 */
export function labelScope(nodes, open, groups, owned) {
  const found = new Map();
  let slug = null;
  for (const step of treeWalk(nodes, open, groups)) {
    if (!step.node) {
      slug = step.slug;
      continue;
    }
    const node = step.node;
    if (slug === null || node.type !== "pull" || nodes.get(node.parent)?.type !== "issue") continue;
    if (owned(repoOf(node.key))) found.set(node.key, node);
  }
  return [...found.values()];
}

/** The repository of a key `owner/repo#n`. */
function repoOf(key) {
  return key.replace(/#\d+$/, "");
}

/** The number of a key `owner/repo#n`. */
function numberOf(key) {
  return Number(key.slice(key.lastIndexOf("#") + 1));
}

/** The number of an order's waybill pull request, which grows with every order placed; -1 without one. */
function placed(order) {
  return order.pr ? numberOf(order.pr) : -1;
}

/**
 * The latest spec-fidelity review that has run on a pull request: the
 * one whose waybill pull request was opened last, whatever its result
 * says (skills#449), so a failed review keeps the label off until a
 * later one completes.
 *
 * @param {object} pull the pull request's node
 * @param {Map<string, object>} nodes the tree
 * @returns {object|null} the review's node, or null when none has run
 */
export function latestReview(pull, nodes) {
  const reviews = pull.children
    .map((id) => nodes.get(id))
    .filter((node) => node?.type === "order" && node.review && node.pass === SPEC_FIDELITY);
  reviews.sort((a, b) => placed(b) - placed(a));
  return reviews[0] ?? null;
}

/**
 * Reconcile the label on the pull requests of `labelScope`.
 *
 * A pull request is ready when all of these hold:
 * 1. it is open and not a draft;
 * 2. every check run on its head passed, apart from `merge approval` and `ci-ok`;
 * 3. the forge reports no conflict: its `mergeable_state` is not `dirty`;
 * 4. no open order of the waybill names it as its subject;
 * 5. a spec-fidelity review has run on it, and the disposition file of
 *    the latest one says `review: complete` and has no open entry
 *    (skills#449).
 *
 * The conditions are read in the order 1, 4, 5, 2, 3, so a pull request
 * that the clone's orders already rule out costs no forge read.
 *
 * DECISION:SCOPE — an order is open unless its waybill pull request is
 * closed or merged, as `orderState` says: one whose waybill pull request
 * is not known counts as open, and the pull request is not ready.
 *
 * DECISION:SCOPE — a disposition file that is missing does not answer
 * the review, as for "Ready for your approval" (skills#421), and an
 * entry without a status is open. A file without the `review` field
 * does not say the review completed, so condition 5 fails (skills#449).
 *
 * DECISION:FALLBACK: a read that a verdict needs fails.
 * Missing: the repository's open pull request list this turn, the head's
 * check runs, the pull request itself, or the waybill clone's `origin/main`.
 * In their place: no verdict, so the label stays as it is.
 * Told: a line in `failed`, or `note` for the waybill clone, which
 * `ledger references` prints to stderr.
 * Test: "leaves the label as it is when it cannot read the pull request,
 * names the read on stderr, and exits 0", "leaves the label as it is when
 * it cannot read the check runs" and "leaves the label as it is when the
 * waybill clone has no origin/main, and says so on stderr" in
 * test_reference_labels.mjs.
 *
 * DECISION:FALLBACK: the forge refuses a write of the label.
 * Missing: the label's change on the pull request.
 * In its place: nothing; the next run tries again.
 * Told: a line in `failed`, which `ledger references` prints to stderr.
 * Test: "names a write the forge refuses on stderr, and exits 0" in test_reference_labels.mjs.
 *
 * DECISION:FALLBACK: the read of the label of a repository fails (skills#449).
 * Missing: whether the repository has the label.
 * In its place: no label is added to a pull request there this run;
 * one that carries it can still lose it.
 * Told: a line in `failed`, which `ledger references` prints to stderr.
 * Test: "adds no label when it cannot read the label of the repository,
 * names the read on stderr, and exits 0" in test_reference_labels.mjs.
 *
 * DECISION:FALLBACK: a repository has no label `awaits-principal` (skills#449).
 * Missing: the label, which the labels sync of
 * pandoscope/agentic-engineering-template#431 defines.
 * In its place: no label is added to a pull request there.
 * Told: a line in `failed`, which `ledger references` prints to stderr.
 * Test: "writes nothing to a repository without the label, names it on
 * stderr, and exits 0" in test_reference_labels.mjs.
 *
 * @param {object} input
 * @param {Map<string, object>} input.nodes the tree
 * @param {Set<string>} input.open the ids the tree shows as open
 * @param {{slug: string|null, label: string}[]} input.groups the open tree's thread lines
 * @param {{refs: object, pulls: object, lists?: object}} input.cache the cache, updated in place
 * @param {{checks: (repo: string, key: string) => void}} input.reader the run's section reader
 * @param {(apiPath: string) => any} input.read the forge reader
 * @param {(method: string, apiPath: string, fields?: string[]) => void} input.write the forge writer
 * @param {(repo: string) => boolean} input.owned whether the reconcile may touch a repository
 * @param {string} input.waybillRoot the waybill clone
 * @param {string|null} input.waybill the waybill's repository, `owner/repo`, when known;
 *   its open pull requests are listed here, since the sections list no pull request of it
 * @param {string} input.now the time of the run's reads
 * @param {Date} input.turnStart where the turn began
 * @returns {{changes: string[], failed: string[], note: string|null}}
 *   a line for each label added or removed; a line for each read or write
 *   that failed, and for each repository without the label that a ready
 *   pull request needed; and why no disposition file was read
 */
export function reconcileLabels({ nodes, open, groups, cache, reader, read, write, owned, waybillRoot, waybill, now, turnStart }) {
  const changes = [];
  const failed = [];
  const pulls = labelScope(nodes, open, groups, owned).filter((pull) => cache.refs[pull.key]?.state === "open");
  if (waybill && pulls.some((pull) => repoOf(pull.key) === waybill)) reader.list(waybill);
  const reviews = new Map(pulls.map((pull) => [pull.key, latestReview(pull, nodes)]));
  const names = [...new Set([...reviews.values()].filter(Boolean).map((node) => node.name))];
  const files = readDispositionFiles(waybillRoot, names);
  const note = files === null ? `the waybill clone ${waybillRoot} has no origin/main, so no ${LABEL} label changes on a reviewed pull request` : null;
  const repoLabels = new Map();

  /** Whether a repository has the label, read once per run; null when the read failed. */
  const hasLabel = (repo) => {
    if (!repoLabels.has(repo)) {
      try {
        read(`repos/${repo}/labels/${LABEL}`);
        repoLabels.set(repo, true);
      } catch (error) {
        if (!(error instanceof LedgerError)) throw error;
        if (error instanceof ForgeNotFound) {
          failed.push(`${repo} has no label ${LABEL}, so no pull request there gets it; the labels sync of pandoscope/agentic-engineering-template#431 defines it`);
          repoLabels.set(repo, false);
        } else {
          failed.push(`cannot read the label ${LABEL} of ${repo}, so no pull request there gets it this run: ${error.message}`);
          repoLabels.set(repo, null);
        }
      }
    }
    return repoLabels.get(repo);
  };

  for (const pull of pulls) {
    const repo = repoOf(pull.key);
    if (!listedSince(cache, repo, turnStart)) {
      failed.push(`the open pull requests of ${repo} were not read this turn, so the ${LABEL} label of ${pull.key} stays as it is`);
      continue;
    }
    // Not in this turn's list of open pull requests, which alone records
    // `labels`: no longer open, so left as it is. A check-runs read can
    // make an entry of its own without them.
    if (!Array.isArray(cache.pulls[pull.key]?.labels)) continue;
    const verdict = readiness(pull, { nodes, cache, reader, read, review: reviews.get(pull.key), files, now, failed });
    if (verdict === null) continue;
    const labeled = cache.pulls[pull.key].labels.includes(LABEL);
    const n = numberOf(pull.key);
    try {
      if (verdict.ready && !labeled && hasLabel(repo)) {
        write("POST", `repos/${repo}/issues/${n}/labels`, [`labels[]=${LABEL}`]);
        cache.pulls[pull.key].labels.push(LABEL);
        changes.push(`${LABEL} added to ${pull.key}`);
      } else if (!verdict.ready && labeled) {
        write("DELETE", `repos/${repo}/issues/${n}/labels/${LABEL}`);
        cache.pulls[pull.key].labels = cache.pulls[pull.key].labels.filter((name) => name !== LABEL);
        changes.push(`${LABEL} removed from ${pull.key}: ${verdict.reason}`);
      }
    } catch (error) {
      if (!(error instanceof LedgerError)) throw error;
      failed.push(`cannot change the ${LABEL} label of ${pull.key}, so it stays as it is: ${error.message}`);
    }
  }
  return { changes, failed, note };
}

/**
 * Whether one open pull request is ready, as `reconcileLabels` says.
 *
 * @param {object} pull the pull request's node
 * @param {object} context
 * @returns {{ready: boolean, reason: string|null}|null} why it is not
 *   ready, or null when a read the verdict needs failed
 */
function readiness(pull, { nodes, cache, reader, read, review, files, now, failed }) {
  const no = (reason) => ({ ready: false, reason });
  const repo = repoOf(pull.key);
  const listed = cache.pulls[pull.key];
  if (listed.draft) return no("it is a draft");

  const orders = pull.children.map((id) => nodes.get(id)).filter((node) => node?.type === "order");
  const running = orders.filter((order) => orderState(order, cache) !== "CLOSED").map((order) => order.name);
  if (running.length) return no(`the order${running.length > 1 ? "s" : ""} ${running.join(", ")} ${running.length > 1 ? "are" : "is"} open`);

  if (!review) return no("no spec-fidelity review has run on it");
  if (files === null) return null;
  const file = files.get(review.name);
  if (!file) return no(`the review ${review.name} has no disposition file`);
  if (file.review === null) return no(`the disposition file of ${review.name} does not say how the review ended`);
  if (file.review !== "complete") return no(`the disposition file of ${review.name} says review: ${file.review}`);
  if (file.open.length) return no(`the disposition file of ${review.name} leaves finding ${file.open.join(", ")} open`);

  if (listed.checksAt !== now) reader.checks(repo, pull.key);
  const checks = cache.pulls[pull.key].checks;
  if (!checks) return null;
  if (checks !== "pass") return no(CHECK_REASON[checks]);

  let detail;
  try {
    detail = read(`repos/${repo}/pulls/${numberOf(pull.key)}`);
  } catch (error) {
    if (!(error instanceof LedgerError)) throw error;
    failed.push(`cannot read ${pull.key}, so its ${LABEL} label stays as it is: ${error.message}`);
    return null;
  }
  if (detail?.state !== "open") return null;
  cache.pulls[pull.key].labels = (detail.labels ?? []).map((label) => label.name);
  if (detail.draft === true) return no("it is a draft");
  if (detail.mergeable_state === "dirty") return no("it has a conflict");
  return { ready: true, reason: null };
}
