// The forge reads of the open file's sections (skills#392).
//
// Per turn, one list of the open pull requests of each repository that
// holds an open pull request of the tree, which names each one's head
// and base branch, unless the refresh listed it this turn (skills#402); and one read of the check runs of each pull request
// that could be ready for approval. Both land in the cache's `pulls`,
// so the Stop hook, which reads nothing, builds the same sections.
// Header contract: `../ledger.mjs`.

import { LedgerError } from "../core.mjs";
import { ForgeRateLimited, listedSince, recordPullList } from "./cache.mjs";

/**
 * The checks the approval gate is: the approval itself, and the
 * aggregate that waits on every job, the approval included.
 */
export const GATES = ["merge approval", "ci-ok"];

/** The conclusions of a check run that passed. */
const PASSED = ["success", "neutral", "skipped"];

/** A forge page's size; a shorter page is the last. */
const PAGE = 100;

/**
 * Whether a pull request's checks pass apart from the approval gate.
 *
 * The newest run of each check name counts, as a re-run supersedes the
 * run before it.
 *
 * DECISION:SCOPE — a head with no check run apart from the gate does
 * not pass: no check has said that it does.
 *
 * @param {{id: number, name: string, status: string, conclusion: string|null}[]} runs the head's check runs
 * @returns {"pass"|"fail"|"pending"|"none"} `pass` when every check
 *   apart from the gate completed with success, neutral or skipped;
 *   `pending` when one has not completed; `fail` when one concluded
 *   otherwise; `none` when there is none apart from the gate
 */
export function checkVerdict(runs) {
  const newest = new Map();
  for (const run of runs) {
    if (GATES.includes(run.name)) continue;
    const known = newest.get(run.name);
    if (!known || run.id > known.id) newest.set(run.name, run);
  }
  const counted = [...newest.values()];
  if (!counted.length) return "none";
  if (counted.some((run) => run.status !== "completed")) return "pending";
  return counted.every((run) => PASSED.includes(run.conclusion)) ? "pass" : "fail";
}

/**
 * The section reads of one run.
 *
 * DECISION:FALLBACK: a section read fails, or the forge answered a rate
 * limit earlier in the run.
 * Missing: a repository's open pull requests, or a pull request's check runs.
 * In their place: the branches an earlier run listed for the repository;
 * no verdict for the checks, so the pull request stays out of "Ready for
 * your approval"; after a rate limit, no further section read this run.
 * Told: a line in `failed` for each, which `ledger references` prints to stderr.
 * Test: "leaves out a pull request whose check runs it cannot read, names
 * the read on stderr, and exits 0" in test_reference_sections.mjs.
 *
 * @param {(apiPath: string) => any} read the forge reader
 * @param {{pulls: object, lists?: object}} cache the cache, whose `pulls` maps a pull
 *   request's key to `{head, base, checked, checks?}`, and whose `lists`
 *   maps a repository to when its open pull requests were listed, updated in place
 * @param {string} now the time of the reads
 * @param {string[]} failed the run's failure lines, appended to
 * @param {Date} turnStart where the turn began: a repository listed since is not asked again
 * @returns {{list: (repo: string) => void, checks: (repo: string, key: string) => void}}
 *   `checks` stamps the entry's `checksAt` with `now`, so a later caller
 *   in the same run reads its verdict without asking again (skills#435)
 */
export function readPulls(read, cache, now, failed, turnStart) {
  let limited = false;

  /** Every page of `apiPath`, or null when a read failed. */
  const pages = (apiPath, itemsOf, consequence) => {
    if (limited) return null;
    const all = [];
    for (let page = 1; ; page += 1) {
      const target = `${apiPath}${apiPath.includes("?") ? "&" : "?"}per_page=${PAGE}&page=${page}`;
      let items;
      try {
        items = itemsOf(read(target));
      } catch (error) {
        if (!(error instanceof LedgerError)) throw error;
        failed.push(`cannot read ${target} for the open file's sections, so ${consequence}: ${error.message}`);
        if (error instanceof ForgeRateLimited) {
          limited = true;
          failed.push("the forge's rate limit is reached, so this run read nothing further for the open file's sections");
        }
        return null;
      }
      all.push(...items);
      if (items.length < PAGE) return all;
    }
  };

  /** The list of a forge answer, or a LedgerError naming what came. */
  const listOf = (what) => (answer) => {
    const items = what ? answer?.[what] : answer;
    if (!Array.isArray(items)) throw new LedgerError(`the answer is not a list: ${JSON.stringify(answer).slice(0, 200)}`);
    return items;
  };

  return {
    list(repo) {
      if (listedSince(cache, repo, turnStart)) return;
      const items = pages(`repos/${repo}/pulls?state=open`, listOf(null), "the sections keep the branches an earlier run read");
      if (items) recordPullList(cache, repo, items, now);
    },
    checks(repo, key) {
      const n = key.slice(repo.length + 1);
      const entry = cache.pulls[key] ?? { head: null, base: null, checked: now };
      const runs = pages(
        `repos/${repo}/commits/refs/pull/${n}/head/check-runs`,
        listOf("check_runs"),
        `${key} stays out of "Ready for your approval"`,
      );
      cache.pulls[key] = { ...entry, checks: runs ? checkVerdict(runs) : null, checksAt: now };
    },
  };
}
