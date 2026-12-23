// What the session's earlier turns named, stored in the reference cache
// (skills#456).
//
// The second part of the list needs what every turn of the session
// named, and reading each turn from the transcript again on every run
// cost the number of turns times the transcript's length. A turn that
// has ended names what it named for good, so its tokens are stored once
// in the reference cache, and a run reads from the transcript only the
// turns since the store's last one. Header contract: `../ledger.mjs`.

import { forgeOf } from "../core.mjs";
import { scanWindow, windowsOf } from "./named.mjs";

/**
 * The version of what `scanWindow` writes. A stored turn of another
 * version, or read with another shortcode map, is read again.
 */
const SCAN = 1;

/** What a stored turn was read with: the scan's version and the forge's shapes. */
function scanKey(config) {
  const { repos, base, patterns } = forgeOf(config);
  return JSON.stringify({ scan: SCAN, repos, base, patterns });
}

/**
 * Every turn of the session with what it named, as tokens, oldest first.
 *
 * DECISION:SCOPE — the cache holds the turns that ended before
 * `turnStart`, by session (skills#456, the principal's ruling of
 * 20 December 2026). A run reads the transcript from the end of the
 * last stored turn on, and stores the turns that ended since. A new
 * container restores them with the session's part of the cache
 * (skills#459); a run that finds no stored turns reads the transcript
 * whole, once, and stores them. A run whose transcript has no user turn where the
 * stored turns end, as after a compaction, reads it whole too and
 * stores its turns in their place.
 *
 * @param {object} input
 * @param {object} input.reading what `sessionOf` returned
 * @param {{since: (at: Date|null) => object[]}} input.transcript the run's transcript reader
 * @param {Date} input.turnStart where the current turn began
 * @param {{turns?: object}} input.cache the reference cache, its stored turns updated in place
 * @param {object} input.config the waybill's shortcode map
 * @param {string} input.session this conversation's log name
 * @returns {{from: Date, to: Date|null, tokens: object[]}[]} the turns,
 *   the current one last
 */
export function namedTurns({ reading, transcript, turnStart, cache, config, session }) {
  const key = scanKey(config);
  cache.turns ??= {};
  const entry = cache.turns[session];
  const stored = (entry?.key === key ? entry.windows : [])
    .map((window) => ({ from: new Date(window.from), to: new Date(window.to), tokens: window.tokens }))
    .filter((window) => window.to.getTime() <= turnStart.getTime());
  const resume = stored.length ? stored[stored.length - 1].to : null;
  let kept = stored;
  let read = windowsOf(transcript.since(resume), turnStart);
  if (resume && read[0].from.getTime() !== resume.getTime()) {
    kept = [];
    read = windowsOf(transcript.since(null), turnStart);
  }
  const windows = [...kept, ...read.map(({ from, to, records }) => ({ from, to, tokens: scanWindow(reading, records) }))];
  cache.turns[session] = {
    key,
    windows: windows
      .filter((window) => window.to !== null)
      .map(({ from, to, tokens }) => ({ from: from.toISOString(), to: /** @type {Date} */ (to).toISOString(), tokens })),
  };
  return windows;
}
