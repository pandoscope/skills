// A result file the heartbeat cannot read (skills#448).
//
// The result files the heartbeat reads are other sessions' as often as
// the session's own. One that cannot be read costs its own order only:
// the hook names the file and checks the turn's bookkeeping as before.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { fakeGh, issue, orderPull, pull, replaceResult, waybillOrders } from "../thread-ledger/reference_fixtures.mjs";
import { SKILL, fire, readSpec, stage } from "./staging.mjs";

/** A turn that opened a thread for skills#99; its reply passes. */
const PASSING = "73-the-reply-ends-with-the-list";

/** The same turn, whose reply leaves a reference out. */
const BLOCKING = "77-a-reference-left-out-of-the-list";

/** A turn whose commit never reached its upstream, so a check other than the list's blocks it. */
const UNPUSHED = "06-unpushed-work";

/** The shortcode map of those katas, with the waybill's repository, which an order's line needs. */
const CODES = {
  skills: "pandoscope/skills",
  AET: "pandoscope/agentic-engineering-template",
  wb: "pandoscope/waybill",
};

/** Another session's review order, of a ticket this session never named. */
const FOREIGN = "review_spec-fidelity_opus_sk7_1";

/** Another session's review order, of a pull request of this session's earlier thread. */
const REVIEW = "review_spec-fidelity_opus_sk41_1";

/** The session of the katas' log. */
const SESSION = "session_kata_clean";
const SESSION_URL = `https://claude.test/code/${SESSION}`;

/** Stage `kata` with its waybill a clone that holds `orders`. */
function stagedWaybill(kata, orders) {
  const dir = stage(kata);
  fs.mkdirSync(path.join(dir, "waybill"), { recursive: true });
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

/** Put an earlier thread with a pull request into the session's log, before the turn. */
function recordEarlierThread(dir) {
  const log = path.join(dir, "store", "ledger", `${SESSION}.jsonl`);
  const lines = fs.readFileSync(log, "utf8").trimEnd().split("\n");
  const anchor = { session: SESSION, msg: 1, url: SESSION_URL };
  const earlier = [
    { ev: "opened", thread: "earlier-work", title: "Earlier work", ticket: "pandoscope/skills#40", at: "2026-08-03T09:50:00+00:00", anchor },
    { ev: "progress", thread: "earlier-work", pct: 50, pr: "pandoscope/skills#41", at: "2026-08-03T09:51:00+00:00", anchor },
  ];
  lines.splice(-1, 0, ...earlier.map((event) => JSON.stringify(event)));
  fs.writeFileSync(log, `${lines.join("\n")}\n`);
}

/** Run `ledger references`, as the session does before its turn ends: the cache then holds what the Stop reads. */
function listReferences(dir, waybillPr) {
  const bin = fakeGh(path.join(dir, "bin"), {
    "repos/pandoscope/skills/issues/99": issue(99, "Roll the hygiene rules out"),
    "repos/pandoscope/skills/issues/97": issue(97, "Hygiene rules, part one", "closed"),
    "repos/pandoscope/skills/issues/40": issue(40, "Earlier work"),
    "repos/pandoscope/skills/issues/41": pull(41, "Earlier work, part one", { body: "CLOSES #40" }),
    [`repos/pandoscope/waybill/pulls?state=all&head=pandoscope:order/${REVIEW}`]: [orderPull(5, REVIEW, waybillPr)],
  });
  const args = ["--root", path.join(dir, "store"), "--session-url", SESSION_URL, "--transcript", path.join(dir, "transcript.jsonl")];
  const result = spawnSync(
    process.execPath,
    [path.join(SKILL, "ledger.mjs"), ...args, "references", "--repos", path.join(dir, "repos")],
    { encoding: "utf8", env: { PATH: `${bin}${path.delimiter}${process.env.PATH}`, HOME: path.join(dir, "home") } },
  );
  assert.equal(result.status, 0, result.stderr);
}

/**
 * The turn the ticket reports: after the session listed its references,
 * another session's review result arrives with neither a state nor a
 * session id.
 *
 * @param {object} [options]
 * @param {string} [options.waybillPr] the state of the order's waybill pull request
 * @param {string} [options.alsoNamed] a reference the turn's first text names besides its own
 */
function stagedStateless({ waybillPr = "open", alsoNamed = null } = {}) {
  const order = { name: REVIEW, subject: "pandoscope/skills#41", tickets: ["pandoscope/skills#40"], result: { state: "incomplete" } };
  const dir = stagedWaybill(PASSING, [order]);
  recordEarlierThread(dir);
  if (alsoNamed) {
    const transcript = path.join(dir, "transcript.jsonl");
    const own = "Opening the rollout thread for skills#99";
    const text = fs.readFileSync(transcript, "utf8");
    assert.ok(text.includes(own), text);
    fs.writeFileSync(transcript, text.replace(own, `${own}, after a look at ${alsoNamed}`));
  }
  listReferences(dir, waybillPr);
  const result = { order_id: REVIEW, findings: [], head: "0123abc", model_tier: "opus", pass: "spec-fidelity", pr: "pandoscope/skills#41" };
  replaceResult({ base: dir }, REVIEW, JSON.stringify(result));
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

describe("The Stop hook and a result file that does not parse (skills#448)", () => {
  it("checks the turn and names a foreign order's result file that does not parse", () => {
    const dir = stagedUnparsable(PASSING);
    const result = fire(dir, readSpec(dir));
    assert.equal(result.status, 0, result.stderr);
    assert.equal(responseVerdict(dir).verdict, "pass");
    assert.match(result.stderr, new RegExp(`results/${FOREIGN}\\.json.*does not parse`));
  });

  it("still blocks a reply that leaves a reference out, beside such a file", () => {
    const dir = stagedUnparsable(BLOCKING);
    const result = fire(dir, readSpec(dir));
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /the reply ends with the turn's reference list/);
    assert.ok(responseVerdict(dir).detail.includes(`results/${FOREIGN}.json`), responseVerdict(dir).detail);
  });
});

describe("The Stop hook on a turn it does not seal, beside such a file (skills#448)", () => {
  const named = new RegExp(`results/${FOREIGN}\\.json.*does not parse`);

  it("names the file ahead of the reason when the reply's list blocks the turn", () => {
    const dir = stagedUnparsable(BLOCKING);
    const result = fire(dir, readSpec(dir));
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, named);
    // The reason ends with the list to repeat verbatim, so nothing follows it.
    assert.ok(result.stderr.search(named) < result.stderr.indexOf("The turn is not complete"), result.stderr);
  });

  it("names the file when another check blocks the turn", () => {
    const dir = stagedUnparsable(UNPUSHED);
    const result = fire(dir, readSpec(dir));
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /Unpushed: skills/);
    assert.match(result.stderr, named);
  });

  it("names the file when it releases the turn unsealed over another check", () => {
    const dir = stagedUnparsable(UNPUSHED);
    const result = fire(dir, { ...readSpec(dir), stop_hook_active: true });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /released UNSEALED/);
    assert.match(result.stderr, named);
  });

  it("names the file on an observed turn, which it never blocks", () => {
    const dir = stagedUnparsable(UNPUSHED);
    const result = fire(dir, { ...readSpec(dir), observe: true });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, named);
  });
});

describe("The Stop hook and a result file that names no state (skills#448)", () => {
  it("checks the turn, shows the order as UNKNOWN and names its file", () => {
    const dir = stagedStateless();
    const result = fire(dir, readSpec(dir));
    assert.equal(result.status, 0, result.stderr);
    assert.equal(responseVerdict(dir).verdict, "pass");
    assert.match(result.stderr, new RegExp(`results/${REVIEW}\\.json.*names no state`));
    const open = fs.readFileSync(path.join(dir, "repos", "open-in-session.md"), "utf8");
    assert.ok(open.includes(`- UNKNOWN: [${REVIEW}](https://github.com/pandoscope/waybill/pull/5)`), open);
  });

  it("names the file of a closed order the turn's list holds", () => {
    const dir = stagedStateless({ waybillPr: "closed", alsoNamed: "skills!41" });
    const result = fire(dir, readSpec(dir));
    // The staged reply lists only its own thread, so the list it is owed blocks the turn.
    assert.equal(result.status, 2, result.stderr);
    assert.ok(result.stderr.includes(`- CLOSED: [${REVIEW}](https://github.com/pandoscope/waybill/pull/5)`), result.stderr);
    assert.match(result.stderr, new RegExp(`results/${REVIEW}\\.json.*names no state`));
  });
});
