// Tests for the rulings section that `render.ts --ticket` prints for a
// finished grilling session (pandoscope/skills#327). The CLI is the
// public interface: every test drives it end to end.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const RENDER_TS = join(HERE, "../../../derived/grilling/render/render.ts");
const FIXTURE = join(HERE, "fixtures/session.json");

// Strict expected-failure helper, as in test_render.mjs: the test PASSES
// only while its body fails.
const red = {
  fails(name, fn) {
    test(name, async () => {
      try {
        await fn();
      } catch {
        return;
      }
      throw new Error("red test unexpectedly passed — implement the behavior and unmark");
    });
  },
};

/**
 * Run the renderer CLI with the given arguments after the session path.
 *
 * @param {object} session - The grilling session to write and render.
 * @param {string[]} [args] - Arguments after the session path.
 * @returns {{status: number, stdout: string, stderr: string}} Exit code
 *   and both captured streams.
 */
function run(session, args = ["--ticket"]) {
  const dir = mkdtempSync(join(tmpdir(), "grilling-ticket-"));
  const path = join(dir, "session.json");
  writeFileSync(path, JSON.stringify(session));
  try {
    const stdout = execFileSync(
      process.execPath,
      ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", RENDER_TS, path, ...args],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
    return { status: 0, stdout, stderr: "" };
  } catch (e) {
    return { status: e.status ?? 1, stdout: String(e.stdout ?? ""), stderr: String(e.stderr ?? "") };
  }
}

/**
 * The fixture session with its one open question (S1Q2) answered, so
 * every question is answered or skipped.
 *
 * @param {object} [answer] - The answer to give S1Q2.
 * @returns {object} A finished session, freshly parsed for mutation.
 */
function finishedSession(answer = { chosen: 1, rejectionReasons: ["other skills need the renderer too"] }) {
  const session = JSON.parse(readFileSync(FIXTURE, "utf8"));
  session.questions[1].answer = answer;
  return session;
}

red.fails("--ticket prints one ruling per question and the considered alternatives", () => {
  const { status, stdout, stderr } = run(finishedSession());
  assert.equal(status, 0, `renderer failed: ${stderr}`);
  const lines = [
    "## Rulings of grilling session S1",
    "### S1Q1 — Which database backs the session store?",
    "**Ruling:** A3, in the principal's words: “DuckDB, we already embed it elsewhere”",
    "- A1 · Postgres: reuse existing ops tooling, one more schema to migrate. No rejection reason stated.",
    "- A2 · SQLite: zero ops, file-backed, no concurrent writers. Would win if single-writer stays guaranteed; the principal confirmed that as why it lost.",
    "### S1Q2 — Where does the grilling renderer live?",
    "**Ruling:** A1 · Inside the skill directory: ships to consumers via skills update, no extra install.",
    "- A2 · Separate npm package: own release cycle, consumers add a dependency. Would win if other skills need the renderer too; the principal confirmed that as why it lost.",
    "### S1Q3 — Rename the skill to interrogation?",
    "**Ruling:** none; the question was skipped.",
  ];
  let from = 0;
  for (const line of lines) {
    const at = stdout.split("\n").indexOf(line, from);
    assert.notEqual(at, -1, `line missing or out of order: ${line}\n--- got ---\n${stdout}`);
    from = at + 1;
  }
});

red.fails("an if-clause the principal did not tick stays unconfirmed", () => {
  const { status, stdout, stderr } = run(finishedSession({ chosen: 1 }));
  assert.equal(status, 0, `renderer failed: ${stderr}`);
  assert.match(
    stdout,
    /^- A2 · Separate npm package: own release cycle, consumers add a dependency\. Would win if other skills need the renderer too; not confirmed as why it lost\.$/m,
  );
});

red.fails("a near tie the ruling broke carries its revisit condition", () => {
  const { status, stdout, stderr } = run(finishedSession());
  assert.equal(status, 0, `renderer failed: ${stderr}`);
  assert.match(stdout, /^Near tie with A2 · Separate npm package on distribution overhead; revisit if that changes\.$/m);
});

red.fails("amendments, corrections and a confirmed reason appear in the ruling's text", () => {
  const session = finishedSession({ chosen: 2, chosenBecause: "other skills need the renderer too" });
  session.questions[0].answer = { chosen: 1, amendment: "use `--patch`", correction: "ops already run it" };
  const { status, stdout, stderr } = run(session);
  assert.equal(status, 0, `renderer failed: ${stderr}`);
  assert.match(
    stdout,
    /^\*\*Ruling:\*\* A1 · Postgres: reuse existing ops tooling, one more schema to migrate\. Amended, in the principal's words: “use `--patch`”\. Chosen because, in the principal's words: “ops already run it”\.$/m,
  );
  assert.match(
    stdout,
    /^\*\*Ruling:\*\* A2 · Separate npm package: own release cycle, consumers add a dependency\. Chosen because other skills need the renderer too\.$/m,
  );
});

red.fails("a rejection reason that names no listed option is kept as confirmed", () => {
  const session = finishedSession();
  session.questions[0].answer.rejectionReasons.push("too heavy for a laptop");
  const { status, stdout, stderr } = run(session);
  assert.equal(status, 0, `renderer failed: ${stderr}`);
  assert.match(stdout, /^- Further rejection reason the principal confirmed: “too heavy for a laptop”$/m);
});

red.fails("the rulings section carries no personal-preference framing", () => {
  // recording.md: rule confirmations and prediction scores go only to the store.
  const { status, stdout, stderr } = run(finishedSession());
  assert.equal(status, 0, `renderer failed: ${stderr}`);
  for (const personal of [/%/, /prefer-boring-tech/, /tools-travel-with-their-skill/, /Disconfirmed/, /proposed preference/i, /matches/, /Lineage/]) {
    assert.doesNotMatch(stdout, personal);
  }
});

red.fails("a session with a question still open is refused, naming it", () => {
  const session = JSON.parse(readFileSync(FIXTURE, "utf8"));
  const { status, stdout, stderr } = run(session);
  assert.equal(status, 1, `expected refusal, got exit ${status}: ${stdout}`);
  assert.match(stderr, /S1Q2.*open/);
  assert.equal(stdout, "", "a refused session prints no partial section");
});

test("--ticket takes no further argument", () => {
  const { status, stderr } = run(finishedSession(), ["--ticket", "extra"]);
  assert.equal(status, 1);
  assert.match(stderr, /usage: .*--ticket/);
});
