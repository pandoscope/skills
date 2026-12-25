// A final result of an implementer, set back to `incomplete` (skills#446).
//
// An earlier Stop may have ended the result of a session that goes on working.
// A turn that ends while a background task runs is no end of that work,
// so the result on the order's branch must not read as one.
// The driver sets `state` to `incomplete`, drops `error` and pushes the file.
// The rest of what the end wrote stays until the next end writes the whole result anew.
//
// DECISION:ARCH — the driver is the second writer of an implementer's `state` on the order's branch,
// beside `pandoscope result end`, which has no command to take a state back.
// The push mirrors that command's (pandoscope, reinset/result_push.py, the authoritative side):
// a commit on the tip of origin's order branch that changes the result file alone,
// made in a worktree of its own, so the clone of the waybill keeps its branch, its index
// and the worker's result file.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { git } from "./git.mjs";
import { sessionIdentity } from "./start.mjs";

/** @typedef {import("./order.mjs").Order} Order */
/** @typedef {{ was: string, sha: string }} Reopened */

/** The states `result end` writes. */
const ENDED = ["complete", "failed"];

/**
 * Runs git in `repo` and returns its output.
 * @param {string} repo @param {...string} args
 * @returns {string} stdout, trimmed
 * @throws {Error} with git's own message when git exits non-zero
 */
function must(repo, ...args) {
  const r = git(repo, ...args);
  if (!r.ok) throw new Error(`git ${args.join(" ")} in ${repo}: ${r.err}`);
  return r.out;
}

/**
 * Commits `doc` as the order's result on `tip` and pushes it on the order's branch.
 * @param {Order} order @param {string} tip the commit origin's order branch stands on
 * @param {Record<string, unknown>} doc the result file
 * @returns {string} the pushed commit
 * @throws {Error} with git's own message when the commit or the push fails
 */
function pushOn(order, tip, doc) {
  const { waybill, rel, orderBranch, orderId } = order;
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "result-reopen-"));
  const work = path.join(scratch, "result");
  try {
    must(waybill, "worktree", "add", "-q", "--detach", work, tip);
    fs.writeFileSync(path.join(work, rel), `${JSON.stringify(doc, null, 2)}\n`);
    must(work, "add", "--", rel);
    must(work, "commit", "-q", "-m", `result: ${orderId}, ${doc.state}`, "--", rel);
    const sha = must(work, "rev-parse", "HEAD");
    must(work, "push", "-q", "origin", `${sha}:refs/heads/${orderBranch}`);
    return sha;
  } finally {
    // Nothing to remove when the add failed; the failure that counts is already thrown.
    git(waybill, "worktree", "remove", "--force", work);
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

/**
 * Sets the session's result on origin's order branch back to `incomplete` when an end made it final.
 * @param {Order} order
 * @param {Record<string, string | undefined>} env the hook's environment
 * @returns {Reopened | null} the state the result had and the pushed commit;
 *   null, nothing pushed, when origin's order branch holds no result file or one that is not final
 * @throws {Error} when origin's order branch cannot be fetched, its result is no JSON,
 *   the final result is another session's, the environment names no session, or the push fails
 */
export function reopenResult(order, env) {
  const { waybill, rel, orderBranch } = order;
  must(waybill, "fetch", "-q", "origin", `refs/heads/${orderBranch}`);
  const tip = must(waybill, "rev-parse", "FETCH_HEAD");
  if (!must(waybill, "ls-tree", "--name-only", tip, "--", rel)) return null;
  const doc = JSON.parse(must(waybill, "show", `${tip}:${rel}`));
  // DECISION:SCOPE — `blocked` stays: `result end` writes only the states in ENDED,
  // so another writer meant it.
  if (!ENDED.includes(doc.state)) return null;
  const { session_id } = sessionIdentity(env);
  if (doc.session_id !== session_id) {
    throw new Error(`the result is the session ${doc.session_id}'s, not ${session_id}'s`);
  }
  const { error: _error, ...rest } = doc;
  return { was: doc.state, sha: pushOn(order, tip, { ...rest, state: "incomplete" }) };
}
