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
 * What one result file says of its order.
 *
 * DECISION:FALLBACK: an order's result file does not parse (skills#448).
 * Missing: the order's state, its session and its findings.
 * In their place: a result that holds none of them, so the order's line reads UNKNOWN.
 * Told: `unread`, which `ledger references` prints to stderr and the Stop hook prints however the turn ends.
 * Test: "checks the turn and names a foreign order's result file that does not parse"
 * in test_unreadable_results_at_stop.mjs.
 *
 * @param {string} text the file's text
 * @param {string} named the file, as a message names it
 * @returns {{session: string|null, result: {state: string|null, findings: number|null, fault: string|null}, unread: string|null}}
 *   the session and what the file says of the order; `result.fault` says
 *   why the order's state cannot be read, and is null when it can;
 *   `unread` is that line when the file does not parse, else null
 */
function readResult(text, named) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    const unread = `${named} does not parse: ${String(error).replace(/\s+/g, " ")}`;
    return { session: null, result: { state: null, findings: null, fault: unread }, unread };
  }
  const state = typeof data?.state === "string" ? data.state : null;
  const findings = Array.isArray(data?.findings) ? data.findings.length : null;
  const fault = state ? null : `${named} names no state, which the result schema requires`;
  return { session: data?.session_id ?? null, result: { state, findings, fault }, unread: null };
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
 * @returns {{orders: Map<string, {name: string, subject: string|null, role: string|null, pass: string|null, tickets: string[], session: string|null, result: {state: string|null, findings: number|null, fault: string|null}|null}>, note: string|null, unread: string[]}}
 *   the orders by name; why none were read when the checkout is not a
 *   clone; and a line for each result file that does not parse, which
 *   names the file. `result` is null when the branch holds no result
 *   file, and `findings` counts the result's findings, null when it
 *   holds no list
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
    return { orders: new Map(), note: `the waybill checkout ${waybill} is not a git clone, so no order is listed`, unread: [] };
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
  const unread = [];
  names.forEach((name, i) => {
    const file = contents[2 * i];
    if (file === null) return;
    const text = contents[2 * i + 1];
    let read = { session: null, result: null, unread: null };
    if (text !== null) read = readResult(text, `the result file results/${name}.json on ${byName.get(name)} in ${waybill}`);
    if (read.unread) unread.push(read.unread);
    orders.set(name, { name, ...orderFields(file), session: read.session, result: read.result });
  });
  return { orders, note: null, unread };
}

/** Where the waybill keeps its disposition files: the branch every session pushes them to. */
const DISPOSITIONS_REF = "refs/remotes/origin/main";

/**
 * The findings a disposition file answers (skills#392).
 *
 * DECISION:SCOPE — a line reader, as for the order file: the waybill's
 * `dispositions/README.md` holds each entry to `- finding: <n>` with
 * its `status:` below it, and a status other than `open` answers the
 * finding: `fixed <commit>` or `no-commit: <why>`.
 *
 * @param {string} text the disposition file
 * @returns {Set<number>} the indexes of the findings whose status is not `open`
 */
export function answeredFindings(text) {
  const answered = new Set();
  let finding = null;
  for (const line of String(text).split("\n")) {
    const entry = /^\s*-\s*finding:\s*(\d+)\s*$/.exec(line);
    if (entry) {
      finding = Number(entry[1]);
      continue;
    }
    const status = /^\s+status:\s*["']?(.*?)["']?\s*$/.exec(line);
    if (status && finding !== null && status[1] && !/^open\b/.test(status[1])) answered.add(finding);
  }
  return answered;
}

/** Where the session copies a review's result before it closes the review's order (skills#421). */
const COPIED_RESULTS = "dispositions/findings/results";

/**
 * The answered findings of reviews, from their disposition files
 * `dispositions/<name>.yml` on the waybill's `origin/main` (skills#392);
 * and for a closed review, the findings of its result as copied to
 * `dispositions/findings/results/<name>.json` there (skills#421).
 *
 * @param {string} waybill the waybill clone
 * @param {string[]} names the reviews' order names
 * @param {string[]} [closed] those of `names` whose order is closed
 * @returns {{answered: Map<string, Set<number>>, copied: Map<string, number|null>, note: string|null, unread: string[]}}
 *   each name's answered findings, for a name with a disposition file
 *   only; each closed name's number of findings in its copied result,
 *   for a name with a copy only, null when the copy holds no list or
 *   does not parse; why a review's findings do not count as answered:
 *   the clone has no `origin/main`, or a closed review's result has no
 *   copy; and a line for each copy that does not parse, which names it
 */
export function readDispositions(waybill, names, closed = []) {
  if (!names.length) return { answered: new Map(), copied: new Map(), note: null, unread: [] };
  if (gitOrNull(waybill, "rev-parse", "--verify", "-q", DISPOSITIONS_REF) === null) {
    // DECISION:FALLBACK: the waybill clone has no `origin/main`.
    // Missing: the disposition files that answer a review's findings.
    // In their place: no finding counts as answered, so no pull request whose review found something is ready for approval.
    // Told: `note`, which `ledger references` prints to stderr and the response check puts in its detail.
    // Test: "counts no review as answered when the waybill clone has no origin/main, and says so on stderr"
    // in test_reference_sections.mjs.
    return {
      answered: new Map(),
      copied: new Map(),
      note: `the waybill clone ${waybill} has no origin/main, so no review's findings count as answered`,
      unread: [],
    };
  }
  const specs = [
    ...names.map((name) => `${DISPOSITIONS_REF}:dispositions/${name}.yml`),
    ...closed.map((name) => `${DISPOSITIONS_REF}:${COPIED_RESULTS}/${name}.json`),
  ];
  const contents = batch(waybill, specs);
  const answered = new Map();
  names.forEach((name, at) => {
    if (contents[at] !== null) answered.set(name, answeredFindings(contents[at]));
  });
  const copied = new Map();
  const uncopied = [];
  const unread = [];
  closed.forEach((name, at) => {
    const text = contents[names.length + at];
    if (text === null) {
      uncopied.push(name);
      return;
    }
    // DECISION:FALLBACK: a closed review's copied result does not parse (skills#448).
    // Missing: the number of findings its disposition file must answer.
    // In its place: the review's findings do not count as answered, so its pull request is not ready for approval.
    // Told: `unread`, which `ledger references` prints to stderr and the Stop hook prints however the turn ends.
    // Test: "counts a closed review whose copied result does not parse as not answered, and names the copy"
    // in test_reference_sections.mjs.
    let data = null;
    try {
      data = JSON.parse(text);
    } catch (error) {
      const copy = `${COPIED_RESULTS}/${name}.json on ${DISPOSITIONS_REF} in ${waybill}`;
      unread.push(`the copied result ${copy} does not parse: ${String(error).replace(/\s+/g, " ")}`);
    }
    copied.set(name, Array.isArray(data?.findings) ? data.findings.length : null);
  });
  // DECISION:FALLBACK: a closed review's result has no copy on the waybill's `origin/main` (skills#421).
  // Missing: the copied result, whose findings a closed review's disposition file must answer.
  // In its place: the review's findings do not count as answered, so its pull request is not ready for approval.
  // Told: `note`, which `ledger references` prints to stderr and the response check puts in its detail.
  // Test: "counts a closed review whose result was not copied to the waybill's main as not answered,
  // and says so on stderr" in test_reference_sections.mjs.
  const note = uncopied.length
    ? `the closed review${uncopied.length > 1 ? "s" : ""} ${uncopied.join(", ")} ha${uncopied.length > 1 ? "ve" : "s"} no result in ${COPIED_RESULTS}/ on the waybill's origin/main, so ${uncopied.length > 1 ? "their" : "its"} findings do not count as answered`
    : null;
  return { answered, copied, note, unread };
}

/**
 * The entries of a disposition file whose `status` does not answer
 * them: `open`, or none (skills#435).
 *
 * @param {string} text the disposition file
 * @returns {number[]} the indexes of those entries
 */
export function openEntries(text) {
  const answered = answeredFindings(text);
  const all = [...String(text).matchAll(/^\s*-\s*finding:\s*(\d+)\s*$/gm)].map((match) => Number(match[1]));
  return all.filter((finding) => !answered.has(finding));
}

/**
 * How a review ended, as its disposition file's top-level `review` field
 * says (skills#449): `complete`, `failed`, or null without the field.
 *
 * @param {string} text the disposition file
 * @returns {string|null}
 */
export function reviewOutcome(text) {
  const match = /^review:[ \t]*["']?([^"'\s#]+)/m.exec(String(text));
  return match ? match[1] : null;
}

/**
 * How reviews ended and their open entries, from their disposition files
 * `dispositions/<name>.yml` on the waybill's `origin/main` (skills#435,
 * skills#449).
 *
 * @param {string} waybill the waybill clone
 * @param {string[]} names the reviews' order names
 * @returns {Map<string, {review: string|null, open: number[]}>|null} each
 *   name's `reviewOutcome` and `openEntries`, for a name with a
 *   disposition file only; null when the clone has no `origin/main`
 */
export function readDispositionFiles(waybill, names) {
  if (!names.length) return new Map();
  if (gitOrNull(waybill, "rev-parse", "--verify", "-q", DISPOSITIONS_REF) === null) return null;
  const contents = batch(waybill, names.map((name) => `${DISPOSITIONS_REF}:dispositions/${name}.yml`));
  const files = new Map();
  names.forEach((name, at) => {
    if (contents[at] !== null) files.set(name, { review: reviewOutcome(contents[at]), open: openEntries(contents[at]) });
  });
  return files;
}
