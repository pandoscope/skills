# A create in a loop greens it

**Incident:** on 2026-12-14 a session created eleven tickets with one
Bash call that looped over `gh api … --jq .number` (skills#377).
The tickets-updated check paired one printed number with the one create
in the call's text, counted the first ticket, and blocked on the other
ten.

**Rule (skills#377, check 4):** the check asks the forge, not the
transcript. A ticket that the session's account created after the
turn began counts as written, whatever shell form created it.

## What the fixture freezes

`tickets: o/r#201, o/r#202, o/r#203, o/r#204` declared. Inside the
turn, one Bash call creates o/r#201 to o/r#203 in a `for` loop, and a
second captures the number of o/r#204 into a variable and echoes it
with a prefix. The forge answers that `kata-agent` created all four
after the turn began.

## Expected

The turn seals and exits 0, with no waiver.
