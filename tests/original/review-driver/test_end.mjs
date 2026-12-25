// The end of an implementer's result at Stop (skills#409).
//
// At Stop of an implementer session that an order fired, the driver runs `pandoscope result end`
// and reports its outcome in one line, never blocking the stop.
// Staged with real clones and bare origins, and a fake pandoscope that answers as `result end` does
// (pandoscope#175: exit 0 complete, exit 2 a pushed failed end, exit 1 nothing pushed)
// or as an older release without the command (argparse's "invalid choice", exit 2).
//
// A Stop whose input names a task in `background_tasks` leaves the result as it is (skills#446):
// https://code.claude.com/docs/en/hooks#stop-input.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { pandoscopeCommand } from "../../../original/thread-ledger/order/end.mjs";
import {
  IMPLEMENTER_ID,
  IMPLEMENTER_ORDER,
  ORDER_ID,
  driverLog,
  fire,
  resultFor,
  sh,
  stage,
  writeResult,
} from "./fixtures.mjs";

const STOP = { hook_event_name: "Stop", background_tasks: [] };
// The input of a SessionEnd names why the session ended, and no tasks
// (https://code.claude.com/docs/en/hooks#sessionend-input).
const SESSION_END = { hook_event_name: "SessionEnd", reason: "other" };
// Entries of `background_tasks` as the hooks reference documents them.
const SUITE = { id: "task-001", type: "shell", status: "running", description: "run\nthe suite", command: "make test" };
const HELPER = { id: "task-002", type: "subagent", status: "pending", description: "read the docs", agent_type: "Explore" };
// A task that never finishes: it still runs when the session ends.
const SERVER = { id: "task-003", type: "shell", status: "running", description: "serve the site", command: "make serve" };

const FAKE_PANDOSCOPE = `#!/usr/bin/env node
"use strict";
const fs = require("node:fs");
fs.appendFileSync(process.env.FAKE_PANDOSCOPE_LOG, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }) + "\\n");
process.stdout.write(process.env.FAKE_PANDOSCOPE_OUT || "");
process.stderr.write(process.env.FAKE_PANDOSCOPE_ERR || "");
process.exit(Number(process.env.FAKE_PANDOSCOPE_EXIT || "0"));
`;

// Pushes a failed end on the order's branch, as `result end` does for a build whose branch is not on origin.
const PUSHING_PANDOSCOPE = `#!/usr/bin/env node
"use strict";
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const [file, cwd, ref] = [process.env.FAKE_RESULT, process.env.FAKE_WAYBILL, process.env.CCR_TRIGGER_HEAD_REF];
const doc = JSON.parse(fs.readFileSync(file, "utf8"));
fs.writeFileSync(file, JSON.stringify({ ...doc, state: "failed", error: "the branch is not on origin" }));
execFileSync("git", ["commit", "-q", "-m", "result: end", "--", file], { cwd });
execFileSync("git", ["push", "-q", "origin", "HEAD:refs/heads/" + ref], { cwd });
process.stdout.write("result end: failed, pushed\\n");
process.exit(2);
`;

/**
 * A staged session with a fake pandoscope that answers with `answer`.
 * @param {{ exit: number, out?: string, err?: string }} answer
 * @param {[string, string | undefined]} [order] the order's id and file, the reviewer's order when undefined
 */
function staged(answer, order = [IMPLEMENTER_ID, IMPLEMENTER_ORDER]) {
  const s = stage(...order);
  const fake = path.join(s.root, "fake-pandoscope.cjs");
  fs.writeFileSync(fake, FAKE_PANDOSCOPE, { mode: 0o755 });
  const log = path.join(s.root, "pandoscope-calls.jsonl");
  const env = {
    REINSET_PANDOSCOPE: `node ${fake}`,
    FAKE_PANDOSCOPE_LOG: log,
    FAKE_PANDOSCOPE_EXIT: String(answer.exit),
    FAKE_PANDOSCOPE_OUT: answer.out ?? "",
    FAKE_PANDOSCOPE_ERR: answer.err ?? "",
  };
  /** @returns {{ args: string[], cwd: string }[]} */
  const calls = () =>
    fs.existsSync(log) ? fs.readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  /** @param {Record<string, unknown>} [input] @param {Record<string, string>} [more] */
  const stop = (input = {}, more = {}) => fire(s, { ...STOP, ...input }, { ...env, ...more });
  const sessionEnd = () => fire(s, SESSION_END, env);
  return { s, calls, stop, sessionEnd };
}

/**
 * A started implementer session whose pandoscope pushes a failed end to the order's branch.
 * `state` reads the result on origin's order branch.
 */
function started() {
  const { s } = staged({ exit: 0 });
  const pushing = path.join(s.root, "pushing-pandoscope.cjs");
  fs.writeFileSync(pushing, PUSHING_PANDOSCOPE);
  const env = { REINSET_PANDOSCOPE: `node ${pushing}`, FAKE_RESULT: s.result, FAKE_WAYBILL: s.waybill };
  assert.equal(fire(s, { hook_event_name: "SessionStart" }).code, 0);
  return {
    s,
    state: () => JSON.parse(sh(s.root, "git", "--git-dir", s.origins.waybill, "show", `${s.ref}:results/${s.id}.json`)).state,
    stop: (/** @type {Record<string, unknown>} */ input = {}) => fire(s, { ...STOP, ...input }, env),
    sessionEnd: () => fire(s, SESSION_END, env),
  };
}

/** The lines a hook wrote on stderr. @param {string} err */
function lines(err) {
  return err.split("\n").filter((l) => l.trim());
}

const PUSHED = `result end: ${IMPLEMENTER_ID}: complete, pushed 1a2b3c4 to order/${IMPLEMENTER_ID}\n`;
const FAILED =
  `result end: ${IMPLEMENTER_ID}: failed, pushed 5d6e7f8 to order/${IMPLEMENTER_ID}\n` +
  `result end: ${IMPLEMENTER_ID}: failed because the branch claude/sk319-implement-1 is not on origin\n` +
  `result end: ${IMPLEMENTER_ID}: failed because no pull request is open from claude/sk319-implement-1\n`;
const CANNOT = "result end: cannot end the result: cannot push the result: the remote refused it\n";
const OLDER =
  "usage: pandoscope result [-h] {check} ...\n" +
  "pandoscope result: error: argument result_command: invalid choice: 'end' (choose from 'check')\n";
const OLDEST =
  "usage: pandoscope [-h] {compose,order,stamp} ...\n" +
  "pandoscope: error: argument command: invalid choice: 'result' (choose from 'compose', 'order', 'stamp')\n";

describe("implementer Stop", () => {
  it("runs pandoscope result end on the session's clones at Stop of an implementer session", () => {
    const { s, calls, stop } = staged({ exit: 0, out: PUSHED });
    const r = stop();
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(calls(), [{ args: ["result", "end", "--session-root", s.repos], cwd: fs.realpathSync(s.repos) }]);
  });

  it("exit 0: reports in one line that the end is pushed", () => {
    const { stop } = staged({ exit: 0, out: PUSHED });
    const r = stop();
    assert.equal(r.code, 0, r.err);
    assert.equal(lines(r.err).length, 1, r.err);
    assert.match(r.err, /complete, pushed 1a2b3c4 to order\/implement_build_opus_sk319_1/);
  });

  it("exit 2: says in one line that a failed end is pushed, with its causes, and does not block the stop", () => {
    const { stop } = staged({ exit: 2, out: FAILED });
    const r = stop();
    assert.equal(r.code, 0, r.err);
    assert.equal(lines(r.err).length, 1, r.err);
    assert.match(r.err, /failed end/);
    assert.match(r.err, /pushed 5d6e7f8/);
    assert.match(r.err, /is not on origin/);
    assert.match(r.err, /no pull request is open/);
  });

  it("exit 1: names the cause in one line, says nothing is pushed, and does not block the stop", () => {
    const { stop } = staged({ exit: 1, out: CANNOT });
    const r = stop();
    assert.equal(r.code, 0, r.err);
    assert.equal(lines(r.err).length, 1, r.err);
    assert.match(r.err, /nothing is pushed/);
    assert.match(r.err, /the remote refused it/);
  });

  it("exit 1: does not loop — the guarded Stop that follows passes too", () => {
    const { stop } = staged({ exit: 1, out: CANNOT });
    assert.equal(stop().code, 0);
    assert.equal(stop({ stop_hook_active: true }).code, 0);
  });

  for (const [name, err] of [
    ["the result command lacks end", OLDER],
    ["the release has no result command", OLDEST],
  ]) {
    it(`says in one line that the session's pandoscope has no result end, and passes, when ${name}`, () => {
      const { stop } = staged({ exit: 2, err });
      const r = stop();
      assert.equal(r.code, 0, r.err);
      assert.equal(lines(r.err).length, 1, r.err);
      assert.match(r.err, /has no `result end`/);
      assert.match(r.err, /older release/);
      assert.doesNotMatch(r.err, /failed end/);
    });
  }

  it("names the cause in one line and passes when the command cannot start", () => {
    const { stop } = staged({ exit: 0 });
    const r = stop({}, { REINSET_PANDOSCOPE: "/nonexistent/pandoscope-cli" });
    assert.equal(r.code, 0, r.err);
    assert.equal(lines(r.err).length, 1, r.err);
    assert.match(r.err, /nothing is pushed/);
    assert.match(r.err, /\/nonexistent\/pandoscope-cli/);
  });

  it("names the cause in one line when the command fails without a result end line", () => {
    const err = "warning: something deprecated\nerror: Failed to spawn: `pandoscope`\n  Caused by: No such file or directory (os error 2)\n";
    const { stop } = staged({ exit: 2, err });
    const r = stop();
    assert.equal(r.code, 0, r.err);
    assert.equal(lines(r.err).length, 1, r.err);
    assert.match(r.err, /nothing is pushed/);
    assert.match(r.err, /Failed to spawn/);
    assert.doesNotMatch(r.err, /warning/);
    assert.doesNotMatch(r.err, /failed end/);
  });

  it("runs the end again at a later Stop of the same session", () => {
    const { calls, stop } = staged({ exit: 0, out: PUSHED });
    assert.equal(stop().code, 0);
    assert.equal(stop({ stop_hook_active: true }).code, 0);
    assert.equal(stop().code, 0);
    assert.equal(calls().length, 3);
  });

  it("records each end in the driver's log", () => {
    const { s, stop } = staged({ exit: 2, out: FAILED });
    stop();
    const ends = driverLog(s).filter((r) => r.event === "end");
    assert.equal(ends.length, 1, JSON.stringify(driverLog(s)));
    assert.equal(ends[0].outcome, "failed");
    assert.equal(ends[0].exit, 2);
  });

  it("still reports the end in one line and does not block the stop when the driver's log cannot be written", () => {
    const { s, calls, stop } = staged({ exit: 0, out: PUSHED });
    const notADir = path.join(s.root, "config-is-a-file");
    fs.writeFileSync(notADir, "");
    const r = stop({}, { CLAUDE_CONFIG_DIR: notADir });
    assert.equal(r.code, 0, r.err);
    assert.equal(lines(r.err).length, 1, r.err);
    assert.match(r.err, /complete, pushed 1a2b3c4 to order\/implement_build_opus_sk319_1/);
    assert.equal(calls().length, 1);
  });

  it("names the unreadable order in one line and does not block the stop when the driver's log cannot be written", () => {
    const { s, stop } = staged({ exit: 0, out: PUSHED });
    fs.rmSync(s.order);
    const notADir = path.join(s.root, "config-is-a-file");
    fs.writeFileSync(notADir, "");
    const r = stop({}, { CLAUDE_CONFIG_DIR: notADir });
    assert.equal(r.code, 0, r.err);
    assert.equal(lines(r.err).length, 1, r.err);
    assert.match(r.err, /nothing is pushed/);
    assert.ok(r.err.includes(s.order), r.err);
  });

  it("does not run the end at another event of an implementer session", () => {
    const { calls, s } = staged({ exit: 0, out: PUSHED });
    const env = { REINSET_PANDOSCOPE: "node /nonexistent.cjs" };
    assert.equal(fire(s, { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "git push" } }, env).code, 0);
    assert.equal(calls().length, 0);
  });

  it("names the cause in one line and passes when the order the trigger names cannot be read", () => {
    const { s, calls, stop } = staged({ exit: 0, out: PUSHED });
    fs.rmSync(s.order);
    const r = stop();
    assert.equal(r.code, 0, r.err);
    assert.equal(lines(r.err).length, 1, r.err);
    assert.match(r.err, /nothing is pushed/);
    assert.ok(r.err.includes(s.order), r.err);
    assert.equal(calls().length, 0);
  });

  it("does not run the end in a session that no order fired", () => {
    const { calls, stop } = staged({ exit: 0, out: PUSHED });
    const r = stop({}, { CCR_TRIGGER_HEAD_REF: "claude/some-branch" });
    assert.equal(r.code, 0, r.err);
    assert.equal(r.err, "");
    assert.equal(calls().length, 0);
  });
});

describe("implementer Stop while a background task runs", () => {
  for (const [name, tasks, named] of /** @type {[string, Record<string, string>[], RegExp][]} */ ([
    ["a shell command", [SUITE], /shell task-001/],
    ["a subagent that is not running yet", [HELPER], /subagent task-002/],
    ["several tasks", [SUITE, HELPER], /shell task-001, subagent task-002/],
  ])) {
    it(`does not run the end, names the task in one line, and passes: ${name}`, () => {
      const { calls, stop } = staged({ exit: 2, out: FAILED });
      const r = stop({ background_tasks: tasks });
      assert.equal(r.code, 0, r.err);
      assert.deepEqual(calls(), []);
      assert.equal(lines(r.err).length, 1, r.err);
      assert.match(r.err, /nothing is pushed/);
      assert.match(r.err, named);
    });
  }

  it("leaves the pushed result incomplete until a Stop with no background task ends it", () => {
    const { state, stop } = started();
    stop({ background_tasks: [SUITE] });
    assert.equal(state(), "incomplete");
    stop();
    assert.equal(state(), "failed");
  });

  it("runs the end at the later Stop, once the task has finished", () => {
    const { calls, stop } = staged({ exit: 0, out: PUSHED });
    stop({ background_tasks: [SUITE] });
    assert.equal(calls().length, 0);
    const r = stop();
    assert.equal(calls().length, 1);
    assert.match(r.err, /complete, pushed 1a2b3c4/);
  });

  it("records the deferred end in the driver's log", () => {
    const { s, stop } = staged({ exit: 0, out: PUSHED });
    stop({ background_tasks: [SUITE] });
    const ends = driverLog(s).filter((r) => r.event === "end");
    assert.equal(ends.length, 1, JSON.stringify(driverLog(s)));
    assert.equal(ends[0].outcome, "deferred");
    assert.equal(ends[0].order, IMPLEMENTER_ID);
  });

  it("runs the end and says in the same line that the tasks are unknown when the input lacks background_tasks", () => {
    const { calls, stop } = staged({ exit: 0, out: PUSHED });
    const r = stop({ background_tasks: undefined });
    assert.equal(r.code, 0, r.err);
    assert.equal(calls().length, 1);
    assert.equal(lines(r.err).length, 1, r.err);
    assert.match(r.err, /complete, pushed 1a2b3c4/);
    assert.match(r.err, /no `background_tasks`/);
  });
});

describe("implementer SessionEnd", () => {
  it("ends the result that a task running to the end of the session left incomplete", () => {
    const { state, stop, sessionEnd } = started();
    stop({ background_tasks: [SERVER] });
    stop({ background_tasks: [SERVER] });
    assert.equal(state(), "incomplete");
    const r = sessionEnd();
    assert.equal(r.code, 0, r.err);
    assert.equal(state(), "failed");
  });

  it("reports the end in one line, without a word on the background tasks its input cannot name", () => {
    const { s, calls, sessionEnd } = staged({ exit: 0, out: PUSHED });
    const r = sessionEnd();
    assert.equal(r.code, 0, r.err);
    assert.equal(calls().length, 1);
    assert.equal(lines(r.err).length, 1, r.err);
    assert.match(r.err, /complete, pushed 1a2b3c4/);
    assert.doesNotMatch(r.err, /background_tasks/);
    assert.equal(driverLog(s).filter((e) => e.event === "end")[0].outcome, "complete");
  });

  it("does not run the end in a review session", () => {
    const { calls, sessionEnd } = staged({ exit: 0, out: PUSHED }, [ORDER_ID, undefined]);
    const r = sessionEnd();
    assert.equal(r.code, 0, r.err);
    assert.equal(calls().length, 0);
  });
});

describe("reviewer Stop", () => {
  it("keeps the reviewer's path: no pandoscope result end, the review completes as before", () => {
    const { s, calls, stop } = staged({ exit: 1, out: CANNOT }, [ORDER_ID, undefined]);
    writeResult(s, resultFor(s));
    const r = stop();
    assert.equal(r.code, 0, r.err);
    assert.match(r.err, /Review complete/);
    assert.equal(calls().length, 0);
  });
});

describe("pandoscopeCommand", () => {
  it("runs the session's pandoscope checkout through uv, by default", () => {
    assert.deepEqual(pandoscopeCommand({}, "/home/user"), [
      "uv",
      "run",
      "--project",
      "/home/user/pandoscope",
      "--frozen",
      "pandoscope",
    ]);
  });

  it("runs the command REINSET_PANDOSCOPE names, split on spaces", () => {
    assert.deepEqual(pandoscopeCommand({ REINSET_PANDOSCOPE: " node  /tmp/cli.cjs " }, "/home/user"), ["node", "/tmp/cli.cjs"]);
  });
});
