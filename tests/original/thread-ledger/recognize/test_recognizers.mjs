// Each recognizer against its table (skills#411).
//
// One fixture file per recognizer, under `fixtures/`, named as the
// registry names the recognizer. A recognizer runs alone here: which
// one wins where two match the same text is `test_precedence.mjs`.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { RECOGNIZERS, prepare } from "../../../../original/thread-ledger/references/recognize/index.mjs";
import { project, testEnv } from "./env.mjs";

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");

describe("Recognizers", () => {
  it("has one fixture file per recognizer, and no fixture file without one", () => {
    const files = fs.readdirSync(FIXTURES).map((file) => file.replace(/\.mjs$/, "")).sort();
    assert.deepEqual(RECOGNIZERS.map((recognizer) => recognizer.name).sort(), files);
  });

  for (const file of fs.readdirSync(FIXTURES).sort()) {
    const name = file.replace(/\.mjs$/, "");
    describe(name, async () => {
      const { CASES } = await import(path.join(FIXTURES, file));
      for (const { text, tokens } of CASES) {
        it(JSON.stringify(text), () => {
          const recognizer = RECOGNIZERS.find((one) => one.name === name);
          assert.ok(recognizer, `no recognizer named ${name}`);
          const prepared = prepare(text);
          const found = recognizer.find(prepared, testEnv()).map((token) => project(prepared, token));
          assert.deepEqual(found, tokens);
        });
      }
    });
  }
});
