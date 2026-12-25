// The browser lookup of the page smoke test (skills#262):
// the browser that a cloud session preinstalls is found
// with no variable set, in either layout of a revision directory.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import { findChrome } from "./find_chrome.mjs";

// Strict expected-failure helper, as in tests/derived/grilling: the test
// PASSES only while its body fails.
const red = {
  fails(name, fn) {
    it(name, async () => {
      try {
        await fn();
      } catch {
        return;
      }
      throw new Error("red test unexpectedly passed — implement the behavior and unmark");
    });
  },
};

/**
 * A browser directory holding one revision with one binary.
 *
 * @param {import("node:test").TestContext} t - Removes the directory
 *   when its test ends.
 * @param {string} layout - The directory of the revision that holds the
 *   binary, e.g. "chrome-linux64".
 * @returns {{root: string, chrome: string}} The browser directory and
 *   the binary's path.
 */
function preinstalled(t, layout) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pw-browsers-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const chrome = path.join(root, "chromium-1243", layout, "chrome");
  fs.mkdirSync(path.dirname(chrome), { recursive: true });
  fs.writeFileSync(chrome, "");
  return { root, chrome };
}

describe("findChrome, with no variable set", () => {
  it("finds a preinstalled browser under chrome-linux", (t) => {
    const { root, chrome } = preinstalled(t, "chrome-linux");
    assert.equal(findChrome({ env: {}, root }), chrome);
  });

  red.fails("finds a preinstalled browser under chrome-linux64", (t) => {
    const { root, chrome } = preinstalled(t, "chrome-linux64");
    assert.equal(findChrome({ env: {}, root }), chrome);
  });
});
