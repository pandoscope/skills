// Where an order stands, on its line in the reference list (skills#391, point 3 of skills#387).
//
// An order's line shows PLACED, RUNNING, DONE or CLOSED, read from the
// order's result file in the waybill clone and from its waybill pull
// request; a finished review ends with its finding count. A build order
// whose result stays incomplete counts as DONE once an open or merged
// pull request comes from its work branch. The fake gh of
// `reference_fixtures.mjs` answers and counts the forge requests.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { SKILL } from "./helpers.mjs";
import {
  SESSION,
  URL,
  ghCalls,
  isSectionRead,
  issue,
  opened,
  orderPull,
  pull,
  pullFrom,
  recordsPr,
  references,
  replaceResult,
  sessionRoot,
  transcriptOf,
  turnPart,
  waybillOrders,
  work,
} from "./reference_fixtures.mjs";

const CODES = { sk: "pandoscope/skills", wb: "pandoscope/waybill" };

const SK12 = "[sk#12](https://github.com/pandoscope/skills/issues/12)";
const PR40 = "[sk!40](https://github.com/pandoscope/skills/pull/40)";

const BUILD = "implement_build_opus_sk12_1";
const PLACED = "review_spec-fidelity_opus_sk40_1";
const RUNNING = "review_spec-fidelity_opus_sk40_2";
const THREE = "review_spec-fidelity_opus_sk40_3";
const NONE = "review_spec-fidelity_opus_sk40_4";
const ONE = "review_spec-fidelity_opus_sk40_5";
const CLOSED = "review_spec-fidelity_opus_sk40_6";

/** `n` findings, as a review's result holds them. */
function findings(n) {
  return Array.from({ length: n }, (_, i) => ({ file: "a.mjs", line: i + 1, finding: `fault ${i + 1}` }));
}

/** The link to the session `id`, built from this session's URL. */
function sessionLink(id) {
  return `[${id}](${URL.replace(/[^/]+$/, id)})`;
}

/** An order's name, linked to its waybill pull request `n`. */
function named(name, n) {
  return `[${name}](https://github.com/pandoscope/waybill/pull/${n})`;
}

/** The forge's answers: the ticket, its pull request, and each order's waybill pull request. */
function repliesFor(pulls, extra = {}) {
  const replies = {
    "repos/pandoscope/skills/issues/12": issue(12, "Fix it"),
    "repos/pandoscope/skills/issues/40": pull(40, "Fix it, part one", { body: "CLOSES #12" }),
    ...extra,
  };
  for (const [name, n, state] of pulls) {
    replies[`repos/pandoscope/waybill/pulls?state=all&head=pandoscope:order/${name}`] = [orderPull(n, name, state)];
  }
  return replies;
}

/** A session whose thread owns sk#12 and sk!40, with `orders` in the waybill clone. */
function stateSession(orders, pulls, extra = {}) {
  const s = sessionRoot([opened("2026-12-10T09:00:00+00:00"), recordsPr("2026-12-10T09:00:30+00:00", "pandoscope/skills#40")], {
    codes: CODES,
    replies: repliesFor(pulls, extra),
  });
  waybillOrders(s, orders);
  return s;
}

/** Run the command for one turn whose work reads `body`, and fail on a non-zero exit. */
function oneTurn(s, body) {
  const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", body, "t1"));
  const result = references(s, transcript);
  assert.equal(result.status, 0, result.stderr);
  return result;
}

/** The second part of the command's output, as lines. */
function turnLines(result) {
  return turnPart(result.stdout).split("\n");
}

const REVIEWS = [
  { name: PLACED, subject: "pandoscope/skills#40", tickets: ["pandoscope/skills#12"] },
  { name: RUNNING, subject: "pandoscope/skills#40", tickets: ["pandoscope/skills#12"], session: "session_r2" },
  {
    name: THREE,
    subject: "pandoscope/skills#40",
    tickets: ["pandoscope/skills#12"],
    session: "session_r3",
    result: { state: "complete", findings: findings(3) },
  },
  {
    name: NONE,
    subject: "pandoscope/skills#40",
    tickets: ["pandoscope/skills#12"],
    session: "session_r4",
    result: { state: "complete", findings: [] },
  },
  {
    name: ONE,
    subject: "pandoscope/skills#40",
    tickets: ["pandoscope/skills#12"],
    session: "session_r5",
    result: { state: "complete", findings: findings(1) },
  },
  {
    name: CLOSED,
    subject: "pandoscope/skills#40",
    tickets: ["pandoscope/skills#12"],
    session: "session_r6",
    result: { state: "complete", findings: findings(2) },
  },
];

const REVIEW_PULLS = [
  [PLACED, 11, "open"],
  [RUNNING, 12, "open"],
  [THREE, 13, "open"],
  [NONE, 14, "open"],
  [ONE, 15, "open"],
  [CLOSED, 16, "closed"],
];

describe("ReferenceTree, the state of an order (skills#391)", () => {
  it("shows PLACED for an order whose branch holds no result file", () => {
    const lines = turnLines(oneTurn(stateSession(REVIEWS, REVIEW_PULLS), "Looked at sk#12."));
    assert.ok(lines.includes(`      - PLACED: ${named(PLACED, 11)}`), lines.join("\n"));
  });

  it("shows RUNNING for an order whose result file says incomplete", () => {
    const lines = turnLines(oneTurn(stateSession(REVIEWS, REVIEW_PULLS), "Looked at sk#12."));
    assert.ok(lines.includes(`      - RUNNING: ${named(RUNNING, 12)} -> ${sessionLink("session_r2")}`), lines.join("\n"));
  });

  it("shows DONE for an order whose result file says complete, and a finished review's finding count", () => {
    const lines = turnLines(oneTurn(stateSession(REVIEWS, REVIEW_PULLS), "Looked at sk#12."));
    assert.ok(lines.includes(`      - DONE: ${named(THREE, 13)} -> ${sessionLink("session_r3")} - 3 findings`), lines.join("\n"));
    assert.ok(lines.includes(`      - DONE: ${named(ONE, 15)} -> ${sessionLink("session_r5")} - 1 finding`), lines.join("\n"));
  });

  it("ends a finished review without findings with `no finding`", () => {
    const lines = turnLines(oneTurn(stateSession(REVIEWS, REVIEW_PULLS), "Looked at sk#12."));
    assert.ok(lines.includes(`      - DONE: ${named(NONE, 14)} -> ${sessionLink("session_r4")} - no finding`), lines.join("\n"));
  });

  it("shows CLOSED alone for an order whose waybill pull request is closed", () => {
    const lines = turnLines(oneTurn(stateSession(REVIEWS, REVIEW_PULLS), "Looked at sk#12."));
    assert.ok(lines.includes(`      - CLOSED: ${named(CLOSED, 16)}`), lines.join("\n"));
  });

  it("asks the forge for no order state: every request is the list of a repository's references or of the waybill's pull requests", () => {
    const s = stateSession(REVIEWS, REVIEW_PULLS);
    oneTurn(s, "Looked at sk#12.");
    const paths = ghCalls(s).map((args) => args[args.length - 1]);
    // The open file's section reads ask for branches and checks, never an order's state (skills#392).
    const strays = paths.filter(
      (apiPath) =>
        !/^repos\/pandoscope\/skills\/issues\?state=all&sort=created&/.test(apiPath) &&
        !/^repos\/pandoscope\/waybill\/pulls\?state=all&sort=created&/.test(apiPath) &&
        !isSectionRead(apiPath),
    );
    assert.deepEqual(strays, []);
  });

  it("shows UNKNOWN for an order whose result file names no state, and names the file on stderr (skills#448)", () => {
    const orders = [
      { name: THREE, subject: "pandoscope/skills#40", tickets: ["pandoscope/skills#12"], session: "session_r3", result: { state: undefined } },
    ];
    const result = oneTurn(stateSession(orders, [[THREE, 13, "open"]]), "Looked at sk#12.");
    const lines = turnLines(result);
    assert.ok(lines.includes(`      - UNKNOWN: ${named(THREE, 13)} -> ${sessionLink("session_r3")}`), lines.join("\n"));
    assert.match(result.stderr, new RegExp(`results/${THREE}\\.json.*names no state`));
  });

  it("shows UNKNOWN for an order whose result file does not parse (skills#448)", () => {
    const orders = [{ name: THREE, subject: "pandoscope/skills#40", tickets: ["pandoscope/skills#12"] }];
    const s = stateSession(orders, [[THREE, 13, "open"]]);
    replaceResult(s, THREE, "{ a torn result");
    const result = oneTurn(s, "Looked at sk#12.");
    const lines = turnLines(result);
    assert.ok(lines.includes(`      - UNKNOWN: ${named(THREE, 13)}`), lines.join("\n"));
    assert.match(result.stderr, new RegExp(`results/${THREE}\\.json.*does not parse`));
  });

  it("names the file of a closed order whose result names no state, where the list has its line (skills#448)", () => {
    const orders = [{ name: THREE, subject: "pandoscope/skills#40", tickets: ["pandoscope/skills#12"], result: { state: undefined } }];
    const result = oneTurn(stateSession(orders, [[THREE, 13, "closed"]]), "Looked at sk#12.");
    assert.ok(turnLines(result).includes(`      - CLOSED: ${named(THREE, 13)}`), result.stdout);
    assert.match(result.stderr, new RegExp(`results/${THREE}\\.json.*names no state`));
  });

  it("names no file for a closed order whose result names no state, where the list has no line for it (skills#448)", () => {
    const orders = [{ name: THREE, subject: "pandoscope/skills#40", tickets: ["pandoscope/skills#12"], result: { state: undefined } }];
    const extra = { "repos/pandoscope/skills/issues/99": issue(99, "Something else") };
    const result = oneTurn(stateSession(orders, [[THREE, 13, "closed"]], extra), "Looked at sk#99.");
    assert.doesNotMatch(result.stdout, new RegExp(THREE));
    assert.doesNotMatch(result.stderr, /names no state/);
  });

  /** A session whose finished thread owns sk#12 and sk!40, with one review of sk!40 whose result names no state. */
  function finishedThread() {
    const anchor = { session: SESSION, msg: 2, url: URL };
    const events = [
      opened("2026-12-10T09:00:00+00:00", { thread: "earlier-work" }),
      { ...recordsPr("2026-12-10T09:00:30+00:00", "pandoscope/skills#40"), thread: "earlier-work" },
      { ev: "completed", thread: "earlier-work", at: "2026-12-10T09:01:00+00:00", anchor },
    ];
    const extra = { "repos/pandoscope/skills/issues/99": issue(99, "Something else") };
    const s = sessionRoot(events, { codes: CODES, replies: repliesFor([[THREE, 13, "open"]], extra) });
    waybillOrders(s, [{ name: THREE, subject: "pandoscope/skills#40", tickets: ["pandoscope/skills#12"], result: { state: undefined } }]);
    return s;
  }

  it("names no file for an order under a finished thread, whose line neither part holds (skills#448)", () => {
    const result = oneTurn(finishedThread(), "Looked at sk#99.");
    assert.doesNotMatch(result.openText, new RegExp(THREE));
    assert.doesNotMatch(result.stdout, new RegExp(THREE));
    assert.doesNotMatch(result.stderr, /names no state/);
  });

  it("names the file of an order under a finished thread once the turn's part holds its line (skills#448)", () => {
    const result = oneTurn(finishedThread(), "Looked at sk!40.");
    assert.ok(turnLines(result).includes(`      - UNKNOWN: ${named(THREE, 13)}`), result.stdout);
    assert.match(result.stderr, new RegExp(`results/${THREE}\\.json.*names no state`));
  });

  it("names no file for an order without a waybill pull request that the turn does not name (skills#448)", () => {
    const orders = [{ name: THREE, subject: "pandoscope/skills#40", tickets: ["pandoscope/skills#12"], result: { state: undefined } }];
    const extra = {
      "repos/pandoscope/skills/issues/99": issue(99, "Something else"),
      [`repos/pandoscope/waybill/pulls?state=all&head=pandoscope:order/${THREE}`]: [],
    };
    const result = oneTurn(stateSession(orders, [], extra), "Looked at sk#99.");
    assert.doesNotMatch(result.openText, new RegExp(THREE));
    assert.doesNotMatch(result.stdout, new RegExp(THREE));
    assert.doesNotMatch(result.stderr, /names no state/);
  });

  it("ends a finished review whose result holds no findings list with `findings unknown`", () => {
    const orders = [{ name: THREE, subject: "pandoscope/skills#40", tickets: ["pandoscope/skills#12"], result: { state: "complete" } }];
    const lines = turnLines(oneTurn(stateSession(orders, [[THREE, 13, "open"]]), "Looked at sk#12."));
    assert.ok(lines.includes(`      - DONE: ${named(THREE, 13)} - findings unknown`), lines.join("\n"));
  });
});

describe("ReferenceTree, a build order whose result stays incomplete (skills#391)", () => {
  const BUILD_ORDER = {
    name: BUILD,
    subject: "pandoscope/skills#12",
    tickets: ["pandoscope/skills#12"],
    role: "implementer",
    pass: "build",
    session: "session_b",
  };

  it("shows DONE for a build order once an open pull request comes from its work branch", () => {
    const s = stateSession([BUILD_ORDER], [[BUILD, 5, "open"]], {
      "repos/pandoscope/skills/pulls/40": pullFrom(40, "Fix it, part one", "claude/sk12-implement-1", { body: "CLOSES #12" }),
    });
    const lines = turnLines(oneTurn(s, "Looked at sk#12."));
    assert.ok(lines.includes(`    - DONE: ${named(BUILD, 5)} -> ${sessionLink("session_b")}`), lines.join("\n"));
  });

  it("shows DONE for a build order once a merged pull request comes from its work branch", () => {
    const s = stateSession([BUILD_ORDER], [[BUILD, 5, "open"]], {
      "repos/pandoscope/skills/issues/40": pull(40, "Fix it, part one", { merged: true, body: "CLOSES #12" }),
      "repos/pandoscope/skills/pulls/40": pullFrom(40, "Fix it, part one", "claude/sk12-implement-1", { merged: true, body: "CLOSES #12" }),
    });
    const lines = turnLines(oneTurn(s, "Looked at sk#12."));
    assert.ok(lines.includes(`    - DONE: ${named(BUILD, 5)} -> ${sessionLink("session_b")}`), lines.join("\n"));
  });

  it("shows RUNNING for a build order while no pull request comes from its work branch", () => {
    const s = stateSession([BUILD_ORDER], [[BUILD, 5, "open"]], {
      "repos/pandoscope/skills/pulls/40": pullFrom(40, "Fix it, part one", "claude/sk12-other-fix", { body: "CLOSES #12" }),
    });
    const lines = turnLines(oneTurn(s, "Looked at sk#12."));
    assert.ok(lines.includes(`    - RUNNING: ${named(BUILD, 5)} -> ${sessionLink("session_b")}`), lines.join("\n"));
  });

  it("reads a candidate pull request's branch once, and asks nothing for it on the next run", () => {
    const s = stateSession([BUILD_ORDER], [[BUILD, 5, "open"]], {
      "repos/pandoscope/skills/pulls/40": pullFrom(40, "Fix it, part one", "claude/sk12-implement-1", { body: "CLOSES #12" }),
    });
    oneTurn(s, "Looked at sk#12.");
    oneTurn(s, "Looked at sk#12.");
    const reads = ghCalls(s).filter((args) => args[args.length - 1] === "repos/pandoscope/skills/pulls/40");
    assert.equal(reads.length, 1);
  });
});

describe("SKILL.md on the state of an order (skills#391)", () => {
  const text = fs.readFileSync(path.join(SKILL, "SKILL.md"), "utf8");
  const start = text.indexOf("**The reply ends with the turn's reference list.**");
  const section = text.slice(start, text.indexOf("The shortcodes are defined once", start)).replace(/\s+/g, " ");

  it("names the four states and where each is read", () => {
    for (const state of ["PLACED", "RUNNING", "DONE", "CLOSED"]) {
      assert.match(section, new RegExp(`\`${state}\``), `SKILL.md does not name ${state}`);
    }
    assert.match(section, /result file/);
    assert.match(section, /`incomplete`/);
    assert.match(section, /`complete`/);
  });

  it("says what a result file the heartbeat cannot read costs (skills#448)", () => {
    assert.match(section, /does not parse, or names no `state`/);
    assert.match(section, /`UNKNOWN`/);
    assert.match(section, /checks the turn/);
  });

  it("names a finished review's finding count and the build order's work branch", () => {
    assert.match(section, /finding count/);
    assert.match(section, /`- no finding`/);
    assert.match(section, /`claude\/<code><n>-implement-<k>`/);
  });
});
