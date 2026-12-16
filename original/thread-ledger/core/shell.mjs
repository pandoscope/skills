// Reading `gh api` calls out of a shell command line.
//
// A cloud session's only forge tool is `gh api`, so its ticket writes
// reach the transcript as Bash commands rather than as named tool calls.
// Pure and browser-safe.

// Words that end one command and start the next.
const SEPARATORS = new Set(["&&", "||", ";", "|", "&", "(", ")"]);

// `gh api` flags that take a value, so their value is not the endpoint.
const VALUED = new Set([
  "-X", "--method",
  "-f", "--raw-field",
  "-F", "--field",
  "-H", "--header",
  "-q", "--jq",
  "-t", "--template",
  "-p", "--preview",
  "--hostname",
  "--input",
  "--cache",
]);

// The flags that give the request a body, which makes gh send a POST
// unless a method is named.
const BODY = new Set(["-f", "--raw-field", "-F", "--field", "--input"]);

const WRITE_METHODS = new Set(["POST", "PATCH", "PUT"]);

// A ticket's own path and its comments; without a number, the create path.
const ISSUE_PATH = /^repos\/([\w.-]+)\/([\w.-]+)\/issues(?:\/(\d+)(\/comments)?)?$/;

// A `--jq` expression that prints the created ticket's bare number.
const SELECTS_NUMBER = /^\s*\.number\s*$/;

// A `--jq` expression that prints one bare number: a ticket's, or a comment's id.
const PRINTS_NUMBER = /^\s*\.(?:number|id)\s*$/;


/**
 * The issue writes a shell command makes through `gh api`.
 *
 * A call writes when gh sends it with POST, PATCH or PUT: a method
 * named with `-X`/`--method`, or else a POST because a field or
 * `--input` gives it a body. Only `repos/«owner»/«repo»/issues/«n»` and
 * its `comments` path count as writing ticket n (skills#353). A POST to
 * `repos/«owner»/«repo»/issues` creates a ticket whose number only the
 * command's output holds, so it comes back with `n: null`.
 *
 * @param {string} command a Bash tool call's command line
 * @returns {{repo: string, n: number|null}[]} one entry per write, in
 *   command order; `repo` is `owner/repo` as written
 */
export function ghApiWrites(command) {
  const writes = [];
  for (const words of commands(String(command))) {
    const call = ghApiCall(words);
    if (!call) continue;
    if (!WRITE_METHODS.has(call.method)) continue;
    const match = ISSUE_PATH.exec(call.endpoint);
    if (!match) continue;
    const repo = `${match[1]}/${match[2]}`;
    if (match[3]) {
      writes.push({ repo, n: Number(match[3]) });
    } else if (call.method === "POST") {
      writes.push({ repo, n: null });
    }
  }
  return writes;
}


/**
 * The `gh api` calls of a shell command that print one bare number,
 * in command order: each call whose `--jq` selects `.number` or `.id`.
 *
 * A create whose `--jq` selects `.number` prints the new ticket's
 * number with no link around it (skills#367). Any other such call
 * prints a number that names no ticket: a comment's id, above all
 * (skills#391).
 *
 * @param {string} command a Bash tool call's command line
 * @returns {{create: string|null}[]} one entry per call; `create` is
 *   the repository, `owner/repo` as written, of a create that prints
 *   the new ticket's number, and null for every other call
 */
export function ghApiNumbers(command) {
  const printed = [];
  for (const words of commands(String(command))) {
    const call = ghApiCall(words);
    if (!call || !PRINTS_NUMBER.test(call.jq)) continue;
    const match = ISSUE_PATH.exec(call.endpoint);
    const creates = match && !match[3] && call.method === "POST" && SELECTS_NUMBER.test(call.jq);
    printed.push({ create: creates ? `${match[1]}/${match[2]}` : null });
  }
  return printed;
}


/**
 * The method, endpoint and `--jq` expression of a `gh api` call, or
 * null when the words are not one.
 *
 * @param {string[]} words one command's words, quotes removed
 * @returns {{method: string, endpoint: string, jq: string}|null} `jq`
 *   is "" when the call names none
 */
function ghApiCall(words) {
  const at = words.findIndex((word, index) => word === "gh" && words[index + 1] === "api");
  if (at < 0) return null;
  let method = "";
  let body = false;
  let endpoint = "";
  let jq = "";
  const args = words.slice(at + 2);
  for (let index = 0; index < args.length; index += 1) {
    const word = args[index];
    const [flag, inline] = splitFlag(word);
    if (flag === "-X" || flag === "--method") {
      method = inline ?? args[index + 1] ?? "";
    }
    if (flag === "-q" || flag === "--jq") {
      jq = inline ?? args[index + 1] ?? "";
    }
    if (BODY.has(flag)) body = true;
    if (VALUED.has(flag)) {
      if (inline === undefined) index += 1;
      continue;
    }
    if (word.startsWith("-")) continue;
    if (!endpoint) endpoint = word;
  }
  if (!endpoint) return null;
  return {
    method: (method || (body ? "POST" : "GET")).toUpperCase(),
    endpoint: endpoint
      .replace(/^https?:\/\/[^/]+\//, "")
      .replace(/^\//, "")
      .replace(/[?#].*$/, ""),
    jq,
  };
}


/**
 * A flag and its value when written in one word: `--method=PATCH`,
 * `-XPATCH`. A word with no inline value returns `[word, undefined]`.
 */
function splitFlag(word) {
  if (word.startsWith("--")) {
    const eq = word.indexOf("=");
    if (eq < 0) return [word, undefined];
    return [word.slice(0, eq), word.slice(eq + 1)];
  }
  if (/^-[A-Za-z]./.test(word) && VALUED.has(word.slice(0, 2))) {
    return [word.slice(0, 2), word.slice(2)];
  }
  return [word, undefined];
}


/**
 * A command line's simple commands, each as its words with quotes
 * removed.
 *
 * Enough of the shell to find `gh api` calls and their arguments:
 * quotes, backslash escapes, the separators that chain commands, and
 * here-documents, whose bodies are text and never commands. Variables
 * and substitutions stay as written.
 *
 * @param {string} line the command line
 * @returns {string[][]}
 */
function commands(line) {
  const result = [];
  let words = [];
  let word = "";
  let inWord = false;
  let heredocs = [];
  let waitingDelimiter = false;

  const endWord = () => {
    if (!inWord) return;
    if (waitingDelimiter) {
      heredocs.push(word);
      waitingDelimiter = false;
    } else if (/^<<-?/.test(word) && !word.startsWith("<<<")) {
      const delimiter = word.replace(/^<<-?/, "");
      if (delimiter) heredocs.push(delimiter);
      else waitingDelimiter = true;
    } else if (SEPARATORS.has(word)) {
      result.push(words);
      words = [];
    } else {
      words.push(word);
    }
    word = "";
    inWord = false;
  };

  let index = 0;
  while (index < line.length) {
    const char = line[index];
    if (char === "'") {
      const close = line.indexOf("'", index + 1);
      const end = close < 0 ? line.length : close;
      word += line.slice(index + 1, end);
      inWord = true;
      index = end + 1;
      continue;
    }
    if (char === '"') {
      index += 1;
      while (index < line.length && line[index] !== '"') {
        if (line[index] === "\\" && index + 1 < line.length) index += 1;
        word += line[index];
        index += 1;
      }
      inWord = true;
      index += 1;
      continue;
    }
    if (char === "\\" && index + 1 < line.length) {
      if (line[index + 1] !== "\n") word += line[index + 1];
      inWord = inWord || line[index + 1] !== "\n";
      index += 2;
      continue;
    }
    if (char === "\n") {
      endWord();
      result.push(words);
      words = [];
      index += 1;
      // Here-document bodies follow the line that opened them.
      for (const delimiter of heredocs) {
        while (index < line.length) {
          const next = line.indexOf("\n", index);
          const stop = next < 0 ? line.length : next;
          const body = line.slice(index, stop);
          index = stop + 1;
          if (body.replace(/^\t+/, "") === delimiter) break;
        }
      }
      heredocs = [];
      continue;
    }
    if (char === " " || char === "\t") {
      endWord();
      index += 1;
      continue;
    }
    if (";&|()".includes(char)) {
      endWord();
      const pair = line.slice(index, index + 2);
      word = pair === "&&" || pair === "||" ? pair : char;
      inWord = true;
      index += word.length;
      endWord();
      continue;
    }
    word += char;
    inWord = true;
    index += 1;
  }
  endWord();
  result.push(words);
  return result.filter((command) => command.length);
}
