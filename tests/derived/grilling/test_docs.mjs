// Tests that the grilling skill's reference files say what the page now
// exports: the agent reads these files, not the page's source, to know
// what a pasted answer means and how it is recorded.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SKILL_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../derived/grilling");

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
 * One reference file of the skill, with its line breaks folded to spaces
 * so a phrase matches across semantic line breaks.
 *
 * @param {string} name - File name inside derived/grilling/.
 * @returns {string} The file's text on one line.
 */
function skillFile(name) {
  return readFileSync(join(SKILL_DIR, name), "utf8").replace(/\s*\n\s*/g, " ");
}

test("reading.md says how an amended hit counts in the hit rates", () => {
  const reading = skillFile("reading.md");
  assert.match(reading, /`amendment`/, "the answer state list must name amendment");
  assert.match(reading, /\*\*Amendment\*\*/, "an amendment must be read as an event of its own");
  assert.match(reading, /amended hit/, "an amended pick of the prediction slot must be named an amended hit");
  assert.match(
    reading,
    /Amended hits are a stream of their own in the hit rates/,
    "the hit-rate section must give amended hits a stream of their own, as pandoscope/skills#324 asks",
  );
});

test("recording.md keeps an amended hit out of the plain hits and their rule confirmations", () => {
  const recording = skillFile("recording.md");
  assert.match(recording, /counts it as a plain hit and confirms the prediction's rules/, "must say what the store does with it");
  assert.match(recording, /amended hits as a stream of their own/, "the session PR must report them apart");
  assert.match(recording, /reverts the confirmations/, "the confirmations a plain hit earns must not stand");
  assert.match(recording, /agentic-engineering-template#368/, "must name the store's ticket");
});

test("reading.md reads chosenBecause as the ruling's reason, apart from the rejection reasons", () => {
  const reading = skillFile("reading.md");
  assert.match(reading, /`chosenBecause`[^.]*the ruling's reason/);
  assert.match(reading, /`rejectionReasons`[^.]*why the other options lost/);
});

test("reading.md lets no choice alone turn the chosen if-clause into a reason", () => {
  const reading = skillFile("reading.md");
  assert.doesNotMatch(
    reading,
    /confirms that option's if-clause as the operative rejection reason/,
    "the old rule reads the chosen if-clause as a rejection reason without a tick",
  );
  assert.match(reading, /The choice alone confirms no reason/);
});

test("recording.md records chosenBecause as the ruling's reason and keeps the amendment", () => {
  const recording = skillFile("recording.md");
  assert.match(recording, /`chosenBecause`[^.]*`operative_reason`/, "chosenBecause must map to the record's operative reason");
  assert.match(recording, /`amendment`[^.]*record/, "the amendment must stay on the record");
});

test("the skill names the page's copy buttons and what each paste carries", () => {
  for (const name of ["SKILL.md", "reading.md"]) {
    const text = skillFile(name);
    assert.match(text, /"Copy S«s»Q«q» Answer"[^.]*the question on screen/, `${name} must name the first button and what it copies`);
    assert.match(text, /"Copy All Answers"[^.]*every answer/, `${name} must name the second button and what it copies`);
    assert.doesNotMatch(text, /Copy new answers|Copy whole session|new or changed since the last copy/, `${name} names a copy the page no longer has`);
  }
  assert.match(skillFile("reading.md"), /questions the paste does not name keep their answers/);
});

test("the skill's reading instructions name no skip control on the page", () => {
  for (const name of ["SKILL.md", "reading.md"]) {
    assert.doesNotMatch(skillFile(name), /skip (this question|button|control)|"Skip/i, `${name} names a skip control`);
  }
});

test("reading.md says that an empty entry in a paste clears the answer", () => {
  assert.match(skillFile("reading.md"), /An empty entry `\{\}` clears that question's answer/);
});

test("format.md and SKILL.md tell the agent to keep the agenda current", () => {
  assert.match(skillFile("format.md"), /`agenda`/);
  assert.match(skillFile("SKILL.md"), /`agenda`/);
});

test("the skill's first step states the store mode before any question", () => {
  const skill = skillFile("SKILL.md");
  const steps = skill.slice(skill.indexOf("## Steps"));
  assert.match(steps, /^## Steps 1\. `resolve-store\.sh mode`/, "the mode report must be step 1");
  assert.match(steps, /before the first question/, "the mode must be stated before any question");
  assert.match(
    steps,
    /go on, fix the configuration, or clear the backlog/,
    "mode none or blocked recording must put the three choices to the principal, as pandoscope/skills#325 asks",
  );
});

test("recording.md lets the principal decide on an unmerged backlog", () => {
  const recording = skillFile("recording.md");
  assert.doesNotMatch(recording, /Do not open a grilling session while/, "the flat refusal predates the principal's choice");
  assert.match(recording, /`resolve-store\.sh mode`/);
});

test("recording.md takes the ticket's rulings from the renderer", () => {
  const recording = skillFile("recording.md");
  assert.match(recording, /`render\.ts <session\.json> --ticket`/, "the rulings section must come from the session, as pandoscope/skills#327 asks");
});

/**
 * One numbered step of SKILL.md, from its number to the next step's.
 *
 * @param {number} n - The step's number.
 * @returns {string} The step's text on one line.
 */
function skillStep(n) {
  const skill = skillFile("SKILL.md");
  const steps = skill.slice(skill.indexOf("## Steps"), skill.indexOf("## Question rules"));
  const start = steps.indexOf(` ${n}. `);
  const end = steps.indexOf(` ${n + 1}. `);
  assert.ok(start >= 0, `SKILL.md must have a step ${n}`);
  return steps.slice(start, end < 0 ? undefined : end);
}

test("SKILL.md says that going on from an unresolved clone is mode none", () => {
  assert.match(
    skillStep(2),
    /clone does not resolve and principal goes on → mode none/,
    "the script offers 'go on in mode none'; the steps must define it, or step 3 runs `preferences` on no clone",
  );
});

test("SKILL.md holds back the records at session end while the backlog is unmerged", () => {
  assert.match(
    skillStep(8),
    /went on over an unmerged backlog[^.]*records wait until (it|the backlog) merges/,
    "step 8 must not record over the backlog that step 2 and recording.md hold the records back for",
  );
});

// pandoscope/skills#368: a session cites a preference by its rule id, and
// the text rides along for the reader. The agent learns the citation form
// from these files, so they must teach the id, not the verbatim line.
test("SKILL.md and format.md teach the citation by rule id", () => {
  const skill = skillFile("SKILL.md");
  const format = skillFile("format.md");
  for (const [name, text] of [["SKILL.md", skill], ["format.md", format]]) {
    assert.match(text, /rule id/, `${name} must name the rule id as the citation`);
    assert.doesNotMatch(text, /verbatim store line|store line verbatim|verbatim line of the store/, `${name} must not ask for the store's line verbatim`);
  }
  assert.match(format, /\{ ?"id"/, "format.md must show a preference entry carrying its id");
  assert.match(format, /not compared/, "format.md must say the riding text is not compared");
});

test("recording.md names the store ticket its tally and bumps wait on to read ids", () => {
  const recording = skillFile("recording.md");
  assert.match(recording, /agentic-engineering-template#373/, "must name the store's ticket");
  assert.match(recording, /rules_cited/, "must say the record's citations are the rule ids");
});

// pandoscope/skills#379: the lineage shows every rule's id and full text,
// so a session carries the text of every preference it cites or considers.
test("SKILL.md and format.md say the rule text is required", () => {
  for (const name of ["SKILL.md", "format.md"]) {
    assert.match(skillFile(name), /text is required/, `${name} must say each preference's text is required`);
  }
});
