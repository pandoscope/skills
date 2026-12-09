#!/usr/bin/env bats

load store_helper

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME" && git rev-parse --show-toplevel)"
  SKILL="$REPO_ROOT/original/handoff-persisting"
  TMP=$(mktemp -d)
  store_isolate
  export HANDOFF_STATE="$TMP/state.json"
  export CLAUDE_SETTINGS="$TMP/settings.json"
  export HANDOFF_TRANSCRIPT="$TMP/transcript.jsonl"
  # check.sh completes only a run that recorded the phase written (E4).
  record_written "$HANDOFF_STATE"
  cat > "$TMP/handoff.md" <<'MD'
# Handoff

## Finish first

- [x] model: write the tickets

## Open state

| Item | State | Next |
| --- | --- | --- |
| repo#1 fix | open | merge it |

## Persisted

- none
MD
  {
    echo '{"type":"user"}'
    echo '{"type":"assistant","message":{"usage":{"input_tokens":5,"cache_creation_input_tokens":2000,"cache_read_input_tokens":640000,"output_tokens":10}}}'
  } > "$TMP/transcript.jsonl"
}

teardown() { rm -rf "$TMP"; }

@test "mark then check passes, marker carries url and context tokens" {
  run "$SKILL/mark.sh" "$TMP/handoff.md" "https://example.com/h"
  [ "$status" -eq 0 ]
  grep -q '"context_tokens":642005' "$HANDOFF_STATE"
  grep -q '"published_url":"https://example.com/h"' "$HANDOFF_STATE"
  run "$SKILL/check.sh"
  [ "$status" -eq 0 ]
}

@test "the last usage wins, not an earlier one" {
  echo '{"type":"assistant","message":{"usage":{"input_tokens":1,"cache_creation_input_tokens":2,"cache_read_input_tokens":3,"output_tokens":4}}}' \
    >> "$TMP/transcript.jsonl"
  run "$SKILL/mark.sh" "$TMP/handoff.md"
  [ "$status" -eq 0 ]
  grep -q '"context_tokens":6' "$HANDOFF_STATE"
}

@test "mark without a findable transcript records null and warns" {
  run env HANDOFF_TRANSCRIPT="$TMP/nope.jsonl" "$SKILL/mark.sh" "$TMP/handoff.md"
  [ "$status" -eq 0 ]
  grep -q '"context_tokens":null' "$HANDOFF_STATE"
  [[ "$output" == *"fall back to marker age"* ]]
}

@test "a transcript with no usage yet records null and warns" {
  echo '{"type":"user"}' > "$TMP/transcript.jsonl"
  run "$SKILL/mark.sh" "$TMP/handoff.md"
  [ "$status" -eq 0 ]
  grep -q '"context_tokens":null' "$HANDOFF_STATE"
  [[ "$output" == *"fall back to marker age"* ]]
}

@test "mark refuses a missing or empty handoff file" {
  : > "$TMP/handoff.md"
  run "$SKILL/mark.sh" "$TMP/handoff.md"
  [ "$status" -eq 1 ]
}

@test "check fails loudly without a marker" {
  run "$SKILL/check.sh"
  [ "$status" -eq 1 ]
  [[ "$output" == *"NO FRESHNESS MARKER"* ]]
}

@test "check fails when the marker predates the run" {
  "$SKILL/mark.sh" "$TMP/handoff.md" > /dev/null
  . "$SKILL/state.sh"
  handoff_state_set "$HANDOFF_STATE" written_epoch "$(( $(date +%s) - 1800 ))"
  touch -d '30 minutes ago' "$TMP/handoff.md"
  run "$SKILL/check.sh"
  [ "$status" -eq 1 ]
  [[ "$output" == *"MARKER PREDATES THIS RUN"* ]]
}

@test "check fails when the marked handoff disappeared" {
  "$SKILL/mark.sh" "$TMP/handoff.md" > /dev/null
  rm "$TMP/handoff.md"
  run "$SKILL/check.sh"
  [ "$status" -eq 1 ]
  [[ "$output" == *"MISSING OR EMPTY"* ]]
}

@test "a usage outside an assistant message is not the context size" {
  echo '{"type":"user","toolUseResult":{"usage":{"input_tokens":300000,"cache_creation_input_tokens":0,"cache_read_input_tokens":0,"output_tokens":9}}}' \
    >> "$TMP/transcript.jsonl"
  run "$SKILL/mark.sh" "$TMP/handoff.md"
  [ "$status" -eq 0 ]
  grep -q '"context_tokens":642005' "$HANDOFF_STATE"
}

@test "a usage line with no token counts records null, not zero" {
  echo '{"type":"assistant","message":{"usage":{"output_tokens":4}}}' >> "$TMP/transcript.jsonl"
  run "$SKILL/mark.sh" "$TMP/handoff.md"
  [ "$status" -eq 0 ]
  grep -q '"context_tokens":null' "$HANDOFF_STATE"
  [[ "$output" == *"fall back to marker age"* ]]
}

# --- the completion criteria of run 2 (skills#267) ------------------

@test "check passes and sets the phase complete" {
  "$SKILL/mark.sh" "$TMP/handoff.md" > /dev/null
  run "$SKILL/check.sh"
  [ "$status" -eq 0 ]
  grep -q '"phase":"complete"' "$HANDOFF_STATE"
}

@test "check fails without the Persisted heading" {
  sed -i '/^## Persisted/,$d' "$TMP/handoff.md"
  "$SKILL/mark.sh" "$TMP/handoff.md" > /dev/null
  run "$SKILL/check.sh"
  [ "$status" -eq 1 ]
  [[ "$output" == *"NO PERSISTED LIST"* ]]
  ! grep -q '"phase":"complete"' "$HANDOFF_STATE" || false
}

@test "check fails on a Persisted heading without an item" {
  sed -i '/^- none$/d' "$TMP/handoff.md"
  "$SKILL/mark.sh" "$TMP/handoff.md" > /dev/null
  run "$SKILL/check.sh"
  [ "$status" -eq 1 ]
  [[ "$output" == *"NO PERSISTED LIST"* ]]
}

@test "check fails when the handoff changed after the marker" {
  "$SKILL/mark.sh" "$TMP/handoff.md" > /dev/null
  touch -d '1 minute' "$TMP/handoff.md"
  run "$SKILL/check.sh"
  [ "$status" -eq 1 ]
  [[ "$output" == *"HANDOFF CHANGED AFTER THE MARKER"* ]]
  ! grep -q '"phase":"complete"' "$HANDOFF_STATE" || false
}

@test "check fails while the finish-first list is not settled" {
  sed -i 's/- \[x\] model: write the tickets/- [ ] model: write the tickets/' "$TMP/handoff.md"
  "$SKILL/mark.sh" "$TMP/handoff.md" > /dev/null
  run "$SKILL/check.sh"
  [ "$status" -eq 1 ]
  [[ "$output" == *"FINISH-FIRST LIST NOT SETTLED"* ]]
  [[ "$output" == *"unticked: model: write the tickets"* ]]
}

@test "a state write after marking does not make an old marker young" {
  "$SKILL/mark.sh" "$TMP/handoff.md" > /dev/null
  . "$SKILL/state.sh"
  handoff_state_set "$HANDOFF_STATE" written_epoch "$(( $(date +%s) - 1800 ))"
  touch -d '30 minutes ago' "$TMP/handoff.md"
  handoff_state_set "$HANDOFF_STATE" phase written
  run "$SKILL/check.sh"
  [ "$status" -eq 1 ]
  [[ "$output" == *"MARKER PREDATES THIS RUN"* ]]
}

@test "check's residue asks for the handoff's location as SKILL.md records it (item 21)" {
  "$SKILL/mark.sh" "$TMP/handoff.md" > /dev/null
  run "$SKILL/check.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"its location recorded in the marker: its path in the store"* ]]
  [[ "$output" != *"its URL recorded"* ]]
}

# persisted <section>: the fixture handoff with this Persisted section.
persisted() {
  { sed '/^## Persisted/,$d' "$TMP/handoff.md"; printf '%s\n' "$1"; } > "$TMP/h.md"
  mv "$TMP/h.md" "$TMP/handoff.md"
}

@test "a fenced Persisted list counts for nothing (D7)" {
  persisted $'## Notes\n\n```markdown\n## Persisted\n\n- none\n```'
  "$SKILL/mark.sh" "$TMP/handoff.md" > /dev/null
  run "$SKILL/check.sh"
  [ "$status" -ne 0 ]
  [[ "$output" == *"NO PERSISTED LIST"* ]]
}

@test "the Persisted list reads plus, numbered and sub-headed items (D7)" {
  for section in $'## Persisted\n\n+ none' $'## Persisted\n\n1. none' \
                 $'## Persisted\n\n### From the sweep\n\n- ruling -> rulings.md'; do
    persisted "$section"
    "$SKILL/mark.sh" "$TMP/handoff.md" > /dev/null
    run "$SKILL/check.sh"
    [[ "$output" != *"NO PERSISTED LIST"* ]]
    [ "$status" -eq 0 ]
  done
}

@test "check's residue asks for nothing run 2 does not do (point 14)" {
  "$SKILL/mark.sh" "$TMP/handoff.md" > /dev/null
  run "$SKILL/check.sh"
  [ "$status" -eq 0 ]
  [[ "$output" != *"tickets and progress records"* ]]
}

@test "check refuses a run that never recorded the phase written (E4)" {
  "$SKILL/mark.sh" "$TMP/handoff.md" > /dev/null
  bash -c '. "$1/state.sh"; handoff_state_set "$HANDOFF_STATE" phase listed' _ "$SKILL"
  run "$SKILL/check.sh"
  [ "$status" -ne 0 ]
  [[ "$output" == *"PHASE NOT WRITTEN"* ]]
  ! grep -q '"phase":"complete"' "$HANDOFF_STATE" || false
}
