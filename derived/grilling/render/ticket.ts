/**
 * The rulings section of a finished grilling session, as the agent posts
 * or merges it into the session's target ticket.
 */

import type { GrillingSession } from "./decision-context.ts";

/**
 * Render a finished session's rulings as tracker markdown.
 *
 * @param session - A validated grilling session whose every question is
 *   answered or skipped.
 * @returns The rulings section, ending in a newline.
 * @throws Error naming the first question still open.
 */
export function renderRulings(session: GrillingSession): string {
  throw new Error(`renderRulings is not built yet (session ${session.session})`);
}
