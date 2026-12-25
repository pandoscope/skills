// A kata that needs a GnuPG home passes with a long TMPDIR (skills#476).
//
// The runner stages a kata under TMPDIR, and gpg-agent cannot start in a GnuPG
// home whose socket path is longer than the system allows.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import { KATAS, stage } from "./staging.mjs";

/** The TMPDIR length the ticket's acceptance names. */
const LONG = 80;

/** The names of the katas whose `setup.sh` builds a GnuPG home. */
function gnupgKatas() {
  return fs
    .readdirSync(KATAS)
    .filter((name) => {
      const setup = path.join(KATAS, name, "setup.sh");
      return fs.existsSync(setup) && fs.readFileSync(setup, "utf8").includes("GNUPGHOME");
    })
    .sort();
}

/**
 * Run `body` with TMPDIR naming a directory whose path is at least `LONG`
 * characters long, then restore TMPDIR and remove that directory.
 *
 * @param {() => void} body what to run
 * @throws whatever `body` throws
 */
function withLongTmpdir(body) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "long-tmpdir-"));
  const long = path.join(base, "a".repeat(Math.max(1, LONG - base.length - 1)));
  fs.mkdirSync(long);
  const before = process.env.TMPDIR;
  process.env.TMPDIR = long;
  try {
    body();
  } finally {
    if (before === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = before;
    fs.rmSync(base, { recursive: true, force: true });
  }
}

/**
 * The signing key a staged kata configures, as gpg lists it from the kata's
 * home: the hook runs with that HOME and no GNUPGHOME.
 *
 * @param {string} dir a staged kata
 * @returns {import("node:child_process").SpawnSyncReturns<string>} the listing
 */
function signingKeyOf(dir) {
  const home = path.join(dir, "home");
  const configured = spawnSync(
    "git",
    ["config", "--file", path.join(home, ".gitconfig"), "user.signingkey"],
    { encoding: "utf8" },
  );
  assert.equal(configured.status, 0, `${dir}: no user.signingkey: ${configured.stderr}`);
  return spawnSync("gpg", ["--batch", "--with-colons", "--list-keys", configured.stdout.trim()], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, HOME: home },
  });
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

describe("LongTmpdir", () => {
  red.fails("stages every kata with a GnuPG home under a long TMPDIR, its signing key readable", () => {
    const names = gnupgKatas();
    assert.ok(names.length > 0, `no kata under ${KATAS} builds a GnuPG home`);
    for (const name of names) {
      withLongTmpdir(() => {
        const listed = signingKeyOf(stage(name));
        assert.equal(listed.status, 0, `${name}: gpg --list-keys failed:\n${listed.stderr}`);
        assert.match(listed.stdout, /^uid:/m, `${name}: the signing key carries no uid`);
      });
    }
  });
});
