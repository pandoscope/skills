// The reference list as a tree of tickets, pull requests and orders (skills#365).
//
// `ledger references` prints two parts: what is open in the session,
// and the same tree cut to what the turn named. Titles and states come
// from a cache in the store that the command fills through the forge;
// the fake gh of `reference_fixtures.mjs` answers and counts those
// requests. Which pull requests and orders the second part shows, and
// which ticket a pull request stands under: skills#376.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { SKILL } from "./helpers.mjs";
import { missingReferences, referenceList } from "../../../original/thread-ledger/references.mjs";
import { readCache } from "../../../original/thread-ledger/references/cache.mjs";
import {
  SESSION,
  TURN,
  URL,
  appendRecords,
  ghCalls,
  issue,
  openFile,
  openTree,
  opened,
  orderPull,
  pull,
  recordsPr,
  references,
  sessionRoot,
  transcriptOf,
  turnPart,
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
 * and two orders on the open one, all from an earlier turn of the session;
 * `later` holds events the session appends after them.
 */
function treeSession(replies = REPLIES, later = []) {
  const s = sessionRoot(
    [
      opened("2026-12-10T09:00:00+00:00"),
      recordsPr("2026-12-10T09:00:30+00:00", "pandoscope/skills#40"),
      recordsPr("2026-12-10T09:00:40+00:00", "pandoscope/skills#41"),
      ...later,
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
  "- fix-it",
  `  - OPEN: ${SK12} - Fix it`,
  `    - OPEN: ${PR40} - Fix it, part one`,
  `      - PLACED: ${PROSE_LINE}`,
  `      - RUNNING: ${SPEC_LINE}`,
];

const RULE = ["**This turn**", ""];

describe("ReferenceTree", () => {
  it("shows the open ticket, its open pull request and both orders, with titles, names and states", () => {
    const s = treeSession();
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Looked around.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const open = openTree(result);
    assert.equal(open, [...OPEN_PART, ""].join("\n"));
    assert.doesNotMatch(open, /sk!41/);
  });

  it("links an order's session when its result file names one, and not otherwise", () => {
    const s = treeSession();
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Looked around.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const open = openTree(result);
    const lines = open.split("\n");
    assert.ok(lines.includes(`      - RUNNING: ${SPEC_LINE}`), open);
    assert.ok(lines.includes(`      - PLACED: ${PROSE_LINE}`), open);
  });

  it("prints the first part and says the second is empty for a turn that names nothing", () => {
    const s = treeSession();
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Looked around.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(openTree(result), [...OPEN_PART, ""].join("\n"));
    assert.equal(turnPart(result.stdout), [...RULE, "Nothing named this turn.", ""].join("\n"));
  });

  it("shows a named ticket with all its pull requests and their orders", () => {
    const s = treeSession();
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Checked sk#12.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(openTree(result), [...OPEN_PART, ""].join("\n"));
    assert.equal(
      turnPart(result.stdout),
      [
        ...RULE,
        "- fix-it",
        `  - OPEN: ${SK12} - Fix it`,
        `    - OPEN: ${PR40} - Fix it, part one`,
        `      - PLACED: ${PROSE_LINE}`,
        `      - RUNNING: ${SPEC_LINE}`,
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
    const turn = turnPart(result.stdout);
    assert.equal(
      turn,
      ["**This turn**",
        "",
        "- fix-it",
        `  - OPEN: ${SK12} - Fix it`,
        `    - OPEN: ${PR40} - Fix it, part one`,
        `      - PLACED: ${PROSE_LINE}`,
        `      - RUNNING: ${SPEC_LINE}`,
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
    const turn = turnPart(result.stdout);
    assert.equal(
      turn,
      ["**This turn**",
        "",
        "- fix-it",
        `  - OPEN: ${SK12} - Fix it`,
        `    - OPEN: ${PR40} - Fix it, part one`,
        `      - PLACED: ${PROSE_LINE}`,
        `      - RUNNING: ${SPEC_LINE}`,
        "",
      ].join("\n"),
    );
  });

  it("shows a named order alone under its ticket and pull request", () => {
    const s = treeSession();
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Placed wb!7.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const turn = turnPart(result.stdout);
    assert.equal(
      turn,
      ["**This turn**",
        "",
        "- fix-it",
        `  - OPEN: ${SK12} - Fix it`,
        `    - OPEN: ${PR40} - Fix it, part one`,
        `      - RUNNING: ${SPEC_LINE}`,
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
    const open = openTree(result);
    const turn = turnPart(result.stdout);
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
    const open = openTree(result);
    assert.equal(open, [...OPEN_PART, ""].join("\n"));
    assert.doesNotMatch(result.stdout, /sk#34/);
  });
});

/** A progress event of thread `fix-it` that records no reference. */
function progress(at) {
  return { ev: "progress", thread: "fix-it", pct: 60, at, anchor: { session: SESSION, msg: 2, url: URL } };
}

/** The second part, for a turn that named sk!40 and nothing above it. */
const PR40_ALONE = ["**This turn**",
  "",
  "- fix-it",
  `  - OPEN: ${SK12} - Fix it`,
  `    - OPEN: ${PR40} - Fix it, part one`,
  `      - PLACED: ${PROSE_LINE}`,
  `      - RUNNING: ${SPEC_LINE}`,
  "",
].join("\n");

const DURING_TURN = "2026-12-10T10:00:30+00:00";

describe("ReferenceTree, what the turn named (skills#376)", () => {
  it("shows the ticket as a heading with the one pull request the turn named, though the thread owns more", () => {
    const s = treeSession(REPLIES, [progress(DURING_TURN)]);
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Reviewed sk!40.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const turn = turnPart(result.stdout);
    assert.equal(turn, PR40_ALONE);
  });

  it("shows the pull request an event of the turn records alone under its ticket", () => {
    const s = treeSession(REPLIES, [recordsPr(DURING_TURN, "pandoscope/skills#40")]);
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Looked around.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const turn = turnPart(result.stdout);
    assert.equal(turn, PR40_ALONE);
  });

  it("says nothing was named when the turn's event records nothing and its work names nothing", () => {
    const s = treeSession(REPLIES, [progress(DURING_TURN)]);
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Looked around.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(openTree(result), [...OPEN_PART, ""].join("\n"));
    assert.equal(turnPart(result.stdout), [...RULE, "Nothing named this turn.", ""].join("\n"));
  });

  it("shows a ticket the turn names with all its pull requests, when the turn also wrote to its thread", () => {
    const s = treeSession(REPLIES, [progress(DURING_TURN)]);
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Checked sk#12.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const turn = turnPart(result.stdout);
    assert.equal(
      turn,
      ["**This turn**",
        "",
        "- fix-it",
        `  - OPEN: ${SK12} - Fix it`,
        `    - OPEN: ${PR40} - Fix it, part one`,
        `      - PLACED: ${PROSE_LINE}`,
        `      - RUNNING: ${SPEC_LINE}`,
        `    - MERGED: ${PR41} - Fix it, part two`,
        "",
      ].join("\n"),
    );
  });

  it("keeps a thread the turn opened without a ticket in the second part", () => {
    const s = sessionRoot([{ ...opened(DURING_TURN), ticket: undefined }]);
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Looked around.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const turn = turnPart(result.stdout);
    assert.equal(turn, ["**This turn**", "", "- new thread: fix-it", ""].join("\n"));
  });

  it("passes the Stop hook's comparison for a reply that carries the command's output", () => {
    const later = [progress(DURING_TURN)];
    const s = treeSession(REPLIES, later);
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Reviewed sk!40.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);

    // What the hook computes: the same function, from the cache the command wrote, asking the forge nothing.
    const hook = referenceList({
      events: [
        opened("2026-12-10T09:00:00+00:00"),
        recordsPr("2026-12-10T09:00:30+00:00", "pandoscope/skills#40"),
        recordsPr("2026-12-10T09:00:40+00:00", "pandoscope/skills#41"),
        ...later,
      ],
      session: SESSION,
      sessionUrl: URL,
      turnStart: new Date(TURN),
      transcriptText: fs.readFileSync(transcript, "utf8"),
      clones: [{ name: "skills", path: path.join(s.repos, "skills") }],
      config: CODES,
      root: s.root,
      waybillRoot: path.join(s.base, "waybill"),
      cache: readCache(s.root),
      read: null,
    });
    assert.ok(hook.owed, "the turn wrote to a thread, so it owes the list");
    assert.ok(hook.turn, "the hook's list is empty");
    assert.deepEqual(missingReferences(`Reviewed it.\n\n${result.stdout}`, hook.turn), []);
  });
});

describe("ReferenceTree, orders without a waybill pull request (skills#376)", () => {
  const NO_PROSE = { ...REPLIES, [`repos/pandoscope/waybill/pulls?state=all&head=pandoscope:order/${PROSE}`]: [] };

  it("leaves an order without a waybill pull request out of the first part", () => {
    const s = treeSession(NO_PROSE);
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Looked around.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const open = openTree(result);
    assert.equal(open, [...OPEN_PART.filter((line) => !line.includes(PROSE)), ""].join("\n"));
  });

  it("shows an order the turn named that has no waybill pull request as having none", () => {
    const s = treeSession(NO_PROSE);
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", `Placed ${PROSE}.`, "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const turn = turnPart(result.stdout);
    assert.equal(
      turn,
      ["**This turn**",
        "",
        "- fix-it",
        `  - OPEN: ${SK12} - Fix it`,
        `    - OPEN: ${PR40} - Fix it, part one`,
        `      - PLACED: ${PROSE} - no pull request`,
        "",
      ].join("\n"),
    );
  });
});

describe("ReferenceTree, the ticket a pull request stands under (skills#376)", () => {
  const SK342 = "[sk#342](https://github.com/pandoscope/skills/issues/342)";
  const SK365 = "[sk#365](https://github.com/pandoscope/skills/issues/365)";
  const PR50 = "[sk!50](https://github.com/pandoscope/skills/pull/50)";

  /** The second part for a turn that names sk!50, whose body is `body`. */
  function turnFor(body) {
    const s = sessionRoot([opened("2026-12-10T09:00:00+00:00"), progress(DURING_TURN)], {
      replies: {
        "repos/pandoscope/skills/issues/12": issue(12, "Fix it"),
        "repos/pandoscope/skills/issues/342": issue(342, "The command"),
        "repos/pandoscope/skills/issues/365": issue(365, "The tree"),
        "repos/pandoscope/skills/issues/50": pull(50, "Group the list", { body }),
      },
    });
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Opened sk!50.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    return turnPart(result.stdout);
  }

  it("places it under the ticket its body closes, though a ticket it advances comes first", () => {
    assert.equal(
      turnFor("ADVANCES #342\nCLOSES #365"),
      ["**This turn**", "", "- fix-it", `  - OPEN: ${SK365} - The tree`, `    - OPEN: ${PR50} - Group the list`, ""].join("\n"),
    );
  });

  it("places it under the ticket it advances, in the short form, when it closes none (skills#387)", () => {
    assert.equal(
      turnFor("ADVANCES #342"),
      ["**This turn**", "", "- fix-it", `  - OPEN: ${SK342} - The command`, `    - ${PR50} (advances)`, ""].join("\n"),
    );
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
        "repos/pandoscope/skills/pulls?*": [],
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
    // Besides one issue list per repository, the open pull request list of the session's clone (skills#402).
    assert.deepEqual(paths, ["repos/pandoscope/decision-memory/issues", "repos/pandoscope/skills/issues", "repos/pandoscope/skills/pulls"]);

    const third = references(s, transcript);
    assert.equal(third.status, 0, third.stderr);
    assert.equal(ghCalls(s).length, before + 3, "a second run in the same turn asked the forge again");
    assert.match(openTree(second), /OPEN: \[dm#5\]\(https:\/\/github\.com\/pandoscope\/decision-memory\/issues\/5\) - Record it/);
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
