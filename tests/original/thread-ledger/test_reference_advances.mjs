// A pull request under the tickets it advances, and the order of a ticket's children (skills#387).
//
// A pull request stands in full under every ticket its body closes, and
// as `[code!n](url) (advances)` under every ticket it only advances.
// Under a ticket, its orders come first, then its pull requests in full,
// then those in the short form; under a pull request, review orders come
// before fix orders. The fake gh of `reference_fixtures.mjs` answers and
// counts the forge requests.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { SKILL } from "./helpers.mjs";
import {
  appendRecords,
  ghCalls,
  isSectionRead,
  issue,
  openTree,
  opened,
  orderPull,
  pull,
  recordsPr,
  references,
  sessionRoot,
  setReplies,
  transcriptOf,
  userTurn,
  waybillOrders,
  work,
} from "./reference_fixtures.mjs";

const CODES = { sk: "pandoscope/skills", pando: "pandoscope/pandoscope", wb: "pandoscope/waybill" };

const SK12 = "[sk#12](https://github.com/pandoscope/skills/issues/12)";
const SK34 = "[sk#34](https://github.com/pandoscope/skills/issues/34)";
const PANDO167 = "[pando#167](https://github.com/pandoscope/pandoscope/issues/167)";
const PR40 = "[sk!40](https://github.com/pandoscope/skills/pull/40)";
const PR42 = "[sk!42](https://github.com/pandoscope/skills/pull/42)";
const PR50 = "[sk!50](https://github.com/pandoscope/skills/pull/50)";
const PR60 = "[sk!60](https://github.com/pandoscope/skills/pull/60)";
const PR385 = "[sk!385](https://github.com/pandoscope/skills/pull/385)";

const BUILD = "implement_build_opus_sk12_1";
const REVIEW = "review_spec-fidelity_opus_sk40_1";
const FIX = "implement_fix_opus_sk40_2";
const REVIEW50 = "review_spec-fidelity_opus_sk50_1";

/** The forge's answers for an order's waybill pull request `n`. */
function orderReplies(name, n) {
  return { [`repos/pandoscope/waybill/pulls?state=all&head=pandoscope:order/${name}`]: [orderPull(n, name)] };
}

/** The line of an order without a result file, linked to its waybill pull request `n`. */
function orderLine(name, n) {
  return `PLACED: [${name}](https://github.com/pandoscope/waybill/pull/${n})`;
}

/** The open tree the run wrote to its file. */
function openPart(result) {
  return openTree(result);
}

/** Run the command for one turn whose work reads `body`, and fail on a non-zero exit. */
function oneTurn(s, body) {
  const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", body, "t1"));
  const result = references(s, transcript);
  assert.equal(result.status, 0, result.stderr);
  return result;
}

describe("ReferenceTree, a pull request under the tickets it advances (skills#387)", () => {
  it("shows a pull request in full under the ticket it closes and in the short form under the ticket it advances", () => {
    const s = sessionRoot([opened("2026-12-10T09:00:00+00:00"), recordsPr("2026-12-10T09:00:30+00:00", "pandoscope/skills#60")], {
      replies: {
        "repos/pandoscope/skills/issues/12": issue(12, "Fix it"),
        "repos/pandoscope/skills/issues/34": issue(34, "Blocker"),
        "repos/pandoscope/skills/issues/60": pull(60, "Fix it, unblock it", { body: "CLOSES #12\nADVANCES #34" }),
      },
    });
    const result = oneTurn(s, "Picked up sk#34.");
    assert.equal(
      openPart(result),
      [
        "### fix-it",
        "",
        `- ${SK12} - Fix it`,
        `  - OPEN: ${PR60} - Fix it, unblock it`,
        "",
        "### not tied to a thread",
        "",
        `- ${SK34} - Blocker`,
        `  - ${PR60} (advances)`,
        "",
      ].join("\n"),
    );
  });

  it("brings in an open pull request that only advances a ticket of another repository, with one list request per repository", () => {
    const s = sessionRoot([opened("2026-12-10T09:00:00+00:00")], {
      codes: CODES,
      replies: {
        "repos/pandoscope/skills/issues/12": issue(12, "Fix it"),
        "repos/pandoscope/pandoscope/issues/167": issue(167, "The paragraph"),
      },
    });
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Picked up pando#167.", "t1"));
    const first = references(s, transcript);
    assert.equal(first.status, 0, first.stderr);
    assert.doesNotMatch(openTree(first), /sk!385/);

    setReplies(s, {
      "repos/pandoscope/skills/issues?*": [pull(385, "Bring the paragraph", { body: "ADVANCES pandoscope/pandoscope#167" })],
      "repos/pandoscope/pandoscope/issues?*": [],
      "repos/pandoscope/skills/pulls?*": [],
    });
    const before = ghCalls(s).length;
    // The next turn begins now, after the first run read the forge.
    const next = Date.now();
    appendRecords(transcript, [
      userTurn(new Date(next).toISOString(), "Go on."),
      ...work(new Date(next + 1).toISOString(), "Looked again.", "t2"),
    ]);
    const second = references(s, transcript);
    assert.equal(second.status, 0, second.stderr);
    assert.equal(
      openPart(second),
      [
        "### fix-it",
        "",
        `- ${SK12} - Fix it`,
        "",
        "### not tied to a thread",
        "",
        `- ${PANDO167} - The paragraph`,
        `  - ${PR385} (advances)`,
        "",
      ].join("\n"),
    );
    // The open file's check-runs reads are counted in test_reference_sections.mjs (skills#392);
    // the clone's open pull request list serves the sections too, so it is asked once.
    const paths = ghCalls(s)
      .slice(before)
      .map((args) => args[args.length - 1])
      .filter((target) => !isSectionRead(target) || target.startsWith("repos/pandoscope/skills/pulls?"))
      .map((target) => target.replace(/\?.*$/, ""))
      .sort();
    // Besides one issue list per repository, the open pull request list of the session's clone (skills#402).
    assert.deepEqual(paths, ["repos/pandoscope/pandoscope/issues", "repos/pandoscope/skills/issues", "repos/pandoscope/skills/pulls"]);
  });

  it("shows a pull request that closes no ticket only in the short form, with its orders under the first short line", () => {
    const s = sessionRoot([opened("2026-12-10T09:00:00+00:00"), recordsPr("2026-12-10T09:00:30+00:00", "pandoscope/skills#50")], {
      codes: CODES,
      replies: {
        "repos/pandoscope/skills/issues/12": issue(12, "Fix it"),
        "repos/pandoscope/skills/issues/34": issue(34, "Blocker"),
        "repos/pandoscope/skills/issues/50": pull(50, "Part of both", { body: "ADVANCES #12\nADVANCES #34" }),
        ...orderReplies(REVIEW50, 9),
      },
    });
    waybillOrders(s, [{ name: REVIEW50, subject: "pandoscope/skills#50", tickets: ["pandoscope/skills#12"] }]);
    const result = oneTurn(s, "Picked up sk#34.");
    assert.equal(
      openPart(result),
      [
        "### fix-it",
        "",
        `- ${SK12} - Fix it`,
        `  - ${PR50} (advances)`,
        `    - ${orderLine(REVIEW50, 9)}`,
        "",
        "### not tied to a thread",
        "",
        `- ${SK34} - Blocker`,
        `  - ${PR50} (advances)`,
        "",
      ].join("\n"),
    );
  });
});

describe("ReferenceTree, the order of a ticket's children (skills#387)", () => {
  /** Ticket sk#12 with a build order, a pull request that advances it, then one that closes it. */
  function childrenSession() {
    const s = sessionRoot(
      [
        opened("2026-12-10T09:00:00+00:00"),
        recordsPr("2026-12-10T09:00:20+00:00", "pandoscope/skills#42"),
        recordsPr("2026-12-10T09:00:30+00:00", "pandoscope/skills#40"),
      ],
      {
        codes: CODES,
        replies: {
          "repos/pandoscope/skills/issues/12": issue(12, "Fix it"),
          "repos/pandoscope/skills/issues/40": pull(40, "Fix it", { body: "CLOSES #12" }),
          "repos/pandoscope/skills/issues/42": pull(42, "Prepare it", { body: "ADVANCES #12" }),
          ...orderReplies(BUILD, 5),
          ...orderReplies(REVIEW, 7),
          ...orderReplies(FIX, 8),
        },
      },
    );
    waybillOrders(s, [
      { name: BUILD, subject: "pandoscope/skills#12", tickets: ["pandoscope/skills#12"], role: "implementer", pass: "build" },
      { name: REVIEW, subject: "pandoscope/skills#40", tickets: ["pandoscope/skills#12"] },
      { name: FIX, subject: "pandoscope/skills#40", tickets: ["pandoscope/skills#12"], role: "implementer", pass: "fix" },
    ]);
    return s;
  }

  it("puts the build order first, then the pull request in full, then the one in the short form", () => {
    const lines = openPart(oneTurn(childrenSession(), "Looked around.")).split("\n");
    const at = (text) => {
      const index = lines.findIndex((line) => line.includes(text));
      assert.ok(index >= 0, `no line holds ${text}:\n${lines.join("\n")}`);
      return index;
    };
    assert.equal(lines[at(BUILD)], `  - ${orderLine(BUILD, 5)}`);
    assert.ok(at(BUILD) < at(PR40), "the build order does not stand before the pull request");
    assert.ok(at(PR40) < at(`${PR42} (advances)`), "the pull request in full does not stand before the one in the short form");
  });

  it("puts a fix order placed for a pull request under that pull request, after its review order", () => {
    assert.equal(
      openPart(oneTurn(childrenSession(), "Looked around.")),
      [
        "### fix-it",
        "",
        `- ${SK12} - Fix it`,
        `  - ${orderLine(BUILD, 5)}`,
        `  - OPEN: ${PR40} - Fix it`,
        `    - ${orderLine(REVIEW, 7)}`,
        `    - ${orderLine(FIX, 8)}`,
        `  - ${PR42} (advances)`,
        "",
      ].join("\n"),
    );
  });
});

describe("SKILL.md on the tickets a pull request advances (skills#387)", () => {
  const text = fs.readFileSync(path.join(SKILL, "SKILL.md"), "utf8");
  const start = text.indexOf("**The reply ends with the turn's reference list.**");
  const section = text.slice(start, text.indexOf("The shortcodes are defined once", start)).replace(/\s+/g, " ");
  const sentences = section.split(/(?<=\.)\s/);

  it("describes the short form of a pull request under a ticket it advances", () => {
    assert.ok(start >= 0, "SKILL.md lost the paragraph on the reference list");
    assert.ok(
      sentences.some((sentence) => /advances/.test(sentence) && /`\(advances\)`|\(advances\)/.test(sentence) && /state/.test(sentence) && /title/.test(sentence)),
      `no sentence describes the short form:\n${section}`,
    );
    assert.ok(
      sentences.some((sentence) => /closes no ticket/.test(sentence) && /orders/.test(sentence) && /first short line/.test(sentence)),
      `no sentence says where the orders of a pull request that closes no ticket stand:\n${section}`,
    );
  });

  it("describes the order of a ticket's children", () => {
    assert.ok(
      sentences.some((sentence) => /build order/.test(sentence) && /first/.test(sentence) && /pull requests/.test(sentence)),
      `no sentence puts the build order first:\n${section}`,
    );
    assert.ok(
      sentences.some((sentence) => /review/.test(sentence) && /fix/.test(sentence) && /under a pull request/i.test(sentence)),
      `no sentence names the orders under a pull request:\n${section}`,
    );
  });
});
