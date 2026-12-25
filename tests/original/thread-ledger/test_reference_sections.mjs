// The open file's sections, by who has to act (skills#392).
//
// The file of what is open in the session holds, in this order, what is
// ready for the principal's approval, what waits for the principal's
// answer, what came back to the session, what runs, what is blocked,
// the tree as before, and the pull requests that only advance a ticket.
// A section without an item is left out. The fake gh of
// `reference_fixtures.mjs` answers and counts the forge requests.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { referenceList } from "../../../original/thread-ledger/references.mjs";
import { readCache } from "../../../original/thread-ledger/references/cache.mjs";
import {
  PASSING,
  SESSION,
  TURN,
  URL,
  appendRecords,
  checkRuns,
  dispositions,
  ghCalls,
  git,
  issue,
  opened,
  orderReplies,
  pull,
  pullFrom,
  recordsPr,
  references,
  review,
  sessionRoot,
  transcriptOf,
  userTurn,
  waybillOrders,
  work,
} from "./reference_fixtures.mjs";

const CODES = { sk: "pandoscope/skills", wb: "pandoscope/waybill" };
const SKILLS = "pandoscope/skills";

const READY = "Ready for your approval";
const WAITING = "Waiting for your answer";
const RETURNED = "Returned, waiting for the session";
const RUNNING = "Running";
const BLOCKED = "Blocked";
const TREE = "Everything else open";
const ADVANCE = "Pull requests that only advance";

const SK12 = "[sk#12](https://github.com/pandoscope/skills/issues/12)";
const SK34 = "[sk#34](https://github.com/pandoscope/skills/issues/34)";
const SK56 = "[sk#56](https://github.com/pandoscope/skills/issues/56)";
const SK78 = "[sk#78](https://github.com/pandoscope/skills/issues/78)";
const PR = (n) => `[sk!${n}](https://github.com/pandoscope/skills/pull/${n})`;
const WB = (n) => `https://github.com/pandoscope/waybill/pull/${n}`;

/** The open pull requests list of a repository, the first page. */
const PULLS = (repo) => `repos/${repo}/pulls?state=open&per_page=100&page=1`;

/** The check runs of pull request `n`'s head, the first page. */
const CHECKS = (repo, n) => `repos/${repo}/commits/refs/pull/${n}/head/check-runs?per_page=100&page=1`;

/**
 * A pull request of the open list as the pulls endpoint returns it, from
 * branch `head` into `base`, closing sk#12 as `pullSession`'s do. The
 * refresh reads the same list for the clone (skills#429).
 */
function listed(n, title, head, base = "main") {
  return { ...pullFrom(n, title, head, { body: "CLOSES #12" }), base: { ref: base } };
}

/** Run one turn whose work reads `body`, and fail on a non-zero exit. */
function oneTurn(s, body = "Looked at sk#12.") {
  const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", body, "t1"));
  const result = references(s, transcript);
  assert.equal(result.status, 0, result.stderr);
  return { result, transcript };
}

/**
 * The file's sections: each heading's item lines, in the file's order.
 *
 * @param {{openText: string|null}} result a run, as `references` returns it
 * @returns {Record<string, string[]>}
 */
function sectionsOf(result) {
  assert.ok(result.openText !== null, "the run wrote no file of the open tree");
  const sections = {};
  let current = null;
  for (const line of result.openText.split("\n").slice(4)) {
    const heading = /^## (.+)$/.exec(line);
    if (heading) {
      current = heading[1];
      sections[current] = [];
    } else if (line) {
      assert.ok(current, `an item line before any section: ${result.openText}`);
      sections[current].push(line);
    }
  }
  return sections;
}

/** An event of this session in thread `thread`. */
function ours(at, event) {
  return { at, anchor: { session: SESSION, msg: 2, url: URL }, ...event };
}

/**
 * Commit copies of review results on the waybill's main, as the session copies a result before it closes the order.
 *
 * @param {{base: string}} s the session root
 * @param {Record<string, number>} files an order's name → its result's number of findings
 */
function copiedResults(s, files) {
  const folder = path.join(s.base, "waybill", "dispositions", "findings", "results");
  fs.mkdirSync(folder, { recursive: true });
  for (const [name, count] of Object.entries(files)) {
    const findings = Array.from({ length: count }, (_, at) => ({ at: `a.mjs:${at + 1}` }));
    fs.writeFileSync(path.join(folder, `${name}.json`), JSON.stringify({ order_id: name, state: "complete", findings }));
  }
  const waybill = path.join(s.base, "waybill");
  git(waybill, "add", "-A");
  git(waybill, "commit", "-q", "-m", "copied results");
  git(waybill, "update-ref", "refs/remotes/origin/main", "HEAD");
}

/** A session whose thread fix-it records pull requests `prs`, each closing sk#12 unless `bodies` says otherwise; those in `merged` are merged. */
function pullSession(prs, { replies = {}, bodies = {}, titles = {}, events = [], merged = [] } = {}) {
  const base = {
    "repos/pandoscope/skills/issues/12": issue(12, "Fix it"),
  };
  for (const n of prs) {
    base[`repos/pandoscope/skills/issues/${n}`] = pull(n, titles[n] ?? `Part ${n}`, { body: bodies[n] ?? "CLOSES #12", merged: merged.includes(n) });
  }
  const recorded = prs.map((n, at) => recordsPr(`2026-12-10T09:00:${String(10 + at).padStart(2, "0")}+00:00`, `${SKILLS}#${n}`));
  return sessionRoot([opened("2026-12-10T09:00:00+00:00"), ...recorded, ...events], {
    codes: CODES,
    replies: { ...base, ...replies },
  });
}

// Strict expected-failure helper: the test PASSES only while its body fails.
const red = {
  fails(name, fn) {
    it(name, async () => {
      try {
        await fn();
      } catch {
        return;
      }
      throw new Error("red test unexpectedly passed — implement the behavior and unmark");
    });
  },
};

describe("The open file, pull requests that only advance (skills#392, point 1)", () => {
  it("lists an open pull request that closes no ticket once, in full, with its orders, and leaves out one that closes a ticket", () => {
    const name = "review_spec-fidelity_opus_sk50_1";
    const s = pullSession([60, 50], {
      bodies: { 50: "ADVANCES #12\nADVANCES #34", 60: "CLOSES #12" },
      titles: { 50: "Part of both", 60: "Closes it" },
      replies: { "repos/pandoscope/skills/issues/34": issue(34, "Blocker"), ...orderReplies([[name, 9]]) },
    });
    waybillOrders(s, [{ name, subject: `${SKILLS}#50`, tickets: [`${SKILLS}#12`] }]);
    const { result } = oneTurn(s, "Looked at sk#12 and sk#34.");
    const sections = sectionsOf(result);
    assert.deepEqual(sections[ADVANCE], [`- OPEN: ${PR(50)} - Part of both`, `  - PLACED: [${name}](${WB(9)})`]);
    // The short lines under the tickets stay.
    assert.ok(sections[TREE].includes(`  - ${PR(50)} (advances)`), sections[TREE].join("\n"));
  });
});

describe("The open file, ready for your approval (skills#392, point 2)", () => {
  const R40 = "review_spec-fidelity_opus_sk40_1";
  const R42 = "review_spec-fidelity_opus_sk42_1";
  const R44 = "review_spec-fidelity_opus_sk44_1";
  const F44 = "implement_fix_opus_sk44_2";
  const R46 = "review_spec-fidelity_opus_sk46_1";

  /** PR 40 is ready; 42 has a finding not answered, 44 a fix order running, 46 a failing check. */
  function readySession(checks = {}) {
    const s = pullSession([40, 42, 44, 46], {
      titles: { 40: "Ready one" },
      replies: {
        ...orderReplies([[R40, 1], [R42, 2], [R44, 3], [F44, 4], [R46, 5]]),
        [CHECKS(SKILLS, 40)]: PASSING,
        [CHECKS(SKILLS, 44)]: PASSING,
        [CHECKS(SKILLS, 46)]: checkRuns([["prek (all hooks, all files)", "failure"], ["merge approval", "failure"]]),
        ...checks,
      },
    });
    waybillOrders(s, [
      review(R40, 40, 1),
      review(R42, 42, 1),
      review(R44, 44),
      { name: F44, role: "implementer", pass: "fix", subject: `${SKILLS}#44`, tickets: [`${SKILLS}#12`], result: { state: "incomplete" } },
      review(R46, 46),
    ]);
    dispositions(s, { [R40]: [`fixed ${SKILLS}@abc1234`], [R42]: ["open"] });
    return s;
  }

  it("lists a pull request whose checks pass apart from the gate, whose review is done and answered, and on which no order runs", () => {
    const { result } = oneTurn(readySession());
    assert.deepEqual(sectionsOf(result)[READY], [`- OPEN: ${PR(40)} - Ready one`]);
  });

  it("leaves out a pull request with a fix order whose state is UNKNOWN (skills#448)", () => {
    const F40 = "implement_fix_opus_sk40_2";
    const s = pullSession([40], {
      titles: { 40: "Ready one" },
      replies: { ...orderReplies([[R40, 1], [F40, 2]]), [CHECKS(SKILLS, 40)]: PASSING },
    });
    waybillOrders(s, [
      review(R40, 40),
      { name: F40, role: "implementer", pass: "fix", subject: `${SKILLS}#40`, tickets: [`${SKILLS}#12`], result: { state: undefined } },
    ]);
    dispositions(s, { [R40]: [] });
    const { result } = oneTurn(s);
    assert.equal(sectionsOf(result)[READY], undefined);
  });

  it("leaves out a pull request whose check runs it cannot read, names the read on stderr, and exits 0", () => {
    const { result } = oneTurn(readySession({ [CHECKS(SKILLS, 40)]: { __fail: "gh: error connecting to api.github.com" } }));
    assert.equal(sectionsOf(result)[READY], undefined);
    assert.match(result.stderr, /check-runs.*error connecting to api\.github\.com/);
  });

  it("keeps the section from the cache when the Stop builds the list without the forge", () => {
    const s = readySession();
    const { result, transcript } = oneTurn(s);
    assert.deepEqual(sectionsOf(result)[READY], [`- OPEN: ${PR(40)} - Ready one`]);
    const events = fs
      .readFileSync(path.join(s.root, "ledger", `${SESSION}.jsonl`), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    const { open } = referenceList({
      events,
      session: SESSION,
      sessionUrl: URL,
      turnStart: new Date(TURN),
      transcriptText: fs.readFileSync(transcript, "utf8"),
      clones: [],
      config: CODES,
      root: s.root,
      waybillRoot: path.join(s.base, "waybill"),
      cache: readCache(s.root),
      read: null,
    });
    assert.match(open, new RegExp(`## ${READY}\n\n- OPEN: \\[sk!40\\]\\([^)]+\\) - Ready one\n`));
  });

  it("counts no review as answered when the waybill clone has no origin/main, and says so on stderr", () => {
    const s = pullSession([40], { replies: { ...orderReplies([[R40, 1]]), [CHECKS(SKILLS, 40)]: PASSING } });
    waybillOrders(s, [review(R40, 40, 1)]);
    const { result } = oneTurn(s);
    assert.equal(sectionsOf(result)[READY], undefined);
    assert.match(result.stderr, /origin\/main/);
  });
});

describe("The open file, the forge requests of the sections (skills#392, point 2)", () => {
  it("adds one open-pull list per repository holding an open pull request, and one check-runs read per candidate, every turn", () => {
    const name = "review_spec-fidelity_opus_sk40_1";
    const s = pullSession([40, 42], {
      replies: {
        ...orderReplies([[name, 1]]),
        [CHECKS(SKILLS, 40)]: PASSING,
        // The refresh of the second turn: nothing changed.
        "repos/pandoscope/skills/issues?*": [],
        "repos/pandoscope/waybill/issues?*": [],
      },
    });
    waybillOrders(s, [review(name, 40)]);
    const sectionReads = (calls) =>
      calls.map((args) => args[args.length - 1]).filter((target) => /pulls\?state=open|check-runs/.test(target));
    const { transcript } = oneTurn(s);
    assert.deepEqual(sectionReads(ghCalls(s)), [PULLS(SKILLS), CHECKS(SKILLS, 40)]);

    const before = ghCalls(s).length;
    const next = Date.now();
    appendRecords(transcript, [userTurn(new Date(next).toISOString(), "Go on."), ...work(new Date(next + 1).toISOString(), "Again.", "t2")]);
    const again = references(s, transcript);
    assert.equal(again.status, 0, again.stderr);
    assert.deepEqual(sectionReads(ghCalls(s).slice(before)), [PULLS(SKILLS), CHECKS(SKILLS, 40)]);
  });
});

describe("The open file, waiting for your answer and blocked (skills#392, points 2 and 3)", () => {
  /** sk#34 blocked on the principal, sk#56 on sk#12, and thread `other` on the principal at urgency high. */
  function blockSession() {
    const events = [
      ours("2026-12-10T09:00:20+00:00", { ev: "blocked", thread: "fix-it", subject: `${SKILLS}#34`, on: "principal", what: "which shape?" }),
      ours("2026-12-10T09:00:21+00:00", { ev: "blocked", thread: "fix-it", subject: `${SKILLS}#56`, on: `${SKILLS}#12`, what: "builds on #12's code" }),
      ours("2026-12-10T09:00:22+00:00", { ev: "opened", thread: "other", title: "Other", ticket: `${SKILLS}#78`, urgency: "high" }),
      ours("2026-12-10T09:00:23+00:00", { ev: "blocked", thread: "other", on: "principal", what: "your call" }),
    ];
    return pullSession([], {
      events,
      replies: {
        "repos/pandoscope/skills/issues/34": issue(34, "Blocker"),
        "repos/pandoscope/skills/issues/56": issue(56, "Later"),
        "repos/pandoscope/skills/issues/78": issue(78, "Other"),
      },
    });
  }

  it("lists every open blocked event on the principal, a thread's and a subject's, the more urgent thread first", () => {
    const { result } = oneTurn(blockSession(), "Looked at sk#34 and sk#56.");
    assert.deepEqual(sectionsOf(result)[WAITING], [`- other (thread), ${SK78} - your call`, `- ${SK34} - Blocker - which shape?`]);
  });

  it("lists a subject blocked on a reference in Blocked with what it waits for, and not one blocked on the principal", () => {
    const { result } = oneTurn(blockSession(), "Looked at sk#34 and sk#56.");
    assert.deepEqual(sectionsOf(result)[BLOCKED], [`- ${SK56} - Later - waits for ${SK12}: builds on #12's code`]);
  });

  it("drops a subject from both sections once it is unblocked", () => {
    const s = blockSession();
    const log = path.join(s.root, "ledger", `${SESSION}.jsonl`);
    for (const subject of [`${SKILLS}#34`, `${SKILLS}#56`]) {
      const event = ours("2026-12-10T09:00:30+00:00", { ev: "unblocked", thread: "fix-it", subject });
      fs.appendFileSync(log, `${JSON.stringify(event)}\n`);
    }
    const { result } = oneTurn(s, "Looked at sk#34 and sk#56.");
    const sections = sectionsOf(result);
    assert.deepEqual(sections[WAITING], [`- other (thread), ${SK78} - your call`]);
    assert.equal(sections[BLOCKED], undefined);
  });

  it("lists a pull request that waits for an order, and one whose base is another's head, the one waited for first", () => {
    const name = "review_spec-fidelity_opus_sk40_1";
    const s = pullSession([42, 40], {
      titles: { 40: "First part", 42: "Second part" },
      replies: {
        ...orderReplies([[name, 1]]),
        [PULLS(SKILLS)]: [
          listed(42, "Second part", "claude/sk12-part-two", "claude/sk12-implement-1"),
          listed(40, "First part", "claude/sk12-implement-1"),
        ],
      },
    });
    waybillOrders(s, [{ name, subject: `${SKILLS}#40`, tickets: [`${SKILLS}#12`] }]);
    const { result } = oneTurn(s);
    assert.deepEqual(sectionsOf(result)[BLOCKED], [
      `- OPEN: ${PR(40)} - First part - waits for [${name}](${WB(1)}) (PLACED)`,
      `- OPEN: ${PR(42)} - Second part - waits for ${PR(40)}, whose branch is its base`,
    ]);
  });
});

describe("The open file, orders by state (skills#392, point 2)", () => {
  const DONE = "review_spec-fidelity_opus_sk40_1";
  const PLACED = "review_spec-fidelity_opus_sk40_3";
  const RUNS = "implement_fix_opus_sk40_2";
  const CLOSED = "review_spec-fidelity_opus_sk40_4";

  function orderSession() {
    const s = pullSession([40], { replies: orderReplies([[DONE, 1], [RUNS, 2], [PLACED, 3], [CLOSED, 4, "closed"]]) });
    waybillOrders(s, [
      review(DONE, 40),
      { name: RUNS, role: "implementer", pass: "fix", subject: `${SKILLS}#40`, tickets: [`${SKILLS}#12`], result: { state: "incomplete" } },
      { name: PLACED, subject: `${SKILLS}#40`, tickets: [`${SKILLS}#12`] },
      review(CLOSED, 40),
    ]);
    return s;
  }

  it("lists a done order in Returned, and not a running one", () => {
    const { result } = oneTurn(orderSession());
    assert.deepEqual(sectionsOf(result)[RETURNED], [`- DONE: [${DONE}](${WB(1)}) - no finding`]);
  });

  it("lists placed and running orders in Running, and not a done or closed one", () => {
    const { result } = oneTurn(orderSession());
    assert.deepEqual(sectionsOf(result)[RUNNING], [`- PLACED: [${PLACED}](${WB(3)})`, `- RUNNING: [${RUNS}](${WB(2)})`]);
  });

  it("orders the sections as the ticket rules and leaves out an empty one", () => {
    const { result } = oneTurn(orderSession());
    assert.deepEqual(Object.keys(sectionsOf(result)), [RETURNED, RUNNING, BLOCKED, TREE]);
  });
});

describe("The open file, everything else open (skills#392, point 2)", () => {
  it("holds the tree as before: an open ticket, and not a closed one", () => {
    const s = pullSession([], { replies: { "repos/pandoscope/skills/issues/34": issue(34, "Done", "closed") } });
    const { result } = oneTurn(s, "Looked at sk#34.");
    assert.deepEqual(sectionsOf(result), { [TREE]: ["### fix-it", `- ${SK12} - Fix it`] });
  });
});

describe("The open file, a waiting thread's ticket, open pull requests only, and a closed review's findings (skills#421)", () => {
  const R40 = "review_spec-fidelity_opus_sk40_1";

  it("links the ticket a thread waiting on the principal was opened with", () => {
    const events = [
      ours("2026-12-10T09:00:22+00:00", { ev: "opened", thread: "other", title: "Other", ticket: `${SKILLS}#78` }),
      ours("2026-12-10T09:00:23+00:00", { ev: "blocked", thread: "other", on: "principal", what: "your call" }),
    ];
    const s = pullSession([], { events, replies: { "repos/pandoscope/skills/issues/78": issue(78, "Other") } });
    const { result } = oneTurn(s);
    assert.deepEqual(sectionsOf(result)[WAITING], [`- other (thread), ${SK78} - your call`]);
  });

  it("leaves a merged pull request out of Ready, though its review is done and answered, its order open and its checks pass", () => {
    const s = pullSession([40], {
      merged: [40],
      titles: { 40: "Ready one" },
      replies: { ...orderReplies([[R40, 1]]), [CHECKS(SKILLS, 40)]: PASSING },
    });
    waybillOrders(s, [review(R40, 40, 1)]);
    dispositions(s, { [R40]: [`fixed ${SKILLS}@abc1234`] });
    const { result } = oneTurn(s);
    assert.ok(sectionsOf(result)[TREE].some((line) => line.includes(`MERGED: ${PR(40)}`)), result.openText);
    assert.equal(sectionsOf(result)[READY], undefined);
  });

  it("leaves a merged pull request that only advances a ticket out of the advance section, though an open order stands under it", () => {
    const name = "review_spec-fidelity_opus_sk50_1";
    const s = pullSession([60, 50], {
      merged: [50],
      bodies: { 50: "ADVANCES #12", 60: "CLOSES #12" },
      titles: { 50: "Part of it", 60: "Closes it" },
      replies: orderReplies([[name, 9]]),
    });
    waybillOrders(s, [{ name, subject: `${SKILLS}#50`, tickets: [`${SKILLS}#12`] }]);
    const { result } = oneTurn(s);
    const sections = sectionsOf(result);
    assert.ok(sections[TREE].includes(`  - ${PR(50)} (advances)`), sections[TREE].join("\n"));
    assert.equal(sections[ADVANCE], undefined);
  });

  /** PR 40, whose review R40 found two things and whose order is closed; checks pass. */
  function closedSession() {
    const s = pullSession([40], {
      titles: { 40: "Ready one" },
      replies: { ...orderReplies([[R40, 1, "closed"]]), [CHECKS(SKILLS, 40)]: PASSING },
    });
    waybillOrders(s, [review(R40, 40, 2)]);
    return s;
  }

  it("counts a closed review without a disposition file as not answered", () => {
    const s = closedSession();
    copiedResults(s, { [R40]: 2 });
    const { result } = oneTurn(s);
    assert.equal(sectionsOf(result)[READY], undefined);
  });

  it("counts a closed review as answered once its disposition file answers every finding of the copied result", () => {
    const s = closedSession();
    copiedResults(s, { [R40]: 2 });
    dispositions(s, { [R40]: [`fixed ${SKILLS}@abc1234`, "no-commit: wrong"] });
    const { result } = oneTurn(s);
    assert.deepEqual(sectionsOf(result)[READY], [`- OPEN: ${PR(40)} - Ready one`]);
  });

  it("counts a closed review as not answered while its disposition file leaves a finding of the copied result open", () => {
    const s = closedSession();
    copiedResults(s, { [R40]: 3 });
    dispositions(s, { [R40]: [`fixed ${SKILLS}@abc1234`, "no-commit: wrong", "open"] });
    const { result } = oneTurn(s);
    assert.equal(sectionsOf(result)[READY], undefined);
  });

  it("counts a closed review whose result was not copied to the waybill's main as not answered, and says so on stderr", () => {
    const s = closedSession();
    dispositions(s, { [R40]: [`fixed ${SKILLS}@abc1234`, "no-commit: wrong"] });
    const { result } = oneTurn(s);
    assert.equal(sectionsOf(result)[READY], undefined);
    assert.match(result.stderr, new RegExp(`${R40}.*dispositions/findings/results`));
  });

  red.fails("counts a closed review whose copied result does not parse as not answered, and names the copy (skills#448)", () => {
    const s = closedSession();
    copiedResults(s, { [R40]: 2 });
    dispositions(s, { [R40]: [`fixed ${SKILLS}@abc1234`, "no-commit: wrong"] });
    const waybill = path.join(s.base, "waybill");
    fs.writeFileSync(path.join(waybill, "dispositions", "findings", "results", `${R40}.json`), "{ a torn copy");
    git(waybill, "add", "-A");
    git(waybill, "commit", "-q", "-m", "a torn copy");
    git(waybill, "update-ref", "refs/remotes/origin/main", "HEAD");
    const { result, transcript } = oneTurn(s);
    assert.equal(sectionsOf(result)[READY], undefined);
    const named = new RegExp(`dispositions/findings/results/${R40}\\.json.*does not parse`);
    assert.match(result.stderr, named);
    // The list the Stop builds names it too.
    const events = fs
      .readFileSync(path.join(s.root, "ledger", `${SESSION}.jsonl`), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    const { unread } = referenceList({
      events,
      session: SESSION,
      sessionUrl: URL,
      turnStart: new Date(TURN),
      transcriptText: fs.readFileSync(transcript, "utf8"),
      clones: [],
      config: CODES,
      root: s.root,
      waybillRoot: waybill,
      cache: readCache(s.root),
      read: null,
    });
    assert.equal(unread.length, 1, unread.join("\n"));
    assert.match(unread[0], named);
  });
});
