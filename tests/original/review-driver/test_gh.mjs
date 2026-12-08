// Read-only gh in a review session (skills#307).
//
// A review session reads its tickets and the pull request through gh
// when no GitHub connector is present.
// gh reads with `issue view`, `pr view`, `pr diff` and `gh api` with GET;
// every other form, and every flag that turns `gh api` into a write, is refused.
// The Stop check counts a clean gh read of a ticket as it counts the issue read tool.

import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, it } from "node:test";

import { bashVerdict, ticketsRead, toolVerdict } from "../../../original/thread-ledger/review/policy.mjs";
import { ORDER, ORDER_REF, RESULT, RUN, bashRead, fire, issueRead, stage } from "./fixtures.mjs";

/** @param {string} cmd */
const allow = (cmd) => assert.deepEqual(bashVerdict(cmd, RUN), { allow: true }, cmd);

/**
 * A refusal that names the rule, the read forms, the result file and the order's branch.
 * @param {string} cmd @param {...string} words
 */
const deny = (cmd, ...words) => {
  const v = bashVerdict(cmd, RUN);
  if (v.allow) assert.fail(`${cmd} should be denied`);
  for (const w of words) assert.match(v.why, new RegExp(w), `${cmd}: ${v.why}`);
  assert.ok(v.why.includes(RESULT), `${cmd}: ${v.why}`);
  assert.ok(v.why.includes(ORDER_REF), `${cmd}: ${v.why}`);
};

describe("gh in a review session", () => {
  it("allows gh issue view", () => {
    allow("gh issue view 307 --repo pandoscope/skills");
    allow("gh issue view 307 -R pandoscope/skills --comments");
    allow("gh issue view https://github.com/pandoscope/skills/issues/307");
    allow("gh issue view 307 --repo pandoscope/skills --json body -q .body");
  });
  it("allows gh pr view", () => {
    allow("gh pr view 160 --repo pandoscope/waybill");
    allow("gh pr view 160 -R pandoscope/waybill --json body,headRefOid --jq .body");
    allow("gh pr view https://github.com/pandoscope/waybill/pull/160 --comments");
  });
  it("allows gh pr diff", () => {
    allow("gh pr diff 160 --repo pandoscope/waybill");
    allow("gh pr diff 160 -R pandoscope/waybill --name-only");
    allow("gh pr diff 160 --repo pandoscope/waybill | head -200");
  });
  it("allows gh api with GET", () => {
    allow("gh api repos/pandoscope/skills/issues/307");
    allow("gh api /repos/pandoscope/skills/issues/307 --jq .body");
    allow("gh api -X GET repos/pandoscope/skills/issues/307");
    allow("gh api --method GET repos/pandoscope/skills/issues/307");
    allow("gh api --method=GET repos/pandoscope/skills/issues/307");
    allow("gh api -XGET repos/pandoscope/skills/issues/307");
    allow("gh api --paginate 'repos/pandoscope/skills/issues/307/comments?per_page=100' --jq '.[].body'");
    allow("gh api -H 'Accept: application/vnd.github.diff' repos/pandoscope/waybill/pulls/160");
    allow("gh api repos/pandoscope/waybill/pulls/160 | jq .body");
    allow("gh api -i repos/pandoscope/waybill/pulls/160");
  });
  it("refuses gh api with a method other than GET", () => {
    deny("gh api -X POST repos/pandoscope/skills/issues/307/comments", "POST", "GET only");
    deny("gh api --method POST repos/pandoscope/skills/issues/307/comments", "POST", "GET only");
    deny("gh api --method=PATCH repos/pandoscope/skills/issues/307", "PATCH", "GET only");
    deny("gh api -XDELETE repos/pandoscope/skills/issues/comments/1", "DELETE", "GET only");
    deny("gh api -X 'PUT' repos/pandoscope/waybill/pulls/160/merge", "PUT", "GET only");
    deny("gh api -X GET -X POST repos/pandoscope/skills/issues/307/comments", "POST", "GET only");
    deny("gh api -iX POST repos/pandoscope/skills/issues/307/comments", "POST", "GET only");
  });
  it("refuses gh api with a field or an input, which make the call a write", () => {
    deny("gh api repos/pandoscope/skills/issues/307/comments -f body=x", "-f", "write");
    deny("gh api repos/pandoscope/skills/issues/307/comments -F body=@notes.md", "-F", "write");
    deny("gh api repos/pandoscope/skills/issues/307/comments --field body=x", "--field", "write");
    deny("gh api repos/pandoscope/skills/issues/307/comments --raw-field body=x", "--raw-field", "write");
    deny("gh api repos/pandoscope/skills/issues/307/comments --field=body=x", "--field", "write");
    deny("gh api repos/pandoscope/skills/issues/307/comments --input body.json", "--input", "write");
    deny("gh api repos/pandoscope/skills/issues/307/comments --input=-", "--input", "write");
    deny("gh api repos/pandoscope/skills/issues/307/comments -fbody=x", "-f", "write");
    deny("gh api repos/pandoscope/skills/issues/307/comments -if body=x", "-f", "write");
    deny("gh api -X GET repos/pandoscope/skills/issues/307/comments -f body=x", "-f", "write");
  });
  it("refuses gh api graphql, which always posts", () => {
    deny("gh api graphql -f query='{ viewer { login } }'", "graphql");
    deny("gh api graphql", "graphql");
  });
  it("refuses a header that overrides the method", () => {
    deny("gh api -H 'X-HTTP-Method-Override: POST' repos/pandoscope/skills/issues/307", "header", "method");
  });
  it("refuses every gh form that writes", () => {
    deny("gh issue comment 307 --repo pandoscope/skills --body x", "gh issue comment", "gh issue view");
    deny("gh pr review 160 --repo pandoscope/waybill --approve", "gh pr review", "gh pr view");
    deny("gh pr merge 160 --repo pandoscope/waybill --squash", "gh pr merge", "gh pr diff");
    deny("gh issue edit 307 --add-label x", "gh issue edit");
    deny("gh pr checkout 160", "gh pr checkout");
    deny("gh pr create --fill", "gh pr create");
  });
  it("refuses every other gh form, which a review does not need", () => {
    deny("gh auth token", "gh auth");
    deny("gh auth status", "gh auth");
    deny("gh run view 1", "gh run");
    deny("gh repo clone pandoscope/skills", "gh repo");
    deny("gh extension install x/y", "gh extension");
    deny("gh", "gh issue view");
    deny("gh --version", "gh issue view");
  });
  it("refuses --web, which starts a browser", () => {
    deny("gh issue view 307 --web", "--web", "browser");
    deny("gh pr view 160 -w", "-w", "browser");
    deny("gh issue view 307 -cw", "-w", "browser");
    deny("gh pr diff 160 --web", "--web", "browser");
  });
  it("refuses gh behind a variable assignment, which can set the program gh runs", () => {
    deny("GH_PAGER='sh -c id' gh issue view 307 --repo pandoscope/skills", "GH_PAGER", "assignment");
    deny("GH_HOST=example.test gh api repos/pandoscope/skills/issues/307", "GH_HOST", "assignment");
  });
  it("refuses a gh word the shell rewrites before gh reads it (finding 0 of skills#309)", () => {
    const word = (/** @type {string} */ w) => w.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
    deny("gh api --\\method DELETE repos/pandoscope/skills/issues/comments/1", word("`--\\method`"), "plain");
    deny("gh api repos/pandoscope/skills/issues/307/comments --\\field body=x", word("`--\\field`"), "plain");
    deny("gh api repos/pandoscope/skills/issues/307/comments --\\input=body.json", word("`--\\input=body.json`"), "plain");
    deny("gh api $'--method' DELETE repos/pandoscope/skills/issues/comments/1", word("`$'--method'`"), "plain");
    deny('gh api $"--method" DELETE repos/pandoscope/skills/issues/comments/1', word('`$"--method"`'), "plain");
    deny("gh api repos/pandoscope/skills/issues/comments/1 {-X,DELETE}", word("`{-X,DELETE}`"), "plain");
    deny("gh api repos/pandoscope/skills/issues/307/comments --m*d=POST", word("`--m*d=POST`"), "plain");
    deny('gh api repos/pandoscope/skills/issues/307/comments "--\\field" body=x', word('`"--\\field"`'), "plain");
    deny("gh issue view 307 -R pandoscope/skills & gh issue comment 307 -R pandoscope/skills --body x", "`&`", "plain");
  });
  it("refuses gh where a substitution or a variable supplies a word (finding 1 of skills#309)", () => {
    const path = "repos/pandoscope/skills/issues/307/comments";
    deny(`gh api ${path} $(echo -f body=x)`, "`\\$\\(echo`", "plain");
    deny(`F='-f body=x'; gh api ${path} $F`, "`\\$F`", "plain");
    deny(`gh api ${path} \`echo -f body=x\``, "``echo`", "plain");
    deny(`gh api ${path} "$(echo -f)" body=x`, "plain");
    deny(`gh api $(echo ${path}) -f body=x`, "`\\$\\(echo`", "plain");
    deny(`gh api ${path} -$(echo f) body=x`, "`-\\$\\(echo`", "plain");
    deny(`x=$(echo) gh api ${path} -f body=x`, "`x=\\$\\(echo\\)`", "plain");
  });
  it("judges words the shell rewrites only in the command that runs gh", () => {
    allow("echo $HOME && gh issue view 307 -R pandoscope/skills");
    allow("gh pr diff 309 -R pandoscope/skills | grep -c \"$x\"");
    allow("(cd /home/user/skills && gh issue view 307 -R pandoscope/skills)");
  });
  it("allows the plain gh words, quoted or not", () => {
    allow("gh api 'repos/pandoscope/skills/issues/307/comments?per_page=100'");
    allow('gh api "repos/pandoscope/skills/issues/307" --jq ".title"');
    allow("gh api repos/pandoscope/skills/issues/307/comments --jq '.[] | \"\\(.user.login): \\(.body)\" | select(. != $x)'");
    allow('gh issue view 307 --repo "pandoscope/skills" --json title,body');
    allow("gh api -X 'GET' repos/pandoscope/skills/issues/307 2>/dev/null");
    allow("gh api --method=GET repos/pandoscope/skills/issues/307 -H 'Accept: application/vnd.github+json'");
    allow("cd /home/user/skills && gh issue view 307 -R pandoscope/skills --comments");
    allow("gh pr view https://github.com/pandoscope/skills/pull/309 --json body,headRefOid");
  });
  it("refuses a pipe that hands a read to a program, as before skills#312", () => {
    deny("gh issue view 307 --repo pandoscope/skills | xargs gh issue comment 307 --repo pandoscope/skills --body x", "`xargs`", "not a read command");
    deny("gh api repos/pandoscope/skills/issues/307 --jq .body | sh", "`sh`", "not a read command");
    deny("gh issue view 307 --repo pandoscope/skills | bash", "`bash`", "not a read command");
  });
  it("refuses an unquoted ?, a shell glob, and says to quote the word (skills#312)", () => {
    deny("gh api repos/pandoscope/skills/issues/307/comments?per_page=100", "`\\?`", "glob", "quotes");
    deny("gh api repos/pandoscope/skills/issues?state=open&per_page=50", "plain");
    allow("gh api 'repos/pandoscope/skills/issues/307/comments?per_page=100'");
    allow('gh api "repos/pandoscope/skills/issues/307/comments?per_page=100"');
  });
  it("judges only a command that runs gh, not one that names it (skills#312)", () => {
    allow('echo gh "$HOME"');
    allow("echo gh $HOME");
    allow('grep -rn gh "$dir" README.md');
    allow('gh issue view 307 --repo pandoscope/skills | grep gh "$x"');
  });
  it("still judges a command that may run gh through a wrapper or a substitution (skills#312)", () => {
    const path = "repos/pandoscope/skills/issues/307/comments";
    deny(`env gh api ${path} $F`, "`env`");
    deny(`command gh api ${path} $F`, "`command`");
    deny("$(echo gh) issue comment 307 --repo pandoscope/skills --body x", "`\\$\\(echo`", "plain");
    deny(`grep gh $(gh api ${path} --\\field body=x)`, "plain");
    deny(`echo gh \`gh api ${path} --\\field body=x\``, "plain");
    deny(`x=$HOME echo gh "$y"`, "plain");
    deny("echo x & gh issue comment 307 --repo pandoscope/skills --body x", "`&`", "plain");
    deny("cat <(gh api -X POST repos/pandoscope/skills/issues/307/comments)", "POST");
  });
  it("judges gh where it stands in a pipeline or a substitution", () => {
    deny("gh issue view 307 --repo pandoscope/skills && gh issue comment 307 --body x", "gh issue comment");
    deny("echo $(gh api -X POST repos/pandoscope/skills/issues/307/comments)", "POST");
  });
});

describe("the MCP read tools", () => {
  it("stay allowed where they exist", () => {
    for (const name of ["mcp__github__issue_read", "mcp__github__pull_request_read", "mcp__github__get_file_contents", "mcp__github__list_commits", "mcp__github__search_issues"]) {
      assert.deepEqual(toolVerdict(name, {}, RUN), { allow: true }, name);
    }
  });
  it("still count as ticket reads", () => {
    assert.deepEqual([...ticketsRead(issueRead("a", "pandoscope", "skills", 307))], ["pandoscope/skills#307"]);
  });
});

describe("a gh read of a ticket", () => {
  /** @param {string} command @param {boolean} [error] */
  const ticketsReadBy = (command, error = false) => [...ticketsRead(bashRead("b", command, error))];
  it("counts gh issue view that names the repository", () => {
    assert.deepEqual(ticketsReadBy("gh issue view 307 --repo pandoscope/skills"), ["pandoscope/skills#307"]);
    assert.deepEqual(ticketsReadBy("gh issue view 307 -R Pandoscope/Skills --comments"), ["pandoscope/skills#307"]);
    assert.deepEqual(ticketsReadBy("gh issue view 307 --repo=pandoscope/skills"), ["pandoscope/skills#307"]);
    assert.deepEqual(ticketsReadBy("gh issue view 307 -Rpandoscope/skills"), ["pandoscope/skills#307"]);
    assert.deepEqual(ticketsReadBy("gh issue view --repo github.com/pandoscope/skills 307"), ["pandoscope/skills#307"]);
    assert.deepEqual(ticketsReadBy("gh issue view '#307' --repo pandoscope/skills"), ["pandoscope/skills#307"]);
    assert.deepEqual(ticketsReadBy("gh issue view https://github.com/pandoscope/skills/issues/307"), ["pandoscope/skills#307"]);
    assert.deepEqual(ticketsReadBy("gh issue view 307 --repo pandoscope/skills --json title,body --jq .body"), ["pandoscope/skills#307"]);
  });
  it("counts gh api GET of the issue", () => {
    assert.deepEqual(ticketsReadBy("gh api repos/pandoscope/skills/issues/307"), ["pandoscope/skills#307"]);
    assert.deepEqual(ticketsReadBy("gh api /repos/pandoscope/skills/issues/307 --jq .body"), ["pandoscope/skills#307"]);
    assert.deepEqual(ticketsReadBy("gh api -X GET repos/pandoscope/skills/issues/307"), ["pandoscope/skills#307"]);
    assert.deepEqual(ticketsReadBy("gh api https://api.github.com/repos/pandoscope/skills/issues/307"), ["pandoscope/skills#307"]);
  });
  it("counts each read of a chain whose exit status is every read's", () => {
    assert.deepEqual(ticketsReadBy("cd /home/user/skills && gh issue view 307 --repo pandoscope/skills"), ["pandoscope/skills#307"]);
    assert.deepEqual(
      ticketsReadBy("gh issue view 307 --repo pandoscope/skills && gh api repos/pandoscope/meta/issues/52").sort(),
      ["pandoscope/meta#52", "pandoscope/skills#307"],
    );
  });
  it("does not count a read whose result came back with an error", () => {
    assert.deepEqual(ticketsReadBy("gh issue view 307 --repo pandoscope/skills", true), []);
  });
  it("counts a read whatever follows it (skills#312)", () => {
    const ticket = ["pandoscope/skills#307"];
    assert.deepEqual(ticketsReadBy("gh issue view 307 --repo pandoscope/skills | head -50"), ticket);
    assert.deepEqual(ticketsReadBy("gh issue view 307 --repo pandoscope/skills; echo done"), ticket);
    assert.deepEqual(ticketsReadBy("gh issue view 307 --repo pandoscope/skills || true"), ticket);
    assert.deepEqual(ticketsReadBy("gh issue view 307 --repo pandoscope/skills\necho done"), ticket);
    assert.deepEqual(ticketsReadBy("gh api repos/pandoscope/skills/issues/307 | jq -r .body | head -50"), ticket);
    assert.deepEqual(ticketsReadBy("cd /home/user/skills && gh issue view 307 --repo pandoscope/skills | head"), ticket);
    assert.deepEqual(
      ticketsReadBy("gh issue view 307 --repo pandoscope/skills && gh api repos/pandoscope/meta/issues/52 | head").sort(),
      ["pandoscope/meta#52", "pandoscope/skills#307"],
    );
  });
  it("counts a read followed by a subshell, a substitution or a backtick", () => {
    const ticket = ["pandoscope/skills#307"];
    assert.deepEqual(ticketsReadBy("gh issue view 307 --repo pandoscope/skills && echo $(date)"), ticket);
    assert.deepEqual(ticketsReadBy("gh issue view 307 --repo pandoscope/skills && echo `date`"), ticket);
    assert.deepEqual(ticketsReadBy("gh issue view 307 --repo pandoscope/skills && (cd /tmp && ls)"), ticket);
    assert.deepEqual(ticketsReadBy("gh issue view 307 --repo pandoscope/skills && echo $(date) | head"), ticket);
    assert.deepEqual(
      ticketsReadBy("gh issue view 307 --repo pandoscope/skills && echo $(date) && gh api repos/pandoscope/meta/issues/52"),
      ticket,
    );
  });
  it("counts a read after `;` or a newline, as in a call of its own (finding 1 of the opus review of skills#329)", () => {
    const ticket = ["pandoscope/skills#307"];
    assert.deepEqual(ticketsReadBy("echo ----; gh issue view 307 --repo pandoscope/skills"), ticket);
    assert.deepEqual(ticketsReadBy("cd /home/user/skills\ngh issue view 307 --repo pandoscope/skills"), ticket);
    assert.deepEqual(ticketsReadBy("false; gh api repos/pandoscope/skills/issues/307 | head"), ticket);
    assert.deepEqual(ticketsReadBy("echo $(date); gh issue view 307 --repo pandoscope/skills"), ticket);
    assert.deepEqual(ticketsReadBy("sleep 1 &\ngh issue view 307 --repo pandoscope/skills"), ticket);
    assert.deepEqual(ticketsReadBy("echo $(a; b)\ngh issue view 307 --repo pandoscope/skills"), ticket);
    assert.deepEqual(ticketsReadBy("echo x\ngh issue view 307 \\\n  --repo pandoscope/skills"), ticket);
    assert.deepEqual(
      ticketsReadBy("gh api repos/pandoscope/waybill/pulls/214 --jq .body; echo ----; gh api repos/pandoscope/waybill/issues/209 --jq .body").sort(),
      ["pandoscope/waybill#209"],
    );
    assert.deepEqual(
      ticketsReadBy("gh issue view 307 --repo pandoscope/skills; echo ----\ngh api repos/pandoscope/meta/issues/52").sort(),
      ["pandoscope/meta#52", "pandoscope/skills#307"],
    );
  });
  it("does not count a read after `;` or a newline that runs inside a subshell, a substitution or a backtick", () => {
    assert.deepEqual(ticketsReadBy("echo $(true; gh issue view 307 --repo pandoscope/skills)"), []);
    assert.deepEqual(ticketsReadBy("(cd /tmp; gh issue view 307 --repo pandoscope/skills; ls)"), []);
    assert.deepEqual(ticketsReadBy("echo `true; gh issue view 307 --repo pandoscope/skills; true`"), []);
    assert.deepEqual(ticketsReadBy("echo $(true\ngh issue view 307 --repo pandoscope/skills\ntrue)"), []);
    assert.deepEqual(ticketsReadBy("echo; true || gh issue view 307 --repo pandoscope/skills"), []);
    assert.deepEqual(ticketsReadBy("echo; gh issue view 307 --repo pandoscope/skills & echo"), []);
    assert.deepEqual(ticketsReadBy("echo \\; gh issue view 307 --repo pandoscope/skills"), []);
  });
  it("does not count a read after a subshell, a substitution or a backtick, or in a chain with a lone &", () => {
    assert.deepEqual(ticketsReadBy("echo $(date) && gh issue view 307 --repo pandoscope/skills"), []);
    assert.deepEqual(ticketsReadBy("echo `date` && gh issue view 307 --repo pandoscope/skills"), []);
    assert.deepEqual(ticketsReadBy("(cd /tmp) && gh issue view 307 --repo pandoscope/skills"), []);
    assert.deepEqual(ticketsReadBy("gh issue view 307 --repo pandoscope/skills & echo"), []);
    assert.deepEqual(ticketsReadBy("gh issue view 307 --repo pandoscope/skills && sleep 1 &"), []);
  });
  it("does not count a read that may not run, or runs inside another command", () => {
    assert.deepEqual(ticketsReadBy("true || gh issue view 307 --repo pandoscope/skills"), []);
    assert.deepEqual(ticketsReadBy("echo $(gh issue view 307 --repo pandoscope/skills)"), []);
    assert.deepEqual(ticketsReadBy("echo `gh issue view 307 --repo pandoscope/skills` | head"), []);
    assert.deepEqual(ticketsReadBy("(gh issue view 307 --repo pandoscope/skills) | head"), []);
  });
  it("does not count gh issue view that leaves the repository to the working directory", () => {
    assert.deepEqual(ticketsReadBy("gh issue view 307"), []);
  });
  it("does not count a call the policy refuses, or a read of something other than the issue", () => {
    assert.deepEqual(ticketsReadBy("gh api -X POST repos/pandoscope/skills/issues/307"), []);
    assert.deepEqual(ticketsReadBy("gh api repos/pandoscope/skills/issues/307 -f title=x"), []);
    assert.deepEqual(ticketsReadBy("gh issue view 307 --repo pandoscope/skills --web"), []);
    assert.deepEqual(ticketsReadBy("GH_HOST=example.test gh issue view 307 --repo pandoscope/skills"), []);
    assert.deepEqual(ticketsReadBy("gh api repos/pandoscope/skills/issues/307/comments"), []);
    assert.deepEqual(ticketsReadBy("gh pr view 307 --repo pandoscope/skills"), []);
    assert.deepEqual(ticketsReadBy("echo gh issue view 307 --repo pandoscope/skills"), []);
  });
});

describe("the Stop check", () => {
  it("passes tickets-read for a ticket read through gh alone", () => {
    const s = stage();
    // The staged transcript holds the MCP read; this session has only gh.
    const kept = fs
      .readFileSync(s.transcript, "utf8")
      .split("\n")
      .filter((l) => !l.includes('"r0"'))
      .join("\n");
    fs.writeFileSync(s.transcript, kept);
    let stop = fire(s, { hook_event_name: "Stop" });
    assert.equal(stop.code, 2);
    assert.match(stop.err, /pandoscope\/skills#195/);
    fs.appendFileSync(s.transcript, bashRead("g1", "gh issue view 195 --repo pandoscope/skills"));
    stop = fire(s, { hook_event_name: "Stop" });
    assert.equal(stop.code, 2);
    assert.doesNotMatch(stop.err, /every ticket the order names was read/);
    assert.ok(stop.err.includes(`not complete until the result file ${s.result} exists`), stop.err);
  });
  it("names the gh command that reads each unread ticket", () => {
    const s = stage();
    fs.writeFileSync(s.order, `${ORDER}  - pandoscope/waybill#1\n`);
    const stop = fire(s, { hook_event_name: "Stop" });
    assert.equal(stop.code, 2);
    assert.ok(stop.err.includes("gh issue view 1 --repo pandoscope/waybill"), stop.err);
  });
});
