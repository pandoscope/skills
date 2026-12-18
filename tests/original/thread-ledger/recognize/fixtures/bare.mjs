// A bare «#n» or «!n» (skills#411): the resolver decides its repository.

export const CASES = [
  { text: "and #50", tokens: [{ text: "#50", kind: "bare", n: 50, sigil: "#" }] },
  { text: "and !12", tokens: [{ text: "!12", kind: "bare", n: 12, sigil: "!" }] },
  { text: "a#5 and &#39;", tokens: [] },
  { text: "sk#5/#6", tokens: [{ text: "#6", kind: "bare", n: 6, sigil: "#" }] },
  { text: "sk#5&#6 and", tokens: [{ text: "#6", kind: "bare", n: 6, sigil: "#" }] },
  { text: "PR 12 and issue 34", tokens: [] },
];
