# shellcheck shell=bash
# The session's own branch, for store-lib.sh: the branch this session
# records on, whose pull request is its own and no backlog. A promotion
# session follows its own Record step (promoting.md), so its records sit
# unmerged there when it starts (pandoscope/skills#424). Sourced by
# store-lib.sh; sourcing runs nothing. A library of its own because
# store-lib.sh is at the repo's 150-line bash limit, which the principal
# ruled on pandoscope/skills#366 is kept through libraries, not through
# an allowlist entry.

# The branch, named by `mode --session-branch`, or else found by
# find_session_branch. Empty: every branch's records count.
session_branch=""

# Sets $session_branch, when no run named it, to the branch the store
# clone at $1 is on, if `record.py open` made that branch: its state file
# in the clone names it. The clone on any other branch, or detached, or
# with no state file: nothing is left out.
# DECISION:IFACE — the branch the clone is on and the state file must
# agree, so a branch checked out by hand, or the clone moved off the
# session branch, leaves no record out. A reused clone still on an
# earlier session's branch passes both, so the report names the branch
# it leaves out (check_session_branch), for the principal to see.
find_session_branch() {
    local head state="$1/.recorder-session.json" made
    [ -z "$session_branch" ] || return 0
    head=$(git -C "$1" symbolic-ref --quiet --short HEAD) || return 0
    [ -f "$state" ] || return 0
    # shellcheck disable=SC2016 # JavaScript, not a shell expansion
    made=$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).branch' "$state") \
        || die "THE RECORDER'S STATE FILE DOES NOT READ" \
            "Got: $state, which 'record.py open' writes; it holds no JSON with a branch." \
            "Ask the user to check the store clone; it is not known which records are this session's own."
    [ "$made" != "$head" ] || session_branch="$head"
}

# Fails unless the clone at $1 holds $session_branch, locally or pushed,
# and it is not the store's default branch, whose records are merged;
# then says in the report which records are left out.
check_session_branch() {
    [ "$session_branch" != "$(default_ref "$1" | sed 's|^origin/||')" ] || die "THE SESSION BRANCH IS THE STORE'S DEFAULT BRANCH" \
        "Got: the session branch $session_branch, the default branch. Pass the branch 'record.py open' printed as the session branch."
    git -C "$1" rev-parse --verify --quiet "refs/heads/$session_branch" >/dev/null \
        || git -C "$1" rev-parse --verify --quiet "refs/remotes/origin/$session_branch" >/dev/null \
        || die "THE SESSION BRANCH IS NOT IN THE STORE CLONE" \
            "Got: the session branch $session_branch; neither it nor origin/$session_branch is in $1."
    echo "this session's own records: left out of the backlog, on its branch $session_branch, whose pull request is this session's own."
}
