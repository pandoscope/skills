# A create that prints the bare number greens it

**Incident:** the orchestrator session of 2026-12-11 created every
ticket with `gh api … --jq .number`, which prints the bare number and
no link (skills#367).
The tickets-updated check counted a create only when its output linked
the ticket, so a turn that declared the ticket it had just created was
blocked, and waived a write that did happen.

**Rule (skills#367, check 4):** a create counts as a write of every
ticket its result names for that repository: by link, or by a bare
number when the command's `--jq` selects `.number`.

## What the fixture freezes

`tickets: o/r#181` declared. Inside the turn, one `gh api` call
creates o/r#181 with `--jq .number`, and its output is `181`.

## Expected

The turn seals and exits 0, with no waiver.
