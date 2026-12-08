// git for the driver: one call, its exit and its output (skills#195, skills#319).

import { spawnSync } from "node:child_process";

/**
 * Runs git in `repo`.
 * @param {string} repo @param {...string} args
 * @returns {{ ok: boolean, out: string, err: string }} the exit, stdout trimmed, and stderr trimmed
 *   (or the spawn error's message when git could not start)
 */
export function git(repo, ...args) {
  const r = spawnSync("git", ["-C", repo, ...args], { encoding: "utf8" });
  const err = (r.stderr ?? "").trim() || (r.error ? r.error.message : "");
  return { ok: r.status === 0, out: (r.stdout ?? "").trim(), err };
}
