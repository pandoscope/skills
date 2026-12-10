# The hook's own render fails

**Ticket:** skills#341. The Stop hook renders the ledger page itself,
so a render that fails is the hook's finding, and the session needs
both halves to act on it: what ran, and what it said.

## What the fixture freezes

The state of kata 09 — every built check green, the newest non-seal
event newer than the page — with `LEDGER_RENDER_PATH` naming a page in
a directory that does not exist.

## Expected

`artifact-fresh` blocks. The reason names the command the hook ran and
the render's error, and does not ask the session to run anything.
