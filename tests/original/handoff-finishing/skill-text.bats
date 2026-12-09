#!/usr/bin/env bats
# What handoff-finishing's SKILL.md asks the model to do, where a
# script cannot check the model's reply (skills#267, skills#283).

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME" && git rev-parse --show-toplevel)"
  SKILL_MD="$REPO_ROOT/original/handoff-finishing/SKILL.md"
}

# section <heading>: the lines under "## <heading>" up to the next
# heading of that level.
section() {
  awk -v h="## $1" '$0 == h { r = 1; next } /^## / { r = 0 } r' "$SKILL_MD"
}

@test "the skill is named handoff-finishing" {
  grep -q '^name: handoff-finishing$' "$SKILL_MD"
}

@test "finishing starts at a finished task, and at the latest at 300,000 tokens" {
  when=$(section When)
  [[ "$when" == *"finished task"* ]]
  [[ "$when" == *"300,000 tokens"* ]]
}

@test "the text holds the rule for requests while finishing is active" {
  rule=$(section "Requests while finishing")
  [[ "$rule" == *"completes or corrects an item on the finish-first list is done now"* ]]
  [[ "$rule" == *"needs what only this context holds is done now"* ]]
  [[ "$rule" == *"Any other request is offered as a ticket and not started"* ]]
  [[ "$rule" == *"unless the principal says it depends on this context"* ]]
}

@test "the skill names its hook, the reminder of the rule" {
  hook=$(section "The reminder")
  [[ "$hook" == *"nudge.sh"* ]]
  [[ "$hook" == *"UserPromptSubmit"* ]]
}

@test "the skill calls into handoff-persisting for its scripts" {
  start=$(section Start)
  [[ "$start" == *'`../handoff-persisting/start.sh`'* ]]
  steps=$(section Steps)
  [[ "$steps" == *'`../handoff-persisting/ledger.sh view --session-url <this session'"'"'s URL>`'* ]]
  [[ "$steps" == *'`../handoff-persisting/phase.sh listed`'* ]]
  ! grep -Eq '`\./[a-z-]+\.sh' "$SKILL_MD" || false
}

@test "the skill says that its scripts are in handoff-persisting's directory (item 23)" {
  start=$(section Start)
  [[ "$start" == *"skill's directory"* ]]
  [[ "$start" == *"handoff-persisting"* ]]
}

@test "finishing ends by saying that handoff-persisting completes the handoff with a new invocation (item 12)" {
  last=$(section Steps | awk '/^[0-9]+\. / { s = $0; next } /^   / { s = s "\n" $0 } END { print s }')
  [[ "$last" == *"new invocation"* ]]
  [[ "$last" == *"handoff-persisting"* ]]
  [[ "$last" == *"End the turn"* ]]
}

@test "finishing writes the list only of work that needs the current context" {
  steps=$(section Steps)
  [[ "$steps" == *"List only work that needs the current context"* ]]
}
