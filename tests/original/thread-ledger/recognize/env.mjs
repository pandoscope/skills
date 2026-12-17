// The shared environment of the recognizer suites (skills#411).
//
// A shortcode map, a commit reader that knows one commit, and one order
// with its subject, so every recognizer runs without a clone or a forge.

import { envOf, prepare, readReferences, recordOf } from "../../../../original/thread-ledger/references/recognize/index.mjs";

export const MAP = {
  repos: {
    sk: "pandoscope/skills",
    em: "pandoscope/evidence-memory",
    dm: "pandoscope/decision-memory",
    pando: "pandoscope/pandoscope",
    wb: "pandoscope/waybill",
    meta: "pandoscope/meta",
  },
};

/** The one commit the session's clones hold, and its full id. */
export const HASH = "abc1234";
export const FULL = `${HASH}${"f".repeat(33)}`;

/** The one order the waybill clone holds, and its subject. */
export const ORDER = "implement_build_opus_sk411_1b";
export const SUBJECT = "pandoscope/skills#411";

/** The commit reader of `commitOf`'s shape, over the one commit. */
export function commitOf(hash) {
  if (FULL.startsWith(hash)) return { fullName: "pandoscope/skills", full: FULL, clone: "skills" };
  return { why: "resolves in no clone" };
}

/** The environment every suite reads with. */
export function testEnv() {
  return envOf(MAP, { commitOf, orders: new Map([[ORDER, SUBJECT]]) });
}

/** The fields a table compares, as `text` holds the token. */
const FIELDS = ["kind", "n", "sigil", "repo", "noun", "name", "subject", "hash", "rule"];

/**
 * A token as a table writes it: its kind, the text it covers, each
 * field of `FIELDS` the token carries, and the tokens a code span holds.
 *
 * @param {string} text the text the token was found in
 * @param {object} token the token
 * @returns {object}
 */
export function project(text, token) {
  const out = { text: text.slice(token.start, token.end) };
  for (const field of FIELDS) if (token[field] !== undefined) out[field] = token[field];
  if (token.inner) out.inner = token.inner.map((one) => project(text, one));
  return out;
}

/**
 * A cache that holds `found` as found, `missing` as a miss, and
 * `guessed` as found where only guesses put it, as the list marks it.
 */
export function cacheOf(found = [], missing = [], guessed = []) {
  const refs = {};
  for (const key of found) refs[key] = { kind: "issue", title: "t", state: "open" };
  for (const key of guessed) refs[key] = { kind: "issue", title: "t", state: "open", guessed: true };
  for (const key of missing) refs[key] = { missing: true, checked: "2026-12-01T00:00:00Z" };
  return { refs, orders: {} };
}

/** The references of `text` after the earlier replies `earlier`, each as a table row. */
export function read(text, earlier = [], cache = cacheOf()) {
  const env = testEnv();
  const record = recordOf(earlier, env, cache);
  const prepared = prepare(text);
  return readReferences(text, env, record).map((token) => {
    const row = project(prepared, token);
    return { text: row.text, repo: row.repo ?? null, n: row.n, sigil: row.sigil, rule: row.rule };
  });
}
