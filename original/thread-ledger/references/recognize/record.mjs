// The record of what earlier replies named (skills#411).
//
// A reply of the session's earlier turns has named an item when it
// qualifies the item's number with a repository, or when the session's
// reference cache holds the item as found. A miss in the cache never
// counts. Built once per reply check. Header contract: `../../ledger.mjs`.

/** The kinds that qualify a number with a repository. */
const QUALIFYING = new Set(["ticket", "comment", "full", "shortcode", "repo-name", "branch"]);

/** A record that holds nothing. */
export function emptyRecord() {
  return { keys: new Set() };
}

/**
 * The repositories of the record's items numbered `n`.
 *
 * @param {{keys: Set<string>}} record
 * @param {number} n
 * @returns {string[]}
 */
export function numbered(record, n) {
  const suffix = `#${n}`;
  return [...record.keys].filter((key) => key.endsWith(suffix)).map((key) => key.slice(0, -suffix.length));
}

/**
 * The record with what one more earlier reply named.
 *
 * DECISION:SCOPE — the record holds items of the map's repositories
 * only: a token without an explicit repository resolves through the
 * record, and must never resolve outside the map.
 *
 * @param {{keys: Set<string>}} record what the replies before it named
 * @param {object[]} resolved the reply's tokens, as `resolveSegment` returns them
 * @param {{refs: object}} cache the session's reference cache
 * @param {Set<string>} repos the map's repositories
 * @returns {{keys: Set<string>}} a new record; `record` is unchanged
 */
export function withReply(record, resolved, cache, repos) {
  const keys = new Set(record.keys);
  for (const token of resolved) {
    let key = null;
    let qualified = false;
    if (token.kind === "order") {
      key = token.subject;
      qualified = true;
    } else if (token.repo && token.n !== undefined) {
      key = `${token.repo}#${token.n}`;
      qualified = token.rule === "explicit" && QUALIFYING.has(token.kind);
    }
    if (!key || !repos.has(key.replace(/#\d+$/, ""))) continue;
    const entry = cache.refs[key];
    if (entry?.missing) continue;
    if (qualified || entry) keys.add(key);
  }
  return { keys };
}
