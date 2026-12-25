---
name: writing-skills
description: >
  Write and edit agent skills that take the same process every run.
  Use when authoring a skill, editing or pruning an existing one,
  deriving a skill from an upstream source, or reviewing a change to a
  skill file.
metadata.derived-from: https://github.com/mattpocock/skills/blob/697d4ce9742da558fd1ba6697c8e9775e2e302dd/skills/productivity/writing-great-skills/SKILL.md
metadata.derivation-note: >
  Model-invoked (upstream is user-invoked) — agents here edit skill files
  unprompted, so a description is the only thing that reaches them.
  GLOSSARY.md split into glossary/ — one file per term, cross-linked by
  basename so the terms form a graph; terms a model already knows are
  dropped. Adds a completion-criterion ladder, self-containment,
  derivation (disclosed to deriving.md), baseline testing, audience
  drift, cold-verified invocations, sibling-reference discipline,
  environment-variable contracts, loud failures, the token budget, and
  handoff-carrying outputs. Condensed throughout.
metadata.token-budget-approved: 2500
---

# Writing Skills

A skill buys predictability: every run takes the same *process*, while the output may differ.

## Invocation

- The agent or another skill reaches a **[model-invoked](glossary/model-invoked.md)** skill unprompted.
  It costs [context load](glossary/context-load.md).
- Only a human reaches a **[user-invoked](glossary/user-invoked.md)** skill, which sets `disable-model-invocation: true`.
  It costs [cognitive load](glossary/cognitive-load.md).
  Once such skills outnumber what a human remembers, let one of them name the rest.

## Description

The description states the triggers that fire the skill and leaves out how the skill works.
It is the skill's scarcest budget, so prune it harder than the body.

- Front-load the [leading word](glossary/leading-word.md), because that word fires the skill.
- Write one trigger per branch.
  Synonyms for one branch repeat its trigger: "build features using TDD … asks for test-first development".
- Leave out identity that the body already states.

## Information hierarchy

1. **Steps** in the skill file are ordered actions, the primary tier.
2. **Reference** in the skill file holds rules and definitions that the agent consults on demand.
   A flat set of peers is a fine arrangement.
3. **Disclosed reference** stands in a sibling file, which a [context pointer](glossary/context-pointer.md) reaches.

Each step names the mechanism that performs it: a command, a bundled file, or the installing project's convention.
Without one, the agent invents a different mechanism each run.

Each step ends on a [completion criterion](glossary/completion-criterion.md).
Take the highest rung it can reach:

1. Machine-checkable — CI, a pre-commit hook, or a command the agent runs.
2. Agent-checkable against a concrete criterion.
3. Agent-checkable by interpretation.
4. User-checkable against a concrete criterion.
5. User-checkable by interpretation.

Make the criterion exhaustive where it matters: "every rule applied", not "rules reviewed".
When runs keep missing a criterion, move it up a rung before you reword it.

Conditions take the same ladder: "absent from the preference set" can be checked, while "no rule covers it" can only be judged.
Phrase a branching condition as a predicate against a named source wherever one exists.

Disclose by branch: inline what every run needs, and push out what only some runs reach.
When the agent misses a **context pointer**, sharpen its wording before you pull material back inline.

Give each meaning one home: the skill carries the instruction, and the linked glossary entry carries the explanation.
A sentence whose meaning the link already carries is [duplication](glossary/duplication.md).
Keep a rule's caveats beside it, so that the agent reads them together.

## The check script

A skill ships `check.sh` beside its `SKILL.md`, and the skill's last step runs it.

- The script checks rung-1 criteria itself.
  On a failure it names what is wrong and exits non-zero.
- It prints every criterion below rung 1 as the residue: what the agent still verifies, or what to hand the human.
- [Self-containment](glossary/self-containment.md) binds the script: it needs nothing outside the folder.

### Loud failures

Every failure that a skill emits takes this shape verbatim, so that the reader cannot skim past it:

```text

⚠️  **<SKILL>: <WHAT FAILED>**  ⚠️

    <what is broken, one line>
    <the fix, one line>

```

State the consequence where it is not obvious: an unrecorded ruling and a recorded one look identical afterwards.
A skipped step that the user must know about takes the same shape, because skipping quietly is itself the failure.

A project may run `check.sh` from an end-of-turn hook as well as from a skill's last step.
A skill folder cannot install that hook, so the skill must work without it.

When you finish authoring or reviewing a skill, run this folder's own `check.sh <skill-folder>`.
It verifies that the skill ships an executable check script, that its `SKILL.md` runs the script, and that the token budget holds.
Then verify the residue it prints, or hand it to the human.

## Leading words

Hunt for passages that collapse into one **leading word**:

- "fast, deterministic, low-overhead" becomes *tight*, because the three words restate one quality.
- "a loop you believe in" becomes *red*, which turns a fuzzy gate into a binary observable state.

## Splitting

- Split **by invocation** when a distinct **leading word** triggers a part of the skill on its own, or when another skill reaches it.
  The split adds a description that costs **context load**.
- Split **by sequence** to put [post-completion steps](glossary/post-completion-steps.md) behind a real context boundary.
  An inline call leaves them in context.
- Give each **agent role** a section inside one skill.
  Split by role only when the roles share almost nothing, because a near-copy per role is **duplication** that pays for a second description.

## Pruning

- Hunt [no-ops](glossary/no-op.md) sentence by sentence.
  Delete the sentence rather than trimming words from it.
- Hunt [audience drift](glossary/audience-drift.md) the same way.
- Leave a fact to the adjacent structure that maintains it.
  A count above a table is a second copy of the table, and it drifts.
- Prompt the positive.
  Keep a prohibition only as a [negation](glossary/negation.md) guardrail that cannot be phrased positively, and pair it with what to do instead.
- Give a reason only where it changes what the agent does.
- Write and check the prose with the `writing-prose` skill for the surface `skill`.
  If that skill is not available, notify the principal.

## Token budget

The default ceiling for `SKILL.md` is 1000 tokens, and this folder's `check.sh` enforces it.
In exceptional cases the principal (not the agent) may authorize a higher one.
Record it in the frontmatter as `metadata.token-budget-approved: <ceiling>`.

## Ship self-contained

**Self-containment** bounds what a skill may name:

- Name no project-specific document paths.
  State the rule as a principle, and use your own project as the worked example.
- Name no tool or CLI that the installing project may lack: write "view the issue", not a command.
- Reference other skills by name only.
  Write the reference to degrade, because a named skill may be absent.
- Leave a named skill's content in that skill.
  A sibling's format restated here is **duplication** that drifts on the sibling's next edit.
  Check every claim about a sibling against it before shipping.
- Keep cross-links resolving inside the folder.
  Invoke bundled files relative to this one, because the install path differs per project.
- Treat an environment variable that the skill reads as part of its contract.
  Name it, state what happens when it is unset, and document it where the project documents such variables.
- Keep out of the folder whatever should not ship, such as build artifacts and caches, because the folder ships verbatim.

## Outputs that outlive the run

The later reader of a posted comment, record or question is a human or a session without this skill.
Put what that reader needs into the artifact: what the answer is for, and where it goes next.
Guidance left in the skill reaches only the agent that ran it.

## Grading

Run the [baseline test](glossary/baseline-test.md) before writing the skill.
Turn every run where the skill went wrong into a scenario, and reuse the set as regression tests.
Record the agent harness and model version with each scenario.
Keep the scenarios outside the folder so that they never ship.

Cold-verify every documented invocation against the shipped tool.
Run it, or its help, from a directory that the authoring session did not prepare.
A flag that does not exist fails every run at that step, and the skill's own fallback wording disguises the cause.
Name a planned capability as pending, with its tracker reference.

## Deriving from upstream

To vendor someone else's skill, follow [deriving.md](deriving.md).

## Failure modes

Diagnose by symptom, then apply the cure in the linked entry.

| Symptom | Failure mode |
| --- | --- |
| A step ends before the work is done | [Premature completion](glossary/premature-completion.md) |
| The same meaning stated in two places | [Duplication](glossary/duplication.md) |
| Live content buried under what nobody removed | [Sediment](glossary/sediment.md) |
| Long, though every line is live and unique | [Sprawl](glossary/sprawl.md) |
| A line the model already obeys by default | [No-op](glossary/no-op.md) |
| Lines the operating agent never acts on | [Audience drift](glossary/audience-drift.md) |
| The banned behavior shows up more, not less | [Negation](glossary/negation.md) |
