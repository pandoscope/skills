---
name: thread-ledger
description: Records a session's open work as append-only events in the session-memory store, and renders the watchable view. Use when a session's progress must be visible outside it — an orchestrator tracking parallel threads, or a worker or review run reporting where it got to.
---

# Thread Ledger

A session's record of what is open, how far along it is, and what it
waits on. Append-only events in the session-memory store named by
`SESSION_MEMORY_URL`, rendered as a page anyone can watch.

Where this is in force it **replaces the native task list**. Do not
maintain both: two trackers drift, and the one being watched is the
one that lies.

## What a thread is, by session

The schema does not change by role; what counts as a thread does.

| Session | A thread is |
| --- | --- |
| **orchestrator** | one line of work the principal opened — usually several at once, with `deps` between them |
| **worker** | the ticket it was fired on, plus anything it split off (`parent`) |
| **review** | the PR under review; `blocked on: external` while it waits for the fix session |

A worker run typically opens one thread and closes it. That is worth
doing anyway: it is the only place its progress is visible while it is
running, and the only record of *why* it stopped once it is gone.

## When to append

Whenever thread state changes — then republish at the end of
the turn. Where `heartbeat.mjs` is installed a turn that changed a
declared thread and did not append cannot end; where it is not, the
harness's task-tool reminder is the cue, and priming is the fallback
measured insufficient here.

| Moment | Event |
| --- | --- |
| A thread starts | `opened` |
| Measurable movement | `progress` with `pct` and a one-line `note` |
| Waiting on something | `blocked` with `on` and `what` |
| That something arrives | `unblocked` |
| Deferred deliberately | `parked` with a named `trigger` |
| A conversation thread became work | `promoted` with its ticket |
| The ticket no longer says what the session knows | `stale` with `what` changed |
| The ticket has been brought back in line | `synced` |
| The priorities on a live thread were wrong | `reprioritized` with the corrected `deps`, `urgency` or `importance` |
| Finished | `completed` |
| Abandoned | `dropped` with why |
| Finished thing needs more work | `reopened` |

`blocked` and `unblocked` take `--subject`: a ticket, a pull request `o/r!n` or an order id
([skills#392](https://github.com/pandoscope/skills/issues/392)), as in `--subject o/r#2 --on o/r#1 --what "needs #1"`.

`sealed` is the one kind you never write: `heartbeat.mjs` appends it
when a turn's checks are green. It describes the log rather than any
thread, so it carries no thread at all.
Each seal carries a `diligence` digest the hook computes from its own
compliance log — the stretch since the previous seal, never a window
anyone chooses — and the stretch's raw per-Stop records flush to
`diligence/<session>.jsonl` in the store beside it.
The digest is computed, never typed:
a seal composed by hand about the turn's own conduct would be
self-report, and the recorder has no flag that reaches the field.
The hook then pushes the store itself (seal phase 3): the checks gated
the seal — the rendered page among them — and the seal gates the push,
so no manual store push belongs in any turn. A store that is not a git
clone, or a push the network refuses, is left for the next seal's push
to sweep; the SessionStart clone report and the store's CI tail guard
observe that gap.

Splitting a thread: `opened` the children with `parent` set to the
original's slug. The parent keeps its own lifecycle.

## Rules the recorder enforces

It rejects rather than warns, so a mistake fails at write time
instead of surfacing as a wrong page later.

- **Every thread references a forge ticket or is tagged
  `conversation_only`** — exactly one. The board is where work lives;
  the ledger is conversation state. Promotion runs one way only.
- **`parked` requires a named trigger.** A revisit condition nobody
  can check is a revisit that never happens — and the rendered page
  is what observes it.
- **Illegal transitions fail loudly.** `completed → completed` is
  rejected; `completed → reopened → completed` is fine. Validation
  runs against every session's events, so a later session can
  continue a thread an earlier one opened.
- **`stale` needs a ticket and a `what`.** A conversation-only thread
  has nothing to be out of date, and the prompt the marker generates is
  only as useful as the sentence naming what the ticket is missing.
  Marking stale twice, or syncing a current ticket, is rejected.
- **`promoted`, `stale`, `synced` and `reprioritized` are metadata,
  not moves.** The first three record what happened to the *ticket*;
  `reprioritized` corrects the thread's own `deps`, `urgency` or
  `importance`. Neither kind says anything about whether the work is
  blocked, so all four are legal wherever the thread is live and leave
  the work state untouched. Inside the state machine, filing a ticket
  for a blocked thread would have forced a false `unblocked` into the
  log — and priorities, which fold only on opening events, could never
  be corrected at all.
- **`at` and `anchor` are recorder-owned.** Supply them and they are
  overwritten — code determines them more accurately than an agent
  estimating.
- **The store is worked on its default branch.** An append pushes
  `HEAD` there, so a clone left on any other branch would publish that
  branch's commits unreviewed the moment a routine append ran
  (measured: skills#76). The recorder refuses before writing anything;
  reconcile the clone onto the default branch and re-run.

## The heartbeat

`heartbeat.mjs` sits beside `ledger.mjs` and runs as a `Stop` hook.
It checks a finished turn against **observed state only** — files on
disk, git, the ledger log — and either seals the turn or blocks it
once. There is no self-report tier: a checklist filled in by the agent
that did the work is another claim from the context that already
believed the work happened.

Your part is one declaration per turn, written ONLY through the
validated writer — never by editing any file by hand; where the
declaration lives is the writer's business, and a malformed one fails
here with the correction in the error instead of as a Stop-hook block:

```bash
node ledger.mjs declare --reviews none --tickets my-org/skills#56
```

`--rulings slug-a` adds a rulings declaration; each
`--no-update "<target> <reason>"` adds a per-ticket waiver (a target
without a reason is refused). The verb needs no store or identity — it
is the one command that must work when everything else is
misconfigured.

Threads are **not declared**: the heartbeat observes which threads got
events this turn from the ledger itself, so the observation IS the
claim. Append the event and the turn's threads follow; a turn that
committed to a clone while appending nothing fails `ledger-event` on
that observation alone.

Every check is a mechanical diff of the declaration and the observed
state against what was written and pushed. When one fails,
the block reason states the completion criterion and the exact
command — run it and end the turn; it is never a prompt to start new
work.

The hook blocks once per reason, not once per turn. A re-fire that
fails a check the block never named earns one more block, up to three
per turn, because that is a wall the model has not been told about
rather than a reason it ignored. Past that the turn is released
**unsealed** and says so on stderr: a released turn is not a passed
one, and the store's unsealed tail is the durable record of it.

The `reviews:` line is the declared half of a standing habit: wherever
a check has a blind spot, the model declares and the observer
cross-checks. Its states are `none`, `read`, `persisted` and
`nothing-to-persist`. A declaration can widen detection — declaring
`none` over a transcript that fetched footer-less comment bodies
fires, and so does claiming `persisted` over untouched stores — but it
never greens the check: only an observed memory write does that. The
explicit waiver, `nothing-to-persist`, passes as a logged claim, so
declining to persist is a visible act rather than a silence.

The seal, the verdict log and the environment contract are code,
documented where they live: the header of `heartbeat.mjs`. The check
list is `checks/index.mjs` — the priority order in one place, each
check with its own module beside it.
The installer configures them; a misconfiguration is logged, never
passed.

**A clone behind its branch is reconciled, never forced.** The command
the hook offers is `merge --ff-only`: it succeeds for a plain rollback
and fails loudly for a real divergence. Forcing the push instead is the
step that turns a recoverable state into lost work.

**Nothing outgoing carries a blocked term.** `scan.mjs` is the shared
scanner (skills#46, check 7): built-in terms are the store URL values,
taken from the environment automatically; user terms come from
`PUSH_BLOCKLIST`, `|`-separated and optional by design (a literal `|`
in a term is not expressible — reserved). The scan covers what would
LEAVE for another repository — commits on no remote, tracked changes a commit would sweep up —
never untracked files, the environment, the memory stores or the waybill (skills#337, skills#339):
a clone whose `origin` names a store URL variable's owner/repo is skipped,
and so is the waybill's clone, found by both lookups that find it (skills#351):
the shortcode map's (`WAYBILL_ROOT`, else `waybill` beside the store)
and the result file's (`waybill` under `HEARTBEAT_REPO_ROOT`, else `SESSION_ROOT`),
because the stores and the waybill are private.
A clone that neither lookup names is scanned, whatever its name.
A term may live there, it must only never leave. It runs before the pushed
check so a hit blocks before any push instruction, and every report
names the term's SOURCE, never its value — the confirm commands count
matches rather than printing them.

**What a review decided is persisted, not just read.** The truth
source is the attribution-footer contract (skills#46, check 14): a
fetched comment body without the footer was written by a human, and a
human's review answers must not live only in a transcript the
container discards. Either memory store counts as persisted — "not
lost" beats "right cabinet" — and the match is coarse by ruling:
human comments in, zero memory writes out, fires once. The footer
heuristic alone only observes; what blocks is the mechanical side —
the `reviews:` declaration against the stores, or a declaration the
transcript contradicts.

With `AGENT_ACCOUNTS` set (comma-separated forge logins the agent
posts as), authorship beats the footer as the discriminator, and the
contract itself is guarded: a footer on a foreign account, or an
agent account posting bare, fails loudly — every footer-based reading
is suspect while either holds. Opt-in by construction: no variable,
no account check.

**Every ticket the turn declared heard about it.** The declared
`tickets:` set diffs against issue-writing tool calls in the
transcript (skills#46, check 4) — reading a ticket is not updating
it. A `gh api` call in a Bash command writes ticket n when gh sends it
with POST, PATCH or PUT to `repos/<owner>/<repo>/issues/<n>` or its
`comments` path
([skills#353](https://github.com/pandoscope/skills/issues/353)).
A POST to `repos/<owner>/<repo>/issues` creates a ticket,
and a create writes every ticket its output links for that repository,
or, when its `--jq` selects `.number`, the bare number it prints.
One Bash call can hold several creates, and each one counts;
bare numbers pair with the `.number` creates in command order,
and a number no create printed writes nothing
([skills#367](https://github.com/pandoscope/skills/issues/367)).
The per-ticket escape is a `no-update: <owner/repo#n> <why>` line
in the same summary file: logged as a claim, never verified, so
declining to update is a visible act rather than a silence.

**Every ruling the turn declared is a record.** A `rulings:` line
names the slugs the principal ruled on (skills#46, check 8); each one
must appear in a decisions/ filename that arrived this turn.
Mechanical, so it blocks; the accepted blind spot (ruling E10) is the
ruling never declared. The grilling check (13) stays observe-first:
the invocation is mechanical, but answers arrive in waves over later
turns and records land when the rulings settle — a
blocking check would fire between waves, so it only logs what it
sees until the compliance data earns it more.

**The remind tier (checks 10 and 11).** Work that completes with a
PR owes the corpus a kata: the trigger is mechanical, the adequacy is
not, so the hook reminds exactly once per thread — the fresh-incident
moment is when a kata is cheap — and afterwards records only the
claim.
The trigger is a `completed` event with a PR that this session wrote in
the turn; the close-loop's completions are not the turn's
([skills#367](https://github.com/pandoscope/skills/issues/367)).
A question-shaped close without a `blocked` event is observed
and never blocked on: the detector is imperfect by admission, and an
imperfect detector is measured before it may nag.

**A ledger conflict is resolved by union — `--ours`/`--theirs` are
never valid.** The log is append-only and both sides are real events,
so the only correct merge keeps every line in stamp order; the recorder
does that on a lost push. Picking a side deletes someone's
published event, and `git checkout --theirs .` deletes them wholesale
(measured: skills#79). The store's CI guard (`ledger guard`) rejects
any push that removes a ledger or diligence line, and the recorder
refuses a push whose merge would land a transition the union forbids —
when that happens, the event is withdrawn and the message says what to
re-append. Deleting a published line is never a legal edit;
re-appending is the only legal repair.

**A decision marked this turn is recorded this turn.** When a commit
adds a `DECISION` marker, the decision store gets its record before the
turn ends: the reasoning is free to write while you still hold it and
cannot be reconstructed later, and a reconstructed prediction scores
nothing. A marker already in the tree is an earlier turn's debt, not
this one's — and *this turn* is measured by when a commit was AUTHORED,
which survives rebase and merge, so landing an old branch never bills
its markers to the turn that merged it. Only the *marked* half is
mechanized — judging what deserves a marker stays with you.

**Never re-open a recorder session that is already open.** `record.py
open` mints a new session branch every time it runs, stranding the
records committed on the branch it replaces. The hook reads the
recorder's own state and offers the command that matches it.

**A spawned session is checked against what it was spawned for.**
With `REINSET_ANSWERS` naming the composer's answers file
([skills#179](https://github.com/pandoscope/skills/issues/179) §3), a
ticket the turn declares outside the spawner's `passed.tickets` is
printed as drift — declared ticket, passed list, origin — and never
blocked: the passed list is the spawner's claim, the ledger is the
record (D5). A principal-origin session has no passed list and no
drift; a named file that does not exist yet is the ordinary first
Stop and reads as nothing. A session whose resolved role is `probe`
is exempt from `ledger-event` and `artifact-fresh`: it does one
commit and one answers file, and the ledger and the artifact are its
orchestrator's ([skills#181](https://github.com/pandoscope/skills/issues/181)).

**The shape of the work is checked, shadowed first (skills#192).** Three
checks read the working-branch rules from the judged clone's own
`.github/reference-keywords.json` — the branch pattern, the canonical
keywords, the forge's native ones — and from commitlint's grammar: a
clone committed to this turn sits on a `claude/<code><ticket>…-<desc>`
branch, its commits this turn carry conventional headers (`fixup!`,
`squash!` and a git-made `Revert` included) with no merge on the
branch, and every tracker body the transcript shows posted renders as
written — canonical keywords only, no angle-bracket placeholder outside
code, no hard-wrapped paragraph, every branch ticket referenced. The
stores are never judged by these rules. Each ships **shadowed**: a
failure lands in the compliance log as `shadow`, is never blocked on,
never seals a fired count into a digest, and the diligence report
counts it per check as the rate that argues for arming it. Arming is
dropping the flag in the check table, with the kata that pins the
block's wording. A check enters the table only with its accepted
forms — the spellings its rule allows, in
`tests/original/reminder-heartbeat/test_forms.mjs` — because the
driver lab refused correct work three times over forms the rule text
permitted.

**The hook renders the page; you republish it.** The render takes no
argument a session could add, so the Stop hook runs it itself whenever
the page at `LEDGER_RENDER_PATH` is older than the newest event
([skills#341](https://github.com/pandoscope/skills/issues/341)).
`artifact-fresh` blocks only when that render fails, with the command
the hook ran and its error, or when this session publishes the page as
an artifact and the page changed after the last publish: the publish is
a tool call, so it stays yours. A page that rendered and is still older
than an event, because the event's writer stamps with a clock that runs
ahead, fails nothing
([skills#355](https://github.com/pandoscope/skills/issues/355)). A session that publishes no ledger
artifact is never held to a republish.

**The reply ends with the turn's reference list.** As the turn's last
step, run

```sh
node "$LEDGER" references --repos "$HEARTBEAT_REPO_ROOT"
```

and end the reply with two parts: the attention lines — what the
principal must read or answer this turn, and nothing that is only
information — and the command's output, verbatim
([skills#342](https://github.com/pandoscope/skills/issues/342)).

The list has two parts
([skills#365](https://github.com/pandoscope/skills/issues/365)).
The command writes the first to `LEDGER_OPEN_PATH`, else `open-in-session.md` under `--repos`,
and prints a line naming it and its ticket count, then **This turn**
([skills#394](https://github.com/pandoscope/skills/issues/394)).
The file goes in its work tree's `.git/info/exclude`; a failed write is said there and fails nothing,
and a failed exclude entry is said as such.
**Open in the session** lists each thread this session wrote to that the ledger does not hold as finished.
Under a thread stands each open ticket,
under a ticket its build order and each of its open pull requests,
and under a pull request each order placed for it whose waybill pull request is open.
A ticket's open pull request stands under it when its body closes or advances it, though neither the ledger nor an order names it
([skills#384](https://github.com/pandoscope/skills/issues/384), [skills#387](https://github.com/pandoscope/skills/issues/387)).
A pull request stands in full under every listed ticket it closes,
and under every listed ticket it only advances in the short form `[XXX!n](url) (advances)`: the link and the word, without state and title.
Its orders stand under its full line, or, where it closes no ticket and stands only in the short form, under its first short line.
Under a ticket, the build order comes first, then the pull requests in full, then those in the short form.
Under a pull request, its review orders come first, then its fix orders, then any other.
**This turn** shows the same tree, cut to what the turn's work named, whatever its state.
An event the turn appended names the ticket and pull request it records, not what its thread owns
([skills#376](https://github.com/pandoscope/skills/issues/376)).
A named ticket brings all its pull requests and their orders.
A named pull request stands alone under its ticket, with its orders.
A named order stands alone under its ticket and pull request.
A commit, a comment, or a pull request whose body names no ticket stands directly under its thread.
A thread opened this turn reads `new thread: <slug>`.
A turn that named nothing gets the line "Nothing named this turn."

Each ticket and pull request gets a line with its state in capitals, its link in the shortcode form and its title:
`XXX#n` for tickets, `XXX!n` for PRs, `XXX@<hash>` for commits.
A line's text without the URL has a budget of 72 characters at the ticket's level and 4 fewer per level below;
a longer title is cut at a word boundary and ends in "…"
([skills#391](https://github.com/pandoscope/skills/issues/391)).
An order's line links the order's name to its waybill pull request.
It opens with `PLACED` while its branch holds no result file, `RUNNING` while the result file says `incomplete`,
`DONE` once it says `complete`, and `CLOSED` once its waybill pull request is closed.
A finished review's line ends with its finding count, such as `- no finding`.
A build order is `DONE` once a pull request comes from its work branch, `claude/<code><n>-implement-<k>`.
Where the order's result file names a session, an arrow and the session's link follow.
An order without a waybill pull request reads `<name> - no pull request`, and only **This turn** shows it.
The command reads an order's `subject` and `tickets` from the branch `order/<name>` of the waybill clone.
A pull request belongs to the first ticket its body closes with `CLOSES` or `FIXES`,
and only when it closes none to the first ticket it names with `ADVANCES`.
That ticket's line holds the pull request's orders, and a turn that names the pull request shows it under that ticket alone.
An order's `role` and `pass` say whether it is a review or a fix.

Nobody merges an order, so a finished order stays open until a session closes it
([skills#384](https://github.com/pandoscope/skills/issues/384)).
When an order's work has merged or was folded into its parent pull request, or a review's result was read and answered, the session that placed the order closes its waybill pull request.
A closed ticket that is listed only because of an open order is the sign of an order to close.

Titles and states come from the store's cache, `cache/references.json`, which no commit carries.
The command reads a reference with `gh api` when it first appears,
and once per turn refreshes what the cache holds as open, with one list request per repository.
That list reaches back to the opening of a ticket no list has covered yet,
and brings each open pull request whose body closes or advances a cached ticket, of any repository.
Each refresh also lists open pull requests of the clones under `--repos` the shortcode map knows: one list request per clone, one more per further hundred
([skills#402](https://github.com/pandoscope/skills/issues/402)).
The waybill's clone is not asked: its many open pull requests are orders, listed by their own means.
A pull request stays unlisted in a repository not cloned with nothing open in the list.
A cache of an earlier layout is dropped once; its references are read again.
A reference the forge cannot find is left out; the cache keeps the miss, so later runs do not ask.
A build order's work branch comes from one `pulls/<n>` read per candidate pull request, cached for good.
`LEDGER_BUILD_LOOKUP=off` turns that read off; a cached head still counts, and an order without one stays `RUNNING`.
A failed read leaves the order `RUNNING`, is named on stderr and is not cached; after a rate limit the run reads no further head
([skills#395](https://github.com/pandoscope/skills/issues/395)).
`LEDGER_BUILD_LOOKUP_NOT_FOUND=quiet` keeps a "Not Found" answer to that read off stderr, and only that
([skills#399](https://github.com/pandoscope/skills/issues/399)).
Both match in any case; an unknown value keeps the default and is named on stderr.
Set them, like `LEDGER_OPEN_PATH`, where the session's hooks and this command see them:
in the environment's variables, or the `env` block of `settings.json`
([skills#401](https://github.com/pandoscope/skills/issues/401)).
Without gh the command fails.

The turn's work is the text up to the turn's last tool call, the tickets
its tool calls wrote to, and the ledger's events; the reply after it is
what the list is attached to.
A thread is active in the turn when this session wrote an event to it
in the turn; another session's events and the close-loop's do not make
it active, even when a pull brings them in stamped inside the turn
([skills#353](https://github.com/pandoscope/skills/issues/353)).
One function, `turnEvents`, decides which events are the turn's,
for the reference list and for every check that reads them
([skills#367](https://github.com/pandoscope/skills/issues/367)).
A turn that touched no thread and named no reference owes no list.
After the hook has blocked, the command still lists the whole turn:
the hook's feedback reaches the transcript as a user turn,
so the command takes the turn's start from the same boundary as the hook,
the one the blocking Stop recorded
([skills#360](https://github.com/pandoscope/skills/issues/360)).

The Stop hook builds the same list from the cache, without asking the forge;
a reply passes when its **This turn** names every reference of the hook's.
It writes the open file on every Stop; a failed write is named in its detail and blocks nothing
([skills#401](https://github.com/pandoscope/skills/issues/401)).
A title or a state that differs fails nothing.
A reference left out blocks once, and the reason carries the finished list for one short closing message.
The form of the references in the reply's body fails nothing.

The shortcodes are defined once, in the waybill's `shortcodes.json`
(pandoscope/pandoscope#61), read from the session's waybill checkout:
`WAYBILL_ROOT`, else `waybill` beside the store. That file is either a
flat shortcode → `owner/repo` map (GitHub assumed) or structured —
`{forge, patterns: {ticket, pr}, repos}`, patterns interpolating
`{base}`/`{repo}`/`{n}` — so the forge is org configuration, and no
vendor is named in code.
Without a waybill checkout the check reports unconfigured and says where it looked.
A map in the store beside it (`config/shortcodes.json` or `repo-codes.json`) fails every reader.
A waybill map that does not parse, or is not an object, fails the response check and render.

### Preflight — the same checks as an in-turn linter

Before ending a turn, run the heartbeat over the draft instead of
waiting for the Stop hook to grade the posted reply:

```sh
node heartbeat.mjs --preflight --draft <file> [--fix] <<< '<hook JSON>'
```

Preflight runs every check against observed state with the draft
standing in for the response, prints every verdict, and exits 1 when
a check would fail — a report, never a gate. It does not seal, does
not block, and writes no ledger events, summaries, or waivers:
preflight reports, the agent does the work. Each round lands in the
compliance log with outcome `preflight`, excluded from cycle counting,
so lint runs neither spend the Stop hook's block budget nor displace
the cycle-1 baseline; the dojo mines those traces for katas rather
than any round auto-minting one. Iterate until clean or converged —
same bound as the block cap — and on non-convergence post anyway,
naming what is still failing.

`--fix` is the one write preflight owns, and it edits notation only,
in the draft file and nowhere else: bare refs become their canonical
linked shortcode forms, and commit hashes resolve across the session's
clones — a hash `git cat-file -e` finds in exactly one clone becomes a
link to that repo's commit page via the shortcode map; anything else
is left in place and reported. Without `--fix` preflight reports the
same references. A reported reference never sets the exit code, as it
fails nothing at the Stop
([skills#355](https://github.com/pandoscope/skills/issues/355)). Inline code IS scanned for commit
hashes — prose habitually backticks a SHA, so there the code-span
exemption would be the escape hatch rather than the protection —
while fenced blocks stay quoted material, exempt as everywhere else.

## Diligence

`diligence.mjs` reports what the reminders cost against what they buy.
[diligence.md](diligence.md) describes the report, its disputes, and the page's stretches.

## Reconciling against the world

The checks are turn-local by design; nothing in the hook queries the
tracker, and a merge usually happens outside any turn. Reconciliation
therefore lives in two report-only tools, and neither can write:

- **`merged-report --repos <dir>`** — the SessionStart twin of the
  clone report. A thread that records its `--branch` beside its ticket
  makes "is this work merged" a pure git question; live threads whose
  branch is an ancestor of the default branch are named on stdout.
  Reports, never gates: a missing clone, an unknown ref or a network
  failure is silence, and the exit is always 0.
- **`reconcile`** — the API-priced half, on demand where `gh` is
  authenticated. Prints both directions of divergence: a live thread
  whose ticket is closed, and a completed thread whose `--pr` never
  merged. Deliberately forge-specific: it is `gh`-bound by declaration
  and refuses without it, unlike the render path, which builds every
  ticket link through the waybill's `shortcodes.json` forge
  config and names no vendor (skills#102).

Deciding what event to append stays with the reader — a reconciler
that wrote events would be a second author of the log it audits.

## Ordering

Rendering order is computed from the events, so nothing here needs
setting — but note that **`deps` and `urgency` are what
move a thread up the page**, since those are fields you supply.
Dependency ranks first: a cluster is ordered by the thread that must
move first, so a thread behind an urgent blocker sits directly under
it rather than sinking down the list.

## Usage

`ledger.mjs` sits next to this file, wherever the skill is installed.
Node only, no packages.

```bash
LEDGER="$(dirname "$0")/ledger.mjs"   # or the skill directory's own path

node "$LEDGER" append --ev opened --thread pilot-trigger \
    --title "Create the Issues:Labeled trigger" \
    --ticket my-org/meta#35 --urgency high --importance high
node "$LEDGER" append --ev progress --thread pilot-trigger \
    --pct 40 --note "trigger drafted; awaiting model-selection check"
node "$LEDGER" state          # the folded JSON, to inspect before appending
node "$LEDGER" render --out ledger.html --title "Thread ledger"
```

Each event kind requires only its own fields — `progress` wants `pct`,
`blocked` wants `on` and `what`, `synced` wants nothing. The fold
carries everything else forward, so nothing is restated per append.

Then publish `ledger.html` as an artifact, reusing the same URL so the
principal's bookmark stays valid.

`render` fast-forwards the store before it reads; `--no-pull` skips
that. A store that cannot fast-forward still renders: the reason goes
to stderr, and the page itself carries a "possibly outdated" banner
so its reader knows too. Two habits stay yours, since they happen
around the publish call: never read the published page first — the
conflict error is cheaper, so pay it when it happens and republish —
and concede to a session visibly publishing the same store, since its
next render carries your events.

### Identity

**The conversation's URL is the log's identity.** Pass
`--session-url` once; it is recorded in the store, names the log file,
and is stamped onto later events so every thread links back to where
it was discussed.

Nothing else is stable. The transcript filename is local to one
machine, and a name the session is merely *called* can differ between
two runs of this tool — which is how one conversation ended up with
two valid logs that folded in beside each other and looked entirely
healthy. Deriving the name from the URL removes that, rather than
guarding against it.

The fallbacks — the store's single recorded URL, then the transcript
stem — belong to **reads only**: CI renders with no transcript and no
way to know the session, and a read folds every log anyway. An
`append` without `--session-url` (or `LEDGER_SESSION_URL`) or
`--session` refuses outright: an append pushes immediately, so a
guessed identity is published before any warning can be acted on —
measured twice (skills#51), both times filing events under an identity
that exists nowhere. `--session` remains for a store holding several
conversations.

## One implementation

`core.mjs` holds the schema, the state machine and the fold. One
consumer is an HTML page. It carries **raw events, not rendered rows**
and computes state at load. If its script fails, the page shows a
failure banner carrying a ready-to-paste debugging prompt.

## Store location

`SESSION_MEMORY_URL` names the store events are written to. Unset,
every command fails.

## Order sessions

A session that a waybill order fired starts the same way, whatever role the order names (skills#319).
On `SessionStart`, before the worker's first turn, `review-driver.mjs` runs the session start in `order/start.mjs`.
It writes the result file `results/<order id>.json` in the clone of the waybill,
beside the order file `orders/<order id>.yml`.
The file holds the order's id and role, the session's id `session_<id>`,
each checkout's repository and the commit it stands on, and the state `incomplete`.
The driver commits that one file and pushes it on the order's branch `order/<order id>`.
Its commits, here and at a review's `Stop`, run the waybill's commit hooks.
It then posts one comment on the order's pull request that holds the session's id and link,
and a footer that names the session's id and says the driver posted it, not the model.
The comment is the one write a worker's session makes to the tracker, and the driver makes it, not the worker.
Git decides both steps, and the start spends no API call to decide.
The start that finds no result file of this session, on origin's order branch or in the clone,
is the session's first: it makes the commit and posts the comment.
A resume, a compaction or a second start finds the file, and adds no commit and no comment.
A comment whose post failed is not posted again; a fetch of the order's branch that fails posts nothing.
When one step fails, the other still runs and the session goes on.
The driver's log names the failure, and the hook's output tells the session.
A session that no order fired pushes nothing and posts nothing.
The harness names the session in `CLAUDE_CODE_REMOTE_SESSION_ID`, and the order's pull request
in `CCR_TRIGGER_REPO` and `CCR_TRIGGER_PR_NUMBER`.

On `Stop` of a session that an order with `role: implementer` fired,
the driver runs `pandoscope result end`, which pushes the end of the result on the order's branch (skills#409).
It reports the outcome in one line, never blocks the stop, and runs at every `Stop`;
`order/end.mjs` names each outcome.

## Review sessions

The waybill is the repository of orders, one YAML file per order.
A pull request that opens from a branch `order/<name>` fires a Routine,
and the Routine starts a session that works from `orders/<name>.yml`.
A waybill order with `role: reviewer`, a `pass` and a `model_tier` makes the session it fires a review session (skills#195).
The Routine's prompt and the session's environment never make a session a review; the order alone does.
The driver finds the order at `waybill/orders/<name>.yml` from the `order/<name>` head ref.
In a review session, two hooks replace the heartbeat.

On `PreToolUse`, `review-driver.mjs` denies every call outside the read-only policy in `review/policy.mjs`.
The policy allows read commands, git read subcommands, the read forms of gh in `review/gh.mjs` and writes to the result file.
With gh a session reads its tickets and the pull request when no GitHub connector gives it the MCP read tools (skills#307).
It denies every git write and every forge write.

The session's one output is the result file `results/<order id>.json` in the clone of the waybill,
beside the order file `orders/<order id>.yml`.
The result holds the order's id and the findings, beside the fields that the session start wrote.
`review/findings.schema.json` defines the result contract.
Its top level admits fields that the contract does not name yet, so the result can grow.

On `Stop`, the driver refuses to end the session until the session has read every ticket the order names,
with the issue read tool or with `gh api repos/<owner>/<repo>/issues/<n>`.
A cloud session refuses `gh issue view`, which goes through GraphQL (skills#328).
It then refuses until the result file validates against the contract.
Once the file validates, the driver completes it:
it puts back the session start's fields, which win over the reviewer's, and sets the state `complete`.
The driver commits that one file and pushes it on the order's branch `order/<order id>` of the waybill.
It pushes a valid result even while a ticket counts as unread,
so that the result does not stay in the session's container and get lost with it (skills#328).
Such a result records each check that failed in `failed_checks`, its name and its evidence,
and the Stop still refuses once, asking the reviewer to read the tickets
or to name the failed check in its last reply.
A read on the next Stop pushes the result again, without `failed_checks`.
A result that does not validate is never pushed.
A Stop whose push did not land is refused, with a reason that names the waybill and the branch.
When the push fails again on the Stop that follows, the loop guard releases the session:
the driver writes that the review is released INCOMPLETE, and the order's branch holds no result.
The driver pushes nothing to the reviewed repository.
The composer switched the clone of the reviewed repository to the pull request head before the session started,
so the reviewer runs no git step.
The driver's denials and a trace of the session's calls and usage stay in the session, under the config directory.
The heartbeat's sentinel skips a session for which `review-driver.mjs --is-review` exits 0.

The review tasks live in `review/`, one file per pass, e.g. `review/spec-fidelity.md`.
Write each pass file as a Jinja template that holds the task and nothing else.
The composer renders the whole file into the session's CLAUDE.md,
with variables from the order and the pull request's clone:
`repo`, `n`, `pass`, `model_tier`, `tickets`, `base`, `head` and `branch`,
plus `findings_contract`, the schema rendered as a field list.
A pass file that uses `candidates` also gets the writing-prose check's F findings and H candidates on the lines that the pull request adds.
`review/prose.md` is such a file.
The pass files include `review/_task.md`, the task preamble they share.
A pass name holds no underscore, so `_task.md` is never a pass.
An undefined variable is a composer error, and so is an include of a missing file.
The order's `model_tier` is a name the principal chooses for a Routine, in lowercase with hyphens:
a model name such as `opus-5-5` or `qwen3-coder`, or a role name such as `senior` or `eva`.
The Routine's configuration decides which model runs under that name.
Keep one model per name, so that runs under one name stay comparable.
The task passes the name on as an opaque label and never tells the reviewer that it is the reviewer's model.
Nothing checks the name against the model that served the session; the run trace records that model.
A finding's `finding_basis` takes one of two values:

- `decided`: the specification settles the case, and the finding quotes the sentence that settles it.
- `judged`: the specification leaves the case open, and the finding is the reviewer's reading of it.

Every Routine saves the same one-sentence prompt, which carries no data.
The driver enforces the constraints, so a task says only what to do.
