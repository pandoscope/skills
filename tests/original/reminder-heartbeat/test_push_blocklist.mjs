// The push-blocklist check's scope (skills#337).
//
// The scan guards pushes to other repositories only. The rendered page
// and the memory stores are private and read by the principal alone,
// so a term in them is not a term leaving; scanning them blocked every
// turn on a store URL an append-only event reproduces on each render.
//
// Unit tests over `checkPushBlocklist` with a hand-built context, so
// each case names exactly the clones and the page the check sees. The
// whole-hook path stays in the katas (46, 47).

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { checkPushBlocklist } from "../../../original/thread-ledger/checks/git-state.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILL_MD = path.join(HERE, "../../../original/thread-ledger/SKILL.md");
const STORE_VARIABLES = ["SESSION_MEMORY_URL", "DECISION_MEMORY_URL", "EVIDENCE_MEMORY_URL"];
const SCANNED_VARIABLES = [...STORE_VARIABLES, "PUSH_BLOCKLIST"];

const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: "test",
  GIT_AUTHOR_EMAIL: "test@example.test",
  GIT_COMMITTER_NAME: "test",
  GIT_COMMITTER_EMAIL: "test@example.test",
};

function git(dir, ...args) {
  return execFileSync("git", ["-C", dir, ...args], {
    encoding: "utf8",
    env: GIT_ENV,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

/**
 * A clone with a pushed seed commit and one unpushed commit whose diff
 * carries `text`.
 *
 * @param {string} root directory the clone and its bare origin go under
 * @param {string} name the clone's directory name
 * @param {string} text the line the unpushed commit adds
 * @param {string} [origin] the URL `origin` is set to after the push;
 *   default the bare repository it was pushed to
 * @returns {{name: string, path: string, origin: string}} the clone, in
 *   the shape `ctx.clones` holds
 */
function cloneWithOutgoing(root, name, text, origin) {
  const bare = path.join(root, ".origins", `${name}.git`);
  const work = path.join(root, "repos", name);
  fs.mkdirSync(path.dirname(bare), { recursive: true });
  execFileSync("git", ["init", "-q", "--bare", bare]);
  execFileSync("git", ["init", "-q", "-b", "claude/test", work]);
  git(work, "remote", "add", "origin", bare);
  fs.writeFileSync(path.join(work, "README.md"), "seed\n");
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "chore: seed");
  git(work, "push", "-q", "-u", "origin", "claude/test");
  fs.appendFileSync(path.join(work, "README.md"), `${text}\n`);
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "docs: the outgoing line");
  const url = origin ?? bare;
  if (url !== bare) git(work, "remote", "set-url", "origin", url);
  return { name, path: work, origin: url };
}

describe("push-blocklist scans pushes to other repositories only (skills#337)", () => {
  let root;
  let saved;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "push-blocklist-"));
    saved = Object.fromEntries(SCANNED_VARIABLES.map((name) => [name, process.env[name]]));
    for (const name of SCANNED_VARIABLES) delete process.env[name];
  });

  afterEach(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("passes a rendered page that carries a blocked term", () => {
    process.env.PUSH_BLOCKLIST = "hunter2|the-codename";
    process.env.SESSION_MEMORY_URL = "https://forge.example/owner/session-memory";
    const page = path.join(root, "page.html");
    fs.writeFileSync(
      page,
      "<p>rollout of the-codename continues</p>\n" +
        "<p>store at https://forge.example/owner/session-memory</p>\n",
    );
    const result = checkPushBlocklist({ clones: [], renderPath: page });
    assert.equal(result.verdict, "pass", result.detail);
  });

  for (const variable of STORE_VARIABLES) {
    it(`passes an outgoing commit carrying a blocked term in the clone ${variable} names`, () => {
      process.env.PUSH_BLOCKLIST = "hunter2";
      const store = cloneWithOutgoing(root, "store", "placeholder");
      process.env[variable] = store.origin;
      fs.appendFileSync(path.join(store.path, "README.md"), `${store.origin} hunter2\n`);
      git(store.path, "commit", "-q", "-am", "docs: name the store");
      const result = checkPushBlocklist({ clones: [store], renderPath: null });
      assert.equal(result.verdict, "pass", result.detail);
    });
  }

  it("matches a store clone whose origin a proxy rewrote to the same owner/repo", () => {
    const url = "https://forge.example/owner/decision-memory";
    process.env.DECISION_MEMORY_URL = url;
    const store = cloneWithOutgoing(
      root,
      "decision-memory",
      `the store is ${url}`,
      "http://proxy@127.0.0.1:9/git/owner/decision-memory.git",
    );
    const result = checkPushBlocklist({ clones: [store], renderPath: null });
    assert.equal(result.verdict, "pass", result.detail);
  });

  it("fails an outgoing commit carrying a blocked term in any other clone, naming the source only", () => {
    const url = "https://forge.example/owner/decision-memory";
    process.env.DECISION_MEMORY_URL = url;
    const store = cloneWithOutgoing(root, "decision-memory", "clean", url);
    const other = cloneWithOutgoing(root, "skills", `store: ${url}`);
    const result = checkPushBlocklist({ clones: [store, other], renderPath: null });
    assert.equal(result.verdict, "fail");
    assert.match(result.reason, /the outgoing diff in skills carries the value of DECISION_MEMORY_URL/);
    assert.doesNotMatch(result.reason, /in decision-memory carries/);
    assert.ok(!result.reason.includes(url), "the reason must never print the value");
    assert.ok(!result.detail.includes(url), "the detail must never print the value");
  });

  it("names no rendered page and no re-render in its reason", () => {
    process.env.PUSH_BLOCKLIST = "hunter2";
    const page = path.join(root, "page.html");
    fs.writeFileSync(page, "<p>hunter2</p>\n");
    const other = cloneWithOutgoing(root, "skills", "hunter2");
    const result = checkPushBlocklist({ clones: [other], renderPath: page });
    assert.equal(result.verdict, "fail");
    assert.doesNotMatch(result.reason, /render/i);
    assert.doesNotMatch(result.detail, /render/i);
  });

  it("stays unconfigured with no store URL variable and no PUSH_BLOCKLIST", () => {
    const other = cloneWithOutgoing(root, "skills", "anything at all");
    const page = path.join(root, "page.html");
    fs.writeFileSync(page, "<p>anything</p>\n");
    const result = checkPushBlocklist({ clones: [other], renderPath: page });
    assert.equal(result.verdict, "unconfigured");
  });
});

describe("SKILL.md describes the scan's scope (skills#337)", () => {
  it("names no rendered page as a scanned source", () => {
    const text = fs.readFileSync(SKILL_MD, "utf8");
    const start = text.indexOf("**Nothing outgoing carries a blocked term.**");
    assert.ok(start >= 0, "SKILL.md lost the paragraph on the blocked-term scan");
    const paragraph = text.slice(start, text.indexOf("\n\n", start));
    assert.doesNotMatch(paragraph, /render/i);
  });
});
