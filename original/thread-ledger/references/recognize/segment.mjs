// The segmenter: a reply's sentences and list items (skills#411).
//
// The one place that applies the Spec's "near": a name serves a number
// in the same sentence or list item, and nowhere else.
// Header contract: `../../ledger.mjs`.

/** A line that opens a list item, a heading or a table row. */
const OPENS = /^[ \t]*(?:[-*+][ \t]|\d+[.)][ \t]|#{1,6}[ \t]|\|)/;

/**
 * Where the sentences and list items of `text` begin and end.
 *
 * A segment ends at a sentence's end — ".", "?" or "!" before
 * whitespace or the end of the text, outside every token — at a blank
 * line, and before a line that opens a list item, a heading or a table
 * row. A line break alone ends nothing, so a sentence may wrap.
 *
 * @param {string} text the text, as `prepare` returns it
 * @param {{start: number, end: number}[]} tokens the text's tokens, whose
 *   text holds no end of a sentence, as a URL's dots do not
 * @returns {{start: number, end: number}[]} the segments in order, which
 *   cover the text
 */
export function segmentsOf(text, tokens) {
  const cuts = new Set([0, text.length]);
  let at = 0;
  let blank = false;
  for (const line of text.split("\n")) {
    const empty = line.trim() === "";
    if (empty || blank || OPENS.test(line)) cuts.add(at);
    blank = empty;
    at += line.length + 1;
  }
  const inToken = (pos) => tokens.some((token) => token.start <= pos && pos < token.end);
  for (const match of text.matchAll(/[.?!](?=\s|$)/g)) {
    const pos = match.index ?? 0;
    if (!inToken(pos)) cuts.add(pos + 1);
  }
  const sorted = [...cuts].filter((cut) => cut <= text.length).sort((a, b) => a - b);
  return sorted.slice(0, -1).map((start, i) => ({ start, end: sorted[i + 1] }));
}
