#!/usr/bin/env bats
# What a test of this repository may delete (skills#470): only what it
# created. bats runs teardown() also when setup() failed before it set a
# single variable, so a teardown that reads one reads whatever the
# environment holds under that name.
#
# DECISION:SCOPE — A suite takes its directory from $BATS_TEST_TMPDIR
# and has no teardown: bats makes that directory before setup() runs and
# removes it itself, so no teardown reads a name setup() did not set.

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME" && git rev-parse --show-toplevel)"
  TEST_DIR=$BATS_TEST_TMPDIR
}

# probe_teardown <suite> <victim>: runs one test of <suite>, a throwaway
# copy, whose setup() fails at once, with every name a teardown could
# read set to <victim>. Sets $status and $output as `run` does.
probe_teardown() {
  printf '\nsetup() { return 1; }\n@test "probe of a failing setup" { :; }\n' >> "$1"
  run env TMP="$2" TEMP="$2" TMPDIR="$2" REPO="$2" SKILL="$2/skill" \
    bats --filter '^probe of a failing setup$' "$1"
}

@test "a suite whose setup() fails leaves the directory that TMP names untouched" {
  cp -r "$REPO_ROOT/tests" "$TEST_DIR/copy"
  mapfile -t suites < <(find "$TEST_DIR/copy" -name '*.bats' | sort)
  [ "${#suites[@]}" -gt 0 ]
  victim=$TEST_DIR/victim
  harmed=""
  for suite in "${suites[@]}"; do
    mkdir -p "$victim/keep"
    echo hello > "$victim/keep/file"
    probe_teardown "$suite" "$victim"
    # The probe failed in setup(): else its teardown proves nothing.
    [[ "$output" == *"\`setup'"* ]] || { echo "$suite: $output"; false; }
    [ -f "$victim/keep/file" ] || harmed+=" ${suite#"$TEST_DIR/copy/"}"
  done
  [ -z "$harmed" ] || { echo "deleted a directory they did not create:$harmed"; false; }
}

@test "no test holds its directory under a name the environment sets" {
  run grep -rnE --include='*.bats' --include='*.bash' --include='*.sh' \
    '^[[:space:]]*((export|local|declare|readonly)[[:space:]]+)?(TMP|TMPDIR|TEMP)=' \
    "$REPO_ROOT/tests"
  [ "$status" -eq 1 ] || { echo "$output"; false; }
}

@test "the ledger identity suite leaves a directory it finds under TMPDIR" {
  found=$TEST_DIR/ledger-absent-store-xyz
  mkdir -p "$found"
  echo hello > "$found/file"
  run env TMPDIR="$TEST_DIR" node --test --test-name-pattern='refuses rather than cloning' \
    "$REPO_ROOT/tests/original/thread-ledger/test_identity.mjs"
  [ "$status" -eq 0 ]
  [[ "$output" == *"pass 1"* ]]
  [ -f "$found/file" ]
}
