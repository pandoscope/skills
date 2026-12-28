#!/usr/bin/env bats
# writing-prose check.sh: F rules fail the run, H rules print candidates.
# Test names carry the tier and rule id ("F filler ...", "H hedging ..."):
# the coverage test reads them to prove every F rule has a failing and a
# passing case, and every H rule a candidate case.

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME" && git rev-parse --show-toplevel)"
  CHECK="$REPO_ROOT/original/writing-prose/check.sh"
  TEST_DIR=$BATS_TEST_TMPDIR
}

# Writes stdin to $TEST_DIR/$1 and prints the path.
text() {
  cat > "$TEST_DIR/$1"
  printf '%s\n' "$TEST_DIR/$1"
}

@test "an unknown surface is a usage error" {
  f=$(printf 'Plain text.\n' | text a.md)
  run "$CHECK" novel "$f"
  [ "$status" -eq 2 ]
  [[ "$output" == *"surface"* ]]
}

@test "F filler fails on basically, really and simply, naming file, line and rule" {
  f=$(printf 'This is basically a wrapper.\nThe hook really runs.\nIt simply exits.\n' | text a.md)
  run "$CHECK" markdown "$f"
  [ "$status" -eq 1 ]
  [[ "$output" == *"a.md:1: F filler:"* ]]
  [[ "$output" == *"a.md:2: F filler:"* ]]
  [[ "$output" == *"a.md:3: F filler:"* ]]
}

@test "F filler passes clean text and ignores code" {
  f=$(printf 'The hook runs.\nIt calls `just build --simply`.\n\n```sh\njust test --really\n```\n' | text a.md)
  run "$CHECK" markdown "$f"
  [ "$status" -eq 0 ]
  [[ "$output" != *"filler"* ]]
}

@test "F pleasantry fails on an opener or offer" {
  f=$(printf 'Sure! The hook runs.\nHappy to help with that.\n' | text a.md)
  run "$CHECK" markdown "$f"
  [ "$status" -eq 1 ]
  [[ "$output" == *"a.md:1: F pleasantry"* ]]
  [[ "$output" == *"a.md:2: F pleasantry"* ]]
}

@test "F pleasantry passes 'make sure' and 'be sure'" {
  f=$(printf 'Make sure the hook runs.\nBe sure to pin it.\n' | text a.md)
  run "$CHECK" markdown "$f"
  [ "$status" -eq 0 ]
}

@test "F store-id fails on a decision record id" {
  f=$(printf 'Ruled in 20260729T120404Z-comments-state-present.\n' | text a.md)
  run "$CHECK" markdown "$f"
  [ "$status" -eq 1 ]
  [[ "$output" == *"F store-id"* ]]
}

@test "F store-id passes plain dates and times" {
  f=$(printf 'Released 2026-07-29 at 12:04 UTC.\n' | text a.md)
  run "$CHECK" markdown "$f"
  [ "$status" -eq 0 ]
}

@test "F tracker-placeholder fails on an angle placeholder in tracker text" {
  f=$(printf 'Run it on decisions/<id>.json.\n' | text t.md)
  run "$CHECK" tracker "$f"
  [ "$status" -eq 1 ]
  [[ "$output" == *"F tracker-placeholder"* ]]
}

@test "F tracker-placeholder passes guillemets, code spans and HTML tags" {
  f=$(printf 'Run it on decisions/«id».json.\nOr `decisions/<id>.json`.\nLine<br>break.\n' | text t.md)
  run "$CHECK" ticket "$f"
  [[ "$output" != *"tracker-placeholder"* ]]
}

@test "F code-placeholder fails on a guillemet in a code comment" {
  f=$(printf 'x = 1  # not this\n# Reads decisions/«id».json.\n' | text c.py)
  run "$CHECK" comment "$f"
  [ "$status" -eq 1 ]
  [[ "$output" == *"c.py:2: F code-placeholder"* ]]
}

@test "F code-placeholder passes angle placeholders in comments" {
  f=$(printf '# Reads decisions/<id>.json.\n' | text c.py)
  run "$CHECK" comment "$f"
  [ "$status" -eq 0 ]
}

@test "F commit-link fails on a bare or backticked commit hash in tracker text" {
  f=$(printf 'Fixed in 9020b19.\nSee `1ea7679`.\n' | text t.md)
  run "$CHECK" tracker "$f"
  [ "$status" -eq 1 ]
  [[ "$output" == *"t.md:1: F commit-link"* ]]
  [[ "$output" == *"t.md:2: F commit-link"* ]]
}

@test "F commit-link passes linked hashes and owner/repo@sha" {
  f=$(printf 'Fixed in [9020b19](https://github.com/o/r/commit/9020b19abc).\nAlso o/r@1ea7679.\nThe word deadbeef and 1234567 are no hashes.\n' | text t.md)
  run "$CHECK" tracker "$f"
  [[ "$output" != *"commit-link"* ]]
}

@test "F ungrilled fails on a ticket that never states its grilling" {
  f=$(printf '## What to build\n\nA check.\n' | text t.md)
  run "$CHECK" ticket "$f"
  [ "$status" -eq 1 ]
  [[ "$output" == *"F ungrilled"* ]]
}

@test "F ungrilled passes a ticket that says it was not grilled" {
  f=$(printf 'Not grilled. Scoped in chat.\n\n## What to build\n\nA check.\n' | text t.md)
  run "$CHECK" ticket "$f"
  [[ "$output" != *"ungrilled"* ]]
}

@test "without --before the run says which rules it skipped" {
  f=$(printf 'The hook runs.\n' | text a.md)
  run "$CHECK" markdown "$f"
  [ "$status" -eq 0 ]
  [[ "$output" == *"skipped code-exact"* ]]
  [[ "$output" == *"skipped reflow"* ]]
}

@test "F code-exact fails when a rewrite changes a code block" {
  old=$(printf 'Run this:\n\n```sh\nmake test\n```\n' | text old.md)
  f=$(printf 'Run:\n\n```sh\nmake tests\n```\n' | text a.md)
  run "$CHECK" markdown "$f" --before "$old"
  [ "$status" -eq 1 ]
  [[ "$output" == *"a.md:3: F code-exact"* ]]
}

@test "F code-exact passes when only prose changed" {
  old=$(printf 'Run this now:\n\n```sh\nmake test\n```\n' | text old.md)
  f=$(printf 'Run:\n\n```sh\nmake test\n```\n' | text a.md)
  run "$CHECK" markdown "$f" --before "$old"
  [ "$status" -eq 0 ]
}

@test "F reflow fails on a paragraph rewrapped without a word changed" {
  old=$(printf 'The hook runs first. It reads\nthe order and exits.\n' | text old.md)
  f=$(printf 'The hook runs first.\nIt reads the order and exits.\n' | text a.md)
  run "$CHECK" markdown "$f" --before "$old"
  [ "$status" -eq 1 ]
  [[ "$output" == *"a.md:1: F reflow"* ]]
}

@test "F reflow passes an edited paragraph and a style commit's rewrap" {
  old=$(printf 'The hook runs first. It reads\nthe order and exits.\n' | text old.md)
  f=$(printf 'The hook runs first.\nIt reads the order, then exits.\n' | text a.md)
  run "$CHECK" markdown "$f" --before "$old"
  [ "$status" -eq 0 ]
  g=$(printf 'The hook runs first.\nIt reads the order and exits.\n' | text b.md)
  run "$CHECK" markdown "$g" --before "$old" --style
  [ "$status" -eq 0 ]
}

# H rules print a candidate and never fail the run on their own.
candidate() {
  local surface=$1 id=$2 line=$3 content=$4
  f=$(printf '%b' "$content" | text x.md)
  run "$CHECK" "$surface" "$f"
  [ "$status" -eq 0 ]
  [[ "$output" == *"x.md:$line: H $id"* ]]
}

@test "H filler-sense flags just in its time sense, without failing the run" {
  candidate markdown filler-sense 1 'Reading it is how the session gets the content it just asked for.\n'
  [[ "$output" != *"F filler:"* ]]
}
@test "H filler-sense flags actually in its contrast sense, without failing the run" {
  candidate markdown filler-sense 1 'The review compares what was actually built with the spec.\n'
  [[ "$output" != *"F filler:"* ]]
}
@test "H filler-sense flags each of just and actually on one line" {
  f=$(printf 'It just ran what was actually built.\n' | text a.md)
  run "$CHECK" markdown "$f"
  [ "$status" -eq 0 ]
  [ "$(grep -c 'a.md:1: H filler-sense: "just"' <<< "$output")" -eq 1 ]
  [ "$(grep -c 'a.md:1: H filler-sense: "actually"' <<< "$output")" -eq 1 ]
}
@test "H hedging flags hedges and signposts" { candidate markdown hedging 1 'Note that the hook might run twice.\n'; }
@test "H not-just flags the not-just-but escalation" { candidate markdown not-just 1 'It is not only a bug but a design flaw.\n'; }
@test "H ai-pattern flags stock rhetorical frames" { candidate markdown ai-pattern 1 'Not because it fails, but because it drifts.\n'; }
@test "H abbreviation flags an unknown abbreviation once" { candidate markdown abbreviation 1 'The QZX runs. The QZX stops.\n'; }
@test "H one-fact flags a clause-dense sentence" { candidate markdown one-fact 1 'The hook reads the order, checks the clone, switches the ref, and exits.\n'; }
@test "H actor-subject flags a config as subject" { candidate markdown actor-subject 1 'The config decides which clone runs.\n'; }
@test "H verb-distance flags a subject held apart from its verb" { candidate markdown verb-distance 1 'The hook, between the two steps, runs.\n'; }
@test "H relative-clause flags a reduced relative" { candidate markdown relative-clause 1 'Each clone named in the block switches.\n'; }
@test "H event-noun flags a nominalized event" { candidate markdown event-noun 1 'The creation of the branch happens first.\n'; }
@test "H present-tense flags history in prose" { candidate markdown present-tense 1 'The hook no longer reads the file.\n'; }
@test "H removed-mention flags a removal note" { candidate markdown removed-mention 1 'The flag was removed in 2.0.\n'; }
@test "H non-requirement flags a stated non-requirement" { candidate markdown non-requirement 1 'Key order does not matter.\n'; }
@test "H pitch flags value words" { candidate markdown pitch 1 'A powerful, seamless check.\n'; }
@test "H drifting-ref flags a count tied to position" { candidate markdown drifting-ref 1 'The seven examples above show it.\n'; }
@test "H drifting-ref flags a count that the list after it states" { candidate markdown drifting-ref 1 'The composer writes six keys to the answers file: `detected` and `order`.\n'; }
@test "H drifting-ref leaves a count that no list restates" {
  f=$(printf 'The loop retries three times.\nCheck 3 fires: the ledger has no event.\n' | text x.md)
  run "$CHECK" markdown "$f"
  [[ "$output" != *"drifting-ref"* ]]
}
@test "H line-ref flags a line-number reference" { candidate markdown line-ref 1 'See check.awk:42 for the rule.\n'; }
@test "H glossary-marking flags a plain mention after the term's link" { candidate markdown glossary-marking 2 'The [drift](drift.md) check runs.\nIt reports drift per file.\n'; }
@test "H sembr flags two sentences on one line" { candidate markdown sembr 1 'The hook runs. It exits.\n'; }
@test "H hard-wrap flags a wrapped tracker paragraph" { candidate tracker hard-wrap 1 'The hook runs first and\nthen exits.\n'; }
@test "H ticket-code flags a path in a ticket" { candidate ticket ticket-code 2 'Not grilled.\nEdit original/writing-prose/check.awk.\n'; }

# The awk implementations differ in their regular expressions.
# Runs the check with `awk` naming the implementation $1,
# and expects the verb-distance candidate and no other.
verb_distance_under() {
  local awk_path
  # DECISION:FALLBACK — missing: the implementation $1 (skills#499).
  # In its place: nothing, the test skips.
  # The session is told: the skip line names $1.
  # Test: "H verb-distance flags the words before a comma under gawk",
  # which takes this path where gawk is not installed.
  awk_path=$(command -v "$1") || skip "$1 is not installed"
  mkdir "$TEST_DIR/bin"
  ln -s "$awk_path" "$TEST_DIR/bin/awk"
  f=$(printf 'A human reads chat, so write it in natural language, tersely.\n' | text a.md)
  PATH="$TEST_DIR/bin:$PATH" run "$CHECK" skill "$f"
  [ "$status" -eq 0 ]
  [ "$(grep -E '^[^ ]+: [FH] ' <<< "$output")" = "$f:1: H verb-distance: bring the verb within four words of its subject" ]
}

@test "H verb-distance flags the words before a comma under gawk" { verb_distance_under gawk; }
@test "H verb-distance flags the words before a comma under mawk" { verb_distance_under mawk; }

@test "H sembr stays quiet on lines a rewrite left unchanged" {
  old=$(printf 'The hook runs. It exits.\n' | text old.md)
  f=$(printf 'The hook runs. It exits.\n\nA new line.\n' | text a.md)
  run "$CHECK" markdown "$f" --before "$old"
  [[ "$output" != *"H sembr"* ]]
}

@test "H glossary-marking passes bold later mentions" {
  f=$(printf 'The [drift](drift.md) check runs.\nIt reports **drift** per file.\n' | text a.md)
  run "$CHECK" markdown "$f"
  [[ "$output" != *"glossary-marking"* ]]
}

# Rule ids with their tier from the rules files: "F filler", "M referent".
rules_ids() {
  sed -n 's/^- `\([a-z-]*\)` \[\([FHM]\)\] .*/\2 \1/p' "$REPO_ROOT"/original/writing-prose/rules/*.md | sort
}

@test "the shared rules list just and actually under filler-sense, with the sense that passes" {
  shared="$REPO_ROOT/original/writing-prose/rules/shared.md"
  sense=$(grep '^- `filler-sense` \[H\] ' "$shared")
  [[ "$sense" == *'"just"'*"time sense"* ]]
  [[ "$sense" == *'"actually"'*"contrast sense"* ]]
  filler=$(grep '^- `filler` \[F\] ' "$shared")
  [[ "$filler" != *'"just"'* ]]
  [[ "$filler" != *'"actually"'* ]]
}

@test "every rule id appears once across the rules files" {
  run bash -c "$(declare -f rules_ids); REPO_ROOT=$REPO_ROOT; rules_ids | awk '{print \$2}' | sort | uniq -d"
  [ -n "$(rules_ids)" ]
  [ -z "$output" ]
}

@test "the check implements exactly the F and H rules of the rules files" {
  run "$CHECK" --list
  [ "$status" -eq 0 ]
  [ "$(printf '%s\n' "$output" | sort)" = "$(rules_ids | grep -v '^M ')" ]
}

@test "every F rule has a failing and a passing test, every H rule a candidate test" {
  for id in $(rules_ids | sed -n 's/^F //p'); do
    grep -q "@test \"F $id fails" "$BATS_TEST_FILENAME" || { echo "no failing test for $id"; return 1; }
    grep -q "@test \"F $id passes" "$BATS_TEST_FILENAME" || { echo "no passing test for $id"; return 1; }
  done
  for id in $(rules_ids | sed -n 's/^H //p'); do
    grep -q "@test \"H $id flags" "$BATS_TEST_FILENAME" || { echo "no candidate test for $id"; return 1; }
  done
}

@test "a run ends with the M rules of its surface as residue" {
  f=$(printf 'The hook runs.\n' | text a.md)
  run "$CHECK" markdown "$f"
  [ "$status" -eq 0 ]
  [[ "$output" == *"M referent:"* ]]
  [[ "$output" != *"M chat-sentences"* ]]
  run "$CHECK" chat "$f"
  [[ "$output" == *"M chat-sentences:"* ]]
  [[ "$output" != *"M referent"* ]]
}

@test "--rules names the rules files a surface reads" {
  run "$CHECK" --rules skill
  [ "$status" -eq 0 ]
  [[ "$output" == *"rules/shared.md"* ]]
  [[ "$output" == *"rules/skill.md"* ]]
  [[ "$output" != *"rules/tracker.md"* ]]
}

@test "the skill passes the writing-skills check" {
  run "$REPO_ROOT/derived/writing-skills/check.sh" "$REPO_ROOT/original/writing-prose"
  [ "$status" -eq 0 ]
}

@test "frontmatter is not judged as prose" {
  f=$(printf -- '---\nname: x\ndescription: >\n  Rules per surface, and the loop\n  that checks them.\n---\n\n# X\n' | text SKILL.md)
  run "$CHECK" skill "$f"
  [[ "$output" != *"H sembr"* ]]
}

@test "commit messages may state history" {
  f=$(printf 'fix: restore the check\n\nThe hook no longer read the file; the flag was removed in 2.0.\n' | text msg)
  run "$CHECK" commit "$f"
  [[ "$output" != *"H present-tense"* ]]
  [[ "$output" != *"H removed-mention"* ]]
}

@test "a quoted word is a mention, not a use" {
  f=$(printf 'Cut filler words such as "just" and "really".\nCut openers like “sure”.\n' | text a.md)
  run "$CHECK" markdown "$f"
  [ "$status" -eq 0 ]
  [[ "$output" != *"filler"* ]]
  [[ "$output" != *"F pleasantry"* ]]
}

@test "H abbreviation stays quiet on an all-caps phrase" {
  f=$(printf 'ACTIVE EVERY RESPONSE once triggered.\nPut notes in the BREAKING CHANGE footer.\n' | text a.md)
  run "$CHECK" markdown "$f"
  [[ "$output" != *"H abbreviation"* ]]
}

@test "F code-placeholder passes a guillemet that is no placeholder" {
  f=$(printf 'if (s ~ /[«»]/) exit 1  # matches either guillemet\n' | text c.awk)
  run "$CHECK" comment "$f"
  [[ "$output" != *"code-placeholder"* ]]
}

@test "H long-line flags a long prose line with no clause boundary" {
  long='The runner reads every numbered file in the checked out steps directory of the environment repository in file name order today.'
  candidate markdown long-line 1 "$long\n"
}

@test "H long-line stays quiet on a long line that is mostly a link" {
  f=$(printf 'See [the steps](https://github.com/pandoscope/meta/blob/main/environment/hooks/session-start.d/README.md#the-numbered-steps-and-their-order).\n' | text a.md)
  run "$CHECK" markdown "$f"
  [[ "$output" != *"H long-line"* ]]
}

@test "F reflow fails on a rewrapped comment block" {
  old=$(printf 'x=1\n# The hook runs first. It reads\n# the order and exits.\ny=2\n' | text old.sh)
  f=$(printf 'x=1\n# The hook runs first.\n# It reads the order and exits.\ny=2\n' | text a.sh)
  run "$CHECK" comment "$f" --before "$old"
  [ "$status" -eq 1 ]
  [[ "$output" == *"a.sh:2: F reflow"* ]]
}

@test "F reflow passes an edited comment block and code-only changes" {
  old=$(printf 'x=1\n# The hook runs first. It reads\n# the order and exits.\ny=2\n' | text old.sh)
  f=$(printf 'x=3\n# The hook runs first.\n# It reads the order, then exits.\ny=4\n' | text a.sh)
  run "$CHECK" comment "$f" --before "$old"
  [ "$status" -eq 0 ]
}

@test "H sembr flags two sentences on one comment line" {
  f=$(printf 'x=1\n# The hook runs. It exits.\n' | text a.sh)
  run "$CHECK" comment "$f"
  [[ "$output" == *"a.sh:2: H sembr"* ]]
}

@test "--rules gives comments the layout rules and Markdown keeps them" {
  run "$CHECK" --rules comment
  [[ "$output" == *"rules/layout.md"* ]]
  run "$CHECK" --rules markdown
  [[ "$output" == *"rules/layout.md"* ]]
  run "$CHECK" --rules tracker
  [[ "$output" != *"rules/layout.md"* ]]
}

@test "H sembr stays quiet on a break before a conjunction" {
  f=$(printf 'The runner always exits 0\nand names the step that failed,\nor the file it did not run.\nIt logs what it saw\nso the next reader can check it.\n' | text a.md)
  run "$CHECK" markdown "$f"
  [[ "$output" != *"H sembr"* ]]
}

@test "H sembr still flags a break inside a clause" {
  candidate markdown sembr 2 'The hook reads the\norder file.\n'
}
