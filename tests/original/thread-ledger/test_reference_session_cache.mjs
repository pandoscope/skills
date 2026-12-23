// The session's own part of the reference cache (skills#459).
//
// The reference cache is lost with its container. Each session's part
// is therefore kept in the store as `cache/sessions/<session>.json`,
// which a new container's first run restores; a cold run without that
// file reads titles in list pages, not one request per reference.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { cacheFile, readCache, storeSessionCache, writeCache } from "../../../original/thread-ledger/references/cache.mjs";
import {
  SESSION,
  appendRecords,
  ghCalls,
  issue,
  opened,
  orderPull,
  pull,
  pullFrom,
  references,
  sessionRoot,
  setReplies,
  transcriptOf,
  turnPart,
  userTurn,
  waybillOrders,
  work,
} from "./reference_fixtures.mjs";

const SKILLS = "pandoscope/skills";
const WAYBILL = "pandoscope/waybill";
const CODES = { sk: SKILLS, wb: WAYBILL };
const EVENTS = [opened("2026-12-10T09:00:00+00:00", { ticket: `${SKILLS}#1` })];

/** Two hundred references of one repository, closed tickets and merged pull requests by turns. */
const FINISHED = Array.from({ length: 200 }, (_, at) => {
  const n = at + 1;
  return n % 2 ? issue(n, `Ticket ${n}`, "closed") : pull(n, `Pull ${n}`, { merged: true });
});

/** The forge's single answers for `items` of pandoscope/skills. */
function singles(items) {
  return Object.fromEntries(items.map((item) => [`repos/${SKILLS}/issues/${item.number}`, item]));
}

/** The API paths asked of the fake forge. */
function asked(s) {
  return ghCalls(s).map((args) => args[args.length - 1]);
}

/** The path of page `page` of a cold run's list. */
function coldPage(repo, kind, page) {
  return `repos/${repo}/${kind}?state=all&sort=created&direction=desc&per_page=100&page=${page}`;
}

/** The paths that read titles: every read but a clone's list of open pull requests and a head's checks. */
function titleReads(s) {
  return asked(s).filter((target) => !/\/pulls\?state=open&|\/check-runs\?/.test(target));
}

/** A session root whose turn names each of `items`. */
function naming(items, replies = singles(items), codes = CODES) {
  const s = sessionRoot(EVENTS, { codes, replies });
  const text = `Went through ${items.map((item) => `sk#${item.number}`).join(", ")}.`;
  return { s, transcript: transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", text, "t1")) };
}

/** Where the store keeps the session's part. */
function sessionFile(s, session = SESSION) {
  return path.join(s.root, "cache", "sessions", `${session}.json`);
}

/** Leave the store as a new container's clone holds it: with the pushed file, without the local cache. */
function newContainer(s) {
  fs.rmSync(cacheFile(s.root));
  fs.rmSync(path.join(s.bin, "calls.log"), { force: true });
}

describe("The session's stored part of the reference cache (skills#459)", () => {
  it("lists the turn in a new container without a forge request for 200 stored references", () => {
    const { s, transcript } = naming(FINISHED);
    const first = references(s, transcript);
    assert.equal(first.status, 0, first.stderr);
    assert.equal(storeSessionCache(s.root, SESSION), true);
    newContainer(s);
    // The forge knows nothing any more: a read of a stored reference would leave it out.
    setReplies(s, {});

    const second = references(s, transcript);
    assert.equal(second.status, 0, second.stderr);
    assert.deepEqual(asked(s), []);
    assert.equal(turnPart(second.stdout), turnPart(first.stdout));
    assert.match(second.stdout, /MERGED: \[sk!200\]\([^)]*\) - Pull 200/);
  });

  it("keeps closed and merged references in the stored file", () => {
    const { s, transcript } = naming(FINISHED);
    assert.equal(references(s, transcript).status, 0);
    storeSessionCache(s.root, SESSION);
    const { refs } = JSON.parse(fs.readFileSync(sessionFile(s), "utf8"));
    assert.equal(refs[`${SKILLS}#1`].state, "closed");
    assert.equal(refs[`${SKILLS}#2`].state, "merged");
    assert.equal(Object.keys(refs).length, 200);
  });

  it("stores the turns of its own session only", () => {
    const { s } = naming([]);
    writeCache(s.root, { ...readCache(s.root), turns: { [SESSION]: { key: "k", windows: [] }, session_other: { key: "k", windows: [] } } });
    storeSessionCache(s.root, SESSION);
    assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(sessionFile(s), "utf8")).turns), [SESSION]);
    assert.ok(!fs.existsSync(sessionFile(s, "session_other")));
  });

  it("writes no file, and keeps a stored one, where the local cache holds no turns of the session", () => {
    const { s } = naming([]);
    fs.mkdirSync(path.dirname(sessionFile(s)), { recursive: true });
    fs.writeFileSync(sessionFile(s), "kept\n");
    assert.equal(storeSessionCache(s.root, SESSION), false);
    assert.equal(fs.readFileSync(sessionFile(s), "utf8"), "kept\n");
  });

  it("restores the stored part beside what another session left in the local cache", () => {
    const { s } = naming([]);
    const entry = (title) => ({ kind: "issue", title, state: "closed", tickets: [], closes: [] });
    const empty = readCache(s.root);
    writeCache(s.root, { ...empty, refs: { [`${SKILLS}#1`]: entry("stored") }, turns: { [SESSION]: { key: "k", windows: [] } } });
    storeSessionCache(s.root, SESSION);
    writeCache(s.root, { ...empty, refs: { [`${SKILLS}#2`]: entry("local") }, turns: { session_other: { key: "k", windows: [] } } });

    const cache = readCache(s.root, SESSION);
    assert.deepEqual(Object.keys(cache.refs).sort(), [`${SKILLS}#1`, `${SKILLS}#2`]);
    assert.deepEqual(Object.keys(cache.turns).sort(), [SESSION, "session_other"].sort());
  });

  it("fails and names the file when the stored part does not parse", () => {
    const { s, transcript } = naming([]);
    fs.mkdirSync(path.dirname(sessionFile(s)), { recursive: true });
    fs.writeFileSync(sessionFile(s), "{");
    const result = references(s, transcript);
    assert.notEqual(result.status, 0, result.stdout);
    assert.ok(result.stderr.includes(sessionFile(s)), result.stderr);
  });
});

describe("A cold run without a stored file (skills#459)", () => {
  it("reads titles with one list request per page, and no request per reference", () => {
    const { s, transcript } = naming(FINISHED);
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(titleReads(s), [coldPage(SKILLS, "issues", 1), coldPage(SKILLS, "issues", 2)]);
    assert.match(result.stdout, /CLOSED: \[sk#1\]\([^)]*\) - Ticket 1$/m);
    assert.match(result.stdout, /MERGED: \[sk!200\]\([^)]*\) - Pull 200$/m);
  });

  it("reads no page beyond the oldest reference named", () => {
    const { s, transcript } = naming([FINISHED[149]], singles(FINISHED));
    // The thread's own ticket, sk#1, stands on the last page.
    fs.writeFileSync(
      path.join(s.root, "ledger", `${SESSION}.jsonl`),
      `${JSON.stringify(opened("2026-12-10T09:00:00+00:00", { ticket: `${SKILLS}#180` }))}\n`,
    );
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(titleReads(s), [coldPage(SKILLS, "issues", 1)]);
  });

  it("caches only the references the session named, not the whole list", () => {
    const { s, transcript } = naming([FINISHED[149]], singles(FINISHED));
    assert.equal(references(s, transcript).status, 0);
    assert.deepEqual(Object.keys(readCache(s.root).refs).sort(), [`${SKILLS}#1`, `${SKILLS}#150`]);
  });

  it("reads the waybill's orders and their titles from its pull request list", () => {
    const items = [issue(1, "Fix it")];
    const orders = ["implement_build_opus_sk1_1", "implement_build_opus_sk1_2", "review_spec-fidelity_opus_sk1_1"];
    const { s, transcript } = naming(items, {
      ...singles(items),
      [`repos/${WAYBILL}/pulls/7`]: orderPull(7, orders[0], "closed"),
      [`repos/${WAYBILL}/pulls/8`]: orderPull(8, orders[1]),
    });
    waybillOrders(s, orders.map((name) => ({ name, subject: `${SKILLS}#1`, tickets: [`${SKILLS}#1`], role: "implementer", pass: "build" })));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    // The third order has no pull request: the whole list says so, once for the run.
    assert.deepEqual(titleReads(s).sort(), [coldPage(SKILLS, "issues", 1), coldPage(WAYBILL, "pulls", 1)].sort());
    assert.match(result.stdout, /CLOSED: \[implement_build_opus_sk1_1\]\([^)]*\/pull\/7\)/);
    assert.match(result.stdout, /PLACED: \[implement_build_opus_sk1_2\]\([^)]*\/pull\/8\)/);
    assert.match(result.stdout, /PLACED: review_spec-fidelity_opus_sk1_1 - no pull request/);
  });

  it("asks once for a single reference the list does not hold, and leaves it out", () => {
    const { s, transcript } = naming([FINISHED[0], { number: 999 }], singles([FINISHED[0]]));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(titleReads(s), [coldPage(SKILLS, "issues", 1), `repos/${SKILLS}/issues/999`]);
    assert.match(result.stderr, /pandoscope\/skills#999/);
  });

  it("reads each reference on its own where the forge refuses a repository's list as not found", () => {
    const { s, transcript } = naming([FINISHED[0], FINISHED[1]], {
      ...singles(FINISHED.slice(0, 2)),
      [coldPage(SKILLS, "issues", 1)]: { __fail: "gh: Not Found (HTTP 404)" },
    });
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(titleReads(s), [coldPage(SKILLS, "issues", 1), `repos/${SKILLS}/issues/1`, `repos/${SKILLS}/issues/2`]);
    assert.match(result.stdout, /CLOSED: \[sk#1\]\([^)]*\) - Ticket 1$/m);
    assert.match(result.stderr, /list of pandoscope\/skills/);
  });

  it("reads what a later run names for the first time on its own, orders included", () => {
    const items = [issue(1, "Fix it")];
    const order = "implement_build_opus_sk1_1";
    const byHead = `repos/${WAYBILL}/pulls?state=all&head=pandoscope:order/${order}`;
    const { s, transcript } = naming(items, { ...singles(items), [`repos/${WAYBILL}/pulls?*`]: [] });
    assert.equal(references(s, transcript).status, 0);
    fs.rmSync(path.join(s.bin, "calls.log"));
    setReplies(s, {
      ...singles([...items, issue(2, "Next")]),
      [`repos/${SKILLS}/issues?*`]: [],
      [`repos/${WAYBILL}/issues/9`]: pull(9, "Map"),
      [`repos/${WAYBILL}/pulls/9`]: pullFrom(9, "Map", "claude/map"),
      [byHead]: [orderPull(7, order)],
    });
    waybillOrders(s, [{ name: order, subject: `${SKILLS}#1`, tickets: [`${SKILLS}#1`], role: "implementer", pass: "build" }]);
    const next = Date.now();
    appendRecords(transcript, [
      userTurn(new Date(next).toISOString(), "Go on."),
      ...work(new Date(next + 1).toISOString(), "Now sk#1, sk#2 and wb#9.", "t2"),
    ]);
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const reads = titleReads(s).filter((target) => !target.includes("&since="));
    assert.deepEqual(reads.sort(), [`repos/${SKILLS}/issues/2`, `repos/${WAYBILL}/issues/9`, `repos/${WAYBILL}/pulls/9`, byHead].sort());
    assert.match(result.stdout, /PLACED: \[implement_build_opus_sk1_1\]\([^)]*\/pull\/7\)/);
  });
});
