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

## One session at a time

Records land unmerged, and stay unmerged until the principal reviews
them.
`resolve-store.sh mode` names an earlier session's unmerged records before the first question,
and the principal decides there: clear the backlog first, or go on.
When the principal goes on, record this session's rulings only after the backlog merges:
records on top of an unmerged session make that session un-reviewable in isolation,
and the principal's review is the only gate the whole pipeline has.
`check.sh` fails while the store carries unmerged records:
the session is not finished when the PR opens, but when it merges.

## Extraction

Turning records into candidate preference rules is the store's own
extraction skill (named `extract-preferences` in stores built from the
same template). Invoke it by name and let it own the rules; if it is
absent, say so and stop — grilling proposes no preference rules of its
own, and promotion into the active set is human-only either way.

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
