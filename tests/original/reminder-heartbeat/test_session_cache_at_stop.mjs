// The turn's end pushes the session's part of the reference cache (skills#459).
//
// A container reset comes without warning, so the file is pushed at
// every turn's end, sealed or released, and each session writes only
// its own.

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { snapshot } from "../thread-ledger/helpers.mjs";
import { fakeGh, git, issue } from "../thread-ledger/reference_fixtures.mjs";
import { HEARTBEAT, SKILL, fire, readSpec, stage } from "./staging.mjs";

/** A turn whose reply passes, with a waybill beside the store. */
const PASSING = "73-the-reply-ends-with-the-list";

/** The same turn, whose reply leaves a reference out. */
const BLOCKING = "77-a-reference-left-out-of-the-list";

const SESSION = "session_kata_clean";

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

function urlOf(session) {
  return `https://claude.test/code/${session}`;
}

/** Where a session's part stands in the store. */
function partOf(session) {
  return `cache/sessions/${session}.json`;
}

/**
 * Stage `kata` with its store a clone of `origin`, and as `session`.
 *
 * @param {string} kata the kata to stage
 * @param {{session?: string, origin?: string}} [options] the session's log name; a
 *   bare store another staged session already pushed to
 * @returns {{dir: string, store: string, origin: string, session: string}}
 */
function stagedStore(kata, { session = SESSION, origin } = {}) {
  const dir = stage(kata);
  const store = path.join(dir, "store");
  const seed = path.join(dir, "store-seed");
  fs.renameSync(store, seed);
  let bare = origin;
  if (!bare) {
    bare = path.join(dir, ".origins", "session-store.git");
    git(dir, "init", "-q", "--bare", "-b", "main", bare);
  }
  git(dir, "clone", "-q", bare, store);
  git(store, "config", "user.name", "kata");
  git(store, "config", "user.email", "kata@example.test");
  fs.mkdirSync(path.join(store, "ledger"), { recursive: true });
  for (const kind of ["jsonl", "url"]) {
    const text = fs.readFileSync(path.join(seed, "ledger", `${SESSION}.${kind}`), "utf8");
    fs.writeFileSync(path.join(store, "ledger", `${session}.${kind}`), text.replaceAll(SESSION, session));
  }
  git(store, "add", "-A");
  git(store, "commit", "-q", "-m", "chore: seed the store");
  git(store, "push", "-q", "-u", "origin", "HEAD:main");
  return { dir, store, origin: bare, session };
}

/** Run `ledger references` for a staged session, as the turn's last step. */
function listReferences({ dir, store, session }) {
  const bin = fakeGh(path.join(dir, "bin"), {
    "repos/pandoscope/skills/issues/99": issue(99, "Roll the hygiene rules out"),
    "repos/pandoscope/skills/issues/97": issue(97, "Hygiene rules, part one", "closed"),
  });
  const args = ["--root", store, "--session-url", urlOf(session), "--transcript", path.join(dir, "transcript.jsonl")];
  const result = spawnSync(
    process.execPath,
    [path.join(SKILL, "ledger.mjs"), ...args, "references", "--repos", path.join(dir, "repos")],
    { encoding: "utf8", env: { PATH: `${bin}${path.delimiter}${process.env.PATH}`, HOME: path.join(dir, "home") } },
  );
  assert.equal(result.status, 0, result.stderr);
}

/** Fire the Stop hook for a staged session. */
function stop({ dir, session }, extra = {}, env = {}) {
  return fire(dir, { ...readSpec(dir), session_url: urlOf(session), ...extra }, HEARTBEAT, env);
}

/** What the store's remote holds at `file`, parsed. */
function pushed({ origin }, file) {
  return JSON.parse(git(origin, "show", `main:${file}`));
}

/** The files the store's remote holds. */
function pushedFiles({ origin }) {
  return git(origin, "ls-tree", "-r", "--name-only", "main").split("\n");
}

describe("The turn's end pushes the session's part of the reference cache (skills#459)", () => {
  it("holds the session's file in the store after one turn", () => {
    const s = stagedStore(PASSING);
    listReferences(s);
    const result = stop(s);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(pushedFiles(s).includes(partOf(SESSION)), pushedFiles(s).join("\n"));
    assert.equal(pushed(s, partOf(SESSION)).refs["pandoscope/skills#99"].title, "Roll the hygiene rules out");
    assert.equal(git(s.store, "status", "--porcelain"), "");
  });

  it("pushes no local cache file", () => {
    const s = stagedStore(PASSING);
    listReferences(s);
    assert.equal(stop(s).status, 0);
    assert.deepEqual(pushedFiles(s).filter((name) => name.startsWith("cache/")), [partOf(SESSION)]);
  });

  it("pushes the file of a turn that is released unsealed", () => {
    const s = stagedStore(BLOCKING);
    listReferences(s);
    const result = stop(s, { stop_hook_active: true });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /released UNSEALED/);
    assert.ok(pushedFiles(s).includes(partOf(SESSION)), pushedFiles(s).join("\n"));
  });

  it("pushes the file of an observed turn that would have been blocked", () => {
    const s = stagedStore(BLOCKING);
    listReferences(s);
    const result = stop(s, { observe: true });
    assert.equal(result.status, 0, result.stderr);
    assert.ok(pushedFiles(s).includes(partOf(SESSION)), pushedFiles(s).join("\n"));
  });

  it("adds no commit for an unsealed turn whose file did not change", () => {
    const s = stagedStore(BLOCKING);
    listReferences(s);
    stop(s, { stop_hook_active: true });
    assert.ok(pushedFiles(s).includes(partOf(SESSION)), pushedFiles(s).join("\n"));
    const head = git(s.origin, "rev-parse", "main");
    stop(s, { stop_hook_active: true });
    assert.equal(git(s.origin, "rev-parse", "main"), head);
  });

  it("keeps the stored file on a turn of a new container that ran no list", () => {
    const s = stagedStore(PASSING);
    listReferences(s);
    assert.equal(stop(s).status, 0);
    const before = pushed(s, partOf(SESSION));
    fs.rmSync(path.join(s.store, "cache", "references.json"));
    const result = stop(s);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(pushed(s, partOf(SESSION)), before);
  });

  it("names a push that failed on stderr, and ends the turn", () => {
    for (const [kata, extra] of [[PASSING, {}], [BLOCKING, { stop_hook_active: true }]]) {
      const s = stagedStore(kata);
      listReferences(s);
      git(s.store, "remote", "set-url", "origin", path.join(s.dir, "gone.git"));
      const result = stop(s, extra);
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stderr, /reference cache .* did not reach the store's remote/);
    }
  });

  it("pushes a refused file at the next turn's end, although the file did not change", () => {
    const s = stagedStore(BLOCKING);
    listReferences(s);
    git(s.store, "remote", "set-url", "origin", path.join(s.dir, "gone.git"));
    assert.equal(stop(s, { stop_hook_active: true }).status, 0);
    const head = git(s.store, "rev-parse", "HEAD");
    assert.ok(!pushedFiles(s).includes(partOf(SESSION)), pushedFiles(s).join("\n"));
    git(s.store, "remote", "set-url", "origin", s.origin);
    const result = stop(s, { stop_hook_active: true });
    assert.equal(result.status, 0, result.stderr);
    assert.ok(pushedFiles(s).includes(partOf(SESSION)), pushedFiles(s).join("\n"));
    assert.equal(git(s.origin, "rev-parse", "main"), head);
  });

  it("names the refused push again on stderr while the remote still lacks the file", () => {
    const s = stagedStore(BLOCKING);
    listReferences(s);
    git(s.store, "remote", "set-url", "origin", path.join(s.dir, "gone.git"));
    stop(s, { stop_hook_active: true });
    const result = stop(s, { stop_hook_active: true });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /reference cache .* did not reach the store's remote/);
  });

  it("pushes nothing from a store that is not on its default branch", () => {
    const s = stagedStore(BLOCKING);
    listReferences(s);
    git(s.store, "checkout", "-q", "-b", "feature");
    git(s.store, "commit", "-q", "--allow-empty", "-m", "feat: unreviewed");
    const head = git(s.origin, "rev-parse", "main");
    const result = stop(s, { stop_hook_active: true });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /not its default branch/);
    assert.equal(git(s.origin, "rev-parse", "main"), head);
  });

  red.fails("leaves a store off its default branch byte for byte unchanged when it refuses the seal (skills#124)", () => {
    const s = stagedStore(PASSING);
    listReferences(s);
    git(s.store, "rm", "-q", `ledger/${SESSION}.url`);
    git(s.store, "commit", "-q", "-m", "chore: record no URL");
    git(s.store, "checkout", "-q", "-b", "feature");
    const before = snapshot(s.store);
    const result = stop(s);
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /not its default branch "main"[^]*Nothing was written/);
    assert.deepEqual(snapshot(s.store), before);
  });

  it("writes one file per session when two sessions end their turns at the same time", async () => {
    const a = stagedStore(PASSING);
    const b = stagedStore(PASSING, { session: "session_kata_other", origin: a.origin });
    git(a.store, "pull", "-q", "--ff-only");
    listReferences(a);
    listReferences(b);
    const ends = await Promise.all([a, b].map(stopAsync));
    for (const { status, stderr } of ends) assert.equal(status, 0, stderr);
    const files = pushedFiles(a).filter((name) => name.startsWith("cache/"));
    assert.deepEqual(files, [partOf("session_kata_clean"), partOf("session_kata_other")]);
    for (const { session } of [a, b]) {
      assert.deepEqual(Object.keys(pushed(a, partOf(session)).turns), [session]);
      const commits = git(a.origin, "log", "--format=%s", "main", "--", partOf(session)).split("\n");
      assert.deepEqual(commits, [`ledger(${session}): sealed`]);
    }
  });
});

/** Fire the Stop hook without waiting for it, so two can run at once. */
function stopAsync({ dir, store, session }) {
  const env = {
    PATH: process.env.PATH,
    HOME: path.join(dir, "home"),
    SESSION_MEMORY_ROOT: store,
    WORKSPACE_ROOT: path.join(dir, "workspace"),
    HEARTBEAT_REPO_ROOT: path.join(dir, "repos"),
    LEDGER_SESSION_URL: urlOf(session),
  };
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [HEARTBEAT], { env, stdio: ["pipe", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, stderr }));
    child.stdin.end(
      JSON.stringify({ hook_event_name: "Stop", session_id: "kata", transcript_path: path.join(dir, "transcript.jsonl"), cwd: dir, stop_hook_active: false }),
    );
  });
}
