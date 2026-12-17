# A ticket only read is not written

**Rule (skills#377, check 4):** reading a ticket does not update it.
The check counts a write only when the forge records one by the
session's account after the turn began: a comment from before the turn,
or one by another account during it, does not count.

## What the fixture freezes

`tickets: o/r#61` declared. Inside the turn, two `gh api` calls read
the ticket and its comments. The forge answers with a ticket created
weeks ago, a comment by `kata-agent` two days before the turn, and a
comment by `the-principal` during the turn.

## Expected

The turn blocks once, naming the ticket, the account the forge was
asked about, and the waiver.
