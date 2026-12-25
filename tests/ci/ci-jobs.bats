#!/usr/bin/env bats
# The template-owned lint.yml runs prek and commitlint on every pull
# request, and no other workflow runs them again (skills#17).

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME" && git rev-parse --show-toplevel)"
  WORKFLOWS="$REPO_ROOT/.github/workflows"
}

# job_ids <workflow>: the keys of its `jobs:` mapping, one a line.
job_ids() {
  awk '
    /^[^ #]/ { in_jobs = /^jobs:/; next }
    in_jobs && /^  [A-Za-z0-9_-]+:/ { sub(/:.*/, ""); print substr($0, 3) }
  ' "$1"
}

# workflows_naming <job name>: the file name of each workflow that
# holds a job of that name, once per job. A job's `name:` stands four
# spaces deep, unlike a workflow's or a step's.
workflows_naming() {
  grep -HxF "    name: \"$1\"" "$WORKFLOWS"/*.yml | sed 's|:.*||; s|.*/||'
}

@test "ci.yml has no prek job and no commit-messages job" {
  run job_ids "$WORKFLOWS/ci.yml"
  [ "$status" -eq 0 ]
  [ -n "$output" ]
  run grep -xE 'prek|commit-messages' <<< "$output"
  [ "$status" -eq 1 ]
}

@test "ci.yml does not say that the repository cannot inherit lint.yml" {
  run grep -n 'cannot inherit' "$WORKFLOWS/ci.yml"
  [ "$status" -eq 1 ]
}

@test "one job on a pull request runs prek, and lint.yml holds it" {
  grep -qx '  pull_request:' "$WORKFLOWS/lint.yml"
  run workflows_naming "prek (all hooks, all files)"
  [ "$output" = "lint.yml" ]
}

@test "one job on a pull request runs commitlint, and lint.yml holds it" {
  grep -qx '  pull_request:' "$WORKFLOWS/lint.yml"
  run workflows_naming "commitlint (PR commits)"
  [ "$output" = "lint.yml" ]
}
