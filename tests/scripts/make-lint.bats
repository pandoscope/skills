#!/usr/bin/env bats
# `make lint` passes on this repository with the shellcheck on PATH
# (skills#345). CI can run a shellcheck that accepts a script which the
# one on a session's PATH refuses, so the test suite runs the target too.

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME" && git rev-parse --show-toplevel)"
}

@test "make lint exits 0" {
  run make -C "$REPO_ROOT" lint
  [ "$status" -eq 0 ] || { echo "$output"; false; }
}
