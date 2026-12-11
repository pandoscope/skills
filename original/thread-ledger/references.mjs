// The turn's reference list (skills#342).
//
// Each thread active in the turn, and under it every ticket, pull
// request, commit and comment the turn named, as links in the
// shortcode form. `ledger references` prints it for the session to end
// its reply with, and the Stop hook's response check compares the
// reply's ending against it, so both read this one function. Header
// contract: `ledger.mjs`.

import {
  OPENING,
  activeThreads,
  forgeOf,
  knownPrs,
  ticketOf,
  ticketWrites,
  turnWork,
} from "./core.mjs";
import { gitOrNull } from "./store/io.mjs";
import { codesOf } from "./store/shortcodes.mjs";

/** The list's first line, so a reader can find it in a reply. */
export const HEADING = "**References this turn**";

/** The group for references no active thread claims. */
const UNTIED = "not tied to a thread";

const COMMENT_FRAGMENT = /^(?:issuecomment-|discussion_r|pullrequestreview-)\d+$/;

// One pass over prose, in order: a URL, a full `owner/repo#n`, a
// shortcode ref, a bare `#n`. Order matters, because a bare number
// takes its repository from the reference before it.
const TOKEN = new RegExp(
  [
    String.raw`(?<url>https?:\/\/[^\s<>()[\]]+)`,
    String.raw`(?<![\w.\/-])(?<full>[\w.-]+\/[\w.-]+)(?<fsig>[#!])(?<fnum>\d+)\b`,
    String.raw`(?<![\w\/#!])(?<short>[A-Za-z][\w-]*)(?<ssig>[#!])(?<snum>\d+)\b`,
    String.raw`(?<![\w#!\/&])#(?<bare>\d+)\b`,
  ].join("|"),
  "g",
);

const HASH = /(?<![\w\/@.-])[0-9a-f]{7,40}(?![\w-])/g;

function escapeRe(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** `text` with every match of `re` replaced by as many spaces. */
function blank(text, re) {
  return text.replace(re, (match) => " ".repeat(match.length));
}

/**
 * Resolve a commit hash across the session's clones.
 *
 * The formulation ruled on skills#126: a unique hit names the commit;
 * anything else names why not. The shortcode map, not the clone's
 * remote URL, names the repository — origin URLs come in shapes (ssh,
 * local mirrors) that no link should be derived from.
 *
 * @param {{name: string, path: string}[]} clones the session's clones
 * @param {object} config the waybill's shortcode map
 * @param {string} hash a hash as written, 7 to 40 hex digits
 * @returns {{fullName: string, full: string, clone: string} | {why: string}}
 *   the repository, the full hash and the clone's name, or why the hash
 *   resolves to no single commit
 */
export function commitOf(clones, config, hash) {
  const hits = clones.filter(
    (repo) => gitOrNull(repo.path, "cat-file", "-e", `${hash}^{commit}`) !== null,
  );
  if (hits.length === 0) return { why: "resolves in no clone" };
  if (hits.length > 1) return { why: `ambiguous — resolves in ${hits.length} clones` };
  const [repo] = hits;
  const repos = config.repos ?? config;
  const fullName = Object.values(repos).find((name) => name.split("/").pop() === repo.name);
  if (!fullName) return { why: `no shortcode maps to clone ${repo.name}` };
  const full = gitOrNull(repo.path, "rev-parse", `${hash}^{commit}`);
  return { fullName, full, clone: repo.name };
}

/** A forge URL pattern as a regex with named `repo` and `n` groups. */
function urlShape(pattern, base) {
  const body = escapeRe(pattern)
    .replace(escapeRe("{base}"), escapeRe(base))
    .replace(escapeRe("{repo}"), String.raw`(?<repo>[\w.-]+\/[\w.-]+)`)
    .replace(escapeRe("{n}"), String.raw`(?<n>\d+)`);
  return new RegExp(`^${body}(?:#(?<fragment>[^\\s]*))?$`);
}

/**
 * Build the turn's reference list.
 *
 * DECISION:SCOPE — the list reads the turn's WORK: the assistant's text
 * up to the turn's last tool call, the tickets its tool calls wrote to,
 * and the ledger's events. The reply after the last tool call is what
 * the list is attached to, so a reference only the reply names is not
 * listed, and its form fails nothing (skills#342).
 *
 * DECISION:SCOPE — a reference belongs to the thread whose ticket or
 * pull request it is; failing that, to the one active thread when there
 * is only one; failing that, to a "not tied to a thread" group. A bare
 * `#n` takes its repository from the reference written before it in the
 * same block of text, else from the active threads' tickets when they
 * name one repository; a bare number with neither is listed unlinked.
 *
 * @param {object} turn
 * @param {object[]} turn.events the store's events
 * @param {string} turn.session this conversation's log name
 * @param {Date|null} turn.turnStart where the turn began
 * @param {string} turn.transcriptText the transcript JSONL
 * @param {{name: string, path: string}[]} turn.clones where commits are looked up
 * @param {object} turn.config the waybill's shortcode map
 * @returns {string} the list in markdown, without a trailing newline;
 *   empty when the turn touched no thread and named no reference
 */
export function referenceList({ events, session, turnStart, transcriptText, clones, config }) {
  if (!turnStart) return "";
  const threads = [...activeThreads(events, session, turnStart)];
  const start = turnStart.getTime();
  const openedNow = new Set(
    events
      .filter((event) => event.anchor?.session === session)
      .filter((event) => event.at && new Date(event.at).getTime() >= start)
      .filter((event) => OPENING.includes(event.ev))
      .map((event) => event.thread),
  );
  const { repos, url, base, patterns } = forgeOf(config);
  const codes = codesOf(config);
  const canonical = new Map(Object.values(repos).map((repo) => [repo.toLowerCase(), repo]));
  const repoOf = (name) => canonical.get(name.toLowerCase()) ?? name;
  const prs = knownPrs(events);

  /** A ticket or pull request item; `sigil` is `!` for a known PR. */
  const ref = (repo, sigil, n) => {
    const kind = sigil === "!" || prs.has(`${repo}#${n}`) ? "!" : "#";
    const link = url(kind, repo, n);
    const label = `${codes[repo] ?? repo}${kind}${n}`;
    return { key: `${repo}#${n}`, url: link, label, line: `[${label}](${link})` };
  };
  const parse = (text) => {
    const at = /^(.+)#(\d+)$/.exec(text ?? "");
    return at ? ref(repoOf(at[1]), "#", Number(at[2])) : null;
  };

  // What each thread owns: its ticket and every pull request it recorded.
  const owned = new Map();
  for (const slug of threads) {
    const items = [parse(ticketOf(events, slug))];
    // A recorded `pr` is in `knownPrs`, so `parse` gives it the `!` sigil.
    for (const event of events) {
      if (event.thread === slug && event.pr) items.push(parse(event.pr));
    }
    owned.set(slug, items.filter(Boolean));
  }
  const ticketRepos = new Set([...owned.values()].flat().map((item) => item.key.replace(/#\d+$/, "")));
  const fallbackRepo = ticketRepos.size === 1 ? [...ticketRepos][0] : null;

  const ticketShape = urlShape(patterns.ticket, base);
  const prShape = urlShape(patterns.pr, base);
  const commitShape = new RegExp(`^${escapeRe(base)}/(?<repo>[\\w.-]+/[\\w.-]+)/commit/(?<sha>[0-9a-f]{7,40})$`);

  const named = [];
  for (const block of turnWork(transcriptText, turnStart)) {
    // Fenced blocks are quoted material; a link's label repeats its URL.
    const prose = blank(block, /```[\s\S]*?```/g).replace(
      /\[([^\]\n]*)\]\(([^()\s]+)\)/g,
      (whole, label, target) => `${" ".repeat(label.length + 2)}(${target})`,
    );
    const items = [];
    let context = null;
    for (const match of blank(prose, /`[^`\n]*`/g).matchAll(TOKEN)) {
      const g = match.groups;
      if (g.url) {
        const target = g.url.replace(/[.,;:!?'"]+$/, "");
        const ticket = ticketShape.exec(target) ?? prShape.exec(target);
        const commit = commitShape.exec(target);
        if (ticket) {
          const { repo, n, fragment } = ticket.groups;
          const item = ref(repoOf(repo), prShape.test(target) ? "!" : "#", Number(n));
          context = repoOf(repo);
          if (fragment && COMMENT_FRAGMENT.test(fragment)) {
            const line = `[${item.label} comment](${target})`;
            items.push({ pos: match.index, key: item.key, url: target, line });
          } else {
            items.push({ pos: match.index, ...item });
          }
        } else if (commit) {
          items.push({ pos: match.index, hash: commit.groups.sha });
        }
      } else if (g.full) {
        context = repoOf(g.full);
        items.push({ pos: match.index, ...ref(context, g.fsig, Number(g.fnum)) });
      } else if (g.short && repos[g.short]) {
        context = repos[g.short];
        items.push({ pos: match.index, ...ref(context, g.ssig, Number(g.snum)) });
      } else if (g.bare) {
        const repo = context ?? fallbackRepo;
        items.push(
          repo
            ? { pos: match.index, ...ref(repo, "#", Number(g.bare)) }
            : { pos: match.index, key: null, url: `#${g.bare}`, line: `#${g.bare} (no repository named)` },
        );
      }
    }
    // Inline code IS read for hashes: prose habitually backticks a SHA.
    for (const match of blank(prose, /https?:\/\/[^\s<>()[\]]+/g).matchAll(HASH)) {
      if (/[a-f]/.test(match[0])) items.push({ pos: match.index, hash: match[0] });
    }
    named.push(...items.sort((a, b) => a.pos - b.pos));
  }
  for (const written of ticketWrites(transcriptText, turnStart)) named.push(parse(written));

  const resolved = named.flatMap((item) => {
    if (!item.hash) return [item];
    const commit = commitOf(clones, config, item.hash);
    if (!("full" in commit)) return [];
    const link = `${base}/${commit.fullName}/commit/${commit.full}`;
    const label = `${codes[commit.fullName] ?? commit.fullName}@${item.hash.slice(0, 7)}`;
    return [{ key: null, url: link, line: `[${label}](${link})` }];
  });

  // Group, each URL once, in the order first named.
  const groups = new Map(threads.map((slug) => [slug, [...owned.get(slug)]]));
  const untied = [];
  const seen = new Set([...groups.values()].flat().map((item) => item.url));
  for (const item of resolved) {
    if (seen.has(item.url)) continue;
    seen.add(item.url);
    const owner = threads.find((slug) => owned.get(slug).some((own) => own.key === item.key));
    const slug = owner ?? (threads.length === 1 ? threads[0] : null);
    if (slug) groups.get(slug).push(item);
    else untied.push(item);
  }
  if (!threads.length && !untied.length) return "";

  const lines = [HEADING, ""];
  for (const slug of threads) {
    lines.push(openedNow.has(slug) ? `- new thread: ${slug}` : `- ${slug}`);
    for (const item of groups.get(slug)) lines.push(`  - ${item.line}`);
  }
  if (untied.length) {
    lines.push(`- ${UNTIED}`);
    for (const item of untied) lines.push(`  - ${item.line}`);
  }
  return lines.join("\n");
}
