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
    else if (HEADING.test(lines[at])) at = appendHeading(parent, lines, at);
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
  appendElement(parent, `h${Math.min(marks.length + 2, 6)}`, text ?? "");
  return at + 1;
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
  while (next < lines.length && lines[next].trim() && !HEADING.test(lines[next])) {
    text.push(lines[next].trim());
    next += 1;
  }
  appendElement(parent, "p", text.join("\n"));
  return next;
}

/**
 * Append one element holding `text`.
 *
 * @param parent - The element to append to.
 * @param tag - Element tag name.
 * @param text - The element's text.
 * @returns The appended element.
 */
function appendElement(parent: HTMLElement, tag: string, text: string): HTMLElement {
  const node = document.createElement(tag);
  node.textContent = text;
  parent.append(node);
  return node;
}
