# A gh api write greens it

**Rule (skills#353, check 4):** a cloud session's only forge tool is
`gh api`, so a Bash call that writes a ticket through it counts as the
observed write. A POST with a body to the ticket's `comments` path
writes the ticket; a POST to the `issues` path writes the ticket its
output links.

## What the fixture freezes

`tickets: o/r#61, o/r#180` declared. Inside the turn, one `gh api`
call comments on o/r#61 with a here-document body, and one creates
o/r#180, whose number only the call's output holds.

## Expected

The turn seals and exits 0, with no waiver.
