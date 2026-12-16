// A reference the forge cannot find never stops the list (skills#391, point 6 of skills#387).
//
// When the forge answers "Not Found" for a reference, the list leaves
// the reference out, prints the rest and exits 0, and the cache
// remembers the miss so the next run does not ask again. A forge that
// answers no request at all still fails the command, with its reason.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { SKILL } from "./helpers.mjs";
import { referenceList } from "../../../original/thread-ledger/references.mjs";
import { readCache } from "../../../original/thread-ledger/references/cache.mjs";
import { ghCalls, issue, openTree, opened, references, sessionRoot, SESSION, TURN, transcriptOf, turnPart, URL, work } from "./reference_fixtures.mjs";

const SK12 = "[sk#12](https://github.com/pandoscope/skills/issues/12)";

/** A session that named sk#12, which the forge knows, and sk#999, which it answers as `missing`. */
function missSession(missing = { __fail: "gh: Not Found (HTTP 404)" }) {
  const s = sessionRoot([opened("2026-12-10T09:00:00+00:00")], {
    replies: {
      "repos/pandoscope/skills/issues/12": issue(12, "Fix it"),
      "repos/pandoscope/skills/issues/999": missing,
    },
  });
  const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Picked up sk#12 and sk#999.", "t1"));
  return { s, transcript };
}

describe("References, a reference the forge does not know (skills#391)", () => {
  it("prints the known reference, leaves out the unknown one and exits 0", () => {
    const { s, transcript } = missSession();
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    const turn = turnPart(result.stdout);
    assert.ok(turn.includes(`  - OPEN: ${SK12} - Fix it`), turn);
    assert.doesNotMatch(result.stdout, /999/);
    assert.doesNotMatch(openTree(result), /999/);
    assert.match(result.stderr, /pandoscope\/skills#999/);
  });

  it("leaves out a reference the forge answers as deleted", () => {
    const { s, transcript } = missSession({ __fail: "gh: This issue was deleted (HTTP 410)" });
    const result = references(s, transcript);
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stdout, /999/);
    assert.doesNotMatch(openTree(result), /999/);
  });

  it("asks the forge nothing for the missed reference on the next run", () => {
    const { s, transcript } = missSession();
    assert.equal(references(s, transcript).status, 0);
    const second = references(s, transcript);
    assert.equal(second.status, 0, second.stderr);
    assert.doesNotMatch(second.stdout, /999/);
    assert.doesNotMatch(openTree(second), /999/);
    const asked = ghCalls(s).filter((args) => args[args.length - 1] === "repos/pandoscope/skills/issues/999");
    assert.equal(asked.length, 1);
  });

  it("leaves the missed reference out of the Stop hook's list, which asks the forge nothing", () => {
    const { s, transcript } = missSession();
    assert.equal(references(s, transcript).status, 0);
    const hook = referenceList({
      events: [opened("2026-12-10T09:00:00+00:00")],
      session: SESSION,
      sessionUrl: URL,
      turnStart: new Date(TURN),
      transcriptText: fs.readFileSync(transcript, "utf8"),
      clones: [],
      config: { sk: "pandoscope/skills" },
      root: s.root,
      waybillRoot: path.join(s.base, "waybill"),
      cache: readCache(s.root),
      read: null,
    });
    const list = `${hook.open}\n${hook.turn}`;
    assert.ok(hook.turn.includes(SK12), list);
    assert.doesNotMatch(list, /999/);
  });

  it("still fails, with the forge's reason, when the forge answers no request at all", () => {
    const s = sessionRoot([opened("2026-12-10T09:00:00+00:00")], {
      replies: { "*": { __fail: "error connecting to api.github.com" } },
    });
    const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Picked up sk#12.", "t1"));
    const result = references(s, transcript);
    assert.notEqual(result.status, 0, result.stdout);
    assert.match(result.stderr, /error connecting to api\.github\.com/);
  });
});

describe("SKILL.md on a reference the forge cannot find (skills#391)", () => {
  const text = fs.readFileSync(path.join(SKILL, "SKILL.md"), "utf8");
  const start = text.indexOf("**The reply ends with the turn's reference list.**");
  const section = text.slice(start, text.indexOf("The shortcodes are defined once", start)).replace(/\s+/g, " ");
  const sentences = section.split(/(?<=\.)\s/);

  it("says the reference is left out and remembered, and the list goes on", () => {
    assert.ok(
      sentences.some((sentence) => /cannot find/.test(sentence) && /left out/.test(sentence)),
      `no sentence says a reference the forge cannot find is left out:\n${section}`,
    );
    assert.ok(
      sentences.some((sentence) => /cache/.test(sentence) && /miss/.test(sentence) && /not ask/.test(sentence)),
      `no sentence says the cache remembers the miss:\n${section}`,
    );
  });
});
