---
name: handoff-persisting
description: >
  Complete a session's handoff before compaction: confirm that the
  finish-first list of handoff-finishing is settled, then write,
  publish and mark the handoff and propose /compact. Use once the
  finish-first work is done, at the latest when the context reaches
  340,000 tokens, before a manual /compact, or when a reminder or hook
  warns that compaction is near.
---

# Handoff Persisting

The handoff records what is open, why, and what continues.
The skill does not use the platform's task list: the finish-first list in the draft is the one record.
Two skills make the handoff.
[handoff-finishing](../handoff-finishing/SKILL.md) finds the work that needs the current context, proposes it and stops.
You and the principal do that work.
This skill confirms from the draft that the work is settled, then completes the handoff.
It owns the state file, the draft, the compaction guard and the completion check; handoff-finishing calls its scripts.

## When

Start once the work on the finish-first list is done.
At the latest, start when the context reaches 340,000 tokens, also when finishing is not done.
The unfinished items then go into the handoff as open (step 3).

## Start

The scripts this skill names, such as `./start.sh`, are in the skill's directory, which the Skill tool prints as its base directory; run them from there.
Run `./start.sh` on every invocation.
It prints `starts:` with the section to follow, and `draft:` with the path to write the handoff draft to, the handoff file before you publish it.
start.sh creates the directory, not the file: finishing writes the file.
When the session has no local state, it restores the pushed state first and says so.
When it exits 3, the store did not answer: report its line and end the turn.
When it warns that it took the newest transcript, check that the transcript it names holds this session's latest messages.
If it is another session's, set `HANDOFF_TRANSCRIPT` to this session's transcript and rerun start.sh: every later script finds the session the same way.
Finishing starts a new draft, and start.sh prints `previous:` with the previous handoff's path and commit in the store, or `none`.
The new handoff links that as the previous handoff.

- `finishing`: handoff-finishing has not run in this cycle. Answer its two questions (step 1), write the answers into the draft as the finish-first list (format below), run `./phase.sh listed`, then follow the steps below from step 2 without ending the turn.
- `persisting`: follow the steps below from step 1.
- `persisting at step 5`: follow the steps below from step 5.
- `the /compact proposal again`: repeat step 10.

## Steps

Every run of this skill starts with a new invocation of this skill, never from memory of its text: steps that no script checks rely on reading it again.
Whenever `phase.sh` or `check.sh` says that no store took a push, relay that line: a resume into a new container loses what was not pushed.

1. Ask yourself the two questions of handoff-finishing again, for the stretch since it ran.
   Which work must be finished while the current context is still available?
   Which information exists only in the current context, and where should it be persisted?
   Add the new items to the list, together with the items the principal named.
   Tick a principal item only when the principal says it is done.
2. Run `./list.sh <draft>`.
   It decides whether the list is settled.
   Your own statement that the work is done does not count.
3. When the list is not settled, the context size decides.
   Before the context reaches 340,000 tokens, run `./phase.sh listed`, tell the principal which items are unfinished and end the turn: publish nothing, write no marker, propose no `/compact`.
   Once the context reaches 340,000 tokens, the unfinished items go into the handoff as open.
   Tick each with `(postponed until: <trigger>)`, the trigger that brings it back, and give it a row in the open-state table.
   Tell the principal which items went in as open, and run `./list.sh <draft>` again.
4. When the list is settled, collect the open state and write it into the draft (open state, below).
   Run `./ledger.sh events --session-url <this session's URL> <draft>`, then `./phase.sh written`.
   phase.sh refuses the phase while the draft has no open-state table.
5. Ask yourself the sweep question:
   "Please check thoroughly and find out which information is only in the current context.
   Where should it be persisted, in tickets or docs or elsewhere?"
   Persist each finding, and record it under the heading `## Persisted` in the draft: the finding and a link to where it went.
   When the sweep finds nothing, the Persisted list holds the single item `- none`.
6. List every action you named in this run as needed.
   For each, say whether it is done, on the finish-first list, in the open-state table, or handed to the principal.
   An action that fits none of the four goes on the finish-first list, and the run reopens: run `./phase.sh listed`, report it and end the turn.
   This comes before the scan, the publish and the mark, so that a found action reopens the run before anything is published.
7. Run `./scan.sh <draft>`.
   On a hit, scan.sh names the store variable or blocklist entry that matched.
   Remove its value from the draft and rerun.
   Publish nothing until it passes.
8. Publish the draft wherever the installing project keeps session artifacts.
   In a session-memory store, record the handoff by its path in the store, never by a URL of the store.
9. Run `./mark.sh <draft> [published-location]`.
   If it still warns that it took another session's transcript, set `HANDOFF_TRANSCRIPT` as at the start and rerun it.
   Leave the other session's state file in place, since it holds that session's phase and draft path, and tell the principal which file mark.sh marked.
   Then run `./check.sh`.
   It verifies the phase written, the marker, the list, the Persisted list and the hook registration.
   On a pass, it scans what it will push, then sets the phase `complete` and pushes the state.
   Relay any warning check.sh prints about registration timing.
10. From what continues next, print exactly one `/compact <focus line>` command.
   Put it in a fenced code block, with nothing else in it.
   End the turn on that command.
   Running `/compact` stays the principal's step.

## A new item after complete

An item that turns up once the phase is `complete` reopens the run.
Put it on the finish-first list and run `./phase.sh listed`.
The phase returns to `listed`, the marker stops counting, and this skill from step 1 completes the handoff again.

## Writes that wait

Make these writes without asking: comments, ledger events, additions to the handoff, files in the session-memory store, new tickets.
Every other write waits for the principal.
Edits to a ticket body and changes to a repository file are the common cases.
A write that waits goes on the finish-first list as an unticked principal item.
Before the context reaches 340,000 tokens, run `./phase.sh listed`, report it and end the turn: publish nothing, write no marker, propose no `/compact`.
Once the context reaches 340,000 tokens, the write that waits goes into the handoff as open, as step 3 says, and the run goes on.

## Finish-first list

Write the list as a checkbox list under the heading `## Finish first`, not a table: verify.sh lifts the first table with Item and Next columns.
Each item is a checkbox item and names its owner, `model` or `principal`.
The list check fails on any other non-blank line in the list, a table or prose included, on another owner word, and on an item without one.
A ticked item that was not done says why.
A postponed item names the trigger that brings it back, and gets a row in the open-state table with the trigger in the Next column.
An item from a ledger thread carries the thread's slug as `(thread: <slug>)`.

```markdown
## Finish first

- [ ] model: write the tickets
- [x] principal: detach the second repository
- [x] model: correct the README (dropped: a ticket covers it)
- [x] model: run the probes (postponed until: the probe ticket closes) (thread: probes)
- [ ] principal: confirm the edit to the body of ticket 12
```

The published handoff keeps the list as the record of both skills' runs.

## Open state

Collect it from the session itself, never by re-derivation: unmerged changes and what gates them, open tickets touched, rulings and standing rules the principal stated, gotchas that cost time.
Order items by urgency, then importance, with a blocker before what waits on it.
Surface low-hanging fruit of high value early.

Write it into the draft: what happened since the previous handoff; an open-state table (item | state | next); standing rules; gotchas; a link to the previous handoff.
Among the gotchas, name the skills, tool schemas and prose rules the session loaded, which the fresh context must load again: a compaction drops them.
A second handoff in a session starts from the current state, not from the previous handoff's table, whose rows go stale as they are done.
Every row carries a next action, stays on one line and stands in priority order: verify.sh lifts the rows verbatim into the post-compaction context.
A reader with none of this session's context can pick any row and continue it.

## Hooks and state

The skill ships its own compaction hooks.
`verify.sh` runs on `SessionStart` (matcher `compact`): it injects the handoff pointer and the open-state rows into the fresh context, and clears the phase and the marker: a compaction ends the handoff's cycle.
Without a local state, after a resume into a new container, it restores the state and the draft from the store first.
`guard.sh` runs on `PreCompact` and blocks compaction (exit 2) while no fresh marker exists, and while the phase is `listed` or `written`.
A marker older than a compaction in the transcript is stale, so every compaction after the first needs a new handoff.
Only the principal sets `PRECOMPACT_GUARD=off`.
When the guard blocks, rerun the handoff.
The session-memory store is off when `SESSION_MEMORY_URL` names it, `HANDOFF_STORE` is unset and the session has no clone of it (pandoscope/meta#209).
Then the guard lets every compaction run, and the guard and `verify.sh` each say once that the store is off.
Where a manager owns `settings.json` (a `managedBy` marker), its template must carry both entries, and `check.sh` prints them.
Relay the printed entries to the principal.
Everywhere else `check.sh` installs them.
Where `settings.json` registers the reinset dispatcher `reinset-hook.sh` for an event, `check.sh` looks for the hook in the hooks file that `REINSET_HOOKS` names, under that event.
A missing entry belongs in that file, and `check.sh` names it with the file.
Every registered `guard.sh` and `verify.sh` must be an executable file at the path its registration names.
`check.sh` fails on one that is not, and names the script and the path.
It also fails on a `settings.json` that names a script and cannot be read, and it registers no script of its own that cannot run.
A session that registered the hooks at the paths they had before this skill and handoff-finishing split keeps compacting through them: `legacy.sh` names those paths, and `check.sh` counts them while their directory exists.

The per-session state holds the phase, the draft's path and the marker.
`state.sh` documents how each script finds its session.
`HANDOFF_STATE` names one explicit state file, and `HANDOFF_TRANSCRIPT` selects the session by its transcript.
`store.sh` documents where the state is pushed.
Every push goes through the outgoing scan.
The ledger steps need the session's identity, from `--session-url` or `LEDGER_SESSION_URL`, and skip in one line without it.
This session's URL is the value of `LEDGER_SESSION_URL` when it is set; otherwise, the URL that the session's own commits name in their `Claude-Session:` trailer.
Without either, ask the principal for it, or let the ledger steps skip.
A handoff completes no thread: a done item leaves its thread open, and only a dropped or postponed item writes an event.
A thread is dropped only when every item that names it is dropped.
A dropped item beside others is recorded as progress on the thread, and a postponed item parks the thread with its trigger.
`HANDOFF_STORE` names the installing project's own place for session artifacts.
Every push records the store's location in the state, so the hooks find a store named only in a run's shell.
