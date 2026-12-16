// The file of what is open in the session (skills#394).
//
// The open tree is about thirty lines, and at the end of every reply it
// fills the context turn after turn. `ledger references` writes it to a
// file instead and prints one line that names the file. Header contract:
// `../ledger.mjs`.

import fs from "node:fs";
import path from "node:path";

import { gitOrNull } from "../store/io.mjs";
import { OPEN_TITLE } from "./headings.mjs";

/** The file's name in the directory of clones, where `LEDGER_OPEN_PATH` names no other. */
export const OPEN_FILE = "open-in-session.md";

/**
 * Where the open tree goes: the file `LEDGER_OPEN_PATH` names, else
 * `open-in-session.md` in the directory of clones, which the app can open.
 *
 * @param {string} repos the directory that holds the session's clones
 * @param {string|undefined} named the value of `LEDGER_OPEN_PATH`
 * @returns {string} an absolute path
 */
export function openPath(repos, named) {
  return path.resolve(named || path.join(repos, OPEN_FILE));
}

/**
 * The file's text: a heading, the time it was written, the tree.
 *
 * @param {string} open the tree, as `referenceList` returns it as `open`
 * @param {string} now when it is written, as an ISO time
 * @returns {string}
 */
export function openText(open, now) {
  return [`# ${OPEN_TITLE}`, "", `Written at ${now}.`, "", open, ""].join("\n");
}

/**
 * Add the file to the exclude list of the git work tree its directory is
 * in, once, so the file never shows as a change. A directory in no work
 * tree is left alone.
 *
 * @param {string} file an absolute path
 * @throws {Error} when the exclude list cannot be read or written
 */
function exclude(file) {
  const dir = path.dirname(file);
  const top = gitOrNull(dir, "rev-parse", "--show-toplevel");
  if (!top) return;
  const list = path.resolve(dir, gitOrNull(dir, "rev-parse", "--git-path", "info/exclude"));
  const entry = `/${path.relative(fs.realpathSync(top), fs.realpathSync(file)).split(path.sep).join("/")}`;
  const lines = fs.existsSync(list) ? fs.readFileSync(list, "utf8").split("\n") : [];
  if (lines.includes(entry)) return;
  fs.mkdirSync(path.dirname(list), { recursive: true });
  const text = lines.join("\n");
  const glue = text && !text.endsWith("\n") ? "\n" : "";
  fs.appendFileSync(list, `${glue}${entry}\n`);
}

/** A failure's message on one line. */
function said(error) {
  return String(/** @type {Error} */ (error).message).replace(/\s+/g, " ");
}

/**
 * Write the open tree to `file`, making its directory, and keep the file
 * out of its work tree's changes.
 *
 * DECISION:FALLBACK — missing: a file the command can write. In its
 * place: the command goes on without the file and prints the turn's part
 * as ever. The session is told in the printed line, which names the file
 * and the failure, also when the turn's part is empty (skills#401), and
 * at a Stop in the response check's detail. Covered by
 * `test_reference_open_file.mjs`, "names a file it cannot write in the
 * printed line, and exits 0", and `test_open_file_at_stop.mjs`, "changes
 * no verdict when the open path cannot be written". The ticket rules that
 * the failure fails nothing (skills#394): the turn's part is what the
 * reply owes.
 *
 * DECISION:FALLBACK — missing: the exclude list of the file's work tree
 * (skills#401). In its place: the file stands written and may show as a
 * change. The session is told in the printed line, which says the file
 * was written and why it could not be kept out of the changes. Covered by
 * `test_reference_open_file.mjs`, "says the file was written when only
 * its exclude entry fails, and exits 0".
 *
 * @param {string} file an absolute path, from `openPath`
 * @param {string} text the file's text, from `openText`
 * @returns {{written: boolean, failure: string|null}} whether the file was
 *   written, and why it was not, or why its exclude entry was not, or null
 */
export function writeOpenFile(file, text) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  } catch (error) {
    return { written: false, failure: said(error) };
  }
  try {
    exclude(file);
  } catch (error) {
    return { written: true, failure: said(error) };
  }
  return { written: true, failure: null };
}

/**
 * The line the command prints in place of the open tree.
 *
 * @param {string} file the file, from `openPath`
 * @param {number} tickets how many tickets the tree holds
 * @param {{written: boolean, failure: string|null}} outcome what `writeOpenFile` returned
 * @returns {string} the line that names the file; for a file not written,
 *   the failure; for a file written whose exclude entry failed, that and why
 */
export function openLine(file, tickets, { written, failure }) {
  const count = `${tickets} ticket${tickets === 1 ? "" : "s"}`;
  if (!written) return `${OPEN_TITLE}: ${count}, not written to \`${file}\`: ${failure}`;
  if (failure) return `${OPEN_TITLE}: ${count} in \`${file}\`, which could not be kept out of the work tree's changes: ${failure}`;
  return `${OPEN_TITLE}: ${count} in \`${file}\``;
}
