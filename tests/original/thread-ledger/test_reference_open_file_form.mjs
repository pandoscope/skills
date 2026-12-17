// The form of the open file's lines (skills#419).
//
// The file `ledger references` writes shows each title whole, while the
// turn's list it prints keeps the cut of skills#391. A ticket in the file
// is open, so its line carries no state, unless a closed ticket stands
// there for an open order, which keeps `CLOSED`. A thread is a heading one
// level below the section heading it stands under, and its tickets are
// first-level list items.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { SKILL } from "./helpers.mjs";
import {
  TREE_HEADING,
  issue,
  openTree,
  opened,
  orderPull,
  pull,
  recordsPr,
  references,
  sessionRoot,
  transcriptOf,
  turnPart,
  waybillOrders,
  work,
} from "./reference_fixtures.mjs";

const CODES = { sk: "pandoscope/skills", wb: "pandoscope/waybill" };

const SK12 = "[sk#12](https://github.com/pandoscope/skills/issues/12)";
const SK34 = "[sk#34](https://github.com/pandoscope/skills/issues/34)";
const PR40 = "[sk!40](https://github.com/pandoscope/skills/pull/40)";

const BUILD = "implement_build_opus_sk12_1";
const BUILD_LINE = `PLACED: [${BUILD}](https://github.com/pandoscope/waybill/pull/5)`;

const LONG = "thread-ledger: the reference tree lists every open pull request of a ticket and of every pull request";

/** A session whose thread fix-it owns sk#12 and sk!40, titled `ticketTitle` and `pullTitle`. */
function pullSession(ticketTitle = "Fix it", pullTitle = "Fix it, part one") {
  return sessionRoot([opened("2026-12-10T09:00:00+00:00"), recordsPr("2026-12-10T09:00:30+00:00", "pandoscope/skills#40")], {
    replies: {
      "repos/pandoscope/skills/issues/12": issue(12, ticketTitle),
      "repos/pandoscope/skills/issues/34": issue(34, "Blocker"),
      "repos/pandoscope/skills/issues/40": pull(40, pullTitle, { body: "CLOSES #12" }),
    },
  });
}

/** Run one turn whose work reads `body`, and fail on a non-zero exit. */
function oneTurn(s, body) {
  const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", body, "t1"));
  const result = references(s, transcript);
  assert.equal(result.status, 0, result.stderr);
  return result;
}

describe("The open file, a whole title (skills#419, point 1)", () => {
  it("shows a title over the turn list's budget whole in the file, and cut in the turn's list", () => {
    const result = oneTurn(pullSession(LONG, LONG), "Checked sk#12.");
    const file = openTree(result).split("\n");
    assert.ok(file.includes(`- ${SK12} - ${LONG}`), file.join("\n"));
    assert.ok(file.includes(`  - OPEN: ${PR40} - ${LONG}`), file.join("\n"));
    const turn = turnPart(result.stdout).split("\n");
    assert.ok(turn.includes(`  - OPEN: ${SK12} - thread-ledger: the reference tree lists every open pull…`), turn.join("\n"));
    assert.ok(turn.includes(`    - OPEN: ${PR40} - thread-ledger: the reference tree lists every open…`), turn.join("\n"));
  });
});

describe("The open file, the state of a ticket's line (skills#419, point 2)", () => {
  /** Thread fix-it owns sk#12, closed, with a build order whose waybill pull request is open. */
  function closedSession() {
    const s = sessionRoot([opened("2026-12-10T09:00:00+00:00")], {
      codes: CODES,
      replies: {
        "repos/pandoscope/skills/issues/12": issue(12, "Fix it", "closed"),
        "repos/pandoscope/skills/issues/34": issue(34, "Blocker"),
        [`repos/pandoscope/waybill/pulls?state=all&head=pandoscope:order/${BUILD}`]: [orderPull(5, BUILD)],
      },
    });
    waybillOrders(s, [{ name: BUILD, subject: "pandoscope/skills#12", tickets: ["pandoscope/skills#12"], role: "implementer", pass: "build" }]);
    return s;
  }

  it("gives an open ticket's line no state, and keeps CLOSED on a closed ticket listed for an open order", () => {
    const result = oneTurn(closedSession(), "Picked up sk#34.");
    assert.equal(
      openTree(result),
      [
        "### fix-it",
        "",
        `- CLOSED: ${SK12} - Fix it`,
        `  - ${BUILD_LINE}`,
        "",
        "### not tied to a thread",
        "",
        `- ${SK34} - Blocker`,
        "",
      ].join("\n"),
    );
    assert.doesNotMatch(result.openText, /OPEN: \[sk#/);
  });

  it("keeps OPEN on an open ticket's line in the turn's list", () => {
    const result = oneTurn(closedSession(), "Picked up sk#34.");
    assert.ok(turnPart(result.stdout).split("\n").includes(`  - OPEN: ${SK34} - Blocker`), result.stdout);
  });
});

describe("The open file, threads as headings (skills#419, point 3)", () => {
  it("makes each thread a heading one level below its section's, with its tickets as first-level list items", () => {
    const result = oneTurn(pullSession(), "Picked up sk#34.");
    const lines = result.openText.split("\n");
    const at = lines.indexOf(TREE_HEADING);
    assert.ok(at >= 0, result.openText);
    // The tree's section is the file's last: no pull request here only advances a ticket.
    assert.deepEqual(lines.slice(at), [
      TREE_HEADING,
      "",
      "### fix-it",
      "",
      `- ${SK12} - Fix it`,
      `  - OPEN: ${PR40} - Fix it, part one`,
      "",
      "### not tied to a thread",
      "",
      `- ${SK34} - Blocker`,
      "",
    ]);
  });

  it("puts every heading of the file one level below the heading it stands under", () => {
    const result = oneTurn(pullSession(), "Picked up sk#34.");
    const levels = result.openText
      .split("\n")
      .map((line) => /^(#+) /.exec(line)?.[1].length)
      .filter(Boolean);
    assert.ok(levels.includes(3), result.openText);
    levels.reduce((above, level) => {
      assert.ok(level <= above + 1, `a heading of level ${level} stands under one of level ${above}:\n${result.openText}`);
      return level;
    });
  });
});

describe("SKILL.md on the open file's form (skills#419)", () => {
  const text = fs.readFileSync(path.join(SKILL, "SKILL.md"), "utf8");
  const start = text.indexOf("**The reply ends with the turn's reference list.**");
  const section = text.slice(start, text.indexOf("The shortcodes are defined once", start)).replace(/\s+/g, " ");
  const sentences = section.split(/(?<=\.)\s/);

  it("says the file shows a title whole and the turn's list cuts it", () => {
    assert.ok(
      sentences.some((sentence) => /file/.test(sentence) && /whole/.test(sentence)),
      `no sentence says the file shows a title whole:\n${section}`,
    );
    assert.ok(
      sentences.some((sentence) => /\*\*This turn\*\*/.test(sentence) && /72/.test(sentence)),
      `no sentence gives the turn list's budget:\n${section}`,
    );
  });

  it("says an open ticket's line in the file has no state, and a closed one keeps `CLOSED`", () => {
    assert.ok(
      sentences.some((sentence) => /file/.test(sentence) && /no state/.test(sentence) && /`CLOSED`/.test(sentence)),
      `no sentence gives a ticket's state in the file:\n${section}`,
    );
  });

  it("says a thread is a heading under the tree's section, its tickets first-level list items", () => {
    assert.ok(
      sentences.some((sentence) => /`###` heading/.test(sentence) && /`## Everything else open`/.test(sentence)),
      `no sentence makes a thread a heading:\n${section}`,
    );
    assert.ok(
      sentences.some((sentence) => /first-level list item/.test(sentence)),
      `no sentence makes a ticket a first-level list item:\n${section}`,
    );
    assert.match(section, /skills#419/);
  });

  it("names the file's sections in their order (skills#392)", () => {
    const names = [
      "ready for your approval",
      "waiting for your answer",
      "returned, waiting for the session",
      "running",
      "blocked",
      "everything else open",
      "pull requests that only advance",
    ];
    const sentence = sentences.find((one) => names.every((name) => one.toLowerCase().includes(name)));
    assert.ok(sentence, `no sentence names every section:\n${section}`);
    const at = names.map((name) => sentence.toLowerCase().indexOf(name));
    assert.deepEqual(at, [...at].sort((a, b) => a - b), `the sections stand out of order: ${sentence}`);
  });

  it("stays under the repository's token cap", () => {
    assert.ok(Math.ceil(Buffer.byteLength(text) / 4) <= 10000, `SKILL.md holds about ${Math.ceil(Buffer.byteLength(text) / 4)} tokens`);
  });
});
