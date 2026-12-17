// A title in the turn's reference list does not wrap (skills#391, point 4 of skills#387).
//
// A line's visible text, its state, label and title without the link's
// URL, has a budget of 72 characters at the ticket's level and 4 fewer
// at each level below. A title over the budget is cut at a word
// boundary and ends in "…", which counts toward the budget; a title
// within it is printed whole. The open file shows every title whole
// (skills#419): `test_reference_open_file_form.mjs`.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { SKILL } from "./helpers.mjs";
import { issue, opened, pull, recordsPr, references, sessionRoot, transcriptOf, turnPart, work } from "./reference_fixtures.mjs";

const SK12 = "[sk#12](https://github.com/pandoscope/skills/issues/12)";
const SK34 = "[sk#34](https://github.com/pandoscope/skills/issues/34)";
const PR40 = "[sk!40](https://github.com/pandoscope/skills/pull/40)";

const LONG = "thread-ledger: the reference tree lists every open pull request of a ticket and of every pull request";

/** A line's visible text: without its indent and bullet, each link reduced to its label. */
function visible(line) {
  return line.replace(/^\s*- /, "").replace(/\[([^\]\n]*)\]\([^()\s]+\)/g, "$1");
}

/** The budget of a line at `indent` spaces: the ticket's level is indented by two. */
function budget(line) {
  const indent = /^ */.exec(line)[0].length;
  return 72 - 4 * (indent / 2 - 1);
}

/** The turn's list, for a turn that named both tickets of a session whose ticket and pull request carry `ticketTitle` and `pullTitle`. */
function turnList(ticketTitle, pullTitle) {
  const s = sessionRoot([opened("2026-12-10T09:00:00+00:00"), recordsPr("2026-12-10T09:00:30+00:00", "pandoscope/skills#40")], {
    replies: {
      "repos/pandoscope/skills/issues/12": issue(12, ticketTitle),
      "repos/pandoscope/skills/issues/34": issue(34, "Blocker"),
      "repos/pandoscope/skills/issues/40": pull(40, pullTitle, { body: "CLOSES #12\nADVANCES #34" }),
    },
  });
  const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Picked up sk#12 and sk#34.", "t1"));
  const result = references(s, transcript);
  assert.equal(result.status, 0, result.stderr);
  return turnPart(result.stdout);
}

describe("ReferenceTree, a title over its line's budget (skills#391)", () => {
  it("cuts a long title at a word boundary with `…` at the ticket's level and at the pull request's level", () => {
    assert.equal(
      turnList(LONG, LONG),
      [
        "**This turn**",
        "",
        "- fix-it",
        `  - OPEN: ${SK12} - thread-ledger: the reference tree lists every open pull…`,
        `    - OPEN: ${PR40} - thread-ledger: the reference tree lists every open…`,
        "- not tied to a thread",
        `  - OPEN: ${SK34} - Blocker`,
        `    - ${PR40} (advances)`,
        "",
      ].join("\n"),
    );
  });

  it("keeps every line's visible text within its budget at every depth", () => {
    const lines = turnList(LONG, LONG).split("\n").filter((line) => /^\s+- (?:[A-Z]+: )?\[[^\]]+\]\([^)]+\) - /.test(line));
    assert.ok(lines.length >= 2, "no titled line to check");
    for (const line of lines) {
      assert.ok(visible(line).length <= budget(line), `${visible(line).length} > ${budget(line)}: ${line}`);
    }
  });
});

describe("ReferenceTree, a title within its line's budget (skills#391)", () => {
  it("prints whole a title whose line reaches the budget exactly", () => {
    // `OPEN: sk#12 - ` is 14 characters, so 58 fill the ticket's budget of 72.
    const exact = "The reply ends with the list of tickets, pull requests too";
    assert.equal(`OPEN: sk#12 - ${exact}`.length, 72);
    const lines = turnList(exact, "Fix it").split("\n");
    assert.ok(lines.includes(`  - OPEN: ${SK12} - ${exact}`), lines.join("\n"));
  });

  it("prints a short title whole at the pull request's level", () => {
    const lines = turnList("Fix it", "Fix it, part one").split("\n");
    assert.ok(lines.includes(`    - OPEN: ${PR40} - Fix it, part one`), lines.join("\n"));
  });
});

describe("SKILL.md on the cut of a title (skills#391)", () => {
  const text = fs.readFileSync(path.join(SKILL, "SKILL.md"), "utf8");
  const start = text.indexOf("**The reply ends with the turn's reference list.**");
  const section = text.slice(start, text.indexOf("The shortcodes are defined once", start)).replace(/\s+/g, " ");
  const sentences = section.split(/(?<=\.)\s/);

  it("describes the budget and the cut", () => {
    assert.ok(
      sentences.some((sentence) => /72/.test(sentence) && /4 fewer/.test(sentence)),
      `no sentence gives the budget:\n${section}`,
    );
    assert.ok(
      sentences.some((sentence) => /word boundary/.test(sentence) && /…/.test(sentence)),
      `no sentence describes the cut:\n${section}`,
    );
  });
});
