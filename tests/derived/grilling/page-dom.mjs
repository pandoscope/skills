// Runs the grilling page's own script, as the renderer inlines it into
// session.html, against a small stand-in for the browser DOM, so the
// page's behavior is testable under node:test with no browser and no
// DOM dependency. The stand-in models only what page.ts touches:
// element trees, text, attributes, the form-control properties it sets,
// and the clipboard. A page.ts change that touches more of the DOM fails
// here with a TypeError naming the missing member.
import vm from "node:vm";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const RENDER_TS = join(dirname(fileURLToPath(import.meta.url)), "../../../derived/grilling/render/render.ts");

/** A text node. */
class FakeText {
  /** @param {string} text */
  constructor(text) {
    this.textContent = text;
  }
}

/** An element: a tag, a class, attributes, children, and handlers. */
class FakeElement {
  /** @param {string} tag */
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.className = "";
    this.id = "";
    /** @type {(FakeElement | FakeText)[]} */
    this.children = [];
    /** @type {Map<string, string>} */
    this.attributes = new Map();
    this.hidden = false;
    this.value = "";
    this.checked = false;
    this.selected = false;
  }

  get textContent() {
    return this.children.map((child) => child.textContent).join("");
  }

  set textContent(text) {
    this.children = [new FakeText(String(text))];
  }

  get childElementCount() {
    return this.children.filter((child) => child instanceof FakeElement).length;
  }

  /** @param {...(FakeElement | FakeText | string)} nodes */
  append(...nodes) {
    for (const node of nodes) this.children.push(typeof node === "string" ? new FakeText(node) : node);
  }

  /** @param {...(FakeElement | FakeText | string)} nodes */
  replaceChildren(...nodes) {
    this.children = [];
    this.append(...nodes);
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }

  hasAttribute(name) {
    return this.attributes.has(name);
  }

  /** Mark a text field's text as selected, as a click into it would. */
  select() {
    this.selected = true;
  }

  /** @returns {boolean} Whether the element carries the disabled attribute. */
  get disabled() {
    return this.attributes.has("disabled");
  }

  /** Fire the click handler, as a click on the element would. */
  click() {
    if (this.disabled) return;
    this.onclick?.({ stopPropagation() {} });
  }
}

/**
 * Every element below a root, in document order.
 *
 * @param {FakeElement} root
 * @returns {FakeElement[]}
 */
function elementsUnder(root) {
  const found = [];
  for (const child of root.children) {
    if (child instanceof FakeElement) found.push(child, ...elementsUnder(child));
  }
  return found;
}

/**
 * Load a rendered session.html: run its page script on a fresh fake DOM.
 *
 * @param {string} html - Contents of a rendered session.html.
 * @returns {{
 *   app: FakeElement,
 *   clipboard: string[],
 *   all: (className: string) => FakeElement[],
 *   one: (className: string) => FakeElement,
 *   settle: () => Promise<void>,
 * }} The page's root, every text written to the clipboard, lookups by
 *   class in document order (`one` throws unless exactly one element
 *   matches), and a wait for the clipboard's promise callbacks.
 * @throws Error when the HTML carries no data tag or no page script.
 */
export function loadPage(html) {
  const data = html.match(/<script type="application\/json" id="decision-context">([\s\S]*?)<\/script>/);
  const script = html.match(/<script>([\s\S]*?)<\/script>/);
  if (!data || !script) {
    throw new Error(`session.html lacks the data tag (${!!data}) or the page script (${!!script})`);
  }
  const dataTag = new FakeElement("script");
  dataTag.textContent = data[1];
  const app = new FakeElement("div");
  const clipboard = [];
  const document = {
    getElementById: (id) => ({ "decision-context": dataTag, app })[id] ?? null,
    createElement: (tag) => new FakeElement(tag),
    createElementNS: (_ns, tag) => new FakeElement(tag),
    createTextNode: (text) => new FakeText(text),
  };
  const navigator = {
    clipboard: {
      writeText: (text) => {
        clipboard.push(text);
        return Promise.resolve();
      },
    },
  };
  vm.runInNewContext(script[1], { document, navigator, console });
  const all = (className) => elementsUnder(app).filter((node) => node.className.split(" ").includes(className));
  const one = (className) => {
    const matches = all(className);
    if (matches.length !== 1) throw new Error(`expected one .${className}, found ${matches.length}`);
    return matches[0];
  };
  return { app, clipboard, all, one, settle: () => new Promise((resolve) => setImmediate(resolve)) };
}

/**
 * Where an element stands among all elements of the page.
 *
 * @param {FakeElement} app - The page's root.
 * @param {FakeElement} node - An element below it.
 * @returns {number} Its index in document order.
 * @throws Error when the node is not on the page.
 */
export function orderOf(app, node) {
  const index = elementsUnder(app).indexOf(node);
  if (index === -1) throw new Error(`.${node.className} is not on the page`);
  return index;
}

/**
 * Render a session with the renderer CLI and load the page it writes.
 *
 * @param {object} session - The grilling session to render.
 * @returns {ReturnType<typeof loadPage>} The loaded page.
 * @throws Error when the renderer exits non-zero, with its stderr.
 */
export function renderPage(session) {
  const dir = mkdtempSync(join(tmpdir(), "grilling-page-"));
  const sessionPath = join(dir, "session.json");
  writeFileSync(sessionPath, JSON.stringify(session));
  execFileSync(
    process.execPath,
    ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", RENDER_TS, sessionPath, "--out", dir],
    { encoding: "utf8" },
  );
  return loadPage(readFileSync(join(dir, "session.html"), "utf8"));
}
