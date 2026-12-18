// The Spec's table of examples (skills#411), one test per row, through
// `ledger references`.
//
// Each row reads a turn's work, after the earlier turns it names, and
// checks the items the turn's list links and the section of
// unresolved numbers that ends it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { listedReferences } from "../../../../original/thread-ledger/references.mjs";
import {
  ghCalls,
  issue,
  opened,
  orderReplies,
  pull,
  references,
  sessionRoot,
  transcriptOf,
  turnPart,
  userTurn,
  waybillOrders,
  work,
} from "../reference_fixtures.mjs";

const CODES = {
  sk: "pandoscope/skills",
  em: "pandoscope/evidence-memory",
  dm: "pandoscope/decision-memory",
  pando: "pandoscope/pandoscope",
  meta: "pandoscope/meta",
  wb: "pandoscope/waybill",
};

const GH = "https://github.com/pandoscope";
const ORDER = "implement_fix_opus_sk413_19";

const REPLIES = {
  "repos/pandoscope/evidence-memory/issues/48": pull(48, "Store evidence"),
  "repos/pandoscope/evidence-memory/issues/50": pull(50, "Read evidence"),
  "repos/pandoscope/evidence-memory/issues/7": issue(7, "Evidence seven"),
  "repos/pandoscope/decision-memory/issues/75": issue(75, "Seventy-five"),
  "repos/pandoscope/decision-memory/issues/76": issue(76, "Seventy-six"),
  "repos/pandoscope/decision-memory/issues/82": issue(82, "Eighty-two"),
  "repos/pandoscope/decision-memory/issues/87": issue(87, "Eighty-seven"),
  "repos/pandoscope/pandoscope/issues/173": pull(173, "Fix the driver"),
  "repos/pandoscope/meta/issues/272": pull(272, "Fix the docs"),
  "repos/pandoscope/waybill/issues/476": issue(476, "Fixer ticket"),
  "repos/pandoscope/skills/issues/411": issue(411, "The reference list"),
  "repos/pandoscope/skills/issues/413": issue(413, "Recognizers"),
  "repos/pandoscope/skills/issues/5": issue(5, "Five"),
  "repos/pandoscope/skills/issues/7": issue(7, "Skills seven"),
  "repos/pandoscope/waybill/issues/605": pull(605, `order: ${ORDER}`),
  ...orderReplies([[ORDER, 605]]),
};

/** A Bash call that creates pandoscope/waybill#476, and its result. */
function createsWaybill476(at) {
  const t = new Date(at).getTime();
  return [
    {
      type: "assistant",
      timestamp: new Date(t).toISOString(),
      message: {
        role: "assistant",
        content: [{ type: "tool_use", id: "create", name: "Bash", input: { command: "gh api repos/pandoscope/waybill/issues -f title=Fixer" } }],
      },
    },
    {
      type: "user",
      timestamp: new Date(t + 1000).toISOString(),
      message: {
        role: "user",
        content: [{ type: "tool_result", tool_use_id: "create", content: `{"number": 476, "html_url": "${GH}/waybill/issues/476"}` }],
      },
    },
  ];
}

/** An earlier turn whose work is `body`, before the turn of the row. */
function earlier(body) {
  return [...work("2026-12-10T10:01:00.000Z", body, "t0"), userTurn("2026-12-10T10:05:00.000Z", "Go on.")];
}

/**
 * Run `ledger references` over a turn whose work is `body`, after `before`.
 *
 * @returns {{links: string[], section: string[], turn: string, asked: string[]}} the links of
 *   the turn's list above its section, the section's lines, the turn's part, and the forge's paths asked
 */
function run(body, { before = [], after = [], orders = false } = {}) {
  const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")], { codes: CODES, replies: REPLIES });
  if (orders) waybillOrders(s, [{ name: ORDER, subject: "pandoscope/skills#413", tickets: ["pandoscope/skills#411"], role: "implementer", pass: "fix" }]);
  const transcript = transcriptOf(s.base, [...before, ...work("2026-12-10T10:06:00.000Z", body, "t1"), ...after]);
  const result = references(s, transcript);
  assert.equal(result.status, 0, result.stderr);
  const turn = turnPart(result.stdout).trimEnd();
  const lines = turn.split("\n");
  const at = lines.indexOf("Unresolved numbers");
  const section = at < 0 ? [] : lines.slice(at + 2);
  return { links: listedReferences(turn), section, turn, asked: ghCalls(s).map((args) => args[args.length - 1]) };
}

describe("The Spec's table of examples", () => {
  it('"review and merge evidence-memory#48 and #50": two items of evidence-memory', () => {
    const { links, section } = run("Please review and merge evidence-memory#48 and #50.");
    assert.ok(links.includes(`${GH}/evidence-memory/pull/48`), links.join("\n"));
    assert.ok(links.includes(`${GH}/evidence-memory/pull/50`), links.join("\n"));
    assert.deepEqual(section, []);
  });

  it('"decision-memory#75, #76, #82 and #87": four items of decision-memory', () => {
    const { links, section } = run("Next: decision-memory#75, #76, #82 and #87.");
    for (const n of [75, 76, 82, 87]) assert.ok(links.includes(`${GH}/decision-memory/issues/${n}`), links.join("\n"));
    assert.deepEqual(section, []);
  });

  it('"pando!173 (#476) and meta!272 (#469)": two items, and a bracket is no separator', () => {
    const { links, section, asked } = run("Both fixers are running: pando!173 (#476) and meta!272 (#469).");
    assert.ok(links.includes(`${GH}/pandoscope/pull/173`), links.join("\n"));
    assert.ok(links.includes(`${GH}/meta/pull/272`), links.join("\n"));
    assert.ok(!links.some((link) => /\/(?:476|469)$/.test(link)), links.join("\n"));
    assert.deepEqual(section, ["- #476: (no repository named)", "- #469: (no repository named)"]);
    assert.ok(!asked.some((apiPath) => /\/(?:476|469)$/.test(apiPath)), asked.join("\n"));
  });

  it("the same reply, after a tool call of the session created pandoscope/waybill#476: #476 shows that one candidate", () => {
    const { section } = run("Both fixers are running: pando!173 (#476) and meta!272 (#469).", {
      before: [...createsWaybill476("2026-12-10T10:01:00.000Z"), userTurn("2026-12-10T10:05:00.000Z", "Go on.")],
    });
    assert.deepEqual(section, [
      `- #476: OPEN: [wb#476](${GH}/waybill/issues/476) - Fixer ticket`,
      "- #469: (no repository named)",
    ]);
  });

  it('"I\'ll close #460." with nothing numbered 460 known: #460 names no repository', () => {
    const { links, section } = run("I'll close #460.");
    assert.ok(!links.some((link) => /460/.test(link)), links.join("\n"));
    assert.deepEqual(section, ["- #460: (no repository named)"]);
  });

  it('"skills has no ticket newer than #411", after an earlier reply wrote `sk#411`: one candidate', () => {
    const { links, section } = run("skills has no ticket newer than #411.", { before: earlier("Read `sk#411`.") });
    assert.ok(!links.includes(`${GH}/skills/issues/411`), links.join("\n"));
    assert.deepEqual(section, [`- #411: OPEN: [sk#411](${GH}/skills/issues/411) - The reference list`]);
  });

  it('"Then #7 is next.", after earlier replies wrote `sk#7` and `em#7`: both candidates', () => {
    const before = [
      ...work("2026-12-10T10:01:00.000Z", "Read `sk#7`.", "t0"),
      userTurn("2026-12-10T10:02:00.000Z", "Go on."),
      ...work("2026-12-10T10:03:00.000Z", "Read `em#7`.", "t00"),
      userTurn("2026-12-10T10:05:00.000Z", "Go on."),
    ];
    const { section } = run("Then #7 is next.", { before });
    assert.deepEqual(section, [
      `- #7: OPEN: [em#7](${GH}/evidence-memory/issues/7) - Evidence seven, OPEN: [sk#7](${GH}/skills/issues/7) - Skills seven`,
    ]);
  });

  it('"The other sessions\' orders #459, #461 and #462", knowing none: three unresolved numbers', () => {
    const { links, section } = run("The other sessions' orders #459, #461 and #462 are running.");
    assert.ok(!links.some((link) => /\/(?:459|461|462)$/.test(link)), links.join("\n"));
    assert.deepEqual(section, [
      "- #459: (no repository named)",
      "- #461: (no repository named)",
      "- #462: (no repository named)",
    ]);
  });

  it('"Open decision-memory PRs are 12, 34, 56.": no reference and no line', () => {
    const { links, section, turn } = run("Open decision-memory PRs are 12, 34, 56.");
    assert.ok(!links.some((link) => /decision-memory/.test(link)), turn);
    assert.deepEqual(section, []);
  });

  it('"It fixes `#19, 2 files`.": no reference and no line', () => {
    const { links, section, turn } = run("It fixes `#19, 2 files`.");
    assert.ok(!links.some((link) => /\/19$/.test(link)), turn);
    assert.deepEqual(section, []);
  });

  it('"Placed `implement_fix_opus_sk413_19` and #20.": the order\'s pull request and its subject; #20 is unresolved', () => {
    const { turn, section } = run(`Placed \`${ORDER}\` and #20.`, { orders: true });
    assert.ok(turn.includes(`[${ORDER}](${GH}/waybill/pull/605)`), turn);
    assert.ok(turn.includes(`[sk#413](${GH}/skills/issues/413)`), turn);
    assert.deepEqual(section, ["- #20: (no repository named)"]);
  });

  it('"Merged sk#5 #6 and `sk#7`, #8.": sk#5 and sk#7 in code; #6 and #8 are unresolved', () => {
    const { links, section } = run("Merged sk#5 #6 and `sk#7`, #8.");
    assert.ok(links.includes(`${GH}/skills/issues/5`), links.join("\n"));
    assert.ok(links.includes(`${GH}/skills/issues/7`), links.join("\n"));
    assert.ok(!links.some((link) => /\/(?:6|8)$/.test(link)), links.join("\n"));
    assert.deepEqual(section, ["- #6: (no repository named)", "- #8: (no repository named)"]);
  });
});
