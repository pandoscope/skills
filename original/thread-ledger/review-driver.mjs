#!/usr/bin/env node
// The review driver — the hooks that make a waybill-fired session a review session (skills#195),
// and the session start of every session a waybill order fired (skills#319).
//
// Handles `SessionStart`, `PreToolUse`, `Stop` and `SessionEnd`.
// The environment registers the first three events (pandoscope/meta, `environment/setup.sh`),
// and not yet `SessionEnd` (pandoscope/meta#321).
// Reads the hook's JSON on stdin.
//
// On `SessionStart` of a session that any waybill order fired, whatever its role,
// the driver pushes the result file with the session's id on the order's branch
// and posts the id on the order's pull request: `order/start.mjs`.
//
//     SessionStart exit 0                 done, or no order fired the session
//                  exit 1 + stdout        a step failed; the session goes on,
//                                         and stdout names the failure
//
// On `Stop` of a session that a waybill order with `role: implementer` fired,
// the driver runs `pandoscope result end`, which pushes the end of the result on the order's branch,
// and reports its outcome in one line: `order/end.mjs` (skills#409).
// It runs at every Stop with no background task still running (skills#446),
// and at the SessionEnd, whatever still ran then. It never blocks a stop.
// At a Stop with a task still running it sets a final result back to `incomplete`: `order/reopen.mjs`.
//
//     Stop         exit 0 + stderr        the end, a failed end, or why nothing is pushed
//     SessionEnd   exit 0 + stderr        the same
//
// A SessionEnd hook gets 1.5 seconds unless its registration sets a `timeout`
// (https://code.claude.com/docs/en/hooks#sessionend-input),
// and the end makes several network calls.
//
// When the waybill order that fired the session names `role: reviewer` with its pass and model tier,
// the session is a review session.
// Otherwise every event exits 0 untouched, and the ledger heartbeat keeps the session.
//
//     PreToolUse   exit 2 + stderr   the call is denied; the reason
//                                    names the rule and the alternative
//     Stop         exit 2 + stderr   the review is not complete; the
//                                    reason names the first unmet
//                                    criterion and the tool or
//                                    command that meets it
//     exit 0                         allowed, or complete
//
// Why two hooks: a Stop hook fires after the turn,
// so it can refuse completion but cannot undo code that ran or a comment that was posted.
// Prohibitions therefore fire before the call,
// and the Stop hook keeps only the completion criterion.
// Policy: `review/policy.mjs`.
//
// The driver's denials and a trace of the session's calls and usage are the measurement this exists for.
// They stay in the session, under the config directory:
// the waybill takes no session transcript, so neither is pushed (skills#292).
//
// The session's one output is the result file results/<id>.json in the clone of the waybill,
// beside the order file orders/<id>.yml.
// At Stop the driver completes that file with the session start's fields and the state `complete`,
// commits it and pushes it on the order's branch order/<id>.
// A valid result is pushed even while a ticket counts as unread, marked in failed_checks (skills#328).
// It creates no branch and no commit in the reviewed repository (skills#292).
//
//     HEARTBEAT_REPO_ROOT   directory holding the session's clones
//     CLAUDE_CODE_REMOTE_SESSION_ID  the session, cse_<id>: the result and
//                           the comment name it session_<id>
//     CCR_TRIGGER_REPO, CCR_TRIGGER_PR_NUMBER  the order's pull request
//     CCR_TRIGGER_HEAD_REF  the order branch, order/<name>; its order
//                           file waybill/orders/<name>.yml names the
//                           tickets the review must read
//     --is-review           exit 0 when the order makes the session a review,
//                           1 otherwise — the sentinel's skip test

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { endResult } from "./order/end.mjs";
import { git } from "./order/git.mjs";
import { orderOf } from "./order/order.mjs";
import { committedStart, completeResult, sessionIdentity, startRecord, startSession } from "./order/start.mjs";
import { findingsProblems, orderRun, orderTickets, ticketsRead, toolVerdict } from "./review/policy.mjs";

const MAX_BLOCKS = 3;

/** @typedef {import("./review/policy.mjs").ReviewRun} ReviewRun */
/**
 * What the platform pipes in — the fields this driver reads.
 * @typedef {object} HookInput
 * @property {string} [hook_event_name]
 * @property {string} [tool_name]
 * @property {Record<string, any>} [tool_input]
 * @property {string} [transcript_path]
 * @property {string} [session_id]
 * @property {boolean} [stop_hook_active]
 * @property {import("./order/end.mjs").BackgroundTask[]} [background_tasks]  Stop only: the tasks still in flight
 */
/**
 * @typedef {object} Ctx
 * @property {string} transcriptText
 * @property {string} logFile           the driver's own observations
 * @property {string} traceFile         the session's calls and usage
 * @property {string} stateFile         the loop guard's memory
 * @property {string} session
 * @property {string | null} orderFile  the waybill order, when one fired the session
 * @property {Record<string, string | undefined>} env  the hook's environment
 */
/**
 * @typedef {object} Failure
 * @property {string} check
 * @property {string} detail
 * @property {string} reason
 * @property {string} [heardAs]  the name the loop guard records the reason under, when not `check`
 */
/** @typedef {{ input: number, output: number, cacheRead: number, cacheCreation: number, messages: number }} Usage */

/** @param {string} name */
function localFile(name) {
  return path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"), name);
}

/** @param {string} file @param {Record<string, unknown>} record */
function appendLog(file, record) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), ...record })}\n`);
}

// -------------------------------------------------------------- trace

/**
 * What the session did, from its transcript: calls and usage per model.
 * @param {string} text
 */
export function traceOf(text) {
  /** @type {{ at: string | null, tool: string, arg: string | null }[]} */
  const calls = [];
  /** @type {Record<string, Usage>} */
  const usage = {};
  let turns = 0;
  for (const line of text.split("\n")) {
    let d;
    try {
      d = JSON.parse(line);
    } catch {
      continue;
    }
    const m = d?.message;
    if (!m || typeof m !== "object") continue;
    if (d.type === "user" && typeof m.content === "string") turns += 1;
    if (d.type !== "assistant") continue;
    const model = m.model ?? "unknown";
    const u = m.usage ?? {};
    const slot = (usage[model] ??= { input: 0, output: 0, cacheRead: 0, cacheCreation: 0, messages: 0 });
    slot.messages += 1;
    slot.input += u.input_tokens ?? 0;
    slot.output += u.output_tokens ?? 0;
    slot.cacheRead += u.cache_read_input_tokens ?? 0;
    slot.cacheCreation += u.cache_creation_input_tokens ?? 0;
    for (const b of m.content ?? []) {
      if (b?.type !== "tool_use") continue;
      const arg =
        b.name === "Bash" ? b.input?.command : (b.input?.file_path ?? b.input?.pattern ?? b.input?.url ?? null);
      calls.push({ at: d.timestamp ?? null, tool: b.name, arg: typeof arg === "string" ? arg.slice(0, 400) : null });
    }
  }
  return { turns, calls, usage };
}

// --------------------------------------------------------------- stop

/**
 * The gh command that reads a ticket, the form the Stop check counts (skills#307).
 * The REST path of the issue, since a cloud session refuses `gh issue view`, which goes through GraphQL (skills#328).
 * @param {string} ticket `owner/repo#n`
 * @returns {string}
 */
function ghRead(ticket) {
  const at = ticket.lastIndexOf("#");
  return `gh api repos/${ticket.slice(0, at)}/issues/${ticket.slice(at + 1)}`;
}

/**
 * The tickets-read check: every ticket the order names was read.
 * @param {Ctx} ctx
 * @returns {Failure | null} null when the session read every ticket, or no order file is found
 */
function unreadTickets(ctx) {
  if (!ctx.orderFile || !fs.existsSync(ctx.orderFile)) return null;
  const read = ticketsRead(ctx.transcriptText);
  const missing = orderTickets(fs.readFileSync(ctx.orderFile, "utf8")).filter((t) => !read.has(t));
  if (!missing.length) return null;
  return {
    check: "tickets-read",
    detail: `unread: ${missing.join(", ")}`,
    reason: [
      "The review is not complete until every ticket the order names was read: the tickets are the specification.",
      "Read each with the GitHub issue read tool, method get, or with the gh command beside it:",
      ...missing.map((t) => `  ${t}  ${ghRead(t)}`),
    ].join("\n"),
  };
}

/**
 * The result file the reviewer wrote, parsed and checked against the contract.
 * @param {ReviewRun} run
 * @returns {{ doc: Record<string, unknown>, failed: null } | { doc: null, failed: Failure }}
 *   `failed` is `result-written` when the file is missing,
 *   `result-valid` when it does not parse or breaks the contract
 */
function checkedResult(run) {
  const file = run.result;
  if (!fs.existsSync(file)) {
    return {
      doc: null,
      failed: {
        check: "result-written",
        detail: `no ${file}`,
        reason:
          `The review is not complete until the result file ${file} exists in the clone of the waybill: ` +
          `a JSON object with order_id ("${run.orderId}"), pr (owner/repo#n), head (the reviewed commit sha), ` +
          `pass ("${run.pass}"), model_tier ("${run.modelTier}") and findings (an array, empty when nothing was found). ` +
          "Write it with the Write tool.",
      },
    };
  }
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    return {
      doc: null,
      failed: {
        check: "result-valid",
        detail: `${file}: ${why}`,
        reason: `The review is not complete until ${file} parses as JSON: ${why}. Rewrite it with the Write tool.`,
      },
    };
  }
  const problems = findingsProblems(doc, run);
  if (problems.length) {
    return {
      doc: null,
      failed: {
        check: "result-valid",
        detail: `${file}: ${problems.join("; ")}`,
        reason: [
          `The review is not complete until ${file} follows the contract:`,
          ...problems.map((p) => `  ${p}`),
          "Fix the file with the Edit tool.",
        ].join("\n"),
      },
    };
  }
  return { doc, failed: null };
}

/**
 * The first unmet completion criterion, or null when the review is complete.
 * Each failure carries the check name, the evidence, and the reason with its command.
 * Once the result validates, the driver completes it with the session start's fields,
 * writes the trace into the session and publishes the result,
 * whatever the tickets-read check says (skills#328).
 * @param {ReviewRun} run
 * @param {Ctx} ctx
 * @returns {Failure | null} the tickets-read failure before a result failure;
 *   a publishing failure before the tickets-read failure of a valid result,
 *   whose reason then says the result is pushed and marked with it
 */
export function stopVerdict(run, ctx) {
  const unread = unreadTickets(ctx);
  const result = checkedResult(run);
  if (!result.doc) return unread ?? result.failed;
  // DECISION:SCOPE — a valid result is pushed at every Stop, while the check that failed still blocks once.
  // #328 asks that a valid result reach the order's branch whatever the other checks say,
  // since one left in the session's container is lost with it.
  // Pushing at the first Stop, not at the release, keeps it even when the session ends before the guarded Stop.
  // The block still asks the reviewer to meet the check; a read on the next Stop pushes the result again, unmarked,
  // so the order's branch may hold two result commits.
  const failed = unread ? [{ check: unread.check, detail: unread.detail }] : [];
  const file = run.result;
  const rel = path.relative(run.waybill, file);
  let start = committedStart(run.waybill, rel);
  if (!start) {
    // DECISION:FALLBACK — missing: the session start's commit of the result in the clone of the waybill
    // (its commit failed, or the session started before the start hook was registered).
    // In its place the driver builds the start's fields at Stop, from the session's environment and clones.
    // The session is not told, since it has nothing to do about it; the driver's log records `start: "built at stop"`.
    // Test: test_start.mjs, "builds the session's fields at Stop when no start commit exists".
    const root = path.dirname(run.waybill);
    start = startRecord({ orderId: run.orderId, role: "reviewer", root }, sessionIdentity(ctx.env));
    appendLog(ctx.logFile, { event: "stop", session: ctx.session, start: "built at stop" });
  }
  fs.writeFileSync(file, `${JSON.stringify(completeResult(result.doc, start, failed), null, 2)}\n`);
  fs.mkdirSync(path.dirname(ctx.traceFile), { recursive: true });
  fs.writeFileSync(ctx.traceFile, `${JSON.stringify(traceOf(ctx.transcriptText), null, 1)}\n`);
  const published = publish(run);
  if (published || !unread) return published;
  // The marked result's reason is a message of its own: a tickets-read block heard before the result existed
  // did not ask for the check in the last reply, so it must not release this one (skills#328).
  return {
    ...unread,
    heardAs: `${unread.check}, result pushed marked`,
    reason: [
      unread.reason,
      `The result is pushed on ${run.orderBranch} of the waybill, marked in failed_checks with ${unread.check}.`,
      "Read the tickets and stop again, and the driver pushes the result without the mark.",
      `If you cannot read them, name ${unread.check} in your last reply as a check the result failed.`,
    ].join("\n"),
  };
}

/**
 * Commits the result file alone in the clone of the waybill and pushes it on the order's branch.
 * The driver publishes, not the reviewer (skills#224): the policy denies the session every git write.
 * Commits only when the file differs from HEAD.
 * A change after a push that did not land amends the result commit that push carried,
 * so a push that did not land adds no second commit to the order's branch.
 * @param {ReviewRun} run
 * @returns {Failure | null} null once origin's order branch is the clone's HEAD;
 *   `result-committed` when git cannot stage or commit the file,
 *   `result-pushed` when the push did not land — each with git's own message
 */
function publish(run) {
  // DECISION:SCOPE — the driver makes the commit of the result, not the worker.
  // #278 leaves that open (decision 93); #292 says the driver commits the file,
  // and the policy denies the session every git write.
  const rel = path.relative(run.waybill, run.result);
  const where = `the waybill (${run.waybill})`;
  const status = git(run.waybill, "status", "--porcelain", "--", rel);
  if (!status.ok) {
    return {
      check: "result-committed",
      detail: `git status in ${run.waybill}: ${status.err}`,
      reason: `The review is not complete: the driver could not read the state of ${rel} in ${where}: ${status.err}. Stop again to retry.`,
    };
  }
  const ref = `refs/heads/${run.orderBranch}`;
  const remoteTip = () => git(run.waybill, "ls-remote", "origin", ref);
  if (status.out.length) {
    const subject = `result: ${run.orderId}`;
    // A tip git cannot read is no proof the commit is unpushed: amend only on a tip read.
    const tip = remoteTip();
    const unpushed =
      tip.ok &&
      git(run.waybill, "log", "-1", "--format=%s").out === subject &&
      git(run.waybill, "rev-parse", "HEAD").out !== tip.out.split(/\s+/)[0];
    const amend = unpushed ? ["--amend"] : [];
    const add = git(run.waybill, "add", "--", rel);
    const commit = add.ok ? git(run.waybill, "commit", "-q", ...amend, "-m", subject, "--", rel) : add;
    if (!commit.ok) {
      return {
        check: "result-committed",
        detail: `commit of ${rel} in ${run.waybill}: ${commit.err}`,
        reason: `The review is not complete: the driver could not commit ${rel} in ${where}: ${commit.err}. Stop again to retry.`,
      };
    }
  }
  const head = git(run.waybill, "rev-parse", "HEAD").out;
  const landed = () => remoteTip().out.split(/\s+/)[0] === head;
  if (landed()) return null;
  const push = git(run.waybill, "push", "-q", "origin", `HEAD:${ref}`);
  if (push.ok && landed()) return null;
  const why = push.err || `origin's ${run.orderBranch} is not ${head.slice(0, 7)} after the push`;
  return {
    check: "result-pushed",
    detail: `push of ${head.slice(0, 7)} to ${run.orderBranch} of ${run.waybill}: ${why}`,
    reason:
      `The review is not complete: the driver's push of ${rel} to ${run.orderBranch} of ${where} did not land: ${why}. ` +
      "Stop again to retry; the principal is told if it persists.",
  };
}

// ---------------------------------------------------------------- end

/**
 * Ends the result of the implementer order that fired the session (skills#409),
 * at a Stop with no background task still running, and at the SessionEnd (skills#446).
 * Reports the outcome in one line on stderr and in the driver's log, and never blocks the stop.
 * @param {HookInput} input
 * @returns {0}
 */
function endImplementer(input) {
  const logFile = localFile("review-driver.jsonl");
  const session = input.session_id ?? "unknown";
  let order;
  try {
    order = orderOf(process.env);
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    process.stderr.write(`The driver could not end the result, nothing is pushed: ${why}. The stop goes on.\n`);
    logEnd(logFile, { event: "end", session, outcome: "not ended", why });
    return 0;
  }
  if (!order || order.role !== "implementer") return 0;
  // DECISION:SCOPE — the SessionEnd ends the result whatever its `reason`, and whatever tasks ran:
  // no later turn is left to end it, and a task that never finishes, a server say,
  // would otherwise keep it `incomplete` for good (skills#446). Its input names no tasks.
  const sessionEnds = input.hook_event_name === "SessionEnd";
  // DECISION:FALLBACK — missing: `background_tasks` in the Stop input
  // (a Claude Code without the field, or its task registry out of reach).
  // In its place the driver ends the result as if no task ran: a result never ended would hide every worker's end.
  // The session is told in the outcome line, and the driver's log records the same line.
  // Test: test_end.mjs, "… when the input lacks background_tasks".
  const known = sessionEnds || Array.isArray(input.background_tasks);
  const tasks = sessionEnds ? [] : (input.background_tasks ?? []);
  const ended = endResult(order, process.env, tasks);
  if (!known) ended.line += " The Stop input has no `background_tasks`, so a task may still run.";
  process.stderr.write(`${ended.line}\n`);
  logEnd(logFile, { event: "end", session, order: order.orderId, outcome: ended.outcome, exit: ended.exit, line: ended.line });
  return 0;
}

/**
 * Logs an end, and never lets a failed write block the stop.
 * DECISION:FALLBACK: missing is a writable driver's log (CLAUDE_CONFIG_DIR a file, or unwritable).
 * In its place nothing runs: only the log line is lost.
 * The session is told by the outcome line, which already went to stderr; the stop goes on with exit 0.
 * Covered by the tests "… when the driver's log cannot be written" in tests/original/review-driver/test_end.mjs.
 * @param {string} file @param {Record<string, unknown>} record
 */
function logEnd(file, record) {
  try {
    appendLog(file, record);
  } catch {
    // The log line is lost; the outcome line is not.
  }
}

// ---------------------------------------------------------------- run

/**
 * @param {string} file
 * @returns {Record<string, { blocks: number, delivered: string[] }>}
 */
function readState(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return {};
  }
}

/**
 * The session's review run and where it came from (review-sessions.md).
 * @param {HookInput} input
 */
function session(input) {
  const transcript = input.transcript_path ?? null;
  const text = transcript && fs.existsSync(transcript) ? fs.readFileSync(transcript, "utf8") : "";
  const repoRoot = process.env.HEARTBEAT_REPO_ROOT || process.env.SESSION_ROOT || null;
  const orderRef = process.env.CCR_TRIGGER_HEAD_REF ?? "";
  const orderFile =
    repoRoot && orderRef.startsWith("order/")
      ? path.join(repoRoot, "waybill", "orders", `${orderRef.slice("order/".length)}.yml`)
      : null;
  const order = orderFile && fs.existsSync(orderFile) ? orderRun(fs.readFileSync(orderFile, "utf8"), orderFile) : null;
  return { text, orderFile, review: order };
}

/** @param {HookInput} input @returns {number} */
export function run(input) {
  if (input.hook_event_name === "SessionStart") {
    const logFile = localFile("review-driver.jsonl");
    const started = startSession(process.env, (record) => appendLog(logFile, { session: input.session_id ?? "unknown", ...record }));
    process.stdout.write(started.out);
    return started.code;
  }
  const { text, orderFile, review } = session(input);
  const ends = input.hook_event_name === "Stop" || input.hook_event_name === "SessionEnd";
  if (!review) return ends ? endImplementer(input) : 0;
  const ctx = {
    orderFile,
    env: process.env,
    transcriptText: text,
    logFile: localFile("review-driver.jsonl"),
    traceFile: localFile("review-trace.json"),
    stateFile: localFile("review-driver-state.json"),
    session: input.session_id ?? "unknown",
  };
  const event = input.hook_event_name;
  if (event === "PreToolUse") {
    const verdict = toolVerdict(input.tool_name ?? "(unnamed tool)", input.tool_input ?? {}, review);
    if (verdict.allow) return 0;
    appendLog(ctx.logFile, {
      event: "deny",
      session: ctx.session,
      tool: input.tool_name,
      arg: JSON.stringify(input.tool_input ?? {}).slice(0, 400),
      why: verdict.why,
    });
    process.stderr.write(
      `${verdict.why}\n\nThis is a ${review.pass} review session (model tier ${review.modelTier}): read-only, ` +
        `one result file, nothing posted. The denial is logged.\n`,
    );
    return 2;
  }
  if (event !== "Stop") return 0;
  const failed = stopVerdict(review, ctx);
  const state = readState(ctx.stateFile);
  const mine = state[ctx.session] ?? { blocks: 0, delivered: [] };
  if (!failed) {
    appendLog(ctx.logFile, { event: "stop", session: ctx.session, verdict: "complete" });
    process.stderr.write(`Review complete: the result is pushed on ${review.orderBranch} of the waybill.\n`);
    return 0;
  }
  const guarded = input.stop_hook_active === true;
  const key = failed.heardAs ?? failed.check;
  const heard = mine.delivered.includes(key);
  if (guarded && (heard || mine.blocks >= MAX_BLOCKS)) {
    appendLog(ctx.logFile, { event: "stop", session: ctx.session, verdict: "released", check: failed.check, detail: failed.detail });
    process.stderr.write(
      `The review is released INCOMPLETE — ${failed.check} is still unmet: ${failed.detail}. Not blocking again.\n`,
    );
    return 0;
  }
  mine.blocks += 1;
  mine.delivered.push(key);
  state[ctx.session] = mine;
  fs.mkdirSync(path.dirname(ctx.stateFile), { recursive: true });
  fs.writeFileSync(ctx.stateFile, JSON.stringify(state, null, 1));
  appendLog(ctx.logFile, { event: "stop", session: ctx.session, verdict: "blocked", check: failed.check, detail: failed.detail });
  process.stderr.write(`${failed.reason}\n`);
  return 2;
}

// ---------------------------------------------------------------- cli

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  /** @type {HookInput} */
  let input = {};
  try {
    const raw = fs.readFileSync(0, "utf8");
    input = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    // Unparsable stdin: treat it as an empty event.
  }
  process.stderr.on("error", (err) => {
    if (err?.code === "EPIPE") process.exit(process.exitCode ?? 0);
    throw err;
  });
  if (process.argv.includes("--is-review")) {
    process.exitCode = session(input).review ? 0 : 1;
  } else {
    try {
      process.exitCode = run(input);
    } catch (err) {
      // A crashed driver must not end a review turn quietly, and must not trap it either:
      // block once, release on the guarded fire.
      if (input.stop_hook_active === true) {
        process.exitCode = 0;
      } else {
        const detail = err instanceof Error ? (err.stack ?? err.message) : String(err);
        process.stderr.write(`The review driver could not check this event:\n\n${detail}\n`);
        process.exitCode = 2;
      }
    }
  }
}
