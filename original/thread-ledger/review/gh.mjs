// What a review session may run with gh, and which gh calls read a ticket (skills#307).
//
// A review session reads its tickets and the pull request through gh
// when no GitHub connector gives it the MCP read tools.
// Like the rest of the policy this is an ALLOWLIST:
// `gh issue view`, `gh pr view`, `gh pr diff`, and `gh api` with GET.
// Every other gh form is refused with the read forms named.
//
// gh parses its flags with pflag, and the parser below follows it:
// shorthand letters cluster (`-iX POST` is `-i -X POST`),
// a flag that takes a value takes the rest of its cluster or the next argument,
// and `--` ends the flags.
// A flag this parser does not know is read as one without a value,
// so an argument after it is still judged as a flag:
// an unknown flag can only make the policy refuse more, never less.

/** @typedef {{ name: string, value: string | null }} Flag */

const READ_FORMS = "`gh issue view`, `gh pr view`, `gh pr diff` and `gh api` with GET";

/** @type {Map<string, Set<string>>} */
const VIEWS = new Map([
  ["issue", new Set(["view"])],
  ["pr", new Set(["view", "diff"])],
]);

// The flags of `issue view`, `pr view` and `pr diff` that take a value.
const VIEW_SHORT = "qtR";
const VIEW_LONG = new Set(["--jq", "--template", "--repo", "--json", "--color"]);

// The flags of `gh api` that take a value.
const API_SHORT = "XfFHpqt";
const API_LONG = new Set([
  "--method", "--field", "--raw-field", "--header", "--hostname", "--input", "--jq", "--template",
  "--preview", "--cache",
]);
const API_METHOD = new Set(["-X", "--method"]);
// A request body makes gh send POST, and is the payload of every write.
const API_BODY = new Set(["-f", "-F", "--field", "--raw-field", "--input"]);
const API_HEADER = new Set(["-H", "--header"]);

/**
 * gh's flags and positional arguments, parsed as pflag parses them.
 * @param {string[]} args the arguments after the subcommand, quotes removed
 * @param {string} valuedShort the shorthand letters that take a value
 * @param {Set<string>} valuedLong the long flags that take a value
 * @returns {{ flags: Flag[], positional: string[] }} each flag as it was spelt
 *   (`-X` or `--method`) with its value, null for a flag without one;
 *   the positional arguments in order
 */
function parse(args, valuedShort, valuedLong) {
  /** @type {Flag[]} */
  const flags = [];
  /** @type {string[]} */
  const positional = [];
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === "--") {
      positional.push(...args.slice(i + 1));
      break;
    }
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      const name = eq < 0 ? a : a.slice(0, eq);
      let value = eq < 0 ? null : a.slice(eq + 1);
      if (value === null && valuedLong.has(name)) {
        value = args[i + 1] ?? "";
        i += 1;
      }
      flags.push({ name, value });
      continue;
    }
    if (a.length < 2 || !a.startsWith("-")) {
      positional.push(a);
      continue;
    }
    for (let j = 1; j < a.length; j += 1) {
      const letter = a[j];
      if (!valuedShort.includes(letter)) {
        flags.push({ name: `-${letter}`, value: null });
        continue;
      }
      let value = a.slice(j + 1).replace(/^=/, "");
      if (j === a.length - 1) {
        value = args[i + 1] ?? "";
        i += 1;
      }
      flags.push({ name: `-${letter}`, value });
      break;
    }
  }
  return { flags, positional };
}

/**
 * Why a gh call leaves the read forms, or null when it stays in them.
 * @param {string[]} args the arguments after `gh`, quotes removed
 * @param {string[]} assigned the names of the variables the command assigns before `gh`
 * @returns {string | null} the reason, naming the rule and the read forms
 */
export function ghWhy(args, assigned) {
  if (assigned.length) {
    // DECISION:SCOPE — gh behind a variable assignment is refused whatever the variable.
    // GH_PAGER, GH_BROWSER and BROWSER name a program gh runs, and GH_HOST and GH_REPO change what it reads;
    // a list of the harmless ones is a list the next variable is not on.
    return (
      `\`${assigned.join(" ")}\` is a variable assignment before gh. ` +
      "An assignment can set the program gh runs or the host it reads from; call gh plainly."
    );
  }
  const [group = "", verb = "", ...rest] = args;
  if (group === "api") return apiWhy(args.slice(1));
  if (VIEWS.get(group)?.has(verb)) return viewWhy(rest);
  const form = ["gh", group, verb.startsWith("-") ? "" : verb].filter(Boolean).join(" ");
  return `\`${form}\` is not a read form. A review reads the forge with ${READ_FORMS}, and posts nothing.`;
}

/**
 * Why an `issue view`, `pr view` or `pr diff` call leaves the read forms, or null.
 * @param {string[]} args the arguments after the verb, quotes removed
 * @returns {string | null}
 */
function viewWhy(args) {
  const { flags } = parse(args, VIEW_SHORT, VIEW_LONG);
  const web = flags.find((f) => f.name === "-w" || f.name === "--web");
  if (!web) return null;
  // DECISION:SCOPE — --web is refused although it writes nothing:
  // it starts a browser, and a review runs no program.
  return `\`${web.name}\` starts a browser, and a review runs no program. Read in the terminal: drop ${web.name}.`;
}

/**
 * Why a `gh api` call is not a GET without a body, or null.
 * @param {string[]} args the arguments after `api`, quotes removed
 * @returns {string | null}
 */
function apiWhy(args) {
  const { flags, positional } = parse(args, API_SHORT, API_LONG);
  if (positional[0] === "graphql") {
    return (
      "`gh api graphql` always sends POST, and a GraphQL query can mutate. " +
      "Read through a REST path with GET, e.g. `gh api repos/<owner>/<repo>/issues/<n>`."
    );
  }
  for (const { name, value } of flags) {
    if (API_METHOD.has(name) && value !== "GET") {
      return `\`gh api ${name} ${value}\` sends ${value}. \`gh api\` in a review is GET only: drop ${name} or pass ${name} GET.`;
    }
    if (API_BODY.has(name)) {
      return (
        `\`gh api ${name}\` gives the call a request body, which makes it a write. ` +
        "`gh api` in a review is GET only, with no -f, -F, --field, --raw-field or --input."
      );
    }
    if (API_HEADER.has(name) && /method/i.test(value ?? "")) {
      return `\`gh api ${name} '${value}'\` is a header that overrides the method. \`gh api\` in a review is GET only.`;
    }
  }
  return null;
}

// A REST path that reads one issue: the issue itself, not its comments or events.
const ISSUE_PATH = /^(?:https:\/\/api\.github\.com)?\/?repos\/([\w.-]+)\/([\w.-]+)\/issues\/(\d+)(?:\?[^/]*)?$/;
const ISSUE_URL = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/issues\/(\d+)\/?$/;
const REPO = /^(?:[\w.-]+\/)?([\w.-]+)\/([\w.-]+)$/;

/**
 * The ticket a gh call reads, or null when the call reads none or leaves the read forms.
 *
 * `gh issue view` counts when it names the repository, by a URL or by `--repo`:
 * without one, gh takes the repository from the working directory, which a transcript does not show.
 * `gh api` counts when its path is the issue itself.
 * @param {string[]} args the arguments after `gh`, quotes removed
 * @returns {string | null} the ticket as `owner/repo#n`, lowercase
 */
export function ghTicketRead(args) {
  if (ghWhy(args, [])) return null;
  const [group, verb, ...rest] = args;
  if (group === "api") {
    const m = ISSUE_PATH.exec(parse(args.slice(1), API_SHORT, API_LONG).positional[0] ?? "");
    return m ? `${m[1]}/${m[2]}#${m[3]}`.toLowerCase() : null;
  }
  if (group !== "issue" || verb !== "view") return null;
  const { flags, positional } = parse(rest, VIEW_SHORT, VIEW_LONG);
  const selector = positional[0] ?? "";
  const url = ISSUE_URL.exec(selector);
  if (url) return `${url[1]}/${url[2]}#${url[3]}`.toLowerCase();
  const n = /^#?(\d+)$/.exec(selector)?.[1];
  const repo = REPO.exec(flags.filter((f) => f.name === "-R" || f.name === "--repo").at(-1)?.value ?? "");
  if (!n || !repo) return null;
  return `${repo[1]}/${repo[2]}#${n}`.toLowerCase();
}
