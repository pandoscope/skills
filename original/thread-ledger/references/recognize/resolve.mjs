// The resolver: the repository of each token of one segment (skills#411).
//
// A pure function of the segment's tokens and the record of earlier
// replies. It applies the Spec's forms in order: an explicit
// repository, a name near the token, a single item that earlier replies
// named, none. Each token records the rule that resolved it.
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
  none: "none",
});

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
 *   one item numbered «n» that earlier replies named.
 * - `none`: anything else names no repository.
 *
 * @param {object[]} tokens the tokens of one segment, as `select` returns them
 * @param {{keys: Set<string>}} record what earlier replies named, as `recordOf` returns it
 * @returns {object[]} the reference tokens in order, each with `repo`
 *   (null under `none`) and `rule`; names and claimed text are left out
 */
export function resolveSegment(tokens, record) {
  const hints = tokens.filter((token) => token.hint);
  return tokens
    .filter((token) => REFERENCE_KINDS.has(token.kind))
    .map((token) => {
      if (EXPLICIT.has(token.kind)) return { ...token, rule: RULES.explicit };
      if (token.kind === "branch") return { ...token, rule: token.repo ? RULES.explicit : RULES.none };
      const name = nameNear(hints, token);
      if (token.kind === "bare") {
        if (name) return { ...token, repo: name, rule: RULES.nameNear };
        const items = numbered(record, token.n);
        if (items.length === 1) return { ...token, repo: items[0], rule: RULES.earlierSingle };
        return { ...token, repo: null, rule: RULES.none };
      }
      if (name && token.noun) {
        return { ...token, repo: name, sigil: token.noun === "pull" ? "!" : "#", rule: RULES.nounNameNear };
      }
      if (name && record.keys.has(`${name}#${token.n}`)) return { ...token, repo: name, sigil: "#", rule: RULES.earlierName };
      return { ...token, repo: null, rule: RULES.none };
    });
}
