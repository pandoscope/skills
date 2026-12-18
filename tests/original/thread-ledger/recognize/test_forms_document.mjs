// The thread-ledger skill's document of reference forms states the Spec
// of skills#411 and nothing of the rules it replaced (finding 4 of
// review_spec-fidelity_opus_sk413_20).

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { UNRESOLVED } from "../../../../original/thread-ledger/references/headings.mjs";

const DOCUMENT = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../original/thread-ledger/reference-forms.md",
);

describe("The document of reference forms", () => {
  const text = fs.readFileSync(DOCUMENT, "utf8");

  it("names the continuation and each of its separators", () => {
    assert.match(text, /continuation/i);
    for (const separator of ["a comma", '"and"', '"or"', '"&"', '"/"', 'a comma with "and"', 'a comma with "or"']) {
      assert.ok(text.includes(separator), `the document names the separator ${separator}`);
    }
  });

  it("names the section of unresolved numbers and where its candidates come from", () => {
    assert.ok(text.includes(`«${UNRESOLVED}»`), text);
    assert.match(text, /\(no repository named\)/);
    assert.match(text, /tool call/);
  });

  it("states none of the rules the Spec replaced", () => {
    for (const gone of [/guess/i, /\bnear\b/i, /earlier repl/i, /\bnoun/i, /sentence/i]) {
      assert.doesNotMatch(text, gone);
    }
  });
});
