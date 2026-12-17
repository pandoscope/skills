// A bare «#n» or «!n» (skills#411): the resolver decides its repository.

export const CASES = [
  { text: "and #50", tokens: [{ text: "#50", kind: "bare", n: 50, sigil: "#" }] },
  { text: "and !12", tokens: [{ text: "!12", kind: "bare", n: 12, sigil: "!" }] },
  { text: "a#5 and &#39;", tokens: [] },
];
