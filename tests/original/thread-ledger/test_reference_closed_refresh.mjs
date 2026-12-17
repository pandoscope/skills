// A refresh that closes every shown entry still lists the clones (skills#432).
//
// skills#429 made the refresh list the clones' open pull requests only
// while the list shows an open entry, so a refresh whose issue list found
// every shown entry closed returned before the clone list. Before
// skills#429, a refresh that asked any repository went on to list the
// clones. It does again: a pull request of a clone that advances a ticket
// the list still shows is listed under it, in the turn the ticket closed.
// The fake gh of `reference_fixtures.mjs` answers and counts the requests.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  appendRecords,
  ghCalls,
  issue,
  opened,
  openTree,
  pullFrom,
  references,
  sessionRoot,
  setReplies,
  transcriptOf,
  userTurn,
  work,
} from "./reference_fixtures.mjs";

const CODES = { sk: "pandoscope/skills", pando: "pandoscope/pandoscope", wb: "pandoscope/waybill" };

const PANDO167 = "[pando#167](https://github.com/pandoscope/pandoscope/issues/167)";
const PR385 = "[sk!385](https://github.com/pandoscope/skills/pull/385)";

/**
 * The ticket's example: turn 1 caches pando#167 open, then turn 2 runs
 * with the ticket stale, the issue list answering it closed, and the
 * cloned pandoscope/skills holding pull request 385 open, which advances it.
 *
 * @returns {{result: object, calls: string[], s: object, transcript: string}}
 */
function closedInTurnTwo() {
  const s = sessionRoot([opened("2026-12-10T09:00:00+00:00", { thread: "paragraph", ticket: "pandoscope/pandoscope#167" })], {
    codes: CODES,
    replies: { "repos/pandoscope/pandoscope/issues/167": issue(167, "The paragraph") },
  });
  const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Looked around.", "t1"));
  const first = references(s, transcript);
  assert.equal(first.status, 0, first.stderr);
  setReplies(s, {
    "repos/pandoscope/pandoscope/issues?*": [issue(167, "The paragraph", "closed")],
    "repos/pandoscope/skills/pulls?*": [pullFrom(385, "Bring the paragraph", "claude/pando167-paragraph", { body: "ADVANCES pandoscope/pandoscope#167" })],
  });
  const before = ghCalls(s).length;
  const next = Date.now();
  appendRecords(transcript, [userTurn(new Date(next).toISOString(), "Go on."), ...work(new Date(next + 1).toISOString(), "Looked again.", "t2")]);
  const result = references(s, transcript);
  assert.equal(result.status, 0, result.stderr);
  return { result, calls: ghCalls(s).slice(before).map((args) => args[args.length - 1]), s, transcript };
}

describe("ReferenceCache, a refresh that closes every shown entry (skills#432)", () => {
  it("lists an open pull request of a clone under the ticket the refresh found closed", () => {
    const { result } = closedInTurnTwo();
    assert.equal(
      openTree(result),
      ["### paragraph", "", `- CLOSED: ${PANDO167} - The paragraph`, `  - ${PR385} (advances)`, ""].join("\n"),
    );
  });

  it("asks the ticket's repository once and each clone once, and nothing more in the same turn", () => {
    const { s, transcript, calls } = closedInTurnTwo();
    assert.deepEqual(calls.map((target) => target.replace(/\?.*$/, "")).sort(), [
      "repos/pandoscope/pandoscope/issues",
      "repos/pandoscope/skills/pulls",
    ]);
    const before = ghCalls(s).length;
    const again = references(s, transcript);
    assert.equal(again.status, 0, again.stderr);
    assert.deepEqual(ghCalls(s).slice(before), []);
  });
});
