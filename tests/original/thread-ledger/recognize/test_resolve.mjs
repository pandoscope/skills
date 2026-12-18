// The resolver's outcomes (skills#411): a reference that carries its
// repository, a continuation, an unresolved number.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { read } from "./env.mjs";

const SK = "pandoscope/skills";
const DM = "pandoscope/decision-memory";
const BASE = "https://github.com/pandoscope";

/** Each reference of `text` as `text repo outcome`, and its unresolved numbers. */
function outcomes(text) {
  const { references, unresolved } = read(text);
  return { references: references.map((ref) => `${ref.text} ${ref.repo} ${ref.outcome}`), unresolved };
}

const CASES = [
  {
    text: "decision-memory#12, #34 and #56",
    references: [`decision-memory#12 ${DM} carries`, `#34 ${DM} continuation`, `#56 ${DM} continuation`],
    unresolved: [],
  },
  { text: "sk#1 or #2", references: [`sk#1 ${SK} carries`, `#2 ${SK} continuation`], unresolved: [] },
  { text: "sk#1 & #2", references: [`sk#1 ${SK} carries`, `#2 ${SK} continuation`], unresolved: [] },
  { text: "sk#1/#2", references: [`sk#1 ${SK} carries`, `#2 ${SK} continuation`], unresolved: [] },
  { text: "sk#1 / !2", references: [`sk#1 ${SK} carries`, `!2 ${SK} continuation`], unresolved: [] },
  { text: "sk#1,#2", references: [`sk#1 ${SK} carries`, `#2 ${SK} continuation`], unresolved: [] },
  { text: "sk#1, and #2", references: [`sk#1 ${SK} carries`, `#2 ${SK} continuation`], unresolved: [] },
  { text: "sk#1, or #2", references: [`sk#1 ${SK} carries`, `#2 ${SK} continuation`], unresolved: [] },
  { text: "pandoscope/skills#1 and #2", references: [`pandoscope/skills#1 ${SK} carries`, `#2 ${SK} continuation`], unresolved: [] },
  {
    text: `[sk#1](${BASE}/skills/issues/1), #2`,
    references: [`${BASE}/skills/issues/1 ${SK} carries`, `#2 ${SK} continuation`],
    unresolved: [],
  },
  { text: "sk#1 #2", references: [`sk#1 ${SK} carries`], unresolved: ["#2"] },
  { text: "sk#1 and and #2", references: [`sk#1 ${SK} carries`], unresolved: ["#2"] },
  { text: "sk#1, then #2", references: [`sk#1 ${SK} carries`], unresolved: ["#2"] },
  { text: "sk#1 (#2)", references: [`sk#1 ${SK} carries`], unresolved: ["#2"] },
  { text: "#1 and #2", references: [], unresolved: ["#1", "#2"] },
  { text: "`sk#1`, #2", references: [`sk#1 ${SK} carries`], unresolved: ["#2"] },
  { text: "sk#1, `#2`", references: [`sk#1 ${SK} carries`], unresolved: [] },
  { text: "`sk#1, #2`", references: [], unresolved: [] },
  { text: "`sk#1` and `#2`", references: [`sk#1 ${SK} carries`], unresolved: [] },
  { text: "claude/sk411-x and #2", references: [`sk411 ${SK} carries`], unresolved: ["#2"] },
  { text: "abc1234, #2", references: [`abc1234 ${SK} carries`], unresolved: ["#2"] },
];

describe("Resolve", () => {
  for (const { text, references, unresolved } of CASES) {
    it(JSON.stringify(text), () => {
      assert.deepEqual(outcomes(text), { references, unresolved });
    });
  }
});
