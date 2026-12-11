// Tests for the grilling page's answer export (derived/grilling/render/answers.ts).
// The module is pure — no DOM — so the export shape is driven here directly,
// on view models built from the session fixture.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildViewModel } from "../../../derived/grilling/render/view-model.ts";
import { reasonPrompts, exportAnswer, answersSince } from "../../../derived/grilling/render/answers.ts";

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
 * The view model of the session fixture, freshly built.
 *
 * @returns {import("../../../derived/grilling/render/view-model.ts").SessionViewModel}
 */
function fixtureViewModel() {
  return buildViewModel(JSON.parse(readFileSync(join(HERE, "fixtures/session.json"), "utf8")));
}

// S1Q2 of the fixture: A1 "Inside the skill directory" has no if-clause,
// A2 "Separate npm package" has "other skills need the renderer too".
const S1Q2 = () => fixtureViewModel().questions[1];
// S1Q1: A1 "Postgres" (no if-clause), A2 "SQLite" ("single-writer stays guaranteed").
const S1Q1 = () => fixtureViewModel().questions[0];

test("the chosen option's if-clause is offered as why this one, the others' as why not", () => {
  const prompts = reasonPrompts(S1Q2(), 2);
  assert.deepEqual(prompts.chosenBecause, { slot: "A2", reason: "other skills need the renderer too" });
  assert.deepEqual(prompts.whyNot, [], "A1 has no if-clause, so nothing is offered as why not A1");

  const reversed = reasonPrompts(S1Q1(), 1);
  assert.equal(reversed.chosenBecause, undefined, "A1 Postgres has no if-clause to confirm");
  assert.deepEqual(reversed.whyNot, [{ slot: "A2", reason: "single-writer stays guaranteed" }]);
});

test("a free-text ruling offers no why-this-one, and every listed if-clause as why not", () => {
  const prompts = reasonPrompts(S1Q1(), 3);
  assert.equal(prompts.chosenBecause, undefined);
  assert.deepEqual(prompts.whyNot, [{ slot: "A2", reason: "single-writer stays guaranteed" }]);
});

test("the chosen option's if-clause cannot be exported as a rejection reason", () => {
  // The state a decider leaves after ticking A2's if-clause while A1 was
  // chosen, then switching to A2: the tick must not travel as a rejection.
  const exported = exportAnswer(S1Q2(), {
    chosen: 2,
    rejectionReasons: ["other skills need the renderer too"],
  });
  assert.deepEqual(exported, { answer: "A2" });
});

test("a reason equal to the chosen option's if-clause is not exported as a rejection, even from another slot", () => {
  // No rule forbids two options with one if-clause. A tick on A2's
  // "why not" box then carries A1's own if-clause, which the renderer
  // refuses among the rejection reasons of an answer that chose A1.
  const session = JSON.parse(readFileSync(join(HERE, "fixtures/session.json"), "utf8"));
  session.questions[0].options[0].ifClause = "single-writer stays guaranteed";
  const q = buildViewModel(session).questions[0];
  const exported = exportAnswer(q, { chosen: 1, rejectionReasons: ["single-writer stays guaranteed"] });
  assert.deepEqual(exported, { answer: "A1" });
});

test("a ticked reason for the chosen option exports as chosenBecause", () => {
  const exported = exportAnswer(S1Q2(), { chosen: 2, chosenBecause: "other skills need the renderer too" });
  assert.deepEqual(exported, { answer: "A2", chosenBecause: "other skills need the renderer too" });
});

test("a chosenBecause left over from another option is not exported", () => {
  const exported = exportAnswer(S1Q2(), { chosen: 1, chosenBecause: "other skills need the renderer too" });
  assert.deepEqual(exported, { answer: "A1" });
});

test('"A1, but use --patch" exports as chosen 1 with an amendment, not as the free-text slot', () => {
  const exported = exportAnswer(S1Q1(), { chosen: 1, amendment: "use `--patch`" });
  assert.deepEqual(exported, { answer: "A1", amendment: "use `--patch`" });
});

test("an amendment belongs to a listed option, never to the free-text slot", () => {
  const exported = exportAnswer(S1Q1(), { chosen: 3, freeText: "DuckDB", amendment: "use `--patch`" });
  assert.deepEqual(exported, { answer: "A3", freeText: "DuckDB" });
});

test("an open question exports nothing, a skipped one exports the skip", () => {
  assert.equal(exportAnswer(S1Q1(), {}), undefined);
  assert.deepEqual(exportAnswer(S1Q1(), { skipped: true }), { skipped: true });
});

test("exportAnswer keeps every field the page exported before", () => {
  const exported = exportAnswer(S1Q1(), {
    chosen: 3,
    freeText: "DuckDB, we already embed it elsewhere",
    rejectionReasons: ["single-writer stays guaranteed"],
    correction: "ops wants one engine",
    disconfirmedPreferences: ["prefer-boring-tech"],
  });
  assert.deepEqual(exported, {
    answer: "A3",
    freeText: "DuckDB, we already embed it elsewhere",
    rejectionReasons: ["single-writer stays guaranteed"],
    correction: "ops wants one engine",
    disconfirmedPreferences: ["prefer-boring-tech"],
  });
});

test("a copy carries only the answers new or changed since the last copy", () => {
  const copied = { S1Q1: { answer: "A1" }, S1Q2: { answer: "A2" } };
  const current = {
    S1Q1: { answer: "A1" },
    S1Q2: { answer: "A2", amendment: "pin the version" },
    S1Q3: { skipped: true },
  };
  assert.deepEqual(answersSince(current, copied), {
    S1Q2: { answer: "A2", amendment: "pin the version" },
    S1Q3: { skipped: true },
  });
});

test("a copy with nothing new or changed carries no answers", () => {
  const answers = { S1Q1: { answer: "A1", rejectionReasons: ["x", "y"] } };
  assert.deepEqual(answersSince(answers, structuredClone(answers)), {});
});

test("an answer cleared since the last copy travels as an empty entry", () => {
  // S1Q1 was copied as A2, then unselected; S1Q2 was copied as skipped,
  // then un-skipped. The agent's session JSON still holds both answers,
  // so the copy must say that they are gone.
  const copied = { S1Q1: { answer: "A2" }, S1Q2: { skipped: true }, S1Q3: { answer: "A1" } };
  const current = { S1Q3: { answer: "A1" } };
  assert.deepEqual(answersSince(current, copied), { S1Q1: {}, S1Q2: {} });
});

test("the first copy of a fresh session carries every answer", () => {
  const current = { S1Q1: { answer: "A2" } };
  assert.deepEqual(answersSince(current, {}), current);
});

test("a skipped question keeps its disconfirmed preferences in the export", () => {
  assert.deepEqual(exportAnswer(S1Q1(), { skipped: true, disconfirmedPreferences: ["prefer-boring-tech"] }), {
    disconfirmedPreferences: ["prefer-boring-tech"],
    skipped: true,
  });
});
