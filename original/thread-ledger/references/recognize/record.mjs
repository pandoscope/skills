// The record of what earlier replies named (skills#411).
//
// A reply of the session's earlier turns has named an item when it
// qualifies the item's number with a repository, or when the session's
// reference cache holds the item as found. An item of a repository
// outside the shortcode map counts too. A miss in the cache never
// counts. A guess never counts. Built once per reply check.
// Header contract: `../../ledger.mjs`.

import { GUESSES } from "./resolve.mjs";

/** The kinds that qualify a number with a repository. */
const QUALIFYING = new Set(["ticket", "comment", "full", "shortcode", "repo-name", "branch"]);

/**
 * A record that holds nothing.
 *
 * `keys` holds each item named, as `owner/repo#n`, the one named most
 * recently last; `repos` holds the map's repositories, so the resolver
 * can tell an item outside the map.
 */
export function emptyRecord() {
  return { keys: new Set(), repos: new Set() };
}

/**
 * The repositories of the record's items numbered `n`, outside the map too.
 *
 * @param {{keys: Set<string>, repos: Set<string>}} record
 * @param {number} n
 * @returns {string[]} the one named most recently last
 */
export function numbered(record, n) {
  const suffix = `#${n}`;
  return [...record.keys].filter((key) => key.endsWith(suffix)).map((key) => key.slice(0, -suffix.length));
}

/**
 * The record with what one more earlier reply named.
 *
 * The record holds items outside the map as well (skills#411): for a
 * bare «#n», items numbered «n» in two repositories are two items, even
 * when one of them lies outside the map. Which of them a token may
 * resolve to, the resolver decides.
 *
 * A guess never counts as a reply's naming, so one guess does not
 * produce the next (skills#411); not even when the cache holds the
 * guessed item, which the list read because it listed the guess. An
 * item named again moves to the end, as the one named most recently.
 *
 * @param {{keys: Set<string>, repos: Set<string>}} record what the replies before it named
 * @param {object[]} resolved the reply's tokens, as `resolveSegment` returns them
 * @param {{refs: object}} cache the session's reference cache
 * @param {Set<string>} repos the map's repositories
 * @returns {{keys: Set<string>, repos: Set<string>}} a new record; `record` is unchanged
 */
export function withReply(record, resolved, cache, repos) {
  const keys = new Set(record.keys);
  for (const token of resolved) {
    if (GUESSES.has(token.rule)) continue;
    let key = null;
    let qualified = false;
    if (token.kind === "order") {
      key = token.subject;
      qualified = true;
    } else if (token.repo && token.n !== undefined) {
      key = `${token.repo}#${token.n}`;
      qualified = token.rule === "explicit" && QUALIFYING.has(token.kind);
    }
    if (!key) continue;
    const entry = cache.refs[key];
    if (entry?.missing) continue;
    if (!qualified && !entry) continue;
    keys.delete(key);
    keys.add(key);
  }
  return { keys, repos: new Set(repos) };
}
