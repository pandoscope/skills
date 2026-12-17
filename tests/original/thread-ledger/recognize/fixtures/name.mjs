// A shortcode or repository name on its own, as the resolver's hint (skills#411).

export const CASES = [
  {
    text: "decision-memory pull requests",
    tokens: [{ text: "decision-memory", kind: "name", repo: "pandoscope/decision-memory" }],
  },
  {
    text: "the sk repository and pandoscope/skills",
    tokens: [
      { text: "sk", kind: "name", repo: "pandoscope/skills" },
      { text: "pandoscope/skills", kind: "name", repo: "pandoscope/skills" },
    ],
  },
  { text: "Evidence-Memory", tokens: [{ text: "Evidence-Memory", kind: "name", repo: "pandoscope/evidence-memory" }] },
  { text: "sk#12", tokens: [] },
  { text: "risky and skilled", tokens: [] },
];
