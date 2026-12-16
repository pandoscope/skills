// The headings of the reference list (skills#342, skills#365).
//
// `references.mjs` prints them, and the reading of a turn's work leaves
// out the text that follows one, which is the list's own output
// (skills#391). Header contract: `../ledger.mjs`.

/** The first part's heading, so a reader and the hook can find the list in a reply. */
export const HEADING = "**Open in the session**";

/** The second part's heading. */
export const TURN_HEADING = "**This turn**";
