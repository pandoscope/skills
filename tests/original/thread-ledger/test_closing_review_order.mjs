// The copy of a review's result before its order is closed (skills#397).
//
// Closing an order's pull request deletes the order's branch,
// and a review's result file lives only there.
// SKILL.md states the copy as a step of closing, and these tests pin its sentences.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { SKILL } from "./helpers.mjs";

// Strict expected-failure helper: the test PASSES only while its body fails.
const red = {
  fails(name, fn) {
    it(name, () => {
      try {
        fn();
      } catch {
        return;
      }
      throw new Error("red test unexpectedly passed — implement the behavior and unmark");
    });
  },
};

/** SKILL.md with its semantic line breaks folded to spaces. */
function skillText() {
  return fs.readFileSync(path.join(SKILL, "SKILL.md"), "utf8").replace(/\s+/g, " ");
}

describe("SKILL.md on closing a review order (skills#397)", () => {
  red.fails("names the copy of the result file as a step before the order is closed", () => {
    const step =
      "the session that placed the order closes its waybill pull request. " +
      "Before it closes a review order, it copies the order's `results/<order>.json` " +
      "to `dispositions/findings/results/<order>.json` on the waybill's `main`, " +
      "and names the copy in the `findings:` line of the review's disposition file.";
    assert.ok(skillText().includes(step), `SKILL.md does not say: ${step}`);
  });

  red.fails("names a ref to read the result from that a later fetch does not move", () => {
    const source =
      "It fetches `refs/pull/<n>/head` of the order's pull request into a ref named for the order " +
      "and reads the file there, because a later fetch moves `FETCH_HEAD`.";
    assert.ok(skillText().includes(source), `SKILL.md does not say: ${source}`);
  });
});
