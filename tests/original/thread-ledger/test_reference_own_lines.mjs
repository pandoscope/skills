// The list's own lines are not references the turn named (skills#391, point 7 of skills#387).
//
// When the Stop hook blocks a turn, the blocked reply has already
// printed the list, and the next run reads that reply as part of the
// turn's work. Everything from the line that names the file of the open
// tree (skills#394) or a line `**This turn**` to the end of that
// assistant message is the command's own output and names nothing.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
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
  openTree,
  transcriptOf,
  turnPart,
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
function blockedOnce(before, { openPath = null } = {}) {
  const s = sessionRoot([opened("2026-12-10T09:00:00+00:00")], { replies: REPLIES });
  const records = work("2026-12-10T10:01:00.000Z", "Looked around.", "t1");
  const transcript = transcriptOf(s.base, records);
  const env = openPath ? { LEDGER_OPEN_PATH: openPath(s) } : {};
  const first = references(s, transcript, env);
  assert.equal(first.status, 0, first.stderr);
  const again = transcriptOf(s.base, [
    ...records,
    text("2026-12-10T10:02:00.000Z", `${before}${first.stdout}`),
    userTurn("2026-12-10T10:02:30.000Z", "Stop hook feedback: end the reply with the list."),
    toolUse("2026-12-10T10:03:00.000Z", "t2"),
    toolResult("2026-12-10T10:03:01.000Z", "t2"),
  ]);
  complianceLog(s.base, [{ msg: 1, turnKey: TURN, outcome: "blocked" }]);
  const second = references(s, again, env);
  assert.equal(second.status, 0, second.stderr);
  return { first, second };
}

describe("References, the list a blocked reply printed (skills#391)", () => {
  it("shows `Nothing named this turn.` on the second run of a turn that named nothing", () => {
    const { first, second } = blockedOnce("Nothing to answer.\n\n");
    assert.match(openTree(first), /sk#12/, "the first run's list names nothing to leave out");
    const turn = turnPart(second.stdout);
    assert.equal(turn, ["**This turn**", "", "Nothing named this turn.", ""].join("\n"));
  });

  it("still counts a reference the turn named in its own words before the list", () => {
    const { second } = blockedOnce("Picked up sk#34.\n\n");
    const turn = turnPart(second.stdout);
    assert.equal(turn, ["**This turn**", "", "- not tied to a thread", `  - OPEN: ${SK34} - Blocker`, ""].join("\n"));
  });

  it("names nothing in the line of a file it could not write, though the line holds a reference's shape", () => {
    // The failure's message is the system's, and repeats the path outside the backticks.
    const openPath = (s) => {
      const blocker = path.join(s.base, "sk#34");
      fs.writeFileSync(blocker, "not a directory\n");
      return path.join(blocker, "open.md");
    };
    const { first, second } = blockedOnce("Nothing to answer.\n\n", { openPath });
    assert.match(first.stdout.split("\n")[0], /not written to .*sk#34/, first.stdout);
    const turn = turnPart(second.stdout);
    assert.equal(turn, ["**This turn**", "", "Nothing named this turn.", ""].join("\n"));
  });
});
