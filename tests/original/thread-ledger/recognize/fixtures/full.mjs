// `owner/repo#n`, as before skills#411.

export const CASES = [
  {
    text: "pandoscope/skills#97 landed",
    tokens: [{ text: "pandoscope/skills#97", kind: "full", n: 97, sigil: "#", repo: "pandoscope/skills" }],
  },
  {
    text: "and Pandoscope/Skills!5",
    tokens: [{ text: "Pandoscope/Skills!5", kind: "full", n: 5, sigil: "!", repo: "pandoscope/skills" }],
  },
  { text: "see other/thing#3", tokens: [{ text: "other/thing#3", kind: "full", n: 3, sigil: "#", repo: "other/thing" }] },
  { text: "see pandoscope/skills without a number", tokens: [] },
];
