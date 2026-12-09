#!/usr/bin/env bats
# pandoscope's composer takes a skill directory as a source only when it
# holds a SKILL.md (find_skill in src/pandoscope/reinset/install.py). A
# directory a role profile installs that lacks one leaves the session
# without a role (skills#333).

@test "every skill directory under original/ and derived/ holds a SKILL.md" {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME" && git rev-parse --show-toplevel)"
  missing=""
  for d in "$REPO_ROOT"/original/*/ "$REPO_ROOT"/derived/*/; do
    [ -f "$d/SKILL.md" ] || missing="$missing ${d#"$REPO_ROOT"/}"
  done
  [ -z "$missing" ] || { echo "no SKILL.md in:$missing"; false; }
}
