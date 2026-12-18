// The resolver: the repository of each token of one segment (skills#411).
//
// A pure function of the segment's tokens, the names of the reply and
// the record of earlier replies. It applies the Spec's forms in order:
// an explicit repository, a name near the token, a single item that
// earlier replies named, a guess, none. Each token records the rule
// that resolved it.
// Header contract: `../../ledger.mjs`.

import { REFERENCE_KINDS } from "./recognizers.mjs";
import { numbered } from "./record.mjs";

/** The rules, by name; a resolved token carries one as `rule`. */
export const RULES = Object.freeze({
  explicit: "explicit",
  nameNear: "name-near",
  nounNameNear: "noun-name-near",
  earlierName: "earlier-name",
  earlierSingle: "earlier-single",
  guessReply: "guess-reply-name",
  guessQuoted: "guess-quoted-name",
  guessEarlier: "guess-earlier",
  none: "none",
});

/** The rules of a guess, which the list marks and the prose check passes (skills#411). */
export const GUESSES = new Set([RULES.guessReply, RULES.guessQuoted, RULES.guessEarlier]);

/** The kinds whose recognizer found their repository, or which need none. */
const EXPLICIT = new Set(["ticket", "comment", "commit", "full", "shortcode", "repo-name", "order"]);

/**
 * The name near `token`: of the hints of the segment, the last one
 * before it, else the first one after it.
 *
 * @returns {string|null} a repository of the map
 */
function nameNear(hints, token) {
  const before = hints.filter((hint) => hint.end <= token.start);
  if (before.length) return before[before.length - 1].hint;
  return hints.find((hint) => hint.start >= token.end)?.hint ?? null;
}

/** The shortcode that inline code `span` holds alone, as a list of zero or one name token. */
function aloneShortcode(span) {
  const [only, ...rest] = span.inner;
  const alone = only?.kind === "name" && only.shortcode && rest.length === 0 && only.start === span.start + 1 && only.end === span.end - 1;
  return alone ? [only] : [];
}

/**
 * The repository names inside inline code or a link label of a segment,
 * a shortcode alone in inline code, and the repository of each link of
 * it, inside inline code too: the second candidate of a guess.
 *
 * DECISION:SCOPE — the Spec's second candidate names "a repository name
 * inside inline code, a shortcode alone in inline code, or a link's
 * repository" (skills#411): a shortcode with other text in inline code,
 * or in a link label, is no candidate. A repository name is written as
 * the last part of a repository of the map or as its `owner/repo`, alone
 * or with a sigil.
 *
 * @param {object[]} tokens the tokens of one segment
 * @returns {{start: number, end: number, hint: string}[]} in the order of the text
 */
function quotedNames(tokens) {
  const quoted = tokens
    .filter((token) => token.kind === "code" || token.kind === "label")
    .flatMap((token) => token.inner)
    .filter((token) => token.hint && (token.url || token.kind === "full" || token.kind === "repo-name" || (token.kind === "name" && !token.shortcode)));
  const shortcodes = tokens.filter((token) => token.kind === "code").flatMap(aloneShortcode);
  const links = tokens.filter((token) => token.hint && token.url);
  return [...quoted, ...shortcodes, ...links].sort((a, b) => a.start - b.start);
}

/**
 * A guess for a token that fits none of the Spec's forms (skills#411),
 * from the candidates in the Spec's order.
 *
 * @param {object} token a bare «#n» or «!n», or a number after a noun
 * @param {{start: number, end: number, hint: string}[]} replyNames the
 *   shortcodes and repository names in plain text of the whole reply,
 *   no link among them
 * @param {{start: number, end: number, hint: string}[]} quoted the
 *   repository names inside inline code or a link label of the segment
 * @param {{keys: Set<string>}} record what earlier replies named
 * @returns {{repo: string, rule: string}|null} the guessed repository
 *   and the candidate's rule; null when no candidate exists
 */
function guess(token, replyNames, quoted, record) {
  const before = replyNames.filter((name) => name.end <= token.start);
  if (before.length) return { repo: before[before.length - 1].hint, rule: RULES.guessReply };
  const inQuote = nameNear(quoted, token);
  if (inQuote) return { repo: inQuote, rule: RULES.guessQuoted };
  // DECISION:SCOPE — the third candidate may lie outside the map: the
  // record holds items outside it, and the Spec bounds no guess through
  // this candidate to the map (skills#411).
  const items = numbered(record, token.n);
  if (items.length) return { repo: items[items.length - 1], rule: RULES.guessEarlier };
  return null;
}

/** The token with its guess, when it may take one and a candidate exists. */
function guessed(token, replyNames, quoted, record) {
  if (token.rule !== RULES.none || !(token.kind === "bare" || (token.kind === "number" && token.noun))) return token;
  const found = guess(token, replyNames, quoted, record);
  if (!found) return token;
  const sigil = token.kind === "bare" ? token.sigil : token.noun === "pull" ? "!" : "#";
  return { ...token, repo: found.repo, sigil, rule: found.rule };
}

/** Each reference token of `tokens` with its repository, as `resolveSegment` documents. */
function resolveAll(tokens, hints, record) {
  return tokens
    .filter((token) => REFERENCE_KINDS.has(token.kind))
    .map((token) => {
      if (EXPLICIT.has(token.kind)) return { ...token, rule: RULES.explicit };
      if (token.kind === "branch") return { ...token, rule: token.repo ? RULES.explicit : RULES.none };
      const name = nameNear(hints, token);
      if (token.kind === "bare") {
        if (name) return { ...token, repo: name, rule: RULES.nameNear };
        // DECISION:SCOPE — the one item earlier replies named outside the
        // map is no single item named: a token without an explicit
        // repository resolves outside the map only through a guess (skills#411).
        const items = numbered(record, token.n);
        if (items.length === 1 && record.repos.has(items[0])) return { ...token, repo: items[0], rule: RULES.earlierSingle };
        return { ...token, repo: null, rule: RULES.none };
      }
      if (name && token.noun) {
        return { ...token, repo: name, sigil: token.noun === "pull" ? "!" : "#", rule: RULES.nounNameNear };
      }
      if (name && record.keys.has(`${name}#${token.n}`)) return { ...token, repo: name, sigil: "#", rule: RULES.earlierName };
      return { ...token, repo: null, rule: RULES.none };
    });
}

/** How many references `tokens` hold: a branch name counts once, however many tickets it names. */
function countOf(tokens) {
  return new Set(tokens.map((token) => token.branch ?? token.start)).size;
}

/**
 * What an inline code span stands for: each commit ID it holds, the one
 * ticket or pull request reference it holds, the names it holds when it
 * holds no reference, or nothing.
 *
 * Each commit ID is a reference however many the span holds, and none
 * counts toward the one ticket or pull request reference (skills#411):
 * `sk!12 onto abc1234` stands for sk!12 and for the commit.
 *
 * Its tokens resolve with the names of the segment outside every span
 * and the names inside it. A number without sigil and noun that
 * resolves to no repository fits none of the Spec's forms and is no
 * reference, so `sk#411 step 2` and `#19 step 2` hold one. A span
 * whose only reference names no repository stands for it unresolved,
 * as a bare `#50` does outside code. A span that holds a
 * repository name and no reference, as `decision-memory` does, gives no
 * name to the numbers near it; a guess may take the name.
 *
 * @returns {{refs: object[], hints: object[]}} the span's references:
 *   its commits where they stand, and its ticket or pull request
 *   reference spanning the span, left out when it holds none or more
 *   than one; and the name its one reference gives the numbers near it
 */
function codeSpan(span, outerHints, record) {
  const hints = [...outerHints, ...span.inner.filter((token) => token.hint)].sort((a, b) => a.start - b.start);
  const resolved = resolveAll(span.inner, hints, record);
  // A repository name or a shortcode alone in inline code is no name near
  // a number, only a guess's candidate (skills#411): `quotedNames` reads it.
  if (resolved.length === 0) return { refs: [], hints: [] };
  const commits = resolved.filter((token) => token.kind === "commit");
  // A number no form catches counts toward no reference (skills#411).
  const items = resolved.filter((token) => token.kind !== "commit" && !(token.kind === "number" && !token.noun && token.rule === RULES.none));
  const named = items.filter((token) => token.rule !== RULES.none);
  const held = countOf(named) === 1 ? named : named.length === 0 && countOf(items) === 1 ? items : [];
  const refs = held.map((token) => ({ ...token, start: span.start, end: span.end }));
  // A link is the span's one reference, and its repository only a
  // guess's second candidate, as outside code (skills#411): `quotedNames` reads it.
  return { refs: [...refs, ...commits], hints: refs.filter((token) => token.hint && !token.url) };
}

/**
 * Decide the repository of each reference token of one segment.
 *
 * - `explicit`: the token carries its repository (a link, `owner/repo#n`,
 *   a shortcode or repository name with a sigil, a commit, a branch
 *   token with a code), or is an order.
 * - `name-near`: a bare «#n» or «!n» takes the name near it.
 * - `noun-name-near`: a number after a noun takes the name near it; a
 *   pull request noun gives it the sigil «!».
 * - `earlier-name`: a number without a noun takes the name near it when
 *   an earlier reply named that repository's item «n».
 * - `earlier-single`: a bare «#n» or «!n» with no name near it takes the
 *   one item numbered «n» that earlier replies named, when that item's
 *   repository is in the map.
 * - a guess: a bare «#n» or «!n», or a number after a noun, that fits
 *   none of the forms above takes the first candidate that exists:
 *   `guess-reply-name`, the shortcode or repository name in plain text
 *   last before it in the reply; `guess-quoted-name`, a repository name
 *   inside inline code or a link label of the segment, a shortcode alone
 *   in inline code there, or a link's repository there, chosen as a name
 *   near it is; `guess-earlier`, the item that earlier replies named
 *   most recently with its number, outside the map too.
 * - `none`: anything else names no repository.
 *
 * Inside inline code no token guesses: a guess is none of the forms
 * that make the span hold one reference. A span that stands for one
 * reference naming no repository guesses as that reference.
 *
 * Inline code stands for each commit ID it holds, and for the one ticket
 * or pull request reference it holds, and then serves as its name unless
 * that reference is a link, whose repository stays a guess's candidate; a
 * span that holds no reference serves as no name, and its repository
 * names, or the shortcode it holds alone, stay a guess's candidates; a span that holds more than one
 * ticket or pull request reference stands for none of them.
 *
 * @param {object[]} tokens the tokens of one segment, as `select` returns
 *   them, with the reply's link labels as `label` tokens
 * @param {{keys: Set<string>, repos: Set<string>}} record what earlier replies named, as `recordOf` returns it
 * @param {{start: number, end: number, hint: string}[]} [replyNames] the
 *   tokens with a `hint` in plain text of the whole reply, in order, no
 *   link among them
 * @returns {object[]} the reference tokens in order, each with `repo`
 *   (null under `none`) and `rule`; names and claimed text are left out
 */
export function resolveSegment(tokens, record, replyNames = []) {
  // A link's repository is no name near a number, only a guess's second
  // candidate (skills#411): `quotedNames` reads it.
  const outerHints = tokens.filter((token) => token.hint && !token.url);
  const spans = tokens.filter((token) => token.kind === "code").map((span) => codeSpan(span, outerHints, record));
  const hints = [...outerHints, ...spans.flatMap((span) => span.hints)].sort((a, b) => a.start - b.start);
  const quoted = quotedNames(tokens);
  const refs = [...resolveAll(tokens, hints, record), ...spans.flatMap((span) => span.refs)].map((token) =>
    guessed(token, replyNames, quoted, record),
  );
  return refs.sort((a, b) => a.start - b.start || a.end - b.end);
}
