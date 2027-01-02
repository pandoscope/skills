# Grilling session recording — reference

Consulted from SKILL.md at session end.

**decision-memory owns writing conventions.** Read them there, this
file carries only what grilling itself owes.

## What grilling contributes

- **Append only.** Grilling never edits an existing record, or the
  active preference set, it only changes through the store's own
  promotion path, human-approved.
- **The session JSON is the input side.** Hand the recorder the same
  object the renderer consumed, plus the artifact reference. The output
  side is the ruling alone; mixing post-ruling knowledge into an
  input-side field silently destroys replayability.
- **Provenance the store cannot infer**: which slot carried the
  prediction and which rules drove it. Meaning of each event —
  confirmation, correction, disconfirmation, gap — is
  [reading.md](reading.md).
- **The numbers for the session PR.** The store requires hit rates in
  two streams; grilling is what knows them.
- **Citations by rule id.**
  A record's `rules_cited` carries the ids the session's `matches` name.
  The store resolves a citation by searching the rule's text for it,
  so its counter bumps and its conflict tally miss an id
  (pandoscope/agentic-engineering-template#373).
  Until that is fixed, the session PR names the rules its hits confirm,
  since the store's submit warns instead of bumping them.
- **Answer fields the store names otherwise.**
  `chosenBecause` is the ruling's reason: record it as the record's `operative_reason`, with `operative_reason_source` `stated`.
  `rejectionReasons` stay with the options they name, as their operative rejections.
  An `amendment` stays on the record as a field `amendment`, and `chosen` names the option with its amendment.
  The store has no outcome for an amended hit:
  its validator refuses `refined` on the prediction slot,
  so an amended pick of the prediction slot records `outcome` `hit`, with its `amendment`.
  The store then counts it as a plain hit and confirms the prediction's rules
  (pandoscope/agentic-engineering-template#368).
  Until that is fixed, the session PR names each amended hit,
  reports amended hits as a stream of their own beside the plain hits,
  and reverts the confirmations they earned.

## Session end

In mode repo, a session ends in five steps, in order:

1. **Record.**
   The session records its rulings on a branch from `main` and opens the session's pull request.
   It opens the branch with `record.py open --session "$(resolve-store.sh session)"`,
   so the branch names the session as `resolve-store.sh mode` names it,
   and the Ask step's mode report leaves the branch's records out.
   The pull request states the hit rates, as above.
   The pull request is a draft from its opening on, and stays one while the session-end steps run.
   When the session-end steps start, the session makes sure its pull request is a draft,
   and converts it when it is not:
   a pull request that an older tool opened is not a draft.
   None of its records carries `promotion_session`.
2. **Extract.**
   The session spawns one sub-agent that runs the store's extraction skill
   (named `extract-preferences` in stores built from the same template) on the session's branch.
   The sub-agent sees the records, not the conversation.
   It records nothing, and the recording agent extracts nothing.
   The sub-agent commits only: it pushes nothing and writes no description.
   The gate of pandoscope/meta#251 refuses both to a sub-agent,
   and keeps pushes and forge writes with the session that started it.
   The session pushes the sub-agent's commits, without asking the principal,
   and writes the session's pull request description from the `pref-extract:` commit body,
   below the hit rates that Record wrote.
   The store's extraction skill still has whoever runs it write the description
   (pandoscope/agentic-engineering-template#422):
   until that is fixed, the session tells the sub-agent that it commits only.
   If the store has no extraction skill, say so and stop:
   grilling proposes no preference rules of its own.
3. **Ask.**
   The session puts the candidates to the principal as ordinary grilling questions,
   in a session of their own with its own number, per [promoting.md](promoting.md).
   Each record of the promotion session carries `"promotion_session": true`.
   Those records follow the `pref-extract:` commit and need no second extraction pass,
   as the store's `extract-preferences` skill and `docs/conventions.md` say.
4. **Promote.**
   The session writes one `pref-promote:` commit per promoted rule on the session's pull request.
   The store's conventions own the commit's form.
5. **Ready.**
   When the Promote step is through, the session marks its pull request ready for review,
   also when no rule was promoted.
   The merge bot merges it once the store's checks pass.
   The session itself never merges.
   It waits for the merge bot's merge, then runs `check.sh`.
   When the merge does not come, for a red check or a missing approving review,
   the session tells the principal which check is unmet, and stops there.

The principal's answers in the Ask session are the promotion.
A store that the template change of pandoscope/agentic-engineering-template#446 has reached
asks no approving review of the session's pull request.
A store that the change has not reached still requires the principal's approving review,
and that review is among the store's checks:
the bot merges once the principal approves, and the session's steps stay the same.

In a cloud session, the two state changes go through the platform's routes
`pulls/{n}/ccr/convert_to_draft` and `pulls/{n}/ccr/ready_for_review`.

A candidate left as a proposal holds back nothing:
the pull request goes ready with the records and with the promotions that were ruled.

## One session at a time

Records land unmerged, and stay unmerged until the session's pull request merges.
`resolve-store.sh mode` names an earlier session's unmerged records before the first question,
and the principal decides there: clear the backlog first, or go on.
Going on takes one of two forms.

- Going on without the override, this session's rulings wait until the backlog merges, and record after it:
  records on top of an unmerged session would merge with this session's pull request,
  before that session marked its own ready.
- Going on with the override, the principal's sentence in chat sets the rule aside for this session.
  Pass the sentence word for word as `--override "<sentence>"` to `resolve-store.sh mode` and to `check.sh`;
  both print that the rule was overridden.
  The session then records at once, on its own branch from `main`, never stacked on an open session.
  The session's pull request quotes the sentence and lists the sessions that were open.

`check.sh` fails while the store carries unmerged records, unless the override is passed:
the session is not finished when the PR opens, but when it merges.

A store clone without a ref of its default branch cannot tell which records are unmerged.
Neither can a clone that holds a branch git cannot compare with the default branch,
as a shallow clone without their merge base does.
`mode` then reports recording as blocked, and `check.sh` fails, with the override or without it.
Fetch the default branch or the missing history as the error says,
then run the command again.

## Artifact embedding

Grilling's only write outside the store, and the only one in mode none.
Rejection reasons for
non-chosen options go into the session's target artifact (design doc,
ADR, spec), adjacent to the decided item.
`render.ts <session.json> --ticket` prints the rulings section of a finished session.
Post or merge that text as printed; its wording comes from the session.

- The artifact form is project-framed and shareable.
  Personal-preference framing — rule confirmations, prediction scores —
  goes ONLY to the store.
- Near-ties: record the revisit condition ("chosen over Y on X; revisit
  if X changes"). It is an executable resumption check for the next
  agent, which the store's own record cannot give the project.
- No natural decision location in the artifact → append a "Decision
  Log" section; never skip the write.
