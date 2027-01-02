#!/usr/bin/env bats
# The store-backed gates: resolve-never-clone discovery, citations by
# rule id, and the refusal to run ahead of an unmerged session.

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME" && git rev-parse --show-toplevel)"
  SKILL="$REPO_ROOT/derived/grilling"
  RESOLVE="$SKILL/resolve-store.sh"
  TEST_DIR=$BATS_TEST_TMPDIR
  STORE="$TEST_DIR/decision-memory"
  # A store the harness would have cloned: a git repo with an origin/main.
  mkdir -p "$STORE"
  git init -q -b main "$STORE"
  git -C "$STORE" config user.email t@t
  git -C "$STORE" config user.name t
  printf 'machine-over-model: Prefers machine checks over model checks wherever feasible.\nconcrete-case: Builds only what a concrete case demands.\n' > "$STORE/preferences.txt"
  mkdir -p "$STORE/decisions"
  git -C "$STORE" add -A
  git -C "$STORE" commit -qm seed
  git -C "$STORE" update-ref refs/remotes/origin/main HEAD
  export DECISION_MEMORY_URL="https://example.invalid/decision-memory.git"
  export DECISION_MEMORY_ROOT="$STORE"
  # The session id comes from the test that needs one, never from the
  # runner: no session.env of the runner's, no variable of its own.
  export HOME="$TEST_DIR/home"
  mkdir -p "$HOME/.claude"
  unset CLAUDE_SESSION_ID CLAUDE_CODE_REMOTE_SESSION_ID
}

# The fixture session with its two placeholder rule ids rewritten to the
# given ids everywhere they appear -- citations, lineage and answer state
# stay consistent, so only the cited id varies. Each rule's text rides
# along as the store's line for that id says it now; an id the store
# lacks carries a text of its own, as every preference must.
mksession() {
  node -e '
    const fs = require("fs");
    const [fixture, store, out, ...ids] = process.argv.slice(1);
    const texts = new Map(
      fs.readFileSync(store, "utf8").split("\n").filter(Boolean)
        .map((line) => [line.slice(0, line.indexOf(": ")), line.slice(line.indexOf(": ") + 2)]),
    );
    let text = fs.readFileSync(fixture, "utf8");
    JSON.parse(text).preferences.forEach((pref, i) => {
      text = text.split(JSON.stringify(pref.id)).join(JSON.stringify(ids[i]));
    });
    const session = JSON.parse(text);
    session.preferences = ids.map((id) => ({ id, rule: texts.get(id) ?? "A rule the store does not hold." }));
    fs.writeFileSync(out, JSON.stringify(session));
  ' "$REPO_ROOT/tests/derived/grilling/fixtures/session.json" "$STORE/preferences.txt" "$TEST_DIR/s.json" "$@"
}

# A record on a session branch, cut from the store's main as it is now.
record_on_branch() {
  local branch="$1" content="$2"
  git -C "$STORE" checkout -q -b "$branch" main
  mkdir -p "$STORE/decisions"
  echo "$content" > "$STORE/decisions/20260815T000000Z-x.json"
  git -C "$STORE" add -A
  git -C "$STORE" commit -qm "decision(x): x"
  git -C "$STORE" checkout -q main
}

# Main takes a record as a commit of its own -- the copy a rebase or a
# squash merge leaves -- so no session branch is an ancestor of it.
record_on_main() {
  local content="$1"
  git -C "$STORE" checkout -q main
  mkdir -p "$STORE/decisions"
  echo "$content" > "$STORE/decisions/20260815T000000Z-x.json"
  git -C "$STORE" add -A
  git -C "$STORE" commit -qm "decision(x): x (rebased copy)"
  git -C "$STORE" update-ref refs/remotes/origin/main HEAD
}

@test "the store resolves to the harness clone, never a fresh one" {
  run "$RESOLVE" path
  [ "$status" -eq 0 ]
  [ "$output" = "$STORE" ]
}

@test "an unnamed store names the fix instead of cloning" {
  unset DECISION_MEMORY_URL DECISION_MEMORY_ROOT
  run "$RESOLVE" path
  [ "$status" -ne 0 ]
  [[ "$output" == *"unset"* ]]
}

@test "a missing clone tells the user to add the store as a session source" {
  unset DECISION_MEMORY_ROOT
  export HOME="$TEST_DIR"
  run "$RESOLVE" path
  [ "$status" -ne 0 ]
  [[ "$output" == *"session sources"* || "$output" == *"SESSION_ROOT"* ]]
}

@test "preferences are emitted with their rule ids for mechanical injection" {
  run "$RESOLVE" preferences
  [ "$status" -eq 0 ]
  node -e '
    const got = JSON.parse(process.argv[1]);
    const want = [
      { id: "machine-over-model", rule: "Prefers machine checks over model checks wherever feasible." },
      { id: "concrete-case", rule: "Builds only what a concrete case demands." },
    ];
    if (JSON.stringify(got) !== JSON.stringify(want)) {
      throw new Error("got " + JSON.stringify(got));
    }
  ' "$output"
}

@test "a store line without a rule id fails, naming the line" {
  printf 'machine-over-model: Prefers machine checks over model checks wherever feasible.\nBuilds only what a concrete case demands.\n' > "$STORE/preferences.txt"
  run "$RESOLVE" preferences
  [ "$status" -eq 1 ]
  [[ "$output" == *"Builds only what a concrete case demands."* ]]
  [[ "$output" == *"rule id"* ]]
}

@test "a settled store reports no unmerged records" {
  run "$RESOLVE" unmerged
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "records on an unmerged branch are reported" {
  git -C "$STORE" checkout -q -b session/1
  echo '{}' > "$STORE/decisions/20260815T000000Z-x.json"
  git -C "$STORE" add -A
  git -C "$STORE" commit -qm "decision(x): x"
  run "$RESOLVE" unmerged
  [ "$status" -eq 0 ]
  [[ "$output" == *"decisions/20260815T000000Z-x.json"* ]]
}

# pandoscope/skills#359: the records are compared with the store's base
# ref, so a clone that does not hold it answers nothing about them. An
# empty list would read as a settled store.
without_base_ref() {
  unmerged_record session/1 20260815T000000Z-x.json
  git -C "$STORE" update-ref -d refs/remotes/origin/main
}

@test "unmerged on a clone without a base ref fails, naming the ref and the fix" {
  without_base_ref
  run "$RESOLVE" unmerged
  [ "$status" -ne 0 ]
  [[ "$output" == *"origin/main"* ]]
  [[ "$output" == *"Fetch the store's default branch"* ]]
}

@test "unmerged fails, naming the ref, when origin/HEAD names one the clone lacks" {
  without_base_ref
  git -C "$STORE" symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/trunk
  run "$RESOLVE" unmerged
  [ "$status" -ne 0 ]
  [[ "$output" == *"origin/trunk"* ]]
}

@test "mode on a clone without a base ref reports recording blocked, with the error of unmerged" {
  without_base_ref
  run "$RESOLVE" mode
  [ "$status" -eq 3 ]
  [[ "$output" == *"THE STORE'S BASE REF CANNOT BE VERIFIED"* ]]
  [[ "$output" == *"origin/main"* ]]
  [[ "$output" == *"store mode: repo, recording blocked"* ]]
  [[ "$output" == *"recorded: "* ]]
  [[ "$output" == *"predictions: "* ]]
  [[ "$output" == *"unmerged records: "* ]]
  [[ "$output" != *"nothing blocks recording"* ]]
}

# The override lifts "one session at a time" for records the report can
# name. Without a base ref there are none to name.
@test "mode --override does not unblock a clone without a base ref" {
  without_base_ref
  run "$RESOLVE" mode --override "$OVERRIDE"
  [ "$status" -eq 3 ]
  [[ "$output" == *"recording blocked"* ]]
}

@test "check.sh on a clone without a base ref fails and shows the error of unmerged" {
  mksession machine-over-model concrete-case
  without_base_ref
  run "$SKILL/check.sh" "$TEST_DIR/s.json"
  [ "$status" -eq 1 ]
  [[ "$output" == *"THE STORE'S BASE REF CANNOT BE VERIFIED"* ]]
  [[ "$output" == *"origin/main"* ]]
  [[ "$output" != *"residue"* ]]
}

@test "check.sh --override does not pass a clone without a base ref" {
  mksession machine-over-model concrete-case
  without_base_ref
  run "$SKILL/check.sh" "$TEST_DIR/s.json" --override "$OVERRIDE"
  [ "$status" -eq 1 ]
  [[ "$output" == *"THE STORE'S BASE REF CANNOT BE VERIFIED"* ]]
}

# The default branch need not be main: origin/HEAD names it.
@test "a base that origin/HEAD alone names answers as a settled store" {
  mksession machine-over-model concrete-case
  git -C "$STORE" update-ref refs/remotes/origin/trunk HEAD
  git -C "$STORE" symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/trunk
  git -C "$STORE" update-ref -d refs/remotes/origin/main
  run "$RESOLVE" unmerged
  [ "$status" -eq 0 ]
  [ -z "$output" ]
  run "$RESOLVE" mode
  [ "$status" -eq 0 ]
  [[ "$output" == *"nothing blocks recording"* ]]
  run "$SKILL/check.sh" "$TEST_DIR/s.json"
  [ "$status" -eq 0 ]
}

@test "check.sh accepts citations by the store's rule ids" {
  mksession machine-over-model concrete-case
  run "$SKILL/check.sh" "$TEST_DIR/s.json"
  [ "$status" -eq 0 ]
}

# pandoscope/skills#368: the text rides along for the reader; the store
# rewording a rule after the session leaves the citation standing.
@test "check.sh accepts a citation by id after the store rewords the rule" {
  mksession machine-over-model concrete-case
  printf 'machine-over-model: Prefers a machine check to a model check wherever one is feasible.\nconcrete-case: Builds only what a concrete case demands.\n' > "$STORE/preferences.txt"
  run "$SKILL/check.sh" "$TEST_DIR/s.json"
  [ "$status" -eq 0 ]
}

@test "check.sh rejects a citation whose id is not in the store" {
  mksession machine-over-model ghost-rule
  run "$SKILL/check.sh" "$TEST_DIR/s.json"
  [ "$status" -eq 1 ]
  [[ "$output" == *"NOT IN THE STORE"* ]]
  [[ "$output" == *"ghost-rule"* ]]
  [ "$(grep -o 'NOT IN THE STORE' <<<"$output" | wc -l)" -eq 1 ]
}

# pandoscope/skills#379: the lineage shows every rule's id and full text,
# so a preference without its text fails, in one message.
@test "check.sh fails a preference without its text in one message naming it and the injection" {
  mksession machine-over-model concrete-case
  node -e '
    const fs = require("fs");
    const s = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    delete s.preferences[1].rule;
    fs.writeFileSync(process.argv[1], JSON.stringify(s));
  ' "$TEST_DIR/s.json"
  run "$SKILL/check.sh" "$TEST_DIR/s.json"
  [ "$status" -eq 1 ]
  [ "$(grep -c 'concrete-case' <<<"$output")" -eq 1 ]
  [[ "$output" == *"resolve-store.sh preferences"* ]]
  [[ "$output" != *"machine-over-model"* ]]
  [[ "$output" != *"NOT IN THE STORE"* ]]
}

@test "check.sh gives a session citing plain text one message naming the format" {
  run "$SKILL/check.sh" "$REPO_ROOT/tests/derived/grilling/fixtures/session-plain-text.json"
  [ "$status" -eq 1 ]
  [ "$(grep -o 'the session format before rule ids' <<<"$output" | wc -l)" -eq 1 ]
  [[ "$output" == *"resolve-store.sh preferences"* ]]
  [[ "$output" != *"NOT IN THE STORE"* ]]
}

# pandoscope/skills#368: a session branch whose records main took as a
# rebased or squashed copy is no ancestor of main, yet nothing on it is
# unmerged.
@test "records main holds as a rebased copy are not reported" {
  record_on_branch session/1 '{"id": "x"}'
  record_on_main '{"id": "x"}'
  run "$RESOLVE" unmerged
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "check.sh passes when the session branch's records merged as a squashed copy" {
  mksession machine-over-model concrete-case
  record_on_branch session/1 '{"id": "x"}'
  record_on_main '{"id": "x"}'
  run "$SKILL/check.sh" "$TEST_DIR/s.json"
  [ "$status" -eq 0 ]
  [[ "$output" != *"NOT MERGED"* ]]
}

@test "a record whose content differs from main's is still reported" {
  record_on_branch session/1 '{"id": "x", "chosen": "A1"}'
  record_on_main '{"id": "x", "chosen": "A2"}'
  run "$RESOLVE" unmerged
  [ "$status" -eq 0 ]
  [ "$output" = "decisions/20260815T000000Z-x.json" ]
}

@test "check.sh fails while a previous session's records are unmerged" {
  mksession machine-over-model concrete-case
  git -C "$STORE" checkout -q -b session/1
  echo '{}' > "$STORE/decisions/20260815T000000Z-x.json"
  git -C "$STORE" add -A
  git -C "$STORE" commit -qm "decision(x): x"
  run "$SKILL/check.sh" "$TEST_DIR/s.json"
  [ "$status" -eq 1 ]
  [[ "$output" == *"NOT MERGED"* ]]
}

@test "an unresolved store skips the store checks out loud, without failing" {
  unset DECISION_MEMORY_URL DECISION_MEMORY_ROOT
  run "$SKILL/check.sh" "$REPO_ROOT/tests/derived/grilling/fixtures/session.json"
  [ "$status" -eq 0 ]
  [[ "$output" == *"RECORDING SKIPPED"* ]]
}

# The loud shape is the convention, so it is pinned rather than trusted:
# a failure nobody notices is a failure that did not happen. Asserted
# against the raw stream -- bats trims $output, and the blank lines
# around the banner are half of what makes it pop.
@test "failures are loud: warning banner, bold headline, blank lines around" {
  unset DECISION_MEMORY_URL DECISION_MEMORY_ROOT
  run bash -c '"$1" path 2>"$2"' _ "$RESOLVE" "$TEST_DIR/err"
  [ "$status" -ne 0 ]
  grep -Fq '⚠️  **GRILLING: NO DECISION STORE IS NAMED**  ⚠️' "$TEST_DIR/err"
  banner=$(grep -Fn '⚠️  **GRILLING' "$TEST_DIR/err" | head -1 | cut -d: -f1)
  [ -z "$(sed -n "$((banner - 1))p" "$TEST_DIR/err")" ]
  [ -z "$(sed -n "$((banner + 1))p" "$TEST_DIR/err")" ]
  # The fix is indented under the banner, not jammed against it.
  [[ "$(sed -n "$((banner + 2))p" "$TEST_DIR/err")" == "    "* ]]
}

# The store mode, stated before the first question (pandoscope/skills#325):
# exit 0 when the session can record, 3 when the principal decides first.
@test "mode: a settled repo store says where rulings go and that nothing blocks" {
  run "$RESOLVE" mode
  [ "$status" -eq 0 ]
  [[ "$output" == *"store mode: repo"* ]]
  [[ "$output" == *"$STORE"* ]]
  [[ "$output" == *"target artifact"* ]]
  [[ "$output" == *"nothing blocks recording"* ]]
}

@test "mode: unmerged records block recording and put the choice to the principal" {
  git -C "$STORE" checkout -q -b session/1
  echo '{}' > "$STORE/decisions/20260815T000000Z-x.json"
  git -C "$STORE" add -A
  git -C "$STORE" commit -qm "decision(x): x"
  run "$RESOLVE" mode
  [ "$status" -eq 3 ]
  [[ "$output" == *"store mode: repo, recording blocked"* ]]
  [[ "$output" == *"decisions/20260815T000000Z-x.json"* ]]
  [[ "$output" == *"clear the backlog"* ]]
  [[ "$output" == *"go on"* ]]
}

@test "mode: an unnamed store runs in mode none and puts the choice to the principal" {
  unset DECISION_MEMORY_URL DECISION_MEMORY_ROOT
  run "$RESOLVE" mode
  [ "$status" -eq 3 ]
  [[ "$output" == *"store mode: none"* ]]
  [[ "$output" == *"target artifact"* ]]
  [[ "$output" == *"fix the configuration"* ]]
  [[ "$output" == *"go on"* ]]
}

@test "mode: a named store whose clone does not resolve blocks recording" {
  unset DECISION_MEMORY_ROOT
  export HOME="$TEST_DIR"
  run "$RESOLVE" mode
  [ "$status" -eq 3 ]
  [[ "$output" == *"recording blocked"* ]]
  [[ "$output" == *"SESSION_ROOT"* ]]
  [[ "$output" == *"fix the configuration"* ]]
  [[ "$output" == *"go on in mode none"* ]]
}

# A store root the environment names by hand is trusted no further than
# one found under SESSION_ROOT: no clone there, no recording.
@test "mode: a DECISION_MEMORY_ROOT that holds no clone blocks recording" {
  export DECISION_MEMORY_ROOT="$TEST_DIR/not-a-clone"
  mkdir -p "$DECISION_MEMORY_ROOT"
  run "$RESOLVE" mode
  [ "$status" -eq 3 ]
  [[ "$output" == *"recording blocked"* ]]
  [[ "$output" == *"DECISION_MEMORY_ROOT"* ]]
  [[ "$output" != *"nothing blocks recording"* ]]
}

@test "path: a DECISION_MEMORY_ROOT that does not exist names the fix" {
  export DECISION_MEMORY_ROOT="$TEST_DIR/nonexistent"
  run "$RESOLVE" path
  [ "$status" -eq 1 ]
  [[ "$output" == *"DECISION_MEMORY_ROOT"* ]]
}

# Every mode report names all four: the mode, what is recorded where,
# where predictions come from, and whether unmerged records block.
@test "mode: the report for an unresolved clone names predictions and unmerged records" {
  unset DECISION_MEMORY_ROOT
  export HOME="$TEST_DIR"
  run "$RESOLVE" mode
  [ "$status" -eq 3 ]
  [[ "$output" == *"predictions: cold"* ]]
  [[ "$output" == *"unmerged records: "*"until the clone resolves"* ]]
}

# recording.md lets the principal decide on an unmerged backlog, so
# check.sh names the rule that holds rather than a flat refusal.
@test "check.sh on unmerged records leaves the next session to the principal" {
  mksession machine-over-model concrete-case
  git -C "$STORE" checkout -q -b session/1
  echo '{}' > "$STORE/decisions/20260815T000000Z-x.json"
  git -C "$STORE" add -A
  git -C "$STORE" commit -qm "decision(x): x"
  run "$SKILL/check.sh" "$TEST_DIR/s.json"
  [ "$status" -eq 1 ]
  [[ "$output" != *"no new grilling session may open"* ]]
  [[ "$output" == *"not finished until the records merge"* ]]
  [[ "$output" == *"the principal decides"* ]]
}

# The principal's override of "one session at a time" (pandoscope/skills#366):
# the sentence from chat, passed as an explicit argument and printed back.
OVERRIDE="Okay, let's grill now and use it as the trial"

# One session's records on a branch of their own, not yet merged.
unmerged_record() {
  git -C "$STORE" checkout -q -b "$1"
  mkdir -p "$STORE/decisions"
  echo '{}' > "$STORE/decisions/$2"
  git -C "$STORE" add -A
  git -C "$STORE" commit -qm "decision(x): x"
  git -C "$STORE" checkout -q main
}

@test "mode --override: an open session no longer blocks, and the override is printed" {
  unmerged_record session/1 20260815T000000Z-x.json
  run "$RESOLVE" mode --override "$OVERRIDE"
  [ "$status" -eq 0 ]
  [[ "$output" == *"one session at a time: overridden by the principal"* ]]
  [[ "$output" == *"$OVERRIDE"* ]]
  [[ "$output" == *"own branch from main"* ]]
  [[ "$output" == *"decisions/20260815T000000Z-x.json"* ]]
  [[ "$output" != *"recording blocked"* ]]
}

@test "mode --override on a settled store still prints the override" {
  run "$RESOLVE" mode --override "$OVERRIDE"
  [ "$status" -eq 0 ]
  [[ "$output" == *"one session at a time: overridden by the principal"* ]]
  [[ "$output" == *"$OVERRIDE"* ]]
}

@test "mode --override without a sentence is refused" {
  run "$RESOLVE" mode --override
  [ "$status" -eq 1 ]
  [[ "$output" == *"sentence"* ]]
  run "$RESOLVE" mode --override ""
  [ "$status" -eq 1 ]
  [[ "$output" == *"sentence"* ]]
}

@test "check.sh --override passes for a session whose own pull request is open" {
  mksession machine-over-model concrete-case
  unmerged_record session/1 20260815T000000Z-x.json
  unmerged_record session/2 20261211T000000Z-y.json
  run "$SKILL/check.sh" "$TEST_DIR/s.json" --override "$OVERRIDE"
  [ "$status" -eq 0 ]
  [[ "$output" == *"one session at a time: overridden by the principal"* ]]
  [[ "$output" == *"$OVERRIDE"* ]]
  [[ "$output" == *"decisions/20261211T000000Z-y.json"* ]]
  [[ "$output" != *"NOT MERGED"* ]]
}

@test "check.sh --override without a sentence is refused" {
  mksession machine-over-model concrete-case
  run "$SKILL/check.sh" "$TEST_DIR/s.json" --override
  [ "$status" -eq 2 ]
  [[ "$output" == *"sentence"* ]]
}

# The principal's ruling of 2026-12-16 on pandoscope/skills#366:
# resolve-store.sh keeps to the repo's bash code-line limit by sourcing
# its functions from a library, not through an allowlist entry. The
# limit and its measure stay with the file-length hook, so this test
# runs that hook, with the token cap its configuration names and with
# no allowlist.
@test "resolve-store.sh and its library stay under the repo's bash code-line limit" {
  [ -f "$SKILL/store-lib.sh" ] && [ -f "$SKILL/session-branch-lib.sh" ] && [ -f "$SKILL/unmerged-lib.sh" ]
  cap=$(sed -n 's/.*check_file_length\.py --max-tokens \([0-9][0-9]*\).*/\1/p' "$REPO_ROOT/.pre-commit-config.yaml")
  [ -n "$cap" ]
  cd "$REPO_ROOT"
  run python3 scripts/check_file_length.py --max-tokens "$cap" --allowlist /dev/null \
    derived/grilling/resolve-store.sh derived/grilling/store-lib.sh derived/grilling/session-branch-lib.sh \
    derived/grilling/unmerged-lib.sh
  [ "$status" -eq 0 ] || { echo "$output"; false; }
}

@test "resolve-store.sh sources its functions and defines none of its own" {
  grep -qE '^\. "\$HERE/store-lib\.sh"$' "$RESOLVE"
  run grep -nE '^[[:space:]]*[A-Za-z_][A-Za-z0-9_]*\(\)[[:space:]]*\{' "$RESOLVE"
  [ "$status" -eq 1 ] || { echo "functions defined in resolve-store.sh: $output"; false; }
}

@test "the store library runs nothing when sourced, and its functions work alone" {
  run bash -c '. "$1"' _ "$SKILL/store-lib.sh"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
  run bash -c '. "$1"; declare -F die store_path default_ref unmerged_records preferences_json store_mode >/dev/null && store_path' _ "$SKILL/store-lib.sh"
  [ "$status" -eq 0 ]
  [ "$output" = "$STORE" ]
}

# pandoscope/skills#424: a promotion session follows its own Record step,
# so its own records are unmerged on its own pull request. That pull
# request is no backlog: `mode --session-branch` leaves its records out,
# on the local branch and on the pushed one alike.
SESSION_BRANCH="session/20261217T000000Z"

own_records_pushed() {
  unmerged_record "$SESSION_BRANCH" 20261217T000000Z-own.json
  git -C "$STORE" update-ref "refs/remotes/origin/$SESSION_BRANCH" "refs/heads/$SESSION_BRANCH"
}

@test "mode --session-branch: only the session's own records unmerged, nothing blocks" {
  own_records_pushed
  run "$RESOLVE" mode --session-branch "$SESSION_BRANCH"
  [ "$status" -eq 0 ]
  [[ "$output" == *"nothing blocks recording"* ]]
  [[ "$output" == *"$SESSION_BRANCH"* ]]
  [[ "$output" != *"20261217T000000Z-own.json"* ]]
  [[ "$output" != *"recording blocked"* ]]
}

@test "mode --session-branch: other sessions' records are named, the session's own are left out" {
  own_records_pushed
  unmerged_record session/1 20261216T000000Z-other.json
  run "$RESOLVE" mode --session-branch "$SESSION_BRANCH"
  [ "$status" -eq 3 ]
  [[ "$output" == *"recording blocked"* ]]
  [[ "$output" == *"decisions/20261216T000000Z-other.json"* ]]
  [[ "$output" != *"20261217T000000Z-own.json"* ]]
}

@test "mode --session-branch with --override lists only the other sessions' records" {
  own_records_pushed
  unmerged_record session/1 20261216T000000Z-other.json
  run "$RESOLVE" mode --session-branch "$SESSION_BRANCH" --override "$OVERRIDE"
  [ "$status" -eq 0 ]
  [[ "$output" == *"$OVERRIDE"* ]]
  [[ "$output" == *"decisions/20261216T000000Z-other.json"* ]]
  [[ "$output" != *"20261217T000000Z-own.json"* ]]
}

# A plain `mode` finds the session's own branch itself (the principal's
# ruling on the review of sk!427): the branch the store clone is on, when
# `record.py open` made it for this session, as its state file in the
# clone says. The session that runs `mode` is named as pandoscope/meta#302
# describes; these tests name it by CLAUDE_SESSION_ID, the source a local
# session sets, unless they say otherwise.
THIS_SESSION="session_this"

# $1: the session the state file names, "null" for none. No source names
# the session that runs `mode`.
branch_opened_by() {
  own_records_pushed
  git -C "$STORE" checkout -q "$SESSION_BRANCH"
  printf '{\n  "branch": "%s",\n  "session": %s\n}\n' "$SESSION_BRANCH" "$1" > "$STORE/.recorder-session.json"
}

session_open_by() {
  branch_opened_by "$1"
  export CLAUDE_SESSION_ID="$THIS_SESSION"
}

own_session_open() { session_open_by "\"$THIS_SESSION\""; }

@test "plain mode leaves out the records of the branch record.py open made, while the clone is on it" {
  own_session_open
  run "$RESOLVE" mode
  [ "$status" -eq 0 ]
  [[ "$output" == *"nothing blocks recording"* ]]
  [[ "$output" == *"$SESSION_BRANCH"* ]]
  [[ "$output" != *"20261217T000000Z-own.json"* ]]
}

@test "plain mode names other sessions' unmerged records and leaves out its own" {
  unmerged_record session/1 20261216T000000Z-other.json
  own_session_open
  run "$RESOLVE" mode
  [ "$status" -eq 3 ]
  [[ "$output" == *"decisions/20261216T000000Z-other.json"* ]]
  [[ "$output" != *"20261217T000000Z-own.json"* ]]
}

@test "plain mode counts the records of a branch the clone is on that record.py open did not make" {
  own_records_pushed
  git -C "$STORE" checkout -q "$SESSION_BRANCH"
  run "$RESOLVE" mode
  [ "$status" -eq 3 ]
  [[ "$output" == *"decisions/20261217T000000Z-own.json"* ]]
}

# The principal's ruling on the second review of sk!427 (finding 0): a
# store branch an earlier session opened is backlog, named and blocking,
# though the clone is still on it.
@test "plain mode counts the records of a branch an earlier session opened, while the clone is on it" {
  session_open_by '"session_earlier"'
  run "$RESOLVE" mode
  [ "$status" -eq 3 ]
  [[ "$output" == *"recording blocked"* ]]
  [[ "$output" == *"decisions/20261217T000000Z-own.json"* ]]
  [[ "$output" == *"session_earlier"* ]]
  [[ "$output" != *"this session's own"* ]]
}

@test "plain mode counts the records of a branch whose state file names no session" {
  session_open_by null
  run "$RESOLVE" mode
  [ "$status" -eq 3 ]
  [[ "$output" == *"decisions/20261217T000000Z-own.json"* ]]
  [[ "$output" != *"this session's own"* ]]
}

@test "plain mode counts the records of the session branch when nothing names this session" {
  branch_opened_by "\"$THIS_SESSION\""
  run "$RESOLVE" mode
  [ "$status" -eq 3 ]
  [[ "$output" == *"decisions/20261217T000000Z-own.json"* ]]
  [[ "$output" == *"this session is unset"* ]]
  [[ "$output" == *"session.env"* ]]
  [[ "$output" == *"CLAUDE_CODE_REMOTE_SESSION_ID"* ]]
  [[ "$output" == *"CLAUDE_SESSION_ID"* ]]
  [[ "$output" != *"this session's own"* ]]
}

@test "plain mode fails, naming the state file, when the file does not read" {
  own_session_open
  echo 'not json' > "$STORE/.recorder-session.json"
  run "$RESOLVE" mode
  [ "$status" -eq 1 ]
  [[ "$output" == *".recorder-session.json"* ]]
  [[ "$output" != *"nothing blocks recording"* ]]
}

# The principal's ruling on the second review of sk!427 (finding 1): the
# unreadable state file is reported and fails whatever the clone is on.
@test "plain mode fails, naming the state file, when the file does not read and HEAD is detached" {
  own_session_open
  echo 'not json' > "$STORE/.recorder-session.json"
  git -C "$STORE" checkout -q --detach
  run "$RESOLVE" mode
  [ "$status" -eq 1 ]
  [[ "$output" == *".recorder-session.json"* ]]
  [[ "$output" != *"recording blocked"* ]]
}

@test "plain mode counts the records of the session branch once the clone has left it" {
  own_session_open
  git -C "$STORE" checkout -q main
  run "$RESOLVE" mode
  [ "$status" -eq 3 ]
  [[ "$output" == *"decisions/20261217T000000Z-own.json"* ]]
}

@test "mode --session-branch naming a branch the clone lacks fails, naming it" {
  run "$RESOLVE" mode --session-branch session/ghost
  [ "$status" -eq 1 ]
  [[ "$output" == *"session/ghost"* ]]
  [[ "$output" != *"nothing blocks recording"* ]]
}

@test "mode --session-branch naming the store's default branch is refused" {
  run "$RESOLVE" mode --session-branch main
  [ "$status" -eq 1 ]
  [[ "$output" == *"default branch"* ]]
}

@test "--session-branch belongs to mode and needs a branch" {
  run "$RESOLVE" unmerged --session-branch "$SESSION_BRANCH"
  [ "$status" -eq 1 ]
  [[ "$output" == *"BELONGS TO MODE"* ]]
  run "$RESOLVE" mode --session-branch
  [ "$status" -eq 1 ]
  [[ "$output" == *"record.py open"* ]]
}

# The principal's ruling on the review of sk!427: each option fails when
# given twice, as --override did before the options were parsed in a loop.
@test "--override given twice fails, naming it" {
  run "$RESOLVE" mode --override "$OVERRIDE" --override "$OVERRIDE"
  [ "$status" -eq 1 ]
  [[ "$output" == *"--override GIVEN TWICE"* ]]
  [[ "$output" != *"nothing blocks recording"* ]]
}

@test "--session-branch given twice fails, naming it" {
  own_records_pushed
  run "$RESOLVE" mode --session-branch "$SESSION_BRANCH" --session-branch "$SESSION_BRANCH"
  [ "$status" -eq 1 ]
  [[ "$output" == *"--session-branch GIVEN TWICE"* ]]
  [[ "$output" != *"nothing blocks recording"* ]]
}

# The principal's ruling on the third review of sk!427 (finding 0): `mode`
# takes the session id from SESSION_ID, or from SESSION_URL, in
# ~/.claude/session.env; where the file lacks both, from the harness's
# CLAUDE_CODE_REMOTE_SESSION_ID=cse_<id>, which is the session
# session_<id>; and CLAUDE_SESSION_ID last (pandoscope/meta#302). Each
# test below names the session by one source alone.
@test "plain mode leaves out the session's own records when only CLAUDE_CODE_REMOTE_SESSION_ID names it" {
  branch_opened_by "\"$THIS_SESSION\""
  export CLAUDE_CODE_REMOTE_SESSION_ID="cse_this"
  run "$RESOLVE" mode
  [ "$status" -eq 0 ]
  [[ "$output" == *"nothing blocks recording"* ]]
  [[ "$output" != *"20261217T000000Z-own.json"* ]]
}

@test "plain mode leaves out the session's own records when only SESSION_ID in session.env names it" {
  branch_opened_by "\"$THIS_SESSION\""
  echo "SESSION_ID=$THIS_SESSION" > "$HOME/.claude/session.env"
  run "$RESOLVE" mode
  [ "$status" -eq 0 ]
  [[ "$output" == *"nothing blocks recording"* ]]
  [[ "$output" != *"20261217T000000Z-own.json"* ]]
}

@test "plain mode leaves out the session's own records when only SESSION_URL in session.env names it" {
  branch_opened_by "\"$THIS_SESSION\""
  echo "SESSION_URL=https://claude.ai/code/$THIS_SESSION" > "$HOME/.claude/session.env"
  run "$RESOLVE" mode
  [ "$status" -eq 0 ]
  [[ "$output" == *"nothing blocks recording"* ]]
  [[ "$output" != *"20261217T000000Z-own.json"* ]]
}

@test "session.env names the session before the harness variable, and that before CLAUDE_SESSION_ID" {
  branch_opened_by "\"$THIS_SESSION\""
  printf 'SESSION_ROOT=/x\nSESSION_URL=https://claude.ai/code/%s\n' "$THIS_SESSION" > "$HOME/.claude/session.env"
  export CLAUDE_CODE_REMOTE_SESSION_ID="cse_other" CLAUDE_SESSION_ID="session_local"
  run "$RESOLVE" session
  [ "$status" -eq 0 ]
  [ "$output" = "$THIS_SESSION" ]
  rm "$HOME/.claude/session.env"
  run "$RESOLVE" session
  [ "$status" -eq 0 ]
  [ "$output" = "session_other" ]
  unset CLAUDE_CODE_REMOTE_SESSION_ID
  run "$RESOLVE" session
  [ "$status" -eq 0 ]
  [ "$output" = "session_local" ]
}

@test "session: SESSION_ID in session.env comes before SESSION_URL" {
  printf 'SESSION_URL=https://claude.ai/code/session_url\nSESSION_ID=session_id\n' > "$HOME/.claude/session.env"
  run "$RESOLVE" session
  [ "$status" -eq 0 ]
  [ "$output" = "session_id" ]
}

@test "session fails, naming every source, when nothing names this session" {
  run "$RESOLVE" session
  [ "$status" -eq 1 ]
  [[ "$output" == *"session.env"* ]]
  [[ "$output" == *"CLAUDE_CODE_REMOTE_SESSION_ID"* ]]
  [[ "$output" == *"CLAUDE_SESSION_ID"* ]]
}

@test "a CLAUDE_CODE_REMOTE_SESSION_ID not of the form cse_<id> fails, naming it" {
  export CLAUDE_CODE_REMOTE_SESSION_ID="nonsense"
  run "$RESOLVE" session
  [ "$status" -eq 1 ]
  [[ "$output" == *"CLAUDE_CODE_REMOTE_SESSION_ID"* ]]
  [[ "$output" == *"nonsense"* ]]
  branch_opened_by "\"$THIS_SESSION\""
  run "$RESOLVE" mode
  [ "$status" -eq 1 ]
  [[ "$output" == *"nonsense"* ]]
}

@test "a SESSION_URL in session.env that names no session_<id> fails, naming it" {
  echo "SESSION_URL=https://claude.ai/code/" > "$HOME/.claude/session.env"
  run "$RESOLVE" session
  [ "$status" -eq 1 ]
  [[ "$output" == *"SESSION_URL"* ]]
  [[ "$output" == *"session.env"* ]]
}

@test "session takes no option" {
  run "$RESOLVE" session --override "$OVERRIDE"
  [ "$status" -eq 1 ]
  [[ "$output" == *"--override BELONGS TO MODE"* ]]
}

# The store report names the session end of pandoscope/skills#452 (the
# principal's ruling on finding 1 of review_spec-fidelity_sonnet_sk453_1):
# the session marks its pull request ready and the merge bot merges it,
# with no review and merge left to the principal.
NEW_END="the session marks its pull request ready, and the merge bot merges it once the store's checks pass"

@test "mode: a settled store's report has the session mark its pull request ready and the bot merge it" {
  run "$RESOLVE" mode
  [ "$status" -eq 0 ]
  [[ "$output" == *"$NEW_END"* ]]
  [[ "$output" != *"review"* ]]
}

@test "mode --override: the report has the session mark its pull request ready and the bot merge it" {
  unmerged_record session/1 20260815T000000Z-x.json
  run "$RESOLVE" mode --override "$OVERRIDE"
  [ "$status" -eq 0 ]
  [[ "$output" == *"$NEW_END"* ]]
  [[ "$output" != *"review"* ]]
}

@test "mode: the backlog's report clears it by the earlier session's ready pull request and the bot's merge" {
  unmerged_record session/1 20260815T000000Z-x.json
  run "$RESOLVE" mode
  [ "$status" -eq 3 ]
  [[ "$output" == *"clear the backlog (the earlier session marks its pull request ready, and the merge bot merges it once the store's checks pass)"* ]]
  [[ "$output" != *"review"* ]]
}

# pandoscope/skills#519: a clone of depth 1 with all branches holds each
# branch's tip alone, so once the default branch has moved, git finds no
# merge base of a session branch and the store's base ref.
# $1: the depth of the clone, which the session then reads.
clone_of_moved_store() {
  record_on_branch session/1 '{"id": "x"}'
  git -C "$STORE" commit -q --allow-empty -m later
  git clone -q --depth "$1" --no-single-branch "file://$STORE" "$TEST_DIR/clone"
  export DECISION_MEMORY_ROOT="$TEST_DIR/clone"
}

@test "a shallow clone that holds the merge base names the branch's record as before" {
  clone_of_moved_store 2
  run "$RESOLVE" unmerged
  [ "$status" -eq 0 ]
  [ "$output" = "decisions/20260815T000000Z-x.json" ]
}

@test "unmerged fails on a branch without a merge base, naming the branch and the fix" {
  clone_of_moved_store 1
  run "$RESOLVE" unmerged
  [ "$status" -ne 0 ]
  [[ "$output" == *"no merge base"* ]]
  [[ "$output" == *"refs/remotes/origin/session/1"* ]]
  [[ "$output" == *"Fetch the missing history: git -C $TEST_DIR/clone fetch --unshallow origin"* ]]
}

@test "the fetch that the error names gives unmerged its answer back" {
  clone_of_moved_store 1
  run "$RESOLVE" unmerged
  fix=$(sed -n 's/^ *Fetch the missing history: //p' <<<"$output")
  [ -n "$fix" ]
  bash -c "$fix"
  run "$RESOLVE" unmerged
  [ "$status" -eq 0 ]
  [ "$output" = "decisions/20260815T000000Z-x.json" ]
}

@test "mode on a branch without a merge base reports recording blocked, override or not" {
  clone_of_moved_store 1
  run "$RESOLVE" mode
  [ "$status" -eq 3 ]
  [[ "$output" == *"refs/remotes/origin/session/1"* ]]
  [[ "$output" == *"store mode: repo, recording blocked"* ]]
  [[ "$output" != *"nothing blocks recording"* ]]
  run "$RESOLVE" mode --override "$OVERRIDE"
  [ "$status" -eq 3 ]
  [[ "$output" == *"recording blocked"* ]]
}

@test "check.sh fails on a branch without a merge base, override or not" {
  mksession machine-over-model concrete-case
  clone_of_moved_store 1
  run "$SKILL/check.sh" "$TEST_DIR/s.json"
  [ "$status" -eq 1 ]
  [[ "$output" == *"refs/remotes/origin/session/1"* ]]
  [[ "$output" != *"residue"* ]]
  run "$SKILL/check.sh" "$TEST_DIR/s.json" --override "$OVERRIDE"
  [ "$status" -eq 1 ]
}

@test "mode on a branch without a merge base does not blame the base ref, which verifies" {
  clone_of_moved_store 1
  run "$RESOLVE" mode
  [ "$status" -eq 3 ]
  [[ "$output" == *"recorded: nothing reaches the store until the unmerged records can be read"* ]]
  [[ "$output" != *"base ref verifies"* ]]
}
