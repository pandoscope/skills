// The failing example of skills#411, through `ledger references`.
//
// A reply asked to "review and merge evidence-memory#48 and #50". The
// list skipped evidence-memory#48 and linked #50 to the repository of
// the shortcode reference before it. The recognizers and the resolver
// themselves: `recognize/`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  appendRecords,
  ghCalls,
  issue,
  opened,
  pull,
  references,
  sessionRoot,
  transcriptOf,
  orderPull,
  turnPart,
  userTurn,
  waybillOrders,
  work,
} from "./reference_fixtures.mjs";

const CODES = { sk: "pandoscope/skills", em: "pandoscope/evidence-memory", pando: "pandoscope/pandoscope" };

const REPLIES = {
  "repos/pandoscope/skills/issues/12": issue(12, "Fix it"),
  "repos/pandoscope/pandoscope/issues/173": pull(173, "Order the reviews"),
  "repos/pandoscope/pandoscope/issues/50": pull(50, "Unrelated, closed", { state: "closed" }),
  "repos/pandoscope/pandoscope/issues/49": issue(49, "Unrelated ticket", "closed"),
  "repos/pandoscope/evidence-memory/issues/48": pull(48, "Store evidence"),
  "repos/pandoscope/evidence-memory/issues/50": pull(50, "Read evidence"),
  "repos/pandoscope/skills/issues/77": issue(77, "Guessed item"),
};

const EM48 = "[em!48](https://github.com/pandoscope/evidence-memory/pull/48)";
const EM50 = "[em!50](https://github.com/pandoscope/evidence-memory/pull/50)";

describe("ReferenceRecognize", () => {
  it("lists evidence-memory#48 and takes #50's repository from it, not from the shortcode before (skills#411)", () => {
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")], { codes: CODES, replies: REPLIES });
    const transcript = transcriptOf(
      s.base,
      work(
        "2026-12-10T10:01:00.000Z",
        "Placed pando!173. Asked the principal to review and merge evidence-memory#48 and #50.",
        "t1",
      ),
    );
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const turn = turnPart(result.stdout);
    assert.match(turn, new RegExp(EM48.replace(/[[\]().!/]/g, "\\$&")), turn);
    assert.match(turn, new RegExp(EM50.replace(/[[\]().!/]/g, "\\$&")), turn);
    assert.doesNotMatch(turn, /pandoscope\/pandoscope\/(?:pull|issues)\/(?:50|49)\b/, turn);
    const asked = ghCalls(s).map((args) => args[args.length - 1]);
    assert.ok(!asked.includes("repos/pandoscope/pandoscope/issues/50"), asked.join("\n"));
  });

  it("lists a bare number without any candidate unlinked, and asks the forge nothing for it", () => {
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")], { codes: CODES, replies: REPLIES });
    const transcript = transcriptOf(
      s.base,
      work("2026-12-10T10:01:00.000Z", "Then #77 is next. Picked up sk#12.", "t1"),
    );
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const lines = turnPart(result.stdout).split("\n");
    assert.ok(lines.includes("  - #77 (no repository named)"), lines.join("\n"));
    const asked = ghCalls(s).map((args) => args[args.length - 1]);
    assert.ok(!asked.some((apiPath) => /\/issues\/77$/.test(apiPath)), asked.join("\n"));
  });

  it("names the one item numbered so that an earlier reply named, for a bare number with no name near it", () => {
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")], { codes: CODES, replies: REPLIES });
    const transcript = transcriptOf(s.base, [
      ...work("2026-12-10T10:01:00.000Z", "Read evidence-memory#50.", "t1"),
      userTurn("2026-12-10T10:05:00.000Z", "Go on."),
      ...work("2026-12-10T10:06:00.000Z", "Then #50 is next.", "t2"),
    ]);
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const turn = turnPart(result.stdout);
    assert.ok(turn.includes(EM50), turn);
    assert.doesNotMatch(turn, /no repository named/, turn);
  });

  it("links a guessed number with its title and state, and ends its line with (guess)", () => {
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")], { codes: CODES, replies: REPLIES });
    const transcript = transcriptOf(
      s.base,
      work("2026-12-10T10:01:00.000Z", "Picked up sk#12. Then #77 is next.", "t1"),
    );
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const lines = turnPart(result.stdout).split("\n");
    assert.ok(
      lines.includes("  - OPEN: [sk#77](https://github.com/pandoscope/skills/issues/77) - Guessed item (guess)"),
      lines.join("\n"),
    );
    assert.ok(lines.includes("  - OPEN: [sk#12](https://github.com/pandoscope/skills/issues/12) - Fix it"), lines.join("\n"));
  });

  it("marks this turn's guess though an earlier reply named the item explicitly (finding 0 of review_spec-fidelity_opus_sk413_8)", () => {
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")], {
      codes: CODES,
      replies: { ...REPLIES, "repos/pandoscope/evidence-memory/issues/77": issue(77, "Other item") },
    });
    const transcript = transcriptOf(s.base, [
      ...work("2026-12-10T10:01:00.000Z", "Read sk#77 and em#77.", "t1"),
      userTurn("2026-12-10T10:05:00.000Z", "Go on."),
      ...work("2026-12-10T10:06:00.000Z", "Picked up sk#12. Then #77 is next.", "t2"),
    ]);
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const lines = turnPart(result.stdout).split("\n");
    assert.ok(
      lines.includes("  - OPEN: [sk#77](https://github.com/pandoscope/skills/issues/77) - Guessed item (guess)"),
      lines.join("\n"),
    );
  });

  it("marks this turn's guess of an item a thread of the session owns, and leaves the open file's line unmarked", () => {
    const s = sessionRoot([opened("2026-12-09T10:00:05+00:00")], { codes: CODES, replies: REPLIES });
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Read em!48 and sk#77. Then #12 is next.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const lines = turnPart(result.stdout).split("\n");
    assert.ok(
      lines.some((line) => line.endsWith("[sk#12](https://github.com/pandoscope/skills/issues/12) - Fix it (guess)")),
      lines.join("\n"),
    );
    assert.doesNotMatch(result.openText ?? "", /\(guess\)/, result.openText ?? "");
  });

  it("leaves no mark on an item the turn guessed and also named explicitly", () => {
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")], { codes: CODES, replies: REPLIES });
    const transcript = transcriptOf(
      s.base,
      work("2026-12-10T10:01:00.000Z", "Picked up sk#12. Then #77 is next. Read sk#77 too.", "t1"),
    );
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const lines = turnPart(result.stdout).split("\n");
    assert.ok(lines.includes("  - OPEN: [sk#77](https://github.com/pandoscope/skills/issues/77) - Guessed item"), lines.join("\n"));
  });

  it("takes no link's repository for a number in another sentence (finding 4 of review_spec-fidelity_opus_sk413_8)", () => {
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")], { codes: CODES, replies: REPLIES });
    const transcript = transcriptOf(
      s.base,
      work("2026-12-10T10:01:00.000Z", "Read [the notes](https://github.com/pandoscope/evidence-memory/pull/48). Then #13 is next.", "t1"),
    );
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const lines = turnPart(result.stdout).split("\n");
    assert.ok(lines.includes("  - #13 (no repository named)"), lines.join("\n"));
    const asked = ghCalls(s).map((args) => args[args.length - 1]);
    assert.ok(!asked.some((apiPath) => /\/(?:issues|pulls)\/13$/.test(apiPath)), asked.join("\n"));
  });

  it("lists a number that takes a shortcode alone in inline code as a guess (finding 1 of review_spec-fidelity_opus_sk413_18)", () => {
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")], {
      codes: CODES,
      replies: { ...REPLIES, "repos/pandoscope/evidence-memory/issues/12": issue(12, "Quoted shortcode") },
    });
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "In `em`, #12 is open.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const lines = turnPart(result.stdout).split("\n");
    assert.ok(
      lines.includes("  - OPEN: [em#12](https://github.com/pandoscope/evidence-memory/issues/12) - Quoted shortcode (guess)"),
      lines.join("\n"),
    );
  });

  it("lists a number that takes a link's repository in its sentence as a guess (finding 1 of review_spec-fidelity_opus_sk413_10)", () => {
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")], {
      codes: CODES,
      replies: { ...REPLIES, "repos/pandoscope/evidence-memory/issues/13": issue(13, "Linked repository") },
    });
    const transcript = transcriptOf(
      s.base,
      work("2026-12-10T10:01:00.000Z", "Read [the notes](https://github.com/pandoscope/evidence-memory/pull/48) and #13.", "t1"),
    );
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const lines = turnPart(result.stdout).split("\n");
    assert.ok(
      lines.includes("  - OPEN: [em#13](https://github.com/pandoscope/evidence-memory/issues/13) - Linked repository (guess)"),
      lines.join("\n"),
    );
  });

  it("marks a guessed pull request in its short form (finding 2 of review_spec-fidelity_opus_sk413_10)", () => {
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")], {
      codes: CODES,
      replies: { ...REPLIES, "repos/pandoscope/skills/issues/20": pull(20, "Prepare it", { body: "ADVANCES #12" }) },
    });
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Picked up sk#12. Then !20 is next.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const lines = turnPart(result.stdout).split("\n");
    assert.ok(lines.includes("    - [sk!20](https://github.com/pandoscope/skills/pull/20) (advances) (guess)"), lines.join("\n"));
  });

  it("marks a guessed pull request on its short line under a ticket it only advances (finding 2 of review_spec-fidelity_opus_sk413_10)", () => {
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")], {
      codes: CODES,
      replies: {
        ...REPLIES,
        "repos/pandoscope/skills/issues/34": issue(34, "Unblock it"),
        "repos/pandoscope/skills/issues/60": pull(60, "Fix it, unblock it", { body: "CLOSES #34\nADVANCES #12" }),
      },
    });
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Picked up sk#12 and sk#34. Then !60 is next.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const lines = turnPart(result.stdout).split("\n");
    assert.ok(lines.includes("    - [sk!60](https://github.com/pandoscope/skills/pull/60) (advances) (guess)"), lines.join("\n"));
    assert.ok(lines.some((line) => /\[sk!60\].* - Fix it, unblock it \(guess\)$/.test(line)), lines.join("\n"));
  });

  it("leaves no mark on a guessed item that an order name of the turn names as its subject (finding 3 of review_spec-fidelity_opus_sk413_10)", () => {
    const order = "implement_build_opus_sk77_1";
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")], {
      codes: { ...CODES, wb: "pandoscope/waybill" },
      replies: {
        ...REPLIES,
        [`repos/pandoscope/waybill/pulls?state=all&head=pandoscope:order/${order}`]: [orderPull(605, order)],
      },
    });
    waybillOrders(s, [{ name: order, role: "implementer", pass: "build", subject: "pandoscope/skills#77", tickets: ["pandoscope/skills#77"] }]);
    const transcript = transcriptOf(
      s.base,
      work("2026-12-10T10:01:00.000Z", `Picked up sk#12. Then #77 is next. Placed ${order}.`, "t1"),
    );
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const lines = turnPart(result.stdout).split("\n");
    assert.ok(lines.includes("  - OPEN: [sk#77](https://github.com/pandoscope/skills/issues/77) - Guessed item"), lines.join("\n"));
  });

  it("keeps an item only guesses named out of the open file (finding 0 of review_spec-fidelity_opus_sk413_10)", () => {
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")], { codes: CODES, replies: REPLIES });
    const transcript = transcriptOf(s.base, [
      ...work("2026-12-10T10:01:00.000Z", "Picked up sk#12. Then #77 is next.", "t1"),
      userTurn("2026-12-10T10:05:00.000Z", "Go on."),
      ...work("2026-12-10T10:06:00.000Z", "Still on sk#12. Then #77 is next.", "t2"),
    ]);
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    assert.match(turnPart(result.stdout), /\[sk#77\].* \(guess\)$/m, result.stdout);
    assert.ok(result.openText.includes("[sk#12](https://github.com/pandoscope/skills/issues/12)"), result.openText);
    assert.doesNotMatch(result.openText, /skills\/issues\/77/, result.openText);
  });

  it("keeps a guessed pull request and the ticket it closes out of the open file (finding 0 of review_spec-fidelity_opus_sk413_10)", () => {
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")], {
      codes: CODES,
      replies: {
        ...REPLIES,
        "repos/pandoscope/skills/issues/5": issue(5, "Only its pull request was guessed"),
        "repos/pandoscope/skills/issues/20": pull(20, "Prepare it", { body: "ADVANCES #12" }),
        "repos/pandoscope/skills/issues/21": pull(21, "Close five", { body: "CLOSES #5" }),
      },
    });
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Picked up sk#12. Then !20 and !21 are next.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const turn = turnPart(result.stdout);
    assert.match(turn, /\[sk!20\].* \(guess\)$/m, turn);
    assert.match(turn, /\[sk!21\].* \(guess\)$/m, turn);
    assert.ok(result.openText.includes("[sk#12](https://github.com/pandoscope/skills/issues/12)"), result.openText);
    assert.doesNotMatch(result.openText, /skills\/(?:pull|issues)\/(?:20|21|5)\b/, result.openText);
  });

  it("lists a named pull request under the ticket it closes, which only a guess named (finding 0 of review_spec-fidelity_opus_sk413_12)", () => {
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")], {
      codes: CODES,
      replies: {
        ...REPLIES,
        "repos/pandoscope/skills/issues/19": issue(19, "Closed by twenty"),
        "repos/pandoscope/skills/issues/20": pull(20, "Close nineteen", { body: "CLOSES #19" }),
      },
    });
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Opened sk!20. Then #19 is next.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    assert.match(turnPart(result.stdout), /\[sk#19\].* \(guess\)$/m, result.stdout);
    assert.ok(result.openText.includes("[sk!20](https://github.com/pandoscope/skills/pull/20)"), result.openText);
    assert.ok(result.openText.includes("[sk#19](https://github.com/pandoscope/skills/issues/19)"), result.openText);
    assert.doesNotMatch(result.openText, /\(guess\)/, result.openText);
  });

  it("lists an item a guess and another form named in the open file, without a mark", () => {
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")], {
      codes: CODES,
      replies: { ...REPLIES, "repos/pandoscope/evidence-memory/issues/77": issue(77, "Other item") },
    });
    const transcript = transcriptOf(s.base, [
      ...work("2026-12-10T10:01:00.000Z", "Read sk#77 and em#77.", "t1"),
      userTurn("2026-12-10T10:05:00.000Z", "Go on."),
      ...work("2026-12-10T10:06:00.000Z", "Picked up sk#12. Then #77 is next.", "t2"),
    ]);
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    assert.match(turnPart(result.stdout), /\[sk#77\].* \(guess\)$/m, result.stdout);
    assert.ok(result.openText.includes("[sk#77](https://github.com/pandoscope/skills/issues/77) - Guessed item"), result.openText);
    assert.doesNotMatch(result.openText, /\(guess\)/, result.openText);
  });

  it("guesses from a name in an earlier text block of the same reply (finding 5 of review_spec-fidelity_opus_sk413_8)", () => {
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")], { codes: CODES, replies: REPLIES });
    const transcript = transcriptOf(s.base, [
      ...work("2026-12-10T10:01:00.000Z", "Looked at evidence-memory first.", "t1"),
      ...work("2026-12-10T10:02:00.000Z", "Then #50 is next.", "t2"),
    ]);
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const lines = turnPart(result.stdout).split("\n");
    assert.ok(
      lines.includes("  - OPEN: [em!50](https://github.com/pandoscope/evidence-memory/pull/50) - Read evidence (guess)"),
      lines.join("\n"),
    );
  });

  it("names the ticket an earlier list read as a named pull request's parent, for a later bare number (finding 1 of review_spec-fidelity_opus_sk413_16)", () => {
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")], {
      codes: CODES,
      replies: {
        ...REPLIES,
        "repos/pandoscope/skills/issues/19": issue(19, "Closed by twenty"),
        "repos/pandoscope/skills/issues/20": pull(20, "Close nineteen", { body: "CLOSES #19" }),
      },
    });
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Opened sk!20.", "t1"));
    const first = references(s, transcript);
    assert.equal(first.status, 0, first.stderr);
    appendRecords(transcript, [userTurn("2026-12-10T10:05:00.000Z", "Go on."), ...work("2026-12-10T10:06:00.000Z", "Then #19 is next.", "t2")]);
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const turn = turnPart(result.stdout);
    assert.match(turn, /\[sk#19\]\(https:\/\/github\.com\/pandoscope\/skills\/issues\/19\) - Closed by twenty$/m, turn);
    assert.doesNotMatch(turn, /\(guess\)|no repository named/, turn);
  });

  it("keeps an item a guess put in the cache from naming a later bare number", () => {
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")], { codes: CODES, replies: REPLIES });
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Picked up sk#12. Then #77 is next.", "t1"));
    const first = references(s, transcript);
    assert.equal(first.status, 0, first.stderr);
    assert.match(turnPart(first.stdout), /\[sk#77\].* \(guess\)$/m, first.stdout);
    appendRecords(transcript, [userTurn("2026-12-10T10:05:00.000Z", "Go on."), ...work("2026-12-10T10:06:00.000Z", "Then #77 is next.", "t2")]);
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const lines = turnPart(result.stdout).split("\n");
    assert.ok(lines.includes("  - #77 (no repository named)"), lines.join("\n"));
  });

  it("lists a number after a noun without any candidate unlinked", () => {
    const s = sessionRoot([opened("2026-12-10T10:00:05+00:00")], { codes: CODES, replies: REPLIES });
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Open PRs are 77.", "t1"));
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const lines = turnPart(result.stdout).split("\n");
    assert.ok(lines.includes("  - 77 (no repository named)"), lines.join("\n"));
    const asked = ghCalls(s).map((args) => args[args.length - 1]);
    assert.ok(!asked.some((apiPath) => /\/(?:issues|pulls)\/77$/.test(apiPath)), asked.join("\n"));
  });
});
