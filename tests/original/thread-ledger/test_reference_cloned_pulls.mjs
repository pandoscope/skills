// The refresh also asks the session's clones for open pull requests (skills#402).
//
// An open pull request that only advances a listed ticket was found only
// in a repository the refresh listed, one holding an open entry. Each
// refresh now also lists the open pull requests of every repository
// among the clones under `--repos` that the shortcode map knows, the
// waybill aside, with one list request per such clone. The fake gh of
// `reference_fixtures.mjs` answers and counts the forge requests.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { SKILL } from "./helpers.mjs";
import {
  appendRecords,
  ghCalls,
  git,
  issue,
  openTree,
  opened,
  pullFrom,
  references,
  sessionRoot,
  setReplies,
  transcriptOf,
  userTurn,
  work,
} from "./reference_fixtures.mjs";

const CODES = {
  sk: "pandoscope/skills",
  pando: "pandoscope/pandoscope",
  dm: "pandoscope/decision-memory",
  em: "pandoscope/evidence-memory",
  wb: "pandoscope/waybill",
};

const PANDO167 = "[pando#167](https://github.com/pandoscope/pandoscope/issues/167)";
const PR385 = "[sk!385](https://github.com/pandoscope/skills/pull/385)";

/** An empty git clone named `name` under the session's directory of clones. */
function addClone(s, name) {
  const clone = path.join(s.repos, name);
  fs.mkdirSync(clone, { recursive: true });
  git(clone, "init", "-q", "-b", "main");
}

/**
 * The ticket's example: a session whose one thread holds pando#167, so
 * the tree lists no open entry of pandoscope/skills, whose clone the
 * session holds. The first turn caches the ticket.
 *
 * @returns {{s: object, transcript: string}}
 */
function pandoSession() {
  const s = sessionRoot([opened("2026-12-10T09:00:00+00:00", { thread: "paragraph", ticket: "pandoscope/pandoscope#167" })], {
    codes: CODES,
    replies: { "repos/pandoscope/pandoscope/issues/167": issue(167, "The paragraph") },
  });
  const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Looked around.", "t1"));
  const first = references(s, transcript);
  assert.equal(first.status, 0, first.stderr);
  return { s, transcript };
}

/**
 * Run the command in a new turn, after the earlier run read the forge.
 *
 * @returns {{result: object, calls: string[]}} the output, and the API paths asked in this run
 */
function nextTurn(s, transcript, id) {
  const before = ghCalls(s).length;
  const next = Date.now();
  appendRecords(transcript, [
    userTurn(new Date(next).toISOString(), "Go on."),
    ...work(new Date(next + 1).toISOString(), "Looked again.", id),
  ]);
  const result = references(s, transcript);
  assert.equal(result.status, 0, result.stderr);
  return { result, calls: ghCalls(s).slice(before).map((args) => args[args.length - 1]) };
}

describe("ReferenceCache, open pull requests of the session's clones (skills#402)", () => {
  it("shows an open pull request of a cloned repository the tree lists nothing open in, under the ticket of another repository it advances", () => {
    const { s, transcript } = pandoSession();
    setReplies(s, {
      "repos/pandoscope/pandoscope/issues?*": [],
      "repos/pandoscope/skills/pulls?*": [pullFrom(385, "Bring the paragraph", "claude/pando167-paragraph", { body: "ADVANCES pandoscope/pandoscope#167" })],
    });
    const { result } = nextTurn(s, transcript, "t2");
    assert.equal(
      openTree(result),
      ["- paragraph", `  - OPEN: ${PANDO167} - The paragraph`, `    - ${PR385} (advances)`, ""].join("\n"),
    );
  });

  it("shows a pull request of a cloned repository in full under the ticket of another repository it closes", () => {
    const { s, transcript } = pandoSession();
    setReplies(s, {
      "repos/pandoscope/pandoscope/issues?*": [],
      "repos/pandoscope/skills/pulls?*": [pullFrom(385, "Bring the paragraph", "claude/pando167-paragraph", { body: "CLOSES pandoscope/pandoscope#167" })],
    });
    const { result } = nextTurn(s, transcript, "t2");
    assert.equal(
      openTree(result),
      ["- paragraph", `  - OPEN: ${PANDO167} - The paragraph`, `    - OPEN: ${PR385} - Bring the paragraph`, ""].join("\n"),
    );
  });

  it("leaves out an open pull request of a cloned repository that names no listed ticket", () => {
    const { s, transcript } = pandoSession();
    setReplies(s, {
      "repos/pandoscope/pandoscope/issues?*": [],
      "repos/pandoscope/skills/pulls?*": [pullFrom(386, "Something else", "claude/sk99-else", { body: "ADVANCES #99" })],
    });
    const { result } = nextTurn(s, transcript, "t2");
    assert.equal(openTree(result), ["- paragraph", `  - OPEN: ${PANDO167} - The paragraph`, ""].join("\n"));
  });

  it("adds one list request per cloned repository the shortcode map knows, the waybill aside, and asks no repository it has not cloned", () => {
    const { s, transcript } = pandoSession();
    addClone(s, "decision-memory");
    addClone(s, "scratch");
    addClone(s, "waybill");
    setReplies(s, {
      "repos/pandoscope/pandoscope/issues?*": [],
      "repos/pandoscope/skills/pulls?*": [],
      "repos/pandoscope/decision-memory/pulls?*": [],
    });
    const { calls } = nextTurn(s, transcript, "t2");
    assert.deepEqual(calls.map((target) => target.replace(/\?.*$/, "")).sort(), [
      // What the refresh asked before skills#402: the repository with an open entry.
      "repos/pandoscope/pandoscope/issues",
      // What it adds: one list per cloned repository the shortcode map knows.
      "repos/pandoscope/decision-memory/pulls",
      "repos/pandoscope/skills/pulls",
    ].sort());
    for (const target of calls.filter((call) => call.includes("/pulls?"))) {
      const query = new URLSearchParams(target.slice(target.indexOf("?") + 1));
      assert.equal(query.get("state"), "open", target);
      assert.equal(query.get("per_page"), "100", target);
    }
    assert.ok(!calls.some((target) => target.includes("evidence-memory")), `asked a repository the session has not cloned: ${calls}`);
    assert.ok(!calls.some((target) => target.includes("waybill")), `asked the waybill: ${calls}`);
  });

  it("asks the clones once per refresh, so a second run in the same turn adds no read", () => {
    const { s, transcript } = pandoSession();
    setReplies(s, {
      "repos/pandoscope/pandoscope/issues?*": [],
      "repos/pandoscope/skills/pulls?*": [pullFrom(385, "Bring the paragraph", "claude/pando167-paragraph", { body: "ADVANCES pandoscope/pandoscope#167" })],
    });
    nextTurn(s, transcript, "t2");
    const before = ghCalls(s).length;
    const again = references(s, transcript);
    assert.equal(again.status, 0, again.stderr);
    assert.deepEqual(ghCalls(s).slice(before), []);
    assert.match(openTree(again), /- \[sk!385\]\([^)]+\) \(advances\)/);
  });

  it("asks no clone when the refresh asks nothing, as in the turn that first read the ticket", () => {
    const s = sessionRoot([opened("2026-12-10T09:00:00+00:00", { thread: "paragraph", ticket: "pandoscope/pandoscope#167" })], {
      codes: CODES,
      replies: { "repos/pandoscope/pandoscope/issues/167": issue(167, "The paragraph") },
    });
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Looked around.", "t1"));
    const first = references(s, transcript);
    assert.equal(first.status, 0, first.stderr);
    assert.deepEqual(
      ghCalls(s).map((args) => args[args.length - 1]),
      ["repos/pandoscope/pandoscope/issues/167"],
    );
  });

  it("reads a further page of a clone's open pull requests only when the first holds a hundred", () => {
    const { s, transcript } = pandoSession();
    const full = Array.from({ length: 100 }, (_, i) => pullFrom(1000 + i, `Other ${i}`, `claude/other-${i}`));
    setReplies(s, {
      "repos/pandoscope/pandoscope/issues?*": [],
      "repos/pandoscope/skills/pulls?state=open&per_page=100&page=1": full,
      "repos/pandoscope/skills/pulls?state=open&per_page=100&page=2": [
        pullFrom(385, "Bring the paragraph", "claude/pando167-paragraph", { body: "ADVANCES pandoscope/pandoscope#167" }),
      ],
    });
    const { result, calls } = nextTurn(s, transcript, "t2");
    assert.equal(calls.filter((target) => target.startsWith("repos/pandoscope/skills/pulls?")).length, 2, `requests: ${calls}`);
    assert.match(openTree(result), /- \[sk!385\]\([^)]+\) \(advances\)/);
  });
});

describe("SKILL.md on the clones the refresh asks (skills#402)", () => {
  const text = fs.readFileSync(path.join(SKILL, "SKILL.md"), "utf8");
  const start = text.indexOf("**The reply ends with the turn's reference list.**");
  const section = text.slice(start, text.indexOf("The shortcodes are defined once", start)).replace(/\s+/g, " ");
  const sentences = section.split(/(?<=\.)\s/);

  it("states the forge reads the refresh adds for the session's clones", () => {
    assert.ok(start >= 0, "SKILL.md lost the paragraph on the reference list");
    assert.ok(
      sentences.some(
        (sentence) =>
          /clones/.test(sentence) &&
          /shortcode map/.test(sentence) &&
          /open pull requests/.test(sentence) &&
          /one list request per/.test(sentence),
      ),
      `no sentence states the reads the refresh adds per clone:\n${section}`,
    );
  });

  it("says in one sentence that a pull request in a repository the session has not cloned stays unlisted", () => {
    assert.ok(
      sentences.some((sentence) => /not cloned/.test(sentence) && /unlisted/.test(sentence)),
      `no sentence says what happens in a repository the session has not cloned:\n${section}`,
    );
  });

  it("names the waybill's clone as left out of that list, and why (skills#416)", () => {
    assert.ok(
      sentences.some(
        (sentence) =>
          /waybill's clone/.test(sentence) &&
          /not asked/.test(sentence) &&
          /open pull requests/.test(sentence) &&
          /orders/.test(sentence) &&
          /own means/.test(sentence),
      ),
      `no sentence says the refresh does not ask the waybill's clone, and why:\n${section}`,
    );
  });
});
