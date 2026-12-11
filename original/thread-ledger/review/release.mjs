// The blocked result of a review that the loop guard released (skills#297, decision 165 part 2).
//
// The loop guard releases a review whose completion check stayed unmet.
// When the reviewer left no valid result,
// the driver pushes the result file on the order's branch with the state `blocked`:
// the session start's fields, the check that stayed unmet, the calls the policy denied,
// the tickets the policy counted as read, the discoveries, and what the reviewer wrote.
// The entry point that decides on a release and pushes the file is `../review-driver.mjs`.

/** @typedef {import("../order/start.mjs").StartRecord} StartRecord */
/** A call the policy denied, as the driver's log records it. @typedef {{ at: string | null, tool: string | null, arg: string | null, why: string | null }} Denial */
/** The check that stayed unmet, with its evidence. @typedef {{ check: string, detail: string }} Unmet */
/**
 * What the driver found at the release, beside the start's fields.
 * @typedef {object} Found
 * @property {Unmet} unmet
 * @property {Denial[]} denied
 * @property {string[]} ticketsRead   as `owner/repo#n`, lowercase
 * @property {string[]} discoveries
 * @property {string | null} reviewerFile  the result file's text as the reviewer left it, or null
 */

/**
 * The calls the policy denied in one session, from the driver's log.
 * @param {string} logFile the driver's log, one JSON record per line
 * @param {string} session the hook's session id the records name
 * @returns {Denial[]} each `deny` record of `session`, oldest first
 * @throws {Error} when the log is missing or a line does not parse
 */
export function deniedCalls(logFile, session) {
  throw new Error(`deniedCalls(${logFile}, ${session}): not built yet (skills#297)`);
}

/**
 * The discoveries the reviewer reported in its result file.
 * @param {string | null} text the reviewer's result file, or null when it wrote none
 * @returns {string[]} the file's `discoveries` when it parses as a JSON object
 *   whose `discoveries` is a list of non-empty strings; an empty list otherwise
 */
export function reviewerDiscoveries(text) {
  throw new Error(`reviewerDiscoveries(${text}): not built yet (skills#297)`);
}

/**
 * The result of a released review: the start's fields with the state `blocked` and what the driver found.
 * @param {StartRecord} start the result file the session start pushed, or the driver built in its place
 * @param {Found} found
 * @returns {Record<string, unknown>} with no `findings`, so that no reader takes it for a review that found nothing
 */
export function blockedResult(start, found) {
  throw new Error(`blockedResult(${start.order_id}, ${found.unmet.check}): not built yet (skills#297)`);
}
