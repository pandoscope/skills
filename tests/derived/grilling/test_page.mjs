// Tests for the grilling page's copy buttons and navigation lock
// (derived/grilling/render/page.ts), driven through the page as the
// renderer writes it: page-dom.mjs runs its inlined script on a stand-in
// DOM, and the tests click what a decider would click.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { renderPage, orderOf } from "./page-dom.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

// Strict expected-failure helper, as in test_render.mjs: the test PASSES
// only while its body fails.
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
 * The page of the session fixture. It opens on S1Q2, the first open
 * question; S1Q1 holds a free-text answer and S1Q3 a skip.
 *
 * @returns {ReturnType<typeof renderPage>}
 */
function fixturePage() {
  return renderPage(JSON.parse(readFileSync(join(HERE, "fixtures/session.json"), "utf8")));
}

/**
 * The previous and next buttons.
 *
 * @param {ReturnType<typeof renderPage>} page
 * @returns {{prev: object, next: object}}
 */
function nav(page) {
  const [prev, next] = page.all("nav-button");
  return { prev, next };
}

/**
 * Click a copy button and read what it put on the clipboard.
 *
 * @param {ReturnType<typeof renderPage>} page
 * @param {string} className - "copy-button" or "copy-all-button".
 * @returns {Promise<object>} The parsed JSON of the newest clipboard text.
 */
async function copyWith(page, className) {
  const before = page.clipboard.length;
  page.one(className).click();
  await page.settle();
  assert.equal(page.clipboard.length, before + 1, `.${className} wrote nothing to the clipboard`);
  return JSON.parse(page.clipboard.at(-1));
}

test("both copy buttons stand above the question with their labels, the raw text below", () => {
  const page = fixturePage();
  const copyOne = page.one("copy-button");
  const copyAll = page.one("copy-all-button");
  assert.equal(copyOne.textContent, "Copy S1Q2 Answer");
  assert.equal(copyAll.textContent, "Copy All Answers");
  const question = orderOf(page.app, page.one("question-header"));
  assert.ok(orderOf(page.app, copyOne) < question, "the first copy button must stand above the question");
  assert.ok(orderOf(page.app, copyAll) < question, "the second copy button must stand above the question");
  const lastOption = page.all("option").at(-1);
  assert.ok(orderOf(page.app, page.one("export-box")) > orderOf(page.app, lastOption), "the raw text must stand below the question");
});

test("the first copy button's label follows the question on screen", () => {
  const page = fixturePage();
  nav(page).next.click();
  assert.equal(page.one("copy-button").textContent, "Copy S1Q3 Answer");
  nav(page).prev.click();
  nav(page).prev.click();
  assert.equal(page.one("copy-button").textContent, "Copy S1Q1 Answer");
});

test("the first copy button copies the answer of the question on screen only", async () => {
  const page = fixturePage();
  nav(page).prev.click();
  assert.deepEqual(await copyWith(page, "copy-button"), {
    session: 1,
    answers: {
      S1Q1: {
        answer: "A3",
        freeText: "DuckDB, we already embed it elsewhere",
        rejectionReasons: ["single-writer stays guaranteed"],
        disconfirmedPreferences: ["prefer-boring-tech"],
      },
    },
  });
  nav(page).next.click();
  page.all("option")[1].click();
  assert.deepEqual(await copyWith(page, "copy-button"), { session: 1, answers: { S1Q2: { answer: "A2" } } });
});

test("the first copy button is disabled on an untouched question", async () => {
  const page = fixturePage();
  assert.equal(page.one("copy-button").disabled, true, "S1Q2 is open and untouched");
  page.one("copy-button").click();
  await page.settle();
  assert.deepEqual(page.clipboard, []);
  const option = () => page.all("option")[1];
  option().click();
  assert.equal(page.one("copy-button").disabled, false, "an answer on screen can be copied");
  option().click();
  assert.equal(page.one("copy-button").disabled, true, "an answer taken back before any copy leaves the question untouched");
});

test("the first copy button stays enabled after a copied answer was cleared, and the copy holds {}", async () => {
  const page = fixturePage();
  nav(page).prev.click();
  page.all("option")[2].click();
  assert.equal(page.one("copy-button").disabled, false);
  assert.deepEqual(await copyWith(page, "copy-button"), { session: 1, answers: { S1Q1: {} } });
});

test("Copy All Answers copies every answer of the session", async () => {
  const page = fixturePage();
  page.all("option")[0].click();
  const copied = await copyWith(page, "copy-all-button");
  assert.deepEqual(Object.keys(copied.answers), ["S1Q1", "S1Q2", "S1Q3"]);
  assert.deepEqual(copied.answers.S1Q2, { answer: "A1" });
});

test("Copy All Answers holds {} for an answer cleared since the last copy", async () => {
  const page = fixturePage();
  nav(page).prev.click();
  page.all("option")[2].click();
  assert.equal(nav(page).next.disabled, true, "the clearing must lock the navigation");
  const copied = await copyWith(page, "copy-all-button");
  assert.deepEqual(copied.answers, { S1Q1: {}, S1Q3: { skipped: true } });
  assert.deepEqual(Object.keys(copied.answers), ["S1Q1", "S1Q3"], "the copy keeps the order of the questions");
  assert.equal(nav(page).next.disabled, false, "a copy that carries the clearing enables the navigation");
  assert.deepEqual((await copyWith(page, "copy-all-button")).answers, { S1Q3: { skipped: true } }, "a clearing once carried is not carried again");
});

test("a changed answer disables the navigation and the page says why next to it", () => {
  const page = fixturePage();
  assert.equal(nav(page).next.disabled, false);
  page.all("option")[1].click();
  assert.equal(nav(page).prev.disabled, true, "previous must be disabled");
  assert.equal(nav(page).next.disabled, true, "next must be disabled");
  const why = page.one("nav-lock");
  assert.equal(why.hidden, false);
  assert.match(why.textContent, /Copy S1Q2 Answer/);
  assert.ok(page.one("question-nav").children.includes(why), "the reason must stand next to the buttons");
});

test("a typed change disables the navigation as the decider types", async () => {
  const page = fixturePage();
  page.all("option")[1].click();
  await copyWith(page, "copy-button");
  const correction = page.one("correction-input");
  correction.value = "ops wants one engine";
  correction.oninput();
  assert.equal(nav(page).next.disabled, true);
  assert.equal(page.one("nav-lock").hidden, false);
});

test("a copy of the answer on screen enables the navigation again", async () => {
  const page = fixturePage();
  page.all("option")[1].click();
  await copyWith(page, "copy-button");
  assert.equal(nav(page).next.disabled, false);
  assert.equal(nav(page).prev.disabled, false);
  assert.equal(page.one("nav-lock").hidden, true);
});

test("Copy All Answers enables the navigation again", async () => {
  const page = fixturePage();
  page.all("option")[1].click();
  await copyWith(page, "copy-all-button");
  assert.equal(nav(page).next.disabled, false);
  assert.equal(page.one("nav-lock").hidden, true);
});

test("an answer changed back to the one last copied enables the navigation without a copy", () => {
  const page = fixturePage();
  const option = () => page.all("option")[1];
  option().click();
  option().click();
  assert.equal(nav(page).next.disabled, false);
  assert.equal(page.one("nav-lock").hidden, true);
  assert.deepEqual(page.clipboard, []);
});

test("the page has no skip control", () => {
  const page = fixturePage();
  const buttons = [];
  const walk = (node) => {
    if (node.tagName === "BUTTON") buttons.push(node);
    for (const child of node.children ?? []) walk(child);
  };
  walk(page.app);
  assert.ok(buttons.length > 0, "the walk found no buttons at all");
  for (const button of buttons) {
    assert.doesNotMatch(button.textContent, /skip/i, `a button offers a skip: ${button.textContent}`);
  }
  assert.deepEqual(page.all("skip-button"), []);
  assert.deepEqual(page.all("question-controls"), []);
});
