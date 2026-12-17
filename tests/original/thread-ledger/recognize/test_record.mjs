// The record of what earlier replies named (skills#411).
//
// Each case builds the record from earlier replies and a reference
// cache with `recordOf`, and reads what it holds or how a later reply
// resolves with it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { cacheOf, read, testEnv } from "./env.mjs";
import { RULES, recordOf } from "../../../../original/thread-ledger/references/recognize/index.mjs";

const SK = "pandoscope/skills";
const EM = "pandoscope/evidence-memory";

describe("RecordOfEarlierReplies", () => {
  it("holds an item an earlier reply qualified with a repository", () => {
    assert.ok(recordOf(["Merged evidence-memory#48."], testEnv(), cacheOf()).keys.has(`${EM}#48`));
  });

  it("holds an item an earlier reply named by a name near it, when the cache holds it as found", () => {
    const record = recordOf(["Then #50 in em."], testEnv(), cacheOf([`${EM}#50`]));
    assert.ok(record.keys.has(`${EM}#50`));
  });

  it("does not hold such an item that the cache lacks", () => {
    assert.ok(!recordOf(["Then #50 in em."], testEnv(), cacheOf()).keys.has(`${EM}#50`));
  });

  it("never counts a miss in the cache, however the reply named the item", () => {
    const cache = cacheOf([], [`${EM}#48`, `${EM}#50`]);
    const record = recordOf(["Merged evidence-memory#48; #50 in em."], testEnv(), cache);
    assert.deepEqual([...record.keys], []);
  });

  it("holds an order's subject", () => {
    assert.ok(recordOf(["Placed implement_build_opus_sk411_1b."], testEnv(), cacheOf()).keys.has("pandoscope/skills#411"));
  });

  it("holds an item outside the shortcode map that an earlier reply qualified (review finding 1 of sk413_4)", () => {
    const record = recordOf(["Merged other/thing#5 and https://github.com/x/y/issues/6."], testEnv(), cacheOf(["other/thing#5"]));
    assert.deepEqual([...record.keys].sort(), ["other/thing#5", "x/y#6"]);
  });

  it("never counts a guess, even when the cache holds the guessed item as found", () => {
    const record = recordOf(["Picked up sk#12. Then #77 is next."], testEnv(), cacheOf([`${SK}#77`]));
    assert.deepEqual([...record.keys], [`${SK}#12`]);
  });

  it("so one guess does not produce the next", () => {
    const earlier = ["Picked up sk#12. Then #77 is next."];
    assert.deepEqual(read("Then #77 is next.", earlier, cacheOf([`${SK}#77`])), [
      { text: "#77", repo: null, n: 77, sigil: "#", rule: RULES.none },
    ]);
  });

  it("never counts a miss in the cache outside the shortcode map", () => {
    const record = recordOf(["Merged other/thing#5."], testEnv(), cacheOf([], ["other/thing#5"]));
    assert.deepEqual([...record.keys], []);
  });
});
