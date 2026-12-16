// A comment's id is not a ticket (skills#391, point 5 of skills#387).
//
// A `gh api` call that posts a comment and prints the comment's bare id
// writes the commented ticket; the id names nothing. A create that
// prints the new ticket's bare number still names that ticket
// (skills#367), also when a comment call of the same command printed
// its id first.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { issue, opened, references, sessionRoot, text, transcriptOf } from "./reference_fixtures.mjs";

const ID = "7737012448";
const SK12 = "[sk#12](https://github.com/pandoscope/skills/issues/12)";
const SK77 = "[sk#77](https://github.com/pandoscope/skills/issues/77)";

/** A Bash call running `command`, and its result printing `output`. */
function bash(at, id, command, output) {
  const t = new Date(at).getTime();
  return [
    {
      type: "assistant",
      timestamp: new Date(t).toISOString(),
      message: { role: "assistant", content: [{ type: "tool_use", id, name: "Bash", input: { command } }] },
    },
    {
      type: "user",
      timestamp: new Date(t + 1000).toISOString(),
      message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: output }] },
    },
  ];
}

/** Run the command for a turn that wrote "Posting." and then ran `command`, printing `output`. */
function turnOf(command, output) {
  const s = sessionRoot([opened("2026-12-10T09:00:00+00:00")], {
    replies: {
      "repos/pandoscope/skills/issues/12": issue(12, "Fix it"),
      "repos/pandoscope/skills/issues/77": issue(77, "Follow-up"),
    },
  });
  const transcript = transcriptOf(s.base, [text("2026-12-10T10:01:00.000Z", "Posting."), ...bash("2026-12-10T10:01:01.000Z", "t1", command, output)]);
  const result = references(s, transcript);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.split("\n---\n")[1];
}

const COMMENT = "gh api repos/pandoscope/skills/issues/12/comments -f body=done --jq .id";
const CREATE = "gh api repos/pandoscope/skills/issues -f title=Follow-up --jq .number";

describe("References, a comment's printed id (skills#391)", () => {
  it("lists the commented ticket and no entry with the comment's id", () => {
    const turn = turnOf(COMMENT, `${ID}\n`);
    assert.ok(turn.includes(`  - OPEN: ${SK12} - Fix it`), turn);
    assert.doesNotMatch(turn, new RegExp(ID));
  });

  it("lists no entry with the id when the same command's create prints its number after the comment's id", () => {
    const turn = turnOf(`${COMMENT} && ${CREATE}`, `${ID}\n77\n`);
    assert.ok(turn.includes(`  - OPEN: ${SK12} - Fix it`), turn);
    assert.ok(turn.includes(`  - OPEN: ${SK77} - Follow-up`), turn);
    assert.doesNotMatch(turn, new RegExp(ID));
  });

  it("still lists the ticket a create names by its bare number (skills#367)", () => {
    const turn = turnOf(CREATE, "77\n");
    assert.ok(turn.includes(`  - OPEN: ${SK77} - Follow-up`), turn);
  });
});
