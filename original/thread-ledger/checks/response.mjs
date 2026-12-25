// The check over the response the principal will actually read.
//
// The only check whose subject is the reply rather than the work: a
// turn that touched a thread or named a reference ends its reply with
// the turn's reference list, so the principal sees what the turn
// touched, linked. Header contract: `../heartbeat.mjs`.

import fs from "node:fs";

import { readCache } from "../references/cache.mjs";
import { openLine, openPath, openText, writeOpenFile } from "../references/open-file.mjs";
import { readShortcodeMap, waybillOf } from "../store/shortcodes.mjs";
import { missingReferences, referenceList } from "../references.mjs";

/**
 * Check 6 — the reply ends with the reference list (skills#342, skills#365).
 *
 * The list is built in code (`ledger references`, `../references.mjs`),
 * so the hook compares rather than grades. The command writes what is
 * open in the session to a file, so the hook compares the reply's end
 * with the turn's part alone (skills#394). The form of the references
 * in the reply's body fails nothing. The hook reads titles and states
 * from the store's cache and asks the forge nothing, and it compares
 * which references the reply's list names, not the text: a title or a
 * state that changed since the command ran fails nothing. A reference
 * left out blocks once, and the reason carries the finished list, so
 * the session answers with one short closing message instead of
 * repeating its reply.
 *
 * On every Stop the check writes the open tree it has just built to the
 * file the command writes, so the file is current at every turn's end
 * without a model turn (skills#401). A failed write changes no verdict;
 * the detail names it. The preflight writes nothing.
 *
 * A result file the list could not read fails nothing: the detail names
 * it, and the verdict carries its line as `unread`, which the hook
 * prints however the turn ends (skills#448).
 *
 * @returns {{verdict: string, detail: string, reason?: string, unread?: string}}
 */
export function checkResponseHygiene(ctx) {
  if (!ctx.turnStart) {
    return { verdict: "unconfigured", detail: "no turn boundary to measure against" };
  }
  let map;
  try {
    map = readShortcodeMap(ctx.root);
  } catch (error) {
    // A second map, or an unreadable one: the guard of pandoscope#61.
    const message = String(/** @type {Error} */ (error).message);
    // The Stop hook blocks the turn with `reason`, so the guard names the file there too.
    return { verdict: "fail", detail: message, reason: message };
  }
  if (!map.config) {
    // No map was consulted, and "never looked" must not read as "clean".
    return { verdict: "unconfigured", detail: `${map.note} — the response was not examined` };
  }
  const now = new Date().toISOString();
  const { open, tickets, turn: list, owed, note, unread } = referenceList({
    events: ctx.events,
    session: ctx.session,
    sessionUrl: ctx.sessionUrl ?? null,
    turnStart: ctx.turnStart,
    transcriptText: ctx.transcriptText,
    clones: ctx.clones,
    config: map.config,
    root: ctx.root,
    waybillRoot: waybillOf(ctx.root),
    cache: readCache(ctx.root, ctx.session),
    read: null,
    now,
  });
  const written = ctx.preflight ? null : writeOpen(ctx, open, tickets, now);
  const noted = [note, written].filter(Boolean).map((text) => `; ${text}`).join("");
  const named = unread.length ? { unread: unread.join("\n") } : {};
  if (!owed || !list) {
    return { verdict: "pass", detail: `no thread active and no reference named — no list owed${noted}`, ...named };
  }
  const reply = ctx.assistantText ?? "";
  const missing = missingReferences(reply, list);
  if (!missing.length) {
    return { verdict: "pass", detail: `the reply's list names every reference of the turn's list${noted}`, ...named };
  }
  return {
    ...named,
    verdict: "fail",
    detail: reply.trim()
      ? `the reply's list leaves out ${missing.length} reference(s), first: ${missing[0]}${noted}`
      : `no reply text, and the turn owes a reference list${noted}`,
    reason: [
      "The turn is not complete until the reply ends with the turn's reference " +
        "list. Post one short closing message: what the principal must read or " +
        "answer, and nothing that is only information, then this list, verbatim:",
      "",
      list,
    ].join("\n"),
  };
}

/**
 * Write the open tree to the file `ledger references` writes (skills#401).
 *
 * DECISION:FALLBACK: neither `LEDGER_OPEN_PATH` nor `HEARTBEAT_REPO_ROOT`
 * names where the file goes, or `HEARTBEAT_REPO_ROOT` names a directory
 * that does not exist. In its place: no file is written, and the verdict
 * stands as it would; the hook makes no directory of clones, which would
 * hide a mistyped root from the clone-config check of later turns. Told:
 * the check's detail, as for a file that could not be written. Test:
 * "names a missing place for the open file in the detail, and changes no
 * verdict" and "makes no directory of clones that does not exist, and
 * names it in the detail" in test_open_file_at_stop.mjs.
 *
 * @param {{openPath?: string|null, repoRoot: string|null}} ctx the hook's context
 * @param {string} open the open tree, as `referenceList` returns it
 * @param {number} tickets how many tickets the tree holds
 * @param {string} now when it is written, as an ISO time
 * @returns {string|null} the line that names the failure, or null when the
 *   file was written and kept out of its work tree's changes
 */
function writeOpen(ctx, open, tickets, now) {
  if (!ctx.openPath && !ctx.repoRoot) {
    return "the open file is not written: neither LEDGER_OPEN_PATH nor HEARTBEAT_REPO_ROOT is set";
  }
  if (!ctx.openPath && !fs.existsSync(ctx.repoRoot ?? "")) {
    return `the open file is not written: the directory of clones ${ctx.repoRoot}, from HEARTBEAT_REPO_ROOT, does not exist`;
  }
  const file = openPath(ctx.repoRoot ?? "", ctx.openPath ?? undefined);
  const outcome = writeOpenFile(file, openText(open, now));
  return outcome.failure ? openLine(file, tickets, outcome) : null;
}
