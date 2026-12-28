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
  DRIVER,
  IMPLEMENTER_ID,
  IMPLEMENTER_ORDER,
  ORDER_ID,
  SESSION_ID,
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

// Pushes an end on the order's branch as `result end` does (pandoscope, reinset/result_push.py):
// a commit on the tip of origin's order branch, made in a worktree of its own.
// The end is `failed`, as for a build whose branch is not on origin, unless FAKE_STATE says `complete`.
const PUSHING_PANDOSCOPE = `#!/usr/bin/env node
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const [clone, ref] = [process.env.FAKE_WAYBILL, process.env.CCR_TRIGGER_HEAD_REF];
const rel = "results/" + ref.slice("order/".length) + ".json";
const work = clone + "-end";
const git = (dir, ...args) => execFileSync("git", ["-C", dir, ...args]);
git(clone, "fetch", "-q", "origin", ref);
git(clone, "worktree", "add", "-q", "--detach", work, "FETCH_HEAD");
const { error, ...doc } = JSON.parse(fs.readFileSync(path.join(work, rel), "utf8"));
const state = process.env.FAKE_STATE || "failed";
const why = state === "failed" ? { error: "the branch is not on origin" } : {};
fs.writeFileSync(path.join(work, rel), JSON.stringify({ ...doc, state, ...why }));
git(work, "commit", "-q", "--allow-empty", "-m", "result: end", "--", rel);
git(work, "push", "-q", "origin", "HEAD:refs/heads/" + ref);
git(clone, "worktree", "remove", "--force", work);
process.stdout.write("result end: " + state + ", pushed\\n");
process.exit(state === "failed" ? 2 : 0);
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
 * A started implementer session whose pandoscope pushes an end to the order's branch.
 * `result` and `state` read the result on origin's order branch.
 */
function started() {
  const { s } = staged({ exit: 0 });
  const pushing = path.join(s.root, "pushing-pandoscope.cjs");
  fs.writeFileSync(pushing, PUSHING_PANDOSCOPE);
  const env = { REINSET_PANDOSCOPE: `node ${pushing}`, FAKE_WAYBILL: s.waybill };
  assert.equal(fire(s, { hook_event_name: "SessionStart" }).code, 0);
  const result = () => JSON.parse(sh(s.root, "git", "--git-dir", s.origins.waybill, "show", `${s.ref}:results/${s.id}.json`));
  return {
    s,
    result,
    state: () => result().state,
    stop: (/** @type {Record<string, unknown>} */ input = {}, /** @type {Record<string, string>} */ more = {}) =>
      fire(s, { ...STOP, ...input }, { ...env, ...more }),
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

describe("implementer Stop while a background task runs, after an earlier Stop ended the result", () => {
  for (const end of ["failed", "complete"]) {
    it(`sets the result from ${end} back to incomplete, and says so in one line`, () => {
      const { s, result, stop } = started();
      stop({}, { FAKE_STATE: end });
      assert.equal(result().state, end);
      const before = result();
      const r = stop({ background_tasks: [SUITE] });
      assert.equal(r.code, 0, r.err);
      const { error: _error, ...kept } = before;
      assert.deepEqual(result(), { ...kept, state: "incomplete" });
      assert.equal(lines(r.err).length, 1, r.err);
      assert.match(r.err, new RegExp(`from ${end} back to incomplete, pushed [0-9a-f]{7} to order/${IMPLEMENTER_ID}`));
      assert.match(r.err, /shell task-001/);
      assert.equal(driverLog(s).filter((e) => e.event === "end").at(-1)?.outcome, "reopened");
    });
  }

  it("ends the result again at the next Stop with no background task", () => {
    const { state, stop } = started();
    stop();
    stop({ background_tasks: [SUITE] });
    assert.equal(state(), "incomplete");
    stop({}, { FAKE_STATE: "complete" });
    assert.equal(state(), "complete");
  });

  it("leaves the clone of the waybill and the worker's uncommitted result file as they are", () => {
    const { s, stop } = started();
    stop();
    const clone = () => [sh(s.waybill, "git", "rev-parse", "HEAD"), sh(s.waybill, "git", "branch", "--show-current"), sh(s.waybill, "git", "status", "--porcelain")];
    writeResult(s, { tickets_read: [], discoveries: ["kept"] });
    const before = clone();
    stop({ background_tasks: [SUITE] });
    assert.deepEqual(clone(), before);
    assert.deepEqual(JSON.parse(fs.readFileSync(s.result, "utf8")), { tickets_read: [], discoveries: ["kept"] });
    assert.equal(sh(s.waybill, "git", "worktree", "list").split("\n").length, 1);
  });

  it("leaves another session's final result as it is, and names that session", () => {
    const { state, stop } = started();
    stop();
    const r = stop({ background_tasks: [SUITE] }, { CLAUDE_CODE_REMOTE_SESSION_ID: "cse_01Another" });
    assert.equal(r.code, 0, r.err);
    assert.equal(state(), "failed");
    assert.equal(lines(r.err).length, 1, r.err);
    assert.match(r.err, /nothing is pushed/);
    assert.ok(r.err.includes(SESSION_ID), r.err);
  });

  it("says in one line why, and does not block the stop, when the push is refused", () => {
    const { s, state, stop } = started();
    stop();
    fs.writeFileSync(path.join(s.origins.waybill, "hooks", "pre-receive"), "#!/bin/sh\necho refused by the kata >&2\nexit 1\n", { mode: 0o755 });
    const r = stop({ background_tasks: [SUITE] });
    assert.equal(r.code, 0, r.err);
    assert.equal(state(), "failed");
    assert.equal(lines(r.err).length, 1, r.err);
    assert.match(r.err, /nothing is pushed/);
    assert.match(r.err, /refused by the kata/);
    assert.equal(sh(s.waybill, "git", "worktree", "list").split("\n").length, 1);
  });

  it("says in one line why, and does not block the stop, when origin cannot be read", () => {
    const { s, stop } = started();
    stop();
    sh(s.waybill, "git", "remote", "set-url", "origin", path.join(s.root, "no-such-origin"));
    const r = stop({ background_tasks: [SUITE] });
    assert.equal(r.code, 0, r.err);
    assert.equal(lines(r.err).length, 1, r.err);
    assert.match(r.err, /nothing is pushed/);
    assert.match(r.err, /no-such-origin/);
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

// The environment's setup registers no SessionEnd hook yet (pandoscope/meta#321),
// so the skill's text and the driver's header may not say that the end at SessionEnd runs today.
// SKILL.md links order-sessions.md, which holds the text on order sessions,
// so that SKILL.md stays under the token cap (skills#508).
describe("what the driver's docs say of the end at SessionEnd", () => {
  const driver = fs.readFileSync(DRIVER, "utf8");
  const skillDir = path.dirname(DRIVER);
  /** @param {string} name a file of the skill, folded to one line */
  const read = (name) => fs.readFileSync(path.join(skillDir, name), "utf8").replace(/\s+/g, " ");

  it("SKILL.md links order-sessions.md under its Order sessions heading", () => {
    const skill = read("SKILL.md");
    const start = skill.indexOf("## Order sessions");
    assert.ok(start >= 0, "SKILL.md lost the Order sessions heading");
    const section = skill.slice(start, skill.indexOf("## Review sessions", start));
    assert.match(section, /\[order-sessions\.md\]\(order-sessions\.md\)/);
  });

  it("order-sessions.md says a task that never finishes keeps the result incomplete until meta#321 registers the event", () => {
    assert.ok(fs.existsSync(path.join(skillDir, "order-sessions.md")), "order-sessions.md is missing");
    const text = read("order-sessions.md");
    assert.match(text, /does not register that event yet \(\[meta#321\]/);
    assert.match(text, /task that never finishes[^.]* keeps the result `incomplete`/);
    assert.doesNotMatch(text, /does not leave the result `incomplete`/);
  });

  it("the driver's header does not say the environment registers SessionEnd", () => {
    const header = driver.slice(0, driver.indexOf("\nimport ")).replace(/\n\/\/ ?/g, " ");
    assert.doesNotMatch(header, /environment registers each event/);
    assert.match(header, /not yet `SessionEnd` \(pandoscope\/meta#321\)/);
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
