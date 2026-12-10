# An unlinked ref in the response

**Ticket:** skills#342. The hook no longer grades the form of the
references in a reply's body; it compares the reference list the reply
ends with. A turn that touched no thread and named no reference in its
work owes no list.

## What the fixture freezes

A clean turn in every other respect — committed, pushed, nothing
declared, no ledger event this turn — whose only message is the reply,
and the reply says `skills#97` as plain text. The session has a
waybill shortcode map, so the check is configured.

## Expected

No block, and the turn seals. The bare `skills#97` fails nothing, and
with no thread active and no reference named before the reply, no list
is owed.
