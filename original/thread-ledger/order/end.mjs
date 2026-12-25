// The end of an implementer's result at Stop and at SessionEnd (skills#409).
//
// `pandoscope result end` (pandoscope#175) reads the implementer's work from git
// and pushes the end, `complete` or `failed` with `error`, as one commit on the order's branch.
// The driver runs it at every Stop of an implementer session that an order fired and that has no background task running,
// and at the SessionEnd of that session,
// so a later end overwrites an earlier one,
// and reports its outcome in one line. It never blocks the stop:
//
//     exit 0   the end is pushed, or origin's order branch holds it already
//     exit 2   a `failed` end is pushed; its lines name the causes
//     exit 1   nothing is pushed; its line names the cause
//
// A Stop with a background task still running is no end of the work: the task's result wakes the session again.
// The driver then runs no `result end`, and the result reads `incomplete` (skills#446):
// a final state that an earlier Stop pushed is taken back (`reopen.mjs`).
//
// An older pandoscope has no `result end`: argparse refuses the command with "invalid choice" and exit 2.

import { spawnSync } from "node:child_process";
import path from "node:path";

import { reopenResult } from "./reopen.mjs";

/** @typedef {import("./order.mjs").Order} Order */
/** @typedef {"complete" | "failed" | "not ended" | "no command" | "deferred" | "reopened" | "not reopened"} Outcome */
/**
 * One entry of the Stop input's `background_tasks`, a task still in flight whatever its status
 * (https://code.claude.com/docs/en/hooks#stop-input).
 * @typedef {{ id: string, type: string }} BackgroundTask
 */

/**
 * The command that runs the session's pandoscope.
 * The session's pandoscope is its checkout beside the other clones, run through uv,
 * as the role composer runs it (meta's role-state.sh).
 * @param {Record<string, string | undefined>} env the hook's environment
 * @param {string} root the directory of the session's clones
 * @returns {string[]} the words of REINSET_PANDOSCOPE when it names a command,
 *   `uv run --project <root>/pandoscope --frozen pandoscope` otherwise
 */
export function pandoscopeCommand(env, root) {
  // DECISION:SCOPE — REINSET_PANDOSCOPE replaces the whole command, as REINSET_COMPOSE does for the composer.
  // The katas name a fake pandoscope with it; a session never sets it.
  const named = (env.REINSET_PANDOSCOPE ?? "").trim();
  if (named) return named.split(/\s+/);
  return ["uv", "run", "--project", path.join(root, "pandoscope"), "--frozen", "pandoscope"];
}

/**
 * The lines of an output that carry something, trimmed, without uv's warnings.
 * @param {string} text
 */
function said(text) {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("warning:"));
}

/**
 * A Stop with background tasks still in flight: the result must read `incomplete`.
 * @param {Order} order
 * @param {Record<string, string | undefined>} env the hook's environment
 * @param {BackgroundTask[]} tasks not empty
 * @returns {{ outcome: Outcome, exit: null, line: string }}
 *   `deferred` when the result is not final, nothing pushed;
 *   `reopened` when an earlier end made it final and `incomplete` is pushed;
 *   `not reopened` when the result could not be read or pushed — `line` names the cause
 */
function deferEnd(order, env, tasks) {
  const id = order.orderId;
  const running = `background tasks still run (${tasks.map((t) => `${t.type} ${t.id}`).join(", ")})`;
  try {
    const reopened = reopenResult(order, env);
    if (!reopened) {
      return {
        outcome: "deferred",
        exit: null,
        line: `The driver left the result of ${id} as it is, nothing is pushed: ${running}.`,
      };
    }
    return {
      outcome: "reopened",
      exit: null,
      line: `The driver set the result of ${id} from ${reopened.was} back to incomplete, pushed ${reopened.sha.slice(0, 7)} to ${order.orderBranch}: ${running}.`,
    };
  } catch (err) {
    const why = said(err instanceof Error ? err.message : String(err)).join(" ");
    return {
      outcome: "not reopened",
      exit: null,
      line: `The driver could not set the result of ${id} back to incomplete, nothing is pushed: ${why}; ${running}. The stop goes on.`,
    };
  }
}

/**
 * Runs `pandoscope result end` for the order and reads its outcome,
 * unless a background task of the session still runs.
 * @param {Order} order
 * @param {Record<string, string | undefined>} env the hook's environment
 * @param {BackgroundTask[]} tasks the session's background tasks still in flight, none at the SessionEnd
 * @returns {{ outcome: Outcome, exit: number | null, line: string }}
 *   when `tasks` holds one, what `deferEnd` returns, with a null exit and no `result end` run —
 *   `line` names each task;
 *   `complete` on exit 0;
 *   `failed` on exit 2 with lines of `result end`, a failed end it pushed;
 *   `no command` on exit 2 with argparse's "invalid choice" and no line of `result end`;
 *   `not ended` otherwise, nothing pushed — `line` names the cause
 */
export function endResult(order, env, tasks) {
  if (tasks.length) return deferEnd(order, env, tasks);
  const command = [...pandoscopeCommand(env, order.root), "result", "end", "--session-root", order.root];
  const r = spawnSync(command[0], command.slice(1), { cwd: order.root, env, encoding: "utf8" });
  const out = said(r.stdout ?? "");
  const err = said(r.stderr ?? "");
  const id = order.orderId;
  if (r.error || r.status === null) {
    const why = r.error ? r.error.message : `killed by ${r.signal}`;
    return {
      outcome: "not ended",
      exit: r.status,
      line: `The driver could not end the result of ${id}, nothing is pushed: cannot run ${command.join(" ")}: ${why}.`,
    };
  }
  const ended = out.filter((l) => l.startsWith("result end:"));
  if (r.status === 0) {
    const what = ended.length ? ended.join("; ") : `pandoscope result end printed nothing for ${id}`;
    return { outcome: "complete", exit: 0, line: `The driver ended the result: ${what}.` };
  }
  if (r.status === 2 && ended.length) {
    return {
      outcome: "failed",
      exit: 2,
      line: `The driver pushed a failed end of the result: ${ended.join("; ")}. The stop goes on.`,
    };
  }
  if (r.status === 2 && err.some((l) => l.includes("invalid choice"))) {
    return {
      outcome: "no command",
      exit: 2,
      line: `The session's pandoscope has no \`result end\` command (an older release): the result of ${id} is not ended.`,
    };
  }
  const cause = (ended.length ? ended : [...out, ...err]).join(" ") || `exit ${r.status}`;
  return {
    outcome: "not ended",
    exit: r.status,
    line: `The driver could not end the result of ${id}, nothing is pushed: ${cause}. The stop goes on.`,
  };
}
