// Tests for sentences of the writing-skills file that each keep their
// own referent and leave explanations to the glossary.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SKILL = join(dirname(fileURLToPath(import.meta.url)), "../../../derived/writing-skills/SKILL.md");

/**
 * Finds the one line of the skill file that holds a phrase.
 *
 * @param {string} phrase - Text the line must hold.
 * @returns {string} The line without its indentation.
 * @throws {assert.AssertionError} When no line, or more than one, holds the phrase.
 */
function lineWith(phrase) {
  const found = readFileSync(SKILL, "utf8").split("\n").filter((line) => line.includes(phrase));
  assert.equal(found.length, 1, `lines holding ${JSON.stringify(phrase)} in ${SKILL}: ${JSON.stringify(found)}`);
  return found[0].trim();
}

test("the end-of-turn sentence names the script and the step beside it", () => {
  const line = lineWith("from an end-of-turn hook");
  assert.match(line, /`check\.sh`/);
  assert.match(line, /a skill's last step/);
  assert.doesNotMatch(line, /\balso\b/);
});

test("the copied-format sentence says whose format it means", () => {
  assert.match(lineWith("restated here"), /^A sibling's format restated here /);
});

test("the sentence on a split's description names the split", () => {
  assert.match(lineWith("costs **context load**"), /^The split adds a description\b/);
});

test("the user-invoked bullet leaves who reaches the skill to the glossary", () => {
  assert.doesNotMatch(lineWith("disable-model-invocation"), /human|reach/);
});

test("the later-reader sentence names the skill that the reader lacks", () => {
  const line = lineWith("The later reader");
  assert.match(line, /\ba skill posts\b/);
  assert.doesNotMatch(line, /\bthis skill\b/);
});

test("the model-invoked bullet leaves who reaches the skill to the glossary", () => {
  assert.doesNotMatch(lineWith("(glossary/model-invoked.md)"), /agent|another skill|reach|unprompted/);
});
