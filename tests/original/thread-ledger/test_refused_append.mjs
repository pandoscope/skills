// A refused append leaves the target root as it found it (skills#124).

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import { resolveSession } from "../../../original/thread-ledger/ledger.mjs";
import { SKILL, opened, snapshot, writeLog } from "./helpers.mjs";

const URL = "https://x.test/code/session_new";

// Strict expected-failure helper for node:test, which has no built-in
// one: the test passes only while its body fails.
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

function sh(dir, ...args) {
  const result = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8" });
  assert.equal(result.status, 0, `git ${args.join(" ")} failed:\n${result.stderr}`);
}

/** A clone on `main` that holds no ledger, as another store's clone does. */
function foreignRepository() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ledger-refused-"));
  sh(root, "init", "-q", "-b", "main");
  sh(root, "config", "user.email", "t@example.test");
  sh(root, "config", "user.name", "t");
  fs.writeFileSync(path.join(root, "README.md"), "a store with no ledger\n");
  sh(root, "add", "-A");
  sh(root, "commit", "-q", "-m", "seed");
  return root;
}

/** `ledger append` in `root`, by a conversation the store has not recorded. */
function cliAppend(root, ...event) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "nohome-"));
  const result = spawnSync(
    process.execPath,
    [path.join(SKILL, "ledger.mjs"), "--root", root, "append", ...event, "--session-url", URL, "--no-push"],
    { encoding: "utf8", env: { PATH: process.env.PATH, HOME: home } },
  );
  fs.rmSync(home, { recursive: true, force: true });
  return result;
}

const OPEN = ["--ev", "opened", "--thread", "t", "--title", "T", "--conversation-only"];

const REFUSALS = [
  {
    name: "on a feature branch, in a repository with no ledger",
    stage: (root) => sh(root, "checkout", "-q", "-b", "session/20260810"),
    event: OPEN,
    says: /not its default branch "main"[^]*Nothing was written/,
  },
  {
    name: "on a detached HEAD",
    stage: (root) => sh(root, "checkout", "-q", "--detach"),
    event: OPEN,
    says: /a detached HEAD[^]*Nothing was written/,
  },
  {
    name: "on the default branch, for an illegal transition",
    stage: (root) => {
      fs.mkdirSync(path.join(root, "ledger"));
      writeLog(root, "session_old", [
        { ...opened("t"), at: "2026-01-01T00:00:00+00:00" },
        { ev: "completed", thread: "t", at: "2026-01-01T00:01:00+00:00" },
      ]);
    },
    event: ["--ev", "progress", "--thread", "t", "--pct", "10"],
    says: /illegal transition/,
  },
  {
    name: "for an event without a title, in a repository with no ledger",
    stage: () => {},
    event: ["--ev", "opened", "--thread", "t", "--conversation-only"],
    says: /title/,
  },
];

describe("A refused append writes nothing", () => {
  for (const refusal of REFUSALS) {
    red.fails(`leaves the root byte for byte unchanged ${refusal.name}`, () => {
      const root = foreignRepository();
      try {
        refusal.stage(root);
        const before = snapshot(root);
        const result = cliAppend(root, ...refusal.event);
        assert.equal(result.status, 1, `the append must be refused:\n${result.stdout}${result.stderr}`);
        assert.match(result.stderr, refusal.says);
        assert.deepEqual(snapshot(root), before);
      } finally {
        fs.rmSync(root, { recursive: true, force: true });
      }
    });
  }

  // The Stop hook and `ledger references` state the URL and append
  // nothing through this call.
  red.fails("naming the conversation by its URL creates no file", () => {
    const root = foreignRepository();
    try {
      const before = snapshot(root);
      assert.deepEqual(resolveSession(root, URL, null, null), ["session_new", URL, true]);
      assert.deepEqual(snapshot(root), before);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("an accepted append records the URL beside the log", () => {
    const root = foreignRepository();
    try {
      const result = cliAppend(root, ...OPEN);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(fs.readFileSync(path.join(root, "ledger", "session_new.url"), "utf8"), `${URL}\n`);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
