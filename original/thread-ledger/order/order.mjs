// The waybill order that fired the session, whatever role it names (skills#319).
//
// A pull request from a branch order/<id> of the waybill fires the session,
// and the harness names that branch in CCR_TRIGGER_HEAD_REF.
// The order file is waybill/orders/<id>.yml in the directory of the session's clones.

import fs from "node:fs";
import path from "node:path";

/**
 * @typedef {object} Order
 * @property {string} root         the directory of the session's clones
 * @property {string} orderId      the order's id, the name of its file
 * @property {string} role         the role the order names
 * @property {string} orderBranch  the order's branch in the waybill, order/<id>
 * @property {string} waybill      the clone of the waybill
 * @property {string} rel          the result file, relative to the clone of the waybill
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
 * The clone of the waybill that holds the order and result files:
 * `waybill` in the directory of the session's clones.
 * @param {Record<string, string | undefined>} env the hook's environment
 * @returns {string | null} the clone's path, or null when neither
 *   HEARTBEAT_REPO_ROOT nor SESSION_ROOT names the directory of the session's clones
 */
export function orderWaybillOf(env) {
  const root = env.HEARTBEAT_REPO_ROOT || env.SESSION_ROOT || "";
  return root ? path.join(root, "waybill") : null;
}

/**
 * The order that fired the session, or null when no order did.
 * @param {Record<string, string | undefined>} env the hook's environment
 * @returns {Order | null} null when CCR_TRIGGER_HEAD_REF is not order/<id>
 * @throws {Error} when the head ref names an order, but no directory of clones is named,
 *   the order file is not in the clone of the waybill, or the order names no role
 */
export function orderOf(env) {
  const ref = env.CCR_TRIGGER_HEAD_REF ?? "";
  if (!ref.startsWith("order/")) return null;
  const waybill = orderWaybillOf(env);
  if (!waybill) {
    throw new Error(`the trigger names ${ref}, but neither HEARTBEAT_REPO_ROOT nor SESSION_ROOT names the directory of the session's clones`);
  }
  const root = path.dirname(waybill);
  const orderId = ref.slice("order/".length);
  const file = path.join(waybill, "orders", `${orderId}.yml`);
  if (!fs.existsSync(file)) {
    throw new Error(`the trigger names ${ref}, but ${file} is not in the clone of the waybill`);
  }
  const role = orderField(fs.readFileSync(file, "utf8"), "role");
  if (!role) throw new Error(`the order ${file} names no role`);
  return { root, orderId, role, orderBranch: ref, waybill, rel: path.join("results", `${orderId}.json`) };
}
