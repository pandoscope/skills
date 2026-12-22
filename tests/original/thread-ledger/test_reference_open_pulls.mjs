// A listed ticket's open pull requests, and who closes a finished order (skills#384).
//
// The once-per-turn refresh lists each repository's changed tickets
// and pull requests. Every open pull request in that list whose body
// closes a cached ticket stands under the ticket, though neither the
// ledger nor an order names it. The fake gh of `reference_fixtures.mjs`
// answers and counts the requests.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { SKILL } from "./helpers.mjs";
import { cacheFile } from "../../../original/thread-ledger/references/cache.mjs";
import {
  CREATED,
  appendRecords,
  ghCalls,
  isSectionRead,
  issue,
  openTree,
  opened,
  pull,
  references,
  sessionRoot,
  transcriptOf,
  userTurn,
  work,
} from "./reference_fixtures.mjs";

const SK12 = "[sk#12](https://github.com/pandoscope/skills/issues/12)";
const SK34 = "[sk#34](https://github.com/pandoscope/skills/issues/34)";
const PR60 = "[sk!60](https://github.com/pandoscope/skills/pull/60)";
const PR61 = "[sk!61](https://github.com/pandoscope/skills/pull/61)";
const LIST = "repos/pandoscope/skills/issues?";
// The open pull request list of the session's clone of pandoscope/skills (skills#402).
const PULLS = "repos/pandoscope/skills/pulls?";

/**
 * A session whose one thread holds ticket sk#12 and names no pull
 * request. The first turn caches the ticket, and what `firstWork`
 * names; each list in `lists` is
 * what the forge's issue list answers in one later turn.
 *
 * @returns {{s: object, runs: {result: object, calls: string[][]}[]}}
 *   the session root, and each later turn's output and forge requests
 */
function laterTurns(lists, { replies = {}, firstWork = "Looked around." } = {}) {
  const s = sessionRoot([opened("2026-12-10T09:00:00+00:00")], {
    replies: { "repos/pandoscope/skills/issues/12": issue(12, "Fix it"), [`${PULLS}*`]: [], ...replies },
  });
  const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", firstWork, "t1"));
  const first = references(s, transcript);
  assert.equal(first.status, 0, first.stderr);

  const runs = [];
  for (const [n, list] of lists.entries()) {
    const replyFile = path.join(s.bin, "replies.json");
    const table = JSON.parse(fs.readFileSync(replyFile, "utf8"));
    fs.writeFileSync(replyFile, JSON.stringify({ ...table, [`${LIST}*`]: list }));
    const before = ghCalls(s).length;
    // The next turn begins now, after the earlier run read the forge.
    const next = Date.now();
    appendRecords(transcript, [
      userTurn(new Date(next).toISOString(), "Go on."),
      ...work(new Date(next + 1).toISOString(), "Looked again.", `t${n + 2}`),
    ]);
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    runs.push({ result, calls: ghCalls(s).slice(before) });
  }
  return { s, runs };
}

/** The open tree the run wrote to its file. */
function openPart(result) {
  return openTree(result);
}

describe("ReferenceTree, a listed ticket's open pull requests (skills#384)", () => {
  it("shows an open pull request whose body closes the ticket, though neither the ledger nor an order names it", () => {
    const { runs } = laterTurns([[pull(60, "Unnamed fix", { body: "CLOSES #12" })]]);
    assert.equal(
      openPart(runs[0].result),
      ["### fix-it", "", `- ${SK12} - Fix it`, `  - OPEN: ${PR60} - Unnamed fix`, ""].join("\n"),
    );
  });

  it("shows a pull request that closes two listed tickets under each of them", () => {
    const { runs } = laterTurns([[pull(60, "Unnamed fix", { body: "CLOSES #12\nCLOSES #34" })]], {
      replies: { "repos/pandoscope/skills/issues/34": issue(34, "Blocker") },
      firstWork: "Picked up sk#34.",
    });
    assert.equal(
      openPart(runs[0].result),
      [
        "### fix-it",
        "",
        `- ${SK12} - Fix it`,
        `  - OPEN: ${PR60} - Unnamed fix`,
        "",
        // The first turn named sk#34 without writing to a thread.
        "### not tied to a thread",
        "",
        `- ${SK34} - Blocker`,
        `  - OPEN: ${PR60} - Unnamed fix`,
        "",
      ].join("\n"),
    );
  });

  it("keeps the pull request under its ticket in a later turn whose list no longer returns it", () => {
    const { runs } = laterTurns([[pull(60, "Unnamed fix", { body: "CLOSES #12" })], []]);
    assert.match(openPart(runs[1].result), /\n {2}- OPEN: \[sk!60\]\([^)]+\) - Unnamed fix\n/);
  });

  it("makes one list request for the repository, reaching back to when the ticket was opened", () => {
    const { runs } = laterTurns([[pull(60, "Unnamed fix", { body: "CLOSES #12" })]]);
    // Besides the issue list, the one open pull request list of the clone (skills#402).
    // The open file's section reads are counted in test_reference_sections.mjs (skills#392).
    const targets = runs[0].calls.map((args) => args[args.length - 1]).filter((target) => !isSectionRead(target) || target.startsWith(PULLS));
    const lists = targets.filter((target) => target.startsWith(LIST));
    assert.equal(lists.length, 1, `requests: ${JSON.stringify(targets)}`);
    assert.equal(targets.filter((target) => target.startsWith(PULLS)).length, 1, `requests: ${JSON.stringify(targets)}`);
    assert.equal(targets.length, 2, `requests: ${JSON.stringify(targets)}`);
    const since = new URLSearchParams(lists[0].slice(LIST.length)).get("since");
    assert.ok(since && new Date(since) <= new Date(CREATED), `the list starts at ${since}, after the ticket was opened at ${CREATED}`);
  });

  it("shows a pull request that only advances the ticket in the short form (skills#387), and leaves out one that closes it but is no longer open", () => {
    const { runs } = laterTurns([
      [
        pull(61, "Advances it", { body: "ADVANCES #12" }),
        pull(62, "Merged fix", { merged: true, body: "CLOSES #12" }),
        pull(63, "Dropped fix", { state: "closed", body: "FIXES #12" }),
      ],
    ]);
    assert.equal(
      openPart(runs[0].result),
      ["### fix-it", "", `- ${SK12} - Fix it`, `  - ${PR61} (advances)`, ""].join("\n"),
    );
    assert.doesNotMatch(openTree(runs[0].result), /sk!6[23]/);
  });
});

describe("ReferenceCache, entries from before skills#384", () => {
  it("reads a reference again when the store's cache was written without a version", () => {
    const s = sessionRoot([opened("2026-12-10T09:00:00+00:00")], {
      replies: { "repos/pandoscope/skills/issues/12": issue(12, "Fix it"), [`${LIST}*`]: [] },
    });
    const file = cacheFile(s.root);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const old = { kind: "issue", title: "Old title", state: "open", tickets: [], checked: "2026-12-09T00:00:00.000Z" };
    fs.writeFileSync(file, JSON.stringify({ refs: { "pandoscope/skills#12": old }, orders: {} }));
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Looked around.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(
      ghCalls(s).some((args) => args[args.length - 1].startsWith(`${LIST}state=all&sort=created&`)),
      `the ticket was not read again: ${JSON.stringify(ghCalls(s))}`,
    );
    assert.match(openPart(result), /^- \[sk#12\]\([^)]+\) - Fix it\n/m);
  });

  it("fails when the forge's answer for a ticket carries no creation time", () => {
    const { created_at: _, ...bare } = issue(12, "Fix it");
    const s = sessionRoot([opened("2026-12-10T09:00:00+00:00")], { replies: { "repos/pandoscope/skills/issues/12": bare } });
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Looked around.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, /pandoscope\/skills#12/);
    assert.match(result.stderr, /created_at/);
  });
});

describe("SKILL.md on finished orders", () => {
  it("states, in the section on the reference list, who closes a finished order and when", () => {
    const text = fs.readFileSync(path.join(SKILL, "SKILL.md"), "utf8");
    const start = text.indexOf("**The reply ends with the turn's reference list.**");
    assert.ok(start >= 0, "SKILL.md lost the paragraph on the reference list");
    const section = text.slice(start, text.indexOf("The shortcodes are defined once", start)).replace(/\s+/g, " ");
    const sentences = section.split(/(?<=\.)\s/);
    assert.ok(
      sentences.some(
        (sentence) =>
          /session that placed the order closes/.test(sentence) &&
          /waybill/.test(sentence) &&
          /merged/.test(sentence) &&
          /folded into its parent pull request/.test(sentence) &&
          /review/.test(sentence),
      ),
      `no sentence says who closes a finished order and when:\n${section}`,
    );
    assert.ok(
      sentences.some((sentence) => /closed ticket/.test(sentence) && /only because of an open order/.test(sentence) && /order to close/.test(sentence)),
      `no sentence names the sign of an order to close:\n${section}`,
    );
  });
});
