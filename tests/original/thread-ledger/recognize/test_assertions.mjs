// The Spec's assertions beside its table (skills#411).

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { missingReferences, referenceList } from "../../../../original/thread-ledger/references.mjs";
import { cacheFile, readCache } from "../../../../original/thread-ledger/references/cache.mjs";
import { refViolations } from "../../../../original/thread-ledger/references/prose.mjs";
import { readReferences } from "../../../../original/thread-ledger/references/recognize/index.mjs";
import {
  appendRecords,
  ghCalls,
  issue,
  opened,
  references,
  sessionRoot,
  transcriptOf,
  turnPart,
  userTurn,
  work,
} from "../reference_fixtures.mjs";
import { MAP, testEnv } from "./env.mjs";

const CODES = MAP.repos;
const GH = "https://github.com/pandoscope";

/** The replies of the Spec's table. */
const TABLE = [
  "review and merge evidence-memory#48 and #50",
  "decision-memory#75, #76, #82 and #87",
  "Both fixers are running: pando!173 (#476) and meta!272 (#469).",
  "I'll close #460.",
  "skills has no ticket newer than #411",
  "Then #7 is next.",
  "The other sessions' orders #459, #461 and #462",
  "Open decision-memory PRs are 12, 34, 56.",
  "It fixes `#19, 2 files`.",
  "Placed `implement_build_opus_sk411_1b` and #20.",
  "Merged sk#5 #6 and `sk#7`, #8.",
];

/** A Bash call of the session and its result. */
function call(at, id, command, result) {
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
      message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: result }] },
    },
  ];
}

/** A key of the list's form from a link to a ticket or pull request. */
function keyOfLink(link) {
  const at = /^https:\/\/github\.com\/(.+?)\/(?:issues|pull)\/(\d+)$/.exec(link);
  return at ? `${at[1]}#${at[2]}` : link;
}

describe("An unresolved number", () => {
  it("is in no tree, no cache entry and not in the open list, with a candidate or without", () => {
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")], {
      codes: CODES,
      replies: { "repos/pandoscope/skills/issues/12": issue(12, "Fix it") },
    });
    const transcript = transcriptOf(s.base, [
      ...call("2026-12-10T10:01:00.000Z", "read", "gh api repos/pandoscope/waybill/issues/476/comments", "[]"),
      ...work("2026-12-10T10:02:00.000Z", "Picked up sk#12. Then #476 and #460 are next.", "t1"),
    ]);
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const turn = turnPart(result.stdout).trimEnd();
    assert.ok(turn.endsWith(`Unresolved numbers\n\n- #476: [wb#476](${GH}/waybill/issues/476)\n- #460: (no repository named)`), turn);
    const tree = turn.slice(0, turn.indexOf("Unresolved numbers"));
    assert.doesNotMatch(tree, /476|460/, tree);
    const cache = JSON.parse(fs.readFileSync(cacheFile(s.root), "utf8"));
    assert.deepEqual(Object.keys(cache.refs).filter((key) => /#(?:476|460)$/.test(key)), []);
    assert.doesNotMatch(result.openText ?? "", /476|460/, result.openText ?? "");
    const asked = ghCalls(s).map((args) => args[args.length - 1]);
    assert.ok(!asked.some((apiPath) => /\/(?:476|460)\b/.test(apiPath)), asked.join("\n"));
  });

  it("alone makes no turn owe the list, and the hook asks for no line of its section", () => {
    const transcriptText = [
      userTurn("2026-12-10T10:00:00.000Z", "Go."),
      ...work("2026-12-10T10:01:00.000Z", "Then #476 is next.", "t1"),
    ]
      .map((record) => JSON.stringify(record))
      .join("\n");
    const list = referenceList({
      events: [],
      session: "session_refs",
      sessionUrl: null,
      turnStart: new Date("2026-12-10T10:00:00.000Z"),
      transcriptText,
      clones: [],
      config: MAP,
      root: "/nonexistent-store",
      waybillRoot: "/nonexistent-waybill",
      cache: { refs: {}, orders: {} },
      read: null,
      now: "2026-12-10T10:02:00.000Z",
    });
    assert.equal(list.owed, false);
    assert.ok(list.turn.endsWith("Unresolved numbers\n\n- #476: (no repository named)"), list.turn);
    assert.deepEqual(missingReferences("Done.\n\n**This turn**\n\nNothing named this turn.", list.turn), []);
  });

  it("is dropped from the cache when an earlier version marked its entry guessed", () => {
    const s = sessionRoot([]);
    fs.mkdirSync(path.dirname(cacheFile(s.root)), { recursive: true });
    const refs = {
      "pandoscope/skills#77": { kind: "issue", title: "Guessed", state: "open", guessed: true },
      "pandoscope/skills#12": { kind: "issue", title: "Named", state: "open" },
    };
    fs.writeFileSync(cacheFile(s.root), JSON.stringify({ version: 2, refs, orders: {} }));
    assert.deepEqual(Object.keys(readCache(s.root).refs), ["pandoscope/skills#12"]);
  });
});

describe("Two runs of references in one turn", () => {
  it("print the same list when only the first run stands between them", () => {
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")], {
      codes: CODES,
      replies: {
        "repos/pandoscope/skills/issues/12": issue(12, "Fix it"),
        "repos/pandoscope/skills/issues/411": issue(411, "The reference list"),
      },
    });
    const transcript = transcriptOf(s.base, [
      ...work("2026-12-10T10:01:00.000Z", "Read `sk#411`.", "t0"),
      userTurn("2026-12-10T10:05:00.000Z", "Go on."),
      ...work("2026-12-10T10:06:00.000Z", "Picked up sk#12. Nothing is newer than #411, and #12 waits.", "t1"),
    ]);
    const first = references(s, transcript);
    assert.equal(first.status, 0, first.stderr);
    appendRecords(
      transcript,
      call("2026-12-10T10:07:00.000Z", "ledger", `node "$LEDGER" references --repos ${s.repos}`, `${first.stdout}${GH}/meta/issues/411`),
    );
    const second = references(s, transcript);
    assert.equal(second.status, 0, second.stderr);
    assert.equal(turnPart(second.stdout), turnPart(first.stdout));
    assert.match(turnPart(first.stdout), /- #411: OPEN: \[sk#411\]/);
  });
});

describe("A bare number", () => {
  it("resolves only through a continuation", () => {
    const texts = [...TABLE, "sk#1, #2 and #3 #4", "[sk#1](https://github.com/pandoscope/skills/issues/1) and #2", "abc1234 and #5"];
    for (const text of texts) {
      for (const token of readReferences(text, testEnv()).references) {
        if (token.kind === "bare") assert.equal(token.outcome, "continuation", `${text}: ${JSON.stringify(token)}`);
      }
    }
  });
});

describe("The prose check and the list", () => {
  for (const text of TABLE) {
    it(`read ${JSON.stringify(text)} alike`, () => {
      const read = readReferences(text, testEnv());
      const listed = read.references
        .filter((token) => !token.inCode && ["full", "shortcode", "repo-name", "bare"].includes(token.kind))
        .map((token) => `${token.repo}#${token.n}`);
      const violations = refViolations(text, MAP, new Set(), testEnv()).filter((violation) => !violation.link);
      const checked = violations.map((violation) => keyOfLink(/\]\(([^)]+)\)$/.exec(violation.canonical ?? "")?.[1] ?? ""));
      assert.deepEqual(checked, listed);
      const flagged = new Set(violations.map((violation) => violation.at));
      for (const token of read.unresolved) assert.ok(!flagged.has(token.start), `${text}: ${token.sigil}${token.n} is flagged`);
    });
  }
});
