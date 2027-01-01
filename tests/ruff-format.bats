#!/usr/bin/env bats
# A repository that vendors a skill may run ruff's format check over its
# whole tree, which reads the Python blocks of Markdown files too
# (skills#502). The check passes here, so it passes there.
#
# The version is pinned: a ruff that does not read Markdown would pass
# without looking at a single block.

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME" && git rev-parse --show-toplevel)"
}

@test "ruff format --check --isolated passes over the whole tree" {
  cd "$REPO_ROOT"
  run uvx ruff@0.16.3 format --check --isolated --no-cache .
  [ "$status" -eq 0 ] || { echo "$output"; false; }
}
