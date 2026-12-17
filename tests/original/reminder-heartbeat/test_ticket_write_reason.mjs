// The ticket-write check's message names the create form that always
// counts (skills#438).
//
// Check 4 reads a turn's ticket writes from the text of its Bash calls.
// A create whose output shows no URL goes unseen (skills#377), so the
// message that reports a missing ticket says, before its waiver line,
// which form counts. Unit tests over `checkTicketsUpdated` with a
// hand-built context; the whole-hook path stays in the katas (55).

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { checkTicketsUpdated } from "../../../original/thread-ledger/checks/declarations.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILL_MD = path.join(HERE, "../../../original/thread-ledger/SKILL.md");

const URL_FORM =
  "A ticket created with gh api counts when the call prints its URL: " +
  "end the create with --jq .html_url. A number captured into a variable, " +
  "printed with a prefix or created in a loop is not counted " +
  "(pandoscope/skills#377).";

const WAIVER_COMMAND = '--no-update "<owner/repo#n> <why>"';

/**
 * A context in which the turn declared one ticket and wrote none.
 *
 * @returns {object} the subset of the Stop hook's context that
 *   `checkTicketsUpdated` reads
 */
function undeclaredWriteContext() {
  return {
    turnStart: new Date("2026-12-17T00:00:00.000Z"),
    summary: { tickets: ["o/r#61"], waivers: {} },
    transcriptText: "",
  };
}

describe("TicketWriteReasonNamesTheUrlForm", () => {
  it("fails check 4 with the URL form in its reason", () => {
    const result = checkTicketsUpdated(undeclaredWriteContext());
    assert.equal(result.verdict, "fail");
    assert.ok(
      result.reason.includes(URL_FORM),
      `reason lacks the URL form sentence:\n${result.reason}`,
    );
  });

  it("puts the URL form before the waiver", () => {
    const reason = checkTicketsUpdated(undeclaredWriteContext()).reason;
    const sentence = reason.indexOf(URL_FORM);
    const waiverOffer = reason.indexOf("waive it explicitly");
    const waiverCommand = reason.indexOf(WAIVER_COMMAND);
    assert.ok(sentence >= 0, `reason lacks the URL form sentence:\n${reason}`);
    assert.ok(waiverOffer > sentence, `waiver offer at ${waiverOffer} precedes the sentence at ${sentence}`);
    assert.ok(waiverCommand > sentence, `waiver command at ${waiverCommand} precedes the sentence at ${sentence}`);
  });

  it("keeps the waiver line as it is", () => {
    const lines = checkTicketsUpdated(undeclaredWriteContext()).reason.split("\n");
    assert.ok(
      lines.some((line) => line.endsWith(`declare <your declaration> ${WAIVER_COMMAND}`)),
      `no unchanged waiver line in:\n${lines.join("\n")}`,
    );
  });

  it("passes without the sentence when every declared ticket is waived", () => {
    const ctx = undeclaredWriteContext();
    ctx.summary.waivers = { "o/r#61": "nothing to say" };
    const result = checkTicketsUpdated(ctx);
    assert.equal(result.verdict, "pass");
    assert.equal(result.reason, undefined);
  });
});

describe("SkillDocNamesTheUrlForm", () => {
  it("says, where it describes check 4, that a create counts when it prints its URL", () => {
    const doc = fs.readFileSync(SKILL_MD, "utf8");
    const start = doc.indexOf("**Every ticket the turn declared heard about it.**");
    assert.ok(start >= 0, `no check 4 paragraph in ${SKILL_MD}`);
    const end = doc.indexOf("\n\n", start);
    const paragraph = doc.slice(start, end);
    assert.match(paragraph, /create counts when it prints its URL/);
  });
});
