#!/usr/bin/env bats
# The hook of handoff-finishing (skills#283): while finishing is
# active, that is while the phase is listed, each prompt gets a
# reminder of the rule for requests; otherwise the hook adds nothing.

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME" && git rev-parse --show-toplevel)"
  FINISHING="$REPO_ROOT/original/handoff-finishing"
  TMP=$(mktemp -d)
  export HOME="$TMP/home"
  mkdir -p "$HOME"
  export HANDOFF_STATE="$TMP/state.json"
  unset HANDOFF_TRANSCRIPT
}

teardown() { rm -rf "$TMP"; }

# rule: the section "Requests while finishing" of SKILL.md, without
# its heading.
rule() {
  awk '/^## Requests while finishing$/ { r = 1; next } /^## / { r = 0 } r' "$FINISHING/SKILL.md"
}

@test "while the phase is listed, the hook adds the rule for requests" {
  echo '{"phase":"listed","draft_path":"/x/draft.md"}' > "$HANDOFF_STATE"
  run "$FINISHING/nudge.sh" <<< '{"session_id":"s1","prompt":"also fix the README"}'
  [ "$status" -eq 0 ]
  [[ "$output" == *"handoff-finishing is active"* ]]
  [[ "$output" == *"offered as a ticket and not started"* ]]
  expected=$(rule)
  [ -n "$expected" ]
  [[ "$output" == *"$expected"* ]]
}

@test "in any other phase the hook adds nothing" {
  for phase in "" written complete; do
    echo "{\"phase\":\"$phase\",\"draft_path\":\"/x/draft.md\"}" > "$HANDOFF_STATE"
    run "$FINISHING/nudge.sh" <<< '{"session_id":"s1"}'
    [ "$status" -eq 0 ]
    [ -z "$output" ]
  done
}

@test "without a state the hook adds nothing" {
  run "$FINISHING/nudge.sh" <<< '{"session_id":"s1"}'
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "the hook finds the session's own state through the hook input" {
  unset HANDOFF_STATE
  mkdir -p "$HOME/.claude/handoff-state"
  echo '{"phase":"listed"}' > "$HOME/.claude/handoff-state/s1.json"
  echo '{"phase":""}' > "$HOME/.claude/handoff-state/s2.json"
  run "$FINISHING/nudge.sh" <<< '{"session_id":"s1"}'
  [ "$status" -eq 0 ]
  [[ "$output" == *"handoff-finishing is active"* ]]
  run "$FINISHING/nudge.sh" <<< '{"session_id":"s2"}'
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "the hook fails and names the path when handoff-persisting is missing" {
  mkdir -p "$TMP/lone"
  cp -r "$FINISHING" "$TMP/lone/handoff-finishing"
  run "$TMP/lone/handoff-finishing/nudge.sh" <<< '{"session_id":"s1"}'
  [ "$status" -eq 1 ]
  [[ "$output" == *"$TMP/lone/handoff-finishing/../handoff-persisting/state.sh"* ]]
}

@test "while the phase is listed, a SKILL.md without the rule fails and says so" {
  mkdir -p "$TMP/skills"
  cp -r "$FINISHING" "$TMP/skills/handoff-finishing"
  cp -r "$REPO_ROOT/original/handoff-persisting" "$TMP/skills/handoff-persisting"
  sed -i 's/^## Requests while finishing$/## Something else/' "$TMP/skills/handoff-finishing/SKILL.md"
  echo '{"phase":"listed"}' > "$HANDOFF_STATE"
  run "$TMP/skills/handoff-finishing/nudge.sh" <<< '{"session_id":"s1"}'
  [ "$status" -eq 1 ]
  [[ "$output" == *"Requests while finishing"* ]]
  [[ "$output" == *"$TMP/skills/handoff-finishing/SKILL.md"* ]]
}
