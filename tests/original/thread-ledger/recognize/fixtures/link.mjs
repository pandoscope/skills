// A link to a ticket, pull request, comment or commit, as before skills#411.

const SK = "pandoscope/skills";

export const CASES = [
  {
    text: "see https://github.com/pandoscope/skills/issues/12 now",
    tokens: [{ text: "https://github.com/pandoscope/skills/issues/12", kind: "ticket", n: 12, sigil: "#", repo: SK }],
  },
  {
    text: "merged https://github.com/pandoscope/skills/pull/40.",
    tokens: [{ text: "https://github.com/pandoscope/skills/pull/40", kind: "ticket", n: 40, sigil: "!", repo: SK }],
  },
  {
    text: "at https://github.com/pandoscope/skills/issues/12#issuecomment-555",
    tokens: [
      { text: "https://github.com/pandoscope/skills/issues/12#issuecomment-555", kind: "comment", n: 12, sigil: "#", repo: SK },
    ],
  },
  {
    text: "in https://github.com/pandoscope/skills/commit/abc1234",
    tokens: [{ text: "https://github.com/pandoscope/skills/commit/abc1234", kind: "commit", hash: "abc1234", repo: SK }],
  },
  {
    text: "of https://github.com/other/thing/issues/3",
    tokens: [{ text: "https://github.com/other/thing/issues/3", kind: "ticket", n: 3, sigil: "#", repo: "other/thing" }],
  },
  { text: "read https://example.org/docs/12", tokens: [{ text: "https://example.org/docs/12", kind: "url" }] },
];
