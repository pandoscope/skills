// A result file the heartbeat cannot read (skills#448).
//
// The result files the heartbeat reads are other sessions' as often as
// the session's own. One that cannot be read costs its own order only:
// the hook names the file and checks the turn's bookkeeping as before.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { replaceResult, waybillOrders } from "../thread-ledger/reference_fixtures.mjs";
import { fire, readSpec, stage } from "./staging.mjs";

/** A turn that opened a thread for skills#99; its reply passes. */
const PASSING = "73-the-reply-ends-with-the-list";

/** The same turn, whose reply leaves a reference out. */
const BLOCKING = "77-a-reference-left-out-of-the-list";

/** The shortcode map of those katas, with the waybill's repository, which an order's line needs. */
const CODES = {
  skills: "pandoscope/skills",
  AET: "pandoscope/agentic-engineering-template",
  wb: "pandoscope/waybill",
};

/** Another session's review order, of a ticket this session never named. */
const FOREIGN = "review_spec-fidelity_opus_sk7_1";

/** Stage `kata` with its waybill a clone that holds `orders`. */
function stagedWaybill(kata, orders) {
  const dir = stage(kata);
  fs.writeFileSync(path.join(dir, "waybill", "shortcodes.json"), JSON.stringify(CODES));
  waybillOrders({ base: dir }, orders);
  return dir;
}

/** Stage `kata` with a foreign order whose result file does not parse. */
function stagedUnparsable(kata) {
  const order = { name: FOREIGN, subject: "pandoscope/skills#7", tickets: ["pandoscope/skills#6"] };
  const dir = stagedWaybill(kata, [order]);
  replaceResult({ base: dir }, FOREIGN, "{ a torn result");
  return dir;
}

/** The response check's verdict in the newest compliance record. */
function responseVerdict(dir) {
  const lines = fs
    .readFileSync(path.join(dir, "home", ".claude", "reminder-compliance.jsonl"), "utf8")
    .trim()
    .split("\n");
  return JSON.parse(lines.at(-1)).verdicts.find((verdict) => verdict.check === "response-hygiene");
}

// Strict expected-failure helper: the test PASSES only while its body fails.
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

describe("The Stop hook and a result file that does not parse (skills#448)", () => {
  red.fails("checks the turn and names a foreign order's result file that does not parse", () => {
    const dir = stagedUnparsable(PASSING);
    const result = fire(dir, readSpec(dir));
    assert.equal(result.status, 0, result.stderr);
    assert.equal(responseVerdict(dir).verdict, "pass");
    assert.match(result.stderr, new RegExp(`results/${FOREIGN}\\.json.*does not parse`));
  });

  red.fails("still blocks a reply that leaves a reference out, beside such a file", () => {
    const dir = stagedUnparsable(BLOCKING);
    const result = fire(dir, readSpec(dir));
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /the reply ends with the turn's reference list/);
    assert.ok(responseVerdict(dir).detail.includes(`results/${FOREIGN}.json`), responseVerdict(dir).detail);
  });
});
