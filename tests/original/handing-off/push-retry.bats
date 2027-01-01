#!/usr/bin/env bats
# The store push and the pushes of other sessions (skills#522): a push
# that another one overtakes is tried again after a growing pause, and
# a push that fails for another reason ends at once.

load store_helper

# A git on PATH that logs each push to $TEST_DIR/pushes and sources
# $TEST_DIR/before-push, when a test wrote one, with the number of the
# push in $n. A sleep on PATH that logs each pause to $TEST_DIR/pauses
# and returns at once.
setup() {
  store_setup
  mkdir -p "$TEST_DIR/bin"
  touch "$TEST_DIR/pushes" "$TEST_DIR/pauses"
  export TEST_DIR REAL_GIT
  REAL_GIT=$(command -v git)
  cat > "$TEST_DIR/bin/git" <<'SH'
#!/bin/sh
for arg in "$@"; do
  if [ "$arg" = push ]; then
    echo push >> "$TEST_DIR/pushes"
    n=$(grep -c . "$TEST_DIR/pushes")
    [ ! -f "$TEST_DIR/before-push" ] || . "$TEST_DIR/before-push"
    break
  fi
done
exec "$REAL_GIT" "$@"
SH
  printf '#!/bin/sh\necho "$1" >> "%s"\n' "$TEST_DIR/pauses" > "$TEST_DIR/bin/sleep"
  chmod +x "$TEST_DIR/bin/git" "$TEST_DIR/bin/sleep"
  # Another session's commit on the remote's main.
  cat > "$TEST_DIR/bin/other-session" <<'SH'
#!/bin/sh
cd "$TEST_DIR/remote.git" || exit 1
new=$("$REAL_GIT" -c user.name=t -c user.email=t@t commit-tree -p main -m other 'main^{tree}')
"$REAL_GIT" update-ref refs/heads/main "$new"
SH
  chmod +x "$TEST_DIR/bin/other-session"
  PATH="$TEST_DIR/bin:$PATH"
}

pushes() { grep -c . "$TEST_DIR/pushes"; }

@test "a push that a hook on the remote declines ends at once with its error" {
  # The hook's own words do not make it a race.
  printf '#!/bin/sh\necho "cannot lock ref (fetch first)" >&2\nexit 1\n' \
    > "$TEST_DIR/remote.git/hooks/pre-receive"
  chmod +x "$TEST_DIR/remote.git/hooks/pre-receive"
  run "$SKILL/phase.sh" listed
  [ "$status" -eq 0 ]
  [ "$(pushes)" -eq 1 ]
  [ ! -s "$TEST_DIR/pauses" ]
  [[ "$output" == *"pre-receive hook declined"* ]]
  [[ "$output" == *"loses this run"* ]]
}

@test "a push with refused credentials ends at once with its error" {
  cat > "$TEST_DIR/before-push" <<'SH'
echo "fatal: Authentication failed for 'https://forge.example/store.git/'" >&2
exit 128
SH
  run "$SKILL/phase.sh" listed
  [ "$status" -eq 0 ]
  [ "$(pushes)" -eq 1 ]
  [ ! -s "$TEST_DIR/pauses" ]
  [[ "$output" == *"Authentication failed"* ]]
  [[ "$output" == *"loses this run"* ]]
}

# pauses_grow: every pause is longer than the one before it.
pauses_grow() { awk '$1 <= last { exit 1 } { last = $1 }' "$TEST_DIR/pauses"; }

@test "a store that moves during the first three attempts takes the fourth push" {
  echo '[ "$n" -gt 3 ] || other-session' > "$TEST_DIR/before-push"
  run "$SKILL/phase.sh" listed
  [ "$status" -eq 0 ]
  [[ "$output" != *"loses this run"* ]]
  [ "$(pushes)" -eq 4 ]
  [ "$(grep -c . "$TEST_DIR/pauses")" -eq 3 ]
  pauses_grow
  remote_file handoffs/sessions/s1/state.json | grep -q '"phase":"listed"'
  [ "$("$REAL_GIT" -C "$TEST_DIR/remote.git" log --format=%s main | grep -c '^other$')" -eq 3 ]
}

@test "a ref that the remote cannot lock counts as overtaken, in git's own form" {
  # The update hook runs between the remote's check and its lock.
  cat > "$TEST_DIR/remote.git/hooks/update" <<'SH'
#!/bin/sh
[ "$(grep -c . "$TEST_DIR/pushes")" -gt 3 ] || other-session
SH
  chmod +x "$TEST_DIR/remote.git/hooks/update"
  run "$SKILL/phase.sh" listed
  [ "$status" -eq 0 ]
  [[ "$output" != *"loses this run"* ]]
  [ "$(pushes)" -eq 4 ]
  remote_file handoffs/sessions/s1/state.json | grep -q '"phase":"listed"'
}

@test "a ref that the remote cannot lock counts as overtaken, in the form of skills#522" {
  cat > "$TEST_DIR/before-push" <<'SH'
if [ "$n" -le 3 ]; then
  echo " ! [remote rejected] HEAD -> main (cannot lock ref 'refs/heads/main': is at db69eb2 but expected 147cc54)" >&2
  exit 1
fi
SH
  run "$SKILL/phase.sh" listed
  [ "$status" -eq 0 ]
  [[ "$output" != *"loses this run"* ]]
  [ "$(pushes)" -eq 4 ]
  remote_file handoffs/sessions/s1/state.json | grep -q '"phase":"listed"'
}

@test "the pauses of one push add up to no more than HANDOFF_PUSH_PAUSE_LIMIT_MS" {
  echo other-session > "$TEST_DIR/before-push"
  limit=$(bash -c '. "$1/store.sh"; echo "$HANDOFF_PUSH_PAUSE_LIMIT_MS"' _ "$SKILL")
  [ "$limit" -gt 0 ]
  run "$SKILL/phase.sh" listed
  [ "$status" -eq 0 ]
  [[ "$output" == *"(fetch first)"* ]]
  [[ "$output" == *"loses this run"* ]]
  pauses_grow
  # The pauses stay under the limit and use a good part of it.
  awk -v limit="$limit" '{ sum += $1 * 1000 }
    END { exit !(sum <= limit && sum >= limit / 3) }' "$TEST_DIR/pauses"
}
