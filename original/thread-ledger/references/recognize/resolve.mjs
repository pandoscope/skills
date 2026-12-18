// The resolver: the outcome of each token of a reply (skills#411).
//
// A pure function of the reply's tokens and its text. It walks the
// tokens in the order of the text, and each token ends in one outcome:
// it carries its repository, it continues the resolved token before it,
// or it is unresolved. Nothing here reads sentences.
// Header contract: `../../ledger.mjs`.

import { REFERENCE_KINDS } from "./recognizers.mjs";

/** The outcomes, by name; each reference token carries one as `outcome`. */
export const OUTCOMES = Object.freeze({
  carries: "carries",
  continuation: "continuation",
  unresolved: "unresolved",
});

/**
 * The kinds a continuation may follow beside a link: `owner/repo#n`, a
 * shortcode reference and a repository name with a sigil. A
 * continuation may follow another continuation as well.
 */
const STARTS = new Set(["full", "shortcode", "repo-name"]);

/**
 * Exactly one separator, with or without whitespace around it: a comma,
 * "and", "or", "&", "/", a comma with "and", a comma with "or".
 * Whitespace alone is none.
 */
const SEPARATOR = /^\s*(?:,\s*and|,\s*or|,|and|or|&|\/)\s*$/;

/**
 * The text between `previous` and `token`. A markdown link's closing
 * bracket belongs to the link, so `[sk#5](…), #6` holds one comma.
 */
function gap(text, previous, token) {
  const between = text.slice(previous.end, token.start);
  const linked = previous.url && text[previous.start - 1] === "(" && between.startsWith(")");
  return linked ? between.slice(1) : between;
}

/** Whether `token`, a bare «#n» or «!n», directly follows `previous` across one separator. */
function continues(text, previous, token) {
  if (!previous?.repo || previous.outcome === OUTCOMES.unresolved) return false;
  const starts = previous.url || STARTS.has(previous.kind) || previous.outcome === OUTCOMES.continuation;
  if (!starts) return false;
  return SEPARATOR.test(gap(text, previous, token));
}

/** The outcome of each token of `tokens`, no code span among them, in order. */
function walk(tokens, text) {
  const out = [];
  let previous = null;
  for (const token of tokens) {
    if (!REFERENCE_KINDS.has(token.kind)) {
      previous = token;
      continue;
    }
    let decided;
    if (token.kind === "bare") {
      decided = continues(text, previous, token)
        ? { ...token, repo: previous.repo, outcome: OUTCOMES.continuation }
        : { ...token, repo: null, outcome: OUTCOMES.unresolved };
    } else if (token.kind === "order" || token.repo) {
      decided = { ...token, outcome: OUTCOMES.carries };
    } else {
      // A branch token without a code names nothing.
      decided = { ...token, outcome: OUTCOMES.unresolved };
    }
    out.push(decided);
    previous = decided;
  }
  return out;
}

/** How many references `tokens` hold: a branch name counts once, however many tickets it names. */
function countOf(tokens) {
  return new Set(tokens.map((token) => token.branch ?? token.start)).size;
}

/**
 * The references an inline code span stands for: each commit ID it
 * holds, and the one ticket or pull request reference it holds. A span
 * that holds several of them stands for none. A bare number in it that
 * continues nothing is quoted material.
 *
 * @param {{inner: object[]}} span a `code` token
 * @param {string} text the text the positions are in
 * @returns {object[]} the span's references, each with `inCode`
 */
function codeSpan(span, text) {
  const decided = walk(span.inner, text).filter((token) => token.outcome !== OUTCOMES.unresolved);
  const commits = decided.filter((token) => token.kind === "commit");
  const items = decided.filter((token) => token.kind !== "commit");
  const held = countOf(items) === 1 ? items : [];
  return [...held, ...commits].map((token) => ({ ...token, inCode: true }));
}

/**
 * Decide the outcome of each token of a reply.
 *
 * - `carries`: the token carries its repository (a link, `owner/repo#n`,
 *   a shortcode or repository name with a sigil, a commit, a branch
 *   token with a code), or is an order.
 * - `continuation`: a bare «#n» or «!n» that directly follows a token
 *   of the first four forms, or another continuation, across exactly
 *   one separator. It takes that token's repository and keeps its own
 *   sigil. A backtick ends a run, so no continuation crosses the edge
 *   of inline code.
 * - `unresolved`: any other bare «#n» or «!n», and a branch token
 *   without a code.
 *
 * Inline code stands for each commit ID it holds, and for the one
 * ticket or pull request reference it holds; a span that holds several
 * stands for none of them. A bare number inside it is quoted material
 * and no unresolved number.
 *
 * @param {object[]} tokens the reply's tokens, as `select` returns them
 * @param {string} text the text `select` read, as `prepare` returns it
 * @returns {{references: object[], unresolved: object[]}} the resolved
 *   references in the order of the text, each with `repo` and `outcome`,
 *   those inside inline code with `inCode`; and the bare numbers
 *   outside code that resolve to nothing, in the order of the text
 */
export function resolve(tokens, text) {
  // A code span is claimed text to the walk, so a run of continuations ends at it.
  const decided = walk(tokens, text);
  const inCode = tokens.filter((token) => token.kind === "code").flatMap((span) => codeSpan(span, text));
  const references = [...decided.filter((token) => token.outcome !== OUTCOMES.unresolved), ...inCode];
  const unresolved = decided.filter((token) => token.outcome === OUTCOMES.unresolved && token.kind === "bare");
  return {
    references: references.sort((a, b) => a.start - b.start || a.end - b.end),
    unresolved,
  };
}
