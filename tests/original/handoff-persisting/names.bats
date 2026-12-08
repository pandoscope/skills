#!/usr/bin/env bats
# skills#283: the skill handing-off split into handoff-finishing and
# handoff-persisting. Only the old hook paths and what accepts them
# still name the old skill.

@test "no tracked file outside the old hook paths names handing-off, in any case" {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME" && git rev-parse --show-toplevel)"
  allowed='original/handing-off/(guard|verify)\.sh|original/handoff-persisting/legacy\.sh|tests/original/handoff-persisting/(old-paths|names)\.bats'
  run bash -c 'git -C "$1" grep -l -I -i -e "handing-off" | grep -v -x -E "$2"' _ "$REPO_ROOT" "$allowed"
  [ -z "$output" ]
}
