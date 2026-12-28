// The heartbeat writes only to a clone of the store SESSION_MEMORY_URL names
// (skills#494), on the store's default branch (skills#506).
//
// SESSION_MEMORY_ROOT names a directory. With the URL set, the hook and the
// preflight accept that directory only where `ledger.mjs append` without
// `--root` accepts it, so each refusal case asks both over the same state.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { git } from "../thread-ledger/reference_fixtures.mjs";
import { HEARTBEAT, SKILL, fire, forgeEnv, readSpec, stage } from "./staging.mjs";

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

/** A clone of the store, taken off its default branch by `git checkout`. */
function checkedOut(dir, ...checkout) {
  const bare = cloneStore(dir, STORE);
  git(path.join(dir, "store"), "checkout", "-q", ...checkout);
  return bare;
}

/**
 * The states the recorder refuses, each with the words that name it.
 * `clone` builds the state and returns the bare repository behind it.
 */
const REFUSED = [
  {
    what: "a clone whose origin is not the store",
    clone: (dir) => cloneStore(dir, OTHER),
    says: [`"${OTHER}"`, `"${STORE}"`, "refusing to write to the wrong store"],
  },
  {
    what: "a directory that is no git clone",
    clone: () => null,
    says: ["no session-memory clone at"],
  },
  {
    what: "a clone without an origin",
    clone: (dir) => cloneStore(dir, null),
    says: ["No such remote 'origin'"],
  },
  {
    what: "a clone on a branch other than the default",
    clone: (dir) => checkedOut(dir, "-b", "feature"),
    says: ['on "feature"', 'not its default branch "main"'],
  },
  {
    what: "a clone on a detached HEAD",
    clone: (dir) => checkedOut(dir, "--detach"),
    says: ["on a detached HEAD", 'not its default branch "main"'],
  },
];

/** Every file under `root` with its content, git's own files included. */
function filesUnder(root) {
  return fs
    .readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort()
    .map((file) => [path.relative(root, file), fs.readFileSync(file, "base64")]);
}

/** A staged clean turn in the state `refused` builds, and what must not change. */
function staged(refused) {
  const dir = stage(CLEAN);
  const bare = refused.clone(dir);
  const env = { SESSION_MEMORY_URL: path.join(dir, ".origins", `${STORE}.git`), LEDGER_SESSION_URL: SESSION_URL };
  const written = () => ({
    store: filesUnder(path.join(dir, "store")),
    origin: bare ? git(bare, "log", "--format=%H", "main") : null,
  });
  return { dir, env, written };
}

/** What `ledger.mjs append` without `--root` says when it refuses. */
function recorderRefusal({ dir, env }) {
  const result = append(dir, env, []);
  assert.equal(result.status, 1, `append accepted the store:\n${result.stdout}${result.stderr}`);
  return result.stderr.replace(/^ledger: /, "").trim();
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

/** Run `heartbeat.mjs --preflight` over the staged store. */
function preflight(dir, env) {
  const stdin = JSON.stringify({
    hook_event_name: "Stop",
    session_id: "kata",
    transcript_path: path.join(dir, "transcript.jsonl"),
    cwd: dir,
    stop_hook_active: false,
  });
  return spawnSync(process.execPath, [HEARTBEAT, "--preflight"], {
    input: stdin,
    encoding: "utf8",
    env: {
      ...forgeEnv(dir),
      HOME: path.join(dir, "home"),
      SESSION_MEMORY_ROOT: path.join(dir, "store"),
      WORKSPACE_ROOT: path.join(dir, "workspace"),
      HEARTBEAT_REPO_ROOT: path.join(dir, "repos"),
      ...env,
    },
  });
}

/** Fire the Stop hook over the staged store. */
function stop(dir, env, extra = {}) {
  return fire(dir, { ...readSpec(dir), ...extra }, HEARTBEAT, env);
}

describe("The heartbeat refuses what the recorder refuses (skills#494)", () => {
  for (const refused of REFUSED) {
    it(`blocks once on ${refused.what}, and writes nothing to it`, () => {
      const state = staged(refused);
      const message = recorderRefusal(state);
      const before = state.written();
      const first = stop(state.dir, state.env);
      assert.equal(first.status, 2, `the turn was not blocked:\n${first.stderr}`);
      assert.ok(first.stderr.includes(message), `not the recorder's message ${message}:\n${first.stderr}`);
      for (const words of refused.says) assert.ok(first.stderr.includes(words), first.stderr);
      const second = stop(state.dir, state.env, { stop_hook_active: true });
      assert.equal(second.status, 0, `the turn was blocked twice:\n${second.stderr}`);
      assert.deepEqual(state.written(), before);
    });

    it(`fails a preflight on ${refused.what}, and writes nothing to it`, () => {
      const state = staged(refused);
      const message = recorderRefusal(state);
      const before = state.written();
      const result = preflight(state.dir, state.env);
      assert.equal(result.status, 1, `the preflight passed:\n${result.stdout}${result.stderr}`);
      assert.ok(result.stderr.includes(message), `not the recorder's message ${message}:\n${result.stderr}`);
      assert.deepEqual(state.written(), before);
    });
  }
});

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
