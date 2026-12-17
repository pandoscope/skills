// The awaits-principal label on ready pull requests (skills#435).
//
// `ledger references` adds the label to each pull request of the open
// tree that stands under a ticket of a thread and is ready for the
// principal, and removes it from one that carries it and is no longer
// ready. It touches no other pull request, and writes nothing to a
// repository without the label. The fake gh of `reference_fixtures.mjs`
// answers, and its call log holds every write with its method.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { SKILL } from "./helpers.mjs";
import {
  PASSING,
  appendRecords,
  checkRuns,
  dispositions,
  ghCalls,
  issue,
  opened,
  orderReplies,
  pull,
  pullFrom,
  recordsPr,
  references,
  review,
  sessionRoot,
  setReplies,
  transcriptOf,
  userTurn,
  waybillOrders,
  work,
} from "./reference_fixtures.mjs";

const CODES = { sk: "pandoscope/skills", wb: "pandoscope/waybill" };
const SKILLS = "pandoscope/skills";
const LABEL = "awaits-principal";
const R40 = "review_spec-fidelity_opus_sk40_1";

/** The open pull requests list of a repository, the first page. */
const PULLS = `repos/${SKILLS}/pulls?state=open&per_page=100&page=1`;

/** The check runs of pull request `n`'s head, the first page. */
const CHECKS = (n) => `repos/${SKILLS}/commits/refs/pull/${n}/head/check-runs?per_page=100&page=1`;

/** The pull request `n` itself, which says whether it has a conflict. */
const DETAIL = (n) => `repos/${SKILLS}/pulls/${n}`;

/** The repository's label. */
const LABEL_PATH = `repos/${SKILLS}/labels/${LABEL}`;

/** Where a label is added to pull request `n`. */
const ADD = (n) => `repos/${SKILLS}/issues/${n}/labels`;

/** Where the label is removed from pull request `n`. */
const REMOVE = (n) => `repos/${SKILLS}/issues/${n}/labels/${LABEL}`;

/** The labels as the forge answers them. */
const labelsOf = (labeled) => (labeled ? [{ name: LABEL }] : []);

/** Pull request `n` of the open list, closing `closes`. */
function listed(n, { labeled = false, draft = false, closes = 12 } = {}) {
  return { ...pullFrom(n, `Part ${n}`, `claude/sk${closes}-part-${n}`, { body: `CLOSES #${closes}` }), base: { ref: "main" }, draft, labels: labelsOf(labeled) };
}

/** Pull request `n` as the pulls endpoint answers it alone. */
function detail(n, { labeled = false, draft = false, mergeable = "clean", closes = 12 } = {}) {
  return { ...listed(n, { labeled, draft, closes }), mergeable_state: mergeable };
}

/**
 * A session whose thread fix-it holds sk#12 and its pull request 40.
 *
 * By default 40 is ready: open and not a draft, its checks pass apart
 * from the gate, the forge reports no conflict, its one review is
 * closed and its disposition file answers its finding. Each option
 * turns one of these off.
 *
 * @param {object} [options]
 * @param {boolean} [options.labeled] whether 40 carries the label
 * @param {boolean} [options.draft] whether 40 is a draft
 * @param {object} [options.checks] the check runs of 40's head
 * @param {string} [options.mergeable] the forge's `mergeable_state` of 40
 * @param {object[]} [options.orders] the waybill's orders; a review of 40 by default
 * @param {object} [options.orderPulls] the orders' waybill pull requests, as `orderReplies` takes them
 * @param {Record<string, string[]>|null} [options.files] the disposition files; null for none
 * @param {boolean} [options.hasLabel] whether the repository has the label
 * @param {object} [options.replies] further answers of the forge
 * @param {boolean} [options.merged] whether 40 is merged
 */
function labelSession({
  labeled = false,
  draft = false,
  checks = PASSING,
  mergeable = "clean",
  orders = [review(R40, 40, 1)],
  orderPulls = [[R40, 1, "closed"]],
  files = { [R40]: [`fixed ${SKILLS}@abc1234`] },
  hasLabel = true,
  replies = {},
  merged = false,
} = {}) {
  const s = sessionRoot([opened("2026-12-10T09:00:00+00:00"), recordsPr("2026-12-10T09:00:10+00:00", `${SKILLS}#40`)], {
    codes: CODES,
    replies: {
      "repos/pandoscope/skills/issues/12": issue(12, "Fix it"),
      "repos/pandoscope/skills/issues/40": pull(40, "Part 40", { body: "CLOSES #12", merged }),
      [PULLS]: merged ? [] : [listed(40, { labeled, draft })],
      [CHECKS(40)]: checks,
      [DETAIL(40)]: detail(40, { labeled, draft, mergeable }),
      ...orderReplies(orderPulls),
      ...(hasLabel ? { [LABEL_PATH]: { name: LABEL } } : {}),
      [ADD(40)]: labelsOf(true),
      [REMOVE(40)]: [],
      ...replies,
    },
  });
  waybillOrders(s, orders);
  if (files) dispositions(s, files);
  return s;
}

/** Run one turn whose work reads `body`, and fail on a non-zero exit. */
function oneTurn(s, body = "Looked at sk#12.") {
  const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", body, "t1"));
  const result = references(s, transcript);
  assert.equal(result.status, 0, result.stderr);
  return { result, transcript };
}

/** The writes the fake gh answered, each as `METHOD path`, the label a POST adds after it. */
function writes(s) {
  return ghCalls(s)
    .filter((args) => args.includes("--method"))
    .map((args) => {
      const method = args[args.indexOf("--method") + 1];
      const field = args.find((arg) => arg.startsWith("labels[]="));
      return [method, args[args.length - 1], field].filter(Boolean).join(" ");
    });
}

/** The lines `references` printed after the line that names the open file, up to the blank line before **This turn**. */
function changeLines(stdout) {
  const lines = stdout.split("\n");
  assert.match(lines[0], /^Open in the session: /, stdout);
  const end = lines.indexOf("", 1);
  return lines.slice(1, end < 0 ? lines.length : end);
}

describe("The awaits-principal label, a ready pull request (skills#435)", () => {
  it("adds the label to a ready pull request of a thread, and prints the change after the open file's line", () => {
    const s = labelSession();
    const { result } = oneTurn(s);
    assert.deepEqual(writes(s), [`POST ${ADD(40)} labels[]=${LABEL}`]);
    assert.deepEqual(changeLines(result.stdout), [`${LABEL} added to ${SKILLS}#40`]);
  });

  it("writes nothing to a ready pull request that carries the label", () => {
    const s = labelSession({ labeled: true });
    const { result } = oneTurn(s);
    assert.deepEqual(writes(s), []);
    assert.deepEqual(changeLines(result.stdout), []);
  });

  it("removes the label on the next run once the pull request stops being ready", () => {
    const s = labelSession();
    const { transcript } = oneTurn(s);
    assert.deepEqual(writes(s), [`POST ${ADD(40)} labels[]=${LABEL}`]);

    const replies = JSON.parse(fs.readFileSync(path.join(s.bin, "replies.json"), "utf8"));
    setReplies(s, {
      ...replies,
      [PULLS]: [listed(40, { labeled: true })],
      [CHECKS(40)]: checkRuns([["prek (all hooks, all files)", "failure"], ["merge approval", "failure"]]),
      [DETAIL(40)]: detail(40, { labeled: true }),
      "repos/pandoscope/skills/issues?*": [],
      "repos/pandoscope/waybill/issues?*": [],
    });
    const next = Date.now();
    appendRecords(transcript, [userTurn(new Date(next).toISOString(), "Go on."), ...work(new Date(next + 1).toISOString(), "Again.", "t2")]);
    const again = references(s, transcript);
    assert.equal(again.status, 0, again.stderr);
    assert.deepEqual(writes(s), [`POST ${ADD(40)} labels[]=${LABEL}`, `DELETE ${REMOVE(40)}`]);
    assert.equal(changeLines(again.stdout).length, 1, again.stdout);
    assert.match(changeLines(again.stdout)[0], new RegExp(`^${LABEL} removed from ${SKILLS}#40: `));
  });
});

describe("The awaits-principal label, each condition failing on its own (skills#435)", () => {
  /** Run a session whose pull request 40 carries the label and fails one condition; it loses the label. */
  function loses(options) {
    const s = labelSession({ labeled: true, ...options });
    const { result } = oneTurn(s);
    assert.deepEqual(writes(s), [`DELETE ${REMOVE(40)}`], result.stderr);
    const lines = changeLines(result.stdout);
    assert.equal(lines.length, 1, result.stdout);
    assert.match(lines[0], new RegExp(`^${LABEL} removed from ${SKILLS}#40: `));
    return lines[0];
  }

  it("1. removes it from a draft", () => {
    assert.match(loses({ draft: true }), /draft/);
  });

  it("2. removes it from one whose check fails apart from the approval gate", () => {
    const checks = checkRuns([["prek (all hooks, all files)", "failure"], ["merge approval", "failure"], ["ci-ok", "failure"]]);
    assert.match(loses({ checks }), /check/);
  });

  it("2. removes it from one whose check still runs", () => {
    const checks = checkRuns([["prek (all hooks, all files)", null], ["merge approval", "failure"]]);
    assert.match(loses({ checks }), /check/);
  });

  it("3. removes it from one with a conflict", () => {
    assert.match(loses({ mergeable: "dirty" }), /conflict/);
  });

  it("4. removes it from one that an open order names as its subject", () => {
    const fix = "implement_fix_opus_sk40_2";
    const line = loses({
      orders: [review(R40, 40, 1), { name: fix, role: "implementer", pass: "fix", subject: `${SKILLS}#40`, tickets: [`${SKILLS}#12`] }],
      orderPulls: [[R40, 1, "closed"], [fix, 2]],
    });
    assert.match(line, new RegExp(fix));
  });

  it("4. removes it from one whose review order is still open", () => {
    assert.match(loses({ orderPulls: [[R40, 1]] }), new RegExp(R40));
  });

  it("5. removes it from one on which no spec-fidelity review has run", () => {
    assert.match(loses({ orders: [], orderPulls: [], files: null }), /review/);
  });

  it("5. removes it from one whose latest review's disposition file has an open entry", () => {
    assert.match(loses({ files: { [R40]: ["open"] } }), new RegExp(R40));
  });

  it("5. removes it from one whose latest review has no disposition file", () => {
    assert.match(loses({ files: { "review_spec-fidelity_opus_sk99_1": [`fixed ${SKILLS}@abc1234`] } }), new RegExp(R40));
  });

  it("5. reads the latest review's disposition file, not an earlier one's", () => {
    const later = "review_spec-fidelity_opus_sk40_2";
    const line = loses({
      orders: [review(R40, 40, 1), review(later, 40, 1)],
      orderPulls: [[R40, 1, "closed"], [later, 3, "closed"]],
      files: { [R40]: [`fixed ${SKILLS}@abc1234`], [later]: ["open"] },
    });
    assert.match(line, new RegExp(later));
  });

  it("5. counts the later review answered though an earlier one's disposition file has an open entry", () => {
    const later = "review_spec-fidelity_opus_sk40_2";
    const s = labelSession({
      orders: [review(R40, 40, 1), review(later, 40, 1)],
      orderPulls: [[R40, 1, "closed"], [later, 3, "closed"]],
      files: { [R40]: ["open"], [later]: [`fixed ${SKILLS}@abc1234`] },
    });
    oneTurn(s);
    assert.deepEqual(writes(s), [`POST ${ADD(40)} labels[]=${LABEL}`]);
  });
});

describe("The awaits-principal label, how the latest review ended (skills#449)", () => {
  /** Run a session whose pull request 40 carries the label; return the writes and the change lines. */
  function run(options) {
    const s = labelSession({ labeled: true, ...options });
    const { result } = oneTurn(s);
    return { writes: writes(s), lines: changeLines(result.stdout), stderr: result.stderr };
  }

  it("5. holds for a latest review with review: complete and entries: []", () => {
    const s = labelSession({ files: { [R40]: { review: "complete", statuses: [] } } });
    oneTurn(s);
    assert.deepEqual(writes(s), [`POST ${ADD(40)} labels[]=${LABEL}`]);
  });

  it("5. fails for a latest review without a disposition file", () => {
    const { writes: done, lines } = run({ files: { "review_spec-fidelity_opus_sk99_1": { review: "complete", statuses: [] } } });
    assert.deepEqual(done, [`DELETE ${REMOVE(40)}`]);
    assert.match(lines[0], new RegExp(`${R40} has no disposition file`));
  });

  it("5. fails for a disposition file without the review field", () => {
    const { writes: done, lines } = run({ files: { [R40]: { review: null, statuses: [`fixed ${SKILLS}@abc1234`] } } });
    assert.deepEqual(done, [`DELETE ${REMOVE(40)}`]);
    assert.match(lines[0], new RegExp(`${R40}.*review`));
  });

  it("5. fails for a disposition file with review: failed", () => {
    const { writes: done, lines } = run({ files: { [R40]: { review: "failed", statuses: [] } } });
    assert.deepEqual(done, [`DELETE ${REMOVE(40)}`]);
    assert.match(lines[0], new RegExp(`${R40}.*failed`));
  });

  it("5. keeps the label off when the latest review failed, though an earlier one is complete with every entry answered", () => {
    const later = "review_spec-fidelity_opus_sk40_2";
    const orders = [review(R40, 40, 1), { ...review(later, 40, 0), result: { state: "failed" } }];
    const orderPulls = [[R40, 1, "closed"], [later, 3, "closed"]];
    const files = { [R40]: [`fixed ${SKILLS}@abc1234`], [later]: { review: "failed", statuses: [] } };

    const fresh = labelSession({ orders, orderPulls, files });
    oneTurn(fresh);
    assert.deepEqual(writes(fresh), []);

    const { writes: done, lines } = run({ orders, orderPulls, files });
    assert.deepEqual(done, [`DELETE ${REMOVE(40)}`]);
    assert.match(lines[0], new RegExp(later));
  });

  it("5. counts a latest review whose result is not complete and that has no disposition file", () => {
    const later = "review_spec-fidelity_opus_sk40_2";
    const { writes: done, lines } = run({
      orders: [review(R40, 40, 1), { ...review(later, 40, 0), result: { state: "failed" } }],
      orderPulls: [[R40, 1, "closed"], [later, 3, "closed"]],
      files: { [R40]: [`fixed ${SKILLS}@abc1234`] },
    });
    assert.deepEqual(done, [`DELETE ${REMOVE(40)}`]);
    assert.match(lines[0], new RegExp(`${later} has no disposition file`));
  });
});

describe("The awaits-principal label on the waybill's own pull requests (skills#449)", () => {
  const WAYBILL = "pandoscope/waybill";
  const RW = "review_spec-fidelity_opus_wb70_1";
  const WB_PULLS = `repos/${WAYBILL}/pulls?state=open&per_page=100&page=1`;
  const WB_ADD = (n) => `repos/${WAYBILL}/issues/${n}/labels`;

  /** Waybill pull request `n` from `head`, closing sk#12, as the pulls endpoint answers it. */
  function waybillPull(n, head, { labeled = false } = {}) {
    const body = `CLOSES ${SKILLS}#12`;
    return { ...pullFrom(n, `Part ${n}`, head, { body }), base: { ref: "main" }, draft: false, labels: labelsOf(labeled), mergeable_state: "clean" };
  }

  /** A session whose thread fix-it holds sk#12 and the waybill's pull request `n` from `head`, otherwise ready. */
  function waybillSession(n, head, { labeled = false, reviewName = RW } = {}) {
    const s = sessionRoot([opened("2026-12-10T09:00:00+00:00"), recordsPr("2026-12-10T09:00:10+00:00", `${WAYBILL}#${n}`)], {
      codes: CODES,
      replies: {
        "repos/pandoscope/skills/issues/12": issue(12, "Fix it"),
        [`repos/${WAYBILL}/issues/${n}`]: pull(n, `Part ${n}`, { body: `CLOSES ${SKILLS}#12` }),
        [`repos/${WAYBILL}/pulls/${n}`]: waybillPull(n, head, { labeled }),
        [WB_PULLS]: [waybillPull(n, head, { labeled })],
        [`repos/${WAYBILL}/commits/refs/pull/${n}/head/check-runs?per_page=100&page=1`]: PASSING,
        ...orderReplies([[reviewName, 1, "closed"], ...(head.startsWith("order/") ? [[head.slice("order/".length), n]] : [])]),
        [`repos/${WAYBILL}/labels/${LABEL}`]: { name: LABEL },
        [WB_ADD(n)]: labelsOf(true),
      },
    });
    waybillOrders(s, [{ name: reviewName, subject: `${WAYBILL}#${n}`, tickets: [`${SKILLS}#12`], result: { state: "complete", findings: [] } }]);
    dispositions(s, { [reviewName]: { review: "complete", statuses: [] } });
    return s;
  }

  it("adds the label to a ready pull request of the waybill whose branch is not order/*", () => {
    const s = waybillSession(70, "claude/wb70-part");
    const { result } = oneTurn(s);
    assert.deepEqual(writes(s), [`POST ${WB_ADD(70)} labels[]=${LABEL}`], result.stderr);
    assert.deepEqual(changeLines(result.stdout), [`${LABEL} added to ${WAYBILL}#70`]);
  });

  it("never labels an order pull request of the waybill", () => {
    const s = waybillSession(71, "order/implement_build_opus_sk12_1");
    const { result } = oneTurn(s, "Looked at sk#12 and wb!71.");
    assert.ok(!writes(s).some((write) => write.includes("/issues/71/")), writes(s).join("\n"));
    assert.deepEqual(changeLines(result.stdout), []);
  });
});

describe("The awaits-principal label, what it never touches (skills#435)", () => {
  it("never touches a labeled pull request outside the open tree", () => {
    const s = labelSession({
      labeled: true,
      replies: { [PULLS]: [listed(40, { labeled: true }), listed(99, { labeled: true, closes: 77 })] },
    });
    oneTurn(s);
    assert.ok(!writes(s).some((write) => write.includes("/issues/99/")), writes(s).join("\n"));
  });

  it("never touches a labeled pull request whose ticket is not a thread's", () => {
    const s = labelSession({
      replies: {
        "repos/pandoscope/skills/issues/77": issue(77, "Elsewhere"),
        "repos/pandoscope/skills/issues/50": pull(50, "Part 50", { body: "CLOSES #77" }),
        [PULLS]: [listed(40), listed(50, { labeled: true, closes: 77 })],
        [DETAIL(50)]: detail(50, { labeled: true, closes: 77 }),
      },
    });
    const { result } = oneTurn(s, "Looked at sk#12, sk#77 and sk!50.");
    assert.match(result.openText, /sk!50/);
    assert.ok(!writes(s).some((write) => write.includes("/issues/50/")), writes(s).join("\n"));
  });

  it("never touches a merged pull request that carries the label", () => {
    const s = labelSession({ labeled: true, merged: true, orderPulls: [[R40, 1]] });
    const { result } = oneTurn(s);
    assert.match(result.openText, /MERGED: \[sk!40\]/);
    assert.deepEqual(writes(s), []);
  });

  it("never touches a closed pull request that carries the label", () => {
    const s = labelSession({
      labeled: true,
      orderPulls: [[R40, 1]],
      replies: { "repos/pandoscope/skills/issues/40": pull(40, "Part 40", { body: "CLOSES #12", state: "closed" }), [PULLS]: [] },
    });
    const { result } = oneTurn(s);
    assert.match(result.openText, /CLOSED: \[sk!40\]/);
    assert.deepEqual(writes(s), []);
  });

  it("writes nothing to a repository without the label, names it on stderr, and exits 0", () => {
    const s = labelSession({ hasLabel: false });
    const { result } = oneTurn(s);
    assert.deepEqual(writes(s), []);
    assert.deepEqual(changeLines(result.stdout), []);
    assert.match(result.stderr, new RegExp(`${SKILLS} has no label ${LABEL}`));
  });

  it("adds no label when it cannot read the label of the repository, names the read on stderr, and exits 0", () => {
    const s = labelSession({ hasLabel: false, replies: { [LABEL_PATH]: { __fail: "gh: error connecting to api.github.com" } } });
    const { result } = oneTurn(s);
    assert.deepEqual(writes(s), []);
    assert.deepEqual(changeLines(result.stdout), []);
    assert.match(result.stderr, new RegExp(`cannot read the label ${LABEL} of ${SKILLS}.*error connecting to api\\.github\\.com`));
  });

  it("leaves the label as it is when it cannot read the pull request, names the read on stderr, and exits 0", () => {
    const s = labelSession({ labeled: true, mergeable: "dirty", replies: { [DETAIL(40)]: { __fail: "gh: error connecting to api.github.com" } } });
    const { result } = oneTurn(s);
    assert.deepEqual(writes(s), []);
    assert.match(result.stderr, /pulls\/40.*error connecting to api\.github\.com/);
  });

  it("leaves the label as it is when it cannot read the check runs", () => {
    const s = labelSession({ labeled: true, checks: { __fail: "gh: error connecting to api.github.com" } });
    const { result } = oneTurn(s);
    assert.deepEqual(writes(s), []);
    assert.match(result.stderr, /check-runs.*error connecting to api\.github\.com/);
  });

  it("leaves the label as it is when the waybill clone has no origin/main, and says so on stderr", () => {
    const s = labelSession({ labeled: true, files: null });
    const { result } = oneTurn(s);
    assert.deepEqual(writes(s), []);
    assert.match(result.stderr, new RegExp(`origin/main, so no ${LABEL} label changes`));
  });

  it("names a write the forge refuses on stderr, and exits 0", () => {
    const s = labelSession({ replies: { [ADD(40)]: { __fail: "gh: Resource not accessible by integration (HTTP 403)" } } });
    const { result } = oneTurn(s);
    assert.deepEqual(changeLines(result.stdout), []);
    assert.match(result.stderr, /issues\/40\/labels.*Resource not accessible/);
  });
});

describe("The awaits-principal label in SKILL.md (skills#435)", () => {
  it("names the label and the five conditions", () => {
    const text = fs.readFileSync(path.join(SKILL, "SKILL.md"), "utf8");
    for (const term of [LABEL, "draft", "`merge approval`", "`ci-ok`", "`mergeable_state`", "`dirty`", "subject", "spec-fidelity", "`status: open`"]) {
      assert.ok(text.includes(term), `SKILL.md does not name ${term}`);
    }
  });
});

describe("The awaits-principal label's fallback markers (skills#449)", () => {
  const source = fs.readFileSync(path.join(SKILL, "references", "labels.mjs"), "utf8");
  const tests = fs.readFileSync(new URL(import.meta.url), "utf8");

  /** Each DECISION:FALLBACK block of labels.mjs, its comment lines joined into one line. */
  const markers = source
    .split(/(?=DECISION:)/)
    .filter((block) => block.startsWith("DECISION:FALLBACK"))
    .map((block) => block.split(/\*\/|@param/)[0].replace(/\n\s*(?:\*|\/\/)\s?/g, " "));

  for (const name of [
    "adds no label when it cannot read the label of the repository, names the read on stderr, and exits 0",
    "writes nothing to a repository without the label, names it on stderr, and exits 0",
  ]) {
    it(`a DECISION:FALLBACK marker names the test "${name}"`, () => {
      assert.ok(tests.includes(`it("${name}"`), `no test named ${name}`);
      assert.ok(markers.some((text) => text.includes(`"${name}"`)), `no DECISION:FALLBACK marker of labels.mjs names ${name}`);
    });
  }
});

describe("The awaits-principal label's condition 5 in SKILL.md (skills#449)", () => {
  it("names the review field of the latest disposition file, and the waybill's order pull requests", () => {
    const text = fs.readFileSync(path.join(SKILL, "SKILL.md"), "utf8");
    for (const term of ["`review: complete`", "`review: failed`", "`order/`"]) {
      assert.ok(text.includes(term), `SKILL.md does not name ${term}`);
    }
  });
});
