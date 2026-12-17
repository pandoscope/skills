// A shortcode reference, as before skills#411.

export const CASES = [
  {
    text: "sk#12 and sk!40",
    tokens: [
      { text: "sk#12", kind: "shortcode", n: 12, sigil: "#", repo: "pandoscope/skills" },
      { text: "sk!40", kind: "shortcode", n: 40, sigil: "!", repo: "pandoscope/skills" },
    ],
  },
  { text: "pando#58", tokens: [{ text: "pando#58", kind: "shortcode", n: 58, sigil: "#", repo: "pandoscope/pandoscope" }] },
  { text: "xyz#4 is no shortcode", tokens: [] },
  { text: "pandoscope/sk#4 is no shortcode reference", tokens: [] },
];
