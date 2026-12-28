# Shared setup of the tests that push to or restore from a store
# (skills#267): a bare remote with one commit, a clone of it named by
# HANDOFF_STORE, and session s1 with its state and draft under
# $TEST_DIR/state.

# store_isolate: no store of the person running the tests is reachable,
# neither through the store variables nor through a clone under HOME
# (review of #274, item 3). Needs TEST_DIR.
store_isolate() {
  unset SESSION_MEMORY_URL SESSION_MEMORY_ROOT DECISION_MEMORY_URL EVIDENCE_MEMORY_URL \
    PUSH_BLOCKLIST HANDOFF_STORE
  export HOME="$TEST_DIR/home"
  mkdir -p "$HOME"
}

store_setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME" && git rev-parse --show-toplevel)"
  SKILL="$REPO_ROOT/original/handoff-persisting"
  TEST_DIR=$BATS_TEST_TMPDIR
  store_isolate
  export HANDOFF_TRANSCRIPT="$TEST_DIR/s1.jsonl"
  echo '{"type":"user"}' > "$HANDOFF_TRANSCRIPT"
  export HANDOFF_STATE="$TEST_DIR/state/s1.json"
  git init -q --bare -b main "$TEST_DIR/remote.git"
  git clone -q "$TEST_DIR/remote.git" "$TEST_DIR/store" 2> /dev/null
  git -C "$TEST_DIR/store" -c user.name=t -c user.email=t@t commit -q --allow-empty -m init
  git -C "$TEST_DIR/store" push -q origin main
  export HANDOFF_STORE="$TEST_DIR/store"
  mkdir -p "$TEST_DIR/state"
  cat > "$TEST_DIR/state/s1.draft.md" <<'MD'
# Handoff

## Finish first

- [ ] model: write the tickets

## Open state

| Item | State | Next |
| --- | --- | --- |
| repo#1 fix | open | merge it |
MD
}

remote_file() { git -C "$TEST_DIR/remote.git" show "main:$1"; }

# record_written <state file>: the phase run 2 records once the open
# state is in the draft; check.sh completes only from it (review of
# skills#274, round three, E4).
record_written() {
  bash -c '. "$1/state.sh"; handoff_state_set "$2" phase written' _ "$SKILL" "$1"
}
