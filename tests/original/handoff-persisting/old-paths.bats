#!/usr/bin/env bats
# The old hook paths (skills#283). The role profiles still register
# guard.sh and verify.sh under handing-off/, which stays whole beside
# handoff-persisting until skills#333. A session registered there
# compacts through those scripts, and the completion check counts that
# registration while the directory exists. The tests of the forwarders
# that replace handing-off/ go with skills#333.

load store_helper

setup() {
  store_setup
  OLD="$REPO_ROOT/original/handing-off"
  export CLAUDE_SETTINGS="$TEST_DIR/settings.json"
  sed -i 's/- \[ \]/- [x]/' "$TEST_DIR/state/s1.draft.md"
  printf '\n## Persisted\n\n- none\n' >> "$TEST_DIR/state/s1.draft.md"
}

# old_settings <verify path> <guard path>: a settings.json that
# registers the two hooks at the given paths.
old_settings() {
  cat > "$CLAUDE_SETTINGS" <<JSON
{
    "hooks": {
        "SessionStart": [{"matcher": "compact", "hooks": [{"type": "command", "command": "$1"}]}],
        "PreCompact": [{"hooks": [{"type": "command", "command": "$2"}]}]
    }
}
JSON
}

# old_scripts: a copy of both skills side by side, so a test can name
# the old paths and change the scripts there. Sets COPY and COPY_OLD.
old_scripts() {
  mkdir -p "$TEST_DIR/skills"
  cp -r "$SKILL" "$TEST_DIR/skills/handoff-persisting"
  cp -r "$OLD" "$TEST_DIR/skills/handing-off"
  COPY="$TEST_DIR/skills/handoff-persisting"
  COPY_OLD="$TEST_DIR/skills/handing-off"
}

# copy_without_old_dir: a copy of handoff-persisting with no
# handing-off/ beside it, as after the directory goes. Sets COPY.
copy_without_old_dir() {
  mkdir -p "$TEST_DIR/skills"
  cp -r "$SKILL" "$TEST_DIR/skills/handoff-persisting"
  COPY="$TEST_DIR/skills/handoff-persisting"
}

@test "the old guard blocks a compaction without a marker, as the new one does" {
  run "$OLD/guard.sh" <<< '{"session_id":"s1","trigger":"auto"}'
  [ "$status" -eq 2 ]
  [[ "$output" == *"COMPACTION BLOCKED: no handoff marker"* ]]
}

@test "a session registered at the old paths compacts through them" {
  old_settings "$OLD/verify.sh" "$OLD/guard.sh"
  "$SKILL/mark.sh" "$TEST_DIR/state/s1.draft.md" > /dev/null
  "$SKILL/phase.sh" written > /dev/null
  run "$SKILL/check.sh"
  [ "$status" -eq 0 ]
  run "$OLD/guard.sh" <<< '{"session_id":"s1","trigger":"manual"}'
  [ "$status" -eq 0 ]
  run "$OLD/verify.sh" <<< '{"session_id":"s1","source":"compact"}'
  [ "$status" -eq 0 ]
  [[ "$output" == *"COMPACTION JUST COMPLETED. The latest handoff is $TEST_DIR/state/s1.draft.md"* ]]
  [[ "$output" == *"repo#1 fix | open | merge it"* ]]
  [ -z "$(handoff_field phase)" ]
}

@test "check passes with the old paths registered while handing-off/ exists, and adds nothing" {
  old_settings "$OLD/verify.sh" "$OLD/guard.sh"
  cp "$CLAUDE_SETTINGS" "$TEST_DIR/settings.before"
  "$SKILL/mark.sh" "$TEST_DIR/state/s1.draft.md" > /dev/null
  "$SKILL/phase.sh" written > /dev/null
  run "$SKILL/check.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"hooks registered: verify.sh + guard.sh reachable"* ]]
  cmp "$CLAUDE_SETTINGS" "$TEST_DIR/settings.before"
}

@test "check does not count the old paths once handing-off/ is gone" {
  copy_without_old_dir
  old_settings "/x/skills/handing-off/verify.sh" "/x/skills/handing-off/guard.sh"
  "$COPY/mark.sh" "$TEST_DIR/state/s1.draft.md" > /dev/null
  "$COPY/phase.sh" written > /dev/null
  run "$COPY/check.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"REGISTRATION IS CAPTURED AT CLI STARTUP"* ]]
  grep -q "$COPY/verify.sh" "$CLAUDE_SETTINGS"
  grep -q "$COPY/guard.sh" "$CLAUDE_SETTINGS"
}

@test "check counts the old paths in the reinset hooks file while handing-off/ exists" {
  cat > "$CLAUDE_SETTINGS" <<'JSON'
{
    "managedBy": "meta/environment/setup.sh",
    "hooks": {
        "SessionStart": [{"matcher": "compact", "hooks": [{"type": "command", "command": "~/.claude/reinset-hook.sh SessionStart"}]}],
        "PreCompact": [{"hooks": [{"type": "command", "command": "~/.claude/reinset-hook.sh PreCompact"}]}]
    }
}
JSON
  export REINSET_HOOKS="$TEST_DIR/reinset/hooks.json"
  mkdir -p "$TEST_DIR/reinset"
  printf '{"SessionStart": [{"matcher": "compact", "command": "%s"}], "PreCompact": [{"command": "%s"}]}\n' \
    "$OLD/verify.sh" "$OLD/guard.sh" > "$REINSET_HOOKS"
  "$SKILL/mark.sh" "$TEST_DIR/state/s1.draft.md" > /dev/null
  "$SKILL/phase.sh" written > /dev/null
  run "$SKILL/check.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"through reinset-hook.sh and its hooks file $REINSET_HOOKS"* ]]
}

# handoff_field <name>: the field of s1's state.
handoff_field() {
  bash -c '. "$1/state.sh"; handoff_json_field "$2" "$(cat "$3")"' _ "$SKILL" "$1" "$HANDOFF_STATE"
}

# check_old_scripts: runs a ready handoff's check from the copy that
# old_scripts made, on the settings.json the test wrote.
check_old_scripts() {
  cp "$CLAUDE_SETTINGS" "$TEST_DIR/settings.before"
  "$COPY/mark.sh" "$TEST_DIR/state/s1.draft.md" > /dev/null
  "$COPY/phase.sh" written > /dev/null
  run "$COPY/check.sh"
}

@test "check fails on an old-path registration whose script is not executable" {
  old_scripts
  chmod -x "$COPY_OLD/guard.sh"
  old_settings "$COPY_OLD/verify.sh" "$COPY_OLD/guard.sh"
  check_old_scripts
  [ "$status" -eq 1 ]
  [[ "$output" == *"$COPY_OLD/guard.sh is not executable"* ]]
  cmp "$CLAUDE_SETTINGS" "$TEST_DIR/settings.before"
}

@test "check fails on an old-path registration whose script does not exist" {
  old_scripts
  rm "$COPY_OLD/verify.sh"
  old_settings "$COPY_OLD/verify.sh" "$COPY_OLD/guard.sh"
  check_old_scripts
  [ "$status" -eq 1 ]
  [[ "$output" == *"no file exists at $COPY_OLD/verify.sh"* ]]
  cmp "$CLAUDE_SETTINGS" "$TEST_DIR/settings.before"
}

@test "check fails on an old path in the hooks file whose script is not executable" {
  old_scripts
  chmod -x "$COPY_OLD/verify.sh"
  cat > "$CLAUDE_SETTINGS" <<'JSON'
{
    "managedBy": "meta/environment/setup.sh",
    "hooks": {
        "SessionStart": [{"matcher": "compact", "hooks": [{"type": "command", "command": "~/.claude/reinset-hook.sh SessionStart"}]}],
        "PreCompact": [{"hooks": [{"type": "command", "command": "~/.claude/reinset-hook.sh PreCompact"}]}]
    }
}
JSON
  export REINSET_HOOKS="$TEST_DIR/reinset/hooks.json"
  mkdir -p "$TEST_DIR/reinset"
  printf '{"SessionStart": [{"matcher": "compact", "command": "%s"}], "PreCompact": [{"command": "%s"}]}\n' \
    "$COPY_OLD/verify.sh" "$COPY_OLD/guard.sh" > "$REINSET_HOOKS"
  check_old_scripts
  [ "$status" -eq 1 ]
  [[ "$output" == *"HOOK SCRIPT CANNOT RUN"* ]]
  [[ "$output" == *"$COPY_OLD/verify.sh is not executable"* ]]
}
