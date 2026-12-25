// Tests that the grilling skill's reference files say what the page now
// exports: the agent reads these files, not the page's source, to know
// what a pasted answer means and how it is recorded.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SKILL_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../derived/grilling");

// Strict expected-failure helper, as in test_render.mjs: the test PASSES
// only while its body fails.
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
 * One reference file of the skill, with its line breaks folded to spaces
 * so a phrase matches across semantic line breaks.
 *
 * @param {string} name - File name inside derived/grilling/.
 * @returns {string} The file's text on one line.
 */
function skillFile(name) {
  return readFileSync(join(SKILL_DIR, name), "utf8").replace(/\s*\n\s*/g, " ");
}

test("reading.md says how an amended hit counts in the hit rates", () => {
  const reading = skillFile("reading.md");
  assert.match(reading, /`amendment`/, "the answer state list must name amendment");
  assert.match(reading, /\*\*Amendment\*\*/, "an amendment must be read as an event of its own");
  assert.match(reading, /amended hit/, "an amended pick of the prediction slot must be named an amended hit");
  assert.match(
    reading,
    /Amended hits are a stream of their own in the hit rates/,
    "the hit-rate section must give amended hits a stream of their own, as pandoscope/skills#324 asks",
  );
});

test("recording.md keeps an amended hit out of the plain hits and their rule confirmations", () => {
  const recording = skillFile("recording.md");
  assert.match(recording, /counts it as a plain hit and confirms the prediction's rules/, "must say what the store does with it");
  assert.match(recording, /amended hits as a stream of their own/, "the session PR must report them apart");
  assert.match(recording, /reverts the confirmations/, "the confirmations a plain hit earns must not stand");
  assert.match(recording, /agentic-engineering-template#368/, "must name the store's ticket");
});

test("reading.md reads chosenBecause as the ruling's reason, apart from the rejection reasons", () => {
  const reading = skillFile("reading.md");
  assert.match(reading, /`chosenBecause`[^.]*the ruling's reason/);
  assert.match(reading, /`rejectionReasons`[^.]*why the other options lost/);
});

test("reading.md lets no choice alone turn the chosen if-clause into a reason", () => {
  const reading = skillFile("reading.md");
  assert.doesNotMatch(
    reading,
    /confirms that option's if-clause as the operative rejection reason/,
    "the old rule reads the chosen if-clause as a rejection reason without a tick",
  );
  assert.match(reading, /The choice alone confirms no reason/);
});

test("recording.md records chosenBecause as the ruling's reason and keeps the amendment", () => {
  const recording = skillFile("recording.md");
  assert.match(recording, /`chosenBecause`[^.]*`operative_reason`/, "chosenBecause must map to the record's operative reason");
  assert.match(recording, /`amendment`[^.]*record/, "the amendment must stay on the record");
});

test("the skill says how to merge a paste that carries only the new answers", () => {
  for (const name of ["SKILL.md", "reading.md"]) {
    assert.match(skillFile(name), /new or changed since the last copy/, `${name} must say what a paste carries`);
  }
  assert.match(skillFile("reading.md"), /questions the paste does not name keep their answers/);
});

test("reading.md says that an empty entry in a paste clears the answer", () => {
  assert.match(skillFile("reading.md"), /An empty entry `\{\}` clears that question's answer/);
});

test("format.md and SKILL.md tell the agent to keep the agenda current", () => {
  assert.match(skillFile("format.md"), /`agenda`/);
  assert.match(skillFile("SKILL.md"), /`agenda`/);
});

test("the skill's first step states the store mode before any question", () => {
  const skill = skillFile("SKILL.md");
  const steps = skill.slice(skill.indexOf("## Steps"));
  assert.match(steps, /^## Steps 1\. `resolve-store\.sh mode`/, "the mode report must be step 1");
  assert.match(steps, /before the first question/, "the mode must be stated before any question");
  assert.match(
    steps,
    /go on, fix the configuration, or clear the backlog/,
    "mode none or blocked recording must put the three choices to the principal, as pandoscope/skills#325 asks",
  );
});

test("recording.md lets the principal decide on an unmerged backlog", () => {
  const recording = skillFile("recording.md");
  assert.doesNotMatch(recording, /Do not open a grilling session while/, "the flat refusal predates the principal's choice");
  assert.match(recording, /`resolve-store\.sh mode`/);
});

test("recording.md takes the ticket's rulings from the renderer", () => {
  const recording = skillFile("recording.md");
  assert.match(recording, /`render\.ts <session\.json> --ticket`/, "the rulings section must come from the session, as pandoscope/skills#327 asks");
});

/**
 * One numbered step of SKILL.md, from its number to the next step's.
 *
 * @param {number} n - The step's number.
 * @returns {string} The step's text on one line.
 */
function skillStep(n) {
  const skill = skillFile("SKILL.md");
  const steps = skill.slice(skill.indexOf("## Steps"), skill.indexOf("## Question rules"));
  const start = steps.indexOf(` ${n}. `);
  const end = steps.indexOf(` ${n + 1}. `);
  assert.ok(start >= 0, `SKILL.md must have a step ${n}`);
  return steps.slice(start, end < 0 ? undefined : end);
}

test("SKILL.md says that going on from an unresolved clone is mode none", () => {
  assert.match(
    skillStep(2),
    /clone does not resolve and principal goes on → mode none/,
    "the script offers 'go on in mode none'; the steps must define it, or step 3 runs `preferences` on no clone",
  );
});

test("SKILL.md holds back the records at session end while the backlog is unmerged", () => {
  assert.match(
    skillStep(8),
    /went on over an unmerged backlog[^.]*records wait until (it|the backlog) merges/,
    "step 8 must not record over the backlog that step 2 and recording.md hold the records back for",
  );
});

// pandoscope/skills#368: a session cites a preference by its rule id, and
// the text rides along for the reader. The agent learns the citation form
// from these files, so they must teach the id, not the verbatim line.
test("SKILL.md and format.md teach the citation by rule id", () => {
  const skill = skillFile("SKILL.md");
  const format = skillFile("format.md");
  for (const [name, text] of [["SKILL.md", skill], ["format.md", format]]) {
    assert.match(text, /rule id/, `${name} must name the rule id as the citation`);
    assert.doesNotMatch(text, /verbatim store line|store line verbatim|verbatim line of the store/, `${name} must not ask for the store's line verbatim`);
  }
  assert.match(format, /\{ ?"id"/, "format.md must show a preference entry carrying its id");
  assert.match(format, /not compared/, "format.md must say the riding text is not compared");
});

test("recording.md names the store ticket its tally and bumps wait on to read ids", () => {
  const recording = skillFile("recording.md");
  assert.match(recording, /agentic-engineering-template#373/, "must name the store's ticket");
  assert.match(recording, /rules_cited/, "must say the record's citations are the rule ids");
});

// pandoscope/skills#379: the lineage shows every rule's id and full text,
// so a session carries the text of every preference it cites or considers.
test("SKILL.md and format.md say the rule text is required", () => {
  for (const name of ["SKILL.md", "format.md"]) {
    assert.match(skillFile(name), /text is required/, `${name} must say each preference's text is required`);
  }
});

// The end of a session (pandoscope/skills#366): five steps, in order,
// stated in SKILL.md and in recording.md.
const FIVE_STEPS = [
  [/records? [^.]*on (a|its own) branch from `main`[^.]*opens? the session's pull request/, "1: record on a branch from main and open the PR"],
  [/one sub-agent[^.]*extraction skill/, "2: one sub-agent runs the extraction"],
  [/sees the records, (not|never) the conversation/, "2: the sub-agent sees records, not the conversation"],
  [/candidates[^.]*ordinary grilling questions[^.]*session of their own/, "3: candidates as ordinary questions, in a session of their own"],
  [/one `pref-promote:` commit per promoted rule/, "4: one pref-promote commit per promoted rule"],
  [/marks? (its|the session's) pull request ready for review/, "5: mark the pull request ready for review"],
  [/[Nn]ever merges?/, "5: the agent does not merge"],
];

for (const name of ["SKILL.md", "recording.md"]) {
  test(`${name} states the five end-of-session steps`, () => {
    const text = skillFile(name);
    for (const [pattern, step] of FIVE_STEPS) {
      assert.match(text, pattern, `${name} must state step ${step}`);
    }
  });

  test(`${name} states the principal's override of one session at a time`, () => {
    const text = skillFile(name);
    assert.match(text, /--override/, `${name} must name the override argument`);
    assert.match(text, /principal's sentence/, `${name} must say the override is the principal's sentence`);
    assert.match(text, /at once[^.]*own branch from `main`/, `${name} must say an overridden session records at once`);
  });
}

test("recording.md says what the session's pull request carries under an override", () => {
  const recording = skillFile("recording.md");
  assert.match(recording, /quotes the (override )?sentence/);
  assert.match(recording, /lists the sessions that were open/);
});

test("recording.md keeps the backlog wait for a principal who goes on without the override", () => {
  const recording = skillFile("recording.md");
  assert.match(recording, /without the override[^.]*wait until the backlog merges/);
  assert.doesNotMatch(recording, /promotion into the active set is human-only/, "an agent writes the promotion commit now");
});

/**
 * Every Markdown file of the skill, each folded onto one line, joined.
 *
 * @returns {string} The skill's whole text.
 */
function skillText() {
  return readdirSync(SKILL_DIR)
    .filter((name) => name.endsWith(".md"))
    .map(skillFile)
    .join(" ");
}

test("the skill names the seven verdicts on a candidate", () => {
  const text = skillText();
  const verdicts = [
    "promote as recommended",
    "promote reworded",
    "split",
    "fold",
    "replace an active rule",
    "leave as proposal",
    "decline",
  ];
  for (const verdict of verdicts) {
    assert.match(text, new RegExp(`\\*\\*${verdict}\\*\\*`, "i"), `the skill must name the verdict "${verdict}"`);
  }
});

test("the skill says how a candidate becomes a grilling question", () => {
  const text = skillText();
  assert.match(text, /Each candidate is one question/);
  for (const part of ["original wording", "shortened recommendation", "count of sessions", "neighbouring rule", "counters"]) {
    assert.match(text, new RegExp(part), `a candidate's context must hold its ${part}`);
  }
  assert.match(text, /free-text slot/, "every other verdict and the principal's own wording go through free text");
  assert.match(text, /proposes? (an|its|the rule's) id in the option's text/, "a promoted rule's id is proposed in the option");
  assert.match(text, /not asked again/, "a candidate with a verdict is not asked again");
  assert.match(text, /word for word in chat before the commit/, "a free-text wording is confirmed before its commit");
  assert.match(text, /untouched pending proposals in one line/, "the untouched pending proposals are counted");
});

// The two layers (pandoscope/skills#366, the principal's ruling of
// 2026-12-16): a candidate's question lists two verdicts and "another
// verdict"; that option opens one follow-up about the same candidate.
test("the skill puts a candidate's verdicts in two layers", () => {
  const text = skillText();
  assert.match(text, /first two options are the two verdicts[^.]*most plausible/, "layer 1 lists the two most plausible verdicts");
  assert.match(text, /third option is \*\*another verdict\*\*/, "layer 1's third option is another verdict");
  assert.doesNotMatch(text, /three verdicts[^.]*most plausible/, "layer 1 no longer lists three verdicts");
  assert.match(text, /cap of three listed options per question stays/, "the option cap stays");
  assert.match(text, /[Nn]o question type is added to the session contract/, "no question type is added");
});

test("the skill says how another verdict opens the follow-up question", () => {
  const text = skillText();
  assert.match(text, /\*\*another verdict\*\* opens one follow-up question about the same candidate/);
  assert.match(text, /verdicts that the first layer did not list, at most three at a time, most plausible first/, "the follow-up lists the rest, three at a time");
  assert.match(text, /verdict left over[^.]*free-text slot/, "a verdict left over goes through free text");
  assert.match(text, /own wording[^.]*free-text slot, in either layer/, "the principal's wording goes through free text in either layer");
});

test("the skill records the follow-up with a link to the candidate's first question", () => {
  const text = skillText();
  assert.match(text, /follow-up's context names the candidate's first question by its id/, "the session JSON links the follow-up in its context");
  assert.match(text, /`drill_down_of`[^.]*candidate's first question/, "the record links the follow-up to the first question's record");
});

// Review finding 0 of review_spec-fidelity_sonnet_sk408_1c: the ticket
// counts one `pref-promote:` commit per promoted rule, so a verdict that
// promotes more than one rule, such as a split, gets one commit per rule.
test("promoting.md writes one pref-promote commit per promoted rule, not per verdict", () => {
  const promoting = skillFile("promoting.md");
  assert.doesNotMatch(promoting, /verdict that promotes becomes one `pref-promote:` commit/, "the count is per rule, not per verdict");
  assert.match(promoting, /one `pref-promote:` commit per promoted rule/);
  assert.match(promoting, /verdict that promotes more than one rule[^.]*\*\*split\*\*[^.]*one commit for each rule/, "a split gets one commit for each rule");
});

// The Extract step's writes (pandoscope/skills#423): the PreToolUse gate of
// pandoscope/meta#251 keeps pushes and forge writes with the session, so the
// sub-agent commits only and the session pushes and writes the description.
for (const name of ["SKILL.md", "recording.md"]) {
  test(`${name} has the session push the extraction sub-agent's commits`, () => {
    const text = skillFile(name);
    assert.match(text, /sub-agent commits only/, `${name} must say the sub-agent only commits`);
    assert.match(text, /pushes nothing and writes no (pull request )?description/, `${name} must say the sub-agent pushes nothing and writes no description`);
    assert.match(text, /session pushes the sub-agent's commits/, `${name} must say the session pushes the sub-agent's commits`);
    assert.match(
      text,
      /session pushes the sub-agent's commits,? without asking the principal,?\s+and writes the/,
      `${name} must say the session pushes and writes the description without asking the principal (skills#423, review_spec-fidelity_sonnet_sk426_1 finding 0)`,
    );
    assert.match(
      text,
      /writes the (session's )?pull request(['’]s)? description from the `pref-extract:?` commit(['’]s)? body/,
      `${name} must say the session writes the description from the pref-extract commit body`,
    );
  });
}

test("recording.md names the gate that refuses a sub-agent's push and the store ticket for its skill", () => {
  const recording = skillFile("recording.md");
  assert.match(recording, /meta#251/, "must name the gate that keeps pushes and forge writes with the session");
  assert.match(recording, /agentic-engineering-template#422/, "must name the store's ticket for the extraction skill's own push and description");
  assert.match(recording, /tells? the sub-agent[^.]*commits only/, "the session must tell the sub-agent so while the store's skill still says otherwise");
  assert.match(recording, /without asking the principal/, "pushing the sub-agent's commits is the session's own step, not a question");
});

test("promoting.md keeps the promotion session on the pull request of the session it follows", () => {
  const promoting = skillFile("promoting.md");
  assert.match(promoting, /records on the same pull request as the session it follows/, "pandoscope/skills#424");
});

test("promoting.md runs the plain mode report of SKILL.md step 1, with no flag", () => {
  const promoting = skillFile("promoting.md");
  assert.match(promoting, /plain `resolve-store\.sh mode` of SKILL\.md step 1/, "pandoscope/skills#424: mode finds the session's own branch itself");
  assert.doesNotMatch(promoting, /--session-branch/, "no step of the promotion session passes a flag for its own records");
});

test("promoting.md says no backlog ruling is needed when only the session's own records are unmerged", () => {
  const promoting = skillFile("promoting.md");
  assert.match(promoting, /With only its own records unmerged, nothing blocks, and no backlog ruling is needed\./, "pandoscope/skills#424");
  assert.doesNotMatch(promoting, /the principal rules on no backlog/, "read as asking for a ruling");
});

// The principal's ruling on the third review of sk!427 (finding 0): the
// opener the session writes takes the session id from the one source
// `mode` reads (pandoscope/meta#302), so `mode` finds the branch its own.
test("recording.md opens the session's branch with the session id resolve-store.sh session names", () => {
  const recording = skillFile("recording.md");
  assert.match(recording, /`record\.py open --session "\$\(resolve-store\.sh session\)"`/, "pandoscope/skills#424");
});

// The end of a session without the approving review (pandoscope/skills#452):
// the principal's answers in the Ask session are the promotion, the session
// marks its store pull request ready when its Promote step is through, and
// the merge bot merges it. The pull request is a draft until then.
for (const name of ["SKILL.md", "recording.md", "promoting.md"]) {
  test(`${name} has the session mark its store pull request ready for review`, () => {
    const text = skillFile(name);
    assert.match(text, /marks? (its|the session's) (store )?pull request ready for review/, `${name} must say the session marks its pull request ready`);
    assert.match(text, /merge bot (then )?merges it/, `${name} must say the merge bot merges it`);
    assert.match(text, /[Tt]he session (itself )?never merges|[Nn]ever merges?/, `${name} must say the session does not merge`);
    assert.doesNotMatch(
      text,
      /[Ww]ait(s)? for the principal's approving review/,
      `${name} must not have the session wait for the approving review`,
    );
  });
}

test("SKILL.md and recording.md name the Ready step as the fifth end-of-session step", () => {
  assert.match(skillStep(8), /\*\*Ready\*\*/, "step 8 must name the Ready step");
  assert.match(skillFile("recording.md"), /\*\*Ready\.\*\*/, "recording.md § Session end must name the Ready step");
});

test("recording.md marks the pull request ready also when no rule was promoted", () => {
  assert.match(skillFile("recording.md"), /also when no rule was promoted/);
});

test("SKILL.md and recording.md keep the pull request a draft while the session-end steps run", () => {
  for (const name of ["SKILL.md", "recording.md"]) {
    const text = skillFile(name);
    assert.match(text, /pull request is a draft/, `${name} must say the session's pull request is a draft`);
    assert.match(text, /converts? it (to a draft )?when it is not/, `${name} must say the session converts a pull request that is not a draft`);
  }
});

test("recording.md names the platform routes of the two state changes for a cloud session", () => {
  const recording = skillFile("recording.md");
  assert.match(recording, /`pulls\/\{n\}\/ccr\/convert_to_draft`/);
  assert.match(recording, /`pulls\/\{n\}\/ccr\/ready_for_review`/);
});

test("the non-goal holds no rule out of the active set without the principal's verdict in the Ask session", () => {
  const skill = skillFile("SKILL.md");
  assert.match(skill, /No preference rule enters the active set without the principal's verdict in the Ask session/);
  assert.doesNotMatch(skill, /without the principal's approving review/);
});

test("recording.md keeps the approving review until the store has the template change", () => {
  const recording = skillFile("recording.md");
  assert.match(recording, /agentic-engineering-template#446/, "ruling 4 of pandoscope/skills#452 names the store's ticket");
  assert.match(recording, /approving review/, "the approving review stays until that change has reached the store");
});

test("no file of the skill says the pull request is approved with its records", () => {
  assert.doesNotMatch(skillText(), /approves the pull request with the records|pull request is still approved/);
});

// One wording for every store (the principal's ruling on finding 0 of
// review_spec-fidelity_sonnet_sk453_1, pandoscope/skills#452): the merge
// bot merges once the store's checks pass. Where a store still demands
// the approving review, that review is among those checks, and only
// recording.md says so.
test("SKILL.md step 8, recording.md and promoting.md have the bot merge once the store's checks pass", () => {
  for (const [name, text] of [["SKILL.md step 8", skillStep(8)], ["recording.md", skillFile("recording.md")], ["promoting.md", skillFile("promoting.md")]]) {
    assert.match(text, /merge bot merges it once the store's checks pass/, `${name} must have the bot merge once the store's checks pass`);
  }
});

test("only recording.md notes the store that still demands the approving review", () => {
  assert.match(
    skillFile("recording.md"),
    /still (requires|demands) the principal's approving review[^.]*among (the store's|its) checks/,
    "recording.md must count the approving review among the checks of a store that still demands it",
  );
  assert.doesNotMatch(skillFile("recording.md"), /pull request needs no approving review\./, "recording.md must not drop the approving review for every store");
  for (const [name, text] of [["SKILL.md", skillFile("SKILL.md")], ["promoting.md", skillFile("promoting.md")]]) {
    assert.doesNotMatch(text, /agentic-engineering-template#446/, `${name} must carry no note on the transition`);
  }
});

// A session is finished at the merge (the principal's ruling on finding 2
// of review_spec-fidelity_sonnet_sk453_1, pandoscope/skills#452): after it
// marked its pull request ready, the session waits for the merge bot's
// merge and then runs check.sh; a merge that does not come is the
// principal's to hear about, with the check that is unmet.
test("SKILL.md step 8 and recording.md have the session wait for the bot's merge, then run check.sh", () => {
  for (const [name, text] of [["SKILL.md step 8", skillStep(8)], ["recording.md", skillFile("recording.md")]]) {
    assert.match(text, /[Ww]ait(s)? for the merge bot's merge, then run(s)? `check\.sh`/, `${name} must name the wait for the merge`);
    assert.match(text, /tells? the principal which check is unmet,? and stops? there/, `${name} must stop on a merge that does not come`);
  }
});

test("recording.md keeps the session unfinished until its pull request merges", () => {
  assert.match(skillFile("recording.md"), /the session is not finished when the PR opens, but when it merges/);
});

/**
 * One `##` section of a reference file of the skill, its line breaks
 * folded to spaces as in skillFile.
 *
 * @param {string} name - File name inside derived/grilling/.
 * @param {string} heading - The section's heading, without the `## `.
 * @returns {string} The section's text on one line, up to the next `##` heading.
 * @throws {Error} When the file has no section of that heading.
 */
function skillSection(name, heading) {
  const lines = readFileSync(join(SKILL_DIR, name), "utf8").split("\n");
  const start = lines.indexOf(`## ${heading}`);
  if (start === -1) {
    throw new Error(`${name} has no section "## ${heading}"`);
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith("## "));
  const body = end === -1 ? rest : rest.slice(0, end);
  return body.join("\n").replace(/\s*\n\s*/g, " ");
}

// The promotion session's records follow the pref-extract: commit of their
// own pull request, and the store's preference guard exempts them only when
// each carries "promotion_session": true (pandoscope/skills#455, after
// pandoscope/agentic-engineering-template#445, ruled in
// pandoscope/decision-memory#102).
const PROMOTION_MARK = /`"promotion_session": true`/;

test("promoting.md § Where it records marks each record of the promotion session", () => {
  const where = skillSection("promoting.md", "Where it records");
  assert.match(where, PROMOTION_MARK, "§ Where it records must name the mark");
  assert.match(where, /[Ee]ach record of the promotion session carries/, "every record of the promotion session carries it, a follow-up's too");
  assert.match(where, /draft/, "the field goes into each draft");
  assert.match(where, /`record\.py`[^.]*keeps it/, "the recorder keeps the field from the draft into the record");
  assert.match(where, /agentic-engineering-template#445/, "must name the store's ticket for the guard's exemption");
});

test("recording.md § Session end says the promotion session's records follow the pass and need no second pass", () => {
  const end = skillSection("recording.md", "Session end");
  assert.match(end, PROMOTION_MARK, "§ Session end must name the mark");
  assert.match(end, /follow the `pref-extract:` commit/, "the promotion session's records come after the pass commit");
  assert.match(end, /need no second extraction pass/, "the store asks no second pass for them");
  assert.match(end, /`extract-preferences`/, "must name the store's extraction skill as the authority");
  assert.match(end, /`docs\/conventions\.md`/, "must name the store's conventions as the authority");
});

test("no record of the session the promotion session follows carries the mark", () => {
  assert.match(
    skillSection("promoting.md", "Where it records"),
    /[Nn]o record of the session it follows carries the mark/,
    "promoting.md must keep the mark off the records of the session it follows",
  );
  const end = skillSection("recording.md", "Session end");
  const record = end.slice(end.indexOf("1. **Record.**"), end.indexOf("2. **Extract.**"));
  assert.ok(record.length > 0, "recording.md § Session end must hold the Record step");
  assert.doesNotMatch(record, PROMOTION_MARK, "the Record step must not give its records the mark");
  assert.match(record, /[Nn]one of (its|these) records carries `promotion_session`/, "the Record step must say its records go unmarked");
  assert.doesNotMatch(skillStep(8).split("**Extract**")[0], /promotion_session/, "SKILL.md's Record bullet must not give its records the mark");
});

// A promoted rule reads like the active set's other rules, a free-text
// wording included (pandoscope/skills#462).
test("promoting.md § Rulings on a candidate has a promoted rule's text open with a third-person verb", () => {
  const rulings = skillSection("promoting.md", "Rulings on a candidate");
  assert.match(rulings, /promoted rule's text opens with a third-person verb/, "the form of a promoted rule");
  assert.match(rulings, /third-person verb[^.]*active set/, "the active set is the model for the form");
});

test("promoting.md § Rulings on a candidate offers a free-text wording in the third-person form beside the verbatim text", () => {
  const rulings = skillSection("promoting.md", "Rulings on a candidate");
  assert.match(rulings, /free text is confirmed word for word in chat before the commit is written/, "every free-text wording is confirmed");
  assert.match(rulings, /another form[^.]*third-person form beside the verbatim text/, "both wordings are offered");
  assert.match(rulings, /principal confirms one of the two word for word in chat before the commit is written/, "the confirmation holds for the offered pair");
});

test("promoting.md § Rulings on a candidate has a promote-as-recommended option word the rule in the third-person form", () => {
  const rulings = skillSection("promoting.md", "Rulings on a candidate");
  assert.match(
    rulings,
    /third-person verb[^.]*\. An option that promotes a candidate as recommended already words the rule in that form\./,
    "the option follows the form it refers to",
  );
});

// The store's tool takes the principal's sentence for an older branch whose
// records name no session (pandoscope/agentic-engineering-template#453), and
// the skill's text is where a session learns of it (pandoscope/skills#463).
const OLDER_BRANCH = "A promotion on an older branch";

test("promoting.md § A promotion on an older branch stops on records without a session and passes the principal's sentence", () => {
  const older = skillSection("promoting.md", OLDER_BRANCH);
  assert.match(older, /refuses[^.]*record[^.]*names no session/, "the refusal that the override answers");
  assert.match(older, /session then stops and asks the principal/, "the stop and the question");
  assert.match(
    older,
    /With the principal's sentence,? it runs `record\.py promote --override "<sentence>"`, word for word/,
    "the override carries the principal's sentence as written",
  );
});

red.fails("promoting.md § A promotion on an older branch keeps the sentence the principal's and states what the override does not cover", () => {
  const older = skillSection("promoting.md", OLDER_BRANCH);
  assert.match(older, /session never writes the sentence itself/, "the sentence is the principal's own");
  assert.match(older, /record that names another session is refused with the override too/, "the tool's refusal that no override answers");
  assert.match(
    older,
    /only while that branch's pull request is open, with the override too/,
    "the tool asks an open pull request of an older branch, override or not",
  );
});
