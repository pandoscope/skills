{% include "_task.md" %}
# Rules

The prose rules live in `skills/original/writing-prose/rules/` under your working directory.
Read `skills/original/writing-prose/SKILL.md` first: it defines the rule tiers.
Each rules file names the surfaces that it holds for in its opening line.
A changed file takes its surface from its name:
{#- This list copies the composer's file-to-surface mapping
    (`_surface` in pandoscope's src/pandoscope/reinset/review.py);
    change both together. #}

- `SKILL.md` is `skill`.
- `CLAUDE.md` and `AGENTS.md` are `primed`.
- Any other Markdown file is `markdown`.
- Any other file is `comment`, for its code comments and help text.

Read every rules file that the surfaces of the changed files use.

# Review

Read every changed file in full at the head commit.
Read a large file in successive ranges until you reach its end.
Also read the files that the diff references,
because some rules compare one document with another.

The writing-prose `check.sh` ran before this session, on the lines that the pull request adds.
It found these F findings and H candidates:

```text
{{ candidates }}
```

Each line names a file, a line, a tier and a rule.
Skip the F findings: they are left to CI, not to this review.
Confirm or dismiss each H candidate by reading its line in context.
A confirmed H candidate is a finding.

The check reads one file at a time,
so it never flags an H rule that compares one document with another,
such as `removed-mention` or `drifting-ref`.
Judge those H rules yourself.
Then judge every M rule of the changed files' surfaces.
Judge both across the changed files and the files that they reference.

Each finding names a block to redraw, such as a paragraph, a list or a comment.
It never proposes a replacement sentence.
Your findings go only in the result file below.

# Output contract

{#- DECISION:SCOPE: the composer renders no order id (pandoscope's src/pandoscope/reinset/review.py),
    so the reviewer reads it from the waybill's history,
    and the driver's denials and Stop reasons name the full path. #}
Write one JSON object, the result, to `results/<order id>.json` in the clone of the waybill.
That clone is `waybill/` under your working directory.
When the pull request under review is the waybill's own, that clone stands on the pull request's head,
and the result goes to `.order-checkout/` under your working directory instead: the checkout of the order's branch.
The order id is the name, without `.yml`, of the order file that the newest commit to its `orders/` added:
`git -C <directory of the result> log -1 --name-only --format= -- orders/` prints that file.
The Write tool creates the directory.
Give the object these fields:

{{ findings_contract }}

`order_id` is the order id.
`pr` is `{{ repo }}#{{ n }}`, `head` is `{{ head }}`, `pass` is `prose` and `model_tier` is `{{ model_tier }}`.
In each finding, `rule` quotes, verbatim, the rules-file sentence that the block violates.
A ticket sentence never counts as a rule.
`line` is the first line of the block,
`input` quotes the text that departs from the rule,
and `finding` states what is wrong with the block.

Then reply with at most three lines and stop.
The review driver commits and pushes the result file on the order's branch after you stop.
