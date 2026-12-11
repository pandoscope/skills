// The turn's reference list — `ledger references` (skills#342).
//
// The command builds the list from the turn's transcript and the
// ledger, and the Stop hook compares the reply's ending against the
// same function. These tests spawn the CLI as a session would.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { SKILL, tempStore, writeLog } from "./helpers.mjs";

const LEDGER = path.join(SKILL, "ledger.mjs");
const URL = "https://claude.test/code/session_refs";
const SESSION = "session_refs";
const TURN = "2026-12-10T10:00:00.000Z";

function git(cwd, ...args) {
  const result = spawnSync("git", ["-C", cwd, ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@example.test",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@example.test",
    },
  });
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

/**
 * A session root: the store, a waybill map beside it, one clone.
 *
 * Returns the paths and a commit hash of the clone whose 7-character
 * prefix holds a letter, as a hash written in prose does.
 */
function sessionRoot(events) {
  const store = tempStore();
  const top = path.dirname(store);
  const base = path.join(top, `refs-${path.basename(store)}`);
  fs.mkdirSync(base);
  fs.renameSync(store, path.join(base, "store"));
  const root = path.join(base, "store");
  writeLog(root, SESSION, events);
  fs.writeFileSync(path.join(root, "ledger", `${SESSION}.url`), `${URL}\n`);
  fs.mkdirSync(path.join(base, "waybill"));
  fs.writeFileSync(
    path.join(base, "waybill", "shortcodes.json"),
    JSON.stringify({ sk: "pandoscope/skills" }),
  );
  const clone = path.join(base, "repos", "skills");
  fs.mkdirSync(clone, { recursive: true });
  git(clone, "init", "-q", "-b", "main");
  let hash = "";
  for (let n = 0; !/[a-f]/.test(hash.slice(0, 7)); n += 1) {
    fs.writeFileSync(path.join(clone, "f.txt"), `${n}\n`);
    git(clone, "add", "-A");
    git(clone, "commit", "-q", "-m", `chore: ${n}`);
    hash = git(clone, "rev-parse", "HEAD");
  }
  return { base, root, repos: path.join(base, "repos"), hash };
}

function opened(at, extra = {}) {
  return {
    ev: "opened",
    thread: "fix-it",
    title: "Fix it",
    ticket: "pandoscope/skills#12",
    at,
    anchor: { session: SESSION, msg: 2, url: URL },
    ...extra,
  };
}

function text(at, body) {
  return { type: "assistant", timestamp: at, message: { role: "assistant", content: [{ type: "text", text: body }] } };
}

function toolUse(at, id) {
  return {
    type: "assistant",
    timestamp: at,
    message: { role: "assistant", content: [{ type: "tool_use", id, name: "Bash", input: { command: "true" } }] },
  };
}

function toolResult(at, id) {
  return {
    type: "user",
    timestamp: at,
    message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] },
  };
}

function transcriptOf(base, records) {
  const file = path.join(base, "transcript.jsonl");
  const user = { type: "user", timestamp: TURN, message: { role: "user", content: "Go." } };
  fs.writeFileSync(file, [user, ...records].map((r) => JSON.stringify(r)).join("\n") + "\n");
  return file;
}

/** The hook's compliance log under the session's home, holding `records`. */
function complianceLog(base, records) {
  const dir = path.join(base, ".claude");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "reminder-compliance.jsonl"),
    records.map((record) => JSON.stringify({ session: SESSION, ...record })).join("\n") + "\n",
  );
}

function references(env, args) {
  return spawnSync(process.execPath, [LEDGER, ...args], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, HOME: env.base, ...env.extra },
  });
}

describe("ReferenceList", () => {
  it("prints a shortcode ref, a bare number and a commit hash as links under their thread", () => {
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")]);
    const short = s.hash.slice(0, 7);
    const transcript = transcriptOf(s.base, [
      text("2026-12-10T10:01:00.000Z", `Picked up sk#12; #34 blocks it, and ${short} is the fix.`),
      toolUse("2026-12-10T10:01:01.000Z", "t1"),
      toolResult("2026-12-10T10:01:02.000Z", "t1"),
    ]);
    const result = references(s, [
      "--root", s.root, "--session-url", URL, "--transcript", transcript,
      "references", "--repos", s.repos,
    ]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(
      result.stdout,
      [
        "**References this turn**",
        "",
        "- new thread: fix-it",
        "  - [sk#12](https://github.com/pandoscope/skills/issues/12)",
        "  - [sk#34](https://github.com/pandoscope/skills/issues/34)",
        `  - [sk@${short}](https://github.com/pandoscope/skills/commit/${s.hash})`,
        "",
      ].join("\n"),
    );
  });

  it("prints nothing for a turn with no reference and no active thread", () => {
    const s = sessionRoot([opened("2026-12-10T09:00:00+00:00")]);
    const transcript = transcriptOf(s.base, [
      text("2026-12-10T10:01:00.000Z", "Looked around; nothing to touch."),
      toolUse("2026-12-10T10:01:01.000Z", "t1"),
      toolResult("2026-12-10T10:01:02.000Z", "t1"),
    ]);
    const result = references(s, [
      "--root", s.root, "--session-url", URL, "--transcript", transcript,
      "references", "--repos", s.repos,
    ]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "");
  });

  it("reads the turn's work up to its last tool call, not the reply after it", () => {
    // The reply carries the list; a reference only the reply names was
    // not part of the work the list reports.
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")]);
    const transcript = transcriptOf(s.base, [
      toolUse("2026-12-10T10:01:01.000Z", "t1"),
      toolResult("2026-12-10T10:01:02.000Z", "t1"),
      text("2026-12-10T10:02:00.000Z", "Done; sk#77 is next."),
    ]);
    const result = references(s, [
      "--root", s.root, "--session-url", URL, "--transcript", transcript,
      "references", "--repos", s.repos,
    ]);
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stdout, /sk#77/);
    assert.match(result.stdout, /\[sk#12\]/);
  });

  it("links a comment and a pull request the ledger records under the thread", () => {
    const s = sessionRoot([
      opened("2026-12-10T10:00:05+00:00"),
      { ev: "progress", thread: "fix-it", pct: 50, pr: "pandoscope/skills#40", at: "2026-12-10T10:00:30+00:00", anchor: { session: SESSION, msg: 2, url: URL } },
    ]);
    const comment = "https://github.com/pandoscope/skills/issues/12#issuecomment-555";
    const transcript = transcriptOf(s.base, [
      text("2026-12-10T10:01:00.000Z", `Answered at ${comment}.`),
      toolUse("2026-12-10T10:01:01.000Z", "t1"),
      toolResult("2026-12-10T10:01:02.000Z", "t1"),
    ]);
    const result = references(s, [
      "--root", s.root, "--session-url", URL, "--transcript", transcript,
      "references", "--repos", s.repos,
    ]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /  - \[sk!40\]\(https:\/\/github\.com\/pandoscope\/skills\/pull\/40\)/);
    assert.match(result.stdout, new RegExp(`  - \\[sk#12 comment\\]\\(${comment.replaceAll(/[.?]/g, "\\$&")}\\)`));
  });

  it("lists the whole turn after the hook blocked it (skills#360)", () => {
    // The block's feedback reaches the transcript as a user turn; the
    // turn still began where the blocking Stop recorded it.
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")]);
    const short = s.hash.slice(0, 7);
    const transcript = transcriptOf(s.base, [
      text("2026-12-10T10:01:00.000Z", `Picked up sk#12; #34 blocks it, and ${short} is the fix.`),
      toolUse("2026-12-10T10:01:01.000Z", "t1"),
      toolResult("2026-12-10T10:01:02.000Z", "t1"),
      text("2026-12-10T10:02:00.000Z", "Done."),
      { type: "user", timestamp: "2026-12-10T10:02:30.000Z", message: { role: "user", content: "Stop hook feedback: end the reply with the list." } },
    ]);
    complianceLog(s.base, [{ msg: 1, turnKey: TURN, outcome: "blocked" }]);
    const result = references(s, [
      "--root", s.root, "--session-url", URL, "--transcript", transcript,
      "references", "--repos", s.repos,
    ]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(
      result.stdout,
      [
        "**References this turn**",
        "",
        "- new thread: fix-it",
        "  - [sk#12](https://github.com/pandoscope/skills/issues/12)",
        "  - [sk#34](https://github.com/pandoscope/skills/issues/34)",
        `  - [sk@${short}](https://github.com/pandoscope/skills/commit/${s.hash})`,
        "",
      ].join("\n"),
    );
  });

  it("lists the turn from the last user turn when the hook has not blocked it", () => {
    // The log holds the previous turn's seal; the principal spoke since.
    const s = sessionRoot([opened("2026-12-10T09:00:05+00:00")]);
    const transcript = transcriptOf(s.base, [
      text("2026-12-10T10:01:00.000Z", "Picked up sk#12."),
      toolUse("2026-12-10T10:01:01.000Z", "t1"),
      toolResult("2026-12-10T10:01:02.000Z", "t1"),
      text("2026-12-10T10:02:00.000Z", "Done."),
      { type: "user", timestamp: "2026-12-10T10:03:00.000Z", message: { role: "user", content: "Now sk#77." } },
      toolUse("2026-12-10T10:03:30.000Z", "t2"),
      toolResult("2026-12-10T10:03:31.000Z", "t2"),
    ]);
    complianceLog(s.base, [{ msg: 1, turnKey: TURN, outcome: "sealed" }]);
    const result = references(s, [
      "--root", s.root, "--session-url", URL, "--transcript", transcript,
      "references", "--repos", s.repos,
    ]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "");
  });

  it("holds the turn to the threads its own session wrote to (skills#353)", () => {
    // A pull of the store brings in the close-loop's events stamped
    // inside the turn: one closes a thread of another session, one
    // closes this session's earlier thread when its ticket closed.
    // Neither is an event this session wrote in the turn.
    const s = sessionRoot([
      opened("2026-12-10T09:00:00+00:00", { thread: "old-one", title: "Old one", ticket: "pandoscope/skills#20" }),
      opened("2026-12-10T10:00:05+00:00"),
    ]);
    writeLog(s.root, "session_other", [
      { ...opened("2026-12-10T08:00:00+00:00", { thread: "theirs", title: "Theirs", ticket: "pandoscope/skills#30" }), anchor: { session: "session_other", msg: 1, url: "https://claude.test/code/session_other" } },
    ]);
    writeLog(s.root, "bot", [
      { ev: "completed", thread: "old-one", note: "pandoscope/skills#20 closed", by: "bot", at: "2026-12-10T10:00:40+00:00", anchor: { session: "bot" } },
      { ev: "completed", thread: "theirs", note: "pandoscope/skills#30 closed", by: "bot", at: "2026-12-10T10:00:50+00:00", anchor: { session: "bot" } },
    ]);
    const transcript = transcriptOf(s.base, [
      text("2026-12-10T10:01:00.000Z", "Picked up sk#12."),
      toolUse("2026-12-10T10:01:01.000Z", "t1"),
      toolResult("2026-12-10T10:01:02.000Z", "t1"),
    ]);
    const result = references(s, [
      "--root", s.root, "--session-url", URL, "--transcript", transcript,
      "references", "--repos", s.repos,
    ]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(
      result.stdout,
      [
        "**References this turn**",
        "",
        "- new thread: fix-it",
        "  - [sk#12](https://github.com/pandoscope/skills/issues/12)",
        "",
      ].join("\n"),
    );
  });

  it("fails without a clone directory to look commits up in", () => {
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")]);
    const transcript = transcriptOf(s.base, []);
    const result = references(s, [
      "--root", s.root, "--session-url", URL, "--transcript", transcript, "references",
    ]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /references needs --repos/);
  });

  it("fails without the waybill's shortcode map", () => {
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")]);
    fs.rmSync(path.join(s.base, "waybill"), { recursive: true });
    const transcript = transcriptOf(s.base, []);
    const result = references(s, [
      "--root", s.root, "--session-url", URL, "--transcript", transcript,
      "references", "--repos", s.repos,
    ]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /no waybill shortcode map/);
  });
});
