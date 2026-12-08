#!/usr/bin/env bats
# The old hook paths (skills#283). A session that registered guard.sh
# and verify.sh under handing-off/ before the split compacts through
# the two scripts that stay there, and the completion check counts
# that registration while the directory exists. This is the one test
# file that names the old directory; it goes with the directory.

load store_helper

setup() {
  store_setup
  OLD="$REPO_ROOT/original/handing-off"
  export CLAUDE_SETTINGS="$TMP/settings.json"
  sed -i 's/- \[ \]/- [x]/' "$TMP/state/s1.draft.md"
  printf '\n## Persisted\n\n- none\n' >> "$TMP/state/s1.draft.md"
}

teardown() { rm -rf "$TMP"; }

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

# copy_without_old_dir: a copy of handoff-persisting with no
# handing-off/ beside it, as after the directory goes. Sets COPY.
copy_without_old_dir() {
  mkdir -p "$TMP/skills"
  cp -r "$SKILL" "$TMP/skills/handoff-persisting"
  COPY="$TMP/skills/handoff-persisting"
}

@test "handing-off/ holds only guard.sh and verify.sh" {
  run ls -A "$OLD"
  [ "$status" -eq 0 ]
  [ "$output" = "$(printf 'guard.sh\nverify.sh')" ]
}

@test "the old guard blocks a compaction without a marker, as the new one does" {
  run "$OLD/guard.sh" <<< '{"session_id":"s1","trigger":"auto"}'
  [ "$status" -eq 2 ]
  [[ "$output" == *"COMPACTION BLOCKED: no handoff marker"* ]]
}

@test "a session registered at the old paths compacts through them" {
  old_settings "$OLD/verify.sh" "$OLD/guard.sh"
  "$SKILL/mark.sh" "$TMP/state/s1.draft.md" > /dev/null
  "$SKILL/phase.sh" written > /dev/null
  run "$SKILL/check.sh"
  [ "$status" -eq 0 ]
  run "$OLD/guard.sh" <<< '{"session_id":"s1","trigger":"manual"}'
  [ "$status" -eq 0 ]
  run "$OLD/verify.sh" <<< '{"session_id":"s1","source":"compact"}'
  [ "$status" -eq 0 ]
  [[ "$output" == *"COMPACTION JUST COMPLETED. The latest handoff is $TMP/state/s1.draft.md"* ]]
  [[ "$output" == *"repo#1 fix | open | merge it"* ]]
  [ -z "$(handoff_field phase)" ]
}

@test "the old scripts fail and name the path when handoff-persisting is missing" {
  mkdir -p "$TMP/lone"
  cp -r "$OLD" "$TMP/lone/handing-off"
  for s in guard verify; do
    run "$TMP/lone/handing-off/$s.sh" <<< '{"session_id":"s1"}'
    [ "$status" -eq 1 ]
    [[ "$output" == *"$TMP/lone/handing-off/../handoff-persisting/$s.sh"* ]]
  done
}

@test "check passes with the old paths registered while handing-off/ exists, and adds nothing" {
  old_settings "/x/skills/handing-off/verify.sh" "/x/skills/handing-off/guard.sh"
  cp "$CLAUDE_SETTINGS" "$TMP/settings.before"
  "$SKILL/mark.sh" "$TMP/state/s1.draft.md" > /dev/null
  "$SKILL/phase.sh" written > /dev/null
  run "$SKILL/check.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"hooks registered: verify.sh + guard.sh reachable"* ]]
  cmp "$CLAUDE_SETTINGS" "$TMP/settings.before"
}

@test "check does not count the old paths once handing-off/ is gone" {
  copy_without_old_dir
  old_settings "/x/skills/handing-off/verify.sh" "/x/skills/handing-off/guard.sh"
  "$COPY/mark.sh" "$TMP/state/s1.draft.md" > /dev/null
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
  export REINSET_HOOKS="$TMP/reinset/hooks.json"
  mkdir -p "$TMP/reinset"
  printf '{"SessionStart": [{"matcher": "compact", "command": "%s"}], "PreCompact": [{"command": "%s"}]}\n' \
    "/x/skills/handing-off/verify.sh" "/x/skills/handing-off/guard.sh" > "$REINSET_HOOKS"
  "$SKILL/mark.sh" "$TMP/state/s1.draft.md" > /dev/null
  "$SKILL/phase.sh" written > /dev/null
  run "$SKILL/check.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"through reinset-hook.sh and its hooks file $REINSET_HOOKS"* ]]
}

# handoff_field <name>: the field of s1's state.
handoff_field() {
  bash -c '. "$1/state.sh"; handoff_json_field "$2" "$(cat "$3")"' _ "$SKILL" "$1" "$HANDOFF_STATE"
}
