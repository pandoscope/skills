// A review of a waybill pull request keeps its order (skills#321).
//
// Before a review the composer switches the clone of the reviewed repository to the pull request's head.
// When the reviewed repository is the waybill, the order file leaves the clone's working tree.
// The driver finds the order on the order's branch instead,
// and keeps the result in a checkout of that branch beside the clones.
// A session whose order cannot be read fails at every hook, and the failure names the file.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import {
  DRIVER,
  SESSION_ID,
  WAYBILL_REVIEW_ID,
  WAYBILL_REVIEW_ORDER,
  comments,
  fire,
  hookEnv,
  orderCheckout,
  origins,
  placeOrder,
  refs,
  resultFor,
  sessionFor,
  sh,
  stage,
  switchToWaybillPull,
  tip,
} from "./fixtures.mjs";

const START = { hook_event_name: "SessionStart", source: "startup" };
const RESUME = { hook_event_name: "SessionStart", source: "resume" };
const PYTHON = { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "python3 -m pytest" } };

/** A session whose order reviews a waybill pull request. */
function waybillReview() {
  return stage(WAYBILL_REVIEW_ID, WAYBILL_REVIEW_ORDER);
}

/** The result file in the checkout of the order's branch. @param {ReturnType<typeof stage>} s */
function checkoutResult(s) {
  return path.join(orderCheckout(s), "results", `${s.id}.json`);
}

/** @param {ReturnType<typeof stage>} s */
function writeCheckoutResult(s) {
  const file = checkoutResult(s);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ ...resultFor(s), pr: "pandoscope/waybill#185" }));
}

/** The result file on origin's order branch. @param {ReturnType<typeof stage>} s */
function pushedResult(s) {
  return JSON.parse(sh(s.waybill, "git", "--git-dir", s.origins.waybill, "show", `refs/heads/${s.ref}:results/${s.id}.json`));
}

/**
 * Runs the sentinel's skip test, `--is-review`.
 * @param {ReturnType<typeof stage>} s @param {Record<string, string>} [env]
 */
function isReview(s, env = {}) {
  const r = spawnSync("node", [DRIVER, "--is-review"], {
    input: JSON.stringify({ transcript_path: s.transcript }),
    encoding: "utf8",
    env: hookEnv(s, env),
  });
  return { code: r.status, err: r.stderr ?? "" };
}

describe("a review of a waybill pull request", () => {
  for (const [when, steps] of [
    ["before", ["switch", "start"]],
    ["after", ["start", "switch"]],
  ]) {
    it(`holds the read-only gate and pushes the result on the order's branch, the composer's switch ${when} the start`, () => {
      const s = waybillReview();
      const before = tip(s.origins.waybill, s.ref);
      /** @type {string} */
      let head = "";
      for (const step of steps) {
        if (step === "switch") head = switchToWaybillPull(s);
        else assert.equal(fire(s, START).code, 0);
      }
      assert.ok(!fs.existsSync(s.order), "the composer's switch took the order file from the working tree");

      const denied = fire(s, PYTHON);
      assert.equal(denied.code, 2, denied.err);
      assert.match(denied.err, /python3.*not a read command/);
      const intoReviewed = fire(s, { hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: s.result } });
      assert.equal(intoReviewed.code, 2, "the reviewed tree is no place for the result");
      assert.ok(intoReviewed.err.includes(checkoutResult(s)), intoReviewed.err);
      const write = fire(s, { hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: checkoutResult(s) } });
      assert.equal(write.code, 0, write.err);

      writeCheckoutResult(s);
      const stop = fire(s, { hook_event_name: "Stop" });
      assert.equal(stop.code, 0, stop.err);
      assert.match(stop.err, /Review complete/);
      const after = tip(s.origins.waybill, s.ref);
      sh(s.waybill, "git", "fetch", "-q", "origin");
      // The start's commit and the completed result's, each adding to the result file alone.
      assert.equal(sh(s.waybill, "git", "log", "--format=%s", `${before}..${after}`), `result: ${s.id}\nresult: ${s.id}`);
      assert.equal(sh(s.waybill, "git", "diff", "--name-status", before, after), `A\tresults/${s.id}.json`);
      const doc = pushedResult(s);
      assert.equal(doc.session_id, SESSION_ID);
      assert.equal(doc.role, "reviewer");
      assert.equal(doc.state, "complete");
      assert.equal(doc.pr, "pandoscope/waybill#185");
      // The clone of the waybill stays on the reviewed head, clean.
      assert.equal(sh(s.waybill, "git", "rev-parse", "HEAD"), head);
      assert.equal(sh(s.waybill, "git", "status", "--porcelain"), "");
      assert.equal(tip(s.origins.waybill, "pull-185"), head);
      assert.equal(comments(s).length, 1);
    });
  }

  it("records each clone once in the result, not the checkout of the order's branch", () => {
    const s = waybillReview();
    const head = switchToWaybillPull(s);
    assert.equal(fire(s, START).code, 0);
    const owner = path.basename(s.origins.root);
    assert.deepEqual(pushedResult(s).checkouts, [
      { repository: `${owner}/meta`, commit: sh(s.clone, "git", "rev-parse", "HEAD") },
      { repository: `${owner}/waybill`, commit: head },
    ]);
  });

  it("keeps a review of another repository's pull request in the clone of the waybill", () => {
    const s = stage();
    assert.equal(fire(s, START).code, 0);
    const write = fire(s, { hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: s.result } });
    assert.equal(write.code, 0, write.err);
    assert.ok(!fs.existsSync(orderCheckout(s)));
  });
});

describe("the documents of a review of a waybill pull request", () => {
  const repo = path.join(path.dirname(DRIVER), "..", "..");
  it("every pass file sends the result to the checkout of the order's branch when the waybill is under review", () => {
    for (const pass of ["spec-fidelity", "prose"]) {
      const text = fs.readFileSync(path.join(repo, `original/thread-ledger/review/${pass}.md`), "utf8");
      assert.ok(text.includes("the pull request under review is the waybill's own"), pass);
      assert.ok(text.includes("`.order-checkout/` under your working directory"), pass);
    }
  });
  it("SKILL.md says where the driver reads the order and keeps the result, and how an unreadable order fails", () => {
    const skill = fs.readFileSync(path.join(repo, "original/thread-ledger/SKILL.md"), "utf8");
    assert.match(skill, /reads the order file `orders\/<order id>\.yml` from origin's order branch/);
    assert.match(skill, /worktree of origin's order branch at `\.order-checkout\/`/);
    assert.match(skill, /cannot be read fails at every hook, and the failure names the order file/);
  });
  it("SKILL.md names no working-tree path for the order", () => {
    const skill = fs.readFileSync(path.join(repo, "original/thread-ledger/SKILL.md"), "utf8");
    assert.doesNotMatch(skill, /`waybill\/orders\/<name>\.yml`/);
    assert.match(skill, /The driver reads the order `orders\/<name>\.yml` from origin's order branch `order\/<name>`/);
  });
});

describe("a resume of a review of a waybill pull request", () => {
  it("finds its order and stays a review in the same container", () => {
    const s = waybillReview();
    switchToWaybillPull(s);
    assert.equal(fire(s, START).code, 0);
    const pushed = tip(s.origins.waybill, s.ref);
    // The composer switches the clone again on the resume.
    switchToWaybillPull(s);
    const again = fire(s, RESUME);
    assert.equal(again.code, 0, again.out);
    assert.equal(tip(s.origins.waybill, s.ref), pushed);
    assert.equal(comments(s).length, 1);
    assert.equal(isReview(s).code, 0);
    assert.equal(fire(s, PYTHON).code, 2);
    writeCheckoutResult(s);
    const stop = fire(s, { hook_event_name: "Stop" });
    assert.equal(stop.code, 0, stop.err);
    assert.equal(pushedResult(s).state, "complete");
  });

  it("finds its order and stays a review in a fresh container", () => {
    const o = origins();
    placeOrder(o, WAYBILL_REVIEW_ID, WAYBILL_REVIEW_ORDER);
    const first = sessionFor(o, WAYBILL_REVIEW_ID);
    switchToWaybillPull(first);
    assert.equal(fire(first, START).code, 0);
    const pushed = tip(o.waybill, first.ref);

    const fresh = sessionFor(o, WAYBILL_REVIEW_ID);
    switchToWaybillPull(fresh);
    const again = fire(fresh, RESUME);
    assert.equal(again.code, 0, again.out);
    assert.equal(tip(o.waybill, fresh.ref), pushed);
    assert.equal(comments(fresh).length, 1);
    assert.equal(isReview(fresh).code, 0);
    assert.equal(fire(fresh, PYTHON).code, 2);
    writeCheckoutResult(fresh);
    const stop = fire(fresh, { hook_event_name: "Stop" });
    assert.equal(stop.code, 0, stop.err);
    const doc = pushedResult(fresh);
    assert.equal(doc.session_id, SESSION_ID);
    assert.equal(doc.state, "complete");
  });
});

describe("a session whose order cannot be read", () => {
  /** @type {[string, () => { s: ReturnType<typeof stage>, env: Record<string, string>, file: RegExp }][]} */
  const cases = [
    [
      "an order branch with no order",
      () => ({ s: stage(), env: { CCR_TRIGGER_HEAD_REF: "order/no_such_order_1" }, file: /orders\/no_such_order_1\.yml/ }),
    ],
    [
      "a waybill clone that holds neither the order file nor the order's branch",
      () => {
        const s = waybillReview();
        switchToWaybillPull(s);
        sh(s.waybill, "git", "update-ref", "-d", `refs/remotes/origin/${s.ref}`);
        return { s, env: {}, file: new RegExp(`orders/${s.id}\\.yml`) };
      },
    ],
    [
      "a session that names no directory of clones",
      () => {
        const s = stage();
        return { s, env: { HEARTBEAT_REPO_ROOT: "", SESSION_ROOT: "" }, file: new RegExp(`orders/${s.id}\\.yml`) };
      },
    ],
  ];
  for (const [name, make] of cases) {
    it(`fails at every hook and names the file: ${name}`, () => {
      const { s, env, file } = make();
      const before = refs(s.origins.waybill);

      const start = fire(s, START, env);
      assert.equal(start.code, 1);
      assert.match(start.out, file);

      for (const tool of [PYTHON, { hook_event_name: "PreToolUse", tool_name: "Read", tool_input: { file_path: "/etc/hostname" } }]) {
        const pre = fire(s, tool, env);
        assert.equal(pre.code, 2, `${tool.tool_name} passed`);
        assert.match(pre.err, file);
      }

      const stop = fire(s, { hook_event_name: "Stop" }, env);
      assert.equal(stop.code, 2);
      assert.match(stop.err, file);
      // The guarded Stop releases the session, and still fails with the file's name.
      const guarded = fire(s, { hook_event_name: "Stop", stop_hook_active: true }, env);
      assert.equal(guarded.code, 1);
      assert.match(guarded.err, file);

      const sentinel = isReview(s, env);
      assert.equal(sentinel.code, 2);
      assert.match(sentinel.err, file);

      assert.equal(refs(s.origins.waybill), before);
      assert.equal(comments(s).length, 0);
    });
  }
});
