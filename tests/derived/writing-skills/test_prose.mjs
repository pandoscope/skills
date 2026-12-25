// Tests that the writing-skills and caveman skill files pass the prose
// check they point authors to: no F finding, and every H candidate
// either fixed or listed here as dismissed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const PROSE_CHECK = join(ROOT, "original/writing-prose/check.sh");
const SKILL_CHECK = join(ROOT, "derived/writing-skills/check.sh");

// Strict expected-failure helper, as in ../grilling/test_docs.mjs: the
// test PASSES only while its body fails.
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
 * Runs the prose check for the surface `skill` on one skill file.
 *
 * @param {string} skill - Folder name inside derived/.
 * @returns {{status: number, findings: string[]}} The exit code, and each
 *   finding as "<tier> <rule-id>: <text of the line it names>".
 */
function proseCheck(skill) {
  const file = join(ROOT, "derived", skill, "SKILL.md");
  const lines = readFileSync(file, "utf8").split("\n");
  const run = spawnSync(PROSE_CHECK, ["skill", file], { encoding: "utf8" });
  const findings = [...run.stdout.matchAll(/^.*:(\d+): ([FH] [a-z-]+): /gm)]
    .map(([, line, rule]) => `${rule}: ${lines[Number(line) - 1]}`);
  return { status: run.status, findings };
}

red.fails("writing-skills passes the prose check with no candidate left", () => {
  assert.deepEqual(proseCheck("writing-skills"), { status: 0, findings: [] });
});

// Both dismissed candidates count the commas of a plain enumeration,
// which states one fact.
test("caveman passes the prose check with only its dismissed candidates left", () => {
  assert.deepEqual(proseCheck("caveman"), {
    status: 0,
    findings: [
      "H one-fact: For files, docs, comments, commit messages and tracker text,",
      'H one-fact: hedging, "engaging" framing, meta-commentary, signposting.',
    ],
  });
});

test("writing-skills holds its approved ceiling of 2500 tokens", () => {
  const run = spawnSync(SKILL_CHECK, [join(ROOT, "derived/writing-skills")], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /approved ceiling of 2500$/m);
});
