// Reading a reply's references: recognize, segment, resolve (skills#411).
//
// The reference list and the prose check both read a reply here, so
// the two cannot disagree on which item a number names. Recognizers
// read the reply's text, the session's clones for commit IDs and the
// waybill clone for orders, through the readers `envOf` is given; none
// reads the forge. Header contract: `../../ledger.mjs`.

import { forgeOf } from "../../core/forge.mjs";
import { emptyRecord, withCache, withReply } from "./record.mjs";
import { select } from "./recognizers.mjs";
import { resolveSegment } from "./resolve.mjs";
import { segmentsOf } from "./segment.mjs";
import { vocabularyOf } from "./vocabulary.mjs";

export { REFERENCE_KINDS, RECOGNIZERS, select } from "./recognizers.mjs";
export { GUESSES, RULES, resolveSegment } from "./resolve.mjs";
export { emptyRecord, numbered, withCache, withReply } from "./record.mjs";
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
 * Without a commit reader no commit ID is a token, and a hash stays
 * plain text to every recognizer. The list and the prose check pass the
 * same readers, so a commit counts in both (skills#411).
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

/** The markdown links of `text`: its label and target, and where the label's text starts. */
const LINK = /\[([^\]\n]*)\]\(([^()\s]+)\)/g;

/** `text` with its fenced blocks as spaces, every position and line kept. */
function blankFences(text) {
  return String(text).replace(/```[\s\S]*?```/g, (fence) => fence.replace(/[^\n]/g, " "));
}

/**
 * The link labels of `text`, each with the tokens it holds as `inner`.
 *
 * `prepare` blanks a label, which repeats its target, so no label holds
 * a reference. Its names stay a guess's second candidate (skills#411):
 * the label's `inner` tokens, read by the recognizers, are no reference.
 *
 * @param {string} text the reply as written
 * @param {object} env what `envOf` returns
 * @returns {{start: number, end: number, kind: "label", inner: object[]}[]}
 */
export function labelsOf(text, env) {
  const labels = [];
  for (const match of blankFences(text).matchAll(LINK)) {
    const start = (match.index ?? 0) + 1;
    const inner = select(match[1], env).map((token) => ({ ...token, start: token.start + start, end: token.end + start }));
    labels.push({ start, end: start + match[1].length, kind: "label", inner });
  }
  return labels;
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
  return blankFences(text).replace(LINK, (whole, label, target) => `${" ".repeat(label.length + 2)}(${target})`);
}

/**
 * The shortcodes and repository names in plain text of `tokens`, a
 * guess's first candidate. A link's repository is none of them: only the
 * guess's second candidate takes it, in its own sentence (skills#411).
 */
function plainNames(tokens) {
  return tokens.filter((token) => token.hint && !token.url);
}

/**
 * The shortcodes and repository names in plain text of one text block,
 * in order, which a guess in a later block of the reply may take.
 *
 * @param {string} text a text block as written
 * @param {object} env what `envOf` returns
 * @returns {{start: number, end: number, hint: string}[]}
 */
export function namesOf(text, env) {
  return plainNames(select(prepare(text), env));
}

/**
 * The references of one reply, each with the repository the resolver decided.
 *
 * The positions are those of `prepare`'s text, which are the reply's.
 *
 * @param {string} text the reply as written; text `prepare` returned
 *   reads the same, but no link label of it serves a guess
 * @param {object} env what `envOf` returns
 * @param {{keys: Set<string>, repos: Set<string>}} record what earlier replies named
 * @param {{hint: string}[]} [earlier] the names in plain text of the
 *   same reply's text blocks before `text`, in order, as `namesOf`
 *   returns them; a guess's first candidate takes them too
 * @returns {object[]} the reference tokens in the order of the text, as
 *   `resolveSegment` returns them
 */
export function readReferences(text, env, record, earlier = []) {
  const prepared = prepare(text);
  const tokens = select(prepared, env);
  const labels = labelsOf(text, env);
  // The first candidate searches the whole reply across its text blocks
  // (skills#411): an earlier block's names stand before every token here.
  const replyNames = [...earlier.map((name) => ({ ...name, start: -1, end: -1 })), ...plainNames(tokens)];
  const within = (segment) => (token) => token.start >= segment.start && token.start < segment.end;
  return segmentsOf(prepared, tokens).flatMap((segment) =>
    resolveSegment([...tokens, ...labels].filter(within(segment)), record, replyNames),
  );
}

/**
 * The record of what `texts`, earlier replies in order, named, and of
 * what the session's reference cache holds as found, as `withCache` reads it.
 *
 * @param {string[]} texts the replies, oldest first, as written
 * @param {object} env what `envOf` returns
 * @param {{refs: object}} cache the session's reference cache
 * @param {{keys: Set<string>, repos: Set<string>}} [record] what replies before them named
 * @returns {{keys: Set<string>, repos: Set<string>}} a new record
 */
export function recordOf(texts, env, cache, record = emptyRecord()) {
  let current = withCache(record, cache, env.vocab.repos);
  for (const text of texts) {
    current = withReply(current, readReferences(text, env, current), cache, env.vocab.repos);
  }
  return current;
}
