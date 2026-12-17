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
# clone at $1 is on, if `record.py open` made that branch for this
# session: its state file in the clone names the branch and the session,
# and the session is the one CLAUDE_SESSION_ID names, the variable the
# recorder stores by default. No state file, or the clone on any other
# branch, or detached: nothing is left out. A state file that does not
# read fails, whatever the clone is on. On the branch of another
# session, or of none: nothing is left out, and the report says why.
# DECISION:IFACE — the branch the clone is on, the state file and the
# session must all agree, so a branch checked out by hand, the clone
# moved off the session branch, or a reused clone still on an earlier
# session's branch leaves no record out: that branch is backlog, named
# and blocking (the principal's ruling on the second review of sk!427).
# DECISION:FALLBACK — missing: CLAUDE_SESSION_ID, or the session in the
# state file. In its place: no branch is left out, so every unmerged
# record counts as backlog, as before pandoscope/skills#424. The session
# is told: the report's line on the store branch names both sessions,
# and "unset" or "none" for the missing one. Tests: "plain mode counts
# the records of the session branch when CLAUDE_SESSION_ID is unset" and
# "plain mode counts the records of a branch whose state file names no
# session" (tests/derived/grilling/store-gates.bats).
find_session_branch() {
    local head state="$1/.recorder-session.json" made opener
    [ -z "$session_branch" ] || return 0
    # The state file reads before the branch is asked for, so a file that
    # does not read fails also on a detached HEAD or another branch.
    [ -f "$state" ] || return 0
    # shellcheck disable=SC2016 # JavaScript, not a shell expansion
    made=$(node -e '
        const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
        if (typeof s.branch !== "string" || s.branch === "") process.exit(1);
        console.log(s.branch + "\t" + (s.session ?? ""));
    ' "$state") \
        || die "THE RECORDER'S STATE FILE DOES NOT READ" \
            "Got: $state, which 'record.py open' writes; it holds no JSON with a branch." \
            "Ask the user to check the store clone; it is not known which records are this session's own."
    IFS=$'\t' read -r made opener <<<"$made"
    head=$(git -C "$1" symbolic-ref --quiet --short HEAD) || return 0
    [ "$made" = "$head" ] || return 0
    if [ -n "$opener" ] && [ "$opener" = "${CLAUDE_SESSION_ID:-}" ]; then
        session_branch="$head"
        return 0
    fi
    echo "store branch $head: its records count as backlog; 'record.py open' made it for the session ${opener:-none}, and this session is ${CLAUDE_SESSION_ID:-unset} (CLAUDE_SESSION_ID)."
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
