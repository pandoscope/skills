// When the session last published the rendered page (skills#341).
//
// The publish is an `Artifact` tool call, so the transcript is the only
// observer; these tests pin which calls count as a publish of the page.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { lastPublish } from "../../../original/thread-ledger/checks/render.mjs";

const PAGE = "/work/artifact/ledger.html";

function publish(at, file, cwd) {
  return JSON.stringify({
    type: "assistant",
    timestamp: at,
    ...(cwd ? { cwd } : {}),
    message: { content: [{ type: "tool_use", id: "a", name: "Artifact", input: { file_path: file } }] },
  });
}

describe("lastPublish", () => {
  it("is the stamp of the newest Artifact call on the page", () => {
    const text = [
      publish("2026-12-10T10:00:00Z", PAGE),
      publish("2026-12-10T11:00:00Z", PAGE),
    ].join("\n");
    assert.equal(lastPublish(text, PAGE), Date.parse("2026-12-10T11:00:00Z"));
  });

  it("resolves a relative path against the call's cwd", () => {
    const text = publish("2026-12-10T10:00:00Z", "artifact/ledger.html", "/work");
    assert.equal(lastPublish(text, PAGE), Date.parse("2026-12-10T10:00:00Z"));
  });

  it("reads no publish from a relative path without a cwd", () => {
    const text = publish("2026-12-10T10:00:00Z", "artifact/ledger.html");
    assert.equal(lastPublish(text, PAGE), 0);
  });

  it("reads no publish of another file", () => {
    const text = publish("2026-12-10T10:00:00Z", "/work/other.html");
    assert.equal(lastPublish(text, PAGE), 0);
  });
});
