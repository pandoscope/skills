// The build-state lookup: a setting turns it off, and it never fails the list (skills#395).
//
// To show a build order as DONE while its result stays incomplete, the
// list reads the head branch of each open or merged pull request of the
// build's ticket through `pulls/«n»` (skills#391). `LEDGER_BUILD_LOOKUP=off`
// turns that read off; a cached head still counts. With the read on, a
// failure of it leaves the order RUNNING, is named on stderr and is not
// cached, and a rate-limit answer stops every further read of this kind
// in the run. The reads a reference itself needs still fail the command.
// `LEDGER_BUILD_LOOKUP_NOT_FOUND=quiet` silences only a "Not Found" answer
// to the read, which still leaves the order RUNNING and is not cached (skills#399).
// Both settings are matched without regard to case, and an unknown value
// keeps the default and is named on stderr, so it never fails the list (skills#401).
// The fake gh of `reference_fixtures.mjs` answers and counts the requests.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { SKILL } from "./helpers.mjs";
import {
  URL,
  ghCalls,
  issue,
  opened,
  orderPull,
  pull,
  pullFrom,
  recordsPr,
  references,
  sessionRoot,
  setReplies,
  transcriptOf,
  turnPart,
  waybillOrders,
  work,
} from "./reference_fixtures.mjs";

const CODES = { sk: "pandoscope/skills", wb: "pandoscope/waybill" };

const BUILD = "implement_build_opus_sk12_1";
const BRANCH = "claude/sk12-implement-1";

/** gh's report of a forge whose primary rate limit is reached. */
const RATE_LIMIT = "gh: API rate limit exceeded for user ID 1. (HTTP 403)";

const BUILD_ORDER = {
  name: BUILD,
  subject: "pandoscope/skills#12",
  tickets: ["pandoscope/skills#12"],
  role: "implementer",
  pass: "build",
  session: "session_b",
};

/** The build order's line in state `state`. */
function buildLine(state) {
  const link = URL.replace(/[^/]+$/, "session_b");
  return `    - ${state}: [${BUILD}](https://github.com/pandoscope/waybill/pull/5) -> [session_b](${link})`;
}

/** The forge's answers: sk#12, its pull requests `pulls` (number → pulls reply), the order's waybill pull request. */
function repliesFor(pulls) {
  const replies = {
    "repos/pandoscope/skills/issues/12": issue(12, "Fix it"),
    [`repos/pandoscope/waybill/pulls?state=all&head=pandoscope:order/${BUILD}`]: [orderPull(5, BUILD)],
  };
  for (const [n, reply] of Object.entries(pulls)) {
    replies[`repos/pandoscope/skills/issues/${n}`] = pull(Number(n), `Fix it, part ${n}`, { body: "CLOSES #12" });
    replies[`repos/pandoscope/skills/pulls/${n}`] = reply;
  }
  return replies;
}

/** A session whose thread owns sk#12 and the pull requests `pulls`, with the build order in the waybill clone. */
function buildSession(pulls) {
  const records = Object.keys(pulls).map((n, i) => recordsPr(`2026-12-10T09:00:${30 + i}+00:00`, `pandoscope/skills#${n}`));
  const s = sessionRoot([opened("2026-12-10T09:00:00+00:00"), ...records], { codes: CODES, replies: repliesFor(pulls) });
  waybillOrders(s, [BUILD_ORDER]);
  return s;
}

/** Run the command for one turn that names sk#12, with `env` added. */
function run(s, env = {}) {
  const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Looked at sk#12.", "t1"));
  return references(s, transcript, env);
}

/** The `pulls/«n»` reads of the skills repository the fake gh answered. */
function headReads(s) {
  return ghCalls(s)
    .map((args) => args[args.length - 1])
    .filter((target) => /^repos\/pandoscope\/skills\/pulls\/\d+$/.test(target));
}

/** The lines of the run's **This turn**, after asserting exit 0. */
function turnLines(result) {
  assert.equal(result.status, 0, result.stderr);
  return turnPart(result.stdout).split("\n");
}

/** The lines of stderr that say a setting holds a value it does not take (skills#401). */
function settingLines(result, name) {
  return result.stderr.split("\n").filter((line) => line.startsWith(`ledger: ${name} is `));
}

describe("ReferenceTree, the build-state lookup turned off (skills#395)", () => {
  it("makes no pulls request with LEDGER_BUILD_LOOKUP=off and shows the build order RUNNING", () => {
    const s = buildSession({ 40: pullFrom(40, "Fix it, part 40", BRANCH, { body: "CLOSES #12" }) });
    const lines = turnLines(run(s, { LEDGER_BUILD_LOOKUP: "off" }));
    assert.ok(lines.includes(buildLine("RUNNING")), lines.join("\n"));
    assert.deepEqual(headReads(s), []);
  });

  it("uses a cached head with the setting off", () => {
    const s = buildSession({ 40: pullFrom(40, "Fix it, part 40", BRANCH, { body: "CLOSES #12" }) });
    turnLines(run(s));
    const lines = turnLines(run(s, { LEDGER_BUILD_LOOKUP: "off" }));
    assert.ok(lines.includes(buildLine("DONE")), lines.join("\n"));
    assert.equal(headReads(s).length, 1);
  });

  it("reads the head as before with LEDGER_BUILD_LOOKUP=on", () => {
    const s = buildSession({ 40: pullFrom(40, "Fix it, part 40", BRANCH, { body: "CLOSES #12" }) });
    const lines = turnLines(run(s, { LEDGER_BUILD_LOOKUP: "on" }));
    assert.ok(lines.includes(buildLine("DONE")), lines.join("\n"));
  });

  it("exits 0, keeps the lookup on and names the variable once on stderr with LEDGER_BUILD_LOOKUP=false (skills#401)", () => {
    const s = buildSession({ 40: pullFrom(40, "Fix it, part 40", BRANCH, { body: "CLOSES #12" }) });
    const result = run(s, { LEDGER_BUILD_LOOKUP: "false" });
    const lines = turnLines(result);
    assert.ok(lines.includes(buildLine("DONE")), lines.join("\n"));
    assert.equal(headReads(s).length, 1, headReads(s).join("\n"));
    const named = settingLines(result, "LEDGER_BUILD_LOOKUP");
    assert.equal(named.length, 1, result.stderr);
    assert.match(named[0], /"false"/);
    assert.match(named[0], /`on`/);
    assert.match(named[0], /`off`/);
  });

  it("turns the lookup off with LEDGER_BUILD_LOOKUP=OFF, and names no setting (skills#401)", () => {
    const s = buildSession({ 40: pullFrom(40, "Fix it, part 40", BRANCH, { body: "CLOSES #12" }) });
    const result = run(s, { LEDGER_BUILD_LOOKUP: "OFF" });
    const lines = turnLines(result);
    assert.ok(lines.includes(buildLine("RUNNING")), lines.join("\n"));
    assert.deepEqual(headReads(s), []);
    assert.deepEqual(settingLines(result, "LEDGER_BUILD_LOOKUP"), [], result.stderr);
  });
});

describe("ReferenceTree, a failed build-state lookup (skills#395)", () => {
  it("exits 0, shows RUNNING and names the failure once on stderr when the read hits the rate limit", () => {
    const s = buildSession({ 40: { __fail: RATE_LIMIT } });
    const result = run(s);
    const lines = turnLines(result);
    assert.ok(lines.includes(buildLine("RUNNING")), lines.join("\n"));
    const named = result.stderr.split("\n").filter((line) => line.includes("pandoscope/skills#40"));
    assert.equal(named.length, 1, result.stderr);
    assert.match(named[0], /rate limit/);
  });

  it("makes no further read of this kind in the run after a rate-limit answer", () => {
    const s = buildSession({ 40: { __fail: RATE_LIMIT }, 41: { __fail: RATE_LIMIT } });
    const result = run(s);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(headReads(s).length, 1, headReads(s).join("\n"));
  });

  it("still uses a cached head after a rate-limit answer in the same run", () => {
    // The first run caches the head of sk!41 and, as its read fails, not that of sk!40.
    const s = buildSession({
      40: { __fail: "error connecting to api.github.com" },
      41: pullFrom(41, "Fix it, part 41", BRANCH, { body: "CLOSES #12" }),
    });
    assert.ok(turnLines(run(s)).includes(buildLine("DONE")));
    setReplies(s, repliesFor({ 40: { __fail: RATE_LIMIT }, 41: { __fail: RATE_LIMIT } }));
    const lines = turnLines(run(s));
    assert.ok(lines.includes(buildLine("DONE")), lines.join("\n"));
    assert.deepEqual(headReads(s), [
      "repos/pandoscope/skills/pulls/40",
      "repos/pandoscope/skills/pulls/41",
      "repos/pandoscope/skills/pulls/40",
    ]);
  });

  it("caches nothing after a failed read, so the next run asks again", () => {
    const s = buildSession({ 40: { __fail: "error connecting to api.github.com" } });
    const first = run(s);
    assert.ok(turnLines(first).includes(buildLine("RUNNING")), first.stdout);
    assert.match(first.stderr, /pandoscope\/skills#40.*error connecting to api\.github\.com/);
    setReplies(s, repliesFor({ 40: pullFrom(40, "Fix it, part 40", BRANCH, { body: "CLOSES #12" }) }));
    const lines = turnLines(run(s));
    assert.ok(lines.includes(buildLine("DONE")), lines.join("\n"));
    assert.equal(headReads(s).length, 2);
  });

  it("still fails the command when a reference's own read hits the rate limit", () => {
    const s = buildSession({ 40: pullFrom(40, "Fix it, part 40", BRANCH, { body: "CLOSES #12" }) });
    const replies = repliesFor({ 40: pullFrom(40, "Fix it, part 40", BRANCH, { body: "CLOSES #12" }) });
    replies["repos/pandoscope/skills/issues/40"] = { __fail: RATE_LIMIT };
    setReplies(s, replies);
    const result = run(s);
    assert.notEqual(result.status, 0, result.stdout);
    assert.match(result.stderr, /issues\/40/);
    assert.match(result.stderr, /rate limit/);
  });
});

/** gh's report of a forge that answered "Not Found". */
const NOT_FOUND = "gh: Not Found (HTTP 404)";

/** The lines of stderr that name the pull request sk!40. */
function namesForty(result) {
  return result.stderr.split("\n").filter((line) => line.includes("pandoscope/skills#40"));
}

describe("ReferenceTree, a \"Not Found\" build-state lookup and its setting (skills#399)", () => {
  it("names a \"Not Found\" answer once on stderr with LEDGER_BUILD_LOOKUP_NOT_FOUND unset", () => {
    const s = buildSession({ 40: { __fail: NOT_FOUND } });
    const result = run(s);
    assert.ok(turnLines(result).includes(buildLine("RUNNING")), result.stdout);
    const named = namesForty(result);
    assert.equal(named.length, 1, result.stderr);
    assert.match(named[0], /Not Found/);
  });

  for (const value of ["named", ""]) {
    it(`names a "Not Found" answer once on stderr with LEDGER_BUILD_LOOKUP_NOT_FOUND=${JSON.stringify(value)}`, () => {
      const s = buildSession({ 40: { __fail: NOT_FOUND } });
      const result = run(s, { LEDGER_BUILD_LOOKUP_NOT_FOUND: value });
      assert.ok(turnLines(result).includes(buildLine("RUNNING")), result.stdout);
      assert.equal(namesForty(result).length, 1, result.stderr);
    });
  }

  it("prints nothing about a \"Not Found\" answer with LEDGER_BUILD_LOOKUP_NOT_FOUND=quiet, exits 0 and shows RUNNING", () => {
    const s = buildSession({ 40: { __fail: NOT_FOUND } });
    const result = run(s, { LEDGER_BUILD_LOOKUP_NOT_FOUND: "quiet" });
    assert.ok(turnLines(result).includes(buildLine("RUNNING")), result.stdout);
    assert.deepEqual(namesForty(result), [], result.stderr);
    assert.doesNotMatch(result.stderr, /Not Found/);
  });

  it("caches nothing after a quiet \"Not Found\" answer, so the next run asks again", () => {
    const s = buildSession({ 40: { __fail: NOT_FOUND } });
    turnLines(run(s, { LEDGER_BUILD_LOOKUP_NOT_FOUND: "quiet" }));
    turnLines(run(s, { LEDGER_BUILD_LOOKUP_NOT_FOUND: "quiet" }));
    assert.equal(headReads(s).length, 2, headReads(s).join("\n"));
  });

  it("still names a rate-limit answer with LEDGER_BUILD_LOOKUP_NOT_FOUND=quiet", () => {
    const s = buildSession({ 40: { __fail: RATE_LIMIT } });
    const result = run(s, { LEDGER_BUILD_LOOKUP_NOT_FOUND: "quiet" });
    assert.ok(turnLines(result).includes(buildLine("RUNNING")), result.stdout);
    const named = namesForty(result);
    assert.equal(named.length, 1, result.stderr);
    assert.match(named[0], /rate limit/);
  });

  it("still names another failure with LEDGER_BUILD_LOOKUP_NOT_FOUND=quiet", () => {
    const s = buildSession({ 40: { __fail: "error connecting to api.github.com" } });
    const result = run(s, { LEDGER_BUILD_LOOKUP_NOT_FOUND: "quiet" });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /pandoscope\/skills#40.*error connecting to api\.github\.com/);
  });

  it("ends the \"Not Found\" line with the setting that silences it (skills#401)", () => {
    const s = buildSession({ 40: { __fail: NOT_FOUND } });
    const named = namesForty(run(s));
    assert.equal(named.length, 1);
    assert.ok(named[0].includes("LEDGER_BUILD_LOOKUP_NOT_FOUND=quiet"), named[0]);
  });

  it("exits 0, still names a \"Not Found\" answer and names the variable once on stderr with an unknown value (skills#401)", () => {
    const s = buildSession({ 40: { __fail: NOT_FOUND } });
    const result = run(s, { LEDGER_BUILD_LOOKUP_NOT_FOUND: "silent" });
    assert.ok(turnLines(result).includes(buildLine("RUNNING")), result.stdout);
    assert.equal(namesForty(result).length, 1, result.stderr);
    const named = settingLines(result, "LEDGER_BUILD_LOOKUP_NOT_FOUND");
    assert.equal(named.length, 1, result.stderr);
    assert.match(named[0], /"silent"/);
    assert.match(named[0], /`named`/);
    assert.match(named[0], /`quiet`/);
  });

  it("silences a \"Not Found\" answer with LEDGER_BUILD_LOOKUP_NOT_FOUND=Quiet, and names no setting (skills#401)", () => {
    const s = buildSession({ 40: { __fail: NOT_FOUND } });
    const result = run(s, { LEDGER_BUILD_LOOKUP_NOT_FOUND: "Quiet" });
    assert.ok(turnLines(result).includes(buildLine("RUNNING")), result.stdout);
    assert.deepEqual(namesForty(result), [], result.stderr);
    assert.deepEqual(settingLines(result, "LEDGER_BUILD_LOOKUP_NOT_FOUND"), [], result.stderr);
  });
});

describe("SKILL.md on the build-state lookup (skills#395)", () => {
  const text = fs.readFileSync(path.join(SKILL, "SKILL.md"), "utf8");
  const start = text.indexOf("**The reply ends with the turn's reference list.**");
  const section = text.slice(start, text.indexOf("The shortcodes are defined once", start)).replace(/\s+/g, " ");

  it("names the setting that turns the lookup off", () => {
    assert.match(section, /`LEDGER_BUILD_LOOKUP=off`/);
  });

  it("names the setting that silences a \"Not Found\" answer (skills#399)", () => {
    assert.match(section, /`LEDGER_BUILD_LOOKUP_NOT_FOUND=quiet`/);
  });

  it("says where a user sets the variables so the hooks and the command both see them (skills#401)", () => {
    assert.match(section, /the environment's variables, or the `env` block of `settings\.json`/);
  });

  it("stays under the repository's token cap (skills#401)", () => {
    assert.ok(Math.ceil(Buffer.byteLength(text) / 4) <= 10000, `SKILL.md holds about ${Math.ceil(Buffer.byteLength(text) / 4)} tokens`);
  });

  it("says a failed lookup leaves the order RUNNING and a rate limit stops the run's further lookups", () => {
    assert.match(section, /`RUNNING`/);
    assert.match(section, /rate limit/);
  });
});
