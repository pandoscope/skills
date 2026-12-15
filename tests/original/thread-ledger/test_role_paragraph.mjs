// The paragraph this skill brings to a role file (pandoscope/pandoscope#167).
//
// pandoscope's composer reads role-paragraph.md from this folder and puts
// its body into the role file of every role that loads the skill,
// except the roles its front matter lists.
// The Stop hook compares a reply's end with `ledger references` (skills#342),
// so the paragraph names that command,
// and a role is excepted when the review driver claims its sessions.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { orderRun } from "../../../original/thread-ledger/review/policy.mjs";
import { SKILL } from "./helpers.mjs";

const FILE = path.join(SKILL, "role-paragraph.md");
const COMMAND = 'node "$LEDGER" references --repos "$HEARTBEAT_REPO_ROOT"';

/**
 * The paragraph file, split at its front matter.
 * @returns {{exceptRoles: string[], body: string}}
 */
function paragraphFile() {
  const text = fs.readFileSync(FILE, "utf8");
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text);
  assert.ok(match, `${FILE} opens with front matter`);
  const line = match[1].split("\n").find((l) => l.startsWith("except_roles:"));
  assert.ok(line, `${FILE} lists except_roles`);
  const list = /^except_roles: \[(.*)\]$/.exec(line);
  assert.ok(list, `except_roles is a flow list: ${line}`);
  const exceptRoles = list[1].split(",").map((role) => role.trim()).filter(Boolean);
  return { exceptRoles, body: match[2].trim() };
}

/**
 * Whether the review driver claims a session that an order of ``role`` starts.
 * @param {string} role
 */
function claimed(role) {
  const order = `role: ${role}\npass: build\nmodel_tier: opus\n`;
  return orderRun(order, "/waybill/orders/x_build_opus_pando1_1.yml") !== null;
}

describe("role-paragraph.md", () => {
  it("is one paragraph that names the references command", () => {
    const { body } = paragraphFile();
    assert.ok(body.length > 0);
    assert.ok(!/\n\s*\n/.test(body), "one paragraph, no blank line in it");
    assert.ok(body.includes(`\`${COMMAND}\``), body);
  });

  it("excepts the roles whose sessions the review driver claims, and no other", () => {
    const { exceptRoles } = paragraphFile();
    assert.deepEqual(exceptRoles, ["reviewer"]);
    for (const role of exceptRoles) assert.ok(claimed(role), role);
    for (const role of ["implementer", "orchestrator"]) assert.ok(!claimed(role), role);
  });
});
