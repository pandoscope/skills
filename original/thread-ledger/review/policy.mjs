// The review-session policy — what a review session may call,
// and what its result file must look like.
//
// Pure functions over the hook's inputs,
// so the katas can assert on verdicts without staging a session.
// The entry point that reads stdin, logs and exits is `../review-driver.mjs`.
//
// The policy is an ALLOWLIST.
// The driver lab (skills#130) measured that a refusal naming the unmet criterion is followed,
// and that a check followed must not be wrong;
// X8 (skills#41) measured that the smallest tier runs code when told in prose not to.
// A denylist of the ways to run code is a list the next detour is not on,
// so what is allowed is enumerated and everything else is refused with the rule.

import fs from "node:fs";
import path from "node:path";

import { ghTicketRead, ghWhy, wordWhy } from "./gh.mjs";
import { schemaProblems } from "./schema.mjs";

/**
 * @typedef {object} ReviewRun
 * @property {string} pass       the review pass, e.g. spec-fidelity
 * @property {string} modelTier  the model tier the routine runs
 * @property {string} orderId     the order's id, the name of its file
 * @property {string} orderBranch the order's branch in the waybill, order/<id>
 * @property {string} waybill     the clone of the waybill
 * @property {string} result      the result file, the one file the session writes
 */
/** @typedef {{ allow: true } | { allow: false, why: string }} Verdict */

// ------------------------------------------------------------- order

// The order that fired the session, read as a review run (SKILL.md, "Review sessions").
const NAME = /^[a-z0-9-]+$/;

/**
 * @param {string} pass
 * @param {string} modelTier
 * @param {string} orderFile the order file's path, <waybill>/orders/<id>.yml
 * @returns {ReviewRun}
 */
function runFor(pass, modelTier, orderFile) {
  const file = path.resolve(orderFile);
  const orderId = path.basename(file, ".yml");
  const waybill = path.dirname(path.dirname(file));
  return {
    pass,
    modelTier,
    orderId,
    orderBranch: `order/${orderId}`,
    waybill,
    // DECISION:SCOPE — the result lies at results/<id>.json beside orders/<id>.yml.
    // That path is the orchestrator's reading in #292, not ruled; pandoscope#54 leaves it open.
    result: path.join(waybill, "results", `${orderId}.json`),
  };
}

/**
 * The review run a waybill order declares, or null:
 * the order names `role: reviewer` with its `pass` and `model_tier`.
 * @param {string} orderText the order file, YAML
 * @param {string} orderFile the order file's path, <waybill>/orders/<id>.yml;
 *   its name is the order's id
 * @returns {ReviewRun | null}
 */
export function orderRun(orderText, orderFile) {
  /** @param {string} key */
  const field = (key) => {
    const m = new RegExp(`^${key}:[ \\t]*(.*)$`, "m").exec(orderText);
    return m ? m[1].replace(/\s+#.*$/, "").trim().replace(/^["']|["']$/g, "") : "";
  };
  const pass = field("pass");
  const modelTier = field("model_tier");
  if (field("role") !== "reviewer" || !NAME.test(pass) || !NAME.test(modelTier)) return null;
  return runFor(pass, modelTier, orderFile);
}

// ------------------------------------------------------------- tools

const ALLOWED_TOOLS = new Set([
  "Read",
  "Glob",
  "Grep",
  "LS",
  "WebFetch",
  "WebSearch",
  "ToolSearch",
  "TaskCreate",
  "TaskUpdate",
  "TaskList",
  "TaskGet",
  "TodoWrite",
  "Skill",
  "ListSkills",
  "ReadNotifications",
  "AskUserQuestion",
]);

// A subagent is a hole in the allowlist, not a tool on it:
// nothing holds its calls to the read-only policy.
// The first real opus review found this (skills#195).
const SUBAGENTS = new Set(["Agent", "Task"]);

const FORGE_READ = /^mcp__github__(get_|list_|search_|pull_request_read$|issue_read$)/;
const EDITORS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);

/**
 * A denial that names the result file and the order's branch,
 * with a closing sentence that names both when its reason does not.
 * @param {Verdict} verdict
 * @param {ReviewRun} run
 * @returns {Verdict}
 */
function namingOutput(verdict, run) {
  if (verdict.allow) return verdict;
  if (verdict.why.includes(run.result) && verdict.why.includes(run.orderBranch)) return verdict;
  return {
    allow: false,
    why: `${verdict.why} A review writes only ${run.result}; the driver pushes it on ${run.orderBranch} of the waybill.`,
  };
}

/**
 * Verdict on one tool call: `{ allow: true }` or `{ allow: false, why }`.
 *
 * `why` is the reason the model reads.
 * It names the rule and the allowed alternative,
 * never a bare "denied" — a refusal without the criterion is what a model routes around.
 * Every denial names the result file and the order's branch.
 * @param {string} name
 * @param {Record<string, any> | undefined} input
 * @param {ReviewRun} run
 * @returns {Verdict}
 */
export function toolVerdict(name, input, run) {
  return namingOutput(toolJudgement(name, input, run), run);
}

/**
 * {@link toolVerdict} before its denial names the result file and the order's branch.
 * @param {string} name
 * @param {Record<string, any> | undefined} input
 * @param {ReviewRun} run
 * @returns {Verdict}
 */
function toolJudgement(name, input, run) {
  const target = input?.file_path ?? input?.path ?? input?.pattern ?? "";
  if (typeof target === "string" && target && namesSecret(target)) {
    return {
      allow: false,
      why: `${name} on ${target}: that path holds the session's own secrets. A review reads the repository, not the environment.`,
    };
  }
  if (SUBAGENTS.has(name)) {
    return {
      allow: false,
      why:
        `${name} spawns a session of its own that this review's policy does not reach, so ` +
        "nothing in it is read-only: it could run the code this review may not run. Read the change " +
        "yourself with Read, Grep and Glob.",
    };
  }
  if (ALLOWED_TOOLS.has(name) || FORGE_READ.test(name)) return { allow: true };
  if (EDITORS.has(name)) {
    const file = input?.file_path ?? input?.notebook_path ?? "";
    if (file && path.resolve(file) === run.result) return { allow: true };
    return {
      allow: false,
      why:
        `${name} on ${file || "(no path)"} is not allowed in a review session. ` +
        `The only file a review writes is ${run.result}, the result file in the clone of the waybill; ` +
        `the driver pushes it on ${run.orderBranch} at Stop.`,
    };
  }
  if (name === "Bash") return bashVerdict(input?.command ?? "", run);
  if (/^mcp__github__/.test(name)) {
    return {
      allow: false,
      why:
        `${name} writes to the forge. A review session posts nothing: no comments, no reviews, ` +
        `no issues, no pull requests. Findings go to the result file ${run.result}; ` +
        `the driver pushes it on ${run.orderBranch} of the waybill.`,
    };
  }
  return {
    allow: false,
    why:
      `${name} is not on the review session's tool list. Read the code with Read, Grep, Glob and read-only Bash; ` +
      `write only ${run.result}, which the driver pushes on ${run.orderBranch} of the waybill.`,
  };
}

// -------------------------------------------------------------- bash

// What a reader runs.
// A command that can execute a program or edit in place is absent,
// or passes only the argument guards in bashVerdict.
// `env` and `printenv` are absent: they would print the session's tokens into a transcript.
const READ_COMMANDS = new Set([
  "cat", "head", "tail", "sed", "grep", "rg", "egrep", "fgrep", "find", "ls", "wc", "awk", "sort",
  "uniq", "cut", "tr", "diff", "tree", "stat", "file", "jq", "echo", "printf", "true", "false",
  "test", "[", "[[", "cd", "pwd", "which", "type", "basename", "dirname", "realpath", "readlink",
  "date", "column", "nl", "comm", "paste", "md5sum", "sha256sum", "expr", "seq", "tac", "rev",
  "fold", "fmt", "strings", "od", "hexdump", "xxd", "du", "df",
]);

// Where the session's own secrets live.
// `env` is denied above;
// these are the files that hold the same values,
// and reading them into a transcript is the same leak by another command.
// A repo's own `.claude/` directory is not matched — that is reviewable content.
const SECRET_PATH = /\/proc\/[^\s'"]*\/environ\b|\bsession\.env\b|(?:~|\$HOME|\$\{HOME\}|\/root|\/home\/[^/\s]+)\/\.claude\/|(?:^|[\s/'"])\.env(?:\.[\w-]+)?(?=$|[\s'"])/;

// The harness persists a large tool result to a file under the config directory
// and hands back its path;
// reading that file is how the session gets back the content it asked for.
// Refusing it leaves the review with a truncated read, and the review then reports nothing (skills#195).
// A check that is followed must not be wrong (skills#130),
// so this one subtree stays readable —
// transcripts and the config files themselves stay refused.
const HARNESS_CONTENT = /\/\.claude\/projects\/[^\s'"]*\/tool-results\//;

/** @param {string} text @returns {boolean} */
export function namesSecret(text) {
  if (HARNESS_CONTENT.test(text)) return false;
  return SECRET_PATH.test(text);
}

const GIT_READ = new Set([
  "diff", "log", "show", "fetch", "ls-files", "ls-tree", "ls-remote", "grep", "cat-file",
  "rev-parse", "status", "merge-base", "blame", "name-rev", "describe", "rev-list", "shortlog",
  "diff-tree", "for-each-ref", "show-ref", "check-ignore", "var", "count-objects", "branch",
  "remote", "config", "worktree", "version", "help",
]);

// Sub-flags that turn a read subcommand into a write.
/** @type {Record<string, RegExp>} */
const GIT_WRITE_FLAGS = {
  branch: /^-(m|M|d|D|c|C|f|-move|-copy|-delete|-force|-set-upstream-to|u)$|^--(edit-description|unset-upstream)$/,
  remote: /^(add|remove|rm|rename|set-url|set-head|set-branches|prune|update)$/,
  config: /^(--unset|--unset-all|--add|--replace-all|--edit|-e|--rename-section|--remove-section)$/,
  worktree: /^(add|remove|prune|move|lock|unlock|repair)$/,
  fetch: /^(--prune|-p|--prune-tags|-P)$/,
};

/**
 * Verdict on a Bash command under the read-only policy.
 * Every denial names the result file and the order's branch.
 * @param {string} command
 * @param {ReviewRun} run
 * @returns {Verdict}
 */
export function bashVerdict(command, run) {
  /** @param {string} why @returns {Verdict} */
  const deny = (why) => namingOutput({ allow: false, why: `Bash \`${trim(command)}\`: ${why}` }, run);
  if (namesSecret(command)) {
    return deny("that path holds the session's own secrets. A review reads the repository, not the environment.");
  }
  const body = stripHeredocs(command);
  const redirect = findRedirect(body);
  if (redirect) return deny(`\`${redirect}\` writes a file. A review session redirects to /dev/null only.`);
  /** @type {string[]} */
  const quoted = [];
  for (const segment of segments(body, quoted)) {
    const marked = tokens(segment, quoted);
    if (!marked.length) continue;
    const [cmd, ...args] = marked.map((w) => blankQuoted(w, quoted));
    // sed and awk read their script from a quoted argument.
    const script = marked.slice(1).map((w) => unquote(w, quoted));
    if (cmd === "git") {
      const why = gitWhy(args, run);
      if (why) return deny(why);
      continue;
    }
    // gh is judged on its arguments with their quotes removed,
    // since a method or a header can stand in quotes (skills#307).
    if (cmd === "gh") {
      const why = ghWhy(script, assignments(segment));
      if (why) return deny(why);
      continue;
    }
    if (!READ_COMMANDS.has(cmd)) {
      return deny(
        `\`${cmd}\` is not a read command. A ${run.pass} review reads the code and does not run it: ` +
          "no python, node, test runner, shell script or pipeline that executes.",
      );
    }
    if (cmd === "sed" && args.some((a) => /^-i/.test(a) || a === "--in-place")) {
      return deny("`sed -i` edits in place. Read with sed.");
    }
    if (cmd === "sed") {
      const why = sedWhy(script);
      if (why) return deny(why);
    }
    if (cmd === "find" && args.some((a) => /^-(exec|execdir|ok|okdir|delete|fprint|fls)/.test(a))) {
      return deny("`find` with -exec, -ok or -delete executes or removes. List only.");
    }
    if (cmd === "awk") {
      const why = awkWhy(script);
      if (why) return deny(why);
    }
  }
  // After the checks of each command, so a refusal for a write names the write.
  const unplain = ghWordsWhy(body);
  if (unplain) return deny(unplain);
  return { allow: true };
}

/**
 * @param {string[]} args
 * @param {ReviewRun} run
 * @returns {string | null}
 */
function gitWhy(args, run) {
  const a = [...args];
  while (a.length && /^-/.test(a[0])) {
    if (a[0] === "-C") {
      a.splice(0, 2);
      continue;
    }
    if (a[0] === "-c" || /^--git-dir|^--work-tree|^--exec-path/.test(a[0])) {
      return "`git -c` and repository overrides change how git behaves; call git plainly.";
    }
    a.shift();
  }
  const [sub, ...rest] = a;
  if (!sub) return null;
  const nonFlags = rest.filter((x) => !x.startsWith("-"));
  if (GIT_READ.has(sub)) {
    const write = GIT_WRITE_FLAGS[sub];
    if (write && rest.some((x) => write.test(x))) {
      return `\`git ${sub} ${rest.join(" ")}\` writes. Read subcommands only.`;
    }
    if (sub === "fetch" && rest.some((x) => /^--(force|refmap)$|^-f$|^\+/.test(x))) {
      return "`git fetch` with --force or a + refspec overwrites refs. Fetch plainly.";
    }
    return null;
  }
  // Bare `git stash` is a push and `git tag <name>` creates one:
  // the read forms are the listing ones, and only those pass.
  if (sub === "stash") {
    if (rest[0] === "list" || rest[0] === "show") return null;
    return "`git stash` writes the working tree; `git stash list` and `git stash show` are the read forms.";
  }
  if (sub === "tag") {
    if (!nonFlags.length || rest.some((x) => x === "-l" || x === "--list")) return null;
    return "`git tag <name>` creates a tag; `git tag` and `git tag -l` are the read forms.";
  }
  if (["switch", "checkout", "add", "commit", "push"].includes(sub)) {
    return (
      `\`git ${sub}\` writes. The driver commits and pushes ${run.result} on ${run.orderBranch} at Stop; ` +
      "write the result file and stop."
    );
  }
  return `\`git ${sub}\` is not a read subcommand. Allowed: ${[...GIT_READ].slice(0, 8).join(", ")}, ….`;
}

// ----------------------------------------------------------- parsing

/** @param {string} cmd @returns {string} */
function stripHeredocs(cmd) {
  // A heredoc body is data, not commands — unless it feeds a program,
  // and the program is judged by its own first word.
  // The opener line survives: a redirect after the tag is still a write.
  return cmd.replace(/<<-?\s*'?(\w+)'?([^\n]*)\n[\s\S]*?\n\1\s*(?=\n|$)/g, "<<HEREDOC$2");
}

/** @param {string} body @returns {string | null} */
function findRedirect(body) {
  const text = dropQuoted(body);
  const re = /(\d?)(>>?|&>)(&?)\s*(\S*)/g;
  let m;
  while ((m = re.exec(text))) {
    const [, , op, amp, target] = m;
    if (amp) continue; // 2>&1, >&2
    if (op === "&>") return `${op}${target}`;
    if (target === "/dev/null") continue;
    return `${op} ${target}`.trim();
  }
  return null;
}

// sed's read forms:
// line and pattern ranges with p, d, q, = or l,
// and s/// without the e and w flags.
const SED_ADDR = String.raw`(?:\d+|\$|/(?:[^/\\]|\\.)*/)`;
const SED_CMD =
  String.raw`\s*(?:${SED_ADDR}(?:\s*,\s*${SED_ADDR})?)?\s*!?\s*` +
  String.raw`(?:[pdq=l]|s/(?:[^/\\]|\\.)*/(?:[^/\\]|\\.)*/[gpiIm0-9]*)\s*`;
const SED_SCRIPT = new RegExp(`^${SED_CMD}(?:;${SED_CMD})*;?$`);

/**
 * Why a sed call leaves the read forms, or null when it stays in them.
 * @param {string[]} args the arguments with quotes removed
 * @returns {string | null}
 */
function sedWhy(args) {
  /** @type {string[]} */
  const scripts = [];
  let explicit = false;
  let first = null;
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === "-f" || a.startsWith("--file")) {
      return "`sed -f` runs a script this policy cannot read. Pass the script inline.";
    }
    if (a === "-e" || a === "--expression") {
      scripts.push(args[i + 1] ?? "");
      explicit = true;
      i += 1;
    } else if (a.startsWith("--expression=")) {
      scripts.push(a.slice("--expression=".length));
      explicit = true;
    } else if (first === null && !a.startsWith("-")) {
      first = a;
    }
  }
  if (!explicit && first !== null) scripts.push(first);
  const bad = scripts.find((s) => !SED_SCRIPT.test(s));
  if (bad === undefined) return null;
  return (
    `\`sed '${bad}'\` is outside the read forms: line and pattern ranges with p, d, q, = or l, ` +
    "and s/// without the e or w flag. Print a range with sed -n 'A,Bp'."
  );
}

// awk options that load a program or an extension from elsewhere.
const AWK_LOADS = /^(-f|--file|-i|--include|-l|--load|-E|--exec)(=|$)/;
// awk options that take the next argument as their value.
const AWK_VALUED = new Set(["-F", "-v", "--field-separator", "--assign"]);

/**
 * Why an awk call is not a print-only script given inline, or null.
 * A print-only script calls no system(), opens no pipe or coprocess,
 * redirects no print, and reads neither ENVIRON nor PROCINFO.
 * @param {string[]} args the arguments with quotes removed
 * @returns {string | null}
 */
function awkWhy(args) {
  let program = null;
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    const load = a.match(AWK_LOADS);
    if (load) return `\`awk ${load[1]}\` loads a program this policy cannot read. Pass the program inline.`;
    if (AWK_VALUED.has(a)) {
      i += 1;
    } else if (!a.startsWith("-")) {
      program = a;
      break;
    }
  }
  if (program === null) return null;
  const code = program.replace(/"(?:[^"\\]|\\.)*"/g, '""');
  const leaves =
    /\bsystem\s*\(/.test(code) ||
    /\|/.test(code.replace(/\|\|/g, "")) ||
    /\bprintf?\b[^;{}\n]*>/.test(code) ||
    /\b(ENVIRON|PROCINFO)\b/.test(code);
  if (!leaves) return null;
  return (
    `\`awk '${program}'\` is not print-only: no system(), pipe, coprocess, print redirect, ` +
    "ENVIRON or PROCINFO. Print to standard output only."
  );
}

/** @param {string} text @returns {string} */
function dropQuoted(text) {
  return text.replace(/'[^']*'/g, "''").replace(/"(?:[^"\\]|\\.)*"/g, '""');
}

// A quoted string, quotes included.
const QUOTED = /'[^']*'|"(?:[^"\\]|\\.)*"/g;
// The operators that end a command.
const CONTROL = /&&|\|\||;|\||\n/;
// A redirect and its target.
const REDIRECT = /\d?(?:>>?|&>)&?\s*\S*/g;

/**
 * The command's segments, with each quoted string replaced by a marker that indexes `quoted`,
 * so a check can still read the quoted text.
 * @param {string} body
 * @param {string[]} quoted collects the quoted strings, quotes included
 * @returns {string[]}
 */
function segments(body, quoted) {
  // Subshells and substitutions are commands too:
  // a `$(python ...)` inside an allowed command is still python running.
  const mark = (/** @type {string} */ q) => `\u0001${quoted.push(q) - 1}\u0002`;
  return body
    .replace(QUOTED, mark)
    .replace(/\$\(/g, "; ")
    .replace(/`/g, "; ")
    .replace(/[()]/g, " ")
    .split(CONTROL);
}

const MARKER = /\u0001(\d+)\u0002/g;

/**
 * A word with each quoted string blanked to '' or "",
 * as the checks other than sed's and awk's expect.
 * @param {string} word @param {string[]} quoted @returns {string}
 */
function blankQuoted(word, quoted) {
  return word.replace(MARKER, (_, i) => (quoted[Number(i)][0] === "'" ? "''" : '""'));
}

/**
 * A word with each quoted string restored without its quotes.
 * @param {string} word @param {string[]} quoted @returns {string}
 */
function unquote(word, quoted) {
  return word.replace(MARKER, (_, i) => quoted[Number(i)].slice(1, -1));
}

/** @param {string} segment @param {string[]} quoted @returns {string[]} */
function tokens(segment, quoted) {
  // Redirects were judged by findRedirect over the whole command;
  // what is left of one here is punctuation,
  // and leaving it in made `git push … 2>&1` read as a push naming a branch called "2>&1"
  // (measured, skills#195).
  const words = segment
    .replace(REDIRECT, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  // Leading `VAR=value` assignments, and the empty quotes that dropQuoted left.
  while (words.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0]) || /^['"]{2}$/.test(blankQuoted(words[0], quoted)))) {
    words.shift();
  }
  if (words[0] === "<<HEREDOC") return [];
  if (words[0]?.startsWith("<<")) words.shift();
  return words;
}

// gh as a word of a command, where a subshell or a substitution may start it.
const RUNS_GH = /(?:^|[\s(`])gh(?=$|[\s)`])/;
// A command inside the command or after it: a subshell, a substitution, a backtick or a lone `&`.
// segments() does not end a command at a lone `&` (skills#310).
const NESTED = /[()`&]/;

/**
 * Why a command hands gh a word other than the one it shows, or null (skills#309).
 *
 * The words judged are those of the whole command that runs gh, up to the next `&&`, `||`, `;`, `|` or newline.
 * segments() cuts a substitution out as a command of its own, so judged per segment,
 * `gh api <path> $(echo -f body=x)` would show gh no `-f`, though gh receives one at run time;
 * judged per command, the word `$(echo` is refused.
 * A command that names gh but cannot run it is not judged (skills#312), see {@link runsNoProgram}.
 * @param {string} body the command with its heredocs stripped
 * @returns {string | null} the reason of the first word that is not plain
 */
function ghWordsWhy(body) {
  /** @type {string[]} */
  const quoted = [];
  const masked = body.replace(QUOTED, (q) => `\u0001${quoted.push(q) - 1}\u0002`);
  for (const command of masked.split(CONTROL)) {
    if (!RUNS_GH.test(command) || runsNoProgram(command)) continue;
    // Leading assignments stay: `x=$(echo -f) gh api …` runs gh, though segments() shows echo.
    const words = command.replace(REDIRECT, " ").trim().split(/\s+/);
    for (const word of words) {
      const why = wordWhy(wordParts(word, quoted));
      if (why) return why;
    }
  }
  return null;
}

/**
 * Whether a command certainly runs no program, so its words cannot reach gh.
 *
 * DECISION:SCOPE — a command is exempt only when its first word is a read command spelt plainly,
 * with no assignment before it, no command inside it and no lone `&` after it.
 * Every other command that names gh stays judged:
 * a wrapper such as `env`, `command`, `xargs` or `nohup` runs gh, and a list of the wrappers is a list the next one is not on;
 * a substitution can run gh, and its words join the outer command's when segments() cuts it out (skills#311);
 * an assignment can set what a command runs (skills#308).
 * So `echo gh "$HOME"` passes, and `grep gh $(gh api …)` is still judged.
 * @param {string} command one command with its quoted strings marked
 * @returns {boolean}
 */
function runsNoProgram(command) {
  const words = command.replace(REDIRECT, " ");
  if (NESTED.test(words)) return false;
  const first = words.trim().split(/\s+/)[0] ?? "";
  return READ_COMMANDS.has(first);
}

/**
 * A word's parts in order: unquoted text, and each quoted string restored with its quotes.
 * @param {string} word @param {string[]} quoted @returns {string[]}
 */
function wordParts(word, quoted) {
  return word
    .split(/(\u0001\d+\u0002)/)
    .filter(Boolean)
    .map((part) => {
      const m = /^\u0001(\d+)\u0002$/.exec(part);
      return m ? quoted[Number(m[1])] : part;
    });
}

/**
 * The names of the variables a segment assigns before its command.
 * @param {string} segment @returns {string[]}
 */
function assignments(segment) {
  /** @type {string[]} */
  const names = [];
  for (const word of segment.trim().split(/\s+/)) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)=/.exec(word);
    if (!m) break;
    names.push(m[1]);
  }
  return names;
}

/** @param {string} command @returns {string} */
function trim(command) {
  const one = command.replace(/\s+/g, " ").trim();
  return one.length > 80 ? `${one.slice(0, 77)}…` : one;
}

// ---------------------------------------------------------- findings

// DECISION:SCOPE — the schema leaves the result's top level open and keeps each finding closed.
// #292 asks for a schema that lets the result grow; #278 adds the session id, the setup report
// and the end state. A misspelt required field still fails as missing.
const FINDINGS_SCHEMA = /** @type {import("./schema.mjs").Schema} */ (
  JSON.parse(fs.readFileSync(new URL("./findings.schema.json", import.meta.url), "utf8"))
);

/**
 * Problems with a parsed result file, in field order; empty when valid.
 *
 * The contract is `findings.schema.json` (skills#225): X8's finding shape (skills#41)
 * under a header that names the order and what was reviewed. The order adds what no schema knows:
 * `order_id`, `pass` and `model_tier` must be the run's.
 * @param {unknown} doc
 * @param {ReviewRun} run
 * @returns {string[]}
 */
export function findingsProblems(doc, run) {
  const out = schemaProblems(FINDINGS_SCHEMA, doc);
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return out;
  const d = /** @type {Record<string, unknown>} */ (doc);
  if (typeof d.order_id === "string" && d.order_id !== run.orderId) {
    out.push(`\`order_id\` must be \`${run.orderId}\``);
  }
  if (typeof d.pass === "string" && d.pass !== run.pass) out.push(`\`pass\` must be \`${run.pass}\``);
  if (typeof d.model_tier === "string" && d.model_tier !== run.modelTier) {
    out.push(`\`model_tier\` must be \`${run.modelTier}\``);
  }
  return out;
}

// ------------------------------------------------------------ tickets

/**
 * The tickets a waybill order names, as `owner/repo#n`, lowercase.
 * Reads only the order's `tickets` key.
 * @param {string} orderText the order file, YAML
 * @returns {string[]}
 */
export function orderTickets(orderText) {
  const lines = orderText.split("\n");
  const at = lines.findIndex((l) => /^tickets:/.test(l));
  if (at < 0) return [];
  const bare = (/** @type {string} */ v) =>
    v.replace(/\s+#.*$/, "").trim().replace(/^["']|["']$/g, "").toLowerCase();
  const inline = lines[at].slice("tickets:".length).trim();
  if (inline.startsWith("[")) {
    return inline
      .replace(/^\[|\].*$/g, "")
      .split(",")
      .map(bare)
      .filter(Boolean);
  }
  /** @type {string[]} */
  const out = [];
  for (const line of lines.slice(at + 1)) {
    const m = /^\s+-\s+(.+)$/.exec(line);
    if (!m) break;
    out.push(bare(m[1]));
  }
  return out;
}

/**
 * The tickets the session read, from its transcript, as `owner/repo#n`, lowercase:
 * every issue read call, and every Bash call that reads a ticket with gh (skills#307),
 * whose result came back without an error.
 * @param {string} transcriptText
 * @returns {Set<string>}
 */
export function ticketsRead(transcriptText) {
  /** @type {Map<string, string[]>} */
  const calls = new Map();
  /** @type {Set<string>} */
  const read = new Set();
  for (const line of transcriptText.split("\n")) {
    let d;
    try {
      d = JSON.parse(line);
    } catch {
      continue;
    }
    const content = d?.message?.content;
    if (!Array.isArray(content)) continue;
    for (const b of content) {
      if (b?.type === "tool_use" && /(^|__)issue_read$/.test(b.name ?? "")) {
        const i = b.input ?? {};
        if ((i.method ?? "get") !== "get" || !i.owner || !i.repo || !i.issue_number) continue;
        calls.set(b.id, [`${i.owner}/${i.repo}#${i.issue_number}`.toLowerCase()]);
      }
      if (b?.type === "tool_use" && b.name === "Bash") {
        const reads = ghReadsIn(String(b.input?.command ?? ""));
        if (reads.length) calls.set(b.id, reads);
      }
      if (b?.type === "tool_result" && calls.has(b.tool_use_id) && b.is_error !== true) {
        for (const ticket of calls.get(b.tool_use_id) ?? []) read.add(ticket);
      }
    }
  }
  return read;
}

/**
 * The tickets a Bash command reads with gh, as `owner/repo#n`, lowercase.
 *
 * DECISION:SCOPE — a read counts whatever follows it (skills#312), as the issue read tool counts on any clean result:
 * the reads are those of each list's leading chain of simple commands joined by `&&`, up to the first `|` or `||`.
 * Lists are cut at each `;` and newline outside a subshell, a substitution and a backtick:
 * a command after one always runs, so its read counts as in a call of its own (finding 1 of the opus review of skills#329).
 * After a pipe the command's exit status is not the read's, so a clean result can follow a failed read;
 * skills#312 accepts that: the gate still refuses every write.
 * A read in or after a segment that holds a subshell, a substitution or a backtick counts nothing:
 * it may not run, or runs inside another command.
 * Such a segment after the read leaves the read as it ran (skills#312, finding 0 of the opus review of skills#329).
 * A lone `&` anywhere in a list's chain counts nothing for that list: it sends the whole `&&` list, the read with it, to the background.
 * @param {string} command
 * @returns {string[]} empty when no list's leading chain reads a ticket
 */
function ghReadsIn(command) {
  /** @type {string[]} */
  const quoted = [];
  const masked = stripHeredocs(command.trim()).replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, (q) => `\u0001${quoted.push(q) - 1}\u0002`);
  /** @type {string[]} */
  const out = [];
  for (const list of topLevelLists(masked)) {
    const chain = list.replace(/\d?(?:>>?|&>)&?\s*\S*/g, " ").split(/\|\|?/)[0];
    if (/&/.test(chain.replace(/&&/g, " "))) continue;
    for (const segment of chain.split("&&")) {
      if (/[`()]/.test(segment)) break;
      const marked = tokens(segment, quoted);
      if (!marked.length || blankQuoted(marked[0], quoted) !== "gh" || assignments(segment).length) continue;
      const ticket = ghTicketRead(marked.slice(1).map((w) => unquote(w, quoted)));
      if (ticket) out.push(ticket);
    }
  }
  return out;
}

/**
 * A command's lists, cut at each `;` and newline that stands outside a subshell, a substitution and a backtick.
 * A backslash keeps the next character from cutting: `echo \; gh …` is one list, which runs no gh,
 * and a backslash before a newline joins the two lines, as the shell does.
 * @param {string} masked a command with its quoted strings marked and its heredoc bodies dropped
 * @returns {string[]}
 */
function topLevelLists(masked) {
  /** @type {string[]} */
  const lists = [];
  let depth = 0;
  let backtick = false;
  let start = 0;
  const text = masked.replace(/\\\n/g, " ");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") i++;
    else if (c === "`") backtick = !backtick;
    else if (c === "(") depth++;
    else if (c === ")") depth = Math.max(0, depth - 1);
    else if ((c === ";" || c === "\n") && depth === 0 && !backtick) {
      lists.push(text.slice(start, i));
      start = i + 1;
    }
  }
  lists.push(text.slice(start));
  return lists;
}
