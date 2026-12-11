// The reference list as a tree of tickets, pull requests and orders (skills#365).
//
// `ledger references` prints two parts: what is open in the session,
// and the same tree cut to what the turn named. Titles and states come
// from a cache in the store that the command fills through the forge;
// the fake gh of `reference_fixtures.mjs` answers and counts those
// requests.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { SKILL } from "./helpers.mjs";
import {
  appendRecords,
  ghCalls,
  issue,
  opened,
  orderPull,
  pull,
  recordsPr,
  references,
  sessionRoot,
  transcriptOf,
  userTurn,
  waybillOrders,
  work,
} from "./reference_fixtures.mjs";

const CODES = { sk: "pandoscope/skills", wb: "pandoscope/waybill" };
const SPEC = "review_spec-fidelity_opus_sk40_1";
const PROSE = "review_prose_opus_sk40_1";

const SK12 = "[sk#12](https://github.com/pandoscope/skills/issues/12)";
const SK34 = "[sk#34](https://github.com/pandoscope/skills/issues/34)";
const PR40 = "[sk!40](https://github.com/pandoscope/skills/pull/40)";
const PR41 = "[sk!41](https://github.com/pandoscope/skills/pull/41)";
const SPEC_LINE = `[${SPEC}](https://github.com/pandoscope/waybill/pull/7) -> [session_abc](https://claude.test/code/session_abc)`;
const PROSE_LINE = `[${PROSE}](https://github.com/pandoscope/waybill/pull/8)`;

/** What the forge answers for the session of the ticket's first criterion. */
const REPLIES = {
  "repos/pandoscope/skills/issues/12": issue(12, "Fix it"),
  "repos/pandoscope/skills/issues/34": issue(34, "Blocker"),
  "repos/pandoscope/skills/issues/40": pull(40, "Fix it, part one", { body: "CLOSES #12" }),
  "repos/pandoscope/skills/issues/41": pull(41, "Fix it, part two", { merged: true, body: "CLOSES #12" }),
  [`repos/pandoscope/waybill/pulls?state=all&head=pandoscope:order/${SPEC}`]: [orderPull(7, SPEC)],
  [`repos/pandoscope/waybill/pulls?state=all&head=pandoscope:order/${PROSE}`]: [orderPull(8, PROSE)],
  "repos/pandoscope/waybill/issues/7": pull(7, `order: ${SPEC}`),
  "repos/pandoscope/waybill/pulls/7": orderPull(7, SPEC),
};

/**
 * One thread, one open ticket, two pull requests of which one is merged,
 * and two orders on the open one, all from an earlier turn of the session.
 */
function treeSession(replies = REPLIES) {
  const s = sessionRoot(
    [
      opened("2026-12-10T09:00:00+00:00"),
      recordsPr("2026-12-10T09:00:30+00:00", "pandoscope/skills#40"),
      recordsPr("2026-12-10T09:00:40+00:00", "pandoscope/skills#41"),
    ],
    { codes: CODES, replies },
  );
  waybillOrders(s, [
    { name: SPEC, subject: "pandoscope/skills#40", tickets: ["pandoscope/skills#12"], session: "session_abc" },
    { name: PROSE, subject: "pandoscope/skills#40", tickets: ["pandoscope/skills#12"] },
  ]);
  return s;
}

const OPEN_PART = [
  "**Open in the session**",
  "",
  "- fix-it",
  `  - OPEN: ${SK12} - Fix it`,
  `    - OPEN: ${PR40} - Fix it, part one`,
  `      - OPEN: ${PROSE_LINE}`,
  `      - OPEN: ${SPEC_LINE}`,
];

const RULE = ["", "---", "", "**This turn**", ""];

describe("ReferenceTree", () => {
  it("shows the open ticket, its open pull request and both orders, with titles, names and states", () => {
    const s = treeSession();
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Looked around.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const [open] = result.stdout.split("\n---\n");
    assert.equal(open, [...OPEN_PART, ""].join("\n"));
    assert.doesNotMatch(open, /sk!41/);
  });

  it("links an order's session when its result file names one, and not otherwise", () => {
    const s = treeSession();
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Looked around.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const lines = result.stdout.split("\n");
    assert.ok(lines.includes(`      - OPEN: ${SPEC_LINE}`), result.stdout);
    assert.ok(lines.includes(`      - OPEN: ${PROSE_LINE}`), result.stdout);
  });

  it("prints the first part and says the second is empty for a turn that names nothing", () => {
    const s = treeSession();
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Looked around.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, [...OPEN_PART, ...RULE, "Nothing named this turn.", ""].join("\n"));
  });

  it("shows a named ticket with all its pull requests and their orders", () => {
    const s = treeSession();
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Checked sk#12.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(
      result.stdout,
      [
        ...OPEN_PART,
        ...RULE,
        "- fix-it",
        `  - OPEN: ${SK12} - Fix it`,
        `    - OPEN: ${PR40} - Fix it, part one`,
        `      - OPEN: ${PROSE_LINE}`,
        `      - OPEN: ${SPEC_LINE}`,
        `    - MERGED: ${PR41} - Fix it, part two`,
        "",
      ].join("\n"),
    );
  });

  it("shows a ticket named after one of its pull requests with all its pull requests and their orders", () => {
    const s = treeSession();
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Reviewed sk!40 of sk#12.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const [, turn] = result.stdout.split("\n---\n");
    assert.equal(
      turn,
      [
        "",
        "**This turn**",
        "",
        "- fix-it",
        `  - OPEN: ${SK12} - Fix it`,
        `    - OPEN: ${PR40} - Fix it, part one`,
        `      - OPEN: ${PROSE_LINE}`,
        `      - OPEN: ${SPEC_LINE}`,
        `    - MERGED: ${PR41} - Fix it, part two`,
        "",
      ].join("\n"),
    );
  });

  it("shows a named pull request alone under its ticket, with its orders", () => {
    const s = treeSession();
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Reviewed sk!40.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const [, turn] = result.stdout.split("\n---\n");
    assert.equal(
      turn,
      [
        "",
        "**This turn**",
        "",
        "- fix-it",
        `  - OPEN: ${SK12} - Fix it`,
        `    - OPEN: ${PR40} - Fix it, part one`,
        `      - OPEN: ${PROSE_LINE}`,
        `      - OPEN: ${SPEC_LINE}`,
        "",
      ].join("\n"),
    );
  });

  it("shows a named order alone under its ticket and pull request", () => {
    const s = treeSession();
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Placed wb!7.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const [, turn] = result.stdout.split("\n---\n");
    assert.equal(
      turn,
      [
        "",
        "**This turn**",
        "",
        "- fix-it",
        `  - OPEN: ${SK12} - Fix it`,
        `    - OPEN: ${PR40} - Fix it, part one`,
        `      - OPEN: ${SPEC_LINE}`,
        "",
      ].join("\n"),
    );
  });

  it("keeps a reference of an earlier turn out of the second part and in the first while it is open", () => {
    const s = treeSession();
    const transcript = transcriptOf(s.base, [
      ...work("2026-12-10T10:01:00.000Z", "Picked up sk#34.", "t1"),
      userTurn("2026-12-10T11:00:00.000Z", "Go on."),
      ...work("2026-12-10T11:01:00.000Z", "Merged sk!41.", "t2"),
    ]);
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const [open, turn] = result.stdout.split("\n---\n");
    assert.ok(open.split("\n").includes(`  - OPEN: ${SK34} - Blocker`), open);
    assert.doesNotMatch(turn, /sk#34/);
  });

  it("drops a reference of an earlier turn from the first part once it is closed", () => {
    const s = treeSession({ ...REPLIES, "repos/pandoscope/skills/issues/34": issue(34, "Blocker", "closed") });
    const transcript = transcriptOf(s.base, [
      ...work("2026-12-10T10:01:00.000Z", "Picked up sk#34.", "t1"),
      userTurn("2026-12-10T11:00:00.000Z", "Go on."),
      ...work("2026-12-10T11:01:00.000Z", "Merged sk!41.", "t2"),
    ]);
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const [open] = result.stdout.split("\n---\n");
    assert.equal(open, [...OPEN_PART, ""].join("\n"));
    assert.doesNotMatch(result.stdout, /sk#34/);
  });
});

describe("ReferenceCache", () => {
  it("makes no forge request with a warm cache and nothing open", () => {
    const s = sessionRoot([opened("2026-12-10T09:00:00+00:00")], {
      replies: { "repos/pandoscope/skills/issues/12": issue(12, "Fix it", "closed") },
    });
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Looked around.", "t1"));
    const first = references(s, transcript);
    assert.equal(first.status, 0, first.stderr);
    const before = ghCalls(s).length;
    assert.ok(before > 0, "the first run read nothing from the forge, so no cache was warmed");

    // The next turn begins now, after the first run read the forge.
    const next = Date.now();
    appendRecords(transcript, [
      userTurn(new Date(next).toISOString(), "Go on."),
      ...work(new Date(next + 1).toISOString(), "Looked again.", "t2"),
    ]);
    const second = references(s, transcript);
    assert.equal(second.status, 0, second.stderr);
    assert.deepEqual(ghCalls(s).slice(before), []);
  });

  it("refreshes open references with one list request per repository, once per turn", () => {
    const s = sessionRoot([opened("2026-12-10T09:00:00+00:00")], {
      codes: { sk: "pandoscope/skills", dm: "pandoscope/decision-memory" },
      replies: {
        "repos/pandoscope/skills/issues/12": issue(12, "Fix it"),
        "repos/pandoscope/decision-memory/issues/5": issue(5, "Record it"),
        "repos/pandoscope/skills/issues?*": [],
        "repos/pandoscope/decision-memory/issues?*": [],
      },
    });
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Picked up dm#5.", "t1"));
    const first = references(s, transcript);
    assert.equal(first.status, 0, first.stderr);
    const before = ghCalls(s).length;

    // The next turn begins now, after the first run read the forge.
    const next = Date.now();
    appendRecords(transcript, [
      userTurn(new Date(next).toISOString(), "Go on."),
      ...work(new Date(next + 1).toISOString(), "Looked again.", "t2"),
    ]);
    const second = references(s, transcript);
    assert.equal(second.status, 0, second.stderr);
    const paths = ghCalls(s)
      .slice(before)
      .map((args) => args[args.length - 1].replace(/\?.*$/, ""))
      .sort();
    assert.deepEqual(paths, ["repos/pandoscope/decision-memory/issues", "repos/pandoscope/skills/issues"]);

    const third = references(s, transcript);
    assert.equal(third.status, 0, third.stderr);
    assert.equal(ghCalls(s).length, before + 2, "a second run in the same turn asked the forge again");
    assert.match(second.stdout, /OPEN: \[dm#5\]\(https:\/\/github\.com\/pandoscope\/decision-memory\/issues\/5\) - Record it/);
  });

  it("fails without gh to read titles and states with", () => {
    const s = sessionRoot([opened("2026-12-10T09:00:00+00:00")]);
    const bare = path.join(s.base, "bare-bin");
    fs.mkdirSync(bare);
    const gitPath = (process.env.PATH ?? "")
      .split(path.delimiter)
      .map((dir) => path.join(dir, "git"))
      .find((file) => fs.existsSync(file));
    assert.ok(gitPath, "no git on PATH");
    fs.symlinkSync(gitPath, path.join(bare, "git"));
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Picked up sk#12.", "t1"));
    const result = references({ ...s, bin: bare }, transcript, { PATH: bare });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /gh/);
  });
});

describe("SKILL.md on the reference tree", () => {
  it("describes the two parts and what the Stop hook compares", () => {
    const text = fs.readFileSync(path.join(SKILL, "SKILL.md"), "utf8");
    const start = text.indexOf("**The reply ends with the turn's reference list.**");
    assert.ok(start >= 0, "SKILL.md lost the paragraph on the reference list");
    const section = text.slice(start, text.indexOf("The shortcodes are defined once", start)).replace(/\s+/g, " ");
    assert.match(section, /\*\*Open in the session\*\*/);
    assert.match(section, /\*\*This turn\*\*/);
    const sentences = section.split(/(?<=\.)\s/);
    assert.ok(
      sentences.some((sentence) => /title/.test(sentence) && /state/.test(sentence) && /fails nothing|does not fail/.test(sentence)),
      `no sentence says an outdated title or state fails nothing:\n${section}`,
    );
  });
});
