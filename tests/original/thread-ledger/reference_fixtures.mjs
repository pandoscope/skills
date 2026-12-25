// Fixtures for the reference-list suites (skills#342, skills#365).
//
// A session root as `ledger references` finds it: the store, the
// waybill clone beside it, the session's clones, a transcript, and a
// fake `gh` first on PATH that answers from a table and logs each call,
// so a test can count the forge requests the command makes.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { SKILL, tempStore, writeLog } from "./helpers.mjs";

export const LEDGER = path.join(SKILL, "ledger.mjs");
export const URL = "https://claude.test/code/session_refs";
export const SESSION = "session_refs";
export const TURN = "2026-12-10T10:00:00.000Z";

const IDENTITY = {
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.test",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.test",
};

export function git(cwd, ...args) {
  const result = spawnSync("git", ["-C", cwd, ...args], {
    encoding: "utf8",
    env: { ...process.env, ...IDENTITY },
  });
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

// The fake forge CLI. CommonJS, because a file without an extension
// outside any package loads as CommonJS. It answers `gh api ... <path>`
// with the table entry for the path, or for a key ending in `*` that
// the path starts with, and fails as gh does for anything else. An
// entry `{__fail: <message>}` fails with that message, as gh does when
// the forge answers an error or cannot be reached. A repository's list
// of open pull requests and a pull request's check runs that the table
// does not name are empty (skills#392), as a forge answers for a
// repository with no open pull request and a head no check ran on. A
// cold run's list of a repository (skills#459) that the table does not
// name holds the single items the table answers for that repository,
// newest first, one page of 100 at a time.
const FAKE_GH = `#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const args = process.argv.slice(2);
fs.appendFileSync(path.join(__dirname, "calls.log"), JSON.stringify(args) + "\\n");
const target = args[args.length - 1];
const replies = JSON.parse(fs.readFileSync(path.join(__dirname, "replies.json"), "utf8"));
const cold = /^repos\\/([^/]+\\/[^/]+)\\/(issues|pulls)\\?state=all&sort=created&direction=desc&per_page=100&page=(\\d+)$/.exec(target);
if (cold && !Object.prototype.hasOwnProperty.call(replies, target)) {
  const [, repo, kind, page] = cold;
  const items = new Map();
  for (const [name, reply] of Object.entries(replies)) {
    const single = name.startsWith("repos/" + repo + "/" + kind + "/") && /\\/\\d+$/.test(name);
    const byHead = kind === "pulls" && name.startsWith("repos/" + repo + "/pulls?state=all&head=");
    for (const item of single ? [reply] : byHead ? [].concat(reply) : []) {
      if (item && item.number) items.set(item.number, item);
    }
  }
  const newest = [...items.values()].sort((a, b) => b.number - a.number);
  process.stdout.write(JSON.stringify(newest.slice((page - 1) * 100, page * 100)));
  process.exit(0);
}
const key = Object.prototype.hasOwnProperty.call(replies, target)
  ? target
  : Object.keys(replies).find((k) => k.endsWith("*") && target.startsWith(k.slice(0, -1)));
if (key === undefined && /\\/pulls\\?state=open&/.test(target)) {
  process.stdout.write("[]");
  process.exit(0);
}
if (key === undefined && /\\/check-runs\\?/.test(target)) {
  process.stdout.write(JSON.stringify({ total_count: 0, check_runs: [] }));
  process.exit(0);
}
if (key === undefined) {
  process.stderr.write("gh: Not Found (HTTP 404) " + target + "\\n");
  process.exit(1);
}
if (replies[key] && typeof replies[key].__fail === "string") {
  process.stderr.write(replies[key].__fail + "\\n");
  process.exit(1);
}
process.stdout.write(JSON.stringify(replies[key]));
`;

/**
 * A session root: the store, a waybill clone beside it, one clone, a fake gh.
 *
 * Returns the paths and a commit hash of the clone whose 7-character
 * prefix holds a letter, as a hash written in prose does.
 */
export function sessionRoot(events, { codes = { sk: "pandoscope/skills" }, replies = {} } = {}) {
  const store = tempStore();
  const top = path.dirname(store);
  const base = path.join(top, `refs-${path.basename(store)}`);
  fs.mkdirSync(base);
  fs.renameSync(store, path.join(base, "store"));
  const root = path.join(base, "store");
  writeLog(root, SESSION, events);
  fs.writeFileSync(path.join(root, "ledger", `${SESSION}.url`), `${URL}\n`);
  fs.mkdirSync(path.join(base, "waybill"));
  fs.writeFileSync(path.join(base, "waybill", "shortcodes.json"), JSON.stringify(codes));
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
  const bin = fakeGh(path.join(base, "bin"), replies);
  return { base, root, bin, repos: path.join(base, "repos"), hash };
}

/**
 * Write the fake gh into `bin`, answering from `replies`.
 *
 * @param {string} bin a directory to create
 * @param {object} replies API path → JSON body; a key ending in `*` matches a prefix
 * @returns {string} `bin`, to put first on PATH
 */
export function fakeGh(bin, replies) {
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, "gh"), FAKE_GH, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, "replies.json"), JSON.stringify(replies));
  return bin;
}

/**
 * Turn the session's waybill checkout into a clone holding orders.
 *
 * Each order is committed on its own branch `order/<name>` and left as
 * the remote-tracking ref a fetch leaves, with its result file when the
 * order names a session or a result. The result file is incomplete
 * unless `result` says otherwise. An order without a role and a pass is
 * a spec-fidelity review.
 *
 * @param {{base: string}} s the session root
 * @param {{name: string, subject: string, tickets: string[], role?: string, pass?: string, session?: string, result?: object}[]} orders
 */
export function waybillOrders(s, orders) {
  const waybill = path.join(s.base, "waybill");
  git(waybill, "init", "-q", "-b", "main");
  git(waybill, "add", "-A");
  git(waybill, "commit", "-q", "-m", "chore: map");
  for (const order of orders) {
    git(waybill, "checkout", "-q", "-b", `order/${order.name}`, "main");
    fs.mkdirSync(path.join(waybill, "orders"), { recursive: true });
    const yml = [
      `id: ${order.name}`,
      `role: ${order.role ?? "reviewer"}`,
      `pass: ${order.pass ?? "spec-fidelity"}`,
      "model_tier: opus",
      `subject: ${order.subject}`,
      "tickets:",
      ...order.tickets.map((ticket) => `  - ${ticket}`),
      "",
    ].join("\n");
    fs.writeFileSync(path.join(waybill, "orders", `${order.name}.yml`), yml);
    if (order.session || order.result) {
      fs.mkdirSync(path.join(waybill, "results"), { recursive: true });
      fs.writeFileSync(
        path.join(waybill, "results", `${order.name}.json`),
        JSON.stringify({ order_id: order.name, session_id: order.session, state: "incomplete", ...order.result }),
      );
    }
    git(waybill, "add", "-A");
    git(waybill, "commit", "-q", "-m", `chore: order ${order.name}`);
    git(waybill, "update-ref", `refs/remotes/origin/order/${order.name}`, "HEAD");
    git(waybill, "checkout", "-q", "main");
    git(waybill, "branch", "-q", "-D", `order/${order.name}`);
  }
}

/**
 * Replace the result file an order's branch holds, as a fetch of another
 * session's push does.
 *
 * @param {{base: string}} s the session root
 * @param {string} name the order, placed by `waybillOrders`
 * @param {string} text the file's new text, written as it stands
 */
export function replaceResult(s, name, text) {
  const waybill = path.join(s.base, "waybill");
  git(waybill, "checkout", "-q", "-b", `order/${name}`, `refs/remotes/origin/order/${name}`);
  fs.mkdirSync(path.join(waybill, "results"), { recursive: true });
  fs.writeFileSync(path.join(waybill, "results", `${name}.json`), text);
  git(waybill, "add", "-A");
  git(waybill, "commit", "-q", "-m", `chore: result of ${name}`);
  git(waybill, "update-ref", `refs/remotes/origin/order/${name}`, "HEAD");
  git(waybill, "checkout", "-q", "main");
  git(waybill, "branch", "-q", "-D", `order/${name}`);
}

/** Replace the fake forge's answers. */
export function setReplies(s, replies) {
  fs.writeFileSync(path.join(s.bin, "replies.json"), JSON.stringify(replies));
}

/**
 * Whether a request target is one of the open file's section reads
 * (skills#392): a repository's open pull requests or a head's check
 * runs, which `test_reference_sections.mjs` counts.
 *
 * @param {string} target the API path the fake gh answered
 * @returns {boolean}
 */
export function isSectionRead(target) {
  return /\/pulls\?state=open&|\/check-runs\?/.test(target);
}

/** The forge requests the fake gh has answered, each as its argument list. */
export function ghCalls(s) {
  const file = path.join(s.bin, "calls.log");
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
}

export function opened(at, extra = {}) {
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

/** A progress event of thread `fix-it` that records pull request `pr`. */
export function recordsPr(at, pr) {
  return { ev: "progress", thread: "fix-it", pct: 50, pr, at, anchor: { session: SESSION, msg: 2, url: URL } };
}

export function text(at, body) {
  return { type: "assistant", timestamp: at, message: { role: "assistant", content: [{ type: "text", text: body }] } };
}

export function toolUse(at, id) {
  return {
    type: "assistant",
    timestamp: at,
    message: { role: "assistant", content: [{ type: "tool_use", id, name: "Bash", input: { command: "true" } }] },
  };
}

export function toolResult(at, id) {
  return {
    type: "user",
    timestamp: at,
    message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] },
  };
}

export function userTurn(at, body) {
  return { type: "user", timestamp: at, message: { role: "user", content: body } };
}

/** One turn of work: the text, then a tool call and its result. */
export function work(at, body, id) {
  const t = new Date(at).getTime();
  return [
    text(new Date(t).toISOString(), body),
    toolUse(new Date(t + 1000).toISOString(), id),
    toolResult(new Date(t + 2000).toISOString(), id),
  ];
}

export function transcriptOf(base, records) {
  const file = path.join(base, "transcript.jsonl");
  fs.writeFileSync(file, [userTurn(TURN, "Go."), ...records].map((r) => JSON.stringify(r)).join("\n") + "\n");
  return file;
}

export function appendRecords(file, records) {
  fs.appendFileSync(file, records.map((r) => JSON.stringify(r)).join("\n") + "\n");
}

/** The hook's compliance log under the session's home, holding `records`. */
export function complianceLog(base, records) {
  const dir = path.join(base, ".claude");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "reminder-compliance.jsonl"),
    records.map((record) => JSON.stringify({ session: SESSION, ...record })).join("\n") + "\n",
  );
}

/**
 * Run `ledger references` for the session, with the fake gh first on PATH.
 *
 * @returns {object} the spawn result, and as `openText` what the file of
 *   the open tree held right after the run, or null where there is none
 */
export function references(s, transcript, extra = {}) {
  const result = spawnSync(
    process.execPath,
    [LEDGER, "--root", s.root, "--session-url", URL, "--transcript", transcript, "references", "--repos", s.repos],
    { encoding: "utf8", env: { PATH: `${s.bin}${path.delimiter}${process.env.PATH}`, HOME: s.base, ...extra } },
  );
  const file = extra.LEDGER_OPEN_PATH ?? openFile(s);
  const openText = fs.existsSync(file) && fs.statSync(file).isFile() ? fs.readFileSync(file, "utf8") : null;
  return { ...result, openText };
}

/** The file `ledger references` writes the open tree to, unless `LEDGER_OPEN_PATH` names another (skills#394). */
export function openFile(s) {
  return path.join(s.repos, "open-in-session.md");
}

/** The heading of the open file's section that holds the tree (skills#392). */
export const TREE_HEADING = "## Everything else open";

/**
 * The open tree a file holds: after its heading and the line that says
 * when it was written, the lines of its section "Everything else open"
 * (skills#392), or the one line that says nothing is open.
 *
 * @param {string} text the file's text
 * @returns {string} the tree, ending in a newline
 */
export function treeOfFile(text) {
  const lines = text.split("\n");
  assert.equal(lines[0], "# Open in the session", text);
  assert.equal(lines[1], "", text);
  assert.match(lines[2], /^Written at \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z\.$/, text);
  assert.equal(lines[3], "", text);
  const body = lines.slice(4);
  if (body[0] === "Nothing open in the session.") return body.join("\n");
  const at = body.indexOf(TREE_HEADING);
  assert.ok(at >= 0, `the file holds no section ${TREE_HEADING}: ${text}`);
  assert.equal(body[at + 1], "", text);
  const rest = body.slice(at + 2);
  const next = rest.findIndex((line) => line.startsWith("## "));
  return (next < 0 ? rest : rest.slice(0, next)).join("\n").replace(/\n+$/, "\n");
}

/**
 * The open tree a run wrote, as `treeOfFile` reads it.
 *
 * @param {{openText: string|null}} result a run, as `references` returns it
 * @returns {string} the tree, ending in a newline
 */
export function openTree(result) {
  assert.ok(result.openText !== null, "the run wrote no file of the open tree");
  return treeOfFile(result.openText);
}

/**
 * The part of a run's output from **This turn** on.
 *
 * @param {string} stdout what `ledger references` printed
 * @returns {string}
 */
export function turnPart(stdout) {
  const at = stdout.indexOf("**This turn**");
  assert.ok(at >= 0, `the output holds **This turn**: ${stdout}`);
  return stdout.slice(at);
}

/** When the fixtures' tickets and pull requests were opened, before any turn of a session. */
export const CREATED = "2026-12-01T00:00:00Z";

/** A ticket as the forge's issues endpoint returns it. */
export function issue(n, title, state = "open") {
  return { number: n, title, state, body: "", created_at: CREATED };
}

/** A pull request as the forge's issues endpoint returns it. */
export function pull(n, title, { state = "open", merged = false, body = "" } = {}) {
  return {
    number: n,
    title,
    state: merged ? "closed" : state,
    body,
    created_at: CREATED,
    pull_request: { merged_at: merged ? "2026-12-09T00:00:00Z" : null },
  };
}

/** An order's waybill pull request, as the forge's pulls endpoint returns it. */
export function orderPull(n, name, state = "open") {
  return { number: n, title: `order: ${name}`, state, merged_at: null, body: "", created_at: CREATED, head: { ref: `order/${name}` } };
}

/** A pull request as the forge's pulls endpoint returns it, from the branch `head`. */
export function pullFrom(n, title, head, { state = "open", merged = false, body = "" } = {}) {
  return {
    number: n,
    title,
    state: merged ? "closed" : state,
    merged_at: merged ? "2026-12-09T00:00:00Z" : null,
    body,
    created_at: CREATED,
    head: { ref: head },
  };
}

/** The repository of the review fixtures below. */
const REVIEWED = "pandoscope/skills";

/** Check runs as the forge answers them: each `[name, conclusion]`, a null conclusion still running. */
export function checkRuns(runs) {
  return {
    total_count: runs.length,
    check_runs: runs.map(([name, conclusion], at) => ({
      id: at + 1,
      name,
      status: conclusion === null ? "in_progress" : "completed",
      conclusion,
    })),
  };
}

/** Checks that pass apart from the approval gate, which fails, and the aggregate that waits on it. */
export const PASSING = checkRuns([
  ["prek (all hooks, all files)", "success"],
  ["merge approval", "failure"],
  ["ci-ok", "failure"],
]);

/** The forge's answers for orders' waybill pull requests, `[name, n, state]` each. */
export function orderReplies(list) {
  const replies = {};
  for (const [name, n, state = "open"] of list) {
    replies[`repos/pandoscope/waybill/pulls?state=all&head=pandoscope:order/${name}`] = [orderPull(n, name, state)];
  }
  return replies;
}

/** A complete spec-fidelity review of pandoscope/skills pull request `pr` with `findings` findings, for `waybillOrders`. */
export function review(name, pr, findings = 0) {
  return {
    name,
    subject: `${REVIEWED}#${pr}`,
    tickets: [`${REVIEWED}#12`],
    result: { state: "complete", findings: Array.from({ length: findings }, (_, at) => ({ at: `a.mjs:${at + 1}` })) },
  };
}

/**
 * Commit disposition files on the waybill's main, and leave main as a fetch leaves `origin/main`.
 *
 * A file states `review: complete` unless its value says otherwise
 * (skills#449): a list gives the status of each finding, and an object
 * `{review, statuses}` also how the review ended, a null `review` for a
 * file without the field. A file without entries reads `entries: []`.
 *
 * @param {{base: string}} s the session root
 * @param {Record<string, string[] | {review: string|null, statuses: string[]}>} files an order's name → its file
 */
export function dispositions(s, files) {
  const waybill = path.join(s.base, "waybill");
  fs.mkdirSync(path.join(waybill, "dispositions"), { recursive: true });
  for (const [name, file] of Object.entries(files)) {
    const { review = "complete", statuses } = Array.isArray(file) ? { statuses: file } : file;
    const entries = statuses.flatMap((status, at) => [
      `  - finding: ${at}`,
      `    at: "a.mjs:${at + 1}"`,
      `    owner: [${REVIEWED}#40]`,
      `    status: "${status}"`,
    ]);
    const text = [
      `order: ${name}`,
      ...(review === null ? [] : [`review: ${review}`]),
      `findings: results/${name}.json`,
      `reviewed_head: ${REVIEWED}@abc`,
      entries.length ? "entries:" : "entries: []",
      ...entries,
      "",
    ];
    fs.writeFileSync(path.join(waybill, "dispositions", `${name}.yml`), text.join("\n"));
  }
  git(waybill, "add", "-A");
  git(waybill, "commit", "-q", "-m", "dispositions");
  git(waybill, "update-ref", "refs/remotes/origin/main", "HEAD");
}
