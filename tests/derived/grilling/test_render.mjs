// Tests for the grilling renderer CLI (derived/grilling/render/render.ts).
// The CLI is the public interface: every test drives it end to end.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildViewModel } from "../../../derived/grilling/render/view-model.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const RENDER_TS = join(HERE, "../../../derived/grilling/render/render.ts");
const FIXTURES = join(HERE, "fixtures");

// Strict expected-failure helper for node:test (no built-in xfail):
// the test PASSES only while its body fails; an unexpectedly passing
// body fails the suite, same contract as vitest's test.fails.
const red = {
  fails(name, fn) {
    test(name, async () => {
      try {
        await fn();
      } catch {
        return;
      }
      throw new Error("red test unexpectedly passed — implement the behavior and unmark");
    });
  },
};

/**
 * Run the renderer CLI on a session file.
 *
 * @param {string} sessionPath - Path to the grilling-session JSON file.
 * @returns {{status: number, stderr: string, outDir: string}} Exit code,
 *   captured stderr, and the fresh output directory used.
 */
function render(sessionPath) {
  const outDir = mkdtempSync(join(tmpdir(), "grilling-render-"));
  try {
    execFileSync(
      process.execPath,
      ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", RENDER_TS, sessionPath, "--out", outDir],
      { encoding: "utf8" },
    );
    return { status: 0, stderr: "", outDir };
  } catch (e) {
    return { status: e.status ?? 1, stderr: String(e.stderr ?? ""), outDir };
  }
}

/**
 * Extract the injected session JSON from rendered artifact HTML.
 *
 * @param {string} html - Contents of session.html.
 * @returns {string} The raw JSON text inside the data script tag.
 */
function embeddedJson(html) {
  const m = html.match(/<script type="application\/json" id="decision-context">([\s\S]*?)<\/script>/);
  assert.ok(m, "session.html carries no decision-context data script tag");
  return m[1];
}

/**
 * Write a grilling-session object to a temp file.
 *
 * @param {object} session - The session to serialize.
 * @returns {string} Path of the written JSON file.
 */
function sessionFile(session) {
  const dir = mkdtempSync(join(tmpdir(), "grilling-session-"));
  const path = join(dir, "session.json");
  writeFileSync(path, JSON.stringify(session));
  return path;
}

/** The valid session fixture, freshly parsed for mutation. */
function validSession() {
  return JSON.parse(readFileSync(join(FIXTURES, "session.json"), "utf8"));
}

test("valid session renders artifact html with injected JSON and a text fallback", () => {
  const fixture = join(FIXTURES, "session.json");
  const { status, stderr, outDir } = render(fixture);
  assert.equal(status, 0, `renderer failed: ${stderr}`);

  const html = readFileSync(join(outDir, "session.html"), "utf8");
  assert.deepEqual(
    JSON.parse(embeddedJson(html)),
    JSON.parse(readFileSync(fixture, "utf8")),
    "injected JSON must round-trip to the input session",
  );

  const md = readFileSync(join(outDir, "session.md"), "utf8");
  assert.match(md, /^## S1Q1 — Which database backs the session store\?$/m, "SxQy question heading missing");
  assert.match(md, /^## S1Q2 — Where does the grilling renderer live\?$/m, "second question missing");
  assert.match(md, /^- \*\*A1 · Postgres\*\*/m, "A-numbered slot header missing");
  assert.match(md, /^- \*\*A3 · Something else…\*\*/m, "renderer must append the free-text slot itself, labeled Something else…");
});

test("every slot carries at least one compact tag", () => {
  const { status, stderr, outDir } = render(join(FIXTURES, "session.json"));
  assert.equal(status, 0, `renderer failed: ${stderr}`);
  const md = readFileSync(join(outDir, "session.md"), "utf8");
  assert.match(md, /\(`matches 1` `my pick`\)/, "merged slot must tag matches count and my pick");
  assert.match(md, /\(`my pick` `cold`\)/, "cold pick must tag my pick and cold");
  assert.match(md, /\(`wildcard`\)[\s\S]{0,40}\*if single-writer stays guaranteed\*/, "wildcard tag or its if-line missing");
  assert.match(md, /\(`alternative`\)[\s\S]{0,40}\*if other skills need the renderer too\*/, "alternative tag or its if-line missing");
  assert.match(md, /\*\*A\d · Something else…\*\* \(`free text`\)/, "free-text slot label must not duplicate its tag");
  assert.doesNotMatch(md, /prediction — |recommendation — /, "verbose badge wording must be gone");
  assert.match(md, /"N, BAB …"/, "answer hint must offer the BAB shorthand");
});

test("matched preferences become footnote refs resolving to ranked lineage entries", () => {
  const { status, stderr, outDir } = render(join(FIXTURES, "session.json"));
  assert.equal(status, 0, `renderer failed: ${stderr}`);
  const md = readFileSync(join(outDir, "session.md"), "utf8");
  assert.match(md, /ships to consumers via skills update, no extra install \[1\]/, "footnote marker missing after entails");
  assert.match(
    md,
    /\[1\] \[tools-travel-with-their-skill: Keeps a skill's tooling inside the skill's own folder\.\]\([^)]+\) \(rank 1, weight 67%\) — matched: renderer is skill-local tooling/,
    "footnote entry must carry the rule's id and text, rank, ROC weight, and the lineage disposition",
  );
  assert.doesNotMatch(md, /`tools-travel-with-their-skill`/, "full rule text must no longer be inlined in the prose");
});

test("options carry normalized scores with a per-contribution breakdown", () => {
  const { status, stderr, outDir } = render(join(FIXTURES, "session.json"));
  assert.equal(status, 0, `renderer failed: ${stderr}`);
  const md = readFileSync(join(outDir, "session.md"), "utf8");
  // S1Q2: A1 matches rank-1 pref (ROC weight 0.75); A2 has agentScore 0.3
  // capped by the top weight (0.3 * 0.75) -> 77% vs 23%.
  assert.match(md, /— \*\*77%\*\*[\s\S]{0,200}score: tools-travel-with-their-skill 77%/, "preference-driven score missing");
  assert.match(md, /— \*\*23%\*\*[\s\S]{0,200}score: my judgment 23%/, "agent-judgment score missing");
  // S1Q1 (cold): agent scores only, 0.6 vs 0.2 -> 75% / 25%.
  assert.match(md, /— \*\*75%\*\*[\s\S]{0,200}score: my judgment 75%/, "cold agent score missing");
  assert.match(md, /proposed preference: a renderer used by two skills graduates to its own package/, "proposed preference missing");
  // S1Q3: noneScore 0.3 is the only contribution, so the free-text slot
  // carries the full residual "none of the listed answers fit" score.
  assert.match(
    md,
    /\*\*A\d · Something else…\*\* \(`free text`\) — \*\*100%\*\*/,
    "noneScore must score the free-text slot",
  );
});

test("preference doc links render in the lineage footnotes", () => {
  const { status, stderr, outDir } = render(join(FIXTURES, "session.json"));
  assert.equal(status, 0, `renderer failed: ${stderr}`);
  const md = readFileSync(join(outDir, "session.md"), "utf8");
  assert.match(
    md,
    /\[1\] \[tools-travel-with-their-skill: Keeps a skill's tooling inside the skill's own folder\.\]\(https:\/\/example\.com\/proposals\/tools-travel-with-their-skill\.md\) \(rank 1, weight 67%\)/,
    "footnote must link the preference's promotion doc when a link is recorded",
  );
});

// pandoscope/skills#379: every rule in a lineage section shows its id and
// its full text, matched or set aside, so the reader never meets a bare id.
test("a rule set aside shows its id and full text in the text form", () => {
  const { status, stderr, outDir } = render(join(FIXTURES, "session.json"));
  assert.equal(status, 0, `renderer failed: ${stderr}`);
  const md = readFileSync(join(outDir, "session.md"), "utf8");
  assert.match(
    md,
    /^- prefer-boring-tech: Prefers boring, proven technology over new technology\. — set aside: names languages, not datastores$/m,
    "a rule set aside must render as `id: text`, then its disposition",
  );
});

// The page draws each lineage entry from the view model's label
// (page.ts, the lineage section), so the label is what the page shows.
test("a rule set aside shows its id and full text on the page", () => {
  const { rules } = buildViewModel(validSession()).questions[0].lineage;
  assert.deepEqual(
    rules,
    [
      {
        name: "prefer-boring-tech",
        label: "prefer-boring-tech: Prefers boring, proven technology over new technology.",
        disposition: "set aside: names languages, not datastores",
      },
    ],
    "the page's lineage entry must carry the rule's id and text",
  );
});

test("the session fixture carries the text of every preference", () => {
  for (const pref of validSession().preferences) {
    assert.equal(typeof pref.rule, "string", `preference ${pref.id} carries no text`);
    assert.notEqual(pref.rule.trim(), "", `preference ${pref.id} carries an empty text`);
  }
});

test("a preference without its text fails with one message naming it and the injection", () => {
  const session = validSession();
  delete session.preferences[0].rule;
  delete session.preferences[1].rule;
  const { status, stderr } = render(sessionFile(session));
  assert.equal(status, 1, "a preference without its text must fail validation");
  assert.equal(stderr.trim().split("\n").length, 1, `exactly one message, got: ${stderr}`);
  assert.match(stderr, /tools-travel-with-their-skill/, "the message must name each preference without text");
  assert.match(stderr, /prefer-boring-tech/, "the message must name each preference without text");
  assert.match(stderr, /resolve-store\.sh preferences/, "the message must say how to inject the text");
});

// pandoscope/skills#368: sessions grilled before the store's rule ids
// cite rules by their text. One message names that format and the
// conversion, instead of one failure per citation.
test("a session citing rules as plain text gets one message naming the format and the conversion", () => {
  const { status, stderr } = render(join(FIXTURES, "session-plain-text.json"));
  assert.equal(status, 1, "a plain-text citation must fail validation");
  assert.equal(stderr.split("the session format before rule ids").length - 1, 1, `exactly one message must name the format, got: ${stderr}`);
  assert.match(stderr, /resolve-store\.sh preferences/, "the message must say where the ids come from");
  assert.match(stderr, /matches/, "the message must name where a citation is rewritten to its id");
  assert.match(stderr, /rulesConsidered/, "the message must name where a citation is rewritten to its id");
  assert.match(stderr, /disconfirmedPreferences/, "the message must name where a citation is rewritten to its id");
  assert.match(stderr, /preferenceDocs/, "the message must name where a citation is rewritten to its id");
});

test("answer state is displayed: chosen free text with rejection reasons, and skips", () => {
  const { status, stderr, outDir } = render(join(FIXTURES, "session.json"));
  assert.equal(status, 0, `renderer failed: ${stderr}`);
  const md = readFileSync(join(outDir, "session.md"), "utf8");
  assert.match(md, /S1Q1A3: DuckDB, we already embed it elsewhere/, "free-text ruling missing");
  assert.match(md, /Rejected: single-writer stays guaranteed/, "rejection reason missing");
  assert.match(md, /S1Q3: skipped/, "skip state missing");
  assert.match(md, /Disconfirmed: prefer-boring-tech/, "disconfirmed-rule display missing");
});

test("rejects sessions violating the schema, naming the offending field", () => {
  const cases = [
    ["version 1 document", (s) => (s.version = 1), /version.*1/],
    ["missing session number", (s) => delete s.session, /session/],
    ["empty questions", (s) => (s.questions = []), /questions/],
    ["duplicate seq", (s) => (s.questions[1].seq = 1), /seq/],
    ["missing question text", (s) => delete s.questions[0].question, /questions\[0\].question/],
    ["unknown kind", (s) => (s.questions[0].options[0].kind = "maybe"), /questions\[0\].options\[0\].kind.*maybe/],
    ["missing lineage", (s) => delete s.questions[0].lineage, /questions\[0\].lineage/],
    [
      "cold contradicted by a usual slot",
      (s) => {
        s.questions[0].options[0].kind = "usual";
        s.questions[0].options[0].matches = ["prefer-boring-tech"];
      },
      /cold/,
    ],
    [
      "usual slot without matched preferences",
      (s) => {
        s.questions[0].lineage.cold = false;
        s.questions[0].options[0].kind = "usual";
      },
      /matches/,
    ],
    [
      "cold question with a matching option",
      (s) => (s.questions[0].options[1].matches = ["prefer-boring-tech"]),
      /cold/,
    ],
    [
      "wildcard citing matches",
      (s) => {
        s.questions[1].options[1].kind = "wildcard";
        s.questions[1].options[1].matches = ["prefer-boring-tech"];
      },
      /wildcard/,
    ],
    [
      "match naming an unknown preference",
      (s) => (s.questions[1].options[0].matches = ["no-such-preference"]),
      /matches.*no-such-preference/,
    ],
    [
      "second prediction-role slot",
      (s) => {
        s.questions[1].options[1].kind = "usual";
        s.questions[1].options[1].matches = ["prefer-boring-tech"];
      },
      /prediction/,
    ],
    [
      "disconfirming an unknown preference",
      (s) => (s.questions[0].answer.disconfirmedPreferences = ["no-such-rule"]),
      /disconfirmedPreferences.*no-such-rule/,
    ],
    [
      "agent score out of range",
      (s) => (s.questions[0].options[0].agentScore = 1.5),
      /agentScore.*1\.5/,
    ],
    [
      "near-tie pointing at a missing slot",
      (s) => (s.questions[0].nearTie = { slots: [1, 7], differsOn: "ops" }),
      /nearTie/,
    ],
    ["chosen slot out of range", (s) => (s.questions[0].answer.chosen = 9), /chosen.*9/],
    ["unknown field (typo'd ifClause)", (s) => (s.questions[0].options[1].ifclause = "typo"), /ifclause/],
    ["unknown top-level field", (s) => (s.decider = "me"), /decider/],
    [
      "skipped answer carrying a choice",
      (s) => (s.questions[2].answer = { skipped: true, chosen: 1 }),
      /skipped.*chosen|chosen.*skipped/,
    ],
    [
      "free-text slot chosen without the text",
      (s) => delete s.questions[0].answer.freeText,
      /freeText/,
    ],
    [
      "orphaned freeText on a listed slot",
      (s) => (s.questions[0].answer.chosen = 1),
      /freeText/,
    ],
    ["near-tie of a slot with itself", (s) => (s.questions[1].nearTie = { slots: [1, 1], differsOn: "x" }), /nearTie/],
    ["seq gap", (s) => (s.questions[2].seq = 5), /seq.*3/],
    [
      "prediction-role slot not in slot 1",
      (s) => s.questions[1].options.reverse(),
      /slot 1/,
    ],
    [
      "wildcard without an if-clause",
      (s) => delete s.questions[0].options[1].ifClause,
      /ifClause/,
    ],
    [
      "duplicate option labels",
      (s) => (s.questions[0].options[1].label = "Postgres"),
      /label.*Postgres/,
    ],
    [
      "duplicate matches entries",
      (s) => (s.questions[1].options[0].matches = ["tools-travel-with-their-skill", "tools-travel-with-their-skill"]),
      /matches/,
    ],
    ["duplicate preference ids", (s) => s.preferences.push({ id: "prefer-boring-tech" }), /preferences/],
    ["preference without an id", (s) => (s.preferences[1] = { rule: "Prefers boring technology." }), /preferences\[1\]\.id/],
    ["preference with an empty rule text", (s) => (s.preferences[1].rule = ""), /preferences\[1\]\.rule/],
    ["unknown key on a preference", (s) => (s.preferences[1].text = "Prefers boring technology."), /preferences\[1\].*text/],
    [
      "unbalanced backticks in entails",
      (s) => (s.questions[0].options[0].entails = "reuse `ops tooling"),
      /backtick/,
    ],
    [
      "considered rule outside the active set",
      (s) => (s.questions[0].lineage.rulesConsidered[0].name = "ghost-rule"),
      /rulesConsidered.*ghost-rule/,
    ],
    ["noneScore out of range", (s) => (s.questions[0].noneScore = 1.5), /noneScore.*1\.5/],
    [
      "preference doc for an unknown preference",
      (s) => (s.preferenceDocs = { "ghost-rule": "https://example.com" }),
      /preferenceDocs.*ghost-rule/,
    ],
    [
      "matched preference missing from rulesConsidered",
      (s) => (s.questions[1].lineage.rulesConsidered = []),
      /rulesConsidered/,
    ],
  ];
  for (const [name, mutate, expected] of cases) {
    const session = validSession();
    mutate(session);
    const { status, stderr } = render(sessionFile(session));
    assert.equal(status, 1, `${name}: expected rejection, got exit ${status}`);
    assert.match(stderr, expected, `${name}: error does not name the field/value`);
  }
});

test("the agenda renders as still to come, after the questions asked", () => {
  const session = validSession();
  session.agenda = ["Naming of the CLI", "Where the store lives"];
  const path = sessionFile(session);
  const { status, stderr, outDir } = render(path);
  assert.equal(status, 0, `renderer failed: ${stderr}`);
  const md = readFileSync(join(outDir, "session.md"), "utf8");
  assert.match(md, /^## S1Q3 [\s\S]*^## Still to come\n\n- Naming of the CLI\n- Where the store lives\n/m, "agenda missing or out of order");
  const html = readFileSync(join(outDir, "session.html"), "utf8");
  assert.deepEqual(JSON.parse(embeddedJson(html)).agenda, session.agenda, "the page needs the agenda in its data");
});

test("an empty agenda validates and renders no still-to-come section", () => {
  const session = validSession();
  session.agenda = [];
  const { status, stderr, outDir } = render(sessionFile(session));
  assert.equal(status, 0, `renderer failed: ${stderr}`);
  assert.doesNotMatch(readFileSync(join(outDir, "session.md"), "utf8"), /Still to come/);
});

test("an agenda topic must be one line", () => {
  // The text fallback writes each topic as one list item; a line break
  // would split the item and the agenda would no longer be one line per topic.
  for (const topic of ["naming\nstorage", "naming\r\nstorage", "naming\rstorage"]) {
    const session = validSession();
    session.agenda = ["first topic", topic];
    const { status, stderr } = render(sessionFile(session));
    assert.equal(status, 1, `${JSON.stringify(topic)}: expected rejection, got exit ${status}`);
    assert.match(stderr, /agenda\[1\].*one line/, `${JSON.stringify(topic)}: error does not name the field`);
  }
});

test("a confirmed reason for the chosen option shows as the ruling's reason", () => {
  const session = validSession();
  session.questions[1].answer = { chosen: 2, chosenBecause: "other skills need the renderer too" };
  const { status, stderr, outDir } = render(sessionFile(session));
  assert.equal(status, 0, `renderer failed: ${stderr}`);
  const md = readFileSync(join(outDir, "session.md"), "utf8");
  assert.match(md, /^> S1Q2A2: Separate npm package — because other skills need the renderer too$/m);
  assert.doesNotMatch(md, /Rejected: other skills need the renderer too/, "the chosen option's reason is no rejection");
});

test("an amended option shows the option with its amendment", () => {
  const session = validSession();
  session.questions[0].answer = { chosen: 1, amendment: "use `--patch`" };
  const { status, stderr, outDir } = render(sessionFile(session));
  assert.equal(status, 0, `renderer failed: ${stderr}`);
  assert.match(readFileSync(join(outDir, "session.md"), "utf8"), /^> S1Q1A1: Postgres — amended: use `--patch`$/m);
});

test("refuses answers that mix the chosen option's reason with the others'", () => {
  const cases = [
    [
      "the chosen option's if-clause as a rejection reason",
      (s) => (s.questions[1].answer = { chosen: 2, rejectionReasons: ["other skills need the renderer too"] }),
      /rejectionReasons.*chosen/,
    ],
    [
      "chosenBecause naming another option's if-clause",
      (s) => (s.questions[1].answer = { chosen: 1, chosenBecause: "other skills need the renderer too" }),
      /chosenBecause/,
    ],
    [
      "chosenBecause on the free-text slot",
      (s) => (s.questions[0].answer.chosenBecause = "single-writer stays guaranteed"),
      /chosenBecause/,
    ],
    [
      "an amendment on the free-text slot",
      (s) => (s.questions[0].answer.amendment = "use `--patch`"),
      /amendment/,
    ],
    ["an amendment on a skipped question", (s) => (s.questions[2].answer.amendment = "later"), /amendment/],
    ["an empty amendment", (s) => (s.questions[1].answer = { chosen: 1, amendment: " " }), /amendment/],
    ["an agenda that is no list", (s) => (s.agenda = "naming"), /agenda/],
    ["an empty agenda topic", (s) => (s.agenda = ["naming", ""]), /agenda\[1\]/],
    ["a topic twice on the agenda", (s) => (s.agenda = ["naming", "naming"]), /agenda.*naming/],
  ];
  for (const [name, mutate, expected] of cases) {
    const session = validSession();
    mutate(session);
    const { status, stderr } = render(sessionFile(session));
    assert.equal(status, 1, `${name}: expected rejection, got exit ${status}`);
    assert.match(stderr, expected, `${name}: error does not name the field/value`);
  }
});

// Guard, not a red-cycle behavior: template.html is generated (declared
// managed duplication); this pins it to a rebuild of its sources.
test("committed template.html is the build output of its sources", () => {
  const renderDir = dirname(RENDER_TS);
  const tmp = mkdtempSync(join(tmpdir(), "grilling-template-check-"));
  cpSync(renderDir, tmp, { recursive: true });
  execFileSync(
    process.execPath,
    ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", join(tmp, "build.ts")],
    { encoding: "utf8" },
  );
  assert.equal(
    readFileSync(join(renderDir, "template.html"), "utf8"),
    readFileSync(join(tmp, "template.html"), "utf8"),
    "template.html is stale — rebuild via make grilling-template",
  );
});

// Guard, not a red-cycle behavior: the page must stay readable at the
// repo's per-file token cap. The cap and its measure stay with the
// file-length hook; this test runs that hook on the template.
test("template.html stays under the repo's file token cap", () => {
  const repoRoot = join(HERE, "../../..");
  const config = readFileSync(join(repoRoot, ".pre-commit-config.yaml"), "utf8");
  const cap = config.match(/check_file_length\.py --max-tokens (\d+)/);
  assert.ok(cap, ".pre-commit-config.yaml names no --max-tokens for the file-length hook");
  execFileSync("python3", ["scripts/check_file_length.py", "--max-tokens", cap[1], "derived/grilling/render/template.html"], {
    cwd: repoRoot,
    encoding: "utf8",
  });
});

// The artifact service refuses a page whose first line is a comment
// (pandoscope/skills#366), so the doctype comes before the build banner.
test("the rendered page starts with a doctype line", () => {
  const { status, stderr, outDir } = render(join(FIXTURES, "session.json"));
  assert.equal(status, 0, stderr);
  const html = readFileSync(join(outDir, "session.html"), "utf8");
  assert.ok(html.startsWith("<!DOCTYPE html>\n"), `session.html starts with ${JSON.stringify(html.slice(0, 40))}`);
});

// The artifact service wants a `claude:search` tag right after the title
// of a new page (pandoscope/skills#352).
const SEARCH_TAG = /<title>[^<]*<\/title>\n<meta name="claude:search" content="([^"]*)">/;

test("the rendered page carries the claude:search tag right after its title", () => {
  const { status, stderr, outDir } = render(join(FIXTURES, "session.json"));
  assert.equal(status, 0, stderr);
  const html = readFileSync(join(outDir, "session.html"), "utf8");
  assert.match(html, SEARCH_TAG, "no claude:search tag follows the title");
});

// Every viewer can read the tag, so the service's rules have it say what
// the page is and what a person does in it, and name nothing the page
// does not show. A name in curly quotes is a control of the page.
test("the claude:search text is two to four plain sentences that name only what the page shows", () => {
  const { status, stderr, outDir } = render(join(FIXTURES, "session.json"));
  assert.equal(status, 0, stderr);
  const html = readFileSync(join(outDir, "session.html"), "utf8");
  const [tag, text] = html.match(SEARCH_TAG);

  assert.ok(text.length < 600, `${text.length} characters, the cap is under 600: ${text}`);
  assert.doesNotMatch(text, /[<>&`*_\n]|https?:/, `the text carries markup or a link: ${text}`);
  assert.match(text, /[.?!]$/, `the last sentence has no end: ${text}`);
  const sentences = text.split(/(?<=[.?!])\s+/);
  assert.ok(sentences.length >= 2 && sentences.length <= 4, `${sentences.length} sentences, not two to four: ${text}`);

  const page = html.replace(tag, "").replace(embeddedJson(html), "");
  const controls = [...text.matchAll(/“([^”]+)”/g)].map((match) => match[1]);
  assert.notEqual(controls.length, 0, `the text names no control of the page: ${text}`);
  for (const control of controls) assert.ok(page.includes(control), `the page shows no “${control}”`);

  const other = validSession();
  other.session = 7;
  other.questions[0].question = "Which queue holds the jobs?";
  const second = render(sessionFile(other));
  assert.equal(second.status, 0, second.stderr);
  const [, secondText] = readFileSync(join(second.outDir, "session.html"), "utf8").match(SEARCH_TAG);
  assert.equal(secondText, text, "the text must carry nothing of the session");
});

// A session can give no option a score: its lineage is cold and no slot
// carries an agent score or a none score. The tag's text is fixed, so it
// must hold for that page too.
test("the claude:search text announces no score on a page without one", () => {
  const session = validSession();
  const [question] = session.questions;
  delete question.answer;
  question.options = [{ label: "Postgres", kind: "pick", entails: "reuse existing ops tooling" }];
  session.questions = [question];

  const { status, stderr, outDir } = render(sessionFile(session));
  assert.equal(status, 0, stderr);
  const [view] = buildViewModel(session).questions;
  assert.deepEqual(view.options.filter((option) => option.score), [], "the case needs a page without a score");
  const [, text] = readFileSync(join(outDir, "session.html"), "utf8").match(SEARCH_TAG);
  assert.doesNotMatch(text, /scor/i, `the text announces a score the page does not show: ${text}`);
});
