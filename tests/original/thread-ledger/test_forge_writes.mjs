// The ticket writes the forge records for a turn (skills#377).
//
// The ticket-write check takes the tickets the turn declared and asks
// the forge whether the session's account wrote to each since the turn
// began. `forgeWrites` does the reading over an `api` function that
// answers one `gh api` endpoint; here every answer is stubbed.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { forgeWrites } from "../../../original/thread-ledger/core.mjs";

const SINCE = "2026-12-17T10:00:00.400Z";
const BEFORE = "2026-12-16T09:00:00Z";
const DURING = "2026-12-17T10:05:00Z";
const ACCOUNT = "pando-ramet";
const OTHER = "the-principal";

/**
 * An `api` that answers from `answers`, keyed by endpoint, and fails
 * as a 404 on any endpoint it does not hold. Records every endpoint
 * asked, in order.
 */
function forge(answers) {
  const asked = [];
  const api = (endpoint) => {
    asked.push(endpoint);
    if (!Object.hasOwn(answers, endpoint)) throw new Error(`gh: Not Found (HTTP 404) ${endpoint}`);
    const answer = answers[endpoint];
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { api, asked };
}

/**
 * The answers for one ticket: the issue, then its timeline pages. The
 * issue was last updated when it was created unless `updated` says when.
 */
function ticket(ref, { created = BEFORE, updated = created, author = ACCOUNT, pages = [[]] } = {}) {
  const [, repo, n] = /^(.+)#(\d+)$/.exec(ref);
  const answers = {
    [`repos/${repo}/issues/${n}`]: {
      number: Number(n),
      created_at: created,
      updated_at: updated,
      user: { login: author },
    },
  };
  pages.forEach((page, index) => {
    answers[`repos/${repo}/issues/${n}/timeline?per_page=100&page=${index + 1}`] = page;
  });
  return answers;
}

/** A timeline item of `kind` at `at` by `actor`. */
function event(kind, at = DURING, actor = ACCOUNT, extra = {}) {
  return { event: kind, created_at: at, actor: { login: actor }, ...extra };
}

/** The answers of a forge on which the session writes as ACCOUNT. */
function signedIn(...tickets) {
  return Object.assign({ user: { login: ACCOUNT } }, ...tickets);
}

describe("ForgeWritesCreated", () => {
  it("counts a ticket the account created after the turn began", () => {
    const { api } = forge(signedIn(ticket("o/r#201", { created: DURING })));
    assert.deepEqual([...forgeWrites(["o/r#201"], SINCE, api).written], ["o/r#201"]);
  });

  it("counts every ticket a loop created, each by its own record", () => {
    const { api } = forge(
      signedIn(
        ticket("o/r#201", { created: "2026-12-17T10:05:01Z" }),
        ticket("o/r#202", { created: "2026-12-17T10:05:02Z" }),
        ticket("o/r#203", { created: "2026-12-17T10:05:03Z" }),
      ),
    );
    const { written, unverified } = forgeWrites(["o/r#201", "o/r#202", "o/r#203"], SINCE, api);
    assert.deepEqual([...written].sort(), ["o/r#201", "o/r#202", "o/r#203"]);
    assert.deepEqual(unverified, []);
  });

  it("counts a create stamped in the second the turn began", () => {
    const { api } = forge(signedIn(ticket("o/r#201", { created: "2026-12-17T10:00:00Z" })));
    assert.deepEqual([...forgeWrites(["o/r#201"], SINCE, api).written], ["o/r#201"]);
  });

  it("does not count a ticket another account created during the turn", () => {
    const { api } = forge(signedIn(ticket("o/r#201", { created: DURING, author: OTHER })));
    assert.deepEqual([...forgeWrites(["o/r#201"], SINCE, api).written], []);
  });

  it("does not count a ticket created before the turn began", () => {
    const { api } = forge(signedIn(ticket("o/r#201", { created: BEFORE })));
    assert.deepEqual([...forgeWrites(["o/r#201"], SINCE, api).written], []);
  });
});

describe("ForgeWritesCommented", () => {
  it("counts a comment by the account after the turn began", () => {
    const { api } = forge(signedIn(ticket("o/r#61", { pages: [[event("commented")]] })));
    assert.deepEqual([...forgeWrites(["o/r#61"], SINCE, api).written], ["o/r#61"]);
  });

  it("does not count a comment from before the turn", () => {
    const { api } = forge(signedIn(ticket("o/r#61", { pages: [[event("commented", BEFORE)]] })));
    assert.deepEqual([...forgeWrites(["o/r#61"], SINCE, api).written], []);
  });

  it("does not count a comment by another account during the turn", () => {
    const { api } = forge(
      signedIn(ticket("o/r#61", { pages: [[event("commented", DURING, OTHER)]] })),
    );
    assert.deepEqual([...forgeWrites(["o/r#61"], SINCE, api).written], []);
  });

  it("matches the account without regard to case", () => {
    const { api } = forge(
      signedIn(ticket("o/r#61", { pages: [[event("commented", DURING, "Pando-Ramet")]] })),
    );
    assert.deepEqual([...forgeWrites(["o/r#61"], SINCE, api).written], ["o/r#61"]);
  });

  it("finds a comment on the second page of the timeline", () => {
    const old = Array.from({ length: 100 }, () => event("commented", BEFORE));
    const { api, asked } = forge(signedIn(ticket("o/r#61", { pages: [old, [event("commented")]] })));
    assert.deepEqual([...forgeWrites(["o/r#61"], SINCE, api).written], ["o/r#61"]);
    assert.ok(asked.includes("repos/o/r/issues/61/timeline?per_page=100&page=2"));
  });
});

describe("ForgeWritesEditedOrClosed", () => {
  for (const kind of ["closed", "reopened", "renamed", "labeled"]) {
    it(`counts a ${kind} event by the account after the turn began`, () => {
      const { api } = forge(signedIn(ticket("o/r#61", { pages: [[event(kind)]] })));
      assert.deepEqual([...forgeWrites(["o/r#61"], SINCE, api).written], ["o/r#61"]);
    });

    it(`does not count a ${kind} event from before the turn`, () => {
      const { api } = forge(signedIn(ticket("o/r#61", { pages: [[event(kind, BEFORE)]] })));
      assert.deepEqual([...forgeWrites(["o/r#61"], SINCE, api).written], []);
    });
  }

  it("does not count an event of another kind", () => {
    const { api } = forge(signedIn(ticket("o/r#61", { pages: [[event("subscribed")]] })));
    assert.deepEqual([...forgeWrites(["o/r#61"], SINCE, api).written], []);
  });
});

describe("ForgeWritesReferencedByAPullRequest", () => {
  const fromPull = { source: { type: "issue", issue: { number: 440, pull_request: { url: "x" } } } };
  const fromIssue = { source: { type: "issue", issue: { number: 12 } } };

  it("counts a cross-reference from a pull request after the turn began", () => {
    const { api } = forge(
      signedIn(ticket("o/r#61", { pages: [[event("cross-referenced", DURING, ACCOUNT, fromPull)]] })),
    );
    assert.deepEqual([...forgeWrites(["o/r#61"], SINCE, api).written], ["o/r#61"]);
  });

  it("does not count a cross-reference from an issue", () => {
    const { api } = forge(
      signedIn(ticket("o/r#61", { pages: [[event("cross-referenced", DURING, ACCOUNT, fromIssue)]] })),
    );
    assert.deepEqual([...forgeWrites(["o/r#61"], SINCE, api).written], []);
  });

  it("does not count a pull request's cross-reference from before the turn", () => {
    const { api } = forge(
      signedIn(ticket("o/r#61", { pages: [[event("cross-referenced", BEFORE, ACCOUNT, fromPull)]] })),
    );
    assert.deepEqual([...forgeWrites(["o/r#61"], SINCE, api).written], []);
  });
});

describe("ForgeWritesOnlyRead", () => {
  it("does not count a ticket the forge records no write to", () => {
    const { api } = forge(signedIn(ticket("o/r#61")));
    const { written, unverified, account } = forgeWrites(["o/r#61"], SINCE, api);
    assert.deepEqual([...written], []);
    assert.deepEqual(unverified, []);
    assert.equal(account, ACCOUNT);
  });
});

describe("ForgeWritesUnanswered", () => {
  it("leaves every ticket unverified when the forge does not say who the session is", () => {
    const { api } = forge({ user: new Error("error connecting to api.github.com") });
    const result = forgeWrites(["o/r#61", "o/r#62"], SINCE, api);
    assert.deepEqual([...result.written], []);
    assert.deepEqual(result.unverified, ["o/r#61", "o/r#62"]);
    assert.match(result.error, /error connecting to api\.github\.com/);
  });

  it("leaves one ticket unverified when only its answer fails, and judges the rest", () => {
    const { api } = forge(
      signedIn(ticket("o/r#61", { pages: [[event("commented")]] }), ticket("o/r#62")),
    );
    const result = forgeWrites(["o/r#61", "o/r#62", "o/r#63"], SINCE, api);
    assert.deepEqual([...result.written], ["o/r#61"]);
    assert.deepEqual(result.unverified, ["o/r#63"]);
    assert.match(result.error, /HTTP 404/);
  });

  it("leaves a ticket unverified when its timeline does not end", () => {
    const old = Array.from({ length: 100 }, () => event("commented", BEFORE));
    const answers = signedIn(ticket("o/r#61"));
    for (let page = 1; page <= 50; page += 1) {
      answers[`repos/o/r/issues/61/timeline?per_page=100&page=${page}`] = old;
    }
    const result = forgeWrites(["o/r#61"], SINCE, forge(answers).api);
    assert.deepEqual(result.unverified, ["o/r#61"]);
  });
});

describe("ForgeWritesAnyEventByTheAccount", () => {
  // skills#444, rule 1: every timeline event by the account after the
  // turn's start counts, whatever its kind.
  const kinds = ["unlabeled", "assigned", "unassigned", "milestoned", "demilestoned", "locked", "pinned"];

  for (const kind of kinds) {
    it(`counts the account's ${kind} event after the turn began`, () => {
      const { api } = forge(signedIn(ticket("o/r#61", { pages: [[event(kind)]] })));
      assert.deepEqual([...forgeWrites(["o/r#61"], SINCE, api).written], ["o/r#61"]);
    });
  }

  it("does not count an unlabeled event from before the turn", () => {
    const { api } = forge(signedIn(ticket("o/r#61", { pages: [[event("unlabeled", BEFORE)]] })));
    assert.deepEqual([...forgeWrites(["o/r#61"], SINCE, api).written], []);
  });

  it("does not count an assigned event by another account", () => {
    const { api } = forge(
      signedIn(ticket("o/r#61", { pages: [[event("assigned", DURING, OTHER)]] })),
    );
    assert.deepEqual([...forgeWrites(["o/r#61"], SINCE, api).written], []);
  });

  it("counts an event of a kind the forge adds later", () => {
    const { api } = forge(signedIn(ticket("o/r#61", { pages: [[event("issue_type_added")]] })));
    assert.deepEqual([...forgeWrites(["o/r#61"], SINCE, api).written], ["o/r#61"]);
  });

  it("does not count the account being mentioned and subscribed by another account's comment", () => {
    const mention = [
      event("commented", DURING, OTHER),
      event("mentioned", DURING, ACCOUNT),
      event("subscribed", DURING, ACCOUNT),
    ];
    const { api } = forge(signedIn(ticket("o/r#61", { updated: DURING, pages: [mention] })));
    assert.deepEqual([...forgeWrites(["o/r#61"], SINCE, api).written], []);
  });
});

describe("ForgeWritesUpdatedAt", () => {
  // skills#444, rule 2: an `updated_at` after the turn's start counts
  // when no timeline event by another account lies after it.

  it("counts a body edit: updated during the turn, with no event", () => {
    const { api } = forge(signedIn(ticket("o/r#61", { updated: DURING })));
    assert.deepEqual([...forgeWrites(["o/r#61"], SINCE, api).written], ["o/r#61"]);
  });

  it("counts an update stamped in the second the turn began", () => {
    const { api } = forge(signedIn(ticket("o/r#61", { updated: "2026-12-17T10:00:00Z" })));
    assert.deepEqual([...forgeWrites(["o/r#61"], SINCE, api).written], ["o/r#61"]);
  });

  it("counts a body edit when another account's events all lie before the turn", () => {
    const old = [event("commented", BEFORE, OTHER), event("labeled", BEFORE, OTHER)];
    const { api } = forge(signedIn(ticket("o/r#61", { updated: DURING, pages: [old] })));
    assert.deepEqual([...forgeWrites(["o/r#61"], SINCE, api).written], ["o/r#61"]);
  });

  it("does not count an update another account's comment made", () => {
    const { api } = forge(
      signedIn(ticket("o/r#61", { updated: DURING, pages: [[event("commented", DURING, OTHER)]] })),
    );
    assert.deepEqual([...forgeWrites(["o/r#61"], SINCE, api).written], []);
  });

  it("does not count an update when another account's event is on a later timeline page", () => {
    const old = Array.from({ length: 100 }, () => event("commented", BEFORE, OTHER));
    const { api } = forge(
      signedIn(
        ticket("o/r#61", { updated: DURING, pages: [old, [event("labeled", DURING, OTHER)]] }),
      ),
    );
    assert.deepEqual([...forgeWrites(["o/r#61"], SINCE, api).written], []);
  });

  it("does not count an update when an event during the turn names no actor", () => {
    const anonymous = { event: "labeled", created_at: DURING };
    const { api } = forge(signedIn(ticket("o/r#61", { updated: DURING, pages: [[anonymous]] })));
    assert.deepEqual([...forgeWrites(["o/r#61"], SINCE, api).written], []);
  });

  it("counts the account's own event even when another account's event follows it", () => {
    const both = [event("unlabeled", DURING, ACCOUNT), event("commented", DURING, OTHER)];
    const { api } = forge(signedIn(ticket("o/r#61", { updated: DURING, pages: [both] })));
    assert.deepEqual([...forgeWrites(["o/r#61"], SINCE, api).written], ["o/r#61"]);
  });

  it("does not count an update from before the turn", () => {
    const { api } = forge(signedIn(ticket("o/r#61", { updated: BEFORE })));
    assert.deepEqual([...forgeWrites(["o/r#61"], SINCE, api).written], []);
  });
});
