// Inline code that holds exactly one reference (skills#411).
// A span with any other count is claimed, so no later recognizer reads inside it.

const SK = "pandoscope/skills";

export const CASES = [
  {
    text: "see `sk#12` now",
    tokens: [{ text: "`sk#12`", kind: "shortcode", n: 12, sigil: "#", repo: SK }],
  },
  {
    text: "merge `evidence-memory#48`",
    tokens: [{ text: "`evidence-memory#48`", kind: "repo-name", n: 48, sigil: "#", repo: "pandoscope/evidence-memory" }],
  },
  {
    text: "branch `claude/sk411-implement-1b`",
    tokens: [{ text: "`claude/sk411-implement-1b`", kind: "branch", n: 411, sigil: "#", repo: SK }],
  },
  {
    text: "the `implement_build_opus_sk411_1b` order",
    tokens: [{ text: "`implement_build_opus_sk411_1b`", kind: "order", name: "implement_build_opus_sk411_1b", subject: "pandoscope/skills#411" }],
  },
  { text: "at `abc1234`", tokens: [{ text: "`abc1234`", kind: "commit", hash: "abc1234", repo: SK }] },
  { text: "and `#50`", tokens: [{ text: "`#50`", kind: "bare", n: 50, sigil: "#" }] },
  { text: "run `git log sk#12 sk#13`", tokens: [{ text: "`git log sk#12 sk#13`", kind: "code" }] },
  { text: "run `npm test`", tokens: [{ text: "`npm test`", kind: "code" }] },
  { text: "no code here: sk#12", tokens: [] },
];
