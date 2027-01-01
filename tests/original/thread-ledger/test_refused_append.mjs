// A refused append leaves its target as it was (skills#124).
//
// Each test compares a snapshot of the whole root, so "Nothing was
// written" is checked against the disk.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import { resolveSession } from "../../../original/thread-ledger/ledger.mjs";
import { opened, snapshot, tempStore, writeLog, SKILL } from "./helpers.mjs";

const URL_MINE = "https://x.test/code/session_mine";

const OPEN = ["--ev", "opened", "--thread", "u", "--title", "U", "--conversation-only"];

/** Run `ledger append` on `root` without a push, named by its session URL. */
function cliAppend(root, ...args) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "nohome-"));
  const run = spawnSync(
    process.execPath,
    [path.join(SKILL, "ledger.mjs"), "--root", root, "append", "--session-url", URL_MINE, "--no-push", ...args],
    { encoding: "utf8", env: { PATH: process.env.PATH, HOME: home } },
  );
  fs.rmSync(home, { recursive: true, force: true });
  return run;
}

/** git in `dir`, throwing on failure. */
function sh(dir, ...args) {
  const result = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8" });
  assert.equal(result.status, 0, `git ${args.join(" ")} failed:\n${result.stderr}`);
}

/** Another store's clone, on a session branch, with no ledger in it. */
function foreignClone() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ledger-foreign-"));
  sh(root, "init", "-q", "-b", "main");
  fs.writeFileSync(path.join(root, "preferences.md"), "# Preferences\n");
  sh(root, "add", "-A");
  sh(root, "-c", "user.email=t@example.test", "-c", "user.name=t", "commit", "-q", "-m", "seed");
  sh(root, "checkout", "-q", "-b", "session/20260810T182512Z");
  return root;
}

/** A store on no branch, whose one thread is completed. */
function completedStore() {
  const root = tempStore();
  writeLog(root, "session_other", [
    { ...opened("t"), at: "2026-01-01T00:00:00+00:00", anchor: { session: "session_other", msg: 1 } },
    { ev: "completed", thread: "t", at: "2026-01-02T00:00:00+00:00", anchor: { session: "session_other", msg: 2 } },
  ]);
  return root;
}

describe("A refused append leaves the root unchanged (skills#124)", () => {
  it("on the wrong branch of a repository without a ledger, where it says that nothing was written", () => {
    const root = foreignClone();
    const before = snapshot(root);
    const result = cliAppend(root, ...OPEN);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /not its default branch "main"/);
    assert.match(result.stderr, /Nothing was written\./);
    assert.deepEqual(snapshot(root), before);
    fs.rmSync(root, { recursive: true, force: true });
  });

  for (const [refusal, args, message] of [
    ["an illegal transition", ["--ev", "progress", "--thread", "t", "--pct", "30"], /illegal transition/],
    ["an unknown event", ["--ev", "finished", "--thread", "t"], /finished/],
    ["an opened event without a title", ["--ev", "opened", "--thread", "u", "--conversation-only"], /title/],
  ]) {
    it(`for ${refusal}`, () => {
      const root = completedStore();
      const before = snapshot(root);
      const result = cliAppend(root, ...args);
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, message);
      assert.deepEqual(snapshot(root), before);
      fs.rmSync(root, { recursive: true, force: true });
    });
  }

  it("for a log in the store that does not parse", () => {
    const root = completedStore();
    fs.appendFileSync(path.join(root, "ledger", "session_other.jsonl"), "{broken\n");
    const before = snapshot(root);
    const result = cliAppend(root, ...OPEN);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /is not valid JSON/);
    assert.deepEqual(snapshot(root), before);
    fs.rmSync(root, { recursive: true, force: true });
  });
});

describe("Only an accepted append records the session's URL (skills#124)", () => {
  it("records it in a root that has no ledger directory yet", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ledger-new-"));
    const result = cliAppend(root, ...OPEN);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(fs.readdirSync(path.join(root, "ledger")).sort(), ["session_mine.jsonl", "session_mine.url"]);
    assert.equal(fs.readFileSync(path.join(root, "ledger", "session_mine.url"), "utf8"), `${URL_MINE}\n`);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("writes nothing when a session is only resolved", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ledger-read-"));
    assert.deepEqual(resolveSession(root, URL_MINE, null, null), ["session_mine", URL_MINE, true]);
    assert.deepEqual(snapshot(root), {});
    fs.rmSync(root, { recursive: true, force: true });
  });
});
