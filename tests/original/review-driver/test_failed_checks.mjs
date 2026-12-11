// A review whose checks fail beside a valid result (skills#328).
//
// The Stop check names a ticket read that works in a cloud session,
// and a valid result reaches the order's branch whatever the other checks say,
// marked with each check that failed.

import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, it } from "node:test";

import { ORDER, bashRead, fire, issueRead, resultFor, sh, stage, tip, writeResult } from "./fixtures.mjs";

/** A staged session whose order names a second ticket, pandoscope/waybill#1, that the session has not read. */
function unreadTicket() {
  const s = stage();
  fs.writeFileSync(s.order, `${ORDER}  - pandoscope/waybill#1\n`);
  return s;
}

/** The result on the order's branch at the origin. @param {ReturnType<typeof stage>} s */
function pushedResult(s) {
  const at = tip(s.origins.waybill, s.ref);
  sh(s.waybill, "git", "fetch", "-q", "origin");
  return JSON.parse(sh(s.waybill, "git", "show", `${at}:results/${s.id}.json`));
}

describe("ticket read the Stop check names", () => {
  it("names the REST path of each unread ticket, and a read of that form counts", () => {
    const s = unreadTicket();
    const stop = fire(s, { hook_event_name: "Stop" });
    assert.equal(stop.code, 2);
    assert.ok(stop.err.includes("gh api repos/pandoscope/waybill/issues/1"), stop.err);
    assert.doesNotMatch(stop.err, /gh issue view/);
    const named = /gh api repos\/\S+/.exec(stop.err)?.[0] ?? "";
    fs.appendFileSync(s.transcript, bashRead("r3", named));
    const again = fire(s, { hook_event_name: "Stop" });
    assert.equal(again.code, 2);
    assert.ok(again.err.includes(`not complete until the result file ${s.result} exists`), again.err);
  });
});

describe("a valid result whose ticket read is not counted", () => {
  it("is pushed on the order's branch, marked with the check that failed", () => {
    const s = unreadTicket();
    const before = tip(s.origins.waybill, s.ref);
    writeResult(s, resultFor(s));
    const stop = fire(s, { hook_event_name: "Stop" });
    assert.equal(stop.code, 2, "the reviewer still hears the unmet check");
    assert.match(stop.err, /pandoscope\/waybill#1/);
    assert.ok(stop.err.includes(`pushed on ${s.ref}`), stop.err);
    assert.match(stop.err, /last reply/);
    assert.notEqual(tip(s.origins.waybill, s.ref), before);
    const pushed = pushedResult(s);
    assert.deepEqual(pushed.failed_checks, [{ check: "tickets-read", detail: "unread: pandoscope/waybill#1" }]);
    assert.equal(pushed.order_id, s.id);
    assert.deepEqual(pushed.findings, []);
  });

  it("stays on the order's branch when the guarded Stop releases the session", () => {
    const s = unreadTicket();
    writeResult(s, resultFor(s));
    assert.equal(fire(s, { hook_event_name: "Stop" }).code, 2);
    const pushedAt = tip(s.origins.waybill, s.ref);
    const again = fire(s, { hook_event_name: "Stop", stop_hook_active: true });
    assert.equal(again.code, 0);
    assert.match(again.err, /released INCOMPLETE — tickets-read/);
    assert.equal(tip(s.origins.waybill, s.ref), pushedAt);
    assert.equal(pushedResult(s).failed_checks[0].check, "tickets-read");
  });

  it("asks for the failed check in the last reply once, even when the unread ticket was named before the result existed", () => {
    const s = unreadTicket();
    const first = fire(s, { hook_event_name: "Stop" });
    assert.equal(first.code, 2);
    assert.match(first.err, /not complete until every ticket the order names was read/);
    writeResult(s, resultFor(s));
    const stop = fire(s, { hook_event_name: "Stop", stop_hook_active: true });
    assert.equal(stop.code, 2, "the reviewer hears that the result is pushed marked");
    assert.ok(stop.err.includes(`pushed on ${s.ref}`), stop.err);
    assert.match(stop.err, /name tickets-read in your last reply/);
    assert.equal(pushedResult(s).failed_checks[0].check, "tickets-read");
    const again = fire(s, { hook_event_name: "Stop", stop_hook_active: true });
    assert.equal(again.code, 0);
    assert.match(again.err, /released INCOMPLETE — tickets-read/);
  });

  it("loses its mark once the reviewer reads the ticket and stops again", () => {
    const s = unreadTicket();
    writeResult(s, resultFor(s));
    assert.equal(fire(s, { hook_event_name: "Stop" }).code, 2);
    fs.appendFileSync(s.transcript, issueRead("r4", "pandoscope", "waybill", 1));
    const again = fire(s, { hook_event_name: "Stop", stop_hook_active: true });
    assert.equal(again.code, 0, again.err);
    assert.match(again.err, /Review complete/);
    assert.equal("failed_checks" in pushedResult(s), false);
  });
});

describe("a result that does not validate", () => {
  // A release pushes a blocked result in its place, which holds the file as text (skills#297).
  it("is not pushed while a ticket is unread, and the reason names the ticket", () => {
    const s = unreadTicket();
    const before = tip(s.origins.waybill, s.ref);
    writeResult(s, { ...resultFor(s), findings: "no" });
    const stop = fire(s, { hook_event_name: "Stop" });
    assert.equal(stop.code, 2);
    assert.match(stop.err, /not complete until every ticket the order names was read/);
    assert.equal(tip(s.origins.waybill, s.ref), before);
    const again = fire(s, { hook_event_name: "Stop", stop_hook_active: true });
    assert.equal(again.code, 0);
    assert.match(again.err, /released INCOMPLETE — tickets-read/);
    assert.equal(pushedResult(s).state, "blocked");
    assert.ok(!("findings" in pushedResult(s)));
  });

  it("is not pushed once the tickets are read, and the reason names the problem", () => {
    const s = stage();
    const before = tip(s.origins.waybill, s.ref);
    writeResult(s, { ...resultFor(s), findings: "no" });
    const stop = fire(s, { hook_event_name: "Stop" });
    assert.equal(stop.code, 2);
    assert.match(stop.err, /`findings` must be an array/);
    assert.equal(tip(s.origins.waybill, s.ref), before);
    const again = fire(s, { hook_event_name: "Stop", stop_hook_active: true });
    assert.equal(again.code, 0);
    assert.match(again.err, /released INCOMPLETE — result-valid/);
    assert.equal(pushedResult(s).state, "blocked");
    assert.ok(!("findings" in pushedResult(s)));
  });
});
