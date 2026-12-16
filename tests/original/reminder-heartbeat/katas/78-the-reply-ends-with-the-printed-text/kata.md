# The reply ends with the printed text

**Ticket:** skills#394. `ledger references` writes the open tree to a
file and prints one line that names the file, then **This turn**. A reply
that ends with its attention lines and that printed text passes: the
hook no longer asks for the open tree in the reply.

## What the fixture freezes

The turn of kata 77, whose work names `skills#99` and `skills#97`, both
open in the store's reference cache. The reply ends with one attention
line, the line that names the file, and **This turn** naming both
tickets. It carries no **Open in the session** tree.

## Expected

No block, and the turn seals.
