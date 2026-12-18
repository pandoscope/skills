# Review sessions

The waybill is the repository of orders, one YAML file per order.
A pull request that opens from a branch `order/<name>` fires a Routine,
and the Routine starts a session that works from `orders/<name>.yml`.
A waybill order with `role: reviewer`, a `pass` and a `model_tier` makes the session it fires a review session (skills#195).
The Routine's prompt and the session's environment never make a session a review; the order alone does.
The driver finds the order at `waybill/orders/<name>.yml` from the `order/<name>` head ref.
In a review session, two hooks replace the heartbeat.

On `PreToolUse`, `review-driver.mjs` denies every call outside the read-only policy in `review/policy.mjs`.
The policy allows read commands, git read subcommands, the read forms of gh in `review/gh.mjs` and writes to the result file.
With gh a session reads its tickets and the pull request when no GitHub connector gives it the MCP read tools (skills#307).
It denies every git write and every forge write.

The session's one output is the result file `results/<order id>.json` in the clone of the waybill,
beside the order file `orders/<order id>.yml`.
The result holds the order's id and the findings, beside the fields that the session start wrote.
`review/findings.schema.json` defines the result contract.
Its top level admits fields that the contract does not name yet, so the result can grow.

On `Stop`, the driver refuses to end the session until the session has read every ticket the order names,
with the issue read tool or with `gh api repos/<owner>/<repo>/issues/<n>`.
A cloud session refuses `gh issue view`, which goes through GraphQL (skills#328).
It then refuses until the result file validates against the contract.
Once the file validates, the driver completes it:
it puts back the session start's fields, which win over the reviewer's, and sets the state `complete`.
The driver commits that one file and pushes it on the order's branch `order/<order id>` of the waybill.
It pushes a valid result even while a ticket counts as unread,
so that the result does not stay in the session's container and get lost with it (skills#328).
Such a result records each check that failed in `failed_checks`, its name and its evidence,
and the Stop still refuses once, asking the reviewer to read the tickets
or to name the failed check in its last reply.
A read on the next Stop pushes the result again, without `failed_checks`.
A result that does not validate is never pushed.
A Stop whose push did not land is refused, with a reason that names the waybill and the branch.
When the push fails again on the Stop that follows, the loop guard releases the session:
the driver writes that the review is released INCOMPLETE, and the order's branch holds no result.
The driver pushes nothing to the reviewed repository.
The composer switched the clone of the reviewed repository to the pull request head before the session started,
so the reviewer runs no git step.
The driver's denials and a trace of the session's calls and usage stay in the session, under the config directory.
The heartbeat's sentinel skips a session for which `review-driver.mjs --is-review` exits 0.

The review tasks live in `review/`, one file per pass, e.g. `review/spec-fidelity.md`.
Write each pass file as a Jinja template that holds the task and nothing else.
The composer renders the whole file into the session's CLAUDE.md,
with variables from the order and the pull request's clone:
`repo`, `n`, `pass`, `model_tier`, `tickets`, `base`, `head` and `branch`,
plus `findings_contract`, the schema rendered as a field list.
A pass file that uses `candidates` also gets the writing-prose check's F findings and H candidates on the lines that the pull request adds.
`review/prose.md` is such a file.
The pass files include `review/_task.md`, the task preamble they share.
A pass name holds no underscore, so `_task.md` is never a pass.
An undefined variable is a composer error, and so is an include of a missing file.
The order's `model_tier` is a name the principal chooses for a Routine, in lowercase with hyphens:
a model name such as `opus-5-5` or `qwen3-coder`, or a role name such as `senior` or `eva`.
The Routine's configuration decides which model runs under that name.
Keep one model per name, so that runs under one name stay comparable.
The task passes the name on as an opaque label and never tells the reviewer that it is the reviewer's model.
Nothing checks the name against the model that served the session; the run trace records that model.
A finding's `finding_basis` takes one of two values:

- `decided`: the specification settles the case, and the finding quotes the sentence that settles it.
- `judged`: the specification leaves the case open, and the finding is the reviewer's reading of it.

Every Routine saves the same one-sentence prompt, which carries no data.
The driver enforces the constraints, so a task says only what to do.
