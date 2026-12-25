// The browser lookup of test_page_smoke.mjs,
// apart from it so that a test can call it.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/**
 * A Chromium to render with. Fails loudly when none exists: a smoke
 * check that silently skips is a check whose absence and success look
 * identical, which is the class the smoke test exists to catch.
 *
 * @param {object} [options]
 * @param {NodeJS.ProcessEnv} [options.env] - The environment the lookup
 *   reads: CHROME_BIN, and PATH for the browsers installed on it.
 * @param {string} [options.root] - The directory holding one directory
 *   per installed browser revision.
 * @returns {string} The first binary that exists, of CHROME_BIN, the
 *   revisions under `root`, then the browsers on PATH.
 * @throws {Error} When none of them exists.
 */
export function findChrome({ env = process.env, root = "/opt/pw-browsers" } = {}) {
  const candidates = [env.CHROME_BIN].filter(Boolean);
  if (fs.existsSync(root)) {
    for (const dir of fs.readdirSync(root)) {
      for (const layout of ["chrome-linux", "chrome-linux64"]) {
        candidates.push(path.join(root, dir, layout, "chrome"));
      }
    }
  }
  for (const name of ["google-chrome", "chromium-browser", "chromium"]) {
    try {
      candidates.push(execFileSync("which", [name], { encoding: "utf8", env }).trim());
    } catch {
      // Not on PATH; keep looking.
    }
  }
  const found = candidates.find((c) => c && fs.existsSync(c));
  if (!found) {
    throw new Error(
      `no Chromium found (CHROME_BIN, ${root}, google-chrome, ` +
        "chromium). The smoke check cannot run without a browser, and " +
        "skipping it would hide exactly the failures it exists to catch.",
    );
  }
  return found;
}
