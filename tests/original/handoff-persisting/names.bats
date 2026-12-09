#!/usr/bin/env bats
# skills#283: the skill handing-off split into handoff-finishing and
# handoff-persisting. handing-off stays whole beside them until the role
# profiles install the two (skills#333), so only it, its tests, and what
# accepts its hook paths still name the old skill.

@test "no tracked file outside handing-off and its hook paths names handing-off, in any case" {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME" && git rev-parse --show-toplevel)"
  allowed='original/handing-off/.*|tests/original/handing-off/.*|original/handoff-persisting/legacy\.sh|tests/original/handoff-persisting/(old-paths|names)\.bats'
  run bash -c 'git -C "$1" grep -l -I -i -e "handing-off" | grep -v -x -E "$2"' _ "$REPO_ROOT" "$allowed"
  [ -z "$output" ]
}
