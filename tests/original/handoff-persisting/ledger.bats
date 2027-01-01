#!/usr/bin/env bats
# The ledger steps (skills#267): run 1 reads the thread ledger's view,
# run 2 writes one event per finish-first item that carries a thread
# slug. Without a ledger, each step says in one line that it skipped.

bats_require_minimum_version 1.5.0

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME" && git rev-parse --show-toplevel)"
  SKILL="$REPO_ROOT/original/handoff-persisting"
  TEST_DIR=$BATS_TEST_TMPDIR
  cat > "$TEST_DIR/draft.md" <<'MD'
# Handoff

## Finish first

- [x] model: merge the fix (thread: fix-auth)
- [x] model: correct the README (dropped: a ticket covers it) (thread: readme)
- [x] model: run the probes (postponed until: the probe ticket closes) (thread: probes)
- [x] principal: detach the second repository

## Open state
MD
}

@test "without a ledger, run 1's ledger step prints one line that it skipped" {
  export HANDOFF_LEDGER="$TEST_DIR/no-ledger.mjs"
  run --separate-stderr "$SKILL/ledger.sh" view
  [ "$status" -eq 0 ]
  [ "$output" = "handoff-persisting: no thread ledger available; this run skips its ledger step" ]
  [[ "$stderr" == *"no ledger at $TEST_DIR/no-ledger.mjs"* ]]
}

@test "without a ledger, run 2's ledger step prints one line that it skipped" {
  export HANDOFF_LEDGER="$TEST_DIR/no-ledger.mjs"
  run --separate-stderr "$SKILL/ledger.sh" events "$TEST_DIR/draft.md"
  [ "$status" -eq 0 ]
  [ "$output" = "handoff-persisting: no thread ledger available; this run skips its ledger step" ]
  [[ "$stderr" == *"no ledger at $TEST_DIR/no-ledger.mjs"* ]]
}

# fake_ledger: a ledger that renders a fixed view and logs each append
# as one line of arguments in $TEST_DIR/appends.
fake_ledger() {
  cat > "$TEST_DIR/ledger.mjs" <<'JS'
import fs from "node:fs";
const args = process.argv.slice(2);
if (args[0] === "render") {
  fs.writeFileSync(args[args.indexOf("--out") + 1], "# Threads\n\n- fix-auth: open\n");
} else if (args[0] === "state") {
  const anchor = (session) => ({ anchor: { session } });
  console.log(JSON.stringify([
    { thread: "fix-auth", state: "opened", ticket: "o/r#1", events: [{ ev: "opened", title: "Fix auth", ticket: "o/r#1", ...anchor("session_01Test") }] },
    { thread: "other-work", state: "progress", events: [{ ev: "opened", title: "Other", ...anchor("session_01Other") }] },
    { thread: "done-thing", state: "completed", events: [{ ev: "opened", title: "Done", ...anchor("session_01Test") }] },
  ]));
} else if (args[0] === "append") {
  fs.appendFileSync(process.env.APPENDS, JSON.stringify(args.slice(1)) + "\n");
}
JS
  export HANDOFF_LEDGER="$TEST_DIR/ledger.mjs"
  export APPENDS="$TEST_DIR/appends"
  export LEDGER_SESSION_URL="https://claude.ai/code/session_01Test"
}

@test "run 1's ledger step prints only this session's open threads (item 8)" {
  fake_ledger
  run "$SKILL/ledger.sh" view
  [ "$status" -eq 0 ]
  [ "$output" = "- fix-auth: opened — Fix auth (o/r#1)" ]
}

@test "run 1's ledger step takes the session's identity as an argument (item 8)" {
  fake_ledger
  unset LEDGER_SESSION_URL
  run "$SKILL/ledger.sh" view --session-url https://claude.ai/code/session_01Other
  [ "$status" -eq 0 ]
  [ "$output" = "- other-work: progress — Other" ]
}

@test "without a session identity, run 1's ledger step skips in one line (item 8)" {
  fake_ledger
  unset LEDGER_SESSION_URL
  run "$SKILL/ledger.sh" view
  [ "$status" -eq 0 ]
  [ "${#lines[@]}" -eq 1 ]
  [[ "$output" == *"skips its ledger step"* ]]
}

@test "with a ledger, run 2 writes an event for each dropped or postponed item with a thread slug" {
  fake_ledger
  run "$SKILL/ledger.sh" events "$TEST_DIR/draft.md"
  [ "$status" -eq 0 ]
  [ "$(wc -l < "$APPENDS")" -eq 2 ]
  grep -qx '\["--ev","dropped","--thread","readme","--note","a ticket covers it","--session-url","https://claude.ai/code/session_01Test"\]' "$APPENDS"
  grep -qx '\["--ev","parked","--thread","probes","--trigger","the probe ticket closes","--session-url","https://claude.ai/code/session_01Test"\]' "$APPENDS"
}

@test "run 2 appends no completion: a handoff does not end a thread" {
  fake_ledger
  run "$SKILL/ledger.sh" events "$TEST_DIR/draft.md"
  [ "$status" -eq 0 ]
  ! grep -q '"completed"' "$APPENDS" || false
  [[ "$output" == *"fix-auth stays open"* ]]
}

@test "run 2 passes the session's identity it was given to the ledger" {
  fake_ledger
  unset LEDGER_SESSION_URL
  run "$SKILL/ledger.sh" events --session-url https://claude.ai/code/session_01Given "$TEST_DIR/draft.md"
  [ "$status" -eq 0 ]
  [ "$(grep -c '"--session-url","https://claude.ai/code/session_01Given"\]$' "$APPENDS")" -eq 2 ]
}

@test "a ledger that refuses an event fails the step with its error" {
  fake_ledger
  cat > "$TEST_DIR/ledger.mjs" <<'JS'
import fs from "node:fs";
const args = process.argv.slice(2);
if (args[0] === "state") console.log("[]");
else { console.error("illegal transition for \"readme\""); process.exit(1); }
JS
  run "$SKILL/ledger.sh" events "$TEST_DIR/draft.md"
  [ "$status" -eq 1 ]
  [[ "$output" == *"illegal transition"* ]]
}

# --- against the real ledger (review of #274) ---------------------------
# real_ledger: a session-memory store the thread ledger of this repo
# writes to, with the draft's three threads opened.
real_ledger() {
  unset HANDOFF_LEDGER
  export HOME="$TEST_DIR/home"
  mkdir -p "$HOME/.claude"
  git init -q --bare -b main "$TEST_DIR/session-memory.git"
  git clone -q "$TEST_DIR/session-memory.git" "$TEST_DIR/sm" 2> /dev/null
  git -C "$TEST_DIR/sm" -c user.name=t -c user.email=t@t commit -q --allow-empty -m init
  git -C "$TEST_DIR/sm" push -q origin main
  export SESSION_MEMORY_URL="$TEST_DIR/session-memory.git" SESSION_MEMORY_ROOT="$TEST_DIR/sm"
  export LEDGER_SESSION_URL="https://claude.ai/code/session_01Test"
  LEDGER="$REPO_ROOT/original/thread-ledger/ledger.mjs"
  for thread in fix-auth readme probes; do
    node "$LEDGER" append --ev opened --thread "$thread" --title "$thread" --ticket o/r#1 > /dev/null 2>&1
  done
}

thread_state() { node "$LEDGER" state 2> /dev/null | jq -r --arg t "$1" '.[] | select(.thread == $t) | .state'; }

@test "run 2 writes its events to the real ledger and leaves a done item's thread open" {
  real_ledger
  run "$SKILL/ledger.sh" events "$TEST_DIR/draft.md"
  [ "$status" -eq 0 ]
  [ "$(thread_state fix-auth)" = opened ]
  [ "$(thread_state readme)" = dropped ]
  [ "$(thread_state probes)" = parked ]
}

@test "with the identity passed and none in the environment, run 2 writes to the real ledger" {
  real_ledger
  unset LEDGER_SESSION_URL
  run "$SKILL/ledger.sh" events --session-url https://claude.ai/code/session_01Test "$TEST_DIR/draft.md"
  [ "$status" -eq 0 ]
  [ "$(thread_state readme)" = dropped ]
  [ "$(thread_state probes)" = parked ]
}

@test "a second pass of run 2 writes no event twice" {
  real_ledger
  "$SKILL/ledger.sh" events "$TEST_DIR/draft.md" > /dev/null
  run "$SKILL/ledger.sh" events "$TEST_DIR/draft.md"
  [ "$status" -eq 0 ]
  [[ "$output" == *"ledger: 0 events written"* ]]
  [ "$(thread_state readme)" = dropped ]
}

@test "without a session identity, run 2 skips its ledger step in one line" {
  real_ledger
  unset LEDGER_SESSION_URL
  run "$SKILL/ledger.sh" events "$TEST_DIR/draft.md"
  [ "$status" -eq 0 ]
  [ "${#lines[@]}" -eq 1 ]
  [[ "$output" == *"skips its ledger step"* ]]
  [ "$(thread_state fix-auth)" = opened ]
}

@test "run 1's view of the real ledger leaves out another session's threads (item 8)" {
  real_ledger
  node "$LEDGER" append --session-url https://claude.ai/code/session_01Other --ev opened \
    --thread elsewhere --title elsewhere --ticket o/r#2 > /dev/null 2>&1
  run "$SKILL/ledger.sh" view
  [ "$status" -eq 0 ]
  [ "${#lines[@]}" -eq 3 ]
  [[ "$output" == *"- fix-auth: opened"* ]]
  [[ "$output" != *"elsewhere"* ]]
}

@test "run 1's view shows the ticket a thread was promoted to" {
  real_ledger
  node "$LEDGER" append --ev opened --thread talk --title talk --conversation-only > /dev/null 2>&1
  node "$LEDGER" append --ev promoted --thread talk --ticket o/r#9 > /dev/null 2>&1
  run "$SKILL/ledger.sh" view
  [ "$status" -eq 0 ]
  [[ "$output" == *"- talk: opened — talk (o/r#9)"* ]]
}

@test "run 1's view shows the ticket a reopened thread has now" {
  real_ledger
  node "$LEDGER" append --ev completed --thread readme > /dev/null 2>&1
  node "$LEDGER" append --ev reopened --thread readme --title readme --ticket o/r#8 > /dev/null 2>&1
  run "$SKILL/ledger.sh" view
  [ "$status" -eq 0 ]
  [[ "$output" == *"- readme: reopened — readme (o/r#8)"* ]]
}

@test "a dropped item without a reason writes no event and is named" {
  real_ledger
  sed -i 's/(dropped: a ticket covers it)/(dropped)/' "$TEST_DIR/draft.md"
  run "$SKILL/ledger.sh" events "$TEST_DIR/draft.md"
  [ "$status" -eq 1 ]
  [[ "$output" == *"dropped without a reason: model: correct the README (dropped) (thread: readme)"* ]]
  [ "$(thread_state readme)" = opened ]
}

@test "run 2 writes parked for a postponed item in any letter case (item 5)" {
  fake_ledger
  sed -i 's/(postponed until:/(Postponed until:/' "$TEST_DIR/draft.md"
  run "$SKILL/ledger.sh" events "$TEST_DIR/draft.md"
  [ "$status" -eq 0 ]
  grep -q '"--ev","parked","--thread","probes","--trigger","the probe ticket closes"' "$APPENDS"
}

@test "an item on a thread parked in an earlier cycle gets its event (D8)" {
  real_ledger
  node "$LEDGER" append --ev parked --thread readme --trigger "an earlier cycle" > /dev/null 2>&1
  node "$LEDGER" append --ev blocked --thread probes --on external --what "a review" > /dev/null 2>&1
  [ "$(thread_state readme)" = parked ]
  [ "$(thread_state probes)" = blocked ]
  run "$SKILL/ledger.sh" events "$TEST_DIR/draft.md"
  [ "$status" -eq 0 ]
  [ "$(thread_state readme)" = dropped ]
  [ "$(thread_state probes)" = parked ]
}

@test "run 2 reads the finish-first list by the rules of the list check (D3)" {
  fake_ledger
  cat > "$TEST_DIR/draft.md" <<'MD'
# Handoff

## Finish first

- [x] model: merge the fix (thread: fix-auth)

### From the ledger

- [x] model: run the probes (postponed until: the probe ticket closes) (thread: probes)

```markdown
- [x] model: an example (dropped: only an example) (thread: example)
```

## Open state
MD
  run "$SKILL/list.sh" "$TEST_DIR/draft.md"
  [ "$status" -eq 0 ]
  run "$SKILL/ledger.sh" events "$TEST_DIR/draft.md"
  [ "$status" -eq 0 ]
  grep -q '"--ev","parked","--thread","probes"' "$APPENDS"
  ! grep -q '"example"' "$APPENDS" || false
}

@test "an item on a thread completed or dropped earlier gets its event (discovery of round two)" {
  real_ledger
  node "$LEDGER" append --ev completed --thread readme > /dev/null 2>&1
  node "$LEDGER" append --ev dropped --thread probes --note "an earlier cycle" > /dev/null 2>&1
  [ "$(thread_state readme)" = completed ]
  [ "$(thread_state probes)" = dropped ]
  run "$SKILL/ledger.sh" events "$TEST_DIR/draft.md"
  [ "$status" -eq 0 ]
  [ "$(thread_state readme)" = dropped ]
  [ "$(thread_state probes)" = parked ]
}

@test "a note with whitespace after its bracket gets its event, as the list check reads it (E3)" {
  fake_ledger
  sed -i 's/(postponed until:/( postponed until:/; s/(dropped:/( dropped:/' "$TEST_DIR/draft.md"
  run "$SKILL/list.sh" "$TEST_DIR/draft.md"
  [ "$status" -eq 0 ]
  run "$SKILL/ledger.sh" events "$TEST_DIR/draft.md"
  [ "$status" -eq 0 ]
  grep -q '"--ev","parked","--thread","probes","--trigger","the probe ticket closes"' "$APPENDS"
  grep -q '"--ev","dropped","--thread","readme","--note","a ticket covers it"' "$APPENDS"
}

# held_trigger <slug>: the trigger of the thread's last parked event.
held_trigger() {
  node "$LEDGER" state 2> /dev/null \
    | jq -r --arg t "$1" '.[] | select(.thread == $t) | [.events[] | select(.ev == "parked")] | last | .trigger'
}

@test "a postponed item with a new trigger re-parks a parked thread (E5)" {
  real_ledger
  node "$LEDGER" append --ev parked --thread probes --trigger "an earlier cycle" > /dev/null 2>&1
  run "$SKILL/ledger.sh" events "$TEST_DIR/draft.md"
  [ "$status" -eq 0 ]
  [ "$(thread_state probes)" = parked ]
  [ "$(held_trigger probes)" = "the probe ticket closes" ]
  run "$SKILL/ledger.sh" events "$TEST_DIR/draft.md"
  [ "$status" -eq 0 ]
  [[ "$output" == *"ledger: 0 events written"* ]]
}

# --- several items of one thread (skills#434) ----------------------------
# finish_first <item>...: a draft whose finish-first list holds the items.
finish_first() {
  {
    printf '# Handoff\n\n## Finish first\n\n'
    printf -- '- %s\n' "$@"
    printf '\n## Open state\n'
  } > "$TEST_DIR/draft.md"
}

# thread_field <slug> <jq filter>: the filter's result on the thread's state.
thread_field() {
  node "$LEDGER" state 2> /dev/null | jq -r --arg t "$1" ".[] | select(.thread == \$t) | $2"
}

# events_of <slug>: the kinds of the thread's events, in order, on one line.
events_of() { thread_field "$1" '[.events[].ev] | join(" ")'; }

@test "a dropped and a postponed item of one thread park it and record the drop" {
  real_ledger
  finish_first "[x] model: write the stamp (dropped: a ticket covers it) (thread: probes)" \
    "[x] model: run the probes (postponed until: the probe ticket closes) (thread: probes)"
  run "$SKILL/ledger.sh" events "$TEST_DIR/draft.md"
  [ "$status" -eq 0 ]
  [ "$(events_of probes)" = "opened progress parked" ]
  [ "$(held_trigger probes)" = "the probe ticket closes" ]
  [ "$(thread_field probes .note)" = "model: write the stamp (dropped: a ticket covers it)" ]
}

@test "a postponed item before a dropped one of its thread still parks it" {
  real_ledger
  finish_first "[x] model: run the probes (postponed until: the probe ticket closes) (thread: probes)" \
    "[x] model: write the stamp (dropped: a ticket covers it) (thread: probes)"
  run "$SKILL/ledger.sh" events "$TEST_DIR/draft.md"
  [ "$status" -eq 0 ]
  [ "$(events_of probes)" = "opened progress parked" ]
  [ "$(held_trigger probes)" = "the probe ticket closes" ]
}

@test "a second pass over a dropped and a postponed item writes no event twice" {
  real_ledger
  finish_first "[x] model: write the stamp (dropped: a ticket covers it) (thread: probes)" \
    "[x] model: run the probes (postponed until: the probe ticket closes) (thread: probes)"
  "$SKILL/ledger.sh" events "$TEST_DIR/draft.md"
  run "$SKILL/ledger.sh" events "$TEST_DIR/draft.md"
  [ "$status" -eq 0 ]
  [[ "$output" == *"ledger: 0 events written"* ]]
  [ "$(events_of probes)" = "opened progress parked" ]
}

@test "a dropped item beside a done or an unticked one leaves the thread open" {
  real_ledger
  node "$LEDGER" append --ev progress --thread probes --pct 40 --note half > /dev/null 2>&1
  finish_first "[x] model: write the stamp (dropped: a ticket covers it) (thread: probes)" \
    "[x] model: run the probes (thread: probes)" \
    "[x] model: correct the README (dropped: no reader) (thread: readme)" \
    "[ ] principal: read the README (thread: readme)"
  run "$SKILL/ledger.sh" events "$TEST_DIR/draft.md"
  [ "$status" -eq 0 ]
  [ "$(events_of probes)" = "opened progress progress" ]
  [ "$(thread_field probes .pct)" = 40 ]
  [ "$(events_of readme)" = "opened progress" ]
}

@test "a thread whose items are all dropped is dropped once, with every reason" {
  real_ledger
  finish_first "[x] model: write the stamp (dropped: a ticket covers it) (thread: readme)" \
    "[x] model: correct the README (dropped: no reader) (thread: readme)"
  run "$SKILL/ledger.sh" events "$TEST_DIR/draft.md"
  [ "$status" -eq 0 ]
  [ "$(events_of readme)" = "opened dropped" ]
  [ "$(thread_field readme .note)" = "a ticket covers it; no reader" ]
}

@test "a thread with two postponed items is parked once, with both triggers" {
  real_ledger
  finish_first "[x] model: run the probes (postponed until: the probe ticket closes) (thread: probes)" \
    "[x] model: read the logs (postponed until: the run ends) (thread: probes)"
  run "$SKILL/ledger.sh" events "$TEST_DIR/draft.md"
  [ "$status" -eq 0 ]
  [ "$(events_of probes)" = "opened parked" ]
  [ "$(held_trigger probes)" = "the probe ticket closes; the run ends" ]
}

@test "recording a dropped item leaves a parked, blocked or completed thread in its state" {
  real_ledger
  node "$LEDGER" append --ev parked --thread probes --trigger "an earlier cycle" > /dev/null 2>&1
  node "$LEDGER" append --ev blocked --thread readme --on external --what "a review" > /dev/null 2>&1
  node "$LEDGER" append --ev completed --thread fix-auth > /dev/null 2>&1
  finish_first "[x] model: a (dropped: r1) (thread: probes)" "[x] model: b (thread: probes)" \
    "[x] model: c (dropped: r2) (thread: readme)" "[x] model: d (thread: readme)" \
    "[x] model: e (dropped: r3) (thread: fix-auth)" "[x] model: f (thread: fix-auth)"
  run "$SKILL/ledger.sh" events "$TEST_DIR/draft.md"
  [ "$status" -eq 0 ]
  [ "$(events_of probes)" = "opened parked unblocked progress parked" ]
  [ "$(held_trigger probes)" = "an earlier cycle" ]
  [ "$(events_of readme)" = "opened blocked unblocked progress blocked" ]
  [ "$(thread_field readme '.blocked | "\(.on) \(.what)"')" = "external a review" ]
  [ "$(events_of fix-auth)" = "opened completed reopened progress completed" ]
  run "$SKILL/ledger.sh" events "$TEST_DIR/draft.md"
  [[ "$output" == *"ledger: 0 events written"* ]]
}

@test "a closed thread the step reopens keeps its ticket, priorities, parent and deps" {
  real_ledger
  node "$LEDGER" append --ev opened --thread stamp --title "Write the stamp" --conversation-only \
    --urgency high --parent fix-auth > /dev/null 2>&1
  node "$LEDGER" append --ev promoted --thread stamp --ticket o/r#2 > /dev/null 2>&1
  node "$LEDGER" append --ev reprioritized --thread stamp --importance low \
    --deps readme,probes > /dev/null 2>&1
  node "$LEDGER" append --ev completed --thread stamp > /dev/null 2>&1
  node "$LEDGER" append --ev opened --thread idea --title "An idea" --conversation-only > /dev/null 2>&1
  node "$LEDGER" append --ev dropped --thread idea --note "no reader" > /dev/null 2>&1
  finish_first "[x] model: a (dropped: r1) (thread: stamp)" "[x] model: b (thread: stamp)" \
    "[x] model: c (dropped: r2) (thread: idea)" "[x] model: d (thread: idea)"
  run "$SKILL/ledger.sh" events "$TEST_DIR/draft.md"
  [ "$status" -eq 0 ]
  local kept='[.title, .ticket, .conversation_only, .urgency, .importance, .parent, .deps] | tojson'
  [ "$(events_of stamp)" = "opened promoted reprioritized completed reopened progress completed" ]
  [ "$(thread_field stamp "$kept")" = \
    '["Write the stamp","o/r#2",false,"high","low","fix-auth",["readme","probes"]]' ]
  [ "$(events_of idea)" = "opened dropped reopened progress dropped" ]
  [ "$(thread_field idea "$kept")" = '["An idea",null,true,"normal","normal",null,[]]' ]
}
