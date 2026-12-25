// The recorder and the Stop hook's checker use one store clone (skills#122).
//
// The test builds a session root as the harness leaves one:
// a clone of the store under the root,
// and a `session.env` under HOME that names the root.
// The recorder and `context()` each run as a process on one environment.
// That environment carries no SESSION_MEMORY_ROOT,
// so each side has to find the clone itself.

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { describe, it } from "node:test";
import { pathToFileURL } from "node:url";

import { SKILL } from "./helpers.mjs";

const SESSION = "session_one_clone";

// A line of git's trace from a run that makes a repository.
const MAKES_A_REPOSITORY = /built-in: git (clone|init)\b/;

// Prints what the heartbeat's context() reads:
// the store it uses, and the events it finds there.
const CONTEXT_PROBE = `
  import { context } from ${JSON.stringify(pathToFileURL(path.join(SKILL, "context.mjs")).href)};
  const { root, events } = context({});
  process.stdout.write(JSON.stringify({ root, events }));
`;

/**
 * Build a session root with a clone of a bare store,
 * and the HOME whose `session.env` names that root.
 *
 * @returns {{base: string, clone: string, env: object, trace: string}}
 *   `base` is the directory that the caller removes;
 *   `clone` is the store's clone under the session root;
 *   `env` is the environment both sides run on;
 *   `trace` is the file that git logs to on `env`
 * @throws {Error} when git fails to build the store
 */
function sessionRootWithStore() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "one-clone-"));
  // No real store has this owner,
  // so a lookup that strays onto a real store fails on the origin check.
  const remote = path.join(base, "fixture-owner", "session-memory.git");
  const sessionRoot = path.join(base, "session");
  const clone = path.join(sessionRoot, "session-memory");
  const home = path.join(base, "home");
  const trace = path.join(base, "git-trace.log");

  const plain = { PATH: process.env.PATH, HOME: home };
  const git = (...args) => execFileSync("git", args, { env: plain, stdio: "pipe" });
  const author = ["-c", "user.name=fixture", "-c", "user.email=fixture@x.test"];
  git("init", "-q", "--bare", "-b", "main", remote);
  git("clone", "-q", remote, clone);
  git("-C", clone, ...author, "commit", "-q", "--allow-empty", "-m", "seed");
  git("-C", clone, "push", "-q", "origin", "HEAD:main");

  fs.mkdirSync(path.join(home, ".claude"), { recursive: true });
  fs.writeFileSync(path.join(home, ".claude", "session.env"), `SESSION_ROOT=${sessionRoot}\n`);

  const env = {
    ...plain,
    SESSION_MEMORY_URL: remote,
    LEDGER_SESSION_URL: `https://x.test/code/${SESSION}`,
    GIT_TRACE: trace,
  };
  return { base, clone, env, trace };
}

describe("RecorderAndHeartbeatUseOneClone", () => {
  it("an append without --root lands in the clone context() reads, and nothing is cloned", () => {
    const { base, clone, env, trace } = sessionRootWithStore();
    try {
      const append = spawnSync(
        process.execPath,
        [
          path.join(SKILL, "ledger.mjs"), "append",
          "--ev", "opened", "--thread", "one-clone", "--title", "one clone", "--ticket", "o/r#1",
        ],
        { encoding: "utf8", env },
      );
      assert.equal(append.status, 0, append.stderr);

      const heartbeat = spawnSync(
        process.execPath,
        ["--input-type=module", "--eval", CONTEXT_PROBE],
        { encoding: "utf8", env },
      );
      assert.equal(heartbeat.status, 0, heartbeat.stderr);
      const seen = JSON.parse(heartbeat.stdout);

      const log = path.join(clone, "ledger", `${SESSION}.jsonl`);
      assert.ok(fs.existsSync(log), "the recorder wrote outside the clone");
      assert.equal(seen.root, clone);
      assert.deepEqual(seen.events, [JSON.parse(append.stdout)]);

      const commands = fs.readFileSync(trace, "utf8");
      // The push line shows that git logged these runs,
      // so a trace without a clone line means that no clone was made.
      assert.match(commands, /built-in: git push /);
      assert.doesNotMatch(commands, MAKES_A_REPOSITORY);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });

  it("a `git init` with no argument counts as a repository being made", () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "bare-init-"));
    try {
      const trace = path.join(base, "git-trace.log");
      const env = { PATH: process.env.PATH, HOME: base, GIT_TRACE: trace };
      // git traces this run as `git init`, with nothing after the word.
      execFileSync("git", ["-C", base, "init"], { env, stdio: "pipe" });

      assert.match(fs.readFileSync(trace, "utf8"), MAKES_A_REPOSITORY);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });
});
