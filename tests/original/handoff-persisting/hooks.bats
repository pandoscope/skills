#!/usr/bin/env bats
# The hooks the skill ships (skills#170): verify.sh (SessionStart
# source=compact), guard.sh (PreCompact), and check.sh's registration
# installer.

load store_helper

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME" && git rev-parse --show-toplevel)"
  SKILL="$REPO_ROOT/original/handoff-persisting"
  TEST_DIR=$BATS_TEST_TMPDIR
  store_isolate
  export HANDOFF_STATE="$TEST_DIR/state.json"
  export HANDOFF_TRANSCRIPT="$TEST_DIR/transcript.jsonl"
  export CLAUDE_SETTINGS="$TEST_DIR/settings.json"
  {
    echo '{"type":"user"}'
    echo '{"type":"assistant","message":{"usage":{"input_tokens":5,"cache_creation_input_tokens":2000,"cache_read_input_tokens":640000,"output_tokens":10}}}'
  } > "$TEST_DIR/transcript.jsonl"
  cat > "$TEST_DIR/handoff.md" <<'MD'
# Handoff

## Finish first

- [x] model: write the tickets
- [x] model: run the probes (postponed until: the probe ticket closes)

## Open state

| Item | State | Next |
| --- | --- | --- |
| repo!12 fix | green, awaiting merge | merge it |
| repo#34 linter | designed, parked | grill the open questions |

## Gotchas

## Persisted

- none
MD
}

# --- verify.sh -----------------------------------------------------

@test "verify without a marker reports the unguarded compaction" {
  run "$SKILL/verify.sh" < /dev/null
  [ "$status" -eq 0 ]
  [[ "$output" == *"no handoff marker"* ]]
  [[ "$output" == *"reconstructed now"* ]]
}

@test "verify lifts the open-state rows verbatim and demands a restatement" {
  "$SKILL/mark.sh" "$TEST_DIR/handoff.md" "https://example.com/h" > /dev/null
  run "$SKILL/verify.sh" < /dev/null
  [ "$status" -eq 0 ]
  [[ "$output" == *"$TEST_DIR/handoff.md (published: https://example.com/h)"* ]]
  [[ "$output" == *"| repo!12 fix | green, awaiting merge | merge it |"* ]]
  [[ "$output" == *"| repo#34 linter | designed, parked | grill the open questions |"* ]]
  [[ "$output" != *"| Item | State | Next |"* ]]
  # Once each: awk's exit still runs END, which re-printed every row
  # on the first real handoff (skills#174).
  [ "$(printf '%s\n' "$output" | grep -c '^| repo!12 fix')" -eq 1 ]
  [[ "$output" == *"Restate this list"* ]]
  [[ "$output" == *"mark which item you are starting on"* ]]
}

@test "verify lifts only the open-state rows, not the finish-first or Persisted items" {
  "$SKILL/mark.sh" "$TEST_DIR/handoff.md" > /dev/null
  run "$SKILL/verify.sh" <<< '{"session_id":"s1"}'
  [ "$status" -eq 0 ]
  [[ "$output" == *"| repo!12 fix | green, awaiting merge | merge it |"* ]]
  [[ "$output" != *"write the tickets"* ]]
  [[ "$output" != *"run the probes"* ]]
  [[ "$output" != *"- none"* ]]
}

@test "verify skips a table whose header is not the open-state one" {
  cat > "$TEST_DIR/handoff.md" <<'MD'
| Key | Value |
| --- | --- |
| a | b |

| Item | State | Next |
| --- | --- | --- |
| the real row | open | continue |
MD
  "$SKILL/mark.sh" "$TEST_DIR/handoff.md" > /dev/null
  run "$SKILL/verify.sh" < /dev/null
  [ "$status" -eq 0 ]
  [[ "$output" == *"| the real row | open | continue |"* ]]
  [[ "$output" != *"| a | b |"* ]]
}

@test "verify degrades to the pointer when the handoff has no table" {
  printf 'just prose\n' > "$TEST_DIR/handoff.md"
  "$SKILL/mark.sh" "$TEST_DIR/handoff.md" > /dev/null
  run "$SKILL/verify.sh" < /dev/null
  [ "$status" -eq 0 ]
  [[ "$output" == *"Read it unless its content is already in context"* ]]
  [[ "$output" != *"Restate"* ]]
}

# --- guard.sh ------------------------------------------------------

@test "guard blocks compaction without a marker" {
  run "$SKILL/guard.sh" < /dev/null
  [ "$status" -eq 2 ]
  [[ "$output" == *"COMPACTION BLOCKED: no handoff marker"* ]]
}

@test "guard passes on a fresh marker and blocks after context growth" {
  "$SKILL/mark.sh" "$TEST_DIR/handoff.md" > /dev/null
  run "$SKILL/guard.sh" < /dev/null
  [ "$status" -eq 0 ]
  echo '{"type":"assistant","message":{"usage":{"input_tokens":700005,"cache_creation_input_tokens":0,"cache_read_input_tokens":0,"output_tokens":1}}}' \
    >> "$TEST_DIR/transcript.jsonl"
  run "$SKILL/guard.sh" < /dev/null
  [ "$status" -eq 2 ]
  [[ "$output" == *"marker is stale"* ]]
}

@test "PRECOMPACT_GUARD=off waves compaction through" {
  run env PRECOMPACT_GUARD=off "$SKILL/guard.sh" < /dev/null
  [ "$status" -eq 0 ]
}

# registered_scripts: executable stand-ins for the two hooks, at
# paths a registration may name. Sets REG.
registered_scripts() {
  REG="$TEST_DIR/registered/handoff-persisting"
  mkdir -p "$REG"
  printf '#!/bin/sh\nexit 0\n' > "$REG/verify.sh"
  printf '#!/bin/sh\nexit 0\n' > "$REG/guard.sh"
  chmod +x "$REG/verify.sh" "$REG/guard.sh"
}

# --- check.sh registration -----------------------------------------

@test "check installs both registrations into an absent settings.json and warns" {
  record_written "$HANDOFF_STATE"
  "$SKILL/mark.sh" "$TEST_DIR/handoff.md" > /dev/null
  run "$SKILL/check.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"REGISTRATION IS CAPTURED AT CLI STARTUP"* ]]
  grep -q "handoff-persisting/verify.sh" "$CLAUDE_SETTINGS"
  grep -q "handoff-persisting/guard.sh" "$CLAUDE_SETTINGS"
  python3 -c "import json;json.load(open('$CLAUDE_SETTINGS'))"
}

@test "check is quiet-green once registered, and preserves foreign keys" {
  record_written "$HANDOFF_STATE"
  printf '{"env": {"KEEP": "me"}, "hooks": {"Stop": [{"hooks": [{"type": "command", "command": "x.sh"}]}]}}\n' > "$CLAUDE_SETTINGS"
  "$SKILL/mark.sh" "$TEST_DIR/handoff.md" > /dev/null
  run "$SKILL/check.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"REGISTRATION IS CAPTURED"* ]]
  run "$SKILL/check.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"hooks registered: verify.sh + guard.sh reachable"* ]]
  [[ "$output" != *"REGISTRATION IS CAPTURED"* ]]
  grep -q '"KEEP": "me"' "$CLAUDE_SETTINGS"
  grep -q '"x.sh"' "$CLAUDE_SETTINGS"
}

@test "check refuses to edit a managed settings.json and names the entries" {
  registered_scripts
  printf '{"managedBy": "meta/environment/setup.sh", "hooks": {}}\n' > "$CLAUDE_SETTINGS"
  "$SKILL/mark.sh" "$TEST_DIR/handoff.md" > /dev/null
  run "$SKILL/check.sh"
  [ "$status" -eq 1 ]
  [[ "$output" == *"MANAGED settings.json"* ]]
  [[ "$output" == *"verify.sh"* ]]
  [[ "$output" == *"guard.sh"* ]]
  grep -q '"hooks": {}' "$CLAUDE_SETTINGS"
}

@test "check counts a registration that names the scripts through ~ and \$HOME" {
  mkdir -p "$HOME/.claude/skills/handoff-persisting"
  registered_scripts
  cp "$REG/verify.sh" "$REG/guard.sh" "$HOME/.claude/skills/handoff-persisting/"
  cat > "$CLAUDE_SETTINGS" <<'JSON'
{
    "managedBy": "meta/environment/setup.sh",
    "hooks": {
        "SessionStart": [{"matcher": "compact", "hooks": [{"type": "command", "command": "~/.claude/skills/handoff-persisting/verify.sh"}]}],
        "PreCompact": [{"hooks": [{"type": "command", "command": "\"$HOME\"/.claude/skills/handoff-persisting/guard.sh"}]}]
    }
}
JSON
  record_written "$HANDOFF_STATE"
  "$SKILL/mark.sh" "$TEST_DIR/handoff.md" > /dev/null
  run "$SKILL/check.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"hooks registered: verify.sh + guard.sh reachable"* ]]
}

# --- check.sh registration through the reinset dispatcher (skills#302)

# dispatcher_settings: a managed settings.json that registers only the
# reinset dispatcher, once for SessionStart (matcher compact) and once
# for PreCompact, as meta's setup.sh writes it.
dispatcher_settings() {
  cat > "$CLAUDE_SETTINGS" <<'JSON'
{
    "managedBy": "meta/environment/setup.sh",
    "hooks": {
        "SessionStart": [
            {"matcher": "compact",
             "hooks": [{"type": "command", "command": "~/.claude/reinset-hook.sh SessionStart"}]}
        ],
        "PreCompact": [
            {"hooks": [{"type": "command", "command": "~/.claude/reinset-hook.sh PreCompact"}]}
        ]
    }
}
JSON
}

# hooks_file <path> <SessionStart command> <PreCompact command>: a
# composed hooks file in the dispatcher's format; an empty command
# leaves its event without an entry.
hooks_file() {
  local session_start="[]" pre_compact="[]"
  if [ -n "$2" ]; then
    session_start="[{\"matcher\": \"compact\", \"command\": \"$2\"}]"
  fi
  if [ -n "$3" ]; then
    pre_compact="[{\"command\": \"$3\"}]"
  fi
  mkdir -p "$(dirname "$1")"
  printf '{"gate": {"role": "implementer"}, "SessionStart": %s, "PreCompact": %s}\n' \
    "$session_start" "$pre_compact" > "$1"
}

@test "check counts both hooks reached through the dispatcher and completes" {
  registered_scripts
  dispatcher_settings
  export REINSET_HOOKS="$TEST_DIR/reinset/hooks.json"
  hooks_file "$REINSET_HOOKS" "$REG/verify.sh" "$REG/guard.sh"
  cp "$CLAUDE_SETTINGS" "$TEST_DIR/settings.before"
  record_written "$HANDOFF_STATE"
  "$SKILL/mark.sh" "$TEST_DIR/handoff.md" > /dev/null
  run "$SKILL/check.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"hooks registered: verify.sh + guard.sh reachable"* ]]
  [[ "$output" == *"$REINSET_HOOKS"* ]]
  [[ "$output" != *"NOT REGISTERED"* ]]
  grep -q '"phase":"complete"' "$HANDOFF_STATE"
  cmp "$CLAUDE_SETTINGS" "$TEST_DIR/settings.before"
}

@test "check reads the dispatcher's default hooks file when REINSET_HOOKS is unset" {
  registered_scripts
  dispatcher_settings
  unset REINSET_HOOKS
  hooks_file "$HOME/.claude/reinset/hooks.json" \
    "$REG/verify.sh" "$REG/guard.sh"
  record_written "$HANDOFF_STATE"
  "$SKILL/mark.sh" "$TEST_DIR/handoff.md" > /dev/null
  run "$SKILL/check.sh"
  [ "$status" -eq 0 ]
  [[ "$output" == *"hooks registered: verify.sh + guard.sh reachable"* ]]
  [[ "$output" == *"$HOME/.claude/reinset/hooks.json"* ]]
  grep -q '"phase":"complete"' "$HANDOFF_STATE"
}

@test "check names the missing guard entry and the hooks file it belongs in" {
  registered_scripts
  dispatcher_settings
  export REINSET_HOOKS="$TEST_DIR/reinset/hooks.json"
  hooks_file "$REINSET_HOOKS" "$REG/verify.sh" ""
  cp "$CLAUDE_SETTINGS" "$TEST_DIR/settings.before"
  record_written "$HANDOFF_STATE"
  "$SKILL/mark.sh" "$TEST_DIR/handoff.md" > /dev/null
  run "$SKILL/check.sh"
  [ "$status" -eq 1 ]
  [[ "$output" == *"NOT IN THE REINSET HOOKS FILE"* ]]
  [[ "$output" == *"$REINSET_HOOKS"* ]]
  [[ "$output" == *"PreCompact += "*"handoff-persisting/guard.sh"* ]]
  [[ "$output" != *"SessionStart += "* ]]
  ! grep -q '"phase":"complete"' "$HANDOFF_STATE" || false
  cmp "$CLAUDE_SETTINGS" "$TEST_DIR/settings.before"
}

@test "check names the missing verify entry and the hooks file it belongs in" {
  registered_scripts
  dispatcher_settings
  export REINSET_HOOKS="$TEST_DIR/reinset/hooks.json"
  hooks_file "$REINSET_HOOKS" "" "$REG/guard.sh"
  record_written "$HANDOFF_STATE"
  "$SKILL/mark.sh" "$TEST_DIR/handoff.md" > /dev/null
  run "$SKILL/check.sh"
  [ "$status" -eq 1 ]
  [[ "$output" == *"NOT IN THE REINSET HOOKS FILE"* ]]
  [[ "$output" == *"$REINSET_HOOKS"* ]]
  [[ "$output" == *"SessionStart += "*"handoff-persisting/verify.sh"* ]]
  [[ "$output" != *"PreCompact += "* ]]
  ! grep -q '"phase":"complete"' "$HANDOFF_STATE" || false
}

@test "check does not count a hook the hooks file lists under another event" {
  registered_scripts
  dispatcher_settings
  export REINSET_HOOKS="$TEST_DIR/reinset/hooks.json"
  hooks_file "$REINSET_HOOKS" "$REG/guard.sh" "$REG/verify.sh"
  record_written "$HANDOFF_STATE"
  "$SKILL/mark.sh" "$TEST_DIR/handoff.md" > /dev/null
  run "$SKILL/check.sh"
  [ "$status" -eq 1 ]
  [[ "$output" == *"NOT IN THE REINSET HOOKS FILE"* ]]
  [[ "$output" == *"SessionStart += "*"handoff-persisting/verify.sh"* ]]
  [[ "$output" == *"PreCompact += "*"handoff-persisting/guard.sh"* ]]
}

@test "check fails naming an absent hooks file the dispatcher would read" {
  dispatcher_settings
  export REINSET_HOOKS="$TEST_DIR/reinset/absent.json"
  record_written "$HANDOFF_STATE"
  "$SKILL/mark.sh" "$TEST_DIR/handoff.md" > /dev/null
  run "$SKILL/check.sh"
  [ "$status" -eq 1 ]
  [[ "$output" == *"$REINSET_HOOKS"* ]]
  [[ "$output" == *"handoff-persisting/verify.sh"* ]]
  [[ "$output" == *"handoff-persisting/guard.sh"* ]]
  ! grep -q '"phase":"complete"' "$HANDOFF_STATE" || false
}

@test "check fails naming a hooks file that does not parse" {
  dispatcher_settings
  export REINSET_HOOKS="$TEST_DIR/reinset/hooks.json"
  mkdir -p "$TEST_DIR/reinset"
  echo '{"PreCompact": [' > "$REINSET_HOOKS"
  record_written "$HANDOFF_STATE"
  "$SKILL/mark.sh" "$TEST_DIR/handoff.md" > /dev/null
  run "$SKILL/check.sh"
  [ "$status" -eq 1 ]
  [[ "$output" == *"does not parse"* ]]
  [[ "$output" == *"$REINSET_HOOKS"* ]]
  ! grep -q '"phase":"complete"' "$HANDOFF_STATE" || false
}

# --- the registered scripts run (skills#279) -------------------------

# check_dispatched <SessionStart command> <PreCompact command>: runs a
# ready handoff's check with the two commands in the hooks file.
check_dispatched() {
  dispatcher_settings
  export REINSET_HOOKS="$TEST_DIR/reinset/hooks.json"
  hooks_file "$REINSET_HOOKS" "$1" "$2"
  cp "$CLAUDE_SETTINGS" "$TEST_DIR/settings.before"
  record_written "$HANDOFF_STATE"
  "$SKILL/mark.sh" "$TEST_DIR/handoff.md" > /dev/null
  run "$SKILL/check.sh"
}

# refused <finding>: the check failed with <finding>, completed nothing
# and left the settings file alone.
refused() {
  [ "$status" -eq 1 ]
  [[ "$output" == *"HOOK SCRIPT CANNOT RUN"* ]]
  [[ "$output" == *"$1"* ]]
  ! grep -q '"phase":"complete"' "$HANDOFF_STATE" || false
  cmp "$CLAUDE_SETTINGS" "$TEST_DIR/settings.before"
}

@test "check fails on a hooks file script that is not executable" {
  registered_scripts
  chmod -x "$REG/guard.sh"
  check_dispatched "$REG/verify.sh" "$REG/guard.sh"
  refused "$REG/guard.sh is not executable"
}

@test "check fails on a hooks file script that does not exist" {
  registered_scripts
  rm "$REG/verify.sh"
  check_dispatched "$REG/verify.sh" "$REG/guard.sh"
  refused "no file exists at $REG/verify.sh"
}

@test "check names both scripts when neither can run" {
  registered_scripts
  rm "$REG/verify.sh"
  chmod -x "$REG/guard.sh"
  check_dispatched "$REG/verify.sh" "$REG/guard.sh"
  refused "no file exists at $REG/verify.sh"
  refused "$REG/guard.sh is not executable"
}

@test "check takes a hooks file command literally, as the dispatcher does" {
  registered_scripts
  mkdir -p "$HOME/.claude/skills/handoff-persisting"
  cp "$REG/verify.sh" "$REG/guard.sh" "$HOME/.claude/skills/handoff-persisting/"
  check_dispatched "~/.claude/skills/handoff-persisting/verify.sh" "$REG/guard.sh"
  refused "no file exists at ~/.claude/skills/handoff-persisting/verify.sh"
}

# direct_settings <verify command> <guard command>: a settings.json that
# registers the two hooks itself.
direct_settings() {
  cat > "$CLAUDE_SETTINGS" <<JSON
{"hooks": {
    "SessionStart": [{"matcher": "compact", "hooks": [{"type": "command", "command": "$1"}]}],
    "PreCompact": [{"hooks": [{"type": "command", "command": "$2"}]}]
}}
JSON
}

# check_registered: runs a ready handoff's check on the settings.json
# the test wrote.
check_registered() {
  cp "$CLAUDE_SETTINGS" "$TEST_DIR/settings.before"
  record_written "$HANDOFF_STATE"
  "$SKILL/mark.sh" "$TEST_DIR/handoff.md" > /dev/null
  run "$SKILL/check.sh"
}

@test "check fails on a directly registered script that is not executable" {
  registered_scripts
  chmod -x "$REG/guard.sh"
  direct_settings "$REG/verify.sh" "$REG/guard.sh"
  check_registered
  refused "$REG/guard.sh is not executable"
}

@test "check fails on a directly registered script that does not exist" {
  registered_scripts
  rm "$REG/verify.sh"
  direct_settings "$REG/verify.sh" "$REG/guard.sh"
  check_registered
  refused "no file exists at $REG/verify.sh"
}

@test "check reads the path behind ~, a quoted \$HOME and an argument" {
  registered_scripts
  mkdir -p "$HOME/.claude/skills/handoff-persisting"
  cp "$REG/verify.sh" "$REG/guard.sh" "$HOME/.claude/skills/handoff-persisting/"
  chmod -x "$HOME/.claude/skills/handoff-persisting/verify.sh" "$HOME/.claude/skills/handoff-persisting/guard.sh"
  direct_settings "bash ~/.claude/skills/handoff-persisting/verify.sh --quiet" \
    '\"$HOME\"/.claude/skills/handoff-persisting/guard.sh;true'
  check_registered
  refused "$HOME/.claude/skills/handoff-persisting/verify.sh is not executable"
  refused "$HOME/.claude/skills/handoff-persisting/guard.sh is not executable"
}

@test "check fails on a settings.json that names the scripts and does not parse" {
  printf '{"hooks": {"PreCompact": "%s/guard.sh" "%s/verify.sh"\n' \
    "/x/handoff-persisting" "/x/handoff-persisting" > "$CLAUDE_SETTINGS"
  check_registered
  [ "$status" -eq 1 ]
  [[ "$output" == *"CANNOT READ THE REGISTERED PATH"* ]]
  [[ "$output" == *"$CLAUDE_SETTINGS"* ]]
  ! grep -q '"phase":"complete"' "$HANDOFF_STATE" || false
  cmp "$CLAUDE_SETTINGS" "$TEST_DIR/settings.before"
}

@test "check installs no registration for a script of its own that cannot run" {
  mkdir -p "$TEST_DIR/copy"
  cp -r "$SKILL" "$TEST_DIR/copy/handoff-persisting"
  SKILL="$TEST_DIR/copy/handoff-persisting"
  chmod -x "$SKILL/guard.sh"
  record_written "$HANDOFF_STATE"
  "$SKILL/mark.sh" "$TEST_DIR/handoff.md" > /dev/null
  run "$SKILL/check.sh"
  [ "$status" -eq 1 ]
  [[ "$output" == *"HOOK SCRIPT CANNOT RUN"* ]]
  [[ "$output" == *"$SKILL/guard.sh is not executable"* ]]
  ! grep -q '"phase":"complete"' "$HANDOFF_STATE" || false
  [ ! -e "$CLAUDE_SETTINGS" ]
}

# both_settings <verify command> <guard command>: a settings.json that
# registers the two hooks itself and the reinset dispatcher beside them.
both_settings() {
  cat > "$CLAUDE_SETTINGS" <<JSON
{"hooks": {
    "SessionStart": [{"matcher": "compact", "hooks": [
        {"type": "command", "command": "$1"},
        {"type": "command", "command": "~/.claude/reinset-hook.sh SessionStart"}]}],
    "PreCompact": [{"hooks": [
        {"type": "command", "command": "$2"},
        {"type": "command", "command": "~/.claude/reinset-hook.sh PreCompact"}]}]
}}
JSON
}

# check_both <SessionStart command> <PreCompact command>: runs a ready
# handoff's check with both registered scripts named directly, the
# dispatcher beside them and the two commands in the hooks file.
check_both() {
  both_settings "$REG/verify.sh" "$REG/guard.sh"
  export REINSET_HOOKS="$TEST_DIR/reinset/hooks.json"
  hooks_file "$REINSET_HOOKS" "$1" "$2"
  check_registered
}

# second_guard: a guard.sh that cannot run, at a second registered path.
# Sets SECOND.
second_guard() {
  SECOND="$TEST_DIR/second/handoff-persisting/guard.sh"
  mkdir -p "$(dirname "$SECOND")"
  printf '#!/bin/sh\nexit 0\n' > "$SECOND"
  chmod 644 "$SECOND"
}

@test "check fails on a hooks file script that cannot run beside a direct one that can" {
  registered_scripts
  second_guard
  check_both "" "$SECOND"
  refused "$SECOND is not executable"
}

@test "check tests a hooks file registration under any event" {
  registered_scripts
  second_guard
  check_both "$SECOND" ""
  refused "$SECOND is not executable"
}

@test "check fails on an absent hooks file the dispatcher reads beside direct registrations" {
  registered_scripts
  both_settings "$REG/verify.sh" "$REG/guard.sh"
  export REINSET_HOOKS="$TEST_DIR/reinset/absent.json"
  check_registered
  [ "$status" -eq 1 ]
  [[ "$output" == *"REINSET HOOKS FILE NOT USABLE"* ]]
  [[ "$output" == *"$REINSET_HOOKS"* ]]
  ! grep -q '"phase":"complete"' "$HANDOFF_STATE" || false
}

@test "check names the hooks file it tested beside direct registrations" {
  registered_scripts
  both_settings "$REG/verify.sh" "$REG/guard.sh"
  unset REINSET_HOOKS
  hooks_file "$HOME/.claude/reinset/hooks.json" "" "$REG/guard.sh"
  check_registered
  [ "$status" -eq 0 ]
  [[ "$output" == *"hooks registered: verify.sh + guard.sh reachable"* ]]
  [[ "$output" == *"$HOME/.claude/reinset/hooks.json"* ]]
}

# home_scripts: executable stand-ins for the two hooks under HOME, where
# an unquoted ~ finds them. Sets AT_HOME, the ~ form of their directory.
home_scripts() {
  registered_scripts
  mkdir -p "$HOME/.claude/skills/handoff-persisting"
  cp "$REG/verify.sh" "$REG/guard.sh" "$HOME/.claude/skills/handoff-persisting/"
  AT_HOME='~/.claude/skills/handoff-persisting'
}

@test "check does not expand a ~ inside double quotes" {
  home_scripts
  direct_settings "$AT_HOME/verify.sh" "\\\"$AT_HOME/guard.sh\\\""
  check_registered
  refused "no file exists at $AT_HOME/guard.sh"
}

@test "check does not expand a ~ inside single quotes or behind a backslash" {
  home_scripts
  direct_settings "'$AT_HOME/verify.sh'" "\\\\$AT_HOME/guard.sh"
  check_registered
  refused "no file exists at $AT_HOME/verify.sh"
  refused "no file exists at $AT_HOME/guard.sh"
}

@test "check expands a ~ whose quoting starts after the first slash, not before" {
  home_scripts
  direct_settings '~\"/.claude/skills/handoff-persisting/verify.sh\"' \
    '~/\".claude/skills/handoff-persisting/guard.sh\"'
  check_registered
  refused "no file exists at $AT_HOME/verify.sh"
  [[ "$output" != *"guard.sh"* ]]
}

@test "check names a missing entry and the script that cannot run together" {
  registered_scripts
  chmod -x "$REG/guard.sh"
  check_dispatched "" "$REG/guard.sh"
  refused "$REG/guard.sh is not executable"
  [[ "$output" == *"NOT IN THE REINSET HOOKS FILE"* ]]
  [[ "$output" == *"SessionStart += "*"handoff-persisting/verify.sh"* ]]
}

# --- mark.sh path handling (skills#174) ---------------------------

@test "a relative handoff path is stored absolute, so verify reads it from any cwd" {
  cd "$TEST_DIR"
  run "$SKILL/mark.sh" handoff.md
  [ "$status" -eq 0 ]
  grep -q "\"handoff_path\":\"$TEST_DIR/handoff.md\"" "$HANDOFF_STATE"
  cd /
  record_written "$HANDOFF_STATE"
  run "$SKILL/check.sh"
  [ "$status" -eq 0 ]
  # verify last: the compaction consumes the marker.
  run "$SKILL/verify.sh" < /dev/null
  [ "$status" -eq 0 ]
  [[ "$output" == *"| repo!12 fix | green, awaiting merge | merge it |"* ]]
}

@test "guard still sees growth after a synthetic assistant line with zero usage" {
  "$SKILL/mark.sh" "$TEST_DIR/handoff.md" > /dev/null
  echo '{"type":"assistant","message":{"usage":{"input_tokens":700005,"cache_creation_input_tokens":0,"cache_read_input_tokens":0,"output_tokens":1}}}' \
    >> "$TEST_DIR/transcript.jsonl"
  echo '{"type":"assistant","message":{"model":"<synthetic>","usage":{"input_tokens":0,"cache_creation_input_tokens":0,"cache_read_input_tokens":0,"output_tokens":0}}}' \
    >> "$TEST_DIR/transcript.jsonl"
  run "$SKILL/guard.sh" < /dev/null
  [ "$status" -eq 2 ]
  [[ "$output" == *"marker is stale"* ]]
}

@test "verify run by hand in a terminal does not wait for hook input" {
  script -qec true /dev/null > /dev/null 2>&1 || skip "needs util-linux script for a terminal"
  # A pipe that stays open stands in for a person who types nothing.
  run bash -c "sleep 15 | timeout 5 script -qec '$SKILL/verify.sh' /dev/null"
  [ "$status" -eq 0 ]
  [[ "$output" == *"no handoff marker"* ]]
}

# --- a state without a marker (skills#267) --------------------------
# handoff-finishing leaves a state with a phase and no marker.

@test "guard blocks compaction on a state that holds a phase but no marker" {
  echo '{"phase":"listed","draft_path":"/x/draft.md"}' > "$HANDOFF_STATE"
  run "$SKILL/guard.sh" <<< '{"session_id":"s1"}'
  [ "$status" -eq 2 ]
  [[ "$output" == *"COMPACTION BLOCKED: no handoff marker"* ]]
}

@test "verify reports a state that holds a phase but no marker as unguarded" {
  echo '{"phase":"listed","draft_path":"/x/draft.md"}' > "$HANDOFF_STATE"
  run "$SKILL/verify.sh" <<< '{"session_id":"s1"}'
  [ "$status" -eq 0 ]
  [[ "$output" == *"no handoff marker"* ]]
}

@test "check fails on a state that holds a phase but no marker" {
  echo '{"phase":"listed","draft_path":"/x/draft.md"}' > "$HANDOFF_STATE"
  run "$SKILL/check.sh"
  [ "$status" -eq 1 ]
  [[ "$output" == *"NO FRESHNESS MARKER"* ]]
}

@test "guard ages a marker without token measure by its written time, not the file's" {
  echo '{"type":"user"}' > "$TEST_DIR/transcript.jsonl"
  "$SKILL/mark.sh" "$TEST_DIR/handoff.md" > /dev/null
  . "$SKILL/state.sh"
  handoff_state_set "$HANDOFF_STATE" written_epoch "$(( $(date +%s) - 7200 ))"
  handoff_state_set "$HANDOFF_STATE" phase complete
  run "$SKILL/guard.sh" <<< '{"session_id":"s1"}'
  [ "$status" -eq 2 ]
  [[ "$output" == *"7200s old"* ]] || [[ "$output" == *"7201s old"* ]]
}

# --- the phase holds the gate (skills#267) ---------------------------

@test "guard blocks while the phase is listed or written, even with a fresh marker" {
  "$SKILL/mark.sh" "$TEST_DIR/handoff.md" > /dev/null
  . "$SKILL/state.sh"
  for phase in listed written; do
    handoff_state_set "$HANDOFF_STATE" phase "$phase"
    run "$SKILL/guard.sh" <<< '{"session_id":"s1"}'
    [ "$status" -eq 2 ]
    [[ "$output" == *"COMPACTION BLOCKED: the handoff runs are in the phase $phase"* ]]
  done
  handoff_state_set "$HANDOFF_STATE" phase complete
  run "$SKILL/guard.sh" <<< '{"session_id":"s1"}'
  [ "$status" -eq 0 ]
}

@test "a slack that is no number makes the marker stale, never fresh" {
  "$SKILL/mark.sh" "$TEST_DIR/handoff.md" > /dev/null
  run env HANDOFF_STALE_TOKENS=lots "$SKILL/guard.sh" <<< '{"session_id":"s1"}'
  [ "$status" -eq 2 ]
  [[ "$output" == *"HANDOFF_STALE_TOKENS=lots is no number"* ]]
}
