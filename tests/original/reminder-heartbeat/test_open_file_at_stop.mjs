// The Stop check writes the open file (skills#401).
//
// The response check builds the turn's reference list on every Stop,
// from the store's cache and without a forge read. It writes the open
// tree it has just built to the file `ledger references` writes,
// `LEDGER_OPEN_PATH`, else `open-in-session.md` in the directory of
// clones, so the file is current at every turn's end without a model
// turn. A failed write changes no verdict; the check's detail names it.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { fire, readSpec, stage } from "./staging.mjs";

/** A turn that opened a thread for skills#99 and ran no `ledger references`; its reply passes. */
const PASSING = "73-the-reply-ends-with-the-list";

/** The same turn, whose reply leaves a reference out: the check blocks. */
const BLOCKING = "77-a-reference-left-out-of-the-list";

/** The compliance records the hook wrote. */
function records(dir) {
  return fs
    .readFileSync(path.join(dir, "home", ".claude", "reminder-compliance.jsonl"), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
}

/** The response check's verdict in the newest record. */
function responseVerdict(dir) {
  const verdicts = records(dir).at(-1).verdicts;
  return verdicts.find((verdict) => verdict.check === "response-hygiene");
}

/** The tree a written open file holds, after its heading and the line that says when. */
function treeIn(file) {
  const lines = fs.readFileSync(file, "utf8").split("\n");
  assert.equal(lines[0], "# Open in the session", lines.join("\n"));
  assert.match(lines[2], /^Written at \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z\.$/);
  return lines.slice(4).join("\n");
}

/**
 * Stage `kata`, fire the hook once with the spec's fields and `extra`, and return what it did.
 *
 * @param {string} kata the kata to stage
 * @param {object} [extra] fields that override the kata's spec
 * @param {(dir: string) => void} [prepare] run on the staged directory before the fire
 * @param {object} [env] variables for the hook, an undefined value leaving one out
 */
function fireOnce(kata, extra = {}, prepare = () => {}, env = {}) {
  const dir = stage(kata);
  prepare(dir);
  const spec = { ...readSpec(dir), ...extra };
  const result = fire(dir, spec, undefined, env);
  const verdicts = records(dir)
    .at(-1)
    .verdicts.map(({ check, verdict }) => ({ check, verdict }));
  return { dir, result, verdicts };
}

describe("The Stop check writes the open file (skills#401)", () => {
  it("leaves the open file with the current tree after a turn that ran no `ledger references`", () => {
    const { dir, result } = fireOnce(PASSING);
    assert.equal(result.status, 0, result.stderr);
    const file = path.join(dir, "repos", "open-in-session.md");
    assert.ok(fs.existsSync(file), "the Stop wrote no open file");
    assert.equal(
      treeIn(file),
      ["- hygiene-rollout", "  - [skills#99](https://github.com/pandoscope/skills/issues/99)", ""].join("\n"),
    );
  });

  it("writes the open file on a Stop that blocks, too", () => {
    const { dir, result } = fireOnce(BLOCKING);
    assert.equal(result.status, 2, result.stderr);
    assert.match(treeIn(path.join(dir, "repos", "open-in-session.md")), /^- hygiene-rollout\n/);
  });

  it("writes to the file LEDGER_OPEN_PATH names", () => {
    const { dir, result } = fireOnce(PASSING, { open_path: "elsewhere/open.md" });
    assert.equal(result.status, 0, result.stderr);
    assert.match(treeIn(path.join(dir, "elsewhere", "open.md")), /^- hygiene-rollout\n/);
    assert.ok(!fs.existsSync(path.join(dir, "repos", "open-in-session.md")), "the default file stays unwritten");
  });

  for (const kata of [PASSING, BLOCKING]) {
    it(`changes no verdict when the open path cannot be written, and names the failure in the detail (${kata})`, () => {
      const written = fireOnce(kata);
      // A file where the open file's directory belongs.
      const unwritable = fireOnce(kata, { open_path: "a-file/open.md" }, (dir) => {
        fs.writeFileSync(path.join(dir, "a-file"), "not a directory\n");
      });
      assert.equal(unwritable.result.status, written.result.status, unwritable.result.stderr);
      assert.equal(unwritable.result.stderr, written.result.stderr);
      assert.deepEqual(unwritable.verdicts, written.verdicts);
      const detail = responseVerdict(unwritable.dir).detail;
      assert.ok(detail.includes(path.join(unwritable.dir, "a-file", "open.md")), detail);
      assert.match(detail, /not written/);
      assert.match(detail, /ENOTDIR|EEXIST/);
    });
  }

  it("names a missing place for the open file in the detail, and changes no verdict", () => {
    const written = fireOnce(PASSING);
    const unplaced = fireOnce(PASSING, {}, () => {}, { HEARTBEAT_REPO_ROOT: undefined });
    assert.equal(unplaced.result.status, 0, unplaced.result.stderr);
    const verdict = responseVerdict(unplaced.dir);
    assert.equal(verdict.verdict, responseVerdict(written.dir).verdict);
    assert.match(verdict.detail, /open file is not written: neither LEDGER_OPEN_PATH nor HEARTBEAT_REPO_ROOT is set/);
  });

  it("makes no directory of clones that does not exist, and names it in the detail", () => {
    const { dir } = fireOnce(PASSING, { repo_root: "typo-does-not-exist" });
    assert.ok(!fs.existsSync(path.join(dir, "typo-does-not-exist")), "the Stop made the directory of clones");
    const verdict = responseVerdict(dir);
    assert.ok(verdict.detail.includes(path.join(dir, "typo-does-not-exist")), verdict.detail);
    assert.match(verdict.detail, /open file is not written/);
  });
});
