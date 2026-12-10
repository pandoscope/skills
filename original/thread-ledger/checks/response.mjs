// The check over the response the principal will actually read.
//
// The only check whose subject is the reply rather than the work: a
// turn that touched a thread or named a reference ends its reply with
// the turn's reference list, so the principal sees what the turn
// touched, linked. Header contract: `../heartbeat.mjs`.

import { readShortcodeMap } from "../store/shortcodes.mjs";
import { referenceList } from "../references.mjs";

/**
 * Check 6 — the reply ends with the turn's reference list (skills#342).
 *
 * The list is built in code (`ledger references`, `../references.mjs`),
 * so the hook compares rather than grades: the form of the references
 * in the reply's body fails nothing. A missing or different list
 * blocks once, and the reason carries the finished list, so the session
 * answers with one short closing message instead of repeating its reply.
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
  const list = referenceList({
    events: ctx.events,
    session: ctx.session,
    turnStart: ctx.turnStart,
    transcriptText: ctx.transcriptText,
    clones: ctx.clones,
    config: map.config,
  });
  if (!list) {
    return { verdict: "pass", detail: "no thread active and no reference named — no list owed" };
  }
  const reply = (ctx.assistantText ?? "").trimEnd();
  if (reply.endsWith(list)) {
    return { verdict: "pass", detail: "the reply ends with the turn's reference list" };
  }
  return {
    verdict: "fail",
    detail: reply
      ? "the reply does not end with the turn's reference list"
      : "no reply text, and the turn owes a reference list",
    reason: [
      "The turn is not complete until the reply ends with the turn's reference " +
        "list. Post one short closing message: what the principal must read or " +
        "answer, and nothing that is only information, then this list, verbatim:",
      "",
      list,
    ].join("\n"),
  };
}
