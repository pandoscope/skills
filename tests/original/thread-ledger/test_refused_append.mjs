// A refused append writes nothing (skills#124).
//
// The session's URL file used to be written while the session was
// resolved, before any check of the append had run. Every test here
// compares the whole root, the `.git` directory included, before and
// after the refusal.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import {
  append,
  recordSessionUrl,
  resolveSession,
} from "../../../original/thread-ledger/ledger.mjs";
import { opened, throws, tempStore, writeLog, SKILL } from "./helpers.mjs";

const URL = "https://x.test/code/session_mine";
const NOTHING_WRITTEN = /Nothing was written/;

function sh(dir, ...args) {
  const result = spawnSync("git", ["-C", dir, ...args], { encoding: "utf8" });
  assert.equal(result.status, 0, `git ${args.join(" ")} failed:\n${result.stderr}`);
  return result.stdout;
}

/**
 * Every directory and file under `root`, with each file's bytes.
 *
 * @param {string} root the directory to read
 * @returns {Record<string, string>} path from `root` to "dir" or to the
 *   file's content in base64, in sorted order
 */
function snapshot(root) {
  const seen = {};
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const name = path.relative(root, full);
      if (entry.isDirectory()) {
        seen[name] = "dir";
        walk(full);
      } else {
        seen[name] = fs.readFileSync(full).toString("base64");
      }
    }
  };
  walk(root);
  return Object.fromEntries(Object.entries(seen).sort(([a], [b]) => a.localeCompare(b)));
}

/** A repository of its own on `main` with one commit and no ledger. */
function foreignRepo() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ledger-foreign-"));
  sh(root, "init", "-q", "-b", "main");
  sh(root, "config", "user.email", "t@example.test");
  sh(root, "config", "user.name", "t");
  fs.writeFileSync(path.join(root, "preferences.md"), "# Preferences\n");
  sh(root, "add", "-A");
  sh(root, "commit", "-q", "-m", "seed");
  return root;
}

/** A store of its own on `main` that logs one thread of another session. */
function storeRepo() {
  const root = foreignRepo();
  fs.mkdirSync(path.join(root, "ledger"));
  writeLog(root, "session_other", [
    { ...opened("t"), at: "2026-01-01T00:00:00+00:00", anchor: { session: "session_other", msg: 1 } },
  ]);
  sh(root, "add", "-A");
  sh(root, "commit", "-q", "-m", "a log");
  return root;
}

function cli(root, env, ...args) {
  return spawnSync(
    process.execPath,
    [path.join(SKILL, "ledger.mjs"), "--root", root, ...args],
    {
      encoding: "utf8",
      env: { PATH: process.env.PATH, HOME: fs.mkdtempSync(path.join(os.tmpdir(), "nohome-")), ...env },
    },
  );
}

/**
 * Run an append that must be refused, and require the root unchanged.
 *
 * @param {string} root the store the append names
 * @param {Record<string, string>} env variables added to the run
 * @param {string[]} args the arguments after `--root <root>`
 * @returns {string} the refusal, as stderr carried it
 */
function refusedLeavingTheRootAsItWas(root, env, args) {
  const before = snapshot(root);
  const result = cli(root, env, ...args);
  assert.notEqual(result.status, 0, `the append must be refused, and printed: ${result.stdout}`);
  assert.deepEqual(snapshot(root), before, "the refused append changed the root");
  return result.stderr;
}

const PROGRESS = ["append", "--ev", "progress", "--thread", "t", "--pct", "10", "--no-push"];

describe("ARefusedAppendWritesNothing", () => {
  // The measured incident: `--root .` in the decision store, which has
  // no ledger and sat on a session branch.
  it("the wrong-branch refusal leaves a repository without a ledger byte-for-byte unchanged", () => {
    const root = foreignRepo();
    sh(root, "checkout", "-q", "-b", "session/20260810T182512Z");
    const stderr = refusedLeavingTheRootAsItWas(root, {}, ["--session-url", URL, ...PROGRESS]);
    assert.match(stderr, /session\/20260810T182512Z/);
    assert.match(stderr, NOTHING_WRITTEN);
    assert.ok(!fs.existsSync(path.join(root, "ledger")), "no ledger directory may appear");
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("the wrong-branch refusal leaves a store byte-for-byte unchanged", () => {
    const root = storeRepo();
    sh(root, "checkout", "-q", "-b", "feature/unreviewed");
    const stderr = refusedLeavingTheRootAsItWas(root, {}, ["--session-url", URL, ...PROGRESS]);
    assert.match(stderr, NOTHING_WRITTEN);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("the refusal on a detached HEAD leaves the root unchanged", () => {
    const root = storeRepo();
    sh(root, "checkout", "-q", "--detach", "HEAD");
    const stderr = refusedLeavingTheRootAsItWas(root, {}, ["--session-url", URL, ...PROGRESS]);
    assert.match(stderr, /detached HEAD/);
    assert.match(stderr, NOTHING_WRITTEN);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("the wrong-branch refusal leaves the root unchanged when the environment names the session", () => {
    const root = foreignRepo();
    sh(root, "checkout", "-q", "-b", "session/other");
    const stderr = refusedLeavingTheRootAsItWas(root, { LEDGER_SESSION_URL: URL }, PROGRESS);
    assert.match(stderr, NOTHING_WRITTEN);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("an illegal transition on the default branch leaves the root unchanged", () => {
    const root = storeRepo();
    const stderr = refusedLeavingTheRootAsItWas(root, {}, [
      "--session-url", URL,
      "append", "--ev", "progress", "--thread", "never-opened", "--pct", "10", "--no-push",
    ]);
    assert.match(stderr, /never-opened/);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("an event the schema refuses leaves the root unchanged", () => {
    const root = storeRepo();
    refusedLeavingTheRootAsItWas(root, {}, [
      "--session-url", URL, "append", "--ev", "opened", "--thread", "u", "--no-push",
    ]);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("an event refused in a directory that is no repository leaves it unchanged", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ledger-plain-"));
    fs.writeFileSync(path.join(root, "notes.txt"), "kept\n");
    refusedLeavingTheRootAsItWas(root, {}, ["--session-url", URL, ...PROGRESS]);
    assert.ok(!fs.existsSync(path.join(root, "ledger")), "no ledger directory may appear");
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("the refusal of an append without an identity leaves the root unchanged", () => {
    const root = storeRepo();
    const stderr = refusedLeavingTheRootAsItWas(root, {}, PROGRESS);
    assert.match(stderr, NOTHING_WRITTEN);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("the refusal of a second inferred name leaves the root unchanged", () => {
    const root = storeRepo();
    const stderr = refusedLeavingTheRootAsItWas(root, {}, ["--session", "session_drifted", ...PROGRESS]);
    assert.match(stderr, /session_other/);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("the library's append refuses a stated identity off the default branch without writing", () => {
    // The Stop hook seals through this function, with the URL the
    // environment names.
    const root = foreignRepo();
    sh(root, "checkout", "-q", "-b", "session/other");
    const before = snapshot(root);
    throws(
      () => append(root, "session_mine", { ev: "sealed", diligence: {} }, null, URL, true),
      "Nothing was written",
    );
    assert.deepEqual(snapshot(root), before);
    fs.rmSync(root, { recursive: true, force: true });
  });
});

describe("ResolvingASessionWritesNothing", () => {
  // The Stop hook and `ledger references` resolve the session through
  // the same function as the append.
  it("a stated URL names the session and creates no file", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ledger-plain-"));
    assert.deepEqual(resolveSession(root, URL, null, null), ["session_mine", URL, true]);
    assert.deepEqual(snapshot(root), {});
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("a stated URL creates no file when the session is resolved for a write", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ledger-plain-"));
    assert.deepEqual(resolveSession(root, `${URL}\n`, null, null, { write: true }), ["session_mine", URL, true]);
    assert.deepEqual(snapshot(root), {});
    fs.rmSync(root, { recursive: true, force: true });
  });
});

describe("ALegalAppendRecordsTheStatedUrl", () => {
  const urlFile = (root) => path.join(root, "ledger", "session_mine.url");
  const OPENED = ["append", "--ev", "opened", "--thread", "u", "--title", "U", "--conversation-only"];

  it("the append writes the URL file beside the log it starts", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ledger-plain-"));
    const result = cli(root, {}, "--session-url", URL, ...OPENED, "--no-push");
    assert.equal(result.status, 0, `append refused: ${result.stderr}`);
    assert.equal(fs.readFileSync(urlFile(root), "utf8"), `${URL}\n`);
    assert.deepEqual(fs.readdirSync(path.join(root, "ledger")).sort(), ["session_mine.jsonl", "session_mine.url"]);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("the push carries the URL file with the event", () => {
    const root = storeRepo();
    const origin = fs.mkdtempSync(path.join(os.tmpdir(), "ledger-origin-"));
    sh(origin, "init", "-q", "--bare", "-b", "main");
    sh(root, "remote", "add", "origin", origin);
    sh(root, "push", "-q", "-u", "origin", "main");
    const result = cli(root, {}, "--session-url", URL, ...OPENED);
    assert.equal(result.status, 0, `append refused: ${result.stderr}`);
    assert.equal(sh(origin, "show", "main:ledger/session_mine.url"), `${URL}\n`);
    assert.equal(sh(root, "status", "--porcelain"), "", "nothing is left uncommitted");
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(origin, { recursive: true, force: true });
  });

  it("the library's append records the URL of a stated identity", () => {
    const root = tempStore();
    append(root, "session_mine", { ev: "opened", thread: "u", title: "U", conversation_only: true }, null, URL, true);
    assert.equal(fs.readFileSync(urlFile(root), "utf8"), `${URL}\n`);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("an append whose identity was not stated writes no URL file", () => {
    // Its URL, when it has one, was read from the file that is there.
    const root = tempStore();
    append(root, "session_mine", { ev: "opened", thread: "u", title: "U", conversation_only: true }, null, URL);
    assert.ok(!fs.existsSync(urlFile(root)));
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("a later run reads the recorded URL without being told it", () => {
    const root = tempStore();
    recordSessionUrl(root, "session_mine", URL);
    assert.equal(fs.readFileSync(urlFile(root), "utf8"), `${URL}\n`);
    assert.deepEqual(resolveSession(root, null, null, null), ["session_mine", URL, false]);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("recording creates the ledger directory of a store that has none", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ledger-plain-"));
    recordSessionUrl(root, "session_mine", URL);
    assert.equal(fs.readFileSync(urlFile(root), "utf8"), `${URL}\n`);
    fs.rmSync(root, { recursive: true, force: true });
  });
});
