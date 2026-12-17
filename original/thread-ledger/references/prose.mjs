// The prose check of a reply's references (skills#99, skills#411).
//
// It reads a reply through the recognizers and the resolver the
// reference list reads it through, so the two cannot disagree on which
// item a number names. Header contract: `../ledger.mjs`.

import { forgeOf } from "../core/forge.mjs";
import { GUESSES, RULES, emptyRecord, envOf, prepare, readReferences } from "./recognize/index.mjs";

/** The kinds the check holds to the linked shortcode form; links are checked apart. */
const UNLINKED = new Set(["full", "shortcode", "repo-name", "bare", "number"]);

/** Why the check names a token of each kind whose repository the map holds. */
const WHY = {
  full: "prose uses the linked shortcode form",
  shortcode: "shortcode refs are markdown links",
  "repo-name": "prose uses the shortcode, not the repository name",
  bare: "the number takes its repository from the reply — prose uses the linked shortcode form",
  number: "the number takes its repository from the reply — prose uses the linked shortcode form",
};

/** `text` with fenced blocks and inline code as spaces, every position and line kept. */
function blankCode(text) {
  const blank = (code) => code.replace(/[^\n]/g, " ");
  return text.replace(/```[\s\S]*?```/g, blank).replace(/`[^`\n]*`/g, blank);
}

/**
 * Style violations in `prose` under the response-hygiene rules (#99).
 *
 * The style: tickets and PRs appear as shortcode refs — `XXX#n` for
 * tickets, `XXX!n` for PRs — each a markdown link to the forge page
 * its sigil implies, built by `forgeOf` from the same config that
 * defines the shortcodes. A number the resolver gives a repository is
 * held to that form; a number that names no repository, or whose
 * repository is a guess, passes (skills#411). Pure text in, plain data out; the heartbeat owns
 * blocking and the exercise.
 *
 * @param {string} prose the reply's text; code the caller blanks stays
 *   out, and every position of a violation is one of `prose`
 * @param {object} config the waybill's shortcode map
 * @param {Set<string>} [prs] `owner/repo#n` keys the ledger knows as pull requests
 * @param {{keys: Set<string>, repos: Set<string>}} [record] what earlier replies named
 * @param {object} [env] what `envOf` returns, with the readers the
 *   reference list reads with, so a commit or an order counts in the
 *   check as it counts in the list; without it none counts
 * @returns {{token: string, canonical: string|null, why: string, at: number, link: boolean}[]}
 *   each offending token, its canonical form when one is derivable, why,
 *   where it starts, and whether it is a markdown link; links first,
 *   then the rest in the order of the text
 */
export function refViolations(prose, config, prs = new Set(), record = emptyRecord(), env = envOf(config)) {
  const found = [];
  const { repos: shortcodes, url: forgeUrl } = forgeOf(config);
  const codeOf = new Map(Object.entries(shortcodes).map(([short, repo]) => [repo, short]));
  // The sigil a ref should carry: `!` when the ledger knows the number
  // as a PR, otherwise whatever was written — the hook has no API, and
  // guessing kinds it cannot verify would block on truths.
  const rightSigil = (repo, sigil, num) => (prs.has(`${repo}#${num}`) ? "!" : sigil);
  const canonical = (repo, sigil, num) => {
    const kind = rightSigil(repo, sigil, num);
    return `[${codeOf.get(repo)}${kind}${num}](${forgeUrl(kind, repo, num)})`;
  };

  // A link in code is quoted material, not prose.
  const outsideCode = blankCode(prose);
  for (const match of outsideCode.matchAll(/\[([^\]\n]*)\]\(([^()\s]+)\)/g)) {
    const [whole, label, url] = match;
    const at = match.index ?? 0;
    const ref = /^([A-Za-z][\w-]*)([#!])(\d+)$/.exec(label);
    if (!ref) {
      const long = /^([\w.-]+\/[\w.-]+)[#!](\d+)$/.exec(label);
      if (long && codeOf.has(long[1])) {
        const sigil = whole.includes("!") && !whole.includes("#") ? "!" : label.includes("!") ? "!" : "#";
        found.push({
          token: label,
          canonical: canonical(long[1], sigil, long[2]),
          why: "prose uses the shortcode, not the full repository path",
          at,
          link: true,
        });
      }
      continue;
    }
    const [, short, sigil, num] = ref;
    if (!shortcodes[short]) {
      found.push({
        token: label,
        canonical: null,
        why: `unknown shortcode — the map defines: ${Object.keys(shortcodes).join(", ")}`,
        at,
        link: true,
      });
      continue;
    }
    const wanted = rightSigil(shortcodes[short], sigil, num);
    if (wanted !== sigil) {
      found.push({
        token: label,
        canonical: canonical(shortcodes[short], wanted, num),
        why: "the ledger records this number as a pull request — the sigil is !",
        at,
        link: true,
      });
    } else if (url !== forgeUrl(sigil, shortcodes[short], num)) {
      found.push({
        token: whole,
        canonical: canonical(shortcodes[short], sigil, num),
        why: `the link does not point at the ${sigil === "!" ? "pull request" : "ticket"} the label names`,
        at,
        link: true,
      });
    }
  }

  const text = prepare(prose);
  for (const token of readReferences(prose, env, record)) {
    if (!UNLINKED.has(token.kind) || token.rule === RULES.none || GUESSES.has(token.rule)) continue;
    const written = text.slice(token.start, token.end);
    // Inline code is quoted material: its reference names an item, and its style is its own.
    if (written.startsWith("`")) continue;
    if (!codeOf.has(token.repo)) {
      found.push({
        token: written,
        canonical: null,
        why: `no shortcode maps to ${token.repo} — add one to the map or leave the ref out`,
        at: token.start,
        link: false,
      });
      continue;
    }
    found.push({ token: written, canonical: canonical(token.repo, token.sigil, token.n), why: WHY[token.kind], at: token.start, link: false });
  }
  return found;
}
