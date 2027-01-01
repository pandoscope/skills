// Reads the thread ledger's state for ledger.sh (skills#267).
//
// Usage: node ledger-read.mjs view <state.json> <session-url>
//          prints the session's open threads, one line each,
//          "- <slug>: <state> — <title> (<ticket>)", the ticket being
//          the thread's as it is now
//        node ledger-read.mjs rows <state.json>
//          prints one row per thread, its fields separated by the unit
//          separator (\x1f), which keeps empty fields apart where a tab
//          would let `read` merge them:
//          <slug> <state> <title> <ticket> <"yes" when conversation_only>
//          <urgency> <importance> <parent> <deps, joined by ",">
//          <the trigger of its last parked event> <percentage>
//          <what it is blocked on> <the blocker> <its last note>
//          Title to deps are the thread's as they are now, so a
//          later promoted or reprioritized event counts.
//        node ledger-read.mjs noted <state.json> <slug> <note>
//          exits 0 when a progress event of the thread holds the note,
//          1 when none does
// <state.json> is the output of `ledger.mjs state`. A file that does
// not parse reads as no threads.

import fs from "node:fs";

const [mode, file, subject, note] = process.argv.slice(2);
let threads = [];
try {
  threads = JSON.parse(fs.readFileSync(file, "utf8"));
} catch {
  threads = [];
}
if (!Array.isArray(threads)) threads = [];

// The session id of a URL as the ledger derives it: sessionFromUrl in
// thread-ledger/core/schema.mjs, mirrored here.
function sessionOf(text) {
  const segments = String(text).replace(/^[a-zA-Z][\w+.-]*:\/\//, "").split(/[?#]/)[0]
    .split("/").slice(1).filter(Boolean);
  return (segments[segments.length - 1] || "").replace(/[^A-Za-z0-9._-]/g, "-");
}

if (mode === "view") {
  const session = sessionOf(subject);
  for (const t of threads) {
    const events = Array.isArray(t.events) ? t.events : [];
    if (["completed", "dropped"].includes(t.state)) continue;
    if (!events.some((e) => e && e.anchor && e.anchor.session === session)) continue;
    const first = events.find((e) => e && e.title) || {};
    const ticket = t.ticket ? ` (${t.ticket})` : "";
    console.log(`- ${t.thread}: ${t.state}${first.title ? ` — ${first.title}` : ""}${ticket}`);
  }
} else if (mode === "rows") {
  for (const t of threads) {
    if (!t || !t.thread) continue;
    const parked = [...(t.events || [])].reverse().find((e) => e && e.ev === "parked") || {};
    console.log([t.thread, t.state, t.title || "", t.ticket || "",
      t.conversation_only ? "yes" : "", t.urgency || "", t.importance || "",
      t.parent || "", (t.deps || []).join(","), parked.trigger || "", t.pct ?? 0,
      t.blocked?.on || "", t.blocked?.what || "", t.note || ""].join("\x1f"));
  }
} else if (mode === "noted") {
  const thread = threads.find((t) => t && t.thread === subject);
  const held = (thread?.events || []).some((e) => e && e.ev === "progress" && e.note === note);
  process.exit(held ? 0 : 1);
} else {
  console.error("usage: ledger-read.mjs view <state.json> <session-url> | rows <state.json> | noted <state.json> <slug> <note>");
  process.exit(2);
}
