// A run of the katas or of a suite leaves TMPDIR as it found it
// (skills#479, skills#514).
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

/** The path of the suite `name` in this directory. */
const suite = (name) => fileURLToPath(new URL(`./${name}`, import.meta.url));

/** The kata that fires; the name filter skips the others. */
const ONE_KATA = "65-identity-does-not-name-the-key";

/**
 * Run `file` under `node --test` with `tmpdir` as TMPDIR.
 *
 * @param {string} tmpdir the directory the run makes its directories under
 * @param {string} file the test file to run
 * @param {string[]} flags further `node --test` flags
 * @returns {import("node:child_process").SpawnSyncReturns<string>} the run
 */
function runTests(tmpdir, file, flags = []) {
  const env = { ...process.env, TMPDIR: tmpdir };
  // With this variable a `node --test` inside a test runs no file.
  delete env.NODE_TEST_CONTEXT;
  return spawnSync(process.execPath, ["--test", "--test-reporter=tap", ...flags, file], {
    encoding: "utf8",
    env,
  });
}

/**
 * Assert that a run of `file` passes and leaves TMPDIR as it found it.
 *
 * @param {string} file the test file to run
 * @param {RegExp} ran what the run's report holds when its tests ran
 * @param {string[]} flags further `node --test` flags
 * @throws when the run fails, runs no test, or leaves TMPDIR changed
 */
function assertLeavesTmpdir(file, ran, flags = []) {
  const tmpdir = fs.mkdtempSync(path.join(os.tmpdir(), "staging-cleanup-"));
  try {
    // Something the run did not make, which has to survive it.
    fs.writeFileSync(path.join(tmpdir, "kept"), "");
    const run = runTests(tmpdir, file, flags);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, ran, `no test ran:\n${run.stdout}`);
    assert.deepEqual(fs.readdirSync(tmpdir), ["kept"]);
  } finally {
    fs.rmSync(tmpdir, { recursive: true, force: true });
  }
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
  it("a run of the katas leaves TMPDIR as it found it", () => {
    assertLeavesTmpdir(RUNNER, /^# pass 1$/m, [`--test-name-pattern=${ONE_KATA}`]);
  });

  it("a run of the preflight suite leaves TMPDIR as it found it", () => {
    assertLeavesTmpdir(suite("test_preflight.mjs"), /^# pass [1-9]\d*$/m);
  });

  it("a run of the render suite leaves TMPDIR as it found it", () => {
    assertLeavesTmpdir(suite("test_render.mjs"), /^# pass [1-9]\d*$/m);
  });

  red.fails("a run of the answers suite leaves TMPDIR as it found it", () => {
    assertLeavesTmpdir(suite("test_answers.mjs"), /^# pass [1-9]\d*$/m);
  });
});
