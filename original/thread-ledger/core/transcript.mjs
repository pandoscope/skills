// Reading positions out of a conversation transcript.
//
// The transcript is the only observer of where a turn began, how many
// messages preceded it, and what the principal will actually read. Pure
// and browser-safe: the caller supplies the text.

import { counter, stamp } from "./schema.mjs";

// ------------------------------------------------- transcript positions

/**
 * True for a user record that a tool call leaves beside its result.
 *
 * A Skill call leaves the skill's text this way, or a line saying the
 * skill is already loaded (skills#473). `isMeta` does not tell it apart:
 * a blocking Stop's feedback, a message from another session and a
 * scheduled wake-up carry it too, and each of those is a user turn.
 */
function isToolCompanion(record) {
  return record.turnCompanion === true && Boolean(record.sourceToolUseID);
}

/**
 * True for a record that opens a turn, such as a message the principal typed.
 *
 * Tool results are recorded with `type: "user"` too and outnumber real
 * turns roughly six to one, so counting the type alone yields an index
 * that points nowhere in the conversation. The text a skill load leaves
 * belongs to the turn that loaded the skill.
 *
 * @param {object|null|undefined} record a transcript record
 * @returns {boolean} false for a record of another type, a tool result,
 *   a tool call's companion record and a blank message
 */
export function isUserTurn(record) {
  if (record?.type !== "user" || isToolCompanion(record)) return false;
  const content = record.message?.content;
  if (typeof content === "string") return Boolean(content.trim());
  if (Array.isArray(content)) {
    return content.some((block) => block && typeof block === "object" && block.type === "text");
  }
  return false;
}


/**
 * A transcript's records, parsed from its end on demand (skills#456).
 *
 * A run reads the transcript through one reader, so each line is
 * parsed once whatever the passes over it, and a pass that reads only
 * the newest turns parses no record before them: the records are in
 * time order, so a read from the end stops at the first record stamped
 * before the boundary. A line that does not parse is no record.
 *
 * @param {string} text the transcript JSONL
 * @returns {{since: (at: Date|string|null) => object[], all: () => object[], last: (test: (record: object) => boolean) => object|null}}
 *   `since` the records from the last one stamped before `at` on, in
 *   transcript order, every record for a null `at`; `all` every record;
 *   `last` the newest record that passes `test`, or null
 */
export function transcriptReader(text) {
  const source = String(text);
  let end = source.length;
  /** The parsed records, newest first. */
  const parsed = [];
  /** The stamp of the oldest parsed record that carries one, in ms. */
  let oldest = Infinity;
  const readLine = () => {
    if (end <= 0) return false;
    const newline = source.lastIndexOf("\n", end - 1);
    const line = source.slice(newline + 1, end);
    end = Math.max(newline, 0);
    if (!line.trim()) return true;
    try {
      const record = JSON.parse(line);
      parsed.push(record);
      const at = record?.timestamp ? new Date(record.timestamp).getTime() : NaN;
      if (!Number.isNaN(at)) oldest = at;
    } catch {
      // A partial trailing line is no record.
    }
    return true;
  };
  const since = (at) => {
    const bound = at === null || at === undefined ? -Infinity : new Date(at).getTime();
    while (oldest >= bound && readLine());
    let cut = parsed.length;
    for (let i = 0; i < parsed.length; i += 1) {
      const stamp = parsed[i]?.timestamp;
      if (stamp && new Date(stamp).getTime() < bound) {
        cut = i;
        break;
      }
    }
    return parsed.slice(0, cut).reverse();
  };
  const last = (test) => {
    for (let i = 0; ; i += 1) {
      while (i >= parsed.length && readLine());
      if (i >= parsed.length) return null;
      if (test(parsed[i])) return parsed[i];
    }
  };
  return { since, all: () => since(null), last };
}


/** `source` as a reader: the reader itself, or one over the text. */
function readerOf(source) {
  return typeof source?.since === "function" ? source : transcriptReader(source);
}


/**
 * The stamp of the newest user turn in `source` — where this turn began.
 *
 * Null when the transcript holds no user turn, so a caller distinguishes
 * "the turn started at T" from "there is no turn to bound". Read from
 * the end, so the records before that turn are not parsed.
 *
 * @param {string|ReturnType<typeof transcriptReader>} source the transcript JSONL, or a reader over it
 * @returns {string|null}
 */
export function lastUserTurnAt(source) {
  return readerOf(source).last((record) => isUserTurn(record) && Boolean(record.timestamp))?.timestamp ?? null;
}


/**
 * User turns in `source`, the JSONL a transcript path holds.
 *
 * Takes the text rather than a path so this stays pure: the anchor
 * index, the heartbeat's turn boundary and the transcript renderer all
 * count the same way, and a second implementation would make one
 * reader's message 12 another reader's message 30.
 *
 * @param {string|ReturnType<typeof transcriptReader>} source the transcript JSONL, or a reader over it
 * @returns {number}
 */
export function countUserTurns(source) {
  return readerOf(source).all().filter(isUserTurn).length;
}


/**
 * What the transcript cost, and which model spent it.
 *
 * Cumulative across every assistant message, because each one is a
 * separate API call and each call is billed on its own — summing them
 * is the total, not a double count of one context.
 *
 * Deliberately raw. The interesting numbers are differences between two
 * points in time, but computing a difference at write time would
 * silently attribute one stretch of work to another the moment a
 * measurement point is missed; a monotone counter cannot. It also means
 * a change of mind about the metric does not invalidate what has
 * already been recorded.
 *
 * `model` is the newest one seen: a session can change model mid-run,
 * and what matters for a turn's verdict is who took that turn.
 */
export function transcriptUsage(text) {
  const total = { input: 0, output: 0, cacheRead: 0, cacheCreation: 0 };
  let model = null;
  for (const line of String(text).split("\n")) {
    if (!line.trim()) continue;
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      // A partial trailing line has no usage to count.
      continue;
    }
    if (record?.type !== "assistant") continue;
    const message = record.message ?? {};
    if (message.model) model = message.model;
    const usage = message.usage;
    if (!usage) continue;
    total.input += usage.input_tokens ?? 0;
    total.output += usage.output_tokens ?? 0;
    total.cacheRead += usage.cache_read_input_tokens ?? 0;
    total.cacheCreation += usage.cache_creation_input_tokens ?? 0;
  }
  return { model, ...total };
}


/**
 * The final assistant message's text in `text`, the transcript JSONL.
 *
 * The LAST message with a text block, not everything since the turn
 * began: the hygiene check reads what the principal will actually read,
 * and a correction written after a block has to be able to supersede
 * the message it corrects — scanning the whole turn would keep every
 * fixed mistake in view forever and the exercise could never pass.
 */
export function lastAssistantText(text) {
  let last = null;
  for (const line of String(text).split("\n")) {
    if (!line.trim()) continue;
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    if (record?.type !== "assistant") continue;
    const content = record.message?.content;
    if (!Array.isArray(content)) continue;
    const blocks = content.filter((b) => b?.type === "text" && b.text?.trim());
    if (blocks.length) last = blocks.map((b) => b.text).join("\n");
  }
  return last;
}


/**
 * The text the assistant wrote during the turn's work (skills#342).
 *
 * The caller cuts the records to the turn; its work ends at the
 * turn's last tool call. Text after that call is the reply, which carries the turn's
 * reference list, so the list cannot be built from what it is attached
 * to. Run as a tool call, `ledger references` is that last call, and
 * sees the same text the Stop hook sees.
 *
 * A reply the Stop hook blocked has printed the list already, and the
 * next tool call makes it part of the work. So the text from a line
 * that `headings` names to the end of its assistant message is left
 * out (skills#391): it is the command's own output. A message the
 * transcript splits over several records ends where its `id` changes.
 *
 * @param {object[]} records the turn's records, in transcript order
 * @param {(string|RegExp)[]} [headings] the lines that open text to leave
 *   out: a string is the whole line, trimmed; a pattern tests the line
 * @returns {string[]} the text blocks, in transcript order; empty when
 *   the turn made no tool call
 */
export function turnWorkIn(records, headings = []) {
  const blocks = [];
  let worked = 0;
  let cutMessage = null;
  for (const record of records) {
    if (record?.type !== "assistant") continue;
    const content = record.message?.content;
    if (!Array.isArray(content)) continue;
    const id = record.message.id ?? null;
    let cut = id !== null && id === cutMessage;
    if (!cut) cutMessage = null;
    for (const block of content) {
      if (block?.type === "text" && !cut && block.text?.trim()) {
        const kept = beforeHeading(block.text, headings);
        if (kept.trim()) blocks.push(kept);
        if (kept !== block.text) {
          cut = true;
          cutMessage = id;
        }
      }
      if (block?.type === "tool_use") worked = blocks.length;
    }
  }
  return blocks.slice(0, worked);
}


/** `text` up to its first line that one of `headings` names, or all of it. */
function beforeHeading(text, headings) {
  const lines = text.split("\n");
  const names = (line) => (heading) => (heading instanceof RegExp ? heading.test(line) : heading === line.trim());
  const at = lines.findIndex((line) => headings.some(names(line)));
  return at < 0 ? text : lines.slice(0, at).join("\n");
}


/**
 * `text` with fenced blocks and inline code removed.
 *
 * Code is quoted material, not prose: commit messages, ledger events
 * and command lines legitimately carry `owner/repo#n` and bare `#n`,
 * and a style check that reached into them would demand rewrites of
 * strings whose format is owned elsewhere.
 */
export function stripCode(text) {
  return String(text)
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`\n]*`/g, " ");
}


/**
 * When a grilling was last invoked in the transcript, or null.
 *
 * Both invocation shapes count: the typed slash command (a user turn
 * carrying its `<command-name>`) and the Skill tool call. The stamp is
 * the LAST invocation — a session that grills twice owes records for
 * the later round too.
 */
export function grillingInvokedAt(text) {
  let at = null;
  for (const line of String(text).split("\n")) {
    if (!line.trim() || !line.includes("grill")) continue;
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    const content = record?.message?.content;
    if (record?.type === "user") {
      const texts =
        typeof content === "string"
          ? [content]
          : Array.isArray(content)
            ? content.filter((b) => b?.type === "text").map((b) => b.text ?? "")
            : [];
      if (texts.some((t) => /<command-name>\/[\w-]*grill[\w-]*<\/command-name>/.test(t))) {
        at = record.timestamp ?? at;
      }
      continue;
    }
    if (record?.type !== "assistant" || !Array.isArray(content)) continue;
    for (const block of content) {
      if (block?.type !== "tool_use" || block.name !== "Skill") continue;
      if (/grill/.test(String(block.input?.skill ?? ""))) at = record.timestamp ?? at;
    }
  }
  return at;
}


// Tool calls that post a body the tracker renders. The name's tail is
// what the forge MCP tools share across servers; the fields are the
// ones those tools carry a rendered body in.
const TRACKER_WRITE =
  /(create_pull_request|update_pull_request|issue_write|add_issue_comment|add_reply_to_pull_request_comment|pull_request_review_write|create_issue)$/;

/**
 * Every tracker body the transcript shows posted since `since`.
 *
 * One entry per tool call carrying a body, with what the workflow
 * checks read off it: the tool, the repo, the body text and — for a PR
 * opened this turn — the head branch whose tickets the body owes.
 *
 * @param {string} text the transcript, one JSON record per line
 * @param {string|null} since ISO stamp; records before it are skipped
 * @returns {{tool: string, at: string|null, repo: string|null, body: string, head: string|null}[]}
 */
export function trackerWrites(text, since) {
  const boundary = since ? new Date(since).getTime() : null;
  const posted = [];
  for (const line of String(text).split("\n")) {
    if (!line.trim()) continue;
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    if (record?.type !== "assistant") continue;
    if (boundary && record.timestamp && new Date(record.timestamp).getTime() < boundary) {
      continue;
    }
    const content = record.message?.content;
    if (!Array.isArray(content)) continue;
    for (const block of content) {
      if (block?.type !== "tool_use" || !TRACKER_WRITE.test(block.name ?? "")) continue;
      const input = block.input ?? {};
      const body = input.body ?? input.text ?? null;
      if (typeof body !== "string") continue;
      const tool = String(block.name).replace(/^.*__/, "");
      posted.push({
        tool,
        at: record.timestamp ?? null,
        repo: input.owner && input.repo ? `${input.owner}/${input.repo}` : null,
        body,
        head: tool === "create_pull_request" && typeof input.head === "string" ? input.head : null,
      });
    }
  }
  return posted;
}
