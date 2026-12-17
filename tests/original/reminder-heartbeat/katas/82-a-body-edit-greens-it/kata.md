# A body edit greens it

**Incident:** on 2026-12-17 a session edited the bodies of three
tickets with `gh api -X PATCH`, called from a Python `subprocess` inside
one Bash call (skills#377). A body edit leaves no timeline event, so the
tickets-updated check counted none of the three, and each needed a
waiver (skills#444).

**Rule (skills#444, check 4):** a ticket whose `updated_at` lies after
the turn's start counts as written when no timeline event by another
account lies after it. Every timeline event by the session's account
after the turn's start counts, whatever its kind.

## What the fixture freezes

`tickets: o/r#61, o/r#62` declared. Inside the turn, one Bash call runs
Python that edits the body of o/r#61 and unlabels o/r#62 through
`gh api`. The forge answers that o/r#61 was updated during the turn,
with only events from before it on its timeline, and that `kata-agent`
unlabeled o/r#62 during the turn.

## Expected

The turn seals and exits 0, with no waiver.
