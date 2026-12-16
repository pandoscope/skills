// The list's own lines are not references the turn named (skills#391, point 7 of skills#387).
//
// When the Stop hook blocks a turn, the blocked reply has already
// printed the list, and the next run reads that reply as part of the
// turn's work. Everything from a line `**Open in the session**` or
// `**This turn**` to the end of that assistant message is the command's
// own output and names nothing.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  complianceLog,
  issue,
  opened,
  references,
  sessionRoot,
  text,
  toolResult,
  toolUse,
  transcriptOf,
  TURN,
  userTurn,
  work,
} from "./reference_fixtures.mjs";

const SK34 = "[sk#34](https://github.com/pandoscope/skills/issues/34)";

const REPLIES = {
  "repos/pandoscope/skills/issues/12": issue(12, "Fix it"),
  "repos/pandoscope/skills/issues/34": issue(34, "Blocker"),
};

/**
 * Run the command twice for one turn: once as the turn's last tool
 * call, then again after the reply, which opens with `before` and
 * carries the first run's output, was blocked once.
 */
function blockedOnce(before) {
  const s = sessionRoot([opened("2026-12-10T09:00:00+00:00")], { replies: REPLIES });
  const records = work("2026-12-10T10:01:00.000Z", "Looked around.", "t1");
  const transcript = transcriptOf(s.base, records);
  const first = references(s, transcript);
  assert.equal(first.status, 0, first.stderr);
  const again = transcriptOf(s.base, [
    ...records,
    text("2026-12-10T10:02:00.000Z", `${before}${first.stdout}`),
    userTurn("2026-12-10T10:02:30.000Z", "Stop hook feedback: end the reply with the list."),
    toolUse("2026-12-10T10:03:00.000Z", "t2"),
    toolResult("2026-12-10T10:03:01.000Z", "t2"),
  ]);
  complianceLog(s.base, [{ msg: 1, turnKey: TURN, outcome: "blocked" }]);
  const second = references(s, again);
  assert.equal(second.status, 0, second.stderr);
  return { first, second };
}

describe("References, the list a blocked reply printed (skills#391)", () => {
  it("shows `Nothing named this turn.` on the second run of a turn that named nothing", () => {
    const { first, second } = blockedOnce("Nothing to answer.\n\n");
    assert.match(first.stdout, /sk#12/, "the first run's list names nothing to leave out");
    const [, turn] = second.stdout.split("\n---\n");
    assert.equal(turn, ["", "**This turn**", "", "Nothing named this turn.", ""].join("\n"));
  });

  it("still counts a reference the turn named in its own words before the list", () => {
    const { second } = blockedOnce("Picked up sk#34.\n\n");
    const [, turn] = second.stdout.split("\n---\n");
    assert.equal(turn, ["", "**This turn**", "", "- not tied to a thread", `  - OPEN: ${SK34} - Blocker`, ""].join("\n"));
  });
});
