// Reading a reply's references: recognize, then resolve (skills#411).
//
// The reference list and the prose check both read a reply here, so
// the two cannot disagree on which item a number names. Recognizers
// read the reply's text, the session's clones for commit IDs and the
// waybill clone for orders, through the readers `envOf` is given; none
// reads the forge. Header contract: `../../ledger.mjs`.

import { forgeOf } from "../../core/forge.mjs";
import { select } from "./recognizers.mjs";
import { resolve } from "./resolve.mjs";
import { vocabularyOf } from "./vocabulary.mjs";

export { REFERENCE_KINDS, RECOGNIZERS, select } from "./recognizers.mjs";
export { OUTCOMES, resolve } from "./resolve.mjs";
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
 * @returns {object} the vocabulary, the forge's base, patterns and URL
 *   shapes, and the readers
 */
export function envOf(config, readers = {}) {
  const { base, patterns } = forgeOf(config ?? {});
  return {
    vocab: vocabularyOf(config),
    base,
    patterns,
    ticketShape: urlShape(patterns.ticket, base),
    prShape: urlShape(patterns.pr, base),
    commitShape: new RegExp(`^${escapeRe(base)}/(?<repo>[\\w.-]+/[\\w.-]+)/commit/(?<sha>[0-9a-f]{7,40})$`),
    commitOf: readers.commitOf ?? null,
    orders: readers.orders ?? new Map(),
  };
}

/** The markdown links of `text`: its label and target. */
const LINK = /\[([^\]\n]*)\]\(([^()\s]+)\)/g;

/** `text` with its fenced blocks as spaces, every position and line kept. */
function blankFences(text) {
  return String(text).replace(/```[\s\S]*?```/g, (fence) => fence.replace(/[^\n]/g, " "));
}

/**
 * `text` with quoted material blanked, every position kept.
 *
 * Fenced blocks are quoted material, and a link's label repeats its
 * target, so both become spaces; line breaks stay.
 *
 * @param {string} text a reply's text
 * @returns {string} as long as `text`
 */
export function prepare(text) {
  return blankFences(text).replace(LINK, (whole, label, target) => `${" ".repeat(label.length + 2)}(${target})`);
}

/**
 * The references of one text, and its unresolved numbers.
 *
 * The positions are those of `prepare`'s text, which are the text's.
 *
 * @param {string} text a reply's text block, or a message, as written
 * @param {object} env what `envOf` returns
 * @returns {{references: object[], unresolved: object[]}} as `resolve` returns them
 */
export function readReferences(text, env) {
  const prepared = prepare(text);
  return resolve(select(prepared, env), prepared);
}
