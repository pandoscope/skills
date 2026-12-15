# An outdated state in the list passes

**Ticket:** skills#365. The Stop hook compares which references the
reply's list names, not the text of each line: a title or a state that
changed since the session ran `ledger references` fails nothing.

## What the fixture freezes

The turn of kata 73, with the store's reference cache holding
`skills#99` as open under its current title. The reply's list names
`skills#99` as closed, under an older title.

## Expected

No block, and the turn seals.
