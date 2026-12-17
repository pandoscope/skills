// The recognizers of the reference forms, in one ordered registry (skills#411).
//
// A recognizer finds the tokens of one form in a reply's text and
// decides no repository: it returns plain tokens, each with its
// position (`start`, `end`), its `kind`, and where the form carries
// them its number `n`, its `sigil` and its repository `repo`. A token
// whose repository the map holds carries it as `hint` too, the name the
// resolver gives a number near it. A new form adds one recognizer here
// and its table under the tests' `recognize/fixtures/`.
// Header contract: `../../ledger.mjs`.

const COMMENT_FRAGMENT = /^(?:issuecomment-|discussion_r|pullrequestreview-)\d+$/;

/** The kinds that name a reference; the others are names and claimed text. */
export const REFERENCE_KINDS = new Set([
  "ticket",
  "comment",
  "commit",
  "full",
  "shortcode",
  "repo-name",
  "branch",
  "order",
  "bare",
  "number",
]);

/** Every match of `re` in `text`, as `[match, start]`. */
function* matches(text, re) {
  for (const match of text.matchAll(re)) yield [match, match.index ?? 0];
}

/** `repo` with the `hint` the resolver reads, when the map holds it. */
function located(env, repo) {
  return env.vocab.repos.has(repo) ? { repo, hint: repo } : { repo };
}

/** A repository as written, in the map's spelling when the map holds it. */
function canonical(env, repo) {
  return env.vocab.byFull.get(repo.toLowerCase()) ?? repo;
}

/**
 * Inline code, claimed whole, with the tokens it holds as `inner`.
 *
 * Whether the span holds exactly one reference depends on what its
 * numbers resolve to, so the resolver counts them, not this recognizer.
 */
function code(text, env) {
  const rest = RECOGNIZERS.filter((recognizer) => recognizer.name !== "code");
  const tokens = [];
  for (const [match, start] of matches(text, /`([^`\n]+)`/g)) {
    const end = start + match[0].length;
    const inner = select(match[1], env, rest).map((token) => ({ ...token, start: token.start + start + 1, end: token.end + start + 1 }));
    tokens.push({ start, end, kind: "code", inner });
  }
  return tokens;
}

/** A link to a ticket, pull request, comment or commit; any other URL is claimed. */
function link(text, env) {
  const tokens = [];
  for (const [match, start] of matches(text, /https?:\/\/[^\s<>()[\]`]+/g)) {
    const target = match[0].replace(/[.,;:!?'"]+$/, "");
    const end = start + target.length;
    const ticket = env.ticketShape.exec(target) ?? env.prShape.exec(target);
    const commit = env.commitShape.exec(target);
    if (ticket?.groups) {
      const { repo, n, fragment } = ticket.groups;
      const kind = fragment && COMMENT_FRAGMENT.test(fragment) ? "comment" : "ticket";
      const sigil = env.prShape.test(target) ? "!" : "#";
      tokens.push({ start, end, kind, n: Number(n), sigil, ...located(env, canonical(env, repo)), url: target });
    } else if (commit?.groups) {
      tokens.push({ start, end, kind: "commit", hash: commit.groups.sha, ...located(env, canonical(env, commit.groups.repo)), url: target });
    } else {
      tokens.push({ start, end, kind: "url" });
    }
  }
  return tokens;
}

/** `owner/repo#n` or `owner/repo!n`. */
function full(text, env) {
  const tokens = [];
  for (const [match, start] of matches(text, /(?<![\w.\/-])([\w.-]+\/[\w.-]+)([#!])(\d+)\b/g)) {
    const repo = canonical(env, match[1]);
    tokens.push({ start, end: start + match[0].length, kind: "full", n: Number(match[3]), sigil: match[2], ...located(env, repo) });
  }
  return tokens;
}

/** A shortcode with a sigil, spelled as the map spells it. */
function shortcode(text, env) {
  const tokens = [];
  for (const [match, start] of matches(text, /(?<![\w\/#!.-])([A-Za-z][\w-]*)([#!])(\d+)\b/g)) {
    const repo = env.vocab.byCode.get(match[1]);
    if (!repo) continue;
    tokens.push({ start, end: start + match[0].length, kind: "shortcode", n: Number(match[3]), sigil: match[2], repo, hint: repo });
  }
  return tokens;
}

/** A repository name with a sigil, in any case. */
function repoName(text, env) {
  const tokens = [];
  for (const [match, start] of matches(text, /(?<![\w\/#!.-])([A-Za-z][\w.-]*)([#!])(\d+)\b/g)) {
    const repo = env.vocab.byName.get(match[1].toLowerCase());
    if (!repo) continue;
    tokens.push({ start, end: start + match[0].length, kind: "repo-name", n: Number(match[3]), sigil: match[2], repo, hint: repo });
  }
  return tokens;
}

/**
 * A branch `claude/«code»«n»[-«code»«n»…]-«desc»`: one token per «code»«n».
 *
 * DECISION:SCOPE — a code the map does not hold names no repository,
 * as a token without a code does.
 */
function branch(text, env) {
  const tokens = [];
  for (const [match, start] of matches(text, /(?<![\w\/.-])claude\/((?:[a-z]*\d+-)+)[A-Za-z0-9][\w.-]*/g)) {
    const at = start + "claude/".length;
    for (const [part, offset] of matches(match[1], /([a-z]*)(\d+)-/g)) {
      const repo = part[1] ? (env.vocab.branchCodes.get(part[1]) ?? null) : null;
      const end = at + offset + part[0].length - 1;
      tokens.push({ start: at + offset, end, kind: "branch", n: Number(part[2]), sigil: "#", repo, branch: match[0] });
    }
  }
  return tokens;
}

/** An order the waybill clone holds; it names its order pull request and its subject. */
function order(text, env) {
  const tokens = [];
  for (const [match, start] of matches(text, /(?<![\w\/-])[a-z][\w-]*(?:_[\w-]+)+(?![\w\/-])/g)) {
    if (!env.orders.has(match[0])) continue;
    const written = /^(.+)#(\d+)$/.exec(env.orders.get(match[0]) ?? "");
    const subject = written ? `${canonical(env, written[1])}#${written[2]}` : null;
    tokens.push({ start, end: start + match[0].length, kind: "order", name: match[0], subject });
  }
  return tokens;
}

/** A commit ID that resolves in exactly one of the session's clones. */
function commit(text, env) {
  const tokens = [];
  if (!env.commitOf) return tokens;
  for (const [match, start] of matches(text, /(?<![\w\/@.-])[0-9a-f]{7,40}(?![\w-])/g)) {
    if (!/[a-f]/.test(match[0])) continue;
    const found = env.commitOf(match[0]);
    if (!("full" in found)) continue;
    tokens.push({ start, end: start + match[0].length, kind: "commit", hash: match[0], repo: found.fullName, full: found.full });
  }
  return tokens;
}

/** A bare «#n» or «!n». */
function bare(text) {
  const tokens = [];
  for (const [match, start] of matches(text, /(?<![\w#!\/&])([#!])(\d+)\b/g)) {
    tokens.push({ start, end: start + match[0].length, kind: "bare", n: Number(match[2]), sigil: match[1] });
  }
  return tokens;
}

/** A number on its own: not part of a word, a date, a time, a version, a path or a percentage. */
const NUMBER = String.raw`(?<![\w.,:\/#!@$%-])\d+(?![\w\/%:-]|[.,]\d)`;

/**
 * The first number after a noun: as `NUMBER`, but a colon may stand
 * right before it, as in "PR:12" (skills#411). The noun before the
 * colon tells it from a time such as "12:30".
 */
const NUMBER_AFTER_NOUN = String.raw`(?<![\w.,\/#!@$%-])\d+(?![\w\/%:-]|[.,]\d)`;

/** Between two numbers of a run: a comma, "and", "or" or "&". */
const JOIN = String.raw`(?:\s*,\s*(?:and\s+|or\s+)?|\s+and\s+|\s+or\s+|\s*&\s*)`;

/**
 * Numbers without a sigil that follow one of the nouns pull request,
 * PR, ticket or issue.
 *
 * Nothing stands between noun and number but colons and the words is,
 * are, was, were, number and numbered, as the Spec of skills#411 says:
 * "PRs are 12, 34", "PR number 12", "PRs are numbered: 12". The numbers
 * are joined by commas, "and", "or" or "&". A number elsewhere in the
 * sentence counts lines or tests, as in "PR sk!12 changes 40 lines".
 */
function nounNumber(text) {
  const run = new RegExp(
    String.raw`\b(pull requests?|PRs?|tickets?|issues?)(?:\s*:|\s+(?:is|are|was|were|number|numbered)\b)*\s*(${NUMBER_AFTER_NOUN}(?:${JOIN}${NUMBER})*)`,
    "gi",
  );
  const tokens = [];
  for (const [match, start] of matches(text, run)) {
    const noun = /^p/i.test(match[1]) ? "pull" : "ticket";
    const at = start + match[0].length - match[2].length;
    for (const [number, offset] of matches(match[2], /\d+/g)) {
      tokens.push({ start: at + offset, end: at + offset + number[0].length, kind: "number", n: Number(number[0]), noun });
    }
  }
  return tokens;
}

/** A number without a sigil and without a noun. */
function number(text) {
  const tokens = [];
  for (const [match, start] of matches(text, new RegExp(NUMBER, "g"))) {
    tokens.push({ start, end: start + match[0].length, kind: "number", n: Number(match[0]), noun: null });
  }
  return tokens;
}

/** A shortcode, a repository name or an `owner/repo` of the map, on its own; a shortcode carries `shortcode`. */
function name(text, env) {
  const tokens = [];
  const word = /(?<![\w\/.#!-])([A-Za-z](?:[\w.-]*\w)?(?:\/[\w.-]*\w)?)(?![\w\/-]|[#!]\d)/g;
  for (const [match, start] of matches(text, word)) {
    const written = match[1];
    const code = written.includes("/") ? undefined : env.vocab.byCode.get(written);
    const repo = written.includes("/")
      ? env.vocab.byFull.get(written.toLowerCase())
      : (code ?? env.vocab.byName.get(written.toLowerCase()));
    if (!repo) continue;
    tokens.push({ start, end: start + written.length, kind: "name", repo, hint: repo, ...(code ? { shortcode: true } : {}) });
  }
  return tokens;
}

/**
 * The registry, earliest first: where two recognizers match overlapping
 * text, the earlier one wins.
 *
 * @type {{name: string, find: (text: string, env: object) => object[]}[]}
 */
export const RECOGNIZERS = [
  { name: "code", find: code },
  { name: "link", find: link },
  { name: "full", find: full },
  { name: "shortcode", find: shortcode },
  { name: "repo-name", find: repoName },
  { name: "branch", find: branch },
  { name: "order", find: order },
  { name: "commit", find: commit },
  { name: "bare", find: bare },
  { name: "noun-number", find: nounNumber },
  { name: "number", find: number },
  { name: "name", find: name },
];

/**
 * The tokens of `text`, each piece of text claimed by one recognizer.
 *
 * @param {string} text the text, as `prepare` returns it
 * @param {object} env what `envOf` returns
 * @param {typeof RECOGNIZERS} [registry] the recognizers to run, earliest first
 * @returns {object[]} the tokens in the order of the text; a token that
 *   overlaps one of an earlier recognizer is left out
 */
export function select(text, env, registry = RECOGNIZERS) {
  const taken = [];
  for (const recognizer of registry) {
    const found = recognizer.find(text, env).filter((token) => !taken.some((other) => token.start < other.end && other.start < token.end));
    taken.push(...found);
  }
  return taken.sort((a, b) => a.start - b.start || a.end - b.end);
}
