// Where a turn begins — `turnBoundary`, one answer for the Stop hook
// and for `ledger references` (skills#360).
//
// The hook is told whether it blocked the turn (`stop_hook_active`); a
// tool call mid-turn is not, so the compliance log answers for it.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import { turnBoundary } from "../../../original/thread-ledger/compliance.mjs";
import { lastUserTurnAt } from "../../../original/thread-ledger/core.mjs";

const SESSION = "session_turn";
const OPENED = "2026-12-10T10:00:00.000Z";
const FEEDBACK = "2026-12-10T10:05:00.000Z";
const NEXT = "2026-12-10T10:09:00.000Z";

function user(at, content) {
  return { type: "user", timestamp: at, message: { role: "user", content } };
}

/** A transcript whose user turns are stamped `stamps`, in order. */
function transcript(...stamps) {
  return stamps.map((at, n) => JSON.stringify(user(at, `turn ${n + 1}`))).join("\n") + "\n";
}

/** A compliance log holding `records`, each for this session unless it says otherwise. */
function log(...records) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "turn-boundary-"));
  const file = path.join(dir, "reminder-compliance.jsonl");
  fs.writeFileSync(file, records.map((record) => JSON.stringify({ session: SESSION, ...record })).join("\n") + "\n");
  return file;
}

/** The record a Stop that blocked the turn opened at `OPENED` writes, with one user turn before it. */
const BLOCKED = { msg: 1, turnKey: OPENED, outcome: "blocked" };

describe("TurnBoundary", () => {
  it("keeps the blocked turn's start when the newest user turn is the block's feedback", () => {
    const file = log(BLOCKED);
    assert.equal(turnBoundary(file, SESSION, transcript(OPENED, FEEDBACK)), OPENED);
  });

  it("starts at the last user turn when the log is absent", () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "turn-boundary-")), "none.jsonl");
    assert.equal(turnBoundary(file, SESSION, transcript(OPENED)), OPENED);
  });

  it("starts at the last user turn when the newest Stop sealed the turn before", () => {
    const file = log({ msg: 1, turnKey: OPENED, outcome: "sealed" });
    assert.equal(turnBoundary(file, SESSION, transcript(OPENED, NEXT)), NEXT);
  });

  it("starts at the last user turn when the principal spoke after the block's feedback", () => {
    // A block, its feedback, then a turn the principal typed: the turn
    // the hook blocked ended without another Stop, as an interrupt leaves it.
    const file = log(BLOCKED);
    assert.equal(turnBoundary(file, SESSION, transcript(OPENED, FEEDBACK, NEXT)), NEXT);
  });

  it("reads only this session's records", () => {
    const file = log({ ...BLOCKED, session: "session_other" });
    assert.equal(turnBoundary(file, SESSION, transcript(OPENED, FEEDBACK)), FEEDBACK);
  });

  it("keeps the blocked turn's start past a preflight round run after the block", () => {
    // A preflight is a tool call; told `stop_hook_active: false`, it
    // records the feedback as the turn's start. The Stop's record is the
    // one that counts.
    const file = log(BLOCKED, { msg: 2, turnKey: FEEDBACK, outcome: "preflight" });
    assert.equal(turnBoundary(file, SESSION, transcript(OPENED, FEEDBACK)), OPENED);
  });

  it("gives the guarded hook the same start past a preflight round", () => {
    const file = log(BLOCKED, { msg: 2, turnKey: FEEDBACK, outcome: "preflight" });
    assert.equal(turnBoundary(file, SESSION, transcript(OPENED, FEEDBACK), true), OPENED);
  });

  it("keeps the turn's start across a second block", () => {
    // The guarded fire blocked again: its record counted the first
    // feedback, and the second feedback is the newest user turn.
    const file = log(BLOCKED, { msg: 2, turnKey: OPENED, outcome: "blocked" });
    const second = "2026-12-10T10:07:00.000Z";
    assert.equal(turnBoundary(file, SESSION, transcript(OPENED, FEEDBACK, second)), OPENED);
  });

  it("starts at the last user turn on the hook's unguarded fire, whatever the log holds", () => {
    const file = log(BLOCKED);
    assert.equal(turnBoundary(file, SESSION, transcript(OPENED, FEEDBACK), false), FEEDBACK);
  });

  it("returns null for a transcript that holds no user turn", () => {
    const file = log(BLOCKED);
    assert.equal(turnBoundary(file, SESSION, ""), null);
  });
});

/** `records` as transcript JSONL. */
function jsonl(...records) {
  return records.map((record) => JSON.stringify(record)).join("\n") + "\n";
}

/** A user record Claude Code marks as meta, carrying `fields` as Claude Code 2.1.358 writes them. */
function meta(at, text, fields) {
  return { ...user(at, [{ type: "text", text }]), isMeta: true, ...fields };
}

/** The user record a blocking Stop's feedback leaves. */
const stopFeedback = (at) => meta(at, "Stop hook feedback: the turn is not complete.", { hookFeedback: 20 });

/** The user record a Skill call leaves; only a skill's first load carries `invokedSkill`. */
function skillRecord(at, text, fields = {}) {
  return meta(at, text, { turnCompanion: true, sourceToolUseID: "toolu_skill", ...fields });
}

const firstLoad = (at) =>
  skillRecord(at, "Base directory for this skill: /x", { invokedSkill: { name: "x", path: "/x/SKILL.md" } });
const repeatedLoad = (at) => skillRecord(at, "Skill /x is already loaded above; instructions unchanged.");

// Strict expected-failure helper, as in tests/derived/grilling/test_docs.mjs:
// the test PASSES only while its body fails.
const red = {
  fails(name, fn) {
    it(name, async () => {
      try {
        await fn();
      } catch {
        return;
      }
      throw new Error("red test unexpectedly passed — implement the behavior and unmark");
    });
  },
};

describe("TurnBoundary over meta records (skills#473)", () => {
  it("a message from another session starts a turn", () => {
    const message = meta(NEXT, "A message from another session.", { origin: { kind: "peer" } });
    assert.equal(lastUserTurnAt(jsonl(user(OPENED, "the task"), message)), NEXT);
  });

  it("a scheduled wake-up starts a turn", () => {
    const wakeup = meta(NEXT, "Check the build.", { wakeupSource: "schedule_wakeup" });
    assert.equal(lastUserTurnAt(jsonl(user(OPENED, "the task"), wakeup)), NEXT);
  });

  it("the feedback of a blocking Stop keeps the turn it held", () => {
    const text = jsonl(user(OPENED, "the task"), stopFeedback(FEEDBACK));
    assert.equal(turnBoundary(log(BLOCKED), SESSION, text), OPENED);
    assert.equal(turnBoundary(log(BLOCKED), SESSION, text, true), OPENED);
  });

  red.fails("the first load of a skill leaves the turn's start where it was", () => {
    assert.equal(lastUserTurnAt(jsonl(user(OPENED, "the task"), firstLoad(NEXT))), OPENED);
  });

  red.fails("a repeated load of a skill leaves the turn's start where it was", () => {
    assert.equal(lastUserTurnAt(jsonl(user(OPENED, "the task"), repeatedLoad(NEXT))), OPENED);
  });

  red.fails("a skill load after a blocking Stop keeps the blocked turn", () => {
    const text = jsonl(user(OPENED, "the task"), stopFeedback(FEEDBACK), firstLoad(NEXT));
    assert.equal(turnBoundary(log(BLOCKED), SESSION, text), OPENED);
  });
});
