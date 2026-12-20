// Reading forge traffic and outgoing content out of a transcript.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  ATTRIBUTION_FOOTER,
  grillingInvokedAt,
  knownPrs,
  lastAssistantText,
  refViolations,
  reviewSignals,
  stripCode,
  ticketWritesIn,
} from "../../../original/thread-ledger/core.mjs";
import {
  blocklistTerms,
  scanText,
  shellRef,
} from "../../../original/thread-ledger/scan.mjs";

describe("ResponseHygiene", () => {
  const MAP = { skills: "pandoscope/skills", AET: "pandoscope/agentic-engineering-template" };

  it("a linked shortcode ref with the right URL is clean", () => {
    const prose = "Merged [skills#97](https://github.com/pandoscope/skills/issues/97) today.";
    assert.deepEqual(refViolations(prose, MAP), []);
  });

  it("an unlinked shortcode ref names its canonical form", () => {
    const [v] = refViolations("see skills#97 for details", MAP);
    assert.equal(v.token, "skills#97");
    assert.equal(v.canonical, "[skills#97](https://github.com/pandoscope/skills/issues/97)");
  });

  it("a full owner/repo ref in prose asks for the shortcode", () => {
    const [v] = refViolations("pandoscope/skills#97 landed", MAP);
    assert.equal(v.canonical, "[skills#97](https://github.com/pandoscope/skills/issues/97)");
  });

  it("a number the ledger knows as a PR corrects the sigil to !", () => {
    const prs = new Set(["pandoscope/skills#97"]);
    const [v] = refViolations(
      "see [skills#97](https://github.com/pandoscope/skills/issues/97)",
      MAP,
      prs,
    );
    assert.equal(v.canonical, "[skills!97](https://github.com/pandoscope/skills/pull/97)");
  });

  it("a PR sigil links to /pull/ or is named", () => {
    const clean = "see [skills!98](https://github.com/pandoscope/skills/pull/98)";
    assert.deepEqual(refViolations(clean, MAP), []);
    const [v] = refViolations("see [skills!98](https://github.com/pandoscope/skills/issues/98)", MAP);
    assert.equal(v.canonical, "[skills!98](https://github.com/pandoscope/skills/pull/98)");
  });

  it("an unknown shortcode is a violation with no canonical form", () => {
    const [v] = refViolations("see xyz#4", { ...MAP }, new Set());
    assert.equal(v, undefined);
    const [linked] = refViolations("see [xyz#4](https://github.com/x/y/issues/4)", MAP);
    assert.equal(linked.canonical, null);
  });

  it("a bare repo-less number is a violation", () => {
    const [v] = refViolations("fixed in #137", MAP);
    assert.equal(v.token, "#137");
    assert.equal(v.canonical, null);
  });

  it("code spans are quoted material, not prose", () => {
    const text = "run `git log pandoscope/skills#97` and\n```\nskills#97 in a fence\n```\ndone";
    assert.deepEqual(refViolations(stripCode(text), MAP), []);
  });

  it("the last assistant text supersedes earlier messages", () => {
    const lines = [
      { type: "assistant", message: { content: [{ type: "text", text: "bad skills#97" }] } },
      { type: "assistant", message: { content: [{ type: "tool_use", id: "x" }] } },
      {
        type: "assistant",
        message: {
          content: [
            { type: "text", text: "good [skills#97](https://github.com/pandoscope/skills/issues/97)" },
          ],
        },
      },
    ]
      .map((r) => JSON.stringify(r))
      .join("\n");
    assert.match(lastAssistantText(lines), /^good/);
  });

  it("knownPrs reads pr fields off events", () => {
    const events = [{ ev: "opened", thread: "t", pr: "pandoscope/skills#98" }, { ev: "progress", thread: "t" }];
    assert.deepEqual([...knownPrs(events)], ["pandoscope/skills#98"]);
  });
});

describe("ForgeIndependence", () => {
  const MAP = { skills: "pandoscope/skills" };

  it("a structured config carries the forge, so nothing here names one", () => {
    const cfg = {
      forge: "https://git.example.org",
      patterns: {
        ticket: "{base}/{repo}/-/issues/{n}",
        pr: "{base}/{repo}/-/merge_requests/{n}",
      },
      repos: MAP,
    };
    const [v] = refViolations("see skills#97", cfg);
    assert.equal(v.canonical, "[skills#97](https://git.example.org/pandoscope/skills/-/issues/97)");
    const clean = "see [skills!98](https://git.example.org/pandoscope/skills/-/merge_requests/98)";
    assert.deepEqual(refViolations(clean, cfg), []);
    const [wrong] = refViolations(
      "see [skills#97](https://github.com/pandoscope/skills/issues/97)",
      cfg,
    );
    assert.equal(wrong.canonical, "[skills#97](https://git.example.org/pandoscope/skills/-/issues/97)");
  });

  it("a flat map keeps the GitHub defaults", () => {
    assert.deepEqual(
      refViolations("see [skills#97](https://github.com/pandoscope/skills/issues/97)", MAP),
      [],
    );
  });
});

// ------------------------------------------------- outgoing-content scan

// Check 7's shared scanner (skills#46): built-in terms are the store
// URL values, user terms come |-separated from PUSH_BLOCKLIST, and
// nothing here ever returns a value — labels only.
describe("OutgoingScan", () => {
  it("builds terms from the store variables and PUSH_BLOCKLIST", () => {
    const env = {
      SESSION_MEMORY_URL: "https://x@example.test/sm.git",
      PUSH_BLOCKLIST: "hunter2|the-codename",
    };
    assert.deepEqual(
      blocklistTerms(env).map((term) => term.label),
      ["SESSION_MEMORY_URL", "PUSH_BLOCKLIST term 1", "PUSH_BLOCKLIST term 2"],
    );
  });

  it("an unset blocklist means built-in scan only, and empty terms drop", () => {
    assert.deepEqual(blocklistTerms({}), []);
    assert.deepEqual(
      blocklistTerms({ PUSH_BLOCKLIST: "|a||" }).map((term) => term.label),
      ["PUSH_BLOCKLIST term 2"],
    );
  });

  it("reports labels, never values", () => {
    const terms = blocklistTerms({ PUSH_BLOCKLIST: "hunter2" });
    const hits = scanText("the diff says hunter2 somewhere", terms);
    assert.deepEqual(hits, ["PUSH_BLOCKLIST term 1"]);
    assert.ok(!JSON.stringify(hits).includes("hunter2"));
    assert.deepEqual(scanText("a clean diff", terms), []);
  });

  it("shell references expand without printing", () => {
    assert.equal(shellRef("SESSION_MEMORY_URL"), '"$SESSION_MEMORY_URL"');
    assert.equal(
      shellRef("PUSH_BLOCKLIST term 2"),
      "\"$(printf %s \"$PUSH_BLOCKLIST\" | cut -d'|' -f2)\"",
    );
  });
});

describe("ReviewSignals", () => {
  const fetchPayload = (payload, at = "2026-08-03T15:12:00.000Z") =>
    [
      {
        type: "assistant",
        timestamp: at,
        message: {
          role: "assistant",
          content: [
            {
              type: "tool_use",
              id: "toolu_1",
              name: "mcp__github__pull_request_read",
              input: { method: "get_review_comments" },
            },
          ],
        },
      },
      {
        type: "user",
        timestamp: at,
        message: {
          role: "user",
          content: [
            {
              type: "tool_result",
              tool_use_id: "toolu_1",
              content: [{ type: "text", text: JSON.stringify(payload) }],
            },
          ],
        },
      },
    ]
      .map((line) => JSON.stringify(line))
      .join("\n");

  const fetchLines = (body, at = "2026-08-03T15:12:00.000Z") =>
    fetchPayload({ comments: [{ body }] }, at);

  const authored = (body, login) => fetchPayload({ comments: [{ body, user: { login } }] });

  it("a fetched body without the footer is a human comment", () => {
    const signals = reviewSignals(fetchLines("Rename the flag — double negative."));
    assert.deepEqual(signals, { fetched: true, human: true, anomalies: [] });
  });

  it("a body carrying the footer is Claude's own post coming back", () => {
    const signals = reviewSignals(fetchLines(`Applied.\n\n---\n${ATTRIBUTION_FOOTER}`));
    assert.deepEqual(signals, { fetched: true, human: false, anomalies: [] });
  });

  it("no comment fetch means no signal at all", () => {
    const plain = JSON.stringify({
      type: "user",
      timestamp: "2026-08-03T15:10:00.000Z",
      message: { role: "user", content: "Finish the slice." },
    });
    assert.deepEqual(reviewSignals(plain), { fetched: false, human: false, anomalies: [] });
  });

  it("activity before the boundary is another turn's business", () => {
    const early = fetchLines("Rename it.", "2026-08-03T14:00:00.000Z");
    assert.deepEqual(reviewSignals(early, "2026-08-03T15:10:00.000Z"), {
      fetched: false,
      human: false,
      anomalies: [],
    });
  });

  it("webhook activity blocks carry bodies too", () => {
    const hook = JSON.stringify({
      type: "user",
      timestamp: "2026-08-03T15:12:00.000Z",
      message: {
        role: "user",
        content:
          '<github-webhook-activity>{"comment":{"body":"Why does this loop twice?"}}</github-webhook-activity>',
      },
    });
    assert.deepEqual(reviewSignals(hook), { fetched: true, human: true, anomalies: [] });
  });

  it("a result for a tool this check never asked about is ignored", () => {
    const other = fetchLines("Rename it.").replace("pull_request_read", "list_pull_requests");
    assert.deepEqual(reviewSignals(other), { fetched: false, human: false, anomalies: [] });
  });

  it("with accounts configured, authorship beats the footer", () => {
    const bare = authored("Rename the flag.", "the-principal");
    const read = reviewSignals(bare, null, ["pando-ramet"]);
    assert.equal(read.human, true);
    assert.deepEqual(read.anomalies, []);
    const own = authored(`Applied.\n\n---\n${ATTRIBUTION_FOOTER}`, "pando-ramet");
    assert.deepEqual(reviewSignals(own, null, ["pando-ramet"]), {
      fetched: true,
      human: false,
      anomalies: [],
    });
  });

  it("a footer on a foreign account is an anomaly, loudly", () => {
    const forged = authored(`LGTM.\n\n---\n${ATTRIBUTION_FOOTER}`, "the-principal");
    const read = reviewSignals(forged, null, ["pando-ramet"]);
    assert.deepEqual(read.anomalies, [{ kind: "foreign-footer", author: "the-principal" }]);
  });

  it("an agent account posting bare is footer drift", () => {
    const bare = authored("Applied, no footer.", "pando-ramet");
    const read = reviewSignals(bare, null, ["pando-ramet"]);
    assert.deepEqual(read.anomalies, [{ kind: "footer-drift", author: "pando-ramet" }]);
    assert.equal(read.human, false);
  });

  it("without accounts, the same texts raise no anomaly", () => {
    const forged = authored(`LGTM.\n\n---\n${ATTRIBUTION_FOOTER}`, "the-principal");
    assert.deepEqual(reviewSignals(forged), { fetched: true, human: false, anomalies: [] });
  });
});

describe("TicketWrites", () => {
  /** The turn's records, parsed from its JSONL. */
  const records = (text) => text.split("\n").map((line) => JSON.parse(line));

  const write = (name, input, at = "2026-08-03T15:14:00.000Z") =>
    JSON.stringify({
      type: "assistant",
      timestamp: at,
      message: {
        role: "assistant",
        content: [{ type: "tool_use", id: "toolu_w", name, input }],
      },
    });

  it("an issue-writing call names its ticket", () => {
    const text = write("mcp__github__add_issue_comment", {
      owner: "o",
      repo: "r",
      issue_number: 61,
      body: "done",
    });
    assert.deepEqual([...ticketWritesIn(records(text))], ["o/r#61"]);
  });

  it("reading a ticket is not updating it", () => {
    const text = write("mcp__github__issue_read", { owner: "o", repo: "r", issue_number: 61 });
    assert.deepEqual([...ticketWritesIn(records(text))], []);
  });

  it("owner and repo casing folds to one ticket", () => {
    const text = write("mcp__github__issue_write", { owner: "O", repo: "R", issue_number: 61 });
    assert.deepEqual([...ticketWritesIn(records(text))], ["o/r#61"]);
  });

  const result = (toolUseId, content, at = "2026-08-03T15:14:01.000Z") =>
    JSON.stringify({
      type: "user",
      timestamp: at,
      message: {
        role: "user",
        content: [{ type: "tool_result", tool_use_id: toolUseId, content }],
      },
    });

  it("a ticket created this turn counts as written (skills#181)", () => {
    // Creation is a write. The number exists only in the tool result,
    // so the create call pairs with its result by tool_use id.
    const text = [
      write("mcp__github__issue_write", { method: "create", owner: "o", repo: "r", title: "t" }),
      result("toolu_w", '{"id":"1","url":"https://github.com/o/r/issues/180"}'),
    ].join("\n");
    assert.deepEqual([...ticketWritesIn(records(text))], ["o/r#180"]);
  });

  it("a PR body with a canonical keyword writes the ticket it names (skills#181)", () => {
    // The forge posts the reference on the ticket's timeline, so the
    // ticket heard about the turn without a comment of its own.
    const text = write("mcp__github__create_pull_request", {
      owner: "o",
      repo: "r",
      title: "t",
      head: "h",
      base: "main",
      body: "CLOSES #228.\n\nADVANCES x/y#5 too.",
    });
    assert.deepEqual([...ticketWritesIn(records(text))].sort(), ["o/r#228", "x/y#5"]);
  });

  // A cloud session's only forge tool is `gh api` (skills#353): its
  // writes reach the ticket as surely as an MCP call's.
  const shell = (command, id = "toolu_w") =>
    JSON.stringify({
      type: "assistant",
      timestamp: "2026-08-03T15:14:00.000Z",
      message: {
        role: "assistant",
        content: [{ type: "tool_use", id, name: "Bash", input: { command } }],
      },
    });

  it("a comment posted with gh api writes its ticket (skills#353)", () => {
    const text = shell("gh api repos/o/r/issues/61/comments -f body='done'");
    assert.deepEqual([...ticketWritesIn(records(text))], ["o/r#61"]);
  });

  it("an edit made with gh api writes its ticket (skills#353)", () => {
    const text = shell("gh api -X PATCH repos/o/r/issues/61 -f state=closed");
    assert.deepEqual([...ticketWritesIn(records(text))], ["o/r#61"]);
  });

  it("an edit through --method, a host flag and a leading slash still names its ticket", () => {
    const text = shell("gh api --hostname github.com --method PATCH /repos/O/R/issues/61 --input body.json");
    assert.deepEqual([...ticketWritesIn(records(text))], ["o/r#61"]);
  });

  it("a ticket created with gh api counts once its result names the number (skills#353)", () => {
    const text = [
      shell("gh api repos/o/r/issues -f title='t' -F body=@body.md --jq .html_url"),
      result("toolu_w", "https://github.com/o/r/issues/180"),
    ].join("\n");
    assert.deepEqual([...ticketWritesIn(records(text))], ["o/r#180"]);
  });

  it("a gh api write inside a longer command line still counts", () => {
    const text = shell(
      'cd /tmp && gh api repos/o/r/issues/7 --jq .title; gh api repos/o/r/issues/8/comments --field body="x" | head -1',
    );
    assert.deepEqual([...ticketWritesIn(records(text))], ["o/r#8"]);
  });

  it("a comment body from a here-document is text, not a command", () => {
    const text = shell(
      [
        "gh api repos/o/r/issues/12/comments -F body=@- <<'EOF'",
        "Don't run gh api -X PATCH repos/o/r/issues/99 -f state=closed yet.",
        "EOF",
        "gh api repos/o/r/issues/13 --jq .title",
      ].join("\n"),
    );
    assert.deepEqual([...ticketWritesIn(records(text))], ["o/r#12"]);
  });

  it("reading a ticket with gh api is not updating it", () => {
    const text = [
      shell("gh api repos/o/r/issues/61"),
      shell("gh api 'repos/o/r/issues/61/comments?per_page=100' --jq '.[].body'"),
      shell("gh api -X GET repos/o/r/issues/61/comments -f per_page=100"),
    ].join("\n");
    assert.deepEqual([...ticketWritesIn(records(text))], []);
  });

  it("a gh api write counts only on the ticket's own path and its comments", () => {
    const text = [
      shell("gh api -X POST repos/o/r/issues/61/labels -f 'labels[]=bug'"),
      shell("gh api -X POST repos/o/r/pulls/61/comments -f body=x"),
      shell("gh api -X PATCH repos/o/r/issues/comments/9001 -f body=x"),
    ].join("\n");
    assert.deepEqual([...ticketWritesIn(records(text))], []);
  });

  // The common create of a cloud session prints the bare number
  // (skills#367): its output holds no link to read the number from.
  it("a create whose --jq selects .number counts the number it prints (skills#367)", () => {
    const text = [
      shell("gh api repos/o/r/issues -f title='t' -F body=@body.md --jq .number"),
      result("toolu_w", "181"),
    ].join("\n");
    assert.deepEqual([...ticketWritesIn(records(text))], ["o/r#181"]);
  });

  it("a .number selection counts in each way gh takes the flag", () => {
    const text = [
      shell("gh api repos/o/r/issues -f title=a --jq=.number", "toolu_1"),
      result("toolu_1", "181\n"),
      shell("gh api repos/o/r/issues -f title=b -q '.number'", "toolu_2"),
      result("toolu_2", "182"),
      shell("gh api repos/o/r/issues -f title=c --jq ' .number '", "toolu_3"),
      result("toolu_3", "183"),
    ].join("\n");
    assert.deepEqual([...ticketWritesIn(records(text))].sort(), ["o/r#181", "o/r#182", "o/r#183"]);
  });

  it("two creates in one call count both tickets (skills#367)", () => {
    const text = [
      shell("gh api repos/o/r/issues -f title=A --jq .html_url; gh api repos/o/r/issues -f title=B --jq .html_url"),
      result("toolu_w", "https://github.com/o/r/issues/181\nhttps://github.com/o/r/issues/182"),
    ].join("\n");
    assert.deepEqual([...ticketWritesIn(records(text))].sort(), ["o/r#181", "o/r#182"]);
  });

  it("two bare-number creates in one call count each number for its own repository", () => {
    const text = [
      shell("gh api repos/o/r/issues -f title=A --jq .number && gh api repos/x/y/issues -f title=B --jq .number"),
      result("toolu_w", "181\n7"),
    ].join("\n");
    assert.deepEqual([...ticketWritesIn(records(text))].sort(), ["o/r#181", "x/y#7"]);
  });

  it("a number in the output that no create produced is not a write (skills#367)", () => {
    const text = [
      shell("gh api repos/o/r/issues -f title=A --jq .number && gh api repos/o/r/issues/5 --jq .comments", "toolu_1"),
      result("toolu_1", "181\n3"),
      shell("gh api repos/o/r/issues -f title=B --jq .html_url; gh api repos/o/r/issues/6 --jq .comments", "toolu_2"),
      result("toolu_2", "https://github.com/o/r/issues/182\n42"),
      shell("gh api repos/o/r/issues/9 --jq .number", "toolu_3"),
      result("toolu_3", "9"),
    ].join("\n");
    assert.deepEqual([...ticketWritesIn(records(text))].sort(), ["o/r#181", "o/r#182"]);
  });
});

describe("GrillingInvoked", () => {
  const user = (text, at) =>
    JSON.stringify({ type: "user", timestamp: at, message: { role: "user", content: text } });
  const skill = (name, at) =>
    JSON.stringify({
      type: "assistant",
      timestamp: at,
      message: {
        role: "assistant",
        content: [{ type: "tool_use", id: "t1", name: "Skill", input: { skill: name } }],
      },
    });

  it("the typed slash command counts", () => {
    const text = user(
      "<command-name>/grill-me</command-name>\n<command-args>the plan</command-args>",
      "2026-08-03T15:10:00.000Z",
    );
    assert.equal(grillingInvokedAt(text), "2026-08-03T15:10:00.000Z");
  });

  it("the Skill call counts, and the LAST invocation wins", () => {
    const text = [
      skill("grilling", "2026-08-03T15:00:00.000Z"),
      skill("grilling", "2026-08-03T16:00:00.000Z"),
    ].join("\n");
    assert.equal(grillingInvokedAt(text), "2026-08-03T16:00:00.000Z");
  });

  it("prose about grilling is not an invocation", () => {
    const text = [user("let us grill the plan later", "2026-08-03T15:10:00.000Z"), skill("tdd", "2026-08-03T15:11:00.000Z")].join("\n");
    assert.equal(grillingInvokedAt(text), null);
  });
});
