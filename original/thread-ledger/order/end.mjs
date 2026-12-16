// The end of an implementer's result at Stop (skills#409).
//
// `pandoscope result end` (pandoscope#175) reads the implementer's work from git
// and pushes the end, `complete` or `failed` with `error`, as one commit on the order's branch.
// The driver runs it at every Stop of an implementer session that an order fired,
// and reports its outcome in one line.

/** @typedef {import("./order.mjs").Order} Order */

/**
 * The command that runs the session's pandoscope.
 * @param {Record<string, string | undefined>} env the hook's environment
 * @param {string} root the directory of the session's clones
 * @returns {string[]}
 */
export function pandoscopeCommand(env, root) {
  throw new Error(`not built yet (skills#409): ${Object.keys(env).length} ${root}`);
}

/**
 * Runs `pandoscope result end` for the order and reads its outcome.
 * @param {Order} order
 * @param {Record<string, string | undefined>} env the hook's environment
 * @returns {{ outcome: "complete" | "failed" | "not ended" | "no command", line: string }}
 */
export function endResult(order, env) {
  throw new Error(`not built yet (skills#409): ${order.orderId} ${Object.keys(env).length}`);
}
