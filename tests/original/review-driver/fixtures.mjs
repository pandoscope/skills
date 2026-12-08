// The review driver katas' order, run and staged session (skills#195, skills#292, skills#295, skills#319).
//
// A staged session has two origins, the reviewed repository and the waybill,
// and a clone of each under the session's root,
// as a session fired by a waybill order has them.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { orderRun } from "../../../original/thread-ledger/review/policy.mjs";

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DRIVER = path.join(HERE, "../../../original/thread-ledger/review-driver.mjs");

export const PROMPT = "PANDO-REVIEW: spec-fidelity tier=sonnet\n\nReview the pull request named in the trigger.";
// Every kata session is dispatched by this order.
// The Routine's prompt, DISPATCH below, carries no data (skills#195, waybill#1).
// Its id has the name form of pandoscope 0.5.0: an underscore separates the parts,
// a hyphen stands only inside a part (skills#295).
export const ORDER_ID = "review_spec-fidelity_sonnet_meta143_1";
// The name form of the orders placed before pandoscope 0.5.0, which keep working (skills#295).
export const OLD_ORDER_ID = "review-spec-fidelity-sonnet-meta143-1";
export const ORDER =
  `id: ${ORDER_ID}\nrole: reviewer\npass: spec-fidelity\nmodel_tier: sonnet\n` +
  "subject: pandoscope/meta#143\ntickets:\n  - pandoscope/skills#195\n";
export const ORDER_REF = `order/${ORDER_ID}`;
export const DISPATCH = "A waybill order dispatched this autonomous session. Read CLAUDE.md and follow it.";
// The policy katas place the waybill where a session has it.
export const WAYBILL = "/home/user/waybill";
export const RESULT = `${WAYBILL}/results/${ORDER_ID}.json`;
export const ORDER_FILE = `${WAYBILL}/orders/${ORDER_ID}.yml`;
// An implementer's order: the session start serves every role (skills#319).
export const IMPLEMENTER_ID = "implement_build_opus_sk319_1";
export const IMPLEMENTER_ORDER =
  `id: ${IMPLEMENTER_ID}\nrole: implementer\npass: build\nmodel_tier: opus\n` +
  "subject: pandoscope/skills#319\ntickets:\n  - pandoscope/skills#319\n";
// A review order whose subject is a pull request of the waybill itself (skills#321):
// the composer switches the clone of the waybill to the pull request's head.
export const WAYBILL_REVIEW_ID = "review_spec-fidelity_sonnet_wb185_1";
export const WAYBILL_REVIEW_ORDER = ORDER.replace("subject: pandoscope/meta#143", "subject: pandoscope/waybill#185");
// The session as the harness names it, and the form the session tools take (skills#319).
export const REMOTE_SESSION = "cse_01KataSessionStart0000";
export const SESSION_ID = "session_01KataSessionStart0000";
export const SESSION_URL = `https://claude.ai/code/${SESSION_ID}`;
// The order's pull request, as the trigger names it.
export const ORDER_REPO = "pandoscope/waybill";
export const ORDER_PR = "190";
export const PARSED = orderRun(ORDER, ORDER_FILE);
if (!PARSED) throw new Error("the kata order did not parse as a review run");
export const RUN = PARSED;

// ------------------------------------------------------------ staged

/** @param {string} cwd @param {...string} args */
export function sh(cwd, ...args) {
  const r = spawnSync(args[0], args.slice(1), { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, `${args.join(" ")}\n${r.stderr}`);
  return r.stdout.trim();
}

/** @param {string} dir */
export function identity(dir) {
  sh(dir, "git", "config", "user.email", "kata@example.test");
  sh(dir, "git", "config", "user.name", "kata");
  sh(dir, "git", "config", "commit.gpgsign", "false");
}

/**
 * The two origins a review session has: the reviewed repository and the waybill, each seeded on main.
 * @returns {{ root: string, meta: string, waybill: string }}
 */
export function origins() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "review-driver-"));
  const meta = path.join(root, "meta.git");
  const waybill = path.join(root, "waybill.git");
  for (const [remote, file] of [[meta, "README.md"], [waybill, "AGENTS.md"]]) {
    sh(root, "git", "init", "-q", "--bare", "-b", "main", remote);
    const seed = fs.mkdtempSync(path.join(root, "seed-"));
    sh(seed, "git", "init", "-q", "-b", "main");
    identity(seed);
    fs.writeFileSync(path.join(seed, file), "seed\n");
    sh(seed, "git", "add", "-A");
    sh(seed, "git", "commit", "-q", "-m", "chore: seed");
    sh(seed, "git", "remote", "add", "origin", remote);
    sh(seed, "git", "push", "-q", "origin", "main");
  }
  return { root, meta, waybill };
}

/**
 * Places an order as Pando does: orders/<id>.yml on order/<id> of the waybill's origin.
 * @param {ReturnType<typeof origins>} o @param {string} id @param {string} [text] the order file
 */
export function placeOrder(o, id, text = ORDER) {
  const work = fs.mkdtempSync(path.join(o.root, "place-"));
  sh(work, "git", "clone", "-q", o.waybill, ".");
  identity(work);
  sh(work, "git", "switch", "-q", "-c", `order/${id}`);
  fs.mkdirSync(path.join(work, "orders"));
  fs.writeFileSync(path.join(work, "orders", `${id}.yml`), text.replace(`id: ${ORDER_ID}`, `id: ${id}`));
  sh(work, "git", "add", "-A");
  sh(work, "git", "commit", "-q", "-m", `order: ${id}`);
  sh(work, "git", "push", "-q", "origin", `order/${id}`);
}

/**
 * A session fired by order `id`: a clone of each origin under its own root,
 * the waybill's on a branch of the harness's name at the order's head.
 * @param {ReturnType<typeof origins>} o @param {string} id
 */
export function sessionFor(o, id) {
  const root = fs.mkdtempSync(path.join(o.root, "session-"));
  const home = path.join(root, "home");
  const repos = path.join(root, "repos");
  const clone = path.join(repos, "meta");
  const waybill = path.join(repos, "waybill");
  fs.mkdirSync(home, { recursive: true });
  sh(root, "git", "clone", "-q", o.meta, clone);
  sh(root, "git", "clone", "-q", o.waybill, waybill);
  identity(clone);
  identity(waybill);
  sh(waybill, "git", "switch", "-q", "-c", "claude/harness-branch", `origin/order/${id}`);
  const transcript = path.join(root, "transcript.jsonl");
  fs.writeFileSync(
    transcript,
    `${JSON.stringify({ type: "user", message: { role: "user", content: DISPATCH } })}\n` +
      `${JSON.stringify({ type: "assistant", timestamp: "t", message: { role: "assistant", model: "claude-sonnet", usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: "tool_use", name: "Bash", input: { command: "git diff" } }] } })}\n`,
  );
  fs.appendFileSync(transcript, issueRead("r0", "pandoscope", "skills", 195));
  const order = path.join(waybill, "orders", `${id}.yml`);
  const result = path.join(waybill, "results", `${id}.json`);
  const gh = fakeGh(root);
  return { origins: o, id, ref: `order/${id}`, root, home, repos, clone, waybill, transcript, order, result, gh };
}

/**
 * Switches the session's clone of the waybill as the composer does before a review of a waybill pull request:
 * to a review branch at the pull request's head, whose tree holds no order file (skills#321).
 * @param {ReturnType<typeof sessionFor>} s
 * @returns {string} the pull request's head
 */
export function switchToWaybillPull(s) {
  const work = fs.mkdtempSync(path.join(s.origins.root, "pull-"));
  sh(work, "git", "clone", "-q", s.origins.waybill, ".");
  identity(work);
  if (!sh(work, "git", "ls-remote", "origin", "refs/heads/pull-185")) {
    sh(work, "git", "switch", "-q", "-c", "pull-185");
    fs.writeFileSync(path.join(work, "CHANGE.md"), "the change under review\n");
    sh(work, "git", "add", "-A");
    sh(work, "git", "commit", "-q", "-m", "docs: the change under review");
    sh(work, "git", "push", "-q", "origin", "pull-185");
  }
  sh(s.waybill, "git", "fetch", "-q", "origin", "refs/heads/pull-185");
  const head = sh(s.waybill, "git", "rev-parse", "FETCH_HEAD");
  sh(s.waybill, "git", "switch", "-q", "-C", "claude/review-spec-fidelity-sonnet-wb185", head);
  return head;
}

/**
 * The checkout of the order's branch where a session whose subject is a waybill pull request keeps its result (skills#321):
 * a worktree of the clone of the waybill, beside the clones.
 * @param {ReturnType<typeof sessionFor>} s
 */
export function orderCheckout(s) {
  return path.join(s.repos, ".order-checkout");
}

/** @param {string} [id] @param {string} [text] the order file */
export function stage(id = ORDER_ID, text = ORDER) {
  const o = origins();
  placeOrder(o, id, text);
  return sessionFor(o, id);
}

// ------------------------------------------------------------ fake gh

// A stand-in for gh on the session's path (skills#319).
// It serves the comments of one pull request from a JSON file shared by every session of the origins,
// records each call, and refuses a read or a post when FAKE_GH_FAIL names it.
const FAKE_GH = `#!/usr/bin/env node
"use strict";
const fs = require("node:fs");
const args = process.argv.slice(2);
fs.appendFileSync(process.env.FAKE_GH_LOG, JSON.stringify(args) + "\\n");
const store = process.env.FAKE_GH_COMMENTS;
const comments = fs.existsSync(store) ? JSON.parse(fs.readFileSync(store, "utf8")) : [];
const post = args.includes("POST");
if ((process.env.FAKE_GH_FAIL || "") === (post ? "post" : "read")) {
  process.stderr.write("gh: refused by the kata (HTTP 403)\\n");
  process.exit(1);
}
if (post) {
  const field = args[args.indexOf("-f") + 1];
  comments.push({ id: comments.length + 1, body: field.slice("body=".length), path: args.find((a) => a.startsWith("repos/")) });
  fs.writeFileSync(store, JSON.stringify(comments));
  process.stdout.write(JSON.stringify(comments[comments.length - 1]));
} else {
  const page = Number((/[?&]page=(\\d+)/.exec(args.find((a) => a.startsWith("repos/")) || "") || [0, 1])[1]);
  process.stdout.write(JSON.stringify(comments.slice((page - 1) * 100, page * 100)));
}
`;

/**
 * Puts the fake gh on a bin directory of the session, its comments shared by the origins' sessions.
 * @param {string} root the session's root
 * @returns {{ bin: string, log: string, comments: string }}
 */
function fakeGh(root) {
  const bin = path.join(root, "bin");
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, "gh"), FAKE_GH, { mode: 0o755 });
  return { bin, log: path.join(root, "gh-calls.jsonl"), comments: path.join(path.dirname(root), "comments.json") };
}

/** The comments the fake gh holds. @param {ReturnType<typeof stage>} s @returns {{ body: string, path: string }[]} */
export function comments(s) {
  return fs.existsSync(s.gh.comments) ? JSON.parse(fs.readFileSync(s.gh.comments, "utf8")) : [];
}

/** The calls the fake gh received. @param {ReturnType<typeof stage>} s @returns {string[][]} */
export function ghCalls(s) {
  if (!fs.existsSync(s.gh.log)) return [];
  return fs.readFileSync(s.gh.log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

/**
 * The environment a hook of the session runs in.
 * @param {ReturnType<typeof stage>} s @param {Record<string, string>} [env]
 * @returns {Record<string, string | undefined>}
 */
export function hookEnv(s, env = {}) {
  return {
    ...process.env,
    PATH: `${s.gh.bin}${path.delimiter}${process.env.PATH ?? ""}`,
    HOME: s.home,
    CLAUDE_CONFIG_DIR: path.join(s.home, ".claude"),
    HEARTBEAT_REPO_ROOT: s.repos,
    CCR_TRIGGER_HEAD_REF: s.ref,
    CCR_TRIGGER_REPO: ORDER_REPO,
    CCR_TRIGGER_PR_NUMBER: ORDER_PR,
    CLAUDE_CODE_REMOTE_SESSION_ID: REMOTE_SESSION,
    FAKE_GH_LOG: s.gh.log,
    FAKE_GH_COMMENTS: s.gh.comments,
    FAKE_GH_FAIL: "",
    ...env,
  };
}

/**
 * @param {ReturnType<typeof stage>} s
 * @param {Record<string, unknown>} input
 * @param {Record<string, string>} [env]
 */
export function fire(s, input, env = {}) {
  const r = spawnSync("node", [DRIVER], {
    input: JSON.stringify({ transcript_path: s.transcript, session_id: "kata", ...input }),
    encoding: "utf8",
    env: hookEnv(s, env),
  });
  return { code: r.status, out: r.stdout ?? "", err: r.stderr ?? "" };
}

/** The driver's log of the session. @param {ReturnType<typeof stage>} s @returns {Record<string, any>[]} */
export function driverLog(s) {
  const file = path.join(s.home, ".claude", "review-driver.jsonl");
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

/** A valid result for the session's order. @param {ReturnType<typeof stage>} s */
export function resultFor(s) {
  return { order_id: s.id, pr: "pandoscope/meta#143", head: "22056ce0", pass: "spec-fidelity", model_tier: "sonnet", findings: [] };
}

/** @param {ReturnType<typeof stage>} s @param {unknown} doc */
export function writeResult(s, doc) {
  fs.mkdirSync(path.dirname(s.result), { recursive: true });
  fs.writeFileSync(s.result, JSON.stringify(doc));
}

/** Every ref an origin holds, with its commit. @param {string} remote */
export function refs(remote) {
  return sh(path.dirname(remote), "git", "--git-dir", remote, "for-each-ref", "--format=%(refname) %(objectname)");
}

/** The commit an origin's branch points at. @param {string} remote @param {string} branch */
export function tip(remote, branch) {
  return sh(path.dirname(remote), "git", "--git-dir", remote, "rev-parse", `refs/heads/${branch}`);
}

/**
 * One issue read call and its result, as the transcript records them.
 * @param {string} id @param {string} owner @param {string} repo @param {number} n @param {boolean} [error]
 */
export function issueRead(id, owner, repo, n, error = false) {
  return (
    `${JSON.stringify({ type: "assistant", message: { role: "assistant", model: "m", content: [{ type: "tool_use", id, name: "mcp__github__issue_read", input: { method: "get", owner, repo, issue_number: n } }] } })}\n` +
    `${JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, is_error: error, content: [{ type: "text", text: "{\"number\":1}" }] }] } })}\n`
  );
}

/**
 * One Bash call and its result, as the transcript records them (skills#307).
 * @param {string} id @param {string} command @param {boolean} [error]
 */
export function bashRead(id, command, error = false) {
  return (
    `${JSON.stringify({ type: "assistant", message: { role: "assistant", model: "m", content: [{ type: "tool_use", id, name: "Bash", input: { command } }] } })}\n` +
    `${JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, is_error: error, content: [{ type: "text", text: "{\"number\":1}" }] }] } })}\n`
  );
}
