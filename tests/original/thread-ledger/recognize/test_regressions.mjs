// Regressions: the failing example of skills#411 and the examples of its Spec.
//
// Each case reads one reply with `readReferences`, after earlier replies
// built the record, and lists each reference as the resolver decided it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { MAP, project, testEnv } from "./env.mjs";
import {
  RULES,
  emptyRecord,
  prepare,
  readReferences,
  recordOf,
} from "../../../../original/thread-ledger/references/recognize/index.mjs";
import { refViolations } from "../../../../original/thread-ledger/references/prose.mjs";

const SK = "pandoscope/skills";
const EM = "pandoscope/evidence-memory";
const DM = "pandoscope/decision-memory";
const PANDO = "pandoscope/pandoscope";

/** A cache that holds `found` as found and `missing` as a miss. */
function cacheOf(found = [], missing = []) {
  const refs = {};
  for (const key of found) refs[key] = { kind: "issue", title: "t", state: "open" };
  for (const key of missing) refs[key] = { missing: true, checked: "2026-12-01T00:00:00Z" };
  return { refs, orders: {} };
}

/** The references of `text` after the earlier replies `earlier`, each as a table row. */
function read(text, earlier = [], cache = cacheOf()) {
  const env = testEnv();
  const record = recordOf(earlier, env, cache);
  const prepared = prepare(text);
  return readReferences(text, env, record).map((token) => {
    const row = project(prepared, token);
    return { text: row.text, repo: row.repo ?? null, n: row.n, sigil: row.sigil, rule: row.rule };
  });
}

const CASES = [
  {
    name: "the failing example: the bare number takes the repository named near it, not the last shortcode before it",
    text: "Ordered pando!173. Please review and merge evidence-memory#48 and #50.",
    refs: [
      { text: "pando!173", repo: PANDO, n: 173, sigil: "!", rule: RULES.explicit },
      { text: "evidence-memory#48", repo: EM, n: 48, sigil: "#", rule: RULES.explicit },
      { text: "#50", repo: EM, n: 50, sigil: "#", rule: RULES.nameNear },
    ],
  },
  {
    name: "one name serves several numbers",
    text: "decision-memory pull requests #12, #34 and #56",
    refs: [
      { text: "#12", repo: DM, n: 12, sigil: "#", rule: RULES.nameNear },
      { text: "#34", repo: DM, n: 34, sigil: "#", rule: RULES.nameNear },
      { text: "#56", repo: DM, n: 56, sigil: "#", rule: RULES.nameNear },
    ],
  },
  {
    name: "numbers without a sigil after a noun take the name near them",
    text: "Open decision-memory PRs are 12, 34, 56.",
    refs: [
      { text: "12", repo: DM, n: 12, sigil: "!", rule: RULES.nounNameNear },
      { text: "34", repo: DM, n: 34, sigil: "!", rule: RULES.nounNameNear },
      { text: "56", repo: DM, n: 56, sigil: "!", rule: RULES.nounNameNear },
    ],
  },
  {
    name: "the word number may stand between noun and number (review finding 3 of sk413)",
    text: "The decision-memory PR number 12 is open.",
    refs: [{ text: "12", repo: DM, n: 12, sigil: "!", rule: RULES.nounNameNear }],
  },
  {
    name: "a colon with no space may stand between noun and number (review finding 0 of sk413_4)",
    text: "The decision-memory PR:12 is open.",
    refs: [{ text: "12", repo: DM, n: 12, sigil: "!", rule: RULES.nounNameNear }],
  },
  {
    name: "a ticket noun keeps the ticket sigil",
    text: "The em tickets are 7 and 8.",
    refs: [
      { text: "7", repo: EM, n: 7, sigil: "#", rule: RULES.nounNameNear },
      { text: "8", repo: EM, n: 8, sigil: "#", rule: RULES.nounNameNear },
    ],
  },
  {
    name: "a number without a noun names an item an earlier reply named",
    text: "em 50 is next.",
    earlier: ["Merged evidence-memory#50."],
    refs: [{ text: "50", repo: EM, n: 50, sigil: "#", rule: RULES.earlierName }],
  },
  {
    name: "a number without a noun names nothing that no earlier reply named",
    text: "em 50 is next.",
    refs: [{ text: "50", repo: null, n: 50, sigil: undefined, rule: RULES.none }],
  },
  {
    name: "a bare number with no name near names the one item numbered so that earlier replies named",
    text: "Then #50 is next.",
    earlier: ["Merged evidence-memory#50."],
    refs: [{ text: "#50", repo: EM, n: 50, sigil: "#", rule: RULES.earlierSingle }],
  },
  {
    name: "a bare number with no name near guesses the item earlier replies named last when they named two items numbered so",
    text: "Then #50 is next.",
    earlier: ["Merged evidence-memory#50 and sk#50."],
    refs: [{ text: "#50", repo: SK, n: 50, sigil: "#", rule: RULES.guessEarlier }],
  },
  {
    name: "a bare number with no name near guesses the item earlier replies named last, outside the map too (review finding 1 of sk413_4)",
    text: "Then #50 is next.",
    earlier: ["Merged sk#50 and foo/bar#50."],
    refs: [{ text: "#50", repo: "foo/bar", n: 50, sigil: "#", rule: RULES.guessEarlier }],
  },
  {
    name: "a bare number with no name near guesses the one item earlier replies named numbered so outside the map",
    text: "Then #50 is next.",
    earlier: ["Merged foo/bar#50."],
    refs: [{ text: "#50", repo: "foo/bar", n: 50, sigil: "#", rule: RULES.guessEarlier }],
  },
  {
    name: "an item named again is the one earlier replies named most recently",
    text: "Then #50 is next.",
    earlier: ["Merged sk#50 and evidence-memory#50.", "Back to sk#50."],
    refs: [{ text: "#50", repo: SK, n: 50, sigil: "#", rule: RULES.guessEarlier }],
  },
  {
    name: "a bare number with no name and no earlier reply names nothing",
    text: "Then #50 is next.",
    refs: [{ text: "#50", repo: null, n: 50, sigil: "#", rule: RULES.none }],
  },
  {
    name: "a name near the number serves only its own sentence; in an earlier sentence it is a guess",
    text: "See evidence-memory#48. #50 is unrelated.",
    refs: [
      { text: "evidence-memory#48", repo: EM, n: 48, sigil: "#", rule: RULES.explicit },
      { text: "#50", repo: EM, n: 50, sigil: "#", rule: RULES.guessReply },
    ],
  },
  {
    name: "a name near the number serves only its own list item; in an earlier item it is a guess",
    text: "- evidence-memory#48\n- #50",
    refs: [
      { text: "evidence-memory#48", repo: EM, n: 48, sigil: "#", rule: RULES.explicit },
      { text: "#50", repo: EM, n: 50, sigil: "#", rule: RULES.guessReply },
    ],
  },
  {
    name: "a name near the number serves its whole list item, across sentences (review finding 2 of sk413)",
    text: "- decision-memory has two open PRs. Merge #12 first.\n- #13 is unrelated.",
    refs: [
      { text: "#12", repo: DM, n: 12, sigil: "#", rule: RULES.nameNear },
      { text: "#13", repo: DM, n: 13, sigil: "#", rule: RULES.guessReply },
    ],
  },
  {
    name: "the dot of an abbreviation ends no sentence (review finding 5 of sk413)",
    text: "Several em PRs, e.g. #12 and #13, are open. #14 is not.",
    refs: [
      { text: "#12", repo: EM, n: 12, sigil: "#", rule: RULES.nameNear },
      { text: "#13", repo: EM, n: 13, sigil: "#", rule: RULES.nameNear },
      { text: "#14", repo: EM, n: 14, sigil: "#", rule: RULES.guessReply },
    ],
  },
  {
    name: "of several names near a number, the last one before it wins",
    text: "sk#12 waits on dm, and #5 too",
    refs: [
      { text: "sk#12", repo: SK, n: 12, sigil: "#", rule: RULES.explicit },
      { text: "#5", repo: DM, n: 5, sigil: "#", rule: RULES.nameNear },
    ],
  },
  {
    name: "a name after the number serves when none stands before it",
    text: "#50 of evidence-memory is open",
    refs: [{ text: "#50", repo: EM, n: 50, sigil: "#", rule: RULES.nameNear }],
  },
  {
    name: "inline code that holds one reference names it, and serves as a name",
    text: "merge `evidence-memory#48` and #50",
    refs: [
      { text: "`evidence-memory#48`", repo: EM, n: 48, sigil: "#", rule: RULES.explicit },
      { text: "#50", repo: EM, n: 50, sigil: "#", rule: RULES.nameNear },
    ],
  },
  {
    name: "a repository name alone in inline code is no name near, only a guess's candidate (finding 1 of sk413_8)",
    text: "In `decision-memory`, #12 is open.",
    refs: [{ text: "#12", repo: DM, n: 12, sigil: "#", rule: RULES.guessQuoted }],
  },
  {
    name: "inline code that holds two references names neither",
    text: "ran `git log sk#12 sk#13` today",
    refs: [],
  },
  {
    name: "inline code counts only the references that resolve (review finding 1 of sk413)",
    text: "Merge `sk#411 step 2` first.",
    refs: [{ text: "`sk#411 step 2`", repo: SK, n: 411, sigil: "#", rule: RULES.explicit }],
  },
  {
    name: "a number no form catches does not count toward the one reference of unresolved inline code, which guesses (finding 0 of review_spec-fidelity_opus_sk413_14)",
    text: "Read the sk notes. Then `#19 step 2` is next.",
    refs: [{ text: "`#19 step 2`", repo: SK, n: 19, sigil: "#", rule: RULES.guessReply }],
  },
  {
    name: "a number no form catches does not count toward the one reference of unresolved inline code, listed without a candidate (finding 0 of review_spec-fidelity_opus_sk413_14)",
    text: "Then `#19 step 2` is next.",
    refs: [{ text: "`#19 step 2`", repo: null, n: 19, sigil: "#", rule: RULES.none }],
  },
  {
    name: "inline code counts a number an earlier reply named as a reference",
    text: "Merge `sk#411 step 2` first.",
    earlier: ["Merged sk#2."],
    refs: [],
  },
  {
    name: "each commit ID in inline code is a reference, however many the code holds (review finding 5 of sk413_4)",
    text: "Compare `git diff abc1234 abc1234f` first.",
    refs: [
      { text: "abc1234", repo: SK, n: undefined, sigil: undefined, rule: RULES.explicit },
      { text: "abc1234f", repo: SK, n: undefined, sigil: undefined, rule: RULES.explicit },
    ],
  },
  {
    name: "a commit ID in inline code does not count toward its one ticket or pull request reference",
    text: "Rebased `sk!12 onto abc1234` and #13.",
    refs: [
      { text: "`sk!12 onto abc1234`", repo: SK, n: 12, sigil: "!", rule: RULES.explicit },
      { text: "abc1234", repo: SK, n: undefined, sigil: undefined, rule: RULES.explicit },
      { text: "#13", repo: SK, n: 13, sigil: "#", rule: RULES.nameNear },
    ],
  },
  {
    name: "inline code that holds only a reference naming no repository lists it unresolved",
    text: "Then `#50` is next.",
    refs: [{ text: "`#50`", repo: null, n: 50, sigil: "#", rule: RULES.none }],
  },
  {
    name: "a guess takes the shortcode in plain text last before the number in the reply (first candidate)",
    text: "Picked up sk#12. Merged dm#3 too. Then #77 is next.",
    refs: [
      { text: "sk#12", repo: SK, n: 12, sigil: "#", rule: RULES.explicit },
      { text: "dm#3", repo: DM, n: 3, sigil: "#", rule: RULES.explicit },
      { text: "#77", repo: DM, n: 77, sigil: "#", rule: RULES.guessReply },
    ],
  },
  {
    name: "a guess never takes a name after the number in another sentence",
    text: "Then #77 is next. Picked up sk#12.",
    refs: [
      { text: "#77", repo: null, n: 77, sigil: "#", rule: RULES.none },
      { text: "sk#12", repo: SK, n: 12, sigil: "#", rule: RULES.explicit },
    ],
  },
  {
    name: "a number after a noun guesses as a bare number does, and keeps its noun's sigil",
    text: "Read the dm notes. Open PRs are 12 and 13.",
    refs: [
      { text: "12", repo: DM, n: 12, sigil: "!", rule: RULES.guessReply },
      { text: "13", repo: DM, n: 13, sigil: "!", rule: RULES.guessReply },
    ],
  },
  {
    name: "a number after a noun with no candidate stays without a repository",
    text: "Open PRs are 12 and 13.",
    refs: [
      { text: "12", repo: null, n: 12, sigil: undefined, rule: RULES.none },
      { text: "13", repo: null, n: 13, sigil: undefined, rule: RULES.none },
    ],
  },
  {
    name: "a number without a sigil and without a noun gets no guess",
    text: "Picked up sk#12. Then 77 is next.",
    refs: [
      { text: "sk#12", repo: SK, n: 12, sigil: "#", rule: RULES.explicit },
      { text: "77", repo: null, n: 77, sigil: undefined, rule: RULES.none },
    ],
  },
  {
    name: "a guess takes a repository name inside inline code in the same sentence (second candidate; finding 2 of sk413_6)",
    text: "Ran `pandoscope/decision-memory 12` and #13.",
    refs: [{ text: "#13", repo: DM, n: 13, sigil: "#", rule: RULES.guessQuoted }],
  },
  {
    name: "a guess takes a repository name inside a link label in the same sentence (second candidate; finding 2 of sk413_4)",
    text: "See [the decision-memory notes](https://example.com/notes) and #13.",
    refs: [{ text: "#13", repo: DM, n: 13, sigil: "#", rule: RULES.guessQuoted }],
  },
  {
    name: "a link's repository is no name near a number, only a guess's second candidate (finding 1 of review_spec-fidelity_opus_sk413_10)",
    text: "Read [the notes](https://github.com/pandoscope/evidence-memory/pull/48) and #13.",
    refs: [
      { text: "https://github.com/pandoscope/evidence-memory/pull/48", repo: EM, n: 48, sigil: "!", rule: RULES.explicit },
      { text: "#13", repo: EM, n: 13, sigil: "#", rule: RULES.guessQuoted },
    ],
  },
  {
    name: "a repository name inside inline code in another sentence is no candidate",
    text: "Ran `pandoscope/decision-memory 12`. Then #13.",
    refs: [{ text: "#13", repo: null, n: 13, sigil: "#", rule: RULES.none }],
  },
  {
    name: "a name in plain text earlier in the reply comes before a name inside inline code",
    text: "Merged em#3. Ran `decision-memory 12` and #13.",
    refs: [
      { text: "em#3", repo: EM, n: 3, sigil: "#", rule: RULES.explicit },
      { text: "#13", repo: EM, n: 13, sigil: "#", rule: RULES.guessReply },
    ],
  },
  {
    name: "a name inside inline code comes before the item earlier replies named",
    text: "Ran `decision-memory 12` and #13.",
    earlier: ["Merged sk#13 and em#13."],
    refs: [{ text: "#13", repo: DM, n: 13, sigil: "#", rule: RULES.guessQuoted }],
  },
  {
    name: "a name in plain text earlier in the reply comes before the item earlier replies named",
    text: "Merged dm#3. Then #50 is next.",
    earlier: ["Merged evidence-memory#50 and sk#50."],
    refs: [
      { text: "dm#3", repo: DM, n: 3, sigil: "#", rule: RULES.explicit },
      { text: "#50", repo: DM, n: 50, sigil: "#", rule: RULES.guessReply },
    ],
  },
  {
    name: "a branch names the ticket of each token with a code",
    text: "Pushed claude/sk12-dm34-fix and claude/42-fix.",
    refs: [
      { text: "sk12", repo: SK, n: 12, sigil: "#", rule: RULES.explicit },
      { text: "dm34", repo: DM, n: 34, sigil: "#", rule: RULES.explicit },
      { text: "42", repo: null, n: 42, sigil: "#", rule: RULES.none },
    ],
  },
  {
    name: "a link, a full reference and a shortcode reference stay as they are",
    text: "See https://github.com/pandoscope/skills/pull/40, pandoscope/skills#41 and sk#42.",
    refs: [
      { text: "https://github.com/pandoscope/skills/pull/40", repo: SK, n: 40, sigil: "!", rule: RULES.explicit },
      { text: "pandoscope/skills#41", repo: SK, n: 41, sigil: "#", rule: RULES.explicit },
      { text: "sk#42", repo: SK, n: 42, sigil: "#", rule: RULES.explicit },
    ],
  },
];

describe("Regressions", () => {
  for (const { name, text, earlier, refs } of CASES) {
    it(name, () => {
      assert.deepEqual(read(text, earlier), refs);
    });
  }

  it("names an order and its subject", () => {
    const env = testEnv();
    const prepared = prepare("Placed implement_build_opus_sk411_1b.");
    const [order] = readReferences(prepared, env, emptyRecord());
    assert.equal(order.kind, "order");
    assert.equal(order.name, "implement_build_opus_sk411_1b");
    assert.equal(order.subject, "pandoscope/skills#411");
  });
});

describe("RecordOfEarlierReplies", () => {
  it("holds an item an earlier reply qualified with a repository", () => {
    assert.ok(recordOf(["Merged evidence-memory#48."], testEnv(), cacheOf()).keys.has(`${EM}#48`));
  });

  it("holds an item an earlier reply named by a name near it, when the cache holds it as found", () => {
    const record = recordOf(["Then #50 in em."], testEnv(), cacheOf([`${EM}#50`]));
    assert.ok(record.keys.has(`${EM}#50`));
  });

  it("does not hold such an item that the cache lacks", () => {
    assert.ok(!recordOf(["Then #50 in em."], testEnv(), cacheOf()).keys.has(`${EM}#50`));
  });

  it("never counts a miss in the cache, however the reply named the item", () => {
    const cache = cacheOf([], [`${EM}#48`, `${EM}#50`]);
    const record = recordOf(["Merged evidence-memory#48; #50 in em."], testEnv(), cache);
    assert.deepEqual([...record.keys], []);
  });

  it("holds an order's subject", () => {
    assert.ok(recordOf(["Placed implement_build_opus_sk411_1b."], testEnv(), cacheOf()).keys.has("pandoscope/skills#411"));
  });

  it("holds an item outside the shortcode map that an earlier reply qualified (review finding 1 of sk413_4)", () => {
    const record = recordOf(["Merged other/thing#5 and https://github.com/x/y/issues/6."], testEnv(), cacheOf(["other/thing#5"]));
    assert.deepEqual([...record.keys].sort(), ["other/thing#5", "x/y#6"]);
  });

  it("never counts a guess, even when the cache holds the guessed item as found", () => {
    const record = recordOf(["Picked up sk#12. Then #77 is next."], testEnv(), cacheOf([`${SK}#77`]));
    assert.deepEqual([...record.keys], [`${SK}#12`]);
  });

  it("so one guess does not produce the next", () => {
    const earlier = ["Picked up sk#12. Then #77 is next."];
    assert.deepEqual(read("Then #77 is next.", earlier, cacheOf([`${SK}#77`])), [
      { text: "#77", repo: null, n: 77, sigil: "#", rule: RULES.none },
    ]);
  });

  it("never counts a miss in the cache outside the shortcode map", () => {
    const record = recordOf(["Merged other/thing#5."], testEnv(), cacheOf([], ["other/thing#5"]));
    assert.deepEqual([...record.keys], []);
  });
});

describe("ShortcodeMapBound", () => {
  // Texts whose explicit references reach outside the map; earlier
  // replies that do too. A token without an explicit repository must
  // still resolve inside the map, or to none.
  const TEXTS = [
    "Merged other/thing#5 and #6.",
    "See https://github.com/x/y/issues/3, then #3 and #4.",
    "x/y#9 has PRs 10, 11.",
    "unknown-repo#5 and #5 and 5.",
    "Then #5 and 6 and em 6.",
    "Merged other/thing#7. Then #7.",
    "See [other/thing notes](https://example.com/notes) and #8.",
    "Ran `other/thing 9` and #9.",
  ];
  const EARLIER = ["Merged other/thing#5, x/y#6 and https://github.com/x/y/issues/4.", "evidence-memory#6 too."];

  it("resolves no token without an explicit repository outside the shortcode map, except a guess through its third candidate", () => {
    const inMap = new Set(Object.values(MAP.repos));
    const env = testEnv();
    const cache = cacheOf(["other/thing#5", "x/y#6", "x/y#4", `${EM}#6`]);
    const record = recordOf(EARLIER, env, cache);
    for (const text of TEXTS) {
      for (const token of readReferences(prepare(text), env, record)) {
        if (token.rule === RULES.explicit || token.rule === RULES.guessEarlier || token.repo === null) continue;
        assert.ok(inMap.has(token.repo), `${JSON.stringify(text)}: ${token.kind} ${token.n} resolved to ${token.repo} by ${token.rule}`);
      }
    }
  });
});

describe("ProseCheck", () => {
  const BASE = "https://github.com";

  it("proposes the linked shortcode form for a bare number with a name near it", () => {
    const text = "Please review and merge evidence-memory#48 and #50.";
    const found = refViolations(text, MAP).map(({ token, canonical, at }) => ({ token, canonical, at }));
    assert.deepEqual(found, [
      { token: "evidence-memory#48", canonical: `[em#48](${BASE}/${EM}/issues/48)`, at: text.indexOf("evidence-memory#48") },
      { token: "#50", canonical: `[em#50](${BASE}/${EM}/issues/50)`, at: text.indexOf("#50") },
    ]);
  });

  it("proposes the pull request form for a number after a noun and a colon with no space (review finding 0 of sk413_4)", () => {
    const found = refViolations("The decision-memory PR:12 is open.", MAP).map((violation) => violation.canonical);
    assert.deepEqual(found, [`[dm!12](${BASE}/${DM}/pull/12)`]);
  });

  it("passes a bare number that names no repository", () => {
    assert.deepEqual(refViolations("fixed in #137", MAP), []);
  });

  it("passes a guessed number, through each candidate", () => {
    const record = recordOf(["Merged evidence-memory#50 and sk#50."], testEnv(), cacheOf());
    const texts = [
      "See evidence-memory#48. #50 is unrelated.",
      "Ran `pandoscope/decision-memory 12` and #13.",
      "In `decision-memory`, #12 is open.",
      "See [the decision-memory notes](https://example.com/notes) and #13.",
      "Then #50 is next.",
      "Read the dm notes. Open PRs are 12 and 13.",
    ];
    for (const text of texts) {
      const found = refViolations(text, MAP, new Set(), record, testEnv()).map((violation) => violation.token);
      assert.deepEqual(found, text.startsWith("See evidence") ? ["evidence-memory#48"] : [], JSON.stringify(text));
    }
  });

  it("proposes the pull request form for numbers after a pull request noun", () => {
    const found = refViolations("Open decision-memory PRs are 12, 34.", MAP).map((violation) => violation.canonical);
    assert.deepEqual(found, [`[dm!12](${BASE}/${DM}/pull/12)`, `[dm!34](${BASE}/${DM}/pull/34)`]);
  });

  it("reads the record of earlier replies", () => {
    const record = recordOf(["Merged evidence-memory#50."], testEnv(), cacheOf());
    const [violation] = refViolations("Then #50 is next.", MAP, new Set(), record);
    assert.equal(violation.canonical, `[em#50](${BASE}/${EM}/issues/50)`);
  });

  it("passes a bare number that takes a link's repository only as a guess, as the list does (finding 1 of review_spec-fidelity_opus_sk413_10)", () => {
    assert.deepEqual(refViolations(`Merged [em#48](${BASE}/${EM}/issues/48) and #50.`, MAP), []);
  });

  it("reads a commit in inline code as the list does (review finding 0 of sk413, finding 5 of sk413_4)", () => {
    // The commit counts not toward the span's one pull request
    // reference, so the span names sk!12 and serves as the name of #13.
    const text = "Rebased `sk!12 onto abc1234` and #13.";
    assert.deepEqual(
      read(text).map(({ text: written, rule }) => ({ written, rule })),
      [
        { written: "`sk!12 onto abc1234`", rule: RULES.explicit },
        { written: "abc1234", rule: RULES.explicit },
        { written: "#13", rule: RULES.nameNear },
      ],
    );
    const found = refViolations(text, MAP, new Set(), emptyRecord(), testEnv()).map(({ token, canonical }) => ({ token, canonical }));
    assert.deepEqual(found, [{ token: "#13", canonical: `[sk#13](${BASE}/${SK}/issues/13)` }]);
  });

  it("agrees with the list on the repository of every number that has none written", () => {
    const env = testEnv();
    const texts = [
      "Ordered pando!173. Please review and merge evidence-memory#48 and #50.",
      "decision-memory pull requests #12, #34 and #56",
      "Open decision-memory PRs are 12, 34, 56.",
      "See evidence-memory#48. #50 is unrelated.",
      "Then #7 in sk, and #8.",
      "Picked up sk#12. Then #77 is next.",
    ];
    for (const text of texts) {
      const prepared = prepare(text);
      const listed = readReferences(prepared, env, emptyRecord()).filter(
        (token) => token.rule !== RULES.explicit && ["bare", "number"].includes(token.kind),
      );
      const checked = new Map(refViolations(text, MAP).map((violation) => [violation.at, violation]));
      for (const token of listed) {
        const violation = checked.get(token.start);
        if (token.repo === null || token.rule.startsWith("guess")) {
          assert.equal(violation, undefined, `${JSON.stringify(text)}: the check flags ${token.n}, which names no repository or is a guess`);
        } else {
          assert.ok(violation?.canonical?.includes(`/${token.repo}/`), `${JSON.stringify(text)}: ${token.n} is ${token.repo} in the list, ${violation?.canonical} in the check`);
        }
      }
    }
  });
});
