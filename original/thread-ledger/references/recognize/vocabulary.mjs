// The repository vocabulary of the shortcode map (skills#411).
//
// The one place that reads the map for the recognizers: they ask this
// function for shortcodes, repository names and branch-pattern codes,
// and never read the map themselves. Header contract: `../../ledger.mjs`.

/**
 * The vocabulary the shortcode map defines.
 *
 * DECISION:SCOPE — a repository name is the last part of a repository
 * of the map. Two repositories of the map whose last parts are equal
 * give that name to neither: a name that could mean either names none.
 *
 * @param {object} config the waybill's shortcode map, flat or `{repos}`
 * @returns {{repos: Set<string>, byCode: Map<string, string>, byName: Map<string, string>, byFull: Map<string, string>, branchCodes: Map<string, string>}}
 *   every repository of the map; repository by shortcode, as the map
 *   spells it; by repository name in lower case; by `owner/repo` in
 *   lower case; and by branch-pattern code, a shortcode of lowercase
 *   letters
 */
export function vocabularyOf(config) {
  const map = config?.repos ?? config ?? {};
  const byCode = new Map(Object.entries(map).filter(([code]) => !code.startsWith("_")));
  const repos = new Set(byCode.values());
  const byFull = new Map([...repos].map((repo) => [repo.toLowerCase(), repo]));
  const byName = new Map();
  const shared = new Set();
  for (const repo of repos) {
    const name = repo.split("/").pop().toLowerCase();
    if (byName.has(name) && byName.get(name) !== repo) shared.add(name);
    byName.set(name, repo);
  }
  for (const name of shared) byName.delete(name);
  const branchCodes = new Map([...byCode].filter(([code]) => /^[a-z]+$/.test(code)));
  return { repos, byCode, byName, byFull, branchCodes };
}
