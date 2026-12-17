// A branch of the pattern `claude/«code»«n»-«desc»` (skills#411): each «code»«n» token names a ticket.

export const CASES = [
  {
    text: "pushed claude/sk411-implement-1b",
    tokens: [{ text: "sk411", kind: "branch", n: 411, sigil: "#", repo: "pandoscope/skills" }],
  },
  {
    text: "on claude/sk12-dm34-fix-it",
    tokens: [
      { text: "sk12", kind: "branch", n: 12, sigil: "#", repo: "pandoscope/skills" },
      { text: "dm34", kind: "branch", n: 34, sigil: "#", repo: "pandoscope/decision-memory" },
    ],
  },
  { text: "on claude/42-fix-auth", tokens: [{ text: "42", kind: "branch", n: 42, sigil: "#", repo: null }] },
  { text: "on claude/xx12-fix", tokens: [{ text: "xx12", kind: "branch", n: 12, sigil: "#", repo: null }] },
  { text: "on claude/charming-meitner-cankef", tokens: [] },
  { text: "on origin/sk12-fix", tokens: [] },
];
