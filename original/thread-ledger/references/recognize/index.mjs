// Reading a reply's references: recognize, segment, resolve (skills#411).
//
// A stub of skills#411: the tests of the recognizers fail until it is built.
// Header contract: `../../ledger.mjs`.

export { RECOGNIZERS, select } from "./recognizers.mjs";
export { RULES, resolveSegment } from "./resolve.mjs";
export { emptyRecord, withReply } from "./record.mjs";
export { segmentsOf } from "./segment.mjs";
export { vocabularyOf } from "./vocabulary.mjs";

/** @param {object} config @param {object} [readers] */
export function envOf(config, readers = {}) {
  throw new Error("not built: skills#411");
}

/** @param {string} text */
export function prepare(text) {
  throw new Error("not built: skills#411");
}

/** @param {string} text @param {object} env @param {object} record */
export function readReferences(text, env, record) {
  throw new Error("not built: skills#411");
}

/** @param {string[]} texts @param {object} env @param {{refs: object}} cache @param {object} [record] */
export function recordOf(texts, env, cache, record) {
  throw new Error("not built: skills#411");
}

