// The tickets and pull requests the session knows (skills#411).
//
// The one source of an unresolved number's candidates: the section of
// unresolved numbers asks it, and nothing else does. Header contract:
// `../../ledger.mjs`.

import { resultText, ticketWrites } from "../../core/forge.mjs";
import { isUserTurn, turnTexts } from "../../core/transcript.mjs";
import { OPEN_LINE, TURN_HEADING } from "../headings.mjs";
import { readReferences } from "./index.mjs";

/** A call of the ledger's own commands, which counts for nothing. */
const LEDGER_CALL = /(?:^|[\s"'\/])(?:ledger|heartbeat)\.mjs\b|\$\{?LEDGER\b/;

/** A forge path of a ticket or pull request, with no digit after its number. */
const FORGE_PATH = /repos\/([\w.-]+\/[\w.-]+)\/(issues|pulls)\/(\d+)(?!\d)/g;

function escapeRe(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A link pattern of the forge as a global regex with `repo` and `n` groups, with no digit after `n`. */
function linkShape(pattern, base) {
  const body = escapeRe(pattern)
    .replace(escapeRe("{base}"), escapeRe(base))
    .replace(escapeRe("{repo}"), String.raw`(?<repo>[\w.-]+\/[\w.-]+)`)
    .replace(escapeRe("{n}"), String.raw`(?<n>\d+)(?!\d)`);
  return new RegExp(body, "g");
}

/** The records of a transcript, each line that parses. */
function* recordsOf(text) {
  for (const line of String(text).split("\n")) {
    if (!line.trim()) continue;
    try {
      yield JSON.parse(line);
    } catch {
      // A partial trailing line is no record.
    }
  }
}

/** The text of a message the principal typed. */
function typed(record) {
  const content = record.message?.content;
  if (typeof content === "string") return content;
  return content.filter((block) => block?.type === "text").map((block) => block.text ?? "").join("\n");
}

/**
 * The tool calls of a transcript, without the ledger's own: each call's
 * input and result as text.
 *
 * @param {string} text the transcript JSONL
 * @returns {string[]} the inputs and results, in transcript order
 */
function toolTexts(text) {
  const ledger = new Set();
  const texts = [];
  for (const record of recordsOf(text)) {
    const content = record?.message?.content;
    if (!Array.isArray(content)) continue;
    for (const block of content) {
      if (record.type === "assistant" && block?.type === "tool_use") {
        const input = JSON.stringify(block.input ?? {});
        if (LEDGER_CALL.test(String(block.input?.command ?? ""))) {
          ledger.add(block.id);
          continue;
        }
        texts.push(input);
      }
      if (record.type === "user" && block?.type === "tool_result" && !ledger.has(block.tool_use_id)) {
        texts.push(resultText(block.content));
      }
    }
  }
  return texts;
}

/**
 * The tickets and pull requests the session knows.
 *
 * The session knows one when a reply of the session resolved a
 * reference to it, the current turn's included; when a message the
 * principal typed holds a reference to it in a resolved form; when it
 * is an item of the turn's list or of the open list; or when a tool
 * call of the session touched it: its input or its result holds its
 * forge path or its link, with no digit after the number, or the call
 * created it and its result gives the number. A call of the ledger's
 * own commands counts for nothing, so two runs of `references` in one
 * turn know the same.
 *
 * @param {object} input
 * @param {string} input.transcriptText the transcript JSONL
 * @param {object} input.env what `envOf` returns
 * @param {string[]} [input.listed] the keys of the items of the turn's
 *   list and of the open list, as `owner/repo#n`
 * @returns {Map<string, boolean>} each known item's key, `owner/repo#n`
 *   in the map's spelling, with whether a source knows it as a pull request
 */
export function knownItems({ transcriptText, env, listed = [] }) {
  const known = new Map();
  const add = (repo, n, pull) => {
    const key = `${env.vocab.byFull.get(repo.toLowerCase()) ?? repo}#${n}`;
    known.set(key, Boolean(known.get(key)) || pull);
  };
  const addReferences = (text) => {
    for (const token of readReferences(text, env).references) {
      if (token.kind === "order") {
        const at = /^(.+)#(\d+)$/.exec(token.subject ?? "");
        if (at) add(at[1], Number(at[2]), false);
      } else if (token.repo && token.n !== undefined) {
        add(token.repo, token.n, token.sigil === "!");
      }
    }
  };

  for (const text of turnTexts(transcriptText, null, [OPEN_LINE, TURN_HEADING])) addReferences(text);
  for (const record of recordsOf(transcriptText)) if (isUserTurn(record)) addReferences(typed(record));
  for (const key of listed) {
    const at = /^(.+)#(\d+)$/.exec(key);
    if (at) add(at[1], Number(at[2]), false);
  }
  const links = [
    [linkShape(env.patterns.ticket, env.base), false],
    [linkShape(env.patterns.pr, env.base), true],
  ];
  for (const text of toolTexts(transcriptText)) {
    for (const match of text.matchAll(FORGE_PATH)) add(match[1], Number(match[3]), match[2] === "pulls");
    for (const [shape, pull] of links) {
      for (const match of text.matchAll(shape)) add(match.groups?.repo ?? "", Number(match.groups?.n), pull);
    }
  }
  for (const written of ticketWrites(transcriptText, null)) {
    const at = /^(.+)#(\d+)$/.exec(written);
    if (at) add(at[1], Number(at[2]), false);
  }
  return known;
}

/**
 * The candidates of an unresolved number: the known items numbered so,
 * whatever the sigil.
 *
 * @param {Map<string, boolean>} known what `knownItems` returns
 * @param {number} n the number
 * @returns {{key: string, repo: string, pull: boolean}[]} in the order of their `owner/repo`
 */
export function candidatesOf(known, n) {
  const suffix = `#${n}`;
  return [...known]
    .filter(([key]) => key.endsWith(suffix))
    .map(([key, pull]) => ({ key, repo: key.slice(0, -suffix.length), pull }))
    .sort((a, b) => a.repo.localeCompare(b.repo));
}
