// A number without a sigil after one of the nouns pull request, PR, ticket or issue (skills#411).

export const CASES = [
  {
    text: "Open decision-memory PRs are 12, 34, 56.",
    tokens: [
      { text: "12", kind: "number", n: 12, noun: "pull" },
      { text: "34", kind: "number", n: 34, noun: "pull" },
      { text: "56", kind: "number", n: 56, noun: "pull" },
    ],
  },
  {
    text: "pull requests 12 and 34",
    tokens: [
      { text: "12", kind: "number", n: 12, noun: "pull" },
      { text: "34", kind: "number", n: 34, noun: "pull" },
    ],
  },
  { text: "ticket 411", tokens: [{ text: "411", kind: "number", n: 411, noun: "ticket" }] },
  {
    text: "issues: 7, 8",
    tokens: [
      { text: "7", kind: "number", n: 7, noun: "ticket" },
      { text: "8", kind: "number", n: 8, noun: "ticket" },
    ],
  },
  { text: "PR sk!12 changes 40 lines", tokens: [] },
  { text: "2 tickets remain", tokens: [] },
];
