// `blocked` and `unblocked` at any level (skills#392, point 3).
//
// A `blocked` event may name a subject: a ticket `owner/repo#n`, a pull
// request `owner/repo!n` or a waybill order id. The fold keeps the open
// `blocked` state per subject, and `unblocked` with the same subject
// ends it. An event without a subject moves the thread as before, and
// the suites of the state machine keep pinning that.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { currentStates, fold, validate } from "../../../original/thread-ledger/core.mjs";
import { eventFrom, parseArgs } from "../../../original/thread-ledger/store/cli.mjs";
import { renderBody, renderMarkdown } from "../../../original/thread-ledger/views.mjs";
import { opened, throws } from "./helpers.mjs";

const TICKET = "pandoscope/skills#392";
const PULL = "pandoscope/skills!410";
const ORDER = "implement_build_opus_sk392_1";

/** A subject's `blocked` event in thread `a`. */
function blockedOn(subject, on = "pandoscope/skills#389", what = "builds on #389's code") {
  return { ev: "blocked", thread: "a", subject, on, what };
}

/** Fold `events`, after validating each against those before it, and return thread `a`. */
function threadA(events) {
  events.forEach((event, at) => validate(event, events.slice(0, at)));
  return fold(events).find((thread) => thread.thread === "a");
}

describe("BlockedSubjects, the fold (skills#392)", () => {
  for (const [kind, subject] of [
    ["a ticket", TICKET],
    ["a pull request", PULL],
    ["an order", ORDER],
  ]) {
    it(`folds a blocked event with ${kind} as subject to that subject's state`, () => {
      const thread = threadA([opened("a"), blockedOn(subject)]);
      assert.deepEqual(thread.subjects, { [subject]: { on: "pandoscope/skills#389", what: "builds on #389's code" } });
    });

    it(`ends the blocked state of ${kind} with unblocked of the same subject`, () => {
      const thread = threadA([opened("a"), blockedOn(subject), { ev: "unblocked", thread: "a", subject }]);
      assert.deepEqual(thread.subjects, {});
    });
  }

  it("keeps the blocked state of one subject when another subject is unblocked", () => {
    const thread = threadA([
      opened("a"),
      blockedOn(TICKET),
      blockedOn(ORDER, "principal", "which order goes first?"),
      { ev: "unblocked", thread: "a", subject: TICKET },
    ]);
    assert.deepEqual(thread.subjects, { [ORDER]: { on: "principal", what: "which order goes first?" } });
  });

  it("leaves the thread's own work state and blocked state as they were", () => {
    const events = [opened("a"), { ev: "progress", thread: "a", pct: 10 }, blockedOn(TICKET)];
    const thread = threadA(events);
    assert.equal(thread.state, "progress");
    assert.equal(thread.blocked, null);
    assert.equal(currentStates(events).a, "progress");
    // Progress on the thread is still legal while one of its subjects is blocked.
    validate({ ev: "progress", thread: "a", pct: 20 }, events);
  });

  it("keeps a thread's own blocked state while a subject is unblocked", () => {
    const thread = threadA([
      opened("a"),
      blockedOn(TICKET),
      { ev: "blocked", thread: "a", on: "principal", what: "your call" },
      { ev: "unblocked", thread: "a", subject: TICKET },
    ]);
    assert.deepEqual(thread.blocked, { on: "principal", what: "your call" });
    assert.equal(thread.state, "blocked");
  });
});

describe("BlockedSubjects, the gate (skills#392)", () => {
  it("accepts a ticket, a pull request and an order as `on`", () => {
    for (const on of [TICKET, PULL, ORDER]) validate(blockedOn("pandoscope/skills#1", on), [opened("a")]);
  });

  it("accepts a reference as `on` of a thread's own blocked event", () => {
    validate({ ev: "blocked", thread: "a", on: TICKET, what: "x" }, [opened("a")]);
  });

  it("refuses an `on` that is neither a kind nor a reference", () => {
    throws(() => validate(blockedOn(TICKET, "somebody"), [opened("a")]), "on");
  });

  it("refuses a subject that is neither a ticket, a pull request nor an order", () => {
    throws(() => validate(blockedOn("skills#392"), [opened("a")]), "subject");
  });

  it("refuses a subject on an event other than blocked and unblocked", () => {
    throws(() => validate({ ev: "progress", thread: "a", pct: 5, subject: TICKET }, [opened("a")]), "subject");
  });

  it("refuses unblocked for a subject that is not blocked", () => {
    throws(() => validate({ ev: "unblocked", thread: "a", subject: TICKET }, [opened("a")]), "not blocked");
  });

  it("refuses a second blocked for a subject that is blocked", () => {
    throws(() => validate(blockedOn(TICKET), [opened("a"), blockedOn(TICKET)]), "already blocked");
  });

  it("refuses a subject's blocked event without `what`", () => {
    throws(() => validate({ ev: "blocked", thread: "a", subject: TICKET, on: "principal" }, [opened("a")]), "what");
  });

  it("refuses a subject's blocked event before the thread is opened, and after it is completed", () => {
    throws(() => validate(blockedOn(TICKET), []), "opened");
    throws(() => validate(blockedOn(TICKET), [opened("a"), { ev: "completed", thread: "a" }]), "completed");
  });
});

describe("BlockedSubjects, the command line and the views (skills#392)", () => {
  it("carries --subject into the event", () => {
    const [cmd, opts] = parseArgs([
      "append", "--ev", "blocked", "--thread", "a", "--subject", TICKET,
      "--on", "pandoscope/skills#389", "--what", "builds on #389's code",
    ]);
    assert.equal(cmd, "append");
    assert.deepEqual(eventFrom(opts), blockedOn(TICKET));
  });

  it("shows a thread blocked on a reference as blocked, in the Markdown and on the page", () => {
    const events = [opened("a"), { ev: "blocked", thread: "a", on: TICKET, what: "waits for the build" }];
    assert.match(renderMarkdown(fold(events), "t"), /\| blocked — waits for the build/);
    const body = renderBody(fold(events), "t");
    assert.match(body, /s-blocked-internal/);
    assert.match(body, /<span class="pill" title="waits for the build">blocked<\/span>/);
  });
});
