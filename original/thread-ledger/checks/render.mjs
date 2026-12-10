// The rendered ledger page: the hook renders it, the check reads it.
//
// The page is the principal's view of the log, so a page older than the
// log it renders is a report of work nobody can see. The render takes no
// argument the session could add, so the Stop hook runs it itself
// (skills#341); the publish is a tool call, so it stays with the
// session. Header contract: `../heartbeat.mjs`.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

import { PROBE_EXEMPT, probeExempt } from "../context.mjs";
import { LEDGER } from "../paths.mjs";

/**
 * The newest event a reader of the page could be missing, in ms.
 *
 * Seals are excluded: the hook writes one after every green turn,
 * AFTER the render, so counting them would put every healthy turn one
 * render behind its own seal, forever. Check 2 refuses to observe the
 * hook's write in space; this is the same rule in time.
 *
 * @returns {number} 0 when there is no event to show
 */
export function newestShown(events) {
  return events
    .filter((event) => event.ev !== "sealed")
    .map((event) => (event.at ? new Date(event.at).getTime() : 0))
    .reduce((a, b) => Math.max(a, b), 0);
}

/** The page's mtime in ms, 0 when there is no page. */
function pageTime(file) {
  return fs.existsSync(file) ? fs.statSync(file).mtime.getTime() : 0;
}

/** A shell-readable form of `args`, for a reason that names the command. */
function shown(args) {
  return args.map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg)).join(" ");
}

/**
 * Render the page when it is older than the newest event (skills#341).
 *
 * Runs before the checks. The command carries `--session-url` when the
 * session knows it, because a store holding several conversations
 * refuses to render without one, and `--transcript`, because the page
 * names the message it was rendered at.
 *
 * @returns {{ok: boolean, command: string, error?: string} | null}
 *   the render's outcome, or null when no render was due: no page is
 *   configured, the session is a probe, or the page is current
 */
export function renderIfStale(ctx) {
  if (!ctx.renderPath || probeExempt(ctx)) return null;
  const newest = newestShown(ctx.events);
  if (!newest || pageTime(ctx.renderPath) >= newest) return null;
  const args = [
    LEDGER,
    "--root",
    ctx.root,
    ...(ctx.sessionUrl ? ["--session-url", ctx.sessionUrl] : []),
    ...(ctx.transcript ? ["--transcript", ctx.transcript] : []),
    "render",
    "--out",
    ctx.renderPath,
    "--title",
    "Thread ledger",
  ];
  const command = `node ${shown(args)}`;
  const result = spawnSync(process.execPath, args, { encoding: "utf8", env: process.env });
  if (result.error) return { ok: false, command, error: String(result.error) };
  if (result.status !== 0) {
    return { ok: false, command, error: result.stderr.trim() || `exit ${result.status}, no output` };
  }
  return { ok: true, command };
}

/**
 * When this session last published the page as an artifact, in ms.
 *
 * DECISION:SCOPE — a publish is an `Artifact` tool call whose
 * `file_path` resolves to the rendered page; its time is the call's
 * transcript stamp. The call leaves no file evidence, so the transcript
 * is the only observer.
 *
 * @returns {number} 0 when the session never published the page
 */
export function lastPublish(transcriptText, renderPath) {
  const page = path.resolve(renderPath);
  let last = 0;
  for (const line of String(transcriptText).split("\n")) {
    if (!line.trim()) continue;
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    if (record?.type !== "assistant" || !record.timestamp) continue;
    const content = record.message?.content;
    if (!Array.isArray(content)) continue;
    for (const block of content) {
      if (block?.type !== "tool_use" || block.name !== "Artifact") continue;
      const file = block.input?.file_path;
      if (!file) continue;
      // DECISION:FALLBACK: a relative `file_path` on a record without `cwd`.
      // Missing: the directory the call resolved the path against.
      // In its place: the call is not read as a publish of the page.
      // Told: the check's detail says the session publishes no ledger artifact.
      // Test: "reads no publish from a relative path without a cwd" in test_render.mjs.
      if (!path.isAbsolute(file) && !record.cwd) continue;
      if (path.resolve(record.cwd ?? "/", file) !== page) continue;
      last = Math.max(last, new Date(record.timestamp).getTime());
    }
  }
  return last;
}

/**
 * Check 5 — the page shows the log, and a published page shows the page.
 *
 * The silent-render incident, twice over: a dead render workflow hidden
 * for 21 runs by hand-rendering, then the published artifact drifting
 * 15 events stale the moment a compaction dropped the habit. The hook
 * now renders, so this check fails only when that render failed, or
 * when the session publishes the page and the page changed after the
 * last publish. A session that publishes no ledger artifact is never
 * held to a republish.
 */
export function checkArtifactFresh(ctx) {
  if (!ctx.turnStart) {
    return { verdict: "unconfigured", detail: "no turn boundary to measure against" };
  }
  if (probeExempt(ctx)) return PROBE_EXEMPT;
  if (!ctx.renderPath) {
    return {
      verdict: "unconfigured",
      detail: "LEDGER_RENDER_PATH is unset — no rendered page was examined",
    };
  }
  if (ctx.render && !ctx.render.ok) {
    return {
      verdict: "fail",
      detail: `the hook's render failed: ${ctx.render.error.split("\n").pop()}`,
      reason: [
        "The turn is not complete until the ledger page renders. The Stop hook rendered it with",
        "",
        `  ${ctx.render.command}`,
        "",
        "and the render failed:",
        "",
        ...ctx.render.error.split("\n").map((line) => `  ${line}`),
      ].join("\n"),
    };
  }
  const newest = newestShown(ctx.events);
  if (!newest) {
    return { verdict: "pass", detail: "no events to show — nothing to render" };
  }
  let renderedAt = pageTime(ctx.renderPath);
  // Preflight runs before the Stop, which renders a stale page; the
  // republish it would then owe is owed against a page rendered now.
  if (ctx.preflight && renderedAt < newest) renderedAt = Date.now();
  if (renderedAt < newest) {
    return {
      verdict: "fail",
      detail: renderedAt
        ? `rendered page predates the newest event by ${Math.round((newest - renderedAt) / 1000)}s`
        : `nothing rendered at ${ctx.renderPath}`,
      reason:
        "The turn is not complete until the rendered ledger page is newer " +
        `than the newest event it should show. The Stop hook rendered it, and ` +
        `${ctx.renderPath} still predates the log.`,
    };
  }
  const published = lastPublish(ctx.transcriptText, ctx.renderPath);
  if (!published) {
    return { verdict: "pass", detail: "the page is current; this session publishes no ledger artifact" };
  }
  if (renderedAt > published) {
    return {
      verdict: "fail",
      detail: `the page changed ${Math.round((renderedAt - published) / 1000)}s after its last publish`,
      reason:
        "The turn is not complete until the published ledger artifact shows " +
        `the page the Stop hook rendered. ${ctx.renderPath} changed after this ` +
        "session last published it: republish the artifact from that file.",
    };
  }
  return { verdict: "pass", detail: "the published artifact is newer than the page" };
}
