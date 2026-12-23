// The list pages of a cold run (skills#459).
//
// A run whose session has no stored part of the reference cache knows
// no title. One request per reference took over a minute for a long
// session, so such a run reads each repository's items in list pages of
// 100, newest first, and only as many pages as reach the oldest
// reference it needs. Header contract: `../ledger.mjs`.

import { LedgerError } from "../core.mjs";
import { ForgeNotFound } from "./cache.mjs";

/** A forge page's size; a shorter page is the last. */
const PAGE = 100;

/**
 * One list of a repository, newest first, read page by page as it is asked.
 *
 * @param {(apiPath: string) => any} read the forge reader
 * @param {string} apiPath the list's path without a query
 * @returns {{byNumber: (n: number) => object|null, find: (match: (item: object) => boolean) => object|null}}
 *   `byNumber` reads on until the list holds item `n` or has passed it;
 *   `find` returns the newest item that matches, and reads on until one
 *   does or the list ends; both return null for an item the list does
 *   not hold, and throw as `read` does
 */
function pagedList(read, apiPath) {
  const items = new Map();
  let page = 0;
  let lowest = Infinity;
  let ended = false;
  const readPage = () => {
    page += 1;
    const target = `${apiPath}?state=all&sort=created&direction=desc&per_page=${PAGE}&page=${page}`;
    const answer = read(target);
    if (!Array.isArray(answer)) throw new LedgerError(`the forge's answer for ${target} is not a list: ${JSON.stringify(answer).slice(0, 200)}`);
    for (const item of answer) {
      items.set(item.number, item);
      lowest = Math.min(lowest, item.number);
    }
    ended = answer.length < PAGE;
  };
  return {
    byNumber(n) {
      while (!items.has(n) && !ended && lowest > n) readPage();
      return items.get(n) ?? null;
    },
    find(match) {
      let found = [...items.values()].find(match);
      while (!found && !ended) {
        readPage();
        found = [...items.values()].find(match);
      }
      return found ?? null;
    },
  };
}

/**
 * The lists of one cold run, each page read at most once.
 *
 * DECISION:SCOPE — the lists hold what the forge answered for this run
 * only. The cache takes from them the references the session needs, so
 * a cold run caches, and shows, what a run with single reads would.
 *
 * DECISION:FALLBACK: the forge answers a repository's list as not found.
 * Missing: the list, as in a repository the session cannot read or one
 * whose tickets are turned off.
 * In its place: a request of its own for each reference there, as in a
 * run that is not cold; the list is not asked again.
 * Told: a line in `failed`, which `ledger references` prints to stderr.
 * Test: "reads each reference on its own where the forge refuses a
 * repository's list as not found" in test_reference_session_cache.mjs.
 *
 * @param {(apiPath: string) => any} read the forge reader
 * @returns {{
 *   issue: (repo: string, n: number) => object|null,
 *   pull: (repo: string, n: number) => object|null,
 *   pullFrom: (repo: string, head: string) => object|null|undefined,
 *   failed: string[],
 * }} `issue` an item of the issues endpoint, a pull request included;
 *   `pull` one of the pulls endpoint, which names the head branch; both
 *   null for an item the list does not hold; `pullFrom` the newest pull
 *   request from a head branch, null when the repository has none, and
 *   undefined when its list cannot be read; `failed` a line for each
 *   list the forge answered as not found
 */
export function coldLists(read) {
  const lists = new Map();
  const failed = [];

  /** What `ask` finds in a list, or undefined when the list cannot be read. */
  const from = (repo, kind, ask) => {
    const apiPath = `repos/${repo}/${kind}`;
    if (!lists.has(apiPath)) lists.set(apiPath, pagedList(read, apiPath));
    const list = lists.get(apiPath);
    if (!list) return undefined;
    try {
      return ask(list);
    } catch (error) {
      if (!(error instanceof ForgeNotFound)) throw error;
      lists.set(apiPath, null);
      failed.push(`cannot read the ${kind} list of ${repo}, so each reference there is read on its own: ${error.message}`);
      return undefined;
    }
  };

  return {
    issue: (repo, n) => from(repo, "issues", (list) => list.byNumber(n)) ?? null,
    pull: (repo, n) => from(repo, "pulls", (list) => list.byNumber(n)) ?? null,
    pullFrom: (repo, head) => from(repo, "pulls", (list) => list.find((item) => item.head?.ref === head)),
    failed,
  };
}
