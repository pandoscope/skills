# Order sessions

A session that a waybill order fired starts the same way, whatever role the order names (skills#319).
On `SessionStart`, before the worker's first turn, `review-driver.mjs` runs the session start in `order/start.mjs`.
It writes the result file `results/<order id>.json` in the clone of the waybill,
beside the order file `orders/<order id>.yml`.
The file holds the order's id and role, the session's id `session_<id>`,
each checkout's repository and the commit it stands on, and the state `incomplete`.
The driver commits that one file and pushes it on the order's branch `order/<order id>`.
Its commits, here and at a review's `Stop`, run the waybill's commit hooks.
It then posts one comment on the order's pull request that holds the session's id and link,
and a footer that names the session's id and says the driver posted it, not the model.
The comment is the one write a worker's session makes to the tracker, and the driver makes it, not the worker.
Git decides both steps, and the start spends no API call to decide.
The start that finds no result file of this session, on origin's order branch or in the clone,
is the session's first: it makes the commit and posts the comment.
A resume, a compaction or a second start finds the file, and adds no commit and no comment.
A comment whose post failed is not posted again; a fetch of the order's branch that fails posts nothing.
When one step fails, the other still runs and the session goes on.
The driver's log names the failure, and the hook's output tells the session.
A session that no order fired pushes nothing and posts nothing.
The harness names the session in `CLAUDE_CODE_REMOTE_SESSION_ID`, and the order's pull request
in `CCR_TRIGGER_REPO` and `CCR_TRIGGER_PR_NUMBER`.

On `Stop` of a session that an order with `role: implementer` fired,
the driver runs `pandoscope result end`, which pushes the end of the result on the order's branch (skills#409).
It reports the outcome in one line, never blocks the stop, and runs at every `Stop` with no background task still running.
While one runs, the result reads `incomplete`, so a turn that waits for its test suite does not end it
([skills#446](https://github.com/pandoscope/skills/issues/446)):
a final state that an earlier `Stop` pushed is set back.
The driver ends the result at `SessionEnd` too, but the environment's setup does not register that event yet ([meta#321](https://github.com/pandoscope/meta/issues/321)).
Until then, a task that never finishes, such as a server, keeps the result `incomplete`.
`order/end.mjs` names each outcome.
