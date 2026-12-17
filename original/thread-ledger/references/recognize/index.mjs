// Reading a reply's references: recognize, segment, resolve (skills#411).
//
// The reference list and the prose check both read a reply here, so
// the two cannot disagree on which item a number names. Recognizers
// read the reply's text, the session's clones for commit IDs and the
// waybill clone for orders, through the readers `envOf` is given; none
// reads the forge. Header contract: `../../ledger.mjs`.

import { forgeOf } from "../../core/forge.mjs";
import { emptyRecord, withReply } from "./record.mjs";
import { select } from "./recognizers.mjs";
import { resolveSegment } from "./resolve.mjs";
import { segmentsOf } from "./segment.mjs";
import { vocabularyOf } from "./vocabulary.mjs";

export { REFERENCE_KINDS, RECOGNIZERS, select } from "./recognizers.mjs";
export { RULES, resolveSegment } from "./resolve.mjs";
export { emptyRecord, numbered, withReply } from "./record.mjs";
export { segmentsOf } from "./segment.mjs";
export { vocabularyOf } from "./vocabulary.mjs";

function escapeRe(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A forge URL pattern as a regex with named `repo` and `n` groups. */
function urlShape(pattern, base) {
  const body = escapeRe(pattern)
    .replace(escapeRe("{base}"), escapeRe(base))
    .replace(escapeRe("{repo}"), String.raw`(?<repo>[\w.-]+\/[\w.-]+)`)
    .replace(escapeRe("{n}"), String.raw`(?<n>\d+)`);
  return new RegExp(`^${body}(?:#(?<fragment>[^\\s]*))?$`);
}

/**
 * What the recognizers read with.
 *
 * DECISION:SCOPE — the prose check passes no commit reader: it holds
 * tickets and pull requests to their form, and the preflight resolves a
 * commit hash through the clones itself. So without a reader no commit
 * ID is a token, and a hash stays plain text to every recognizer.
 *
 * @param {object} config the waybill's shortcode map
 * @param {object} [readers]
 * @param {((hash: string) => ({fullName: string, full: string} | {why: string}))|null} [readers.commitOf]
 *   the commit reader over the session's clones, as `commitOf` of
 *   `../named.mjs`; without it no commit ID is recognized
 * @param {Map<string, string|null>} [readers.orders] each order of the
 *   waybill clone by name, with its subject as `owner/repo#n`
 * @returns {object} the vocabulary, the forge's URL shapes and the readers
 */
export function envOf(config, readers = {}) {
  const { base, patterns } = forgeOf(config ?? {});
  return {
    vocab: vocabularyOf(config),
    base,
    ticketShape: urlShape(patterns.ticket, base),
    prShape: urlShape(patterns.pr, base),
    commitShape: new RegExp(`^${escapeRe(base)}/(?<repo>[\\w.-]+/[\\w.-]+)/commit/(?<sha>[0-9a-f]{7,40})$`),
    commitOf: readers.commitOf ?? null,
    orders: readers.orders ?? new Map(),
  };
}

/**
 * `text` with quoted material blanked, every position kept.
 *
 * Fenced blocks are quoted material, and a link's label repeats its
 * target, so both become spaces; line breaks stay, so the segmenter
 * still sees the lines.
 *
 * @param {string} text a reply's text
 * @returns {string} as long as `text`
 */
export function prepare(text) {
  return String(text)
    .replace(/```[\s\S]*?```/g, (fence) => fence.replace(/[^\n]/g, " "))
    .replace(/\[([^\]\n]*)\]\(([^()\s]+)\)/g, (whole, label, target) => `${" ".repeat(label.length + 2)}(${target})`);
}

/**
 * The references of one reply, each with the repository the resolver decided.
 *
 * @param {string} text the reply, as `prepare` returns it
 * @param {object} env what `envOf` returns
 * @param {{keys: Set<string>}} record what earlier replies named
 * @returns {object[]} the reference tokens in the order of the text, as
 *   `resolveSegment` returns them
 */
export function readReferences(text, env, record) {
  const tokens = select(text, env);
  return segmentsOf(text, tokens).flatMap((segment) =>
    resolveSegment(
      tokens.filter((token) => token.start >= segment.start && token.start < segment.end),
      record,
    ),
  );
}

/**
 * The record of what `texts`, earlier replies in order, named.
 *
 * @param {string[]} texts the replies, oldest first, as written
 * @param {object} env what `envOf` returns
 * @param {{refs: object}} cache the session's reference cache
 * @param {{keys: Set<string>}} [record] what replies before them named
 * @returns {{keys: Set<string>}} a new record
 */
export function recordOf(texts, env, cache, record = emptyRecord()) {
  let current = record;
  for (const text of texts) {
    current = withReply(current, readReferences(prepare(text), env, current), cache, env.vocab.repos);
  }
  return current;
}
