// Tests for how the grilling skill shows a question's context.
// The renderer CLI writes the page and the text form.
// A headless Chromium runs the page's script,
// and the tests read the elements it built.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { findChrome } from "../../original/thread-ledger/find_chrome.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RENDER_TS = join(HERE, "../../../derived/grilling/render/render.ts");
const FIXTURE = join(HERE, "fixtures/session.json");

// Strict expected-failure helper for node:test (no built-in xfail):
// the test PASSES only while its body fails.
const red = {
  fails(name, fn) {
    test(name, async () => {
      try {
        await fn();
      } catch {
        return;
      }
      throw new Error("red test unexpectedly passed — implement the behavior and unmark");
    });
  },
};

/**
 * Run the renderer CLI on the fixture's first question,
 * left open, with `context` as its context.
 *
 * @param {string} context - The question's context.
 * @returns {string} The directory holding session.html and session.md.
 * @throws {Error} When the renderer refuses the session.
 */
function render(context) {
  const session = JSON.parse(readFileSync(FIXTURE, "utf8"));
  const [question] = session.questions;
  delete question.answer;
  question.context = context;
  session.questions = [question];

  const outDir = mkdtempSync(join(tmpdir(), "grilling-context-"));
  const sessionPath = join(outDir, "input.json");
  writeFileSync(sessionPath, JSON.stringify(session));
  execFileSync(
    process.execPath,
    ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", RENDER_TS, sessionPath, "--out", outDir],
    { encoding: "utf8" },
  );
  return outDir;
}

/**
 * Load the page for `context` and return the context as the page shows it.
 *
 * @param {string} context - The question's context.
 * @returns {string} The inner HTML of the context element,
 *   as the browser serializes it after the page's script ran.
 * @throws {Error} When the renderer or the browser fails,
 *   or the page shows no context.
 */
function shownContext(context) {
  const dom = execFileSync(
    findChrome(),
    ["--headless", "--no-sandbox", "--disable-gpu", "--dump-dom", `file://${join(render(context), "session.html")}`],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  const match = dom.match(/<section class="context"><h2 class="section-heading">Context<\/h2><(p|div) class="context-text">([\s\S]*?)<\/\1><\/section>/);
  assert.ok(match, `the page shows no context:\n${dom}`);
  return match[2];
}

// Guard, not a red-cycle behavior:
// the session JSON is data,
// so markup in a context never becomes HTML of the page (pandoscope/skills#527).
test("an HTML tag in a context shows as text", () => {
  const context = [
    'A <b>bold</b> claim and <img src="x" onerror="document.title=1">.',
    "",
    "## <script>document.title=2</script>",
    "",
    "- <iframe></iframe>",
    "",
    "> <style>body { display: none }</style>",
    "",
    "`<em>`",
    "",
    "```",
    "<svg onload=alert(1)></svg>",
    "```",
    "",
    "[<u>label</u>](https://example.com/)",
  ].join("\n");

  const shown = shownContext(context);

  for (const tag of ["b", "img", "script", "iframe", "style", "em", "svg", "u"]) {
    assert.doesNotMatch(shown, new RegExp(`<${tag}[\\s>/]`), `the context's <${tag}> became an element: ${shown}`);
    assert.ok(shown.includes(`&lt;${tag}`), `the context's <${tag}> is not shown as text: ${shown}`);
  }
});

// Guard, not a red-cycle behavior: the text form passes the context through.
test("the text form shows a context as written", () => {
  const context = "## Store\n\n**Single** node, see [the notes](https://example.com/notes).\n\n```sh\npsql --version\n```";

  const md = readFileSync(join(render(context), "session.md"), "utf8");

  assert.ok(md.includes(`\n\n${context}\n\n`), `the text form changed the context:\n${md}`);
});

test("a heading, bold text, a list, a link, a quote block, a code span and a code block render as such", () => {
  const context = [
    "# Store",
    "",
    "The node is **single**, as [the notes](https://example.com/notes) say.",
    "",
    "- `psql` is installed",
    "- no replica",
    "",
    "> Keep it boring.",
    "",
    "```sh",
    "psql --version",
    "```",
  ].join("\n");

  assert.equal(
    shownContext(context),
    "<h3>Store</h3>" +
      '<p>The node is <strong>single</strong>, as <a href="https://example.com/notes" target="_blank" rel="noopener">the notes</a> say.</p>' +
      "<ul><li><code>psql</code> is installed</li><li>no replica</li></ul>" +
      "<blockquote><p>Keep it boring.</p></blockquote>" +
      "<pre><code>psql --version</code></pre>",
  );
});

// "#527" starts a line in many a context and is no heading.
test("a heading renders below the section heading, other text as paragraphs", () => {
  assert.equal(
    shownContext("# Store\n\n## Limits ##\n###### Deepest\n\nOne node.\n\n#527 is open."),
    "<h3>Store</h3><h4>Limits</h4><h6>Deepest</h6><p>One node.</p><p>#527 is open.</p>",
  );
});

test("a code block keeps its lines as written, fenced or indented", () => {
  assert.equal(
    shownContext("Run:\n```sh\n# not a heading\n  indented\n```\n\n    make test\n\n    make lint\n\n~~~~\n~~~\nnever closed"),
    "<p>Run:</p><pre><code># not a heading\n  indented</code></pre><pre><code>make test\n\nmake lint</code></pre><pre><code>~~~\nnever closed</code></pre>",
  );
});

test("a code span renders as code, its text untouched", () => {
  assert.equal(
    shownContext("```pip``` or `` `x` `` as `**y**`, an open ` stays"),
    "<p><code>pip</code> or <code>`x`</code> as <code>**y**</code>, an open ` stays</p>",
  );
});

// An underscore inside a word, or a star with a space after it, is no bold.
test("bold text renders as strong, a code span inside it included", () => {
  assert.equal(
    shownContext("**Run `make`** __now__, not my__dunder__name or 2 ** 3 ** 4"),
    "<p><strong>Run <code>make</code></strong> <strong>now</strong>, not my__dunder__name or 2 ** 3 ** 4</p>",
  );
});

test("a web or mail link renders as a link that opens in a new tab", () => {
  assert.equal(
    shownContext("See [the **wiki**](https://en.wikipedia.org/wiki/Foo_(bar)) or [`mail`](mailto:a@example.com)."),
    '<p>See <a href="https://en.wikipedia.org/wiki/Foo_(bar)" target="_blank" rel="noopener">the <strong>wiki</strong></a>' +
      ' or <a href="mailto:a@example.com" target="_blank" rel="noopener"><code>mail</code></a>.</p>',
  );
});

// Guard: a context is data, so a link in it must not run script in the page.
test("a link of another scheme shows as written", () => {
  const context = "[a](javascript:alert(1)) [b](JavaScript:alert) [c](data:text/html,x) [d](/relative) [e](#top)";

  assert.equal(shownContext(context), `<p>${context}</p>`);
});

red.fails("a list renders with its nested and wrapped lines inside the item", () => {
  const context = [
    "Two things:",
    "- the **store**",
    "  stays local",
    "  - no replica",
    "- the cache",
    "",
    "3. third",
    "",
    "4. fourth",
    "",
    "   ```",
    "   make test",
    "   ```",
    "",
    "Released in",
    "2024. Still in use.",
  ].join("\n");

  assert.equal(
    shownContext(context),
    "<p>Two things:</p>" +
      "<ul><li>the <strong>store</strong><br>stays local<ul><li>no replica</li></ul></li><li>the cache</li></ul>" +
      '<ol start="3"><li>third</li><li>fourth<pre><code>make test</code></pre></li></ol>' +
      "<p>Released in<br>2024. Still in use.</p>",
  );
});

test("a quote block renders as a quote, the blocks inside it included", () => {
  assert.equal(
    shownContext("Asked:\n> Keep it **boring**.\n>\n> - no replica\n\nDone."),
    "<p>Asked:</p><blockquote><p>Keep it <strong>boring</strong>.</p><ul><li>no replica</li></ul></blockquote><p>Done.</p>",
  );
});

// An author breaks a context's lines on purpose,
// with or without the two spaces or the backslash that Markdown asks for.
red.fails("every line break of a context shows as one", () => {
  assert.equal(
    shownContext("Limits:  \none node\\\nno replica\n\n- **no\n  backup**\n\n`psql\n--version`"),
    "<p>Limits:<br>one node<br>no replica</p><ul><li><strong>no<br>backup</strong></li></ul><p><code>psql --version</code></p>",
  );
});
