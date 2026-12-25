// What the Stop hook leaves in a store that refuses its write (skills#124).
//
// The branch guard answers "Nothing was written", so each test compares
// a snapshot of the whole store with the one taken before the hook ran.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { writeCache } from "../../../original/thread-ledger/references/cache.mjs";
import { snapshot } from "../thread-ledger/helpers.mjs";
import { git } from "../thread-ledger/reference_fixtures.mjs";
import { HEARTBEAT, fire, readSpec, stage, storeOf } from "./staging.mjs";

/** A turn whose checks all pass. */
const PASSING = "73-the-reply-ends-with-the-list";

const SESSION = "session_kata_clean";

/**
 * Stage `kata` with its store a repository on a feature branch, whose
 * local cache holds a turn of the session and whose log has no URL yet.
 *
 * @param {string} kata the kata to stage
 * @returns {{dir: string, store: string}}
 */
function storeOnFeatureBranch(kata) {
  const dir = stage(kata);
  const store = storeOf(dir, readSpec(dir));
  fs.rmSync(path.join(store, "ledger", `${SESSION}.url`));
  writeCache(store, { refs: {}, orders: {}, pulls: {}, lists: {}, turns: { [SESSION]: { key: "k", windows: [] } } });
  git(store, "init", "-q", "-b", "main");
  git(store, "config", "user.name", "kata");
  git(store, "config", "user.email", "kata@example.test");
  git(store, "add", "-A");
  git(store, "commit", "-q", "-m", "chore: seed the store");
  git(store, "checkout", "-q", "-b", "feature");
  return { dir, store };
}

/** Fire the Stop hook with the session's URL in its environment. */
function stop(dir, extra = {}) {
  return fire(dir, { ...readSpec(dir), session_url: `https://claude.test/code/${SESSION}`, ...extra }, HEARTBEAT);
}

describe("The Stop hook leaves a store that refuses its write unchanged (skills#124)", () => {
  it("when the seal is refused", () => {
    const { dir, store } = storeOnFeatureBranch(PASSING);
    const before = snapshot(store);
    const result = stop(dir);
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /not its default branch/);
    assert.match(result.stderr, /Nothing was written\./);
    assert.deepEqual(snapshot(store), before);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
