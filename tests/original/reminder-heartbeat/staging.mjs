// Staging and firing a kata, shared by the kata runner and the suites
// that fire the hook more than once over one staged state.
//
// Contract authority for the kata format: `test_katas.mjs`.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SKILL = path.join(HERE, "../../../original/thread-ledger");
export const HEARTBEAT = path.join(SKILL, "heartbeat.mjs");
export const KATAS = path.join(HERE, "katas");

// ------------------------------------------------------------- staging

/** The directories `stage` made in this process. */
const staged = [];

// Removed when the process ends, after a failing kata too (skills#479).
// A run that a signal kills keeps them.
process.on("exit", () => {
  for (const dir of staged) fs.rmSync(dir, { recursive: true, force: true });
});

/**
 * Copy a kata into a throwaway directory and build its repo state.
 *
 * Staged rather than run in place because the heartbeat WRITES — it
 * seals the ledger and appends to the compliance log — and a kata that
 * mutates its own checked-in fixture passes once and then tests a
 * different state on every later run.
 *
 * The directory is removed when this process ends.
 */
export function stage(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `kata-${name}-`));
  staged.push(dir);
  fs.cpSync(path.join(KATAS, name), dir, { recursive: true });
  fs.cpSync(path.join(KATAS, "_lib.sh"), path.join(dir, "_lib.sh"));
  fs.mkdirSync(path.join(dir, "repos"), { recursive: true });

  const setup = path.join(dir, "setup.sh");
  if (fs.existsSync(setup)) {
    const built = spawnSync("bash", [setup], { cwd: dir, encoding: "utf8" });
    assert.equal(
      built.status,
      0,
      `${name}: setup.sh failed — the kata never reached its own state:\n${built.stderr}`,
    );
  }

  // The turn summary is evidence that the model wrote it DURING this
  // turn, so its mtime has to sit after the turn began. Copying resets
  // mtimes to now, which would be true by accident; stamping it makes
  // the kata state deliberate and lets a kata express staleness.
  const summary = path.join(dir, "home", ".claude", "turn-summary.txt");
  const stamp = readSpec(dir).summary_written_at;
  if (stamp && fs.existsSync(summary)) {
    fs.utimesSync(summary, new Date(stamp), new Date(stamp));
  }
  return dir;
}

export function readSpec(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, "expected.json"), "utf8"));
}

/**
 * The store root a staged kata's heartbeat writes to.
 *
 * `store_in` lets a kata put the store somewhere else — under the repo
 * root, say, which is where the hook can end up reporting on a clone
 * only it writes to.
 */
export function storeOf(dir, spec) {
  return path.join(dir, spec?.store_in ?? "store");
}

/**
 * The decision store URL a kata names, or null when it names none.
 *
 * The URL, not a path: `DECISION_MEMORY_URL` is what an environment
 * actually sets, and the hook has to find the checkout itself. A kata
 * naming a store it never cloned is therefore expressible, which is the
 * ordinary case for a store whose convention is to clone fresh per
 * recording session.
 */
export function decisionUrl(dir, spec) {
  return spec?.decision_url ? path.join(dir, ".origins", `${spec.decision_url}.git`) : null;
}

/**
 * The evidence store URL a kata names, or null when it names none.
 *
 * Same contract as `decision_url`: review persistence counts EITHER
 * store, so a kata has to be able to stand up each one on its own.
 */
export function evidenceUrl(dir, spec) {
  return spec?.evidence_url ? path.join(dir, ".origins", `${spec.evidence_url}.git`) : null;
}

// -------------------------------------------------------------- running

/** The directory whose `gh` serves a kata's `forge.json` (skills#377). */
export const FORGE_STUB_BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), "forge-stub");

/**
 * PATH and FORGE_STUB for a hook run in `dir`.
 *
 * The stub comes first on PATH for every kata, so a kata never asks the
 * real forge. A kata without `forge.json` is a forge that does not answer.
 */
export function forgeEnv(dir) {
  return {
    PATH: `${FORGE_STUB_BIN}${path.delimiter}${process.env.PATH}`,
    FORGE_STUB: path.join(dir, "forge.json"),
  };
}

/**
 * Run the hook against a staged kata exactly as the platform would.
 *
 * `script` names the executable under test so the red-gates below can
 * substitute a deliberately broken heartbeat and prove the runner
 * notices. `env` overrides the environment, and an undefined value
 * leaves a variable out. Everything else is the shipped path.
 */
export function fire(dir, spec, script = HEARTBEAT, env = {}) {
  const transcript = path.join(dir, "transcript.jsonl");
  const stdin = JSON.stringify({
    hook_event_name: "Stop",
    session_id: spec.session_id ?? "kata",
    transcript_path: transcript,
    // The platform's own Stop hook silently no-ops in multi-repo
    // sessions because it looks at cwd, which is above every clone. The
    // katas run from a directory that is not a repo, so a heartbeat that
    // repeats that mistake cannot pass.
    cwd: dir,
    stop_hook_active: spec.stop_hook_active ?? false,
  });
  const result = spawnSync(process.execPath, [script], {
    input: stdin,
    encoding: "utf8",
    env: {
      ...forgeEnv(dir),
      HOME: path.join(dir, "home"),
      SESSION_MEMORY_ROOT: storeOf(dir, spec),
      // Always kata-local, never the host's real /workspace: store
      // discovery scans this directory (#72), and a hermetic kata
      // cannot depend on what the machine running it has lying around.
      WORKSPACE_ROOT: path.join(dir, "workspace"),
      // `repo_root` lets a kata point the hook at a path of its own —
      // a wrong one, say, which is what a config edit produces and what
      // an unset variable cannot express.
      HEARTBEAT_REPO_ROOT: path.join(dir, spec.repo_root ?? "repos"),
      // Only set when the kata names it, so every other kata keeps
      // exercising the path a session without it takes.
      ...(spec.session_url ? { LEDGER_SESSION_URL: spec.session_url } : {}),
      ...(decisionUrl(dir, spec) ? { DECISION_MEMORY_URL: decisionUrl(dir, spec) } : {}),
      ...(evidenceUrl(dir, spec) ? { EVIDENCE_MEMORY_URL: evidenceUrl(dir, spec) } : {}),
      // The baseline arm: verdicts logged, turn never blocked. Only set
      // when the kata names it, so every other kata keeps proving the
      // blocking path.
      ...(spec.observe ? { HEARTBEAT_OBSERVE: "1" } : {}),
      ...(spec.render_path ? { LEDGER_RENDER_PATH: path.join(dir, spec.render_path) } : {}),
      // Only set when the kata names it, so every other kata keeps
      // writing the open file to the directory of clones (skills#401).
      ...(spec.open_path ? { LEDGER_OPEN_PATH: path.join(dir, spec.open_path) } : {}),
      // Only set when the kata names it, so every other kata keeps
      // exercising the built-in-only scan an ordinary session runs.
      ...(spec.push_blocklist ? { PUSH_BLOCKLIST: spec.push_blocklist } : {}),
      // Only set when the kata names it, so every other kata keeps
      // exercising the footer-only reading an account-less session has.
      ...(spec.agent_accounts ? { AGENT_ACCOUNTS: spec.agent_accounts } : {}),
      // Only set when the kata names it — and the named file may be
      // absent, which is a session's first Stop before the composer
      // has written anything (skills#181).
      ...(spec.answers_path ? { REINSET_ANSWERS: path.join(dir, spec.answers_path) } : {}),
      // A suite's own variables, last; an undefined value leaves one out.
      ...env,
    },
  });
  assert.equal(result.error, undefined, `the hook did not run: ${result.error}`);
  return result;
}
