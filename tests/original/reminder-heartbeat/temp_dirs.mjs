// The temporary directories the reminder-heartbeat suites make.
//
// Each is removed when the process that made it ends, after a failing test too
// (skills#479, skills#514). A run that a signal kills keeps them.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** The directories `makeTempDir` made in this process. */
const made = [];

process.on("exit", () => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

/**
 * Make a directory under TMPDIR that is removed when this process ends.
 *
 * @param {string} prefix what the directory's name starts with
 * @returns {string} the directory's path
 * @throws when the directory cannot be made
 */
export function makeTempDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
}
