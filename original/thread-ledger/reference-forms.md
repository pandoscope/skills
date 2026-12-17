# Reference forms

The reference list and the preflight's prose check read a reply's references in the forms below
([skills#411](https://github.com/pandoscope/skills/issues/411)).
Both read through the same recognizers and resolver, in `references/recognize/`,
so the check links a number the list links, and passes one that names no repository.

"Near" means in the same sentence or list item.
A sentence ends at a period, question mark or exclamation mark,
also when a closing parenthesis, an emphasis marker or a closing quote follows it.
Of several names near a number, the last one before it wins.
A repository name inside a link label, a link's repository, or a repository name alone in inline code is no name near a number;
only a guess takes it.

- A link to a ticket, pull request, comment or commit; `owner/repo#n`; a shortcode reference;
  a commit ID found in the session's clones.
- A repository name of the shortcode map with a sigil, such as `evidence-memory#48`.
- A bare `#n` or `!n` with a shortcode or repository name near it:
  "decision-memory pull requests #12, #34 and #56".
- Numbers after one of the nouns pull request, PR, ticket or issue, with a name near them.
  Nothing stands between noun and number but a colon or the words is, are, was, were, number and numbered:
  "Open decision-memory PRs are 12, 34, 56." and "The decision-memory PR number 12 is open."
- A number with a name near it, when an earlier reply of the session named that repository's item.
- A bare `#n` or `!n` with no name near it, when earlier replies named exactly one item numbered so.
- Inline code that holds exactly one ticket or pull request reference of these forms.
  Each commit ID in inline code is a reference, however many the code holds,
  and none counts toward that one ticket or pull request reference.
- A branch `claude/<code><n>-<desc>`: each `<code><n>` token names a ticket,
  and a token without a code names no repository.
- An order's name, which names its order pull request and its subject.

An earlier reply named an item when it qualified the number with a repository,
or when the store's reference cache holds the item as found.
An item of a repository outside the shortcode map counts too,
so items numbered alike in two repositories are two items;
a number without a repository written resolves inside the map only, except through a guess.
A miss in the cache never counts, and neither does a guess.

A bare `#n` or `!n`, or a number after one of the nouns, that fits no form gets a guess
from the first of these candidates that exists:
the shortcode or repository name in plain text last before it in the reply, across its text blocks;
a repository name inside inline code or a link label, or a link's repository, in the same sentence or list item;
the item that earlier replies named most recently with that number.
The list links the guessed item with its title and state and ends its line with `(guess)`,
even when earlier replies named it or a thread of the session tracks it,
and the prose check passes it.
When the turn also names the item in another form, its line has no mark.
An item that only guesses named stays out of the open file,
unless it is the ticket of an item another form named,
and the open file marks no guess.
A number without any candidate stands unlinked as `#n (no repository named)`,
and the forge is not asked about it.

A new form adds one recognizer to the registry in `references/recognize/recognizers.mjs`
and one fixture table under `tests/original/thread-ledger/recognize/fixtures/`.
