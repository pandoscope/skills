// Inline code (skills#411): the span is claimed whole, so no later
// recognizer reads inside it, and carries the tokens it holds. Whether
// it holds exactly one reference is the resolver's to decide.

const SK = "pandoscope/skills";

export const CASES = [
  {
    text: "see `sk#12` now",
    tokens: [{ text: "`sk#12`", kind: "code", inner: [{ text: "sk#12", kind: "shortcode", n: 12, sigil: "#", repo: SK }] }],
  },
  {
    text: "merge `evidence-memory#48`",
    tokens: [
      {
        text: "`evidence-memory#48`",
        kind: "code",
        inner: [{ text: "evidence-memory#48", kind: "repo-name", n: 48, sigil: "#", repo: "pandoscope/evidence-memory" }],
      },
    ],
  },
  {
    text: "branch `claude/sk411-implement-1b`",
    tokens: [{ text: "`claude/sk411-implement-1b`", kind: "code", inner: [{ text: "sk411", kind: "branch", n: 411, sigil: "#", repo: SK }] }],
  },
  {
    text: "the `implement_build_opus_sk411_1b` order",
    tokens: [
      {
        text: "`implement_build_opus_sk411_1b`",
        kind: "code",
        inner: [{ text: "implement_build_opus_sk411_1b", kind: "order", name: "implement_build_opus_sk411_1b", subject: "pandoscope/skills#411" }],
      },
    ],
  },
  { text: "at `abc1234`", tokens: [{ text: "`abc1234`", kind: "code", inner: [{ text: "abc1234", kind: "commit", hash: "abc1234", repo: SK }] }] },
  { text: "and `#50`", tokens: [{ text: "`#50`", kind: "code", inner: [{ text: "#50", kind: "bare", n: 50, sigil: "#" }] }] },
  {
    text: "run `git log sk#12 sk#13`",
    tokens: [
      {
        text: "`git log sk#12 sk#13`",
        kind: "code",
        inner: [
          { text: "sk#12", kind: "shortcode", n: 12, sigil: "#", repo: SK },
          { text: "sk#13", kind: "shortcode", n: 13, sigil: "#", repo: SK },
        ],
      },
    ],
  },
  { text: "run `npm test`", tokens: [{ text: "`npm test`", kind: "code", inner: [] }] },
  { text: "no code here: sk#12", tokens: [] },
];
