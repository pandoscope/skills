// The blocked result of a review that the loop guard released (skills#297, decision 165 part 2).
//
// The loop guard releases a review whose completion check stayed unmet.
// When the reviewer left no valid result,
// the driver pushes the result file on the order's branch with the state `blocked`:
// the session start's fields, the check that stayed unmet, the calls the policy denied,
// the tickets the policy counted as read, the discoveries, and what the reviewer wrote.
// The entry point that decides on a release and pushes the file is `../review-driver.mjs`.

import fs from "node:fs";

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
  if (!fs.existsSync(logFile)) throw new Error(`the driver's log ${logFile} is missing: the release follows a block the log records`);
  /** @type {Denial[]} */
  const out = [];
  for (const line of fs.readFileSync(logFile, "utf8").split("\n")) {
    if (!line.trim()) continue;
    let record;
    try {
      record = JSON.parse(line);
    } catch (err) {
      throw new Error(`the driver's log ${logFile} holds a line that does not parse: ${line}: ${err}`);
    }
    if (record?.event !== "deny" || record.session !== session) continue;
    out.push({ at: record.at ?? null, tool: record.tool ?? null, arg: record.arg ?? null, why: record.why ?? null });
  }
  return out;
}

/**
 * The discoveries the reviewer reported in its result file.
 * @param {string | null} text the reviewer's result file, or null when it wrote none
 * @returns {string[]} the file's `discoveries` when it parses as a JSON object
 *   whose `discoveries` is a list of non-empty strings; an empty list otherwise
 */
export function reviewerDiscoveries(text) {
  if (text === null) return [];
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    // A file that does not parse is the unmet check the result names, not a failure of the release.
    return [];
  }
  const found = doc && typeof doc === "object" && !Array.isArray(doc) ? doc.discoveries : undefined;
  if (!Array.isArray(found)) return [];
  const reported = found.every((d) => typeof d === "string" && d.length > 0);
  return reported ? found : [];
}

/**
 * The result of a released review: the start's fields with the state `blocked` and what the driver found.
 * @param {StartRecord} start the result file the session start pushed, or the driver built in its place
 * @param {Found} found
 * @returns {Record<string, unknown>} with no `findings`, so that no reader takes it for a review that found nothing
 */
export function blockedResult(start, found) {
  return {
    order_id: start.order_id,
    role: start.role,
    session_id: start.session_id,
    checkouts: start.checkouts,
    state: "blocked",
    tickets_read: found.ticketsRead,
    discoveries: found.discoveries,
    unmet: found.unmet,
    denied: found.denied,
    reviewer_file: found.reviewerFile,
  };
}
