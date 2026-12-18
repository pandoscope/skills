// The headings of the reference list (skills#342, skills#365, skills#394).
//
// `references.mjs` builds the list, `ledger references` writes its open
// part to a file and prints the line that names the file, and the
// reading of a turn's work leaves out the text from that line or the
// second part's heading on, which is the command's own output
// (skills#391). Header contract: `../ledger.mjs`.

/** The name of the first part: the heading of its file, and how the printed line opens. */
export const OPEN_TITLE = "Open in the session";

/** The line `ledger references` prints in place of the first part, which names its file. */
export const OPEN_LINE = new RegExp(`^${OPEN_TITLE}: `);

/** The second part's heading, so a reader and the hook can find the list in a reply. */
export const TURN_HEADING = "**This turn**";

/** The line that opens the second part's section of unresolved numbers, which names no reference (skills#411). */
export const UNRESOLVED = "Unresolved numbers";
