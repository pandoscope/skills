// The preflight — the heartbeat run as a linter before the turn ends.
//
// skills#126: same checks, same wording, run as a tool call while the
// reply is still a draft. Preflight REPORTS — it never seals, never
// blocks, never writes ledger events — and
// with --fix it repairs notation in the draft file (refs, commit
// hashes) and nothing else. These tests spawn the CLI exactly as an
// agent would, against the staged state of kata 43 (a clean turn whose
// only fault can come from the draft under test).

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { fire, forgeEnv, readSpec } from "./staging.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HEARTBEAT = path.join(HERE, "../../../original/thread-ledger/heartbeat.mjs");
const KATAS = path.join(HERE, "katas");
const BASE = "43-unlinked-ref-in-the-response";

/** Stage a kata's state in a throwaway directory, as the runner does. */
function stage(kata = BASE) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "preflight-"));
  fs.cpSync(path.join(KATAS, kata), dir, { recursive: true });
  fs.cpSync(path.join(KATAS, "_lib.sh"), path.join(dir, "_lib.sh"));
  fs.mkdirSync(path.join(dir, "repos"), { recursive: true });
  const built = spawnSync("bash", [path.join(dir, "setup.sh")], { cwd: dir, encoding: "utf8" });
  assert.equal(built.status, 0, `setup.sh failed:\n${built.stderr}`);
  const spec = JSON.parse(fs.readFileSync(path.join(dir, "expected.json"), "utf8"));
  const summary = path.join(dir, "home", ".claude", "turn-summary.txt");
  const stamp = new Date(spec.summary_written_at);
  fs.utimesSync(summary, stamp, stamp);
  return dir;
}

/** Run the preflight CLI over `draftText`; `hook` is what its JSON says about `stop_hook_active`. */
function preflight(dir, draftText, extraArgs = [], hook = { stop_hook_active: false }) {
  const draft = path.join(dir, "draft.md");
  fs.writeFileSync(draft, draftText, "utf8");
  const stdin = JSON.stringify({
    hook_event_name: "Stop",
    session_id: "kata",
    transcript_path: path.join(dir, "transcript.jsonl"),
    cwd: dir,
    ...hook,
  });
  const result = spawnSync(
    process.execPath,
    [HEARTBEAT, "--preflight", "--draft", draft, ...extraArgs],
    {
      input: stdin,
      encoding: "utf8",
      env: {
        ...forgeEnv(dir),
        HOME: path.join(dir, "home"),
        SESSION_MEMORY_ROOT: path.join(dir, "store"),
        WORKSPACE_ROOT: path.join(dir, "workspace"),
        HEARTBEAT_REPO_ROOT: path.join(dir, "repos"),
      },
    },
  );
  return { ...result, draft };
}

/** Run git in `repo` and return what it printed; a failing command fails the test. */
function git(repo, args, env = {}) {
  const result = spawnSync("git", ["-C", repo, ...args], {
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  assert.equal(result.status, 0, `git ${args.join(" ")} failed in ${repo}:\n${result.stderr}`);
  return result.stdout.trim();
}

/**
 * The staged commit's hash: full, and as a draft writes it in short.
 *
 * The hash scan reads a run of hex digits as a commit hash only when a
 * letter is among them; digits alone are a number. The first seven
 * characters can be digits alone (skills#420), so the short form then
 * goes on to the first letter. Fails on a hash that holds no letter.
 *
 * @param {string} dir a staged kata
 * @returns {{full: string, short: string}} the full hash, and its shortest
 *   prefix of seven or more characters that holds a letter
 */
function stagedCommit(dir) {
  const full = git(path.join(dir, "repos", "skills"), ["rev-parse", "HEAD"]);
  const firstLetter = full.search(/[a-f]/);
  assert.notEqual(firstLetter, -1, `the staged commit's hash ${full} holds no letter`);
  return { full, short: full.slice(0, Math.max(7, firstLetter + 1)) };
}

/**
 * Stage the base kata on a commit whose hash starts with seven digits.
 *
 * A signed staging commit has a new hash on every run, and about one run
 * in 27 gets such a hash (skills#420). The commit made here is unsigned
 * and dated like the kata's own, so it is the same on every run.
 */
function stageWithDigitsFirst() {
  const dir = stage();
  const repo = path.join(dir, "repos", "skills");
  const seeded = "2020-01-01T00:00:00Z"; // `SEEDED` in katas/_lib.sh
  const identity = {
    GIT_AUTHOR_NAME: "kata",
    GIT_AUTHOR_EMAIL: "kata@example.test",
    GIT_AUTHOR_DATE: seeded,
    GIT_COMMITTER_NAME: "kata",
    GIT_COMMITTER_EMAIL: "kata@example.test",
    GIT_COMMITTER_DATE: seeded,
  };
  let hash = "";
  for (let n = 0; !/^[0-9]{7}/.test(hash); n += 1) {
    hash = git(repo, ["commit-tree", "HEAD^{tree}", "-m", `chore: seed ${n}`], identity);
  }
  git(repo, ["reset", "-q", "--soft", hash]);
  git(repo, ["push", "-q", "--force", "origin", "claude/kata"]);
  return dir;
}

function storeLog(dir) {
  return fs.readFileSync(
    path.join(dir, "store", "ledger", "session_kata_clean.jsonl"),
    "utf8",
  );
}

function complianceRecords(dir) {
  const file = path.join(dir, "home", ".claude", "reminder-compliance.jsonl");
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

describe("preflight", () => {
  it("reports every check and seals nothing on a clean draft", () => {
    const dir = stage();
    const before = storeLog(dir);
    const result = preflight(dir, "All checks are green; nothing else changed this turn.\n");
    assert.equal(result.status, 0, `expected clean preflight, got:\n${result.stdout}${result.stderr}`);
    assert.match(result.stdout, /response-hygiene/);
    assert.match(result.stdout, /turn-summary/);
    // Advisory, never a gate: the store's log is byte-identical — no
    // seal, no event, nothing the Stop hook alone is allowed to write.
    assert.equal(storeLog(dir), before);
    // The round is still a compliance record, the trace the dojo mines.
    const outcomes = complianceRecords(dir).map((record) => record.outcome);
    assert.deepEqual(outcomes, ["preflight"]);
  });

  it("writes no open file, which the Stop alone writes (skills#401)", () => {
    const dir = stage();
    const result = preflight(dir, "All checks are green; nothing else changed this turn.\n");
    assert.equal(result.status, 0, `expected clean preflight, got:\n${result.stdout}${result.stderr}`);
    assert.ok(!fs.existsSync(path.join(dir, "repos", "open-in-session.md")), "the preflight wrote the open file");
  });

  it("fails nothing over a bare ref in the draft", () => {
    // skills#342: the reply's body may name references in any form; the
    // hook compares the reference list the reply ends with instead.
    const dir = stage();
    const result = preflight(dir, "Merged skills#97 and pushed the follow-up.\n");
    assert.equal(result.status, 0, `expected a clean preflight:\n${result.stdout}${result.stderr}`);
    assert.doesNotMatch(result.stdout, /rewrite/i);
  });

  it("--fix rewrites a bare ref to its canonical link in the draft", () => {
    const dir = stage();
    const result = preflight(dir, "Merged skills#97 and pushed the follow-up.\n", ["--fix"]);
    assert.equal(result.status, 0, `expected clean after fix:\n${result.stdout}${result.stderr}`);
    const fixed = fs.readFileSync(result.draft, "utf8");
    assert.match(
      fixed,
      /\[skills#97\]\(https:\/\/github\.com\/pandoscope\/skills\/issues\/97\)/,
    );
    assert.doesNotMatch(fixed, /(?<!\[)skills#97(?!\])/);
  });

  it("--fix beside a second shortcode map stops, names the file and leaves the draft", () => {
    // pandoscope/pandoscope#61: the guard reaches preflight, which used to
    // carry on without a map, repair nothing and name no file.
    const dir = stage();
    fs.mkdirSync(path.join(dir, "store", "config"), { recursive: true });
    fs.writeFileSync(path.join(dir, "store", "config", "shortcodes.json"), "{}");
    const text = "Merged skills#97 and pushed the follow-up.\n";
    const result = preflight(dir, text, ["--fix"]);
    assert.equal(result.status, 1);
    const said = result.stdout + result.stderr;
    assert.match(said, /config\/shortcodes\.json/);
    assert.match(said, /^preflight: /m);
    // It stops at the map: no check runs on a session whose map is in doubt.
    assert.doesNotMatch(said, /response-hygiene/);
    assert.equal(fs.readFileSync(result.draft, "utf8"), text);
  });

  for (const { named, staged } of [
    { named: "", staged: stage },
    { named: ", of a commit whose hash starts with seven digits", staged: stageWithDigitsFirst },
  ]) {
    it(`--fix links a commit hash written as inline code${named}`, () => {
      const dir = staged();
      const { full, short } = stagedCommit(dir);
      const result = preflight(dir, `The fix landed as \`${short}\` on the branch.\n`, ["--fix"]);
      assert.equal(result.status, 0, `expected clean after fix:\n${result.stdout}${result.stderr}`);
      const fixed = fs.readFileSync(result.draft, "utf8");
      assert.match(
        fixed,
        new RegExp(
          `\\[skills@${short}\\]\\(https://github\\.com/pandoscope/skills/commit/${full}\\)`,
        ),
      );
    });

    it(`reports a bare hash that resolves in one clone and exits 0${named}`, () => {
      // skills#355: preflight may report and --fix may link a reference in
      // the body, but one never fails it, as it never fails the Stop hook.
      const dir = staged();
      const { short } = stagedCommit(dir);
      const text = `The fix landed as \`${short}\` on the branch.\n`;
      const result = preflight(dir, text);
      assert.equal(result.status, 0, `a bare hash must not fail preflight:\n${result.stdout}${result.stderr}`);
      assert.match(result.stdout, new RegExp(`commit-ref: ${short} — bare commit hash`));
      assert.equal(fs.readFileSync(result.draft, "utf8"), text);
    });
  }

  it("leaves an unresolvable hash alone and reports it", () => {
    const dir = stage();
    const result = preflight(dir, "Reverted `deadbeefcafe` before the release.\n", ["--fix"]);
    assert.equal(result.status, 0, `an unresolvable hash must not fail preflight:\n${result.stdout}`);
    assert.match(result.stdout, /deadbeefcafe/);
    assert.match(result.stdout, /no clone/);
    assert.match(fs.readFileSync(result.draft, "utf8"), /`deadbeefcafe`/);
  });

  it("fails a draft that ends without the turn's reference list", () => {
    // skills#342 stands: the list is what the reply is compared on.
    const dir = stage("74-a-list-that-differs");
    const result = preflight(dir, "Opened the rollout; skills#97 comes next.\n\nNothing here needs your answer.\n");
    assert.equal(result.status, 1, `a missing list must fail preflight:\n${result.stdout}`);
    assert.match(result.stdout, /^fail +response-hygiene/m);
    assert.match(result.stdout, /\[skills#99\]\(https:\/\/github\.com\/pandoscope\/skills\/issues\/99\)/);
  });

  it("fails a draft whose list differs from the turn's", () => {
    const dir = stage("74-a-list-that-differs");
    const draft = [
      "Opened the rollout; skills#97 comes next.",
      "",
      "Nothing here needs your answer.",
      "",
      "**References this turn**",
      "",
      "- new thread: hygiene-rollout",
      "  - [skills#98](https://github.com/pandoscope/skills/issues/98)",
      "",
    ].join("\n");
    const result = preflight(dir, draft);
    assert.equal(result.status, 1, `a differing list must fail preflight:\n${result.stdout}`);
    assert.match(result.stdout, /^fail +response-hygiene/m);
  });

  it("never touches hashes inside fenced blocks", () => {
    const dir = stage();
    const { short } = stagedCommit(dir);
    const text = "Quoted log output:\n\n```\ncommit " + short + "\n```\n";
    const result = preflight(dir, text, ["--fix"]);
    assert.equal(result.status, 0, `fenced hash must not fail preflight:\n${result.stdout}`);
    assert.equal(fs.readFileSync(result.draft, "utf8"), text);
  });
});

/**
 * Kata 66: the Stop hook blocked a turn that began at `TURN_BEGAN`,
 * and its feedback is the user turn at `FEEDBACK` (skills#362).
 */
const BLOCKED_KATA = "66-the-hooks-own-feedback-is-a-user-turn";
const TURN_BEGAN = "2026-07-30T14:30:00.000Z";
const FEEDBACK = "2026-07-30T14:33:00.000Z";

/** The `turn-summary` verdict a compliance record holds. */
function turnSummaryOf(record) {
  return record.verdicts.find((entry) => entry.check === "turn-summary");
}

describe("preflight after a block", () => {
  it("measures from the last user turn when the hook JSON says stop_hook_active false", () => {
    const dir = stage(BLOCKED_KATA);
    preflight(dir, "Pushed.\n", [], { stop_hook_active: false });
    const record = complianceRecords(dir).at(-1);
    assert.equal(record.outcome, "preflight");
    assert.equal(record.turnKey, FEEDBACK);
  });

  it("measures the blocked turn as the guarded fire does when the hook JSON names no stop_hook_active", () => {
    const dir = stage(BLOCKED_KATA);
    preflight(dir, "Pushed.\n", [], {});
    const linted = complianceRecords(dir).at(-1);
    assert.equal(linted.outcome, "preflight");
    fire(dir, readSpec(dir));
    const guarded = complianceRecords(dir).at(-1);

    assert.equal(linted.turnKey, TURN_BEGAN);
    assert.equal(guarded.turnKey, TURN_BEGAN);
    assert.equal(turnSummaryOf(linted).verdict, "pass", turnSummaryOf(linted).detail);
    assert.deepEqual(turnSummaryOf(linted), turnSummaryOf(guarded));
  });
});
