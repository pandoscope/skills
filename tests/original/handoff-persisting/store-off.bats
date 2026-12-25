#!/usr/bin/env bats
# A session without its session-memory store (meta#209): the store is
# named by SESSION_MEMORY_URL, and the session has no clone of it. A
# role that can work without the store runs without the handoff, so the
# guard lets every compaction run, and each hook says once that the
# store is off.

load store_helper

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME" && git rev-parse --show-toplevel)"
  SKILL="$REPO_ROOT/original/handoff-persisting"
  TEST_DIR=$BATS_TEST_TMPDIR
  store_isolate
  export HANDOFF_STATE="$TEST_DIR/state.json"
  export HANDOFF_TRANSCRIPT="$TEST_DIR/transcript.jsonl"
  echo '{"type":"user"}' > "$HANDOFF_TRANSCRIPT"
  # The session root holds no clone of the store.
  mkdir -p "$HOME/.claude" "$TEST_DIR/root"
  printf 'SESSION_ROOT=%s\n' "$TEST_DIR/root" > "$HOME/.claude/session.env"
  export SESSION_MEMORY_URL="https://forge.example.test/org/session-memory.git"
}

@test "with the store off, the guard lets a compaction without a marker run" {
  run "$SKILL/guard.sh" <<< '{"session_id":"s1","trigger":"auto"}'
  [ "$status" -eq 0 ]
  # PreCompact shows the user a systemMessage; plain stdout reaches nobody.
  run jq -r .systemMessage <<< "$output"
  [ "$status" -eq 0 ]
  [[ "$output" == *"session-memory store is off"* ]]
  [[ "$output" != *"forge.example.test"* ]]
}

@test "with the store off, the guard says so once and then stays quiet" {
  run "$SKILL/guard.sh" <<< '{"session_id":"s1","trigger":"manual"}'
  [ "$status" -eq 0 ]
  [ -n "$output" ]
  run "$SKILL/guard.sh" <<< '{"session_id":"s1","trigger":"manual"}'
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "with the store off, verify says once that it is off" {
  run "$SKILL/verify.sh" <<< '{"session_id":"s1","source":"compact"}'
  [ "$status" -eq 0 ]
  [[ "$output" == *"session-memory store is off"* ]]
  [[ "$output" != *"forge.example.test"* ]]
  run "$SKILL/verify.sh" <<< '{"session_id":"s1","source":"compact"}'
  [ "$status" -eq 0 ]
  [[ "$output" != *"session-memory store is off"* ]]
}

@test "a store clone in the session root is not off: the guard blocks without a marker" {
  git init -q -b main "$TEST_DIR/root/session-memory"
  git -C "$TEST_DIR/root/session-memory" remote add origin "$SESSION_MEMORY_URL"
  run "$SKILL/guard.sh" <<< '{"session_id":"s1","trigger":"auto"}'
  [ "$status" -eq 2 ]
  [[ "$output" == *"COMPACTION BLOCKED"* ]]
}

@test "without SESSION_MEMORY_URL no store is off: the guard blocks without a marker" {
  unset SESSION_MEMORY_URL
  run "$SKILL/guard.sh" <<< '{"session_id":"s1","trigger":"auto"}'
  [ "$status" -eq 2 ]
}

@test "HANDOFF_STORE names the place: the store is not off, the guard blocks without a marker" {
  git init -q -b main "$TEST_DIR/own-store"
  export HANDOFF_STORE="$TEST_DIR/own-store"
  run "$SKILL/guard.sh" <<< '{"session_id":"s1","trigger":"auto"}'
  [ "$status" -eq 2 ]
}
