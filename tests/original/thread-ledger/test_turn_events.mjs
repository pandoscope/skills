// Whose turn an event belongs to.
//
// One function decides it for every check and for the reference list
// (skills#367): the events this session wrote inside the turn. A pull of
// the store brings in other sessions' events and the close-loop's,
// stamped inside the turn, and none of them is work the turn did.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

import { activeThreads, turnEvents } from "../../../original/thread-ledger/core.mjs";

const START = new Date("2026-12-11T10:00:00Z");

const own = (ev, thread, at, extra = {}) => ({
  ev,
  thread,
  at,
  anchor: { session: "session_me", msg: 2 },
  ...extra,
});

const events = [
  own("opened", "earlier", "2026-12-11T09:00:00+00:00", { title: "Earlier", ticket: "o/r#1" }),
  own("progress", "mine", "2026-12-11T10:00:05+00:00"),
  {
    ev: "completed",
    thread: "theirs",
    pr: "o/r#9",
    at: "2026-12-11T10:00:10+00:00",
    anchor: { session: "session_other", msg: 4 },
  },
  {
    ev: "completed",
    thread: "earlier",
    pr: "o/r#8",
    note: "o/r#1 closed",
    by: "bot",
    at: "2026-12-11T10:00:20+00:00",
    anchor: { session: "bot" },
  },
  own("sealed", undefined, "2026-12-11T10:00:30+00:00"),
];

describe("TurnEvents", () => {
  it("holds a turn to the events its own session wrote inside it", () => {
    assert.deepEqual(
      turnEvents(events, "session_me", START).map((event) => event.ev),
      ["progress", "sealed"],
    );
  });

  it("another session's event and the close-loop's are not the turn's", () => {
    const threads = turnEvents(events, "session_me", START).map((event) => event.thread);
    assert.ok(!threads.includes("theirs"));
    assert.ok(!threads.includes("earlier"));
  });

  it("a turn with no boundary owns no event", () => {
    assert.deepEqual(turnEvents(events, "session_me", null), []);
  });

  it("an event with no stamp is not inside any turn", () => {
    const unstamped = [{ ev: "progress", thread: "mine", anchor: { session: "session_me" } }];
    assert.deepEqual(turnEvents(unstamped, "session_me", START), []);
  });

  it("the active threads are the threads of the turn's events", () => {
    assert.deepEqual([...activeThreads(events, "session_me", START)], ["mine"]);
  });
});

// The rule of skills#367: no check reads `event.by` to decide whose
// turn an event belongs to, and no check repeats the session filter
// that `turnEvents` holds.
describe("OneFunctionDecidesTheTurn", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const skill = path.join(here, "../../../original/thread-ledger");
  const readers = [
    ...fs.readdirSync(path.join(skill, "checks")).map((name) => path.join("checks", name)),
    "context.mjs",
    "references.mjs",
    "heartbeat.mjs",
    path.join("core", "state.mjs"),
  ];

  for (const file of readers) {
    it(`${file} decides no turn by itself`, () => {
      const source = fs.readFileSync(path.join(skill, file), "utf8");
      assert.doesNotMatch(source, /\bevent\.by\b/);
      const filters = source.match(/anchor\?\.session\s*===/g) ?? [];
      const allowed = file === path.join("core", "state.mjs") ? 1 : 0;
      assert.equal(filters.length, allowed, `${file} filters events by session itself`);
    });
  }
});
