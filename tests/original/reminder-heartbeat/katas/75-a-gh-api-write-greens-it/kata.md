# A gh api write greens it

**Rule (skills#353, skills#377, check 4):** a cloud session's only
forge tool is `gh api`, so its writes reach the forge from Bash calls.
The forge records a comment on the ticket, or the ticket's creation,
by the session's account after the turn began, and either counts as
the observed write.

## What the fixture freezes

`tickets: o/r#61, o/r#180` declared. Inside the turn, one `gh api`
call comments on o/r#61 with a here-document body, and one creates
o/r#180, whose number only the call's output holds. The forge records
both writes.

## Expected

The turn seals and exits 0, with no waiver.
