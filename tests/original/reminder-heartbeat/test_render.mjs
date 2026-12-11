// The rendered page: when the session last published it, and when
// `artifact-fresh` fails (skills#341, skills#355).
//
// The publish is an `Artifact` tool call, so the transcript is the only
// observer; these tests pin which calls count as a publish of the page.
// The check fails on a failed render and on an owed republish, and on
// nothing else.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import { checkArtifactFresh, lastPublish } from "../../../original/thread-ledger/checks/render.mjs";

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

/**
 * The layout of skills#355's second failing example: an event stamped
 * 12:00:05Z, and a page the hook rendered at 12:00:04Z with exit 0.
 */
function skewedTurn(transcriptText = "") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "artifact-fresh-"));
  const page = path.join(dir, "ledger.html");
  fs.writeFileSync(page, "<html></html>");
  const rendered = new Date("2026-12-11T12:00:04Z");
  fs.utimesSync(page, rendered, rendered);
  return {
    turnStart: "2026-12-11T11:59:00Z",
    renderPath: page,
    render: { ok: true, command: `node ledger.mjs render --out ${page}` },
    events: [{ ev: "progress", at: "2026-12-11T12:00:05Z" }],
    transcriptText,
  };
}

describe("checkArtifactFresh", () => {
  it("passes a rendered page older than an event stamped ahead of it", () => {
    const result = checkArtifactFresh(skewedTurn());
    assert.equal(result.verdict, "pass", JSON.stringify(result));
  });

  it("fails a failed render, naming the command and its error", () => {
    const ctx = skewedTurn();
    ctx.render = { ok: false, command: "node ledger.mjs render", error: "ledger: cannot write the page" };
    const result = checkArtifactFresh(ctx);
    assert.equal(result.verdict, "fail");
    assert.match(result.reason, /node ledger\.mjs render/);
    assert.match(result.reason, /cannot write the page/);
  });

  it("fails an owed republish of a published page", () => {
    const ctx = skewedTurn();
    ctx.transcriptText = publish("2026-12-11T12:00:00Z", ctx.renderPath);
    const result = checkArtifactFresh(ctx);
    assert.equal(result.verdict, "fail");
    assert.match(result.reason, /republish the artifact/);
  });

  it("passes a published page newer than the page on disk", () => {
    const ctx = skewedTurn();
    ctx.transcriptText = publish("2026-12-11T12:00:06Z", ctx.renderPath);
    const result = checkArtifactFresh(ctx);
    assert.equal(result.verdict, "pass", JSON.stringify(result));
  });
});
