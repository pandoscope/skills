// A pull request opened this turn shows in this turn's list (skills#429).
//
// The refresh listed the open pull requests of the session's clones
// (skills#402) only when a cached open entry was read before the turn
// began. In a turn whose open entries were all read for the first time,
// no list ran, so a pull request opened during the turn that closes a
// listed ticket stayed unlisted until a later turn. The refresh now lists
// each clone once per turn whenever the list shows an open entry, and
// still at most once: a second run in the same turn adds no read. The
// fake gh of `reference_fixtures.mjs` answers and counts the requests.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { SKILL } from "./helpers.mjs";
import {
  ghCalls,
  issue,
  opened,
  openTree,
  orderPull,
  pullFrom,
  references,
  sessionRoot,
  transcriptOf,
  waybillOrders,
  work,
} from "./reference_fixtures.mjs";

const CODES = { sk: "pandoscope/skills", pando: "pandoscope/pandoscope", wb: "pandoscope/waybill" };

const PANDO167 = "[pando#167](https://github.com/pandoscope/pandoscope/issues/167)";
const PR385 = "[sk!385](https://github.com/pandoscope/skills/pull/385)";

/** When the pull request was opened: during the turn, after the run's first read of the ticket's turn began. */
const DURING_TURN = "2026-12-10T10:01:30Z";

const BUILD = "implement_build_opus_sk12_1";

/** A pull request the session's skills clone holds open, opened during the turn, closing `ticket`. */
function openedThisTurn(n, title, head, ticket) {
  return { ...pullFrom(n, title, head, { body: `CLOSES ${ticket}` }), created_at: DURING_TURN };
}

/** Run the command once, in the turn that first reads the session's tickets; assert exit 0. */
function firstTurn(s) {
  const transcript = transcriptOf(s.base, work("2026-12-10T10:01:00.000Z", "Opened the pull request.", "t1"));
  const result = references(s, transcript);
  assert.equal(result.status, 0, result.stderr);
  return { result, transcript };
}

describe("ReferenceCache, a pull request opened in the turn that first read its ticket (skills#429)", () => {
  it("shows an open pull request of a cloned repository that closes a ticket first read this turn under that ticket", () => {
    const s = sessionRoot([opened("2026-12-10T09:00:00+00:00", { thread: "paragraph", ticket: "pandoscope/pandoscope#167" })], {
      codes: CODES,
      replies: {
        "repos/pandoscope/pandoscope/issues/167": issue(167, "The paragraph"),
        "repos/pandoscope/skills/pulls?*": [
          openedThisTurn(385, "Bring the paragraph", "claude/pando167-paragraph", "pandoscope/pandoscope#167"),
        ],
      },
    });
    const { result } = firstTurn(s);
    assert.equal(
      openTree(result),
      ["### paragraph", "", `- ${PANDO167} - The paragraph`, `  - OPEN: ${PR385} - Bring the paragraph`, ""].join("\n"),
    );
  });

  it("lists each clone once in that turn, so a second run in the same turn adds no read", () => {
    const s = sessionRoot([opened("2026-12-10T09:00:00+00:00", { thread: "paragraph", ticket: "pandoscope/pandoscope#167" })], {
      codes: CODES,
      replies: {
        "repos/pandoscope/pandoscope/issues/167": issue(167, "The paragraph"),
        "repos/pandoscope/skills/pulls?*": [],
      },
    });
    const { transcript } = firstTurn(s);
    const asked = ghCalls(s).map((args) => args[args.length - 1].replace(/\?.*$/, ""));
    // The session's first run reads the ticket from the repository's list (skills#459).
    assert.deepEqual(asked.sort(), ["repos/pandoscope/pandoscope/issues", "repos/pandoscope/skills/pulls"].sort());
    const before = ghCalls(s).length;
    const again = references(s, transcript);
    assert.equal(again.status, 0, again.stderr);
    assert.deepEqual(ghCalls(s).slice(before), []);
  });

  it("shows the build order of a ticket first read this turn as DONE once its work branch's pull request is open", () => {
    const s = sessionRoot([opened("2026-12-10T09:00:00+00:00")], {
      codes: CODES,
      replies: {
        "repos/pandoscope/skills/issues/12": issue(12, "Fix it"),
        [`repos/pandoscope/waybill/pulls?state=all&head=pandoscope:order/${BUILD}`]: [orderPull(5, BUILD)],
        "repos/pandoscope/skills/pulls?*": [openedThisTurn(40, "Fix it", "claude/sk12-implement-1", "#12")],
      },
    });
    waybillOrders(s, [
      { name: BUILD, subject: "pandoscope/skills#12", tickets: ["pandoscope/skills#12"], role: "implementer", pass: "build", session: "session_b" },
    ]);
    const { result } = firstTurn(s);
    assert.match(result.openText, new RegExp(`DONE: \\[${BUILD}\\]`), result.openText);
    assert.match(result.openText, /\[sk!40\]\([^)]+\)/, result.openText);
  });
});

describe("SKILL.md on the clones a turn's first read asks (skills#429)", () => {
  const file = path.join(SKILL, "SKILL.md");
  const repo = path.resolve(SKILL, "..", "..");

  it("states that each clone is listed once per turn whenever the list shows an open entry", () => {
    const text = fs.readFileSync(file, "utf8").replace(/\s+/g, " ");
    const sentences = text.split(/(?<=\.)\s/);
    assert.ok(
      sentences.some((sentence) => /once per turn/.test(sentence) && /clones/.test(sentence) && /open/.test(sentence) && /skills#429/.test(sentence)),
      "no sentence of SKILL.md says the clones are listed once per turn while the list shows something open (skills#429)",
    );
  });

  it("stays under the token cap the repository's file-length hook sets", () => {
    const config = fs.readFileSync(path.join(repo, ".pre-commit-config.yaml"), "utf8");
    const entry = /entry: (python3 scripts\/check_file_length\.py --max-tokens \d+)/.exec(config);
    assert.ok(entry, "the file-length hook's entry is not in .pre-commit-config.yaml");
    const [command, script, ...flags] = entry[1].split(" ");
    const run = spawnSync(command, [script, ...flags, path.relative(repo, file)], { cwd: repo, encoding: "utf8" });
    assert.equal(run.status, 0, `${run.stdout}${run.stderr}`);
  });
});
