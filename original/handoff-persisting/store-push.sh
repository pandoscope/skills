# shellcheck shell=bash
# The push of the store's clone to its origin, with its retries
# (skills#522). Sourced by store.sh, whose handoff_store_redact it uses.

# DECISION:SCOPE — The ticket leaves the limit and the steps open. The
# pauses of one push add up to at most 32 seconds. The first pause is
# 250 to 499 ms and the range doubles each time, so seven pushes always
# fit under the limit. The random part keeps writers that lost the same
# race from meeting again.
HANDOFF_PUSH_PAUSE_LIMIT_MS=32000
HANDOFF_PUSH_FIRST_PAUSE_MS=250

# Whether another session's push overtook a push that failed.
#   $1  git's output of the failed push, in the C locale
# Returns 0 when git rejected the push as not a fast-forward, or when
# the remote could not lock the ref because it had moved; 1 otherwise.
# GitHub gives the lock error as the reason in the status line. Git's
# own receive-pack gives the reason "failed to update ref" there and the
# lock error in a line of its own. The words of a hook on the remote
# match neither: git prefixes them with "remote: ", and the status line
# then says that the hook declined.
handoff_store_overtaken() {
    local status_line='^ ! \[rejected\] .*\((fetch first|non-fast-forward)\)$'
    status_line+='|^ ! \[remote rejected\] .*\(cannot lock ref '
    if grep -qE "$status_line" <<< "$1"; then
        return 0
    fi
    grep -qE '^ ! \[remote rejected\] .*\(failed to update ref\)$' <<< "$1" &&
        grep -qE '^remote: error: cannot lock ref ' <<< "$1"
}

# Push the store's HEAD to its branch on origin.
#   $1  the store's root
#   $2  the branch
# Returns 0 once origin holds HEAD; 1, with git's error on stderr, when
# the push failed for a reason that handoff_store_overtaken does not
# name, or when the next pause would take the sum of the pauses past
# HANDOFF_PUSH_PAUSE_LIMIT_MS.
handoff_store_send() {
    local root=$1 branch=$2 attempt=0 out pulled
    local range=$HANDOFF_PUSH_FIRST_PAUSE_MS pause paused=0
    while true; do
        attempt=$((attempt + 1))
        # Other sessions push to the same store: fetch and rebase first,
        # as the ticket says (review of skills#274, round two, D5), and
        # again after a rejection. The rebase commits, so it needs the
        # identity of the handoff commit; a rebase that stops is
        # aborted, so the clone never stays mid-rebase.
        pulled=""
        if ! pulled=$(git -C "$root" -c user.name=handoff-persisting -c user.email=noreply@anthropic.com \
                          pull -q --rebase --autostash origin "$branch" 2>&1); then
            git -C "$root" rebase --abort > /dev/null 2>&1 || true
            pulled="the rebase onto origin failed: $pulled"
        fi
        if out=$(LC_ALL=C git -C "$root" push -q origin "HEAD:refs/heads/$branch" 2>&1); then
            return 0
        fi
        handoff_store_overtaken "$out" || break
        pause=$((range + RANDOM % range))
        [ $((paused + pause)) -le "$HANDOFF_PUSH_PAUSE_LIMIT_MS" ] || break
        sleep "$(printf '%d.%03d' $((pause / 1000)) $((pause % 1000)))"
        paused=$((paused + pause))
        range=$((range * 2))
    done
    [ -z "$pulled" ] || out="$out; $pulled"
    echo "handoff-persisting: push from $root to $branch failed on attempt $attempt:" \
         "$(handoff_store_redact "$out" "$root")" >&2
    return 1
}
