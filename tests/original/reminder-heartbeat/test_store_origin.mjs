// The heartbeat writes only to a clone of the store SESSION_MEMORY_URL names
// (skills#494).
//
// SESSION_MEMORY_ROOT names a directory. These cases hold what the hook and the
// recorder accept of it.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { git } from "../thread-ledger/reference_fixtures.mjs";
import { HEARTBEAT, SKILL, fire, readSpec, stage } from "./staging.mjs";

/** A turn with all its bookkeeping done, its store a plain directory. */
const CLEAN = "03-clean-turn";

const SESSION = "session_kata_clean";
const SESSION_URL = `https://claude.test/code/${SESSION}`;
const STORE = "fixture-owner/session-memory";
const OTHER = "fixture-owner/other-repo";

/** A bare repository in the staged directory, at `owner/repo`. */
function bareRepo(dir, name) {
  const bare = path.join(dir, ".origins", `${name}.git`);
  fs.mkdirSync(path.dirname(bare), { recursive: true });
  git(dir, "init", "-q", "--bare", "-b", "main", bare);
  return bare;
}

/**
 * Turn the kata's store into a clone with one pushed commit.
 *
 * @param {string} dir the staged kata
 * @param {string|null} name the `owner/repo` its origin names; null for no origin
 * @returns {string|null} the bare repository behind the origin
 */
function cloneStore(dir, name) {
  const store = path.join(dir, "store");
  git(store, "init", "-q", "-b", "main");
  git(store, "config", "user.name", "kata");
  git(store, "config", "user.email", "kata@example.test");
  git(store, "add", "-A");
  git(store, "commit", "-q", "-m", "seed");
  if (!name) return null;
  const bare = bareRepo(dir, name);
  git(store, "remote", "add", "origin", bare);
  git(store, "push", "-q", "-u", "origin", "main");
  return bare;
}

/** Run `ledger.mjs append` over the staged store, without a push. */
function append(dir, env, extra) {
  return spawnSync(
    process.execPath,
    [
      path.join(SKILL, "ledger.mjs"),
      ...["append", "--ev", "opened", "--thread", "a", "--title", "a", "--ticket", "o/r#1", "--no-push"],
      ...extra,
    ],
    {
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        HOME: path.join(dir, "home"),
        SESSION_MEMORY_ROOT: path.join(dir, "store"),
        ...env,
      },
    },
  );
}

/** Fire the Stop hook over the staged store. */
function stop(dir, env, extra = {}) {
  return fire(dir, { ...readSpec(dir), ...extra }, HEARTBEAT, env);
}

describe("What the store check leaves as it is (skills#494)", () => {
  it("seals into a clone of the store, also when the URL reaches it by another host", () => {
    // Managed environments rewrite remotes through proxies, so the recorder
    // compares the trailing owner/repo pair alone.
    const dir = stage(CLEAN);
    const bare = cloneStore(dir, STORE);
    const env = { SESSION_MEMORY_URL: `https://forge.test/${STORE}.git`, LEDGER_SESSION_URL: SESSION_URL };
    const result = stop(dir, env);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(git(bare, "log", "-1", "--format=%s", "main"), `ledger(${SESSION}): sealed`);
  });

  it("goes on with any clone when SESSION_MEMORY_URL is unset", () => {
    const dir = stage(CLEAN);
    const bare = cloneStore(dir, OTHER);
    const result = stop(dir, { LEDGER_SESSION_URL: SESSION_URL });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(git(bare, "log", "-1", "--format=%s", "main"), `ledger(${SESSION}): sealed`);
  });

  it("leaves `append --root` accepting a directory that is no git clone", () => {
    const dir = stage(CLEAN);
    const env = { SESSION_MEMORY_URL: path.join(dir, ".origins", `${STORE}.git`), LEDGER_SESSION_URL: SESSION_URL };
    const result = append(dir, env, ["--root", path.join(dir, "store")]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /"ev":"opened"/);
  });
});
