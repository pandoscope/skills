// The ticket-write check asks the forge (skills#377).
//
// Check 4 takes the tickets the turn declared and asks the forge
// whether the session's account wrote to each since the turn began.
// Unit tests over `checkTicketsUpdated` with a hand-built context whose
// `forge` answers from a stub; the whole-hook path stays in the katas
// (55, 57, 75, 76, 79, 80, 81).

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { checkTicketsUpdated } from "../../../original/thread-ledger/checks/declarations.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILL_MD = path.join(HERE, "../../../original/thread-ledger/SKILL.md");

const TURN_START = "2026-12-17T00:00:00.000Z";
const DURING = "2026-12-17T00:05:00Z";

const FORGE_SENTENCE =
  "The forge records none of these by pando-ramet since the turn began: " +
  "a create, a comment, a close, reopen, rename or label, or a pull " +
  "request that references the ticket.";

const WAIVER_COMMAND = '--no-update "<owner/repo#n> <why>"';

/**
 * A forge on which the session writes as pando-ramet, holding o/r#61,
 * created long ago, and o/r#62, which the account commented on during
 * the turn. Records the endpoints asked.
 */
function stubForge() {
  const answers = {
    user: { login: "pando-ramet" },
    "repos/o/r/issues/61": { number: 61, created_at: "2026-01-01T00:00:00Z", user: { login: "pando-ramet" } },
    "repos/o/r/issues/61/timeline?per_page=100&page=1": [],
    "repos/o/r/issues/62": { number: 62, created_at: "2026-01-01T00:00:00Z", user: { login: "pando-ramet" } },
    "repos/o/r/issues/62/timeline?per_page=100&page=1": [
      { event: "commented", created_at: DURING, actor: { login: "pando-ramet" } },
    ],
  };
  const asked = [];
  const forge = (endpoint) => {
    asked.push(endpoint);
    if (!Object.hasOwn(answers, endpoint)) throw new Error("gh: Not Found (HTTP 404)");
    return answers[endpoint];
  };
  return { forge, asked };
}

/** A forge that does not answer at all. */
function silentForge() {
  return () => {
    throw new Error("Command failed: gh api user\nerror connecting to api.github.com");
  };
}

/** The subset of the Stop hook's context that `checkTicketsUpdated` reads. */
function contextDeclaring(tickets, forge = stubForge().forge) {
  return {
    turnStart: new Date(TURN_START),
    summary: { tickets, waivers: {} },
    transcriptText: "",
    forge,
  };
}

describe("TicketWritesReadFromTheForge", () => {
  it("passes a ticket the account commented on during the turn", () => {
    const result = checkTicketsUpdated(contextDeclaring(["o/r#62"]));
    assert.equal(result.verdict, "pass");
    assert.equal(result.notice, undefined);
  });

  it("fails a ticket the forge records no write to, naming the account", () => {
    const result = checkTicketsUpdated(contextDeclaring(["o/r#61", "o/r#62"]));
    assert.equal(result.verdict, "fail");
    assert.match(result.detail, /o\/r#61/);
    assert.doesNotMatch(result.detail, /o\/r#62/);
    assert.ok(result.reason.includes(FORGE_SENTENCE), `reason lacks the forge sentence:\n${result.reason}`);
  });

  it("no longer tells the session to print the URL", () => {
    const reason = checkTicketsUpdated(contextDeclaring(["o/r#61"])).reason;
    assert.doesNotMatch(reason, /--jq \.html_url/);
  });

  it("puts the forge sentence before the waiver, and keeps the waiver line", () => {
    const reason = checkTicketsUpdated(contextDeclaring(["o/r#61"])).reason;
    const sentence = reason.indexOf(FORGE_SENTENCE);
    assert.ok(sentence >= 0, `reason lacks the forge sentence:\n${reason}`);
    assert.ok(reason.indexOf("waive it explicitly") > sentence);
    assert.ok(
      reason.split("\n").some((line) => line.endsWith(`declare <your declaration> ${WAIVER_COMMAND}`)),
      `no unchanged waiver line in:\n${reason}`,
    );
  });

  it("passes every waived ticket without asking the forge about it", () => {
    const { forge, asked } = stubForge();
    const ctx = contextDeclaring(["o/r#61"], forge);
    ctx.summary.waivers = { "o/r#61": "nothing to say" };
    const result = checkTicketsUpdated(ctx);
    assert.equal(result.verdict, "pass");
    assert.equal(result.reason, undefined);
    assert.deepEqual(asked, []);
  });

  it("does not read the transcript's writes", () => {
    const ctx = contextDeclaring(["o/r#61"]);
    ctx.transcriptText = JSON.stringify({
      type: "assistant",
      timestamp: DURING,
      message: {
        role: "assistant",
        content: [
          {
            type: "tool_use",
            id: "toolu_t",
            name: "Bash",
            input: { command: "gh api repos/o/r/issues/61/comments -f body=x" },
          },
        ],
      },
    });
    assert.equal(checkTicketsUpdated(ctx).verdict, "fail");
  });
});

describe("TicketWritesWhenTheForgeDoesNotAnswer", () => {
  it("passes, with one line naming the unverified tickets", () => {
    const result = checkTicketsUpdated(contextDeclaring(["o/r#61", "o/r#62"], silentForge()));
    assert.equal(result.verdict, "pass");
    assert.equal(
      result.notice,
      "The forge did not answer, so these declared tickets are unverified: " +
        "o/r#61, o/r#62 (error connecting to api.github.com).",
    );
    assert.doesNotMatch(result.notice, /\n/);
  });

  it("passes the tickets it verified and names only the unverified one", () => {
    const result = checkTicketsUpdated(contextDeclaring(["o/r#62", "o/r#63"]));
    assert.equal(result.verdict, "pass");
    assert.match(result.notice, /unverified: o\/r#63 \(gh: Not Found \(HTTP 404\)\)\.$/);
  });

  it("still fails a ticket it verified as unwritten", () => {
    const result = checkTicketsUpdated(contextDeclaring(["o/r#61", "o/r#63"]));
    assert.equal(result.verdict, "fail");
    assert.match(result.detail, /o\/r#61/);
  });
});

describe("SkillDocDescribesTheForgeRead", () => {
  const paragraph = () => {
    const doc = fs.readFileSync(SKILL_MD, "utf8");
    const start = doc.indexOf("**Every ticket the turn declared heard about it.**");
    assert.ok(start >= 0, `no check 4 paragraph in ${SKILL_MD}`);
    return doc.slice(start, doc.indexOf("\n\n", start));
  };

  it("says the check asks the forge", () => {
    assert.match(paragraph(), /asks the\s+forge/);
  });

  it("says a write by another session on the same account counts", () => {
    assert.match(paragraph(), /another\s+session/);
  });
});
