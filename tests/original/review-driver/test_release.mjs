// A review that the loop guard releases with no valid result (skills#297, decision 165 part 2).
//
// The driver pushes the result file on the order's branch with the state `blocked`:
// the start's fields, the check that stayed unmet, the calls the policy denied,
// the tickets read, the discoveries and what the reviewer wrote.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import { deniedCalls, reviewerDiscoveries } from "../../../original/thread-ledger/review/release.mjs";
import { ORDER, SESSION_ID, fire, resultCheck, resultFor, sh, stage, tip } from "./fixtures.mjs";

const START = { hook_event_name: "SessionStart", source: "startup" };

/** The result file on the order's branch at the origin, as text. @param {ReturnType<typeof stage>} s */
function pushedText(s) {
  const at = tip(s.origins.waybill, s.ref);
  sh(s.waybill, "git", "fetch", "-q", "origin");
  return sh(s.waybill, "git", "show", `${at}:results/${s.id}.json`);
}

/** @param {ReturnType<typeof stage>} s */
function pushed(s) {
  return JSON.parse(pushedText(s));
}

/**
 * A Stop the driver blocks, then the guarded Stop that the loop guard releases.
 * @param {ReturnType<typeof stage>} s
 * @returns {ReturnType<typeof fire>} the guarded Stop
 */
function release(s) {
  const first = fire(s, { hook_event_name: "Stop" });
  assert.equal(first.code, 2, first.err);
  const guarded = fire(s, { hook_event_name: "Stop", stop_hook_active: true });
  assert.equal(guarded.code, 0, guarded.err);
  assert.match(guarded.err, /released INCOMPLETE/);
  return guarded;
}

/** A session whose order names a second ticket, pandoscope/waybill#1, that it does not read. */
function unreadTicket() {
  const s = stage();
  fs.writeFileSync(s.order, `${ORDER}  - pandoscope/waybill#1\n`);
  return s;
}

/**
 * Each check that can stay unmet up to the loop guard's limit, with a session that leaves it unmet.
 * `started` says whether the session start pushed its file first.
 * @type {{ check: string, started: boolean, staged: () => ReturnType<typeof stage> }[]}
 */
const UNMET = [
  { check: "tickets-read", started: true, staged: unreadTicket },
  // With no session start, the clone holds no result file for the reviewer to leave as it is.
  { check: "result-written", started: false, staged: () => stage() },
  // The reviewer's file that breaks the contract is written after the session start, in the test.
  { check: "result-valid", started: true, staged: () => stage() },
];

describe("a review the loop guard releases with no valid result", () => {
  for (const { check, started, staged } of UNMET) {
    it(`pushes a blocked result that keeps the start's fields, names ${check}, and passes pandoscope result check`, () => {
      const s = staged();
      if (started) assert.equal(fire(s, START).code, 0);
      const start = started ? pushed(s) : null;
      if (check === "result-valid") fs.writeFileSync(s.result, JSON.stringify({ ...resultFor(s), findings: "no" }));
      const stop = release(s);
      assert.ok(stop.err.includes(`blocked`), stop.err);
      assert.ok(stop.err.includes(s.ref), stop.err);
      const text = pushedText(s);
      const doc = JSON.parse(text);
      assert.equal(doc.state, "blocked");
      assert.equal(doc.unmet.check, check);
      assert.equal(typeof doc.unmet.detail, "string");
      assert.ok(!("findings" in doc), "a reader must not take it for a review that found nothing");
      assert.ok(Array.isArray(doc.tickets_read), text);
      assert.ok(Array.isArray(doc.discoveries), text);
      assert.ok(Array.isArray(doc.denied), text);
      assert.ok("reviewer_file" in doc, text);
      if (start) {
        for (const key of ["order_id", "role", "session_id", "checkouts"]) assert.deepEqual(doc[key], start[key], key);
      } else {
        assert.equal(doc.order_id, s.id);
        assert.equal(doc.role, "reviewer");
        assert.equal(doc.session_id, SESSION_ID);
      }
      const checked = resultCheck(text);
      assert.equal(checked.code, 0, checked.out);
    });
  }

  it("names the unread ticket, and lists the tickets read and this session's denials", () => {
    const s = unreadTicket();
    assert.equal(fire(s, START).code, 0);
    const denied = fire(s, { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "python3 -m pytest" } });
    assert.equal(denied.code, 2);
    const other = { hook_event_name: "PreToolUse", session_id: "other", tool_name: "Bash", tool_input: { command: "python3 other.py" } };
    assert.equal(fire(s, other).code, 2);
    release(s);
    const doc = pushed(s);
    assert.deepEqual(doc.unmet, { check: "tickets-read", detail: "unread: pandoscope/waybill#1" });
    assert.deepEqual(doc.tickets_read, ["pandoscope/skills#195"]);
    assert.deepEqual(doc.discoveries, []);
    assert.equal(doc.reviewer_file, null);
    assert.equal(doc.denied.length, 1, JSON.stringify(doc.denied));
    assert.equal(doc.denied[0].tool, "Bash");
    assert.match(doc.denied[0].arg, /python3 -m pytest/);
    assert.match(doc.denied[0].why, /python3/);
    assert.equal(typeof doc.denied[0].at, "string");
  });

  it("holds what the reviewer wrote, as text, and the discoveries it reported", () => {
    const s = stage();
    assert.equal(fire(s, START).code, 0);
    const written = JSON.stringify({ ...resultFor(s), findings: "no", discoveries: ["pandoscope/skills#999"] });
    fs.writeFileSync(s.result, written);
    release(s);
    const doc = pushed(s);
    assert.equal(doc.unmet.check, "result-valid");
    assert.match(doc.unmet.detail, /findings/);
    assert.equal(doc.reviewer_file, written);
    assert.deepEqual(doc.discoveries, ["pandoscope/skills#999"]);
  });

  it("holds no reviewer file when the reviewer left the start's file as it was", () => {
    const s = stage();
    assert.equal(fire(s, START).code, 0);
    release(s);
    const doc = pushed(s);
    assert.equal(doc.unmet.check, "result-valid");
    assert.equal(doc.reviewer_file, null);
  });

  it("keeps what the reviewer wrote when a later turn is released again", () => {
    const s = stage();
    assert.equal(fire(s, START).code, 0);
    const written = JSON.stringify({ ...resultFor(s), findings: "no" });
    fs.writeFileSync(s.result, written);
    release(s);
    const first = tip(s.origins.waybill, s.ref);
    release(s);
    assert.notEqual(tip(s.origins.waybill, s.ref), first, "the second release pushes again");
    assert.equal(pushed(s).reviewer_file, written);
  });

  it("says on stdout when its own push fails, and leaves the start file on the order's branch as it was", () => {
    const s = stage();
    assert.equal(fire(s, START).code, 0);
    const before = tip(s.origins.waybill, s.ref);
    const start = pushedText(s);
    fs.writeFileSync(s.result, JSON.stringify({ ...resultFor(s), findings: "no" }));
    assert.equal(fire(s, { hook_event_name: "Stop" }).code, 2);
    fs.writeFileSync(path.join(s.origins.waybill, "hooks", "pre-receive"), "#!/bin/sh\necho refused by the kata >&2\nexit 1\n", {
      mode: 0o755,
    });
    const stop = fire(s, { hook_event_name: "Stop", stop_hook_active: true });
    assert.equal(stop.code, 0, stop.err);
    assert.match(stop.out, /blocked result/);
    assert.match(stop.out, /not pushed/);
    assert.ok(stop.out.includes(s.ref), stop.out);
    assert.match(stop.out, /refused by the kata/);
    assert.equal(tip(s.origins.waybill, s.ref), before);
    assert.equal(pushedText(s), start);
    assert.equal(pushed(s).state, "incomplete");
  });
});

describe("a valid result whose ticket read is not counted, when the loop guard releases it", () => {
  it("stays complete on the order's branch, marked with the check that failed", () => {
    const s = unreadTicket();
    assert.equal(fire(s, START).code, 0);
    fs.writeFileSync(s.result, JSON.stringify(resultFor(s)));
    release(s);
    const doc = pushed(s);
    assert.equal(doc.state, "complete");
    assert.equal(doc.failed_checks[0].check, "tickets-read");
  });
});

describe("deniedCalls", () => {
  /** @param {string} text */
  function log(text) {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "denied-")), "review-driver.jsonl");
    fs.writeFileSync(file, text);
    return file;
  }

  it("lists each deny record of the session, oldest first, and nothing else", () => {
    const file = log(
      [
        { at: "1", event: "deny", session: "a", tool: "Bash", arg: "x", why: "w1" },
        { at: "2", event: "stop", session: "a", verdict: "blocked" },
        { at: "3", event: "deny", session: "b", tool: "Bash", arg: "y", why: "w2" },
        { at: "4", event: "deny", session: "a", tool: "Write", arg: "z", why: "w3" },
      ]
        .map((r) => `${JSON.stringify(r)}\n`)
        .join(""),
    );
    assert.deepEqual(deniedCalls(file, "a"), [
      { at: "1", tool: "Bash", arg: "x", why: "w1" },
      { at: "4", tool: "Write", arg: "z", why: "w3" },
    ]);
  });

  it("names a missing log", () => {
    assert.throws(() => deniedCalls("/nonexistent/review-driver.jsonl", "a"), /\/nonexistent\/review-driver\.jsonl is missing/);
  });

  it("names a line that does not parse", () => {
    assert.throws(() => deniedCalls(log("{torn\n"), "a"), /\{torn/);
  });
});

describe("reviewerDiscoveries", () => {
  it("is the file's discoveries when they are non-empty strings", () => {
    assert.deepEqual(reviewerDiscoveries(JSON.stringify({ discoveries: ["owner/repo#1", "a gap"] })), ["owner/repo#1", "a gap"]);
  });

  for (const [what, text] of [
    ["no file", null],
    ["a file that does not parse", "{"],
    ["a file that is no object", "[]"],
    ["no discoveries", "{}"],
    ["discoveries that are no list", JSON.stringify({ discoveries: "x" })],
    ["an empty discovery", JSON.stringify({ discoveries: ["x", ""] })],
    ["a discovery that is no string", JSON.stringify({ discoveries: [1] })],
  ]) {
    it(`is empty for ${what}`, () => assert.deepEqual(reviewerDiscoveries(text), []));
  }
});
