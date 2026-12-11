# Grilling promotion session — reference

Consulted from SKILL.md at session end, for the step that asks the candidates.
The steps around it are [recording.md](recording.md#session-end).

The extraction sub-agent hands back candidates.
Put them to the principal as ordinary grilling questions,
in a session of their own with its own number:
its own session JSON, the same renderer and the same page,
and no card type of its own.
Everything in SKILL.md and [format.md](format.md) holds for it.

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

Its three options are the three verdicts most plausible for that candidate,
out of these:

- **promote as recommended**;
- **promote reworded**;
- **split**;
- **fold**;
- **replace an active rule**;
- **leave as proposal**;
- **decline**.

Every other verdict goes through the free-text slot the renderer appends,
and so does the principal's own wording.

- A promoted rule needs an id.
  An option that promotes proposes the rule's id in the option's text,
  and the principal confirms it by choosing that option.
- A candidate that already has a verdict from the principal is not asked again.
  Name the earlier verdict and carry its wording over.
- A wording the principal gives in free text is confirmed word for word in chat before the commit is written.
- **leave as proposal** promotes nothing and holds back nothing:
  the session's pull request is still approved with its records.

Each verdict that promotes becomes one `pref-promote:` commit on the session's pull request,
in the form the store's conventions give it.
