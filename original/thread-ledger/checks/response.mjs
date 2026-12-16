// The check over the response the principal will actually read.
//
// The only check whose subject is the reply rather than the work: a
// turn that touched a thread or named a reference ends its reply with
// the turn's reference list, so the principal sees what the turn
// touched, linked. Header contract: `../heartbeat.mjs`.

import { readCache } from "../references/cache.mjs";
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
 * @returns {{verdict: string, detail: string, reason?: string}}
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
  const { turn: list, owed, note } = referenceList({
    events: ctx.events,
    session: ctx.session,
    sessionUrl: ctx.sessionUrl ?? null,
    turnStart: ctx.turnStart,
    transcriptText: ctx.transcriptText,
    clones: ctx.clones,
    config: map.config,
    root: ctx.root,
    waybillRoot: waybillOf(ctx.root),
    cache: readCache(ctx.root),
    read: null,
  });
  const noted = note ? `; ${note}` : "";
  if (!owed || !list) {
    return { verdict: "pass", detail: `no thread active and no reference named — no list owed${noted}` };
  }
  const reply = ctx.assistantText ?? "";
  const missing = missingReferences(reply, list);
  if (!missing.length) {
    return { verdict: "pass", detail: `the reply's list names every reference of the turn's list${noted}` };
  }
  return {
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
