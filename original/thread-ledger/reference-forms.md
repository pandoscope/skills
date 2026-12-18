# Reference forms

The reference list and the preflight's prose check read a reply's references in the forms below
([skills#411](https://github.com/pandoscope/skills/issues/411)).
Both read through the same recognizers and resolver, in `references/recognize/`,
so the check holds a reference to the linked shortcode form exactly where the list resolves it.

A sigil is `#` or `!`.
A reply's number is either a resolved reference or an unresolved number.

## Resolved references

The list resolves a reference in each of these forms, and in no other:

- A link to a ticket, pull request, comment or commit.
- `owner/repo#n`, with either sigil.
- A shortcode reference, such as `sk#411`.
- A repository name with a sigil, such as `evidence-memory#48`.
  The name is the last part of a repository that the shortcode map holds.
- A commit ID found in the session's clones.
- A branch `claude/<code><n>-<desc>`.
  Each `<code><n>` token names a ticket; a token without a code names nothing.
- An order's name.
  It names its order pull request, and the order's subject, which the order's file gives.
- A continuation: a bare `#n` or `!n` that directly follows a reference in one of the first four forms,
  or another continuation.
  Exactly one separator stands between the two, with or without whitespace around it:
  a comma, "and", "or", "&", "/", a comma with "and", a comma with "or".
  Whitespace alone is no separator.
  The number takes the repository of the reference before it,
  so in "decision-memory#12, #34 and #56" all three are items of decision-memory.
  A backtick ends a run of continuations, so no continuation crosses the edge of inline code.

Inside inline code, these forms count too.
The code stands for each commit ID it holds, and for the one ticket or pull request reference it holds;
code that holds several of them stands for none.
The prose check leaves inline code alone.

## Unresolved numbers

Every other bare `#n` or `!n` outside code is an unresolved number.
A bare number inside inline code or a fenced block is quoted material and gets no line.
A number without a sigil is never read.

An unresolved number is no item.
It enters neither the list's tree, nor the reference cache, nor the open file,
and the forge is not asked about it.

The list's part on this turn ends with a section under the line «Unresolved numbers».
The open file has no such section.
Each number as written has one line there, so `#7` and `!7` have two.
The line holds the number, a colon and its candidates, as in «- #476: » followed by one link.
A candidate is a ticket or pull request with that number that the session knows, whatever its sigil.
The session knows one when:

- a reply of the session resolved a reference to it, the current turn's reply included;
- a message the principal typed holds a reference to it in one of the forms above;
- it is an item of the turn's list or of the open file, as the same run builds them;
- a tool call of the session touched it: the call's input or result holds its forge path,
  `repos/<owner>/<repo>/issues/<n>` or `repos/<owner>/<repo>/pulls/<n>`, or its link,
  with no digit after the number, or the call created it and its result gives the number.
  A call of the ledger's own commands counts for nothing.

Each candidate is a link, with its title and state when the cache holds them.
Several candidates stand in the order of their `owner/repo`, separated by commas.
A number without any candidate has `(no repository named)` in their place.

The Stop hook asks a reply for the list's items, and for no line of this section.
An unresolved number alone makes no turn owe the list.
The prose check passes an unresolved number, and `--fix` leaves it as written.

## Adding a form

A new form adds one recognizer to the registry in `references/recognize/recognizers.mjs`
and one fixture table under `tests/original/thread-ledger/recognize/fixtures/`.
Where two recognizers match overlapping text, the one earlier in the registry wins.
