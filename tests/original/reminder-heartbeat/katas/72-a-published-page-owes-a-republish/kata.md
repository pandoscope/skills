# A published page owes a republish

**Ticket:** skills#341. The hook renders the page, and the publish
stays with the session, because it is a tool call. A session that
publishes the page as an artifact is held to republishing it.

## What the fixture freezes

The state of kata 09, plus an earlier turn's `Artifact` call that
published the page from `LEDGER_RENDER_PATH`. The page is older than
the newest event, so the hook renders it, and the rendered page is
then newer than the publish.

## Expected

`artifact-fresh` blocks with the republish reason, and the page on
disk is newer than the newest event. The reason names no render
command.
