/**
 * The Markdown of a question's context, built into page elements.
 *
 * DECISION:ARCH — the page reads the part of Markdown a context uses itself
 * instead of carrying a Markdown library:
 * the script is inlined into template.html,
 * and a library would take that file over the repo's per-file token cap.
 *
 * DECISION:SEC — the source reaches the page through textContent and text nodes only,
 * and only this file picks element names,
 * so markup in a context shows as text and never becomes HTML of the page.
 */

const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
/** A backtick fence's info string holds no backtick; "```x```" is a code span. */
const FENCE = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/;
const INDENTED = /^ {4}/;
const QUOTE = /^ {0,3}>[ \t]?/;
/**
 * The inline elements:
 * a code span (a run of backticks, closed by a run of the same length),
 * a link,
 * then bold in stars or in underscores, which count only around whole words.
 */
const INLINE = /(?<!`)(`+)(?!`)([\s\S]*?[^`])\1(?!`)|\[((?:[^[\]]|\[[^[\]]*\])*)\]\(((?:[^()\s]|\([^()\s]*\))+)\)|\*\*(?=\S)([\s\S]*?\S)\*\*|(?<!\w)__(?=\S)([\s\S]*?\S)__(?!\w)/g;
/**
 * DECISION:SEC — a link in a context opens a web or mail address only.
 * Any other target could run in the page ("javascript:")
 * or lead nowhere from a published page,
 * so such a link stays the text the context holds.
 */
const LINK_TARGET = /^(?:https?|mailto):/i;
/** A list item: its indent, then a bullet or a number. */
const ITEM = /^( *)([-*+]|\d{1,9}[.)])(?:[ \t]+|$)/;
/** A bullet, or the number 1: the items that may follow a paragraph directly. */
const FIRST_ITEM = /^ {0,3}(?:[-*+]|1[.)])[ \t]/;

/** Whether `line` starts a block that ends a paragraph before it. */
const startsBlock = (line: string) => HEADING.test(line) || FENCE.test(line) || QUOTE.test(line) || FIRST_ITEM.test(line);
/** The number of characters before the line's first visible one. */
const indentOf = (line: string) => line.search(/\S|$/);

/**
 * Append `source`, read as Markdown, to `parent`.
 *
 * @param parent - The element the blocks are appended to.
 * @param source - The Markdown text.
 */
export function appendMarkdown(parent: HTMLElement, source: string): void {
  appendBlocks(parent, source.split(/\r?\n/));
}

/**
 * Append the blocks that `lines` hold.
 *
 * @param parent - The element the blocks are appended to.
 * @param lines - Markdown lines, without line ends.
 */
function appendBlocks(parent: HTMLElement, lines: string[]): void {
  let at = 0;
  while (at < lines.length) {
    if (!lines[at].trim()) at += 1;
    else if (FENCE.test(lines[at])) at = appendFencedCode(parent, lines, at);
    else if (INDENTED.test(lines[at])) at = appendIndentedCode(parent, lines, at);
    else if (HEADING.test(lines[at])) at = appendHeading(parent, lines, at);
    else if (QUOTE.test(lines[at])) at = appendQuote(parent, lines, at);
    else if (ITEM.test(lines[at])) at = appendList(parent, lines, at);
    else at = appendParagraph(parent, lines, at);
  }
}

/**
 * Append one heading.
 * The question is the page's h1 and "Context" its h2, so `#` starts at h3.
 *
 * @param parent - The element the heading is appended to.
 * @param lines - Markdown lines.
 * @param at - Index of the heading line.
 * @returns Index of the line after the heading.
 */
function appendHeading(parent: HTMLElement, lines: string[], at: number): number {
  const [, marks, text] = HEADING.exec(lines[at])!;
  appendInline(appendElement(parent, `h${Math.min(marks.length + 2, 6)}`), text ?? "");
  return at + 1;
}

/**
 * Append a fenced code block.
 * A fence that is never closed holds every line after it.
 *
 * @param parent - The element the block is appended to.
 * @param lines - Markdown lines.
 * @param at - Index of the opening fence.
 * @returns Index of the line after the closing fence.
 */
function appendFencedCode(parent: HTMLElement, lines: string[], at: number): number {
  const fence = FENCE.exec(lines[at])![1];
  const closing = new RegExp(`^ {0,3}${fence}${fence[0]}*[ \\t]*$`);
  let next = at + 1;
  while (next < lines.length && !closing.test(lines[next])) next += 1;
  appendCodeBlock(parent, lines.slice(at + 1, next).join("\n"));
  return next + 1;
}

/**
 * Append a code block of lines indented by four spaces.
 *
 * @param parent - The element the block is appended to.
 * @param lines - Markdown lines.
 * @param at - Index of the block's first line.
 * @returns Index of the line after the block.
 */
function appendIndentedCode(parent: HTMLElement, lines: string[], at: number): number {
  let next = at;
  while (next < lines.length && (INDENTED.test(lines[next]) || !lines[next].trim())) next += 1;
  appendCodeBlock(parent, lines.slice(at, next).map((line) => line.slice(4)).join("\n").trimEnd());
  return next;
}

/**
 * Append `code` as a preformatted block.
 *
 * @param parent - The element the block is appended to.
 * @param code - The block's text.
 */
function appendCodeBlock(parent: HTMLElement, code: string): void {
  appendElement(appendElement(parent, "pre"), "code", code);
}

/**
 * Append a quote block:
 * the lines that start with ">", read as Markdown without it.
 *
 * @param parent - The element the quote is appended to.
 * @param lines - Markdown lines.
 * @param at - Index of the quote's first line.
 * @returns Index of the line after the quote.
 */
function appendQuote(parent: HTMLElement, lines: string[], at: number): number {
  let next = at;
  while (next < lines.length && QUOTE.test(lines[next])) next += 1;
  appendBlocks(
    appendElement(parent, "blockquote"),
    lines.slice(at, next).map((line) => line.replace(QUOTE, "")),
  );
  return next;
}

/**
 * Append a list: the items of one indent and one kind.
 * An item holds its own line and the lines indented further than its marker,
 * so that a wrapped line, a nested list or a code block stays inside it.
 *
 * @param parent - The element the list is appended to.
 * @param lines - Markdown lines.
 * @param at - Index of the first item.
 * @returns Index of the line after the list.
 */
function appendList(parent: HTMLElement, lines: string[], at: number): number {
  const [, indent, first] = ITEM.exec(lines[at])!;
  const ordered = /\d/.test(first);
  const list = appendElement(parent, ordered ? "ol" : "ul");
  if (ordered) list.setAttribute("start", String(parseInt(first, 10)));

  let next = at;
  let item: RegExpExecArray | null;
  while ((item = ITEM.exec(lines[next] ?? "")) && item[1] === indent && /\d/.test(item[2]) === ordered) {
    const column = item[0].length;
    const body = [lines[next].slice(column)];
    next += 1;
    while (next < lines.length && (!lines[next].trim() || indentOf(lines[next]) > indent.length)) {
      body.push(lines[next].slice(Math.min(indentOf(lines[next]), column)));
      next += 1;
    }
    appendItem(list, body);
  }
  return next;
}

/**
 * Append one list item.
 *
 * @param list - The list the item is appended to.
 * @param body - The item's lines, without its marker and indent.
 */
function appendItem(list: HTMLElement, body: string[]): void {
  const item = appendElement(list, "li");
  appendBlocks(item, body);
  // The item's own text is its content, not a paragraph inside it.
  const first = item.firstElementChild;
  if (first?.tagName === "P") first.replaceWith(...Array.from(first.childNodes));
}

/**
 * Append one paragraph: every line up to a blank one or the next block.
 *
 * @param parent - The element the paragraph is appended to.
 * @param lines - Markdown lines.
 * @param at - Index of the paragraph's first line.
 * @returns Index of the line after the paragraph.
 */
function appendParagraph(parent: HTMLElement, lines: string[], at: number): number {
  const text = [lines[at].trim()];
  let next = at + 1;
  while (next < lines.length && lines[next].trim() && !startsBlock(lines[next])) {
    text.push(lines[next].trim());
    next += 1;
  }
  // Markdown's mark for a line break, a backslash at a line's end, is no text.
  appendInline(appendElement(parent, "p"), text.join("\n").replace(/\\\n/g, "\n"));
  return next;
}

/**
 * Append the text of one block with its inline elements.
 *
 * @param parent - The element the text is appended to.
 * @param text - The block's text.
 */
function appendInline(parent: HTMLElement, text: string): void {
  let end = 0;
  for (const match of text.matchAll(INLINE)) {
    const [all, , code, label, url, starred, underscored] = match;
    appendLines(parent, text.slice(end, match.index));
    // A line break in a code span is a space,
    // and one space on each side only keeps a backtick apart from the fence.
    if (code !== undefined) appendElement(parent, "code", code.replace(/\n/g, " ").replace(/^ (.*) $/, "$1"));
    else if (url === undefined) appendInline(appendElement(parent, "strong"), starred ?? underscored);
    else if (LINK_TARGET.test(url)) appendLink(parent, url, label);
    else appendLines(parent, all);
    end = match.index + all.length;
  }
  appendLines(parent, text.slice(end));
}

/**
 * Append plain text, showing each of its line breaks as one.
 *
 * DECISION:SCOPE — every line break in a context shows as a break,
 * not only one Markdown marks with two spaces or a backslash:
 * the text form keeps them all, and an author who breaks a line means the break.
 *
 * @param parent - The element the text is appended to.
 * @param text - The text.
 */
function appendLines(parent: HTMLElement, text: string): void {
  text.split("\n").forEach((line, index) => {
    if (index) appendElement(parent, "br");
    parent.append(line);
  });
}

/**
 * Append a link that opens in a new tab.
 *
 * @param parent - The element the link is appended to.
 * @param url - The link's target.
 * @param label - The link's text, which may hold inline elements.
 */
function appendLink(parent: HTMLElement, url: string, label: string): void {
  const link = appendElement(parent, "a") as HTMLAnchorElement;
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener";
  appendInline(link, label);
}

/**
 * Append one element holding `text`.
 *
 * @param parent - The element to append to.
 * @param tag - Element tag name.
 * @param text - The element's text.
 * @returns The appended element.
 */
function appendElement(parent: HTMLElement, tag: string, text = ""): HTMLElement {
  const node = document.createElement(tag);
  node.textContent = text;
  parent.append(node);
  return node;
}
