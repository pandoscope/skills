// The driver's session start (skills#319, step 1 of skills#278).
//
// At SessionStart of a session that a waybill order fired, whatever role the order names,
// the driver writes the result file results/<order id>.json in the clone of the waybill,
// commits that one file and pushes it on the order's branch order/<order id>.
// The file holds the order's id and role, the session's id,
// each checkout's repository and commit, and the state `incomplete`.
// It holds no link to the session: the link is the id behind https://claude.ai/code/,
// and nobody clicks inside a JSON file.
// The driver then posts the session's id and link as one comment on the order's pull request (skills#315),
// with one footer: a line that names the session's id and says the driver posted it, not the model,
// then the attribution line by which thread-ledger tells an agent's post from a human's.
// The session's GitHub route appends that line to a post that lacks it, so a body without it ends in two footers.
// The comment is the one write a worker's session makes to the tracker,
// an exception to decision 81, and the driver makes it, not the worker.
//
// Each step runs whether the other failed or not, and neither is made twice.
// Git decides both, and the start spends no API call to decide:
// the start that finds no result file of this session, on origin's order branch or in the clone,
// is the session's first, makes the result commit and posts the comment.
// A resume, a compaction or a second start finds the file and posts nothing.
// A comment whose post failed is not posted again by a later start; the driver's log names the failure.
// A review session's Stop completes the same file (`completeResult`).

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { ATTRIBUTION_FOOTER } from "../core/attribution.mjs";
import { git } from "./git.mjs";
import { orderOf } from "./order.mjs";

/** @typedef {import("./order.mjs").Order} Order */
/** @typedef {{ session_id: string, session_url: string }} Identity */
/** @typedef {{ repository: string, commit: string }} Checkout */
/**
 * @typedef {object} StartRecord
 * @property {string} order_id
 * @property {string} role
 * @property {string} session_id   the session's id as the session tools take it, session_<id>
 * @property {Checkout[]} checkouts
 * @property {string} state
 */
/** @typedef {(record: Record<string, unknown>) => void} Log */

/**
 * The session's id and link, from the id the harness names.
 * @param {Record<string, string | undefined>} env
 * @returns {Identity}
 * @throws {Error} when CLAUDE_CODE_REMOTE_SESSION_ID is unset or not cse_<id>
 */
export function sessionIdentity(env) {
  const remote = env.CLAUDE_CODE_REMOTE_SESSION_ID ?? "";
  const m = /^cse_(\w+)$/.exec(remote);
  if (!m) {
    const found = remote ? `is "${remote}", not cse_<id>` : "is unset";
    throw new Error(`CLAUDE_CODE_REMOTE_SESSION_ID ${found}: the harness names the session there, and the result file needs its id`);
  }
  const id = `session_${m[1]}`;
  return { session_id: id, session_url: `https://claude.ai/code/${id}` };
}

/**
 * The repository an origin URL names, as owner/name.
 * The URL itself never goes into the result: it can carry the address of the git proxy.
 * @param {string} url the origin's URL or path
 * @returns {string} the URL's last two path parts, without `.git`
 * @throws {Error} when the URL has fewer than two path parts
 */
export function repositoryOf(url) {
  const parts = url.replace(/\/+$/, "").replace(/\.git$/, "").split(/[/:]/).filter(Boolean);
  if (parts.length < 2) throw new Error(`the origin ${url} names no owner/name`);
  return `${parts[parts.length - 2]}/${parts[parts.length - 1]}`;
}

/**
 * Each clone in the directory of the session's clones, with its repository and the commit it stands on.
 * @param {string} root
 * @returns {Checkout[]} sorted by the clone's directory name
 * @throws {Error} naming the clone that has no origin or no commit
 */
export function checkoutsOf(root) {
  const names = fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(root, d.name, ".git")))
    .map((d) => d.name)
    .sort();
  return names.map((name) => {
    const dir = path.join(root, name);
    const origin = git(dir, "remote", "get-url", "origin");
    if (!origin.ok) throw new Error(`the clone ${dir} has no origin: ${origin.err}`);
    const head = git(dir, "rev-parse", "HEAD");
    if (!head.ok) throw new Error(`the clone ${dir} stands on no commit: ${head.err}`);
    return { repository: repositoryOf(origin.out), commit: head.out };
  });
}

/**
 * The result file as the session start writes it.
 * @param {{ orderId: string, role: string, root: string }} order
 * @param {Identity} identity
 * @returns {StartRecord}
 */
export function startRecord(order, identity) {
  return {
    order_id: order.orderId,
    role: order.role,
    session_id: identity.session_id,
    checkouts: checkoutsOf(order.root),
    state: "incomplete",
  };
}

/**
 * A result file's text read as a record of a session, or null.
 * @param {{ ok: boolean, out: string }} shown the output of `git show <rev>:<file>`
 * @returns {StartRecord | null} null when git found no file, or the file is not a JSON object with a session_id
 */
function recordOf(shown) {
  if (!shown.ok) return null;
  try {
    const doc = JSON.parse(shown.out);
    return doc && typeof doc === "object" && typeof doc.session_id === "string" ? doc : null;
  } catch {
    return null;
  }
}

/**
 * The record of the session that the clone of the waybill's HEAD carries, or null.
 * @param {string} waybill @param {string} rel the result file, relative to the clone
 * @returns {StartRecord | null}
 */
export function committedStart(waybill, rel) {
  return recordOf(git(waybill, "show", `HEAD:${rel}`));
}

/** A check of the review driver that did not hold when it published the result (skills#328). @typedef {{ check: string, detail: string }} FailedCheck */

/**
 * The completed result of a review: the reviewer's file with the start's fields and the state `complete`.
 * The start's fields win over what the reviewer wrote under the same names.
 * A link to the session that the reviewer wrote is dropped, as the start writes none.
 * `failed_checks` is the driver's: the reviewer's is dropped,
 * and the driver's is written only when a check failed (skills#328).
 * @param {Record<string, unknown>} doc the result file the reviewer wrote, or the driver completed at an earlier Stop
 * @param {StartRecord} start
 * @param {FailedCheck[]} [failed] each check that did not hold, in the order the driver ran them
 * @returns {Record<string, unknown>} with `failed_checks` only when `failed` is not empty
 */
export function completeResult(doc, start, failed = []) {
  const { session_url: _link, failed_checks: _earlier, ...rest } = doc;
  return {
    ...rest,
    order_id: start.order_id,
    role: start.role,
    session_id: start.session_id,
    checkouts: start.checkouts,
    state: "complete",
    ...(failed.length ? { failed_checks: failed } : {}),
  };
}

/** @typedef {"on origin" | "in the clone" | null} Earlier */

/**
 * Where an earlier start of this session left the result file, from git alone.
 * The clone counts its HEAD and its working tree: a start whose commit failed has written the file.
 * @param {Order} order @param {Identity} identity
 * @returns {Earlier} null when this start is the session's first
 * @throws {Error} with git's own message when origin's order branch cannot be fetched
 */
function earlierStart(order, identity) {
  const { waybill, rel, orderBranch } = order;
  const fetch = git(waybill, "fetch", "-q", "origin", `refs/heads/${orderBranch}`);
  if (!fetch.ok) throw new Error(`git fetch of ${orderBranch}: ${fetch.err}`);
  const ours = (/** @type {StartRecord | null} */ record) => record?.session_id === identity.session_id;
  if (ours(recordOf(git(waybill, "show", `FETCH_HEAD:${rel}`)))) return "on origin";
  const file = path.join(waybill, rel);
  const written = fs.existsSync(file) ? recordOf({ ok: true, out: fs.readFileSync(file, "utf8") }) : null;
  return ours(committedStart(waybill, rel)) || ours(written) ? "in the clone" : null;
}

/**
 * Writes, commits and pushes the start record on the order's branch, unless origin already holds this session's.
 * A commit of this session that a failed push left in HEAD is pushed, not made again.
 * @param {Order} order @param {Identity} identity @param {Earlier} earlier
 * @returns {string} what the step did
 * @throws {Error} with git's own message when the commit or the push fails
 */
function pushStart(order, identity, earlier) {
  const { waybill, rel, orderBranch } = order;
  const ref = `refs/heads/${orderBranch}`;
  if (earlier === "on origin") return "already on origin";
  if (committedStart(waybill, rel)?.session_id !== identity.session_id) {
    const file = path.join(waybill, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(startRecord(order, identity), null, 2)}\n`);
    const add = git(waybill, "add", "--", rel);
    // The subject is the one Stop's publish amends while its commit is unpushed (review-driver.mjs).
    const commit = add.ok ? git(waybill, "commit", "-q", "-m", `result: ${order.orderId}`, "--", rel) : add;
    if (!commit.ok) throw new Error(`git commit of ${rel}: ${commit.err}`);
  }
  const head = git(waybill, "rev-parse", "HEAD").out;
  const push = git(waybill, "push", "-q", "origin", `HEAD:${ref}`);
  const tip = git(waybill, "ls-remote", "origin", ref).out.split(/\s+/)[0];
  if (!push.ok || tip !== head) {
    throw new Error(`git push of ${head.slice(0, 7)}: ${push.err || `origin's ${orderBranch} is not ${head.slice(0, 7)} after the push`}`);
  }
  return "pushed";
}

/**
 * Runs gh with `args`.
 * @param {...string} args
 * @returns {string} stdout
 * @throws {Error} with gh's stderr when gh exits non-zero or cannot start
 */
function gh(...args) {
  const r = spawnSync("gh", args, { encoding: "utf8" });
  if (r.status === 0) return r.stdout ?? "";
  const why = (r.stderr ?? "").trim() || (r.error ? r.error.message : `exit ${r.status}`);
  throw new Error(`gh ${args.slice(0, 3).join(" ")}: ${why}`);
}

/**
 * The pull request the trigger names, as owner/repo and number.
 * @param {Record<string, string | undefined>} env
 * @returns {{ repo: string, n: string }}
 * @throws {Error} when CCR_TRIGGER_REPO or CCR_TRIGGER_PR_NUMBER is unset or malformed
 */
function pullRequestOf(env) {
  const repo = env.CCR_TRIGGER_REPO ?? "";
  const n = env.CCR_TRIGGER_PR_NUMBER ?? "";
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !/^\d+$/.test(n)) {
    throw new Error(`the trigger names no pull request: CCR_TRIGGER_REPO="${repo}", CCR_TRIGGER_PR_NUMBER="${n}"`);
  }
  return { repo, n };
}

/**
 * The comment on the order's pull request: the session's id and link, then one footer.
 * The footer holds the driver's line and then the attribution line,
 * so the session's GitHub route finds the line and appends no second footer.
 * @param {Identity} identity
 * @returns {string}
 */
export function commentBody(identity) {
  const driver = `_Posted by the driver of the session \`${identity.session_id}\`, not by the model._`;
  return `${identity.session_id}\n${identity.session_url}\n\n---\n${driver}\n\n${ATTRIBUTION_FOOTER}`;
}

/**
 * Posts the session's id and link on the order's pull request, when this start is the session's first.
 * The one API call is the post: git decided whether to make it.
 * @param {Record<string, string | undefined>} env @param {Identity} identity @param {Earlier} earlier
 * @returns {string} what the step did
 * @throws {Error} with gh's message when the post fails, or when the trigger names no pull request
 */
function postComment(env, identity, earlier) {
  if (earlier) return `not posted again: an earlier start of this session left the result ${earlier}`;
  const pr = pullRequestOf(env);
  gh("api", "-X", "POST", `repos/${pr.repo}/issues/${pr.n}/comments`, "-f", `body=${commentBody(identity)}`);
  return "posted";
}

/** @param {unknown} err */
function messageOf(err) {
  return err instanceof Error ? err.message : String(err);
}

/**
 * The session start: the result file on the order's branch, then the comment on the order's pull request.
 * Each step's outcome goes to the driver's log; a failed step goes on to the next one.
 * @param {Record<string, string | undefined>} env the hook's environment
 * @param {Log} log appends one record to the driver's log
 * @returns {{ code: number, out: string }} code 0 with no output when no order fired the session
 *   or every step succeeded; code 1 with one line per failure, for the session to read, otherwise
 */
export function startSession(env, log) {
  /** @type {Order | null} */
  let order;
  /** @type {Identity} */
  let identity;
  try {
    order = orderOf(env);
    if (!order) return { code: 0, out: "" };
    identity = sessionIdentity(env);
  } catch (err) {
    const failure = messageOf(err);
    log({ event: "start", step: "order", failure });
    return { code: 1, out: `session start: nothing pushed and nothing posted: ${failure}\n` };
  }
  const found = order;
  const id = identity;
  // A fetch that fails decides nothing: neither step can tell whether an earlier start took it,
  // and a second comment is the failure the decision prevents.
  /** @type {Earlier} */
  let earlier = null;
  let unknown = "";
  try {
    earlier = earlierStart(found, id);
  } catch (err) {
    unknown = messageOf(err);
  }
  const decided = () => {
    if (unknown) throw new Error(unknown);
    return earlier;
  };
  /** @type {[string, string, () => string][]} */
  const steps = [
    ["result", `the result file ${found.rel} was not pushed on ${found.orderBranch} of the waybill`, () => pushStart(found, id, decided())],
    ["comment", "the comment with the session's id was not posted on the order's pull request", () => postComment(env, id, decided())],
  ];
  const lines = [];
  for (const [step, unmet, act] of steps) {
    try {
      log({ event: "start", step, done: act() });
    } catch (err) {
      const failure = messageOf(err);
      log({ event: "start", step, failure });
      lines.push(`session start: ${unmet}: ${failure}`);
    }
  }
  return { code: lines.length ? 1 : 0, out: lines.map((l) => `${l}\n`).join("") };
}
