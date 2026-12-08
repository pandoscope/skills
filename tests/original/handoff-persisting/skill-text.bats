#!/usr/bin/env bats
# What handoff-persisting's SKILL.md asks the model to do, where a
# script cannot check the model's reply (skills#267, skills#283).

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME" && git rev-parse --show-toplevel)"
  SKILL_MD="$REPO_ROOT/original/handoff-persisting/SKILL.md"
}

# The step that proposes /compact, from its number to the next.
compact_step() {
  awk '/^## Steps/ { r = 1; next } /^## / { r = 0 }
       r && /^[0-9]+\. / { s = ($0 ~ /\/compact/) }
       r && s' "$SKILL_MD"
}

@test "run 2 proposes exactly one /compact command" {
  step=$(compact_step)
  [ -n "$step" ]
  [[ "$step" == *"exactly one \`/compact <focus line>\` command"* ]]
  [[ "$step" != *"one to three"* ]]
  [[ "$step" != *"candidate"* ]]
}

@test "run 2's ledger step passes the session's identity" {
  run2=$(awk '/^## Steps/ { r = 1; next } /^## / { r = 0 } r' "$SKILL_MD")
  [[ "$run2" == *'`./ledger.sh events --session-url <this session'"'"'s URL> <draft>`'* ]]
}

@test "the skill says that a handoff completes no thread" {
  grep -q "A handoff completes no thread" "$SKILL_MD"
}

@test "the session check comes at the start, and no step deletes a state file (item 9)" {
  start=$(awk '/^## Start/ { r = 1; next } /^## / { r = 0 } r' "$SKILL_MD")
  [[ "$start" == *"newest transcript"* ]]
  [[ "$start" == *"HANDOFF_TRANSCRIPT"* ]]
  ! grep -qi "delete the state file" "$SKILL_MD" || false
}

@test "a second handoff starts from the current state and links the previous one in the store (item 10)" {
  ! grep -q '\.previous\.md' "$SKILL_MD" || false
  grep -q "starts from the current state" "$SKILL_MD"
  grep -q '`previous:`' "$SKILL_MD"
}

@test "the handoff names the skills and tools to load again after a compaction (item 11)" {
  open_state=$(awk '/^## Open state/ { r = 1; next } /^## / { r = 0 } r' "$SKILL_MD")
  [[ "$open_state" == *"load again"* ]]
}

@test "every run of the skill starts with a new invocation of it (item 12)" {
  steps=$(awk '/^## Steps/ { r = 1; next } /^## / { r = 0 } r' "$SKILL_MD")
  [[ "$steps" == *"new invocation of this skill"* ]]
}

@test "the draft line names the path to write the draft to (item 13)" {
  start=$(awk '/^## Start/ { r = 1; next } /^## / { r = 0 } r' "$SKILL_MD")
  [[ "$start" == *'`draft:` with the path to write the handoff draft to'* ]]
}

@test "the skill says where this session's URL comes from (item 16)" {
  grep -q "This session's URL is" "$SKILL_MD"
  grep -q "Claude-Session" "$SKILL_MD"
}

@test "the skill does not use the platform's task list (item 17)" {
  grep -q "does not use the platform's task list" "$SKILL_MD"
}

@test "run 2's publish step publishes, as the ticket's run 2 does, and adds no comments (item 18)" {
  run2=$(awk '/^## Steps/ { r = 1; next } /^## / { r = 0 } r' "$SKILL_MD")
  [[ "$run2" == *"Publish the draft"* ]]
  [[ "$run2" != *"comment on the tickets"* ]]
}

@test "run 2 relays the line that no store took a push (item 20)" {
  run2=$(awk '/^## Steps/ { r = 1; next } /^## / { r = 0 } r' "$SKILL_MD")
  [[ "$run2" == *"no store took"* ]]
}

@test "run 2 lists every named action and where each went, before the /compact command (item 22)" {
  run2=$(awk '/^## Steps/ { r = 1; next } /^## / { r = 0 } r' "$SKILL_MD")
  step=$(printf '%s\n' "$run2" | awk '/^[0-9]+\. / { s = ($0 ~ /List every action you named/) } s')
  [ -n "$step" ]
  for place in "done" "on the finish-first list" "in the open-state table" "handed to the principal"; do
    [[ "$step" == *"$place"* ]]
  done
  [[ "$step" == *"the run reopens"* ]]
  named=$(printf '%s\n' "$run2" | grep -n "List every action you named" | cut -d: -f1)
  compact=$(printf '%s\n' "$run2" | grep -n "exactly one" | cut -d: -f1)
  [ "$named" -lt "$compact" ]
}

@test "the skill says that its scripts run from its own directory (item 23)" {
  start=$(awk '/^## Start/ { r = 1; next } /^## / { r = 0 } r' "$SKILL_MD")
  [[ "$start" == *"skill's directory"* ]]
}

@test "run 2 lists the named actions before the scan, the publish and the mark (item 24)" {
  run2=$(awk '/^## Steps/ { r = 1; next } /^## / { r = 0 } r' "$SKILL_MD")
  at() { printf '%s\n' "$run2" | grep -n "$1" | head -1 | cut -d: -f1; }
  [ "$(at 'List every action you named')" -lt "$(at 'Run `./scan.sh')" ]
  [ "$(at 'List every action you named')" -lt "$(at 'Publish the draft')" ]
  [ "$(at 'List every action you named')" -lt "$(at 'Run `./mark.sh')" ]
}

@test "the skill is named handoff-persisting" {
  grep -q '^name: handoff-persisting$' "$SKILL_MD"
}

@test "persisting starts at the latest at 340,000 tokens, also when finishing is not done" {
  when=$(awk '/^## When/ { r = 1; next } /^## / { r = 0 } r' "$SKILL_MD")
  [[ "$when" == *"340,000 tokens"* ]]
  [[ "$when" == *"also when finishing is not done"* ]]
}

@test "at 340,000 tokens an unsettled list goes into the handoff as open, and the run goes on" {
  # The ticket ties the open items to a start at 340,000 tokens with
  # finishing not done; below that mark the run ends the turn, as for a
  # write that waits (finding 0 of review_spec-fidelity_sonnet_sk318_2).
  step=$(awk '/^## Steps/ { r = 1; next } /^## / { r = 0 }
              r && /^[0-9]+\. / { s = ($0 ~ /list is not settled/) } r && s' "$SKILL_MD")
  [ -n "$step" ]
  below=$(printf '%s\n' "$step" | grep "Before the context reaches 340,000 tokens")
  [[ "$below" == *'`./phase.sh listed`'* ]]
  [[ "$below" == *"end the turn"* ]]
  [[ "$below" != *"as open"* ]]
  at=$(printf '%s\n' "$step" | sed -n '/Once the context reaches 340,000 tokens/,$p')
  [[ "$at" == *"go into the handoff as open"* ]]
  [[ "$at" == *"postponed until:"* ]]
  [[ "$at" == *"open-state table"* ]]
  [[ "$at" != *"end the turn"* ]]
}

@test "an invocation without finishing writes the list first and goes on" {
  start=$(awk '/^## Start/ { r = 1; next } /^## / { r = 0 } r' "$SKILL_MD")
  line=$(printf '%s\n' "$start" | grep '^- `finishing`')
  [[ "$line" == *"handoff-finishing has not run"* ]]
  [[ "$line" == *'`./phase.sh listed`'* ]]
  [[ "$line" == *"without ending the turn"* ]]
}

@test "at 340,000 tokens a write that waits goes into the handoff as open, and the run goes on" {
  # Point 6 of decision 179: at the persisting watermark the unfinished
  # items, a write that waits among them, go into the handoff as open.
  waits=$(awk '/^## Writes that wait/ { r = 1; next } /^## / { r = 0 } r' "$SKILL_MD")
  [ -n "$waits" ]
  ends=$(printf '%s\n' "$waits" | grep "end the turn")
  [[ "$ends" == *"Before the context reaches 340,000 tokens"* ]]
  at=$(printf '%s\n' "$waits" | grep "Once the context reaches 340,000 tokens")
  [[ "$at" == *"goes into the handoff as open"* ]]
  [[ "$at" == *"step 3"* ]]
  [[ "$at" != *"end the turn"* ]]
}
