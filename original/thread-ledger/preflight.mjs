// The same heartbeat, run as a linter before the turn ends (skills#126).
//
// Invoked as a tool call — `node heartbeat.mjs --preflight --draft
// <file> [--fix]` — it runs every check against observed state with the
// draft standing in for the response, prints every verdict, and exits 1
// when a check would fail. An unlinked reference in the draft's body is
// reported, and linked with `--fix`, but fails nothing, as it fails
// nothing at the Stop (skills#355). It never seals, never blocks, and never
// writes ledger events, summaries, or waivers: preflight reports, the
// agent does the work. `--fix` is the one write it owns, and it edits
// notation only — refs to their canonical linked forms, commit hashes
// to commit links — in the draft file and nowhere else.
//
// Header contract: `heartbeat.mjs`.

import fs from "node:fs";
import path from "node:path";
import process from "node:process";

import { knownPrs } from "./core.mjs";
import { runChecks } from "./checks/index.mjs";
import { context } from "./context.mjs";
import { logCompliance } from "./compliance.mjs";
import { commitOf, readersOf } from "./references.mjs";
import { readCache } from "./references/cache.mjs";
import { repliesIn } from "./references/named.mjs";
import { readOrders } from "./references/orders.mjs";
import { refViolations } from "./references/prose.mjs";
import { emptyRecord, recordOf } from "./references/recognize/index.mjs";
import { readShortcodeMap, waybillOf } from "./store/shortcodes.mjs";

/** A commit hash as a link to its repository's commit page, or why not. */
function resolveHash(clones, config, hash) {
  const commit = commitOf(clones, config, hash);
  if (!("full" in commit)) return commit;
  const base = config.forge ?? "https://github.com";
  return { link: `[${commit.clone}@${hash}](${base}/${commit.fullName}/commit/${commit.full})` };
}

/**
 * What the reference list reads the draft with (skills#411): the
 * session's commit reader and the waybill clone's orders, and what the
 * replies of the session's earlier turns named. So the check reads the
 * draft as the list does.
 *
 * @returns {{env: object, record: {keys: Set<string>, repos: Set<string>}}} the record is
 *   empty before the first turn boundary
 */
function listReading(ctx, config) {
  const cache = readCache(ctx.root);
  const { orders } = readOrders(waybillOf(ctx.root));
  const env = readersOf(config, ctx.clones, orders, cache);
  if (!ctx.turnStart) return { env, record: emptyRecord() };
  return { env, record: recordOf(repliesIn(ctx.transcriptText, { from: null, to: ctx.turnStart }), env, cache) };
}

/**
 * Lint the draft's notation, optionally repairing it.
 *
 * Fenced blocks are quoted material and stay untouched; existing
 * markdown links are already spoken for. Inline code is scanned for
 * commit hashes ONLY — prose habitually backticks a hash, so for this
 * one rule the code-span exemption would be the escape hatch rather
 * than the protection (skills#126, 2026-08-20 incident) — while ref
 * style inside inline code stays exempt as everywhere else. A fix
 * rewrites each reference where it stands, so one number written twice
 * with two meanings gets two repairs (skills#411).
 */
function lintDraft(text, ctx, config, fix) {
  const findings = [];
  const { env, record } = listReading(ctx, config);
  const violations = refViolations(text, config, knownPrs(ctx.events), record, env).filter(
    (violation) => violation.canonical && !violation.link,
  );
  let fixed = text;
  if (fix) {
    for (const violation of [...violations].sort((a, b) => b.at - a.at)) {
      fixed = fixed.slice(0, violation.at) + violation.canonical + fixed.slice(violation.at + violation.token.length);
    }
  }
  const scanHashes = (piece) =>
    piece.replace(/(`?)\b([0-9a-f]{7,40})\b(`?)/g, (whole, open, hash, close) => {
      if (!/[a-f]/.test(hash) || open !== close) return whole;
      const resolved = resolveHash(ctx.clones, config, hash);
      if (!resolved.link) {
        findings.push({ token: hash, why: resolved.why });
        return whole;
      }
      if (!fix) {
        findings.push({ token: hash, why: `bare commit hash → ${resolved.link}` });
        return whole;
      }
      return resolved.link;
    });
  const out = fixed
    .split(/(```[\s\S]*?```)/)
    .map((block, fence) => {
      if (fence % 2) return block;
      return block
        .split(/(\[[^\]\n]*\]\([^()\s]*\))/)
        .map((part, link) => (link % 2 ? part : scanHashes(part)))
        .join("");
    })
    .join("");
  return { text: out, findings, changed: out !== text };
}

/**
 * Run every check advisorily against the draft.
 *
 * @returns {number} 1 when a check would fail, else 0 — an unlinked
 *   reference in the draft is reported and never sets it
 */
export function preflight(input, opts) {
  const ctx = context(input);
  ctx.preflight = true;
  let config;
  try {
    config = readShortcodeMap(ctx.root).config;
  } catch (error) {
    // A second or unreadable map (pandoscope/pandoscope#61): stop and name it,
    // rather than lint and check the draft as if the session had no map.
    process.stderr.write(`preflight: ${/** @type {Error} */ (error).message}\n`);
    return 1;
  }
  const findings = [];
  if (opts.draft) {
    let draftText = fs.readFileSync(opts.draft, "utf8");
    if (config) {
      const linted = lintDraft(draftText, ctx, config, Boolean(opts.fix));
      findings.push(...linted.findings);
      if (opts.fix && linted.changed) {
        fs.writeFileSync(opts.draft, linted.text, "utf8");
        draftText = linted.text;
      }
    }
    ctx.assistantText = draftText;
  }
  const verdicts = runChecks(ctx);
  const failed = verdicts.filter((verdict) => verdict.verdict === "fail");
  for (const verdict of verdicts) {
    process.stdout.write(`${verdict.verdict.padEnd(12)} ${verdict.check} — ${verdict.detail}\n`);
  }
  for (const verdict of failed) {
    if (verdict.reason) process.stdout.write(`\n${verdict.check}:\n${verdict.reason}\n`);
  }
  for (const finding of findings) {
    process.stdout.write(`\ncommit-ref: ${finding.token} — ${finding.why}\n`);
  }
  logCompliance(
    ctx,
    verdicts.map(({ check, verdict, detail }) => ({ check, verdict, detail })),
    "preflight",
    failed[0]?.check ?? null,
  );
  return failed.length ? 1 : 0;
}
