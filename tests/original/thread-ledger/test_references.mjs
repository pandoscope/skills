// The turn's reference list — `ledger references` (skills#342).
//
// The command builds the list from the transcript and the ledger, and
// the Stop hook compares the reply's ending against the same function.
// These tests spawn the CLI as a session would. The layout of the list,
// a part for what is open in the session and a part for the turn, is
// skills#365, and `test_reference_tree.mjs` covers it. The open part goes
// to a file (skills#394), and `test_reference_open_file.mjs` covers that.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { writeLog } from "./helpers.mjs";
import {
  TURN,
  complianceLog,
  issue,
  openFile,
  openTree,
  opened,
  pull,
  recordsPr,
  references,
  sessionRoot,
  text,
  toolResult,
  toolUse,
  transcriptOf,
  turnPart,
  userTurn,
} from "./reference_fixtures.mjs";

const SK12 = "[sk#12](https://github.com/pandoscope/skills/issues/12)";
const SK34 = "[sk#34](https://github.com/pandoscope/skills/issues/34)";

const REPLIES = {
  "repos/pandoscope/skills/issues/12": issue(12, "Fix it"),
  "repos/pandoscope/skills/issues/20": issue(20, "Old one", "closed"),
  "repos/pandoscope/skills/issues/34": issue(34, "Blocker"),
  "repos/pandoscope/skills/issues/40": pull(40, "Fix it, part one"),
};

/** The open tree after a turn that named sk#12 and #34. */
const OPEN_TREE = ["### fix-it", "", `- ${SK12} - Fix it`, `- ${SK34} - Blocker`, ""].join("\n");

/** The output for a turn that named sk#12, #34 and the clone's commit. */
function threeNamed(s) {
  const hash = s.hash;
  return [
    `Open in the session: 2 tickets in \`${openFile(s)}\``,
    "",
    "**This turn**",
    "",
    "- new thread: fix-it",
    `  - OPEN: ${SK12} - Fix it`,
    `  - OPEN: ${SK34} - Blocker`,
    `  - [sk@${hash.slice(0, 7)}](https://github.com/pandoscope/skills/commit/${hash})`,
    "",
  ].join("\n");
}

describe("ReferenceList", () => {
  it("prints a shortcode ref, a bare number and a commit hash as links under their thread", () => {
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")], { replies: REPLIES });
    const short = s.hash.slice(0, 7);
    const transcript = transcriptOf(s.base, [
      text("2026-12-10T10:01:00.000Z", `Picked up sk#12 and #34, which blocks it, and ${short} is the fix.`),
      toolUse("2026-12-10T10:01:01.000Z", "t1"),
      toolResult("2026-12-10T10:01:02.000Z", "t1"),
    ]);
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, threeNamed(s));
    assert.equal(openTree(result), OPEN_TREE);
  });

  it("prints nothing for a session with no thread and no reference", () => {
    const s = sessionRoot([], { replies: REPLIES });
    const transcript = transcriptOf(s.base, [
      text("2026-12-10T10:01:00.000Z", "Looked around; nothing to touch."),
      toolUse("2026-12-10T10:01:01.000Z", "t1"),
      toolResult("2026-12-10T10:01:02.000Z", "t1"),
    ]);
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "");
  });

  it("reads the turn's work up to its last tool call, not the reply after it", () => {
    // The reply carries the list; a reference only the reply names was
    // not part of the work the list reports.
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")], { replies: REPLIES });
    const transcript = transcriptOf(s.base, [
      toolUse("2026-12-10T10:01:01.000Z", "t1"),
      toolResult("2026-12-10T10:01:02.000Z", "t1"),
      text("2026-12-10T10:02:00.000Z", "Done; sk#77 is next."),
    ]);
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stdout, /sk#77/);
    assert.match(result.stdout, /\[sk#12\]/);
  });

  it("links a comment and a pull request the ledger records under the thread", () => {
    const s = sessionRoot(
      [opened("2026-12-10T10:00:05+00:00"), recordsPr("2026-12-10T10:00:30+00:00", "pandoscope/skills#40")],
      { replies: REPLIES },
    );
    const comment = "https://github.com/pandoscope/skills/issues/12#issuecomment-555";
    const transcript = transcriptOf(s.base, [
      text("2026-12-10T10:01:00.000Z", `Answered at ${comment}.`),
      toolUse("2026-12-10T10:01:01.000Z", "t1"),
      toolResult("2026-12-10T10:01:02.000Z", "t1"),
    ]);
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const turn = turnPart(result.stdout);
    const lines = turn.split("\n");
    assert.ok(lines.includes("  - OPEN: [sk!40](https://github.com/pandoscope/skills/pull/40) - Fix it, part one"), turn);
    assert.ok(lines.includes(`  - [sk#12 comment](${comment})`), turn);
  });

  it("lists the whole turn after the hook blocked it (skills#360)", () => {
    // The block's feedback reaches the transcript as a user turn; the
    // turn still began where the blocking Stop recorded it.
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")], { replies: REPLIES });
    const short = s.hash.slice(0, 7);
    const transcript = transcriptOf(s.base, [
      text("2026-12-10T10:01:00.000Z", `Picked up sk#12 and #34, which blocks it, and ${short} is the fix.`),
      toolUse("2026-12-10T10:01:01.000Z", "t1"),
      toolResult("2026-12-10T10:01:02.000Z", "t1"),
      text("2026-12-10T10:02:00.000Z", "Done."),
      userTurn("2026-12-10T10:02:30.000Z", "Stop hook feedback: end the reply with the list."),
    ]);
    complianceLog(s.base, [{ msg: 1, turnKey: TURN, outcome: "blocked" }]);
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, threeNamed(s));
    assert.equal(openTree(result), OPEN_TREE);
  });

  it("lists the turn from the last user turn when the hook has not blocked it", () => {
    // The log holds the previous turn's seal; the principal spoke since.
    const s = sessionRoot([opened("2026-12-10T09:00:05+00:00")], { replies: REPLIES });
    const transcript = transcriptOf(s.base, [
      text("2026-12-10T10:01:00.000Z", "Picked up sk#12."),
      toolUse("2026-12-10T10:01:01.000Z", "t1"),
      toolResult("2026-12-10T10:01:02.000Z", "t1"),
      text("2026-12-10T10:02:00.000Z", "Done."),
      userTurn("2026-12-10T10:03:00.000Z", "Now sk#77."),
      toolUse("2026-12-10T10:03:30.000Z", "t2"),
      toolResult("2026-12-10T10:03:31.000Z", "t2"),
    ]);
    complianceLog(s.base, [{ msg: 1, turnKey: TURN, outcome: "sealed" }]);
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(turnPart(result.stdout), ["**This turn**", "", "Nothing named this turn.", ""].join("\n"));
  });

  it("holds the turn to the threads its own session wrote to (skills#353)", () => {
    // A pull of the store brings in the close-loop's events stamped
    // inside the turn: one closes a thread of another session, one
    // closes this session's earlier thread when its ticket closed.
    // Neither is an event this session wrote in the turn.
    const s = sessionRoot(
      [
        opened("2026-12-10T09:00:00+00:00", { thread: "old-one", title: "Old one", ticket: "pandoscope/skills#20" }),
        opened("2026-12-10T10:00:05+00:00"),
      ],
      { replies: REPLIES },
    );
    writeLog(s.root, "session_other", [
      { ...opened("2026-12-10T08:00:00+00:00", { thread: "theirs", title: "Theirs", ticket: "pandoscope/skills#30" }), anchor: { session: "session_other", msg: 1, url: "https://claude.test/code/session_other" } },
    ]);
    writeLog(s.root, "bot", [
      { ev: "completed", thread: "old-one", note: "pandoscope/skills#20 closed", by: "bot", at: "2026-12-10T10:00:40+00:00", anchor: { session: "bot" } },
      { ev: "completed", thread: "theirs", note: "pandoscope/skills#30 closed", by: "bot", at: "2026-12-10T10:00:50+00:00", anchor: { session: "bot" } },
    ]);
    const transcript = transcriptOf(s.base, [
      text("2026-12-10T10:01:00.000Z", "Picked up sk#12."),
      toolUse("2026-12-10T10:01:01.000Z", "t1"),
      toolResult("2026-12-10T10:01:02.000Z", "t1"),
    ]);
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(turnPart(result.stdout), ["**This turn**", "", "- new thread: fix-it", `  - OPEN: ${SK12} - Fix it`, ""].join("\n"));
    assert.doesNotMatch(result.stdout, /theirs|sk#30/);
  });

  it("fails without a clone directory to look commits up in", () => {
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")]);
    const transcript = transcriptOf(s.base, []);
    const result = references({ ...s, repos: "" }, transcript);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /references needs --repos/);
  });

  it("fails without the waybill's shortcode map", () => {
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")]);
    fs.rmSync(path.join(s.base, "waybill"), { recursive: true });
    const transcript = transcriptOf(s.base, []);
    const result = references(s, transcript);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /no waybill shortcode map/);
  });
});
