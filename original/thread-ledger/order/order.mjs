// The waybill order that fired the session, whatever role it names (skills#319).
//
// A pull request from a branch order/<id> of the waybill fires the session,
// and the harness names that branch in CCR_TRIGGER_HEAD_REF.
// The order file is orders/<id>.yml on that branch.
// The driver reads it from origin's order branch in the clone of the waybill, never from the working tree:
// before a review of a waybill pull request the composer switches that clone to the pull request's head,
// and the order file leaves the working tree (skills#321).
//
// The session's result file lies in the checkout of the order's branch.
// That checkout is the clone of the waybill,
// unless the order's subject lies in the waybill, whose clone the composer then switches.
// For such an order the checkout is a worktree of the clone at <clones>/.order-checkout.

import fs from "node:fs";
import path from "node:path";

import { git } from "./git.mjs";

/** The worktree of the order's branch, beside the clones, for an order whose subject lies in the waybill. */
export const ORDER_CHECKOUT = ".order-checkout";

/**
 * @typedef {object} Order
 * @property {string} root         the directory of the session's clones
 * @property {string} orderId      the order's id, the name of its file
 * @property {string} role         the role the order names
 * @property {string} orderBranch  the order's branch in the waybill, order/<id>
 * @property {string} waybill      the clone of the waybill
 * @property {string} checkout     the checkout of the order's branch: the clone of the waybill,
 *                                 or the worktree <root>/.order-checkout when the subject lies in the waybill
 * @property {string} text         the order file, read from origin's order branch
 * @property {string} rel          the result file, relative to the checkout
 */

/**
 * One top-level scalar of an order file, unquoted and without its comment.
 * The order schema keeps these keys flat, so no YAML parser is loaded.
 * @param {string} orderText the order file, YAML
 * @param {string} key
 * @returns {string} the value, or "" when the order does not name the key
 */
export function orderField(orderText, key) {
  const m = new RegExp(`^${key}:[ \\t]*(.*)$`, "m").exec(orderText);
  return m ? m[1].replace(/\s+#.*$/, "").trim().replace(/^["']|["']$/g, "") : "";
}

/**
 * The order file as origin's order branch holds it in the clone of the waybill,
 * whatever the clone's working tree holds.
 * @param {string} waybill the clone of the waybill
 * @param {string} orderId
 * @returns {string} the order file's text
 * @throws {Error} naming the file and the branch, with git's own message, when the clone holds no such file there
 */
export function orderText(waybill, orderId) {
  const file = `orders/${orderId}.yml`;
  const ref = `refs/remotes/origin/order/${orderId}`;
  const shown = git(waybill, "show", `${ref}:${file}`);
  if (!shown.ok) {
    throw new Error(`the order file ${file} cannot be read from ${ref} in the clone of the waybill ${waybill}: ${shown.err}`);
  }
  return shown.out;
}

/**
 * The name of the repository an order's subject lies in.
 * @param {string} text the order file
 * @param {string} file the order file's name, for the message
 * @returns {string} `name` of the subject `owner/name#n`
 * @throws {Error} when the order names no subject of that form
 */
function subjectRepository(text, file) {
  const subject = orderField(text, "subject");
  const m = /^[\w.-]+\/([\w.-]+)#\d+$/.exec(subject);
  if (!m) throw new Error(`the order ${file} names no subject owner/repo#n: subject is "${subject}"`);
  return m[1];
}

/**
 * The checkout of the order's branch, made when it is missing.
 * The composer switches the clone `<root>/<name>` of the subject's repository (pandoscope's reinset/review.py),
 * so an order whose subject lies in the waybill gets a detached worktree of origin's order branch beside the clones.
 * Every other order keeps the clone of the waybill.
 * @param {string} root @param {string} waybill @param {string} orderId @param {string} subjectName
 * @returns {string} the checkout's directory
 * @throws {Error} with git's own message when the worktree cannot be added
 */
function checkoutOf(root, waybill, orderId, subjectName) {
  // DECISION:SCOPE — skills#321 asks that the driver push the result on the order's branch,
  // and leaves open where the result lies while the clone of the waybill stands on the reviewed head.
  // A worktree keeps the reviewed tree clean and the start's and Stop's git steps unchanged.
  // Only an order whose subject lies in the waybill gets one, so every other order keeps its result path.
  if (path.join(root, subjectName) !== waybill) return waybill;
  const dir = path.join(root, ORDER_CHECKOUT);
  if (fs.existsSync(path.join(dir, ".git"))) return dir;
  // A worktree whose directory went away stays registered until pruned, and blocks the add.
  git(waybill, "worktree", "prune");
  const added = git(waybill, "worktree", "add", "-q", "--detach", dir, `refs/remotes/origin/order/${orderId}`);
  if (!added.ok) throw new Error(`git worktree add of order/${orderId} at ${dir}: ${added.err}`);
  return dir;
}

/**
 * The order that fired the session, or null when no order did.
 * Adds the worktree of the order's branch when the order needs one and it is missing.
 * @param {Record<string, string | undefined>} env the hook's environment
 * @returns {Order | null} null when CCR_TRIGGER_HEAD_REF is not order/<id>
 * @throws {Error} when the head ref names an order, but no directory of clones is named,
 *   the order file cannot be read from origin's order branch, the order names no role or no subject,
 *   or the worktree of the order's branch cannot be added
 */
export function orderOf(env) {
  const ref = env.CCR_TRIGGER_HEAD_REF ?? "";
  if (!ref.startsWith("order/")) return null;
  const orderId = ref.slice("order/".length);
  const file = `orders/${orderId}.yml`;
  const root = env.HEARTBEAT_REPO_ROOT || env.SESSION_ROOT || "";
  if (!root) {
    throw new Error(`the order file ${file} cannot be read: the trigger names ${ref}, but neither HEARTBEAT_REPO_ROOT nor SESSION_ROOT names the directory of the session's clones`);
  }
  const waybill = path.join(root, "waybill");
  const text = orderText(waybill, orderId);
  const role = orderField(text, "role");
  if (!role) throw new Error(`the order ${file} names no role`);
  const checkout = checkoutOf(root, waybill, orderId, subjectRepository(text, file));
  return { root, orderId, role, orderBranch: ref, waybill, checkout, text, rel: path.join("results", `${orderId}.json`) };
}
