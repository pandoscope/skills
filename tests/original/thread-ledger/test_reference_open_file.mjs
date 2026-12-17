// What is open in the session goes to a file (skills#394).
//
// `ledger references` writes the open tree as markdown to the file
// `LEDGER_OPEN_PATH` names, else to `open-in-session.md` in the
// directory of clones, and prints one line that names the file and the
// number of tickets it holds, then **This turn**. The reply no longer
// carries the open tree, so it does not fill the context turn after turn.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import {
  git,
  issue,
  text,
  toolResult,
  toolUse,
  openFile,
  openTree,
  opened,
  references,
  sessionRoot,
  transcriptOf,
  turnPart,
  work,
} from "./reference_fixtures.mjs";
import { SKILL } from "./helpers.mjs";

const SK12 = "[sk#12](https://github.com/pandoscope/skills/issues/12)";
const SK34 = "[sk#34](https://github.com/pandoscope/skills/issues/34)";
const SK56 = "[sk#56](https://github.com/pandoscope/skills/issues/56)";

const REPLIES = {
  "repos/pandoscope/skills/issues/12": issue(12, "Fix it"),
  "repos/pandoscope/skills/issues/34": issue(34, "Blocker"),
  "repos/pandoscope/skills/issues/56": issue(56, "Later"),
};

/** The open tree of three threads holding sk#12, sk#34 and sk#56. */
const TREE = [
  "### fix-it",
  "",
  `- ${SK12} - Fix it`,
  "",
  "### unblock",
  "",
  `- ${SK34} - Blocker`,
  "",
  "### later",
  "",
  `- ${SK56} - Later`,
  "",
].join("\n");

/** A session of three threads from an earlier turn, and a turn that named one of their tickets. */
function session() {
  const s = sessionRoot(
    [
      opened("2026-12-10T09:00:05+00:00"),
      opened("2026-12-10T09:00:06+00:00", { thread: "unblock", title: "Unblock", ticket: "pandoscope/skills#34" }),
      opened("2026-12-10T09:00:07+00:00", { thread: "later", title: "Later", ticket: "pandoscope/skills#56" }),
    ],
    { replies: REPLIES },
  );
  const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Picked up sk#34.", "t1"));
  return { s, transcript };
}

/** The line the command prints above **This turn**. */
function fileLine(stdout) {
  const lines = stdout.split("\n");
  assert.equal(lines[1], "", stdout);
  assert.equal(lines[2], "**This turn**", stdout);
  return lines[0];
}

describe("The open tree in a file", () => {
  it("writes the open tree to the file and prints only the line that names it and **This turn**", () => {
    const { s, transcript } = session();
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(openTree(result), TREE);
    assert.equal(fileLine(result.stdout), `Open in the session: 3 tickets in \`${openFile(s)}\``);
    assert.equal(
      result.stdout,
      [
        `Open in the session: 3 tickets in \`${openFile(s)}\``,
        "",
        "**This turn**",
        "",
        "- unblock",
        `  - OPEN: ${SK34} - Blocker`,
        "",
      ].join("\n"),
    );
    for (const line of TREE.split("\n").filter((line) => line.startsWith("  - "))) {
      if (line.includes("sk#34")) continue;
      assert.ok(!result.stdout.includes(line), `the output holds a line of the open tree: ${line}`);
    }
    assert.doesNotMatch(result.stdout, /\*\*Open in the session\*\*/);
  });

  it("writes to the file LEDGER_OPEN_PATH names, making its directory", () => {
    const { s, transcript } = session();
    const file = path.join(s.base, "elsewhere", "open.md");
    const result = references(s, transcript, { LEDGER_OPEN_PATH: file });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(openTree(result), TREE);
    assert.equal(fileLine(result.stdout), `Open in the session: 3 tickets in \`${file}\``);
    assert.ok(!fs.existsSync(openFile(s)), "the default file stays unwritten");
  });

  it("counts one ticket in the singular", () => {
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")], { replies: REPLIES });
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Picked up sk#12.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(fileLine(result.stdout), `Open in the session: 1 ticket in \`${openFile(s)}\``);
  });

  it("leaves the file's tree unchanged on a second run in a turn that changed nothing", () => {
    const { s, transcript } = session();
    const first = references(s, transcript);
    assert.equal(first.status, 0, first.stderr);
    const second = references(s, transcript);
    assert.equal(second.status, 0, second.stderr);
    assert.equal(openTree(second), openTree(first));
    assert.equal(second.stdout, first.stdout);
  });

  it("adds the file to the exclude list of the work tree it is in, so it shows as no change", () => {
    const { s, transcript } = session();
    const work = path.join(s.base, "work");
    fs.mkdirSync(path.join(work, "sub"), { recursive: true });
    git(work, "init", "-q", "-b", "main");
    const file = path.join(work, "sub", "open-in-session.md");
    const result = references(s, transcript, { LEDGER_OPEN_PATH: file });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(openTree(result), TREE);
    assert.equal(git(work, "status", "--porcelain", "--untracked-files=all"), "");
    const exclude = fs.readFileSync(path.join(work, ".git", "info", "exclude"), "utf8").split("\n");
    assert.ok(exclude.includes("/sub/open-in-session.md"), exclude.join("\n"));
    const again = references(s, transcript, { LEDGER_OPEN_PATH: file });
    assert.equal(again.status, 0, again.stderr);
    const after = fs.readFileSync(path.join(work, ".git", "info", "exclude"), "utf8").split("\n");
    assert.equal(after.filter((line) => line === "/sub/open-in-session.md").length, 1, "the name is added once");
  });

  it("adds the default file to the exclude list when the clones' directory is a work tree", () => {
    const { s, transcript } = session();
    git(s.repos, "init", "-q", "-b", "main");
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const untracked = git(s.repos, "status", "--porcelain", "--untracked-files=all").split("\n");
    assert.ok(!untracked.some((line) => line.includes("open-in-session.md")), untracked.join("\n"));
  });

  it("names a file it cannot write in the printed line, and exits 0", () => {
    const { s, transcript } = session();
    const blocker = path.join(s.base, "a-file");
    fs.writeFileSync(blocker, "not a directory\n");
    const file = path.join(blocker, "open.md");
    const result = references(s, transcript, { LEDGER_OPEN_PATH: file });
    assert.equal(result.status, 0, result.stderr);
    const line = fileLine(result.stdout);
    assert.ok(line.startsWith(`Open in the session: 3 tickets, not written to \`${file}\`: `), line);
    assert.match(line, /ENOTDIR|EEXIST/);
    assert.match(turnPart(result.stdout), /sk#34/);
  });
});

/** A session with no thread, and a turn that named nothing: its turn part is empty. */
function emptyTurn() {
  const s = sessionRoot([], { replies: REPLIES });
  const transcript = transcriptOf(s.base, [
    text("2026-12-10T10:01:00.000Z", "Looked around; nothing to touch."),
    toolUse("2026-12-10T10:01:01.000Z", "t1"),
    toolResult("2026-12-10T10:01:02.000Z", "t1"),
  ]);
  return { s, transcript };
}

describe("The open file's failures (skills#401)", () => {
  it("prints the line that names an unwritten file when the turn part is empty, and exits 0", () => {
    const { s, transcript } = emptyTurn();
    const blocker = path.join(s.base, "a-file");
    fs.writeFileSync(blocker, "not a directory\n");
    const file = path.join(blocker, "open.md");
    const result = references(s, transcript, { LEDGER_OPEN_PATH: file });
    assert.equal(result.status, 0, result.stderr);
    const lines = result.stdout.split("\n");
    assert.equal(lines.length, 2, result.stdout);
    assert.equal(lines[1], "", result.stdout);
    assert.ok(lines[0].startsWith(`Open in the session: 0 tickets, not written to \`${file}\`: `), lines[0]);
    assert.match(lines[0], /ENOTDIR|EEXIST/);
  });

  it("prints nothing when the turn part is empty and the file was written", () => {
    const { s, transcript } = emptyTurn();
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "");
    assert.equal(openTree(result), "Nothing open in the session.\n");
  });

  it("says the file was written when only its exclude entry fails, and exits 0", () => {
    const { s, transcript } = session();
    const work = path.join(s.base, "work");
    fs.mkdirSync(work, { recursive: true });
    git(work, "init", "-q", "-b", "main");
    // A file where the directory of the exclude list belongs: the entry cannot be written.
    fs.rmSync(path.join(work, ".git", "info"), { recursive: true, force: true });
    fs.writeFileSync(path.join(work, ".git", "info"), "not a directory\n");
    const file = path.join(work, "open-in-session.md");
    const result = references(s, transcript, { LEDGER_OPEN_PATH: file });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(openTree(result), TREE);
    const line = fileLine(result.stdout);
    assert.ok(line.startsWith(`Open in the session: 3 tickets in \`${file}\``), line);
    assert.match(line, /could not be kept out of the work tree's changes: .*(EEXIST|ENOTDIR)/);
    assert.doesNotMatch(line, /not written/);
  });
});

describe("SKILL.md and role-paragraph.md on the file", () => {
  const skill = fs.readFileSync(path.join(SKILL, "SKILL.md"), "utf8");
  const paragraph = fs.readFileSync(path.join(SKILL, "role-paragraph.md"), "utf8");

  it("SKILL.md names the file, its variable, and what the command prints", () => {
    assert.match(skill, /LEDGER_OPEN_PATH/);
    assert.match(skill, /open-in-session\.md/);
    assert.match(skill, /info\/exclude/);
    assert.match(skill, /skills#394/);
  });

  it("role-paragraph.md says the reply leaves the open tree in the file", () => {
    assert.match(paragraph, /open-in-session\.md|a file/);
    assert.doesNotMatch(paragraph, /\*\*Open in the session\*\*/);
  });
});
