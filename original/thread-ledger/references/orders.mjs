// The waybill's orders, read from the session's waybill clone (skills#365).
//
// An order is the file `orders/<name>.yml` on the branch `order/<name>`;
// its result, when the driver has written one, is `results/<name>.json`
// on the same branch. The clone answers, never the forge.
// Header contract: `../ledger.mjs`.

import { spawnSync } from "node:child_process";
import fs from "node:fs";

import { LedgerError } from "../core.mjs";
import { gitOrNull } from "../store/io.mjs";

/** The scalar fields `orderFields` reads. */
const SCALARS = ["subject", "role", "pass"];

/**
 * The `subject`, `role`, `pass` and `tickets` of an order file.
 *
 * DECISION:SCOPE — a line reader for these fields, not a YAML parser:
 * the order check of the waybill holds every order file to the flat
 * shape its README shows, `subject: <ref>` and `tickets:` with one
 * `  - <ref>` per line, and the skill ships with no dependency.
 *
 * @param {string} text the order file
 * @returns {{subject: string|null, role: string|null, pass: string|null, tickets: string[]}}
 *   each scalar null where the file has none
 */
export function orderFields(text) {
  const fields = { subject: null, role: null, pass: null };
  const tickets = [];
  let inTickets = false;
  for (const line of String(text).split("\n")) {
    const field = /^(\w+):\s*(.*?)\s*$/.exec(line);
    if (field) {
      inTickets = field[1] === "tickets";
      if (SCALARS.includes(field[1])) fields[field[1]] = field[2] || null;
      continue;
    }
    const item = /^\s+-\s*(\S+)\s*$/.exec(line);
    if (inTickets && item) tickets.push(item[1]);
  }
  return { ...fields, tickets };
}

/**
 * Objects read from one repository in one `git cat-file --batch` run.
 *
 * @param {string} repo the clone
 * @param {string[]} specs `<ref>:<path>` names
 * @returns {(string|null)[]} each object's content, null where it is missing
 */
function batch(repo, specs) {
  if (!specs.length) return [];
  const run = spawnSync("git", ["-C", repo, "cat-file", "--batch"], {
    input: `${specs.join("\n")}\n`,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (run.status !== 0) {
    throw new LedgerError(`git cat-file --batch in ${repo} failed: ${run.stderr?.toString() ?? run.error}`);
  }
  const out = run.stdout;
  const contents = [];
  let at = 0;
  for (const spec of specs) {
    const eol = out.indexOf(10, at);
    const header = out.subarray(at, eol).toString();
    at = eol + 1;
    if (header.endsWith(" missing") || header.endsWith(" ambiguous")) {
      contents.push(null);
      continue;
    }
    const size = Number(header.split(" ")[2]);
    if (!Number.isInteger(size)) throw new LedgerError(`git cat-file --batch in ${repo}: no object for ${spec}: ${header}`);
    contents.push(out.subarray(at, at + size).toString());
    at += size + 1;
  }
  return contents;
}

/**
 * The orders the waybill clone holds.
 *
 * Every branch `order/<name>`, remote-tracking first: a fetch keeps
 * them current, and the session's own order is checked out as a local
 * branch of the same name. Each order carries its subject, its role,
 * its pass, its tickets, the session its result file names, and what
 * the result file says of the order's state and findings (skills#391).
 *
 * @param {string} waybill the waybill clone
 * @returns {{orders: Map<string, {name: string, subject: string|null, role: string|null, pass: string|null, tickets: string[], session: string|null, result: {state: string|null, findings: number|null}|null}>, note: string|null}}
 *   the orders by name, and why none were read when the checkout is not a
 *   clone; `result` is null when the branch holds no result file, and
 *   `findings` counts the result's findings, null when it holds no list
 * @throws {LedgerError} when an order's result file does not parse
 */
export function readOrders(waybill) {
  // The checkout must be its own repository: `git -C` would otherwise
  // read the refs of whatever repository encloses a plain directory.
  const top = gitOrNull(waybill, "rev-parse", "--show-toplevel");
  const clone = top !== null && fs.realpathSync(top) === fs.realpathSync(waybill);
  const refs = clone
    ? gitOrNull(waybill, "for-each-ref", "--format=%(refname)", "refs/remotes/origin/order/", "refs/heads/order/")
    : null;
  if (refs === null) {
    // DECISION:FALLBACK: the waybill checkout is not a git clone.
    // Missing: the order branches that tie orders to their tickets and pull requests.
    // In their place: the list carries tickets, pull requests and commits, and no order.
    // Told: `note`, which `ledger references` prints to stderr and the response check puts in its detail.
    // Test: "prints a shortcode ref, a bare number and a commit hash as links under their thread"
    // in test_references.mjs, whose waybill checkout holds only the shortcode map.
    return { orders: new Map(), note: `the waybill checkout ${waybill} is not a git clone, so no order is listed` };
  }
  const byName = new Map();
  for (const ref of refs.split("\n").filter(Boolean)) {
    const name = ref.replace(/^refs\/(?:remotes\/origin|heads)\/order\//, "");
    if (!byName.has(name)) byName.set(name, ref);
  }
  const names = [...byName.keys()];
  const specs = names.flatMap((name) => [`${byName.get(name)}:orders/${name}.yml`, `${byName.get(name)}:results/${name}.json`]);
  const contents = batch(waybill, specs);
  const orders = new Map();
  names.forEach((name, i) => {
    const file = contents[2 * i];
    if (file === null) return;
    const text = contents[2 * i + 1];
    let session = null;
    let result = null;
    if (text !== null) {
      let data;
      try {
        data = JSON.parse(text);
      } catch (error) {
        throw new LedgerError(`the result file results/${name}.json on ${byName.get(name)} in ${waybill} does not parse: ${error}`);
      }
      session = data.session_id ?? null;
      result = { state: typeof data.state === "string" ? data.state : null, findings: Array.isArray(data.findings) ? data.findings.length : null };
    }
    orders.set(name, { name, ...orderFields(file), session, result });
  });
  return { orders, note: null };
}
