---
name: handoff-finishing
description: >
  Prepare a session for compaction: list the work that needs the
  current context and propose it, before handoff-persisting writes the
  handoff. Use when a task is finished, at the latest when the context
  reaches 300,000 tokens, when a reminder or hook asks for it, or when
  asked to wrap up or hand off session context.
---

# Handoff Finishing

The handoff records what is open, why, and what continues.
Two skills make the handoff.
This one finds the work that needs the current context, proposes it and stops.
You and the principal do that work.
[handoff-persisting](../handoff-persisting/SKILL.md) then confirms that the work is settled and completes the handoff.
handoff-persisting owns the state file, the draft, the compaction guard and the completion check, and this skill calls its scripts.

## When

Start at a finished task, the break before new work begins.
At the latest, start when the context reaches 300,000 tokens.

## Start

The scripts this skill names are in handoff-persisting's directory, `../handoff-persisting` beside the skill's directory, which the Skill tool prints as its base directory; run them from the skill's directory.
Run `../handoff-persisting/start.sh` on every invocation.
It prints `starts:`, and `draft:` with the path to write the handoff draft to.
[Start in handoff-persisting](../handoff-persisting/SKILL.md#start) says what its other lines ask of you; read it on every invocation.

- `finishing`: follow the steps below.
- `persisting`: this cycle's list is recorded. Add new items to it in the draft, then follow the steps below from step 4.
- `persisting at step 5` or `the /compact proposal again`: the handoff is past finishing; invoke handoff-persisting.

## Steps

1. Answer two questions about the session.
   Which work must be finished while the current context is still available?
   Which information exists only in the current context, and where should it be persisted?
2. Run `../handoff-persisting/ledger.sh view --session-url <this session's URL>`.
   It prints this session's open threads from the thread ledger, or one line saying the run skips its ledger step.
   Relay that line.
   Add the view's open threads to your answers from step 1.
   [Hooks and state in handoff-persisting](../handoff-persisting/SKILL.md#hooks-and-state) says where this session's URL comes from.
3. Write the answers into the draft as the finish-first list, in the format of [Finish-first list in handoff-persisting](../handoff-persisting/SKILL.md#finish-first-list).
   List only work that needs the current context.
   Work the next context can do goes into the open-state table that handoff-persisting writes.
4. Run `../handoff-persisting/phase.sh listed`.
   It records the phase, drops the marker of any earlier cycle, and pushes the draft and the state.
   Relay its line when no store took them.
5. Report the list as proposals.
   Ask the principal which principal items are done, and whether they have open items the list lacks.
   Say that handoff-persisting completes the handoff with a new invocation, once the work is done, and at the latest at 340,000 tokens.
   End the turn: no marker, no `/compact` proposal.

A write that waits for the principal goes on the list as [Writes that wait in handoff-persisting](../handoff-persisting/SKILL.md#writes-that-wait) says.

## Requests while finishing

Finishing is active from step 4 until handoff-persisting records the phase written.
While it is active, judge each request of the principal by this rule.

- A request that completes or corrects an item on the finish-first list is done now.
- A request that needs what only this context holds is done now.
- Any other request is offered as a ticket and not started, unless the principal says it depends on this context.
  Say that the session compacts soon, and offer to write the request into a ticket.

## The reminder

`nudge.sh` in this skill's directory runs on `UserPromptSubmit`.
While finishing is active, it adds the section above to each prompt; in any other phase it adds nothing.
It reads the phase from handoff-persisting's state file, and fails when that skill is missing beside this one.
Register it as `UserPromptSubmit += {"hooks": [{"type": "command", "command": "<this skill's directory>/nudge.sh"}]}`.
