// Precedence across forms (skills#411).
//
// Where two recognizers match overlapping text, the one earlier in the
// registry wins, so each piece of text yields one token.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { prepare, select } from "../../../../original/thread-ledger/references/recognize/index.mjs";
import { testEnv } from "./env.mjs";

const CASES = [
  {
    text: "review and merge evidence-memory#48 and #50",
    kinds: [["repo-name", "evidence-memory#48"], ["bare", "#50"]],
  },
  { text: "sk#12", kinds: [["shortcode", "sk#12"]] },
  { text: "pandoscope/skills#97", kinds: [["full", "pandoscope/skills#97"]] },
  {
    text: "https://github.com/pandoscope/skills/issues/12",
    kinds: [["ticket", "https://github.com/pandoscope/skills/issues/12"]],
  },
  {
    text: "[sk#12](https://github.com/pandoscope/skills/issues/12)",
    kinds: [["ticket", "https://github.com/pandoscope/skills/issues/12"]],
  },
  { text: "run `git log sk#12 sk#13`", kinds: [["code", "`git log sk#12 sk#13`"]] },
  { text: "`sk#12` and sk", kinds: [["shortcode", "`sk#12`"], ["name", "sk"]] },
  { text: "implement_build_opus_sk411_1b", kinds: [["order", "implement_build_opus_sk411_1b"]] },
  { text: "claude/sk411-implement-1b", kinds: [["branch", "sk411"]] },
  { text: "abc1234", kinds: [["commit", "abc1234"]] },
  { text: "PRs 12 and 34", kinds: [["number", "12"], ["number", "34"]] },
  { text: "decision-memory pull requests #12", kinds: [["name", "decision-memory"], ["bare", "#12"]] },
  { text: "```\nsk#12\n```", kinds: [] },
];

describe("Precedence", () => {
  for (const { text, kinds } of CASES) {
    it(JSON.stringify(text), () => {
      const prepared = prepare(text);
      const found = select(prepared, testEnv()).map((token) => [token.kind, prepared.slice(token.start, token.end)]);
      assert.deepEqual(found, kinds);
    });
  }

  it("returns the tokens in the order of the text", () => {
    const prepared = prepare("#5 then sk#6 then pandoscope/skills#7");
    const starts = select(prepared, testEnv()).map((token) => token.start);
    assert.deepEqual(starts, [...starts].sort((a, b) => a - b));
  });
});
