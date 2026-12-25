#!/usr/bin/env bats
# scripts/check_test_rm.py (skills#470): no test file removes a
# directory recursively under a name the environment sets.

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME" && git rev-parse --show-toplevel)"
  CHECK="$REPO_ROOT/scripts/check_test_rm.py"
  TEST_DIR=$BATS_TEST_TMPDIR
}

# refused <path> <line>: the last run found that line. The exit status
# alone would let a crash of the check pass for a finding.
refused() {
  [ "$status" -eq 1 ] && [[ "$output" == *"$1:$2: "* ]]
}

# suite <command> <expansion>: a suite whose teardown runs <command> on
# "$<expansion>". The "$" is joined on here, so that no line of this file
# is itself a finding.
suite() {
  printf '#!/usr/bin/env bats\nteardown() { %s "$%s"; }\n' "$1" "$2" > "$TEST_DIR/x.bats"
}

@test "the check refuses rm -rf on TMP and names the file, the line and the command" {
  suite "rm -rf" TMP
  run python3 "$CHECK" "$TEST_DIR"
  [ "$status" -eq 1 ]
  [[ "$output" == *"$TEST_DIR/x.bats:2: rm -rf "* ]]
}

@test "the check refuses every spelling of a recursive rm on each of the names" {
  for command in "rm -rf" "rm -fr" "rm -r" "rm -Rf" "rm -f -r" "rm --force --recursive" "rm -rf --"; do
    for name in TMP TMPDIR TEMP "{TMP}" "{TMPDIR:?}" "{TEMP:-/x}" "TMP/sub"; do
      suite "$command" "$name"
      run python3 "$CHECK" "$TEST_DIR"
      refused "$TEST_DIR/x.bats" 2 || { echo "passed: $command on $name"; false; }
    done
  done
}

@test "the check refuses an option written after the directory" {
  printf 'rm "$%s" -rf\n' TMP > "$TEST_DIR/x.sh"
  run python3 "$CHECK" "$TEST_DIR"
  refused "$TEST_DIR/x.sh" 1
}

@test "the check reads a command that a backslash continues, and names its first line" {
  printf 'teardown() {\n  rm -rf \\\n    "$%s"\n}\n' TMP > "$TEST_DIR/x.bats"
  run python3 "$CHECK" "$TEST_DIR"
  refused "$TEST_DIR/x.bats" 2
}

@test "the check passes what cannot remove a directory of the environment" {
  {
    printf 'rm -rf "$%s"\n' TEST_DIR BATS_TEST_TMPDIR TMPL TMP_DIR
    printf 'rm -f "$%s/file"\n' TMP
    printf 'echo "$%s"; rm -rf "$TEST_DIR"\n' TMP
    printf '%s teardown ran rm -rf "$%s"\n' '#' TMP
    printf 'confirm -r "$%s"\n' TMP
  } > "$TEST_DIR/x.bats"
  run python3 "$CHECK" "$TEST_DIR"
  [ "$status" -eq 0 ] || { echo "$output"; false; }
  [ -z "$output" ]
}

@test "the check reads a file it is given as well as a directory" {
  suite "rm -rf" TEMP
  run python3 "$CHECK" "$TEST_DIR/x.bats"
  refused "$TEST_DIR/x.bats" 2
}

@test "the check fails on a path that does not exist" {
  run python3 "$CHECK" "$TEST_DIR/none"
  [ "$status" -eq 2 ]
  [[ "$output" == *"no such file or directory: $TEST_DIR/none"* ]]
}

@test "the check fails when it is given nothing to read" {
  run python3 "$CHECK"
  [ "$status" -eq 2 ]
  [[ "$output" == *"usage:"* ]]
}

@test "make lint refuses a recursive rm on TMP in a test file" {
  mkdir "$TEST_DIR/repo"
  cp -r "$REPO_ROOT"/{Makefile,scripts,derived,original,tests} "$TEST_DIR/repo"
  printf 'teardown() { rm -rf "$%s"; }\n' TMP > "$TEST_DIR/repo/tests/new.bats"
  run make -C "$TEST_DIR/repo" lint
  [ "$status" -ne 0 ]
  [[ "$output" == *"tests/new.bats:1: rm -rf "* ]]
}
