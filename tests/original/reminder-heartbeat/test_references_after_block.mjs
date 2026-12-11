// The reference list after a block — the two Stop fires of one turn
// (skills#360).
//
// A turn ends without its list; the hook blocks, and its feedback
// reaches the transcript as a user turn. The session then runs `ledger
// references` and ends its reply with the output. The guarded fire
// keeps the opening fire's turn, so the command has to list that turn
// too, or the reply SKILL.md asks for fails the comparison.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { fakeGh } from "../thread-ledger/reference_fixtures.mjs";
import { SKILL, fire, readSpec, stage, storeOf } from "./staging.mjs";

const LEDGER = path.join(SKILL, "ledger.mjs");

/** The turn of kata 73: it opened a thread and commented on its ticket. */
const KATA = "73-the-reply-ends-with-the-list";

/** Replace the transcript's last record, the reply, with `reply`. */
function replaceReply(file, reply) {
  const lines = fs.readFileSync(file, "utf8").trimEnd().split("\n");
  const last = JSON.parse(lines.pop() ?? "");
  last.message.content = [{ type: "text", text: reply }];
  fs.writeFileSync(file, [...lines, JSON.stringify(last)].join("\n") + "\n");
}

function appendRecord(file, record) {
  fs.appendFileSync(file, `${JSON.stringify(record)}\n`);
}

/** The newest compliance record the hook wrote. */
function lastRecord(dir) {
  const lines = fs
    .readFileSync(path.join(dir, "home", ".claude", "reminder-compliance.jsonl"), "utf8")
    .trim()
    .split("\n");
  return JSON.parse(lines[lines.length - 1]);
}

describe("ReferencesAfterBlock", () => {
  it("passes the guarded fire with a reply that ends with the command's output", () => {
    const dir = stage(KATA);
    const spec = readSpec(dir);
    const transcript = path.join(dir, "transcript.jsonl");
    replaceReply(transcript, "Opened the rollout and pushed the first slice.\n\nNothing here needs your answer.");

    const first = fire(dir, spec);
    assert.equal(first.status, 2, `the opening fire should block:\n${first.stderr}`);
    assert.equal(lastRecord(dir).fired, "response-hygiene");

    appendRecord(transcript, {
      type: "user",
      timestamp: "2026-08-03T15:20:00.000Z",
      message: { role: "user", content: `Stop hook feedback: ${first.stderr.trim()}` },
    });
    const listed = spawnSync(
      process.execPath,
      [LEDGER, "--root", storeOf(dir, spec), "--transcript", transcript, "references", "--repos", path.join(dir, "repos")],
      {
        encoding: "utf8",
        env: {
          PATH: `${fakeGh(path.join(dir, "bin"), {
            "repos/pandoscope/skills/issues/99": { number: 99, title: "Roll the hygiene rules out", state: "open", body: "" },
          })}${path.delimiter}${process.env.PATH}`,
          HOME: path.join(dir, "home"),
        },
      },
    );
    assert.equal(listed.status, 0, listed.stderr);
    assert.match(listed.stdout, /new thread: hygiene-rollout/);

    appendRecord(transcript, {
      type: "assistant",
      timestamp: "2026-08-03T15:20:30.000Z",
      message: { role: "assistant", content: [{ type: "text", text: `Nothing here needs your answer.\n\n${listed.stdout}` }] },
    });
    const guarded = fire(dir, { ...spec, stop_hook_active: true });
    const verdict = lastRecord(dir).verdicts.find((entry) => entry.check === "response-hygiene");
    assert.equal(verdict.verdict, "pass", `${verdict.detail}\n${guarded.stderr}`);
    assert.equal(guarded.status, 0, guarded.stderr);
  });
});

describe("SKILL.md on the list after a block", () => {
  it("says the command lists the whole turn after the hook has blocked it", () => {
    const text = fs.readFileSync(path.join(SKILL, "SKILL.md"), "utf8");
    const start = text.indexOf("**The reply ends with the turn's reference list.**");
    assert.ok(start >= 0, "SKILL.md lost the paragraph on the reference list");
    const section = text.slice(start, text.indexOf("The shortcodes are defined once", start)).replace(/\s+/g, " ");
    const sentences = section.split(/(?<=\.)\s/).filter((sentence) => /block/.test(sentence) && /whole turn/.test(sentence));
    assert.ok(sentences.length, `no sentence says the list covers the whole turn after a block:\n${section}`);
  });
});
