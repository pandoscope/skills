# Grilling promotion session — reference

Consulted from SKILL.md at session end, for the step that asks the candidates.
The steps around it are [recording.md](recording.md#session-end).

The extraction sub-agent hands back candidates.
Put them to the principal as ordinary grilling questions,
in a session of their own with its own number:
its own session JSON, the same renderer and the same page,
and no card type of its own.
Everything in SKILL.md and [format.md](format.md) holds for it.

## Where it records

The promotion session records on the same pull request as the session it follows:
on that session's branch, with that session's records.
That pull request is its own, and no backlog.
Its mode report is the plain `resolve-store.sh mode` of SKILL.md step 1.
The store clone is still on the branch that `record.py open` made for this session,
so the report leaves out that branch's records and names any other session's records that are unmerged.
A branch an earlier session opened is backlog, though the clone is still on it.
With only its own records unmerged, nothing blocks, and no backlog ruling is needed.

Each record of the promotion session carries `"promotion_session": true`:
put the field in each draft, a follow-up's too,
and `record.py` keeps it, as it keeps every field the store does not mint.
The records follow the `pref-extract:` commit of the pull request,
and the store's preference guard exempts a record there only when it carries the mark
(pandoscope/agentic-engineering-template#445).
No record of the session it follows carries the mark.

## What the session shows

- each proposal that the extraction pass wrote;
- each pending proposal that the session's records support or contradict;
- each drift on an active rule.

It counts the untouched pending proposals in one line,
in the context of its first question.

## A candidate as a question

Each candidate is one question.
Its context holds:

- the candidate's original wording;
- a shortened recommendation;
- the evidence, with the count of sessions behind it;
- each neighbouring rule of the active set, with its id and counters.

The verdicts on a candidate are these seven:

- **promote as recommended**;
- **promote reworded**;
- **split**;
- **fold**;
- **replace an active rule**;
- **leave as proposal**;
- **decline**.

## Two layers

The question has two layers.
Its first two options are the two verdicts that you find most plausible for that candidate.
Its third option is **another verdict**.

**another verdict** opens one follow-up question about the same candidate.
Its options are the verdicts that the first layer did not list, at most three at a time, most plausible first.
A verdict left over after that goes through the free-text slot the renderer appends.
The principal's own wording goes through the free-text slot, in either layer.

The follow-up is an ordinary question with the next number of the session.
The follow-up's context names the candidate's first question by its id,
for example "Follows S2Q3, another verdict."
On recording, the follow-up's record carries `drill_down_of`,
which names the record of the candidate's first question
(`drill_down_of_slug` while both are drafts of one batch).

The cap of three listed options per question stays.
No question type is added to the session contract.

## Rulings on a candidate

- A promoted rule needs an id.
  An option that promotes proposes the rule's id in the option's text,
  and the principal confirms it by choosing that option.
- A promoted rule's text opens with a third-person verb, such as "Prefers" or "Splits", like the rules of the active set.
  An option that promotes a candidate as recommended already words the rule in that form.
- A candidate that already has a verdict from the principal is not asked again.
  Name the earlier verdict and carry its wording over.
- A wording the principal gives in free text is confirmed word for word in chat before the commit is written.
  When that wording has another form, offer it in the third-person form beside the verbatim text.
  The principal confirms one of the two word for word in chat before the commit is written.
- **leave as proposal** promotes nothing and holds back nothing:
  the session's pull request still goes ready with its records.

The session writes one `pref-promote:` commit per promoted rule on the session's pull request,
in the form the store's conventions give it.
A verdict that promotes more than one rule, such as a **split**, gets one commit for each rule.

When the Promote step is through, the session marks its pull request ready for review,
also when no rule was promoted, per [recording.md](recording.md#session-end).
The merge bot merges it once the store's checks pass.
The session itself never merges.

## A promotion on an older branch

The store's `docs/conventions.md` § Promotion says which branches `record.py promote` writes on.
On an older branch of the session, the verb refuses when a record of the branch names no session.
The session then stops and asks the principal for an override sentence, and quotes the refusal.
With the principal's sentence, it runs `record.py promote --override "<sentence>"`, word for word.
The session never writes the sentence itself.
A record that names another session is refused with the override too.
A promotion lands on an older branch only while that branch's pull request is open, with the override too.
