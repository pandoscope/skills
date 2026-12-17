// The segmenter: a reply's sentences and list items (skills#411).
//
// The one place that applies the Spec's "near": a name serves a number
// in the same sentence or list item, and nowhere else.
// Header contract: `../../ledger.mjs`.

/** A line that opens a list item, a heading or a table row. */
const OPENS = /^[ \t]*(?:[-*+][ \t]|\d+[.)][ \t]|#{1,6}[ \t]|\|)/;

/**
 * An abbreviation whose dot ends no sentence.
 *
 * DECISION:SCOPE — only the abbreviations that stand inside a sentence:
 * "e.g.", "i.e.", "cf.", "vs." and "viz.". "etc." often ends a sentence,
 * so its dot still ends one.
 */
const ABBREVIATION = /(?<![\w.])(?:e\.g|i\.e|cf|vs|viz)\.$/i;

/**
 * The end of a sentence: ".", "?" or "!", then any closing parentheses,
 * emphasis markers and closing quotes, before whitespace or the end of
 * the text (skills#411).
 */
const SENTENCE_END = /[.?!][)\]*_"'”’»]*(?=\s|$)/g;

/** A line that opens a list item. */
const ITEM = /^[ \t]*(?:[-*+][ \t]|\d+[.)][ \t])/;

/**
 * Where the sentences and list items of `text` begin and end.
 *
 * A segment ends at a blank line and before a line that opens a list
 * item, a heading or a table row. Outside a list item it also ends at a
 * sentence's end — ".", "?" or "!" before whitespace or the end of the
 * text, also when closing parentheses, emphasis markers or closing
 * quotes stand between, outside every token, and not the dot of an
 * abbreviation such as "e.g.". A list item is one segment, however many
 * sentences it holds. A line break alone ends nothing, so a sentence or
 * a list item may wrap.
 *
 * @param {string} text the text, as `prepare` returns it
 * @param {{start: number, end: number}[]} tokens the text's tokens, whose
 *   text holds no end of a sentence, as a URL's dots do not
 * @returns {{start: number, end: number}[]} the segments in order, which
 *   cover the text
 */
export function segmentsOf(text, tokens) {
  const cuts = new Set([0, text.length]);
  const items = [];
  let at = 0;
  let blank = false;
  for (const line of text.split("\n")) {
    const empty = line.trim() === "";
    if (empty || blank || OPENS.test(line)) {
      cuts.add(at);
      const open = items[items.length - 1];
      if (open && open.end === null) open.end = at;
      if (ITEM.test(line)) items.push({ start: at, end: null });
    }
    blank = empty;
    at += line.length + 1;
  }
  const inItem = (pos) => items.some((item) => item.start <= pos && pos < (item.end ?? text.length));
  const inToken = (pos) => tokens.some((token) => token.start <= pos && pos < token.end);
  for (const match of text.matchAll(SENTENCE_END)) {
    const pos = match.index ?? 0;
    if (inToken(pos) || inItem(pos) || ABBREVIATION.test(text.slice(Math.max(0, pos - 4), pos + 1))) continue;
    cuts.add(pos + match[0].length);
  }
  const sorted = [...cuts].filter((cut) => cut <= text.length).sort((a, b) => a - b);
  return sorted.slice(0, -1).map((start, i) => ({ start, end: sorted[i + 1] }));
}
