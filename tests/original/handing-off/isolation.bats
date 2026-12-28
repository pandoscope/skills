#!/usr/bin/env bats
# The suite pushes to no store it did not create (review of #274 on
# 2026-11-17, item 3): mark-and-check.bats and hooks.bats kept the real
# HOME and SESSION_MEMORY_URL, and session.bats the store variables, so
# check.sh pushed to the session-memory store of whoever ran the tests. Here the environment names a decoy
# store, and the three files must leave it untouched.

setup() {
  TEST_DIR=$BATS_TEST_TMPDIR
  export HOME="$TEST_DIR/home"
  mkdir -p "$HOME"
  git init -q --bare -b main "$TEST_DIR/decoy.git"
  git clone -q "$TEST_DIR/decoy.git" "$TEST_DIR/decoy" 2> /dev/null
  git -C "$TEST_DIR/decoy" -c user.name=t -c user.email=t@t commit -q --allow-empty -m init
  git -C "$TEST_DIR/decoy" push -q origin main
  export SESSION_MEMORY_URL="$TEST_DIR/decoy.git" SESSION_MEMORY_ROOT="$TEST_DIR/decoy"
  unset HANDOFF_STORE
}

@test "the hook, check and session tests push nothing to a store the environment names" {
  run bats "$BATS_TEST_DIRNAME/mark-and-check.bats" "$BATS_TEST_DIRNAME/hooks.bats" \
    "$BATS_TEST_DIRNAME/session.bats"
  [ "$status" -eq 0 ]
  [ "$(git -C "$TEST_DIR/decoy.git" rev-list --count main)" -eq 1 ]
}
