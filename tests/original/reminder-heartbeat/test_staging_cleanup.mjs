// A run of the katas leaves TMPDIR as it found it (skills#479).
//
// The runner stages every kata while its tests are collected,
// so a run that a name filter narrows to one kata stages the others too.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const RUNNER = fileURLToPath(new URL("./test_katas.mjs", import.meta.url));

/** The kata that fires; the name filter skips the others. */
const ONE_KATA = "65-identity-does-not-name-the-key";

/**
 * Run the katas with `tmpdir` as TMPDIR, firing `ONE_KATA` alone.
 *
 * @param {string} tmpdir the directory the run stages under
 * @returns {import("node:child_process").SpawnSyncReturns<string>} the run
 */
function runKatas(tmpdir) {
  const env = { ...process.env, TMPDIR: tmpdir };
  // With this variable a `node --test` inside a test runs no file.
  delete env.NODE_TEST_CONTEXT;
  return spawnSync(
    process.execPath,
    ["--test", "--test-reporter=tap", `--test-name-pattern=${ONE_KATA}`, RUNNER],
    { encoding: "utf8", env },
  );
}

// Strict expected-failure helper, as in tests/derived/grilling/test_docs.mjs:
// the test PASSES only while its body fails.
const red = {
  fails(name, fn) {
    it(name, async () => {
      try {
        await fn();
      } catch {
        return;
      }
      throw new Error("red test unexpectedly passed — implement the behavior and unmark");
    });
  },
};

describe("StagingCleanup", () => {
  red.fails("a run of the katas leaves TMPDIR as it found it", () => {
    const tmpdir = fs.mkdtempSync(path.join(os.tmpdir(), "staging-cleanup-"));
    try {
      // Something the run did not make, which has to survive it.
      fs.writeFileSync(path.join(tmpdir, "kept"), "");
      const run = runKatas(tmpdir);
      assert.equal(run.status, 0, run.stdout + run.stderr);
      assert.match(run.stdout, /^# pass 1$/m, `no kata ran:\n${run.stdout}`);
      assert.deepEqual(fs.readdirSync(tmpdir), ["kept"]);
    } finally {
      fs.rmSync(tmpdir, { recursive: true, force: true });
    }
  });
});
