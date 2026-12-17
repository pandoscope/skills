// Sentences: where a name near a number stops serving it (skills#411).
//
// A sentence ends at a period, question mark or exclamation mark, also
// when a closing parenthesis, an emphasis marker or a closing quote
// follows it. A name in an earlier sentence serves a number only as a guess.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { project, testEnv } from "./env.mjs";
import { RULES, emptyRecord, prepare, readReferences } from "../../../../original/thread-ledger/references/recognize/index.mjs";

const DM = "pandoscope/decision-memory";

/** The references of `text`, each as a table row. */
function read(text) {
  const prepared = prepare(text);
  return readReferences(text, testEnv(), emptyRecord()).map((token) => {
    const row = project(prepared, token);
    return { text: row.text, repo: row.repo ?? null, n: row.n, sigil: row.sigil, rule: row.rule };
  });
}

const CASES = [
  {
    name: "a sentence ends at its period though a closing parenthesis follows it (finding 2 of sk413_8)",
    text: "Read the dm notes (all of them.) Then #13 is next.",
    refs: [{ text: "#13", repo: DM, n: 13, sigil: "#", rule: RULES.guessReply }],
  },
  {
    name: "a sentence ends at its period though an emphasis marker follows it (finding 2 of sk413_8)",
    text: "**Read the dm notes.** Then #13 is next.",
    refs: [{ text: "#13", repo: DM, n: 13, sigil: "#", rule: RULES.guessReply }],
  },
  {
    name: "a sentence ends at its period though an underscore emphasis marker follows it (finding 2 of sk413_8)",
    text: "_Read the dm notes._ Then #13 is next.",
    refs: [{ text: "#13", repo: DM, n: 13, sigil: "#", rule: RULES.guessReply }],
  },
  {
    name: "a sentence ends at its period though a closing quote follows it (finding 2 of sk413_8)",
    text: "He said \"read the dm notes.\" Then #13 is next.",
    refs: [{ text: "#13", repo: DM, n: 13, sigil: "#", rule: RULES.guessReply }],
  },
  {
    name: "a sentence ends at its period though a closing curly quote follows it (finding 2 of sk413_8)",
    text: "He said “read the dm notes.” Then #13 is next.",
    refs: [{ text: "#13", repo: DM, n: 13, sigil: "#", rule: RULES.guessReply }],
  },
];

describe("SentenceEnds", () => {
  for (const { name, text, refs } of CASES) {
    it(name, () => {
      assert.deepEqual(read(text), refs);
    });
  }

  it("still ends no sentence at the dot of an abbreviation before a closing parenthesis", () => {
    assert.deepEqual(read("Several dm PRs (e.g.) #12 are open."), [
      { text: "#12", repo: DM, n: 12, sigil: "#", rule: RULES.nameNear },
    ]);
  });
});
