---
title: The turn's end
# pandoscope compose puts the paragraph below into the role file
# of every role whose profile loads this skill (pandoscope/pandoscope#167),
# at the profile's slot `{paragraph: thread-ledger}`.
# The roles listed here do not get it: the review driver claims their sessions
# (review/policy.mjs, `orderRun`), and the heartbeat then runs no Stop check.
except_roles: [reviewer]
---

Before a turn ends, run `node "$LEDGER" references --repos "$HEARTBEAT_REPO_ROOT"`,
`LEDGER` being the thread-ledger skill's `ledger.mjs`
and `HEARTBEAT_REPO_ROOT` the directory that holds the session's clones.
End the reply with the attention lines,
what the principal must read or answer and nothing that is only information,
and under them the command's output, verbatim.
