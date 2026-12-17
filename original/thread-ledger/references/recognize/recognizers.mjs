// The recognizers of the reference forms, in one ordered registry (skills#411).
//
// A stub of skills#411: the tests of the recognizers fail until it is built.
// Header contract: `../../ledger.mjs`.

/** The registry, earliest first. */
export const RECOGNIZERS = [];

/** @param {string} text @param {object} env @param {object[]} [registry] */
export function select(text, env, registry = RECOGNIZERS) {
  throw new Error("not built: skills#411");
}

