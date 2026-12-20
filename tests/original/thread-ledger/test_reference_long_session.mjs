// A long session's reference list (skills#456).
//
// `ledger references` read the whole transcript once per earlier turn,
// so its time grew with the session's turns times its length. What an
// earlier turn named is now stored in the reference cache, and a run
// reads only the turns since the store's last one. These tests run
// `referenceList` as the command does, without the forge.

import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";

import * as core from "../../../original/thread-ledger/core.mjs";
import { referenceList } from "../../../original/thread-ledger/references.mjs";
import { SESSION, URL, opened, sessionRoot, userTurn } from "./reference_fixtures.mjs";

const CODES = { sk: "pandoscope/skills" };

/** When the generated session's first record is stamped. */
const START = Date.parse("2026-12-01T00:00:00.000Z");

/** The ISO stamp of the generated session's record at `i`, one second apart. */
function at(i) {
  return new Date(START + i * 1000).toISOString();
}

function said(i, body, id) {
  return { type: "assistant", timestamp: at(i), message: { id, role: "assistant", content: [{ type: "text", text: body }] } };
}

function called(i, id, command) {
  return {
    type: "assistant",
    timestamp: at(i),
    message: { id: `m-${id}`, role: "assistant", content: [{ type: "tool_use", id, name: "Bash", input: { command } }] },
  };
}

function answered(i, id, output = "ok") {
  return { type: "user", timestamp: at(i), message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: output }] } };
}

/**
 * What the assistant writes in turn `k`, step `j`: a mix of every form
 * of reference the list reads.
 */
function prose(k, j) {
  const forms = [
    `Turn ${k}: picked up sk#${(k % 9) + 1} and pandoscope/skills#${(k % 7) + 20}; #${(k % 5) + 30} blocks it.`,
    `See https://github.com/pandoscope/skills/pull/${(k % 4) + 40} and https://github.com/pandoscope/skills/issues/${(k % 3) + 50}#issuecomment-${k}.`,
    `Placed \`build_sk${(k % 6) + 1}_order\` and noted ${"`"}#${k}${"`"} in code, which names nothing.`,
    `Nothing to name in step ${j}.`,
  ];
  return forms[j % forms.length];
}

/**
 * A session's transcript: `turns` turns of `size` records each, then
 * the current turn of `last` records. Each turn is a user turn, then
 * text, a tool call and its result, again and again.
 *
 * @returns {{records: object[], turnStart: Date, starts: Date[]}} the
 *   records, where the current turn begins, and where each turn begins
 */
function session(turns, size, last) {
  const records = [];
  const starts = [];
  const turn = (k, count) => {
    const end = records.length + count;
    starts.push(new Date(at(records.length)));
    records.push(userTurn(at(records.length), `Go on with turn ${k}.`));
    for (let j = 0; records.length < end; j += 1) {
      const id = `t${k}-${j}`;
      records.push(said(records.length, prose(k, j), `m-text-${id}`));
      const command = j === 1 ? `gh api -X POST repos/pandoscope/skills/issues/${(k % 8) + 60}/comments -f body=done` : "true";
      if (records.length < end) records.push(called(records.length, id, command));
      if (records.length < end) records.push(answered(records.length, id));
    }
  };
  for (let k = 0; k < turns; k += 1) turn(k, size);
  const first = records.length;
  turn(turns, last);
  assert.equal(records.length - first, last);
  return { records, turnStart: starts[starts.length - 1], starts };
}

function jsonl(records) {
  return records.map((record) => JSON.stringify(record)).join("\n") + "\n";
}

/** The events of a session that opened one thread on sk#1 before its first turn. */
const EVENTS = [opened("2026-11-30T23:00:00+00:00", { ticket: "pandoscope/skills#1" })];

/** A run of the list as the command makes it, with the forge left out. */
function run(s, text, turnStart, cache) {
  const list = referenceList({
    events: EVENTS,
    session: SESSION,
    sessionUrl: URL,
    turnStart,
    transcriptText: text,
    clones: [{ name: "skills", path: path.join(s.repos, "skills") }],
    config: CODES,
    root: s.root,
    waybillRoot: path.join(s.base, "waybill"),
    cache,
    read: null,
    now: "2026-12-20T00:00:00.000Z",
  });
  return { open: list.open, turn: list.turn, owed: list.owed, tickets: list.tickets };
}

function emptyCache() {
  return { refs: {}, orders: {}, pulls: {}, lists: {} };
}

/** A fixed transcript: four turns of twelve records, then the turn of nine. */
const FIXED = session(4, 12, 9);

/** The list `referenceList` gave for `FIXED` before skills#456. */
const FIXED_TURN = [
  "**This turn**",
  "",
  "- not tied to a thread",
  "  - [sk!40](https://github.com/pandoscope/skills/pull/40)",
  "  - [sk#5](https://github.com/pandoscope/skills/issues/5)",
  "  - [sk#24](https://github.com/pandoscope/skills/issues/24)",
  "  - [sk#34](https://github.com/pandoscope/skills/issues/34)",
  "  - [sk#51 comment](https://github.com/pandoscope/skills/issues/51#issuecomment-4)",
  "  - [sk#64](https://github.com/pandoscope/skills/issues/64)",
].join("\n");

describe("ReferenceListLongSession", () => {
  it("gives the list it gave before the turns were stored, for a fixed transcript", () => {
    const s = sessionRoot(EVENTS);
    const list = run(s, jsonl(FIXED.records), FIXED.turnStart, emptyCache());
    assert.equal(list.turn, FIXED_TURN);
  });

  it("stores what each earlier turn named in the reference cache", () => {
    const s = sessionRoot(EVENTS);
    const cache = emptyCache();
    run(s, jsonl(FIXED.records), FIXED.turnStart, cache);
    const stored = cache.turns?.[SESSION];
    assert.ok(stored, "the cache holds no stored turns for the session");
    assert.deepEqual(
      stored.windows.map((window) => window.from),
      FIXED.starts.slice(0, -1).map((start) => start.toISOString()),
    );
    assert.equal(stored.windows[stored.windows.length - 1].to, FIXED.turnStart.toISOString());
  });

  it("gives the same list from stored turns as without them", () => {
    const s = sessionRoot(EVENTS);
    const text = jsonl(FIXED.records);
    const cache = emptyCache();
    const fresh = run(s, text, FIXED.turnStart, cache);
    assert.ok(cache.turns?.[SESSION], "the first run stored no turns");
    const again = run(s, text, FIXED.turnStart, cache);
    assert.deepEqual(again, fresh);
  });

  it("gives the same list from turns stored by an earlier turn's run as without them", () => {
    const s = sessionRoot(EVENTS);
    const cache = emptyCache();
    // The run of an earlier turn, with the transcript as it stood then.
    const earlier = FIXED.starts[2];
    const then = FIXED.records.filter((record) => Date.parse(record.timestamp) < Date.parse(at(36)));
    run(s, jsonl(then), earlier, cache);
    assert.equal(cache.turns?.[SESSION]?.windows.length, 2, "the earlier run stored its two closed turns");
    const text = jsonl(FIXED.records);
    assert.deepEqual(run(s, text, FIXED.turnStart, cache), run(s, text, FIXED.turnStart, emptyCache()));
  });

  it("reads no record before the stored turns' end once they are stored", () => {
    const s = sessionRoot(EVENTS);
    const long = session(600, 25, 50);
    const text = jsonl(long.records);
    const cache = emptyCache();
    run(s, text, long.turnStart, cache);
    const parse = JSON.parse;
    let parsed = 0;
    JSON.parse = (...args) => {
      parsed += 1;
      return parse(...args);
    };
    try {
      run(s, text, long.turnStart, cache);
    } finally {
      JSON.parse = parse;
    }
    assert.ok(parsed <= 100, `a run with stored turns parsed ${parsed} lines; the turn holds 50 records`);
  });

  it("lists the turn of a 15,000-record session in under 5 seconds without stored turns", () => {
    const s = sessionRoot(EVENTS);
    const long = session(598, 25, 50);
    assert.equal(long.records.length, 15000);
    const text = jsonl(long.records);
    const began = performance.now();
    const list = run(s, text, long.turnStart, emptyCache());
    const seconds = (performance.now() - began) / 1000;
    assert.ok(list.turn, "the turn lists nothing");
    assert.ok(seconds < 5, `the run took ${seconds.toFixed(1)} seconds`);
  });

  it("lists the turn of a 15,000-record session in under 5 seconds with stored turns", () => {
    const s = sessionRoot(EVENTS);
    const long = session(598, 25, 50);
    const text = jsonl(long.records);
    const cache = emptyCache();
    const fresh = run(s, text, long.turnStart, cache);
    const began = performance.now();
    const list = run(s, text, long.turnStart, cache);
    const seconds = (performance.now() - began) / 1000;
    assert.deepEqual(list, fresh);
    assert.ok(seconds < 5, `the run took ${seconds.toFixed(1)} seconds`);
  });
});

describe("ReferenceListWholeTranscriptReads", () => {
  // `ticketWrites` and `turnWork` cut the turn by parsing every record
  // of the transcript, and the run no longer calls them (skills#456).
  it("exports no entry point that parses the whole transcript to cut a turn", () => {
    assert.equal("ticketWrites" in core, false);
    assert.equal("turnWork" in core, false);
  });
});
