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

/**
 * Write the open tree to `file`, making its directory, and keep the file
 * out of its work tree's changes.
 *
 * DECISION:FALLBACK — missing: a file the command can write, or the
 * exclude list of its work tree. In its place: the command goes on
 * without the file and prints the turn's part as ever. The session is
 * told in the printed line, which names the file and the failure.
 * Covered by `test_reference_open_file.mjs`, "names a file it cannot
 * write in the printed line, and exits 0". The ticket rules that the
 * failure fails nothing (skills#394): the turn's part is what the reply
 * owes.
 *
 * @param {string} file an absolute path, from `openPath`
 * @param {string} text the file's text, from `openText`
 * @returns {string|null} why the file was not written, or null when it was
 */
export function writeOpenFile(file, text) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    exclude(file);
    return null;
  } catch (error) {
    return String(/** @type {Error} */ (error).message).replace(/\s+/g, " ");
  }
}

/**
 * The line the command prints in place of the open tree.
 *
 * @param {string} file the file, from `openPath`
 * @param {number} tickets how many tickets the tree holds
 * @param {string|null} failure why the file was not written, from `writeOpenFile`
 * @returns {string}
 */
export function openLine(file, tickets, failure) {
  const count = `${tickets} ticket${tickets === 1 ? "" : "s"}`;
  if (failure) return `${OPEN_TITLE}: ${count}, not written to \`${file}\`: ${failure}`;
  return `${OPEN_TITLE}: ${count} in \`${file}\``;
}
