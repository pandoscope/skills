// The driver's session start (skills#319, skills#315).
//
// At SessionStart of a session that a waybill order fired, whatever its role,
// the driver pushes the result file with the session's id on the order's branch
// and posts the id on the order's pull request.
// A review session's Stop completes the same file.
// Staged with real clones, bare origins and a fake gh on the session's path.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { ATTRIBUTION_FOOTER } from "../../../original/thread-ledger/core/attribution.mjs";
import { repositoryOf } from "../../../original/thread-ledger/order/start.mjs";
import { findingsProblems } from "../../../original/thread-ledger/review/policy.mjs";
import {
  IMPLEMENTER_ID,
  IMPLEMENTER_ORDER,
  ORDER_ID,
  ORDER_PR,
  ORDER_REPO,
  REMOTE_SESSION,
  RUN,
  SESSION_ID,
  SESSION_URL,
  comments,
  driverLog,
  fire,
  ghCalls,
  hookEnv,
  origins,
  placeOrder,
  refs,
  resultFor,
  sessionFor,
  sh,
  stage,
  tip,
  writeResult,
} from "./fixtures.mjs";

const START = { hook_event_name: "SessionStart", source: "startup" };

/** The result file on origin's order branch. @param {ReturnType<typeof stage>} s */
function pushedResult(s) {
  return sh(s.waybill, "git", "--git-dir", s.origins.waybill, "show", `refs/heads/${s.ref}:results/${s.id}.json`);
}

/** Each clone of the session with the repository its origin names and the commit it stands on. @param {ReturnType<typeof stage>} s */
function checkouts(s) {
  const owner = path.basename(s.origins.root);
  return [
    { repository: `${owner}/meta`, commit: sh(s.clone, "git", "rev-parse", "HEAD") },
    { repository: `${owner}/waybill`, commit: sh(s.waybill, "git", "rev-parse", "HEAD") },
  ];
}

/**
 * Puts a pre-commit hook in the clone of the waybill that records each run.
 * @param {ReturnType<typeof stage>} s
 * @returns {() => number} how often the hook ran
 */
function recordingHook(s) {
  const hooks = path.join(s.root, "waybill-hooks");
  const runs = path.join(s.root, "pre-commit-runs");
  fs.mkdirSync(hooks, { recursive: true });
  fs.writeFileSync(path.join(hooks, "pre-commit"), `#!/bin/sh\necho ran >> "${runs}"\n`, { mode: 0o755 });
  sh(s.waybill, "git", "config", "core.hooksPath", hooks);
  return () => (fs.existsSync(runs) ? fs.readFileSync(runs, "utf8").split("\n").filter(Boolean).length : 0);
}

describe("session start", () => {
  for (const [role, id, text] of [
    ["implementer", IMPLEMENTER_ID, IMPLEMENTER_ORDER],
    ["reviewer", ORDER_ID, undefined],
  ]) {
    it(`pushes one commit that adds only the result file, for an order with role: ${role}`, () => {
      const s = stage(id, text);
      const before = tip(s.origins.waybill, s.ref);
      const start = fire(s, START);
      assert.equal(start.code, 0, start.out + start.err);
      const after = tip(s.origins.waybill, s.ref);
      sh(s.waybill, "git", "fetch", "-q", "origin");
      assert.equal(sh(s.waybill, "git", "rev-list", "--count", `${before}..${after}`), "1");
      assert.equal(sh(s.waybill, "git", "diff", "--name-status", before, after), `A\tresults/${id}.json`);
    });
  }

  it("writes the order's id and role, the session's id, each checkout's repository and commit, and the incomplete state", () => {
    const s = stage(IMPLEMENTER_ID, IMPLEMENTER_ORDER);
    const expected = checkouts(s);
    assert.equal(fire(s, START).code, 0);
    assert.deepEqual(JSON.parse(pushedResult(s)), {
      order_id: IMPLEMENTER_ID,
      role: "implementer",
      session_id: SESSION_ID,
      checkouts: expected,
      state: "incomplete",
    });
  });

  // The footer says the driver posted the comment, not the model (review-principal-sk320-1, finding 3).
  // It is one `---` block: the driver's line, then the attribution line,
  // so the session's GitHub route appends no second footer (review-principal-sk320-2, finding 0).
  it("posts one comment on the order's pull request: the session's id and link, then one footer", () => {
    const s = stage(IMPLEMENTER_ID, IMPLEMENTER_ORDER);
    assert.equal(fire(s, START).code, 0);
    const posted = comments(s);
    assert.equal(posted.length, 1);
    const footer = `---\n_Posted by the driver of the session \`${SESSION_ID}\`, not by the model._\n\n${ATTRIBUTION_FOOTER}`;
    assert.equal(posted[0].body, `${SESSION_ID}\n${SESSION_URL}\n\n${footer}`);
    assert.equal(posted[0].path, `repos/${ORDER_REPO}/issues/${ORDER_PR}/comments`);
  });

  it("ends the comment in one footer that carries the attribution line once, as its last line", () => {
    const s = stage(IMPLEMENTER_ID, IMPLEMENTER_ORDER);
    assert.equal(fire(s, START).code, 0);
    const [{ body }] = comments(s);
    const lines = body.split("\n");
    assert.equal(lines.filter((line) => line === "---").length, 1);
    assert.equal(body.split(ATTRIBUTION_FOOTER).length - 1, 1);
    assert.equal(lines.at(-1), ATTRIBUTION_FOOTER);
  });

  it("puts no store address and no environment value but the session's id into the file or the comment", () => {
    const s = stage(IMPLEMENTER_ID, IMPLEMENTER_ORDER);
    const extra = {
      SESSION_MEMORY_URL: "https://github.com/pandoscope/session-memory",
      DECISION_MEMORY_URL: "https://github.com/pandoscope/decision-memory",
      KATA_SECRET: "kata-secret-value-0001",
    };
    // A clone's origin may carry the address of the git proxy; the file names the repository only.
    sh(s.clone, "git", "remote", "set-url", "origin", `http://local_proxy@127.0.0.1:9/git/${path.basename(s.origins.root)}/meta`);
    assert.equal(fire(s, START, extra).code, 0);
    // The result file holds no link: the session's link repeats its id (review-principal-sk320-1, finding 0).
    /** @type {[string, string[] | null][]} */
    const texts = [
      [pushedResult(s), null],
      [comments(s)[0].body, [SESSION_URL]],
    ];
    const env = hookEnv(s, extra);
    for (const [text, links] of texts) {
      // The attribution line links to Claude Code, not to a store (review-principal-sk320-2, finding 0).
      assert.deepEqual(text.replace(ATTRIBUTION_FOOTER, "").match(/[a-z]+:\/\/[^"\s]+/g), links, text);
      for (const [name, value] of Object.entries(env)) {
        if (name === "CLAUDE_CODE_REMOTE_SESSION_ID" || !value || value.length < 8) continue;
        assert.ok(!text.includes(value), `${name}=${value} is in ${text}`);
      }
      assert.ok(text.includes(REMOTE_SESSION.slice("cse_".length)), text);
    }
  });

  // The decision to post comes from git, not from a read of the comments (review-principal-sk320-1, finding 1).
  it("spends one API call, the post, on the first start, and none on a resume, a compaction or a second start", () => {
    const s = stage(IMPLEMENTER_ID, IMPLEMENTER_ORDER);
    assert.equal(fire(s, START).code, 0);
    const calls = ghCalls(s);
    assert.equal(calls.length, 1, JSON.stringify(calls));
    assert.ok(calls[0].includes("POST"), JSON.stringify(calls));
    for (const source of ["resume", "compact", "startup"]) {
      assert.equal(fire(s, { hook_event_name: "SessionStart", source }).code, 0, source);
    }
    assert.equal(ghCalls(s).length, 1, JSON.stringify(ghCalls(s)));
  });

  it("makes no second commit and no second comment on a resume, a compaction or a second start", () => {
    const s = stage(IMPLEMENTER_ID, IMPLEMENTER_ORDER);
    assert.equal(fire(s, START).code, 0);
    const after = tip(s.origins.waybill, s.ref);
    for (const source of ["resume", "compact", "startup", "clear"]) {
      const again = fire(s, { hook_event_name: "SessionStart", source });
      assert.equal(again.code, 0, `${source}: ${again.out}`);
      assert.equal(tip(s.origins.waybill, s.ref), after, source);
      assert.equal(comments(s).length, 1, source);
    }
  });

  it("makes no second commit and no second comment when the same session resumes in a fresh container", () => {
    const o = origins();
    placeOrder(o, IMPLEMENTER_ID, IMPLEMENTER_ORDER);
    const first = sessionFor(o, IMPLEMENTER_ID);
    assert.equal(fire(first, START).code, 0);
    const after = tip(o.waybill, first.ref);
    const fresh = sessionFor(o, IMPLEMENTER_ID);
    const again = fire(fresh, { hook_event_name: "SessionStart", source: "resume" });
    assert.equal(again.code, 0, again.out);
    assert.equal(tip(o.waybill, first.ref), after);
    assert.equal(comments(fresh).length, 1);
    assert.deepEqual(ghCalls(fresh), []);
  });

  // The driver's commit runs the waybill's hooks (review-principal-sk320-1, finding 2).
  it("runs the waybill's commit hooks on the start's commit", () => {
    const s = stage(IMPLEMENTER_ID, IMPLEMENTER_ORDER);
    const ran = recordingHook(s);
    assert.equal(fire(s, START).code, 0);
    assert.equal(ran(), 1);
  });

  it("pushes nothing and posts nothing in a session that no order fired", () => {
    const s = stage(IMPLEMENTER_ID, IMPLEMENTER_ORDER);
    const before = [refs(s.origins.meta), refs(s.origins.waybill)];
    for (const ref of ["", "claude/some-branch"]) {
      const start = fire(s, START, { CCR_TRIGGER_HEAD_REF: ref });
      assert.equal(start.code, 0, start.out);
      assert.equal(start.out, "");
    }
    assert.deepEqual([refs(s.origins.meta), refs(s.origins.waybill)], before);
    assert.deepEqual(ghCalls(s), []);
    assert.ok(!fs.existsSync(s.result));
  });

  it("still posts the comment when the push fails, goes on, and names the failure in the driver's log", () => {
    const s = stage(IMPLEMENTER_ID, IMPLEMENTER_ORDER);
    const before = tip(s.origins.waybill, s.ref);
    fs.writeFileSync(path.join(s.origins.waybill, "hooks", "pre-receive"), "#!/bin/sh\necho refused by the kata >&2\nexit 1\n", { mode: 0o755 });
    const start = fire(s, START);
    assert.equal(start.code, 1);
    assert.match(start.out, /result file.*not pushed/);
    assert.match(start.out, /refused by the kata/);
    assert.equal(tip(s.origins.waybill, s.ref), before);
    assert.equal(comments(s).length, 1);
    const failed = driverLog(s).filter((r) => r.event === "start" && r.step === "result");
    assert.equal(failed.length, 1);
    assert.match(failed[0].failure, /refused by the kata/);
  });

  it("pushes the file of a start whose push failed on the next start, with no second comment", () => {
    const s = stage(IMPLEMENTER_ID, IMPLEMENTER_ORDER);
    const before = tip(s.origins.waybill, s.ref);
    const hook = path.join(s.origins.waybill, "hooks", "pre-receive");
    fs.writeFileSync(hook, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    assert.equal(fire(s, START).code, 1);
    fs.rmSync(hook);
    const again = fire(s, { hook_event_name: "SessionStart", source: "resume" });
    assert.equal(again.code, 0, again.out);
    const after = tip(s.origins.waybill, s.ref);
    sh(s.waybill, "git", "fetch", "-q", "origin");
    assert.equal(sh(s.waybill, "git", "rev-list", "--count", `${before}..${after}`), "1");
    assert.equal(comments(s).length, 1);
    assert.equal(ghCalls(s).length, 1, JSON.stringify(ghCalls(s)));
  });

  /** @type {[string, Record<string, string>][]} */
  const unposted = [
    ["the post is refused", { FAKE_GH_FAIL: "post" }],
    ["the trigger names no pull request", { CCR_TRIGGER_PR_NUMBER: "" }],
  ];
  for (const [what, env] of unposted) {
    it(`still pushes the file when ${what}, goes on, and names the failure in the driver's log`, () => {
      const s = stage(IMPLEMENTER_ID, IMPLEMENTER_ORDER);
      const before = tip(s.origins.waybill, s.ref);
      const start = fire(s, START, env);
      assert.equal(start.code, 1);
      assert.match(start.out, /comment.*not posted/);
      const after = tip(s.origins.waybill, s.ref);
      sh(s.waybill, "git", "fetch", "-q", "origin");
      assert.equal(sh(s.waybill, "git", "diff", "--name-status", before, after), `A\tresults/${IMPLEMENTER_ID}.json`);
      assert.equal(comments(s).length, 0);
      const failed = driverLog(s).filter((r) => r.event === "start" && r.step === "comment");
      assert.equal(failed.length, 1);
    });
  }

  it("posts nothing when origin's order branch cannot be read, and names why in the driver's log", () => {
    const s = stage(IMPLEMENTER_ID, IMPLEMENTER_ORDER);
    sh(s.waybill, "git", "remote", "set-url", "origin", path.join(s.origins.root, "gone.git"));
    const start = fire(s, START);
    assert.equal(start.code, 1);
    assert.match(start.out, /comment.*not posted.*fetch/);
    assert.deepEqual(ghCalls(s), []);
    const failed = driverLog(s).filter((r) => r.event === "start" && r.step === "comment");
    assert.equal(failed.length, 1);
    assert.match(failed[0].failure, /fetch/);
  });

  it("pushes nothing and posts nothing when the harness names no session, and says which variable is missing", () => {
    const s = stage(IMPLEMENTER_ID, IMPLEMENTER_ORDER);
    const before = refs(s.origins.waybill);
    const start = fire(s, START, { CLAUDE_CODE_REMOTE_SESSION_ID: "" });
    assert.equal(start.code, 1);
    assert.match(start.out, /CLAUDE_CODE_REMOTE_SESSION_ID/);
    assert.equal(refs(s.origins.waybill), before);
    assert.deepEqual(ghCalls(s), []);
  });

  it("names a missing order file instead of going on without one", () => {
    const s = stage(IMPLEMENTER_ID, IMPLEMENTER_ORDER);
    const start = fire(s, START, { CCR_TRIGGER_HEAD_REF: "order/no_such_order_1" });
    assert.equal(start.code, 1);
    assert.match(start.out, /no_such_order_1\.yml/);
    assert.deepEqual(ghCalls(s), []);
  });
});

describe("review Stop after the session start", () => {
  it("completes the result: it validates, is pushed, keeps the session's id with no link, and says complete", () => {
    const s = stage();
    const before = tip(s.origins.waybill, s.ref);
    const expected = checkouts(s);
    assert.equal(fire(s, START).code, 0);
    // The reviewer writes the whole file, as the task tells it to.
    writeResult(s, resultFor(s));
    const stop = fire(s, { hook_event_name: "Stop" });
    assert.equal(stop.code, 0, stop.err);
    const doc = JSON.parse(pushedResult(s));
    assert.deepEqual(findingsProblems(doc, RUN), []);
    assert.equal(doc.session_id, SESSION_ID);
    assert.ok(!("session_url" in doc), JSON.stringify(doc));
    assert.equal(doc.role, "reviewer");
    assert.deepEqual(doc.checkouts, expected);
    assert.equal(doc.state, "complete");
    assert.deepEqual(doc.findings, []);
    const after = tip(s.origins.waybill, s.ref);
    sh(s.waybill, "git", "fetch", "-q", "origin");
    assert.equal(sh(s.waybill, "git", "diff", "--name-status", before, after), `A\tresults/${ORDER_ID}.json`);
    assert.equal(sh(s.waybill, "git", "diff", "--name-status", `${after}~1`, after), `M\tresults/${ORDER_ID}.json`);
    // A second Stop finds the completed result landed.
    assert.equal(fire(s, { hook_event_name: "Stop" }).code, 0);
    assert.equal(tip(s.origins.waybill, s.ref), after);
  });

  it("runs the waybill's commit hooks on the commit of the completed result", () => {
    const s = stage();
    assert.equal(fire(s, START).code, 0);
    const ran = recordingHook(s);
    writeResult(s, resultFor(s));
    assert.equal(fire(s, { hook_event_name: "Stop" }).code, 0);
    assert.equal(ran(), 1);
  });

  it("keeps the start's session fields over the ones the reviewer wrote, and drops a link the reviewer wrote", () => {
    const s = stage();
    assert.equal(fire(s, START).code, 0);
    const forged = { session_id: "session_forged", session_url: SESSION_URL, role: "implementer", state: "incomplete" };
    writeResult(s, { ...resultFor(s), ...forged });
    assert.equal(fire(s, { hook_event_name: "Stop" }).code, 0);
    const doc = JSON.parse(pushedResult(s));
    assert.equal(doc.session_id, SESSION_ID);
    assert.ok(!("session_url" in doc), JSON.stringify(doc));
    assert.equal(doc.role, "reviewer");
    assert.equal(doc.state, "complete");
  });

  it("amends a start commit whose push failed, so the order's branch receives one commit", () => {
    const s = stage();
    const before = tip(s.origins.waybill, s.ref);
    const hook = path.join(s.origins.waybill, "hooks", "pre-receive");
    fs.writeFileSync(hook, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    assert.equal(fire(s, START).code, 1);
    fs.rmSync(hook);
    writeResult(s, resultFor(s));
    assert.equal(fire(s, { hook_event_name: "Stop" }).code, 0);
    const after = tip(s.origins.waybill, s.ref);
    sh(s.waybill, "git", "fetch", "-q", "origin");
    assert.equal(sh(s.waybill, "git", "rev-list", "--count", `${before}..${after}`), "1");
    const doc = JSON.parse(pushedResult(s));
    assert.equal(doc.session_id, SESSION_ID);
    assert.equal(doc.state, "complete");
  });

  it("builds the session's fields at Stop when no start commit exists, and names that in the driver's log", () => {
    const s = stage();
    const expected = checkouts(s);
    writeResult(s, resultFor(s));
    assert.equal(fire(s, { hook_event_name: "Stop" }).code, 0);
    const doc = JSON.parse(pushedResult(s));
    assert.equal(doc.session_id, SESSION_ID);
    assert.ok(!("session_url" in doc), JSON.stringify(doc));
    assert.deepEqual(doc.checkouts, expected);
    assert.equal(doc.state, "complete");
    assert.equal(driverLog(s).filter((r) => r.event === "stop" && r.start === "built at stop").length, 1);
  });
});

describe("repositoryOf", () => {
  for (const [url, repo] of [
    ["https://github.com/pandoscope/skills", "pandoscope/skills"],
    ["https://github.com/pandoscope/skills.git", "pandoscope/skills"],
    ["http://local_proxy@127.0.0.1:41733/git/pandoscope/waybill", "pandoscope/waybill"],
    ["git@github.com:pandoscope/meta.git", "pandoscope/meta"],
    ["/tmp/review-driver-x/meta.git", "review-driver-x/meta"],
  ]) {
    it(`names ${url} as ${repo}`, () => assert.equal(repositoryOf(url), repo));
  }
  it("refuses an origin with no owner and name", () => {
    assert.throws(() => repositoryOf("meta"), /meta/);
  });
});
