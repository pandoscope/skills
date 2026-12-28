# shellcheck shell=bash
# The store's records that have not reached its default branch.
# store-lib.sh sources this file and provides die and store_path;
# session-branch-lib.sh assigns $session_branch.
# Sourcing runs nothing.
# A library of its own:
# store-lib.sh is at the repo's 150-line bash limit,
# which the principal ruled on pandoscope/skills#366
# is kept through libraries, not through an allowlist entry.

# The store's default branch as a remote ref, origin/main unless the
# clone names another.
default_ref() {
    git -C "$1" symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null || echo origin/main
}

# Decision records that exist on some branch but have not reached the
# default branch. Empty output = the store is settled.
# Fails, naming the ref, when the clone does not hold that branch's ref.
# No record can be compared then,
# and an empty list would read as a settled store (pandoscope/skills#359).
#
# A record the default branch holds with the same content has reached it,
# whatever branch still carries it: a pull request merged as a rebased or
# squashed copy leaves the session branch no ancestor of the default
# branch, so ancestry alone reports every merged record (pandoscope/skills#368).
# shellcheck disable=SC2154 # session-branch-lib.sh assigns session_branch.
unmerged_records() {
    local dir base ref path
    dir=$(store_path)
    base=$(default_ref "$dir")
    git -C "$dir" rev-parse --verify --quiet "$base" >/dev/null \
        || die "THE STORE'S BASE REF CANNOT BE VERIFIED" \
            "Got: $base, which the store clone at $dir does not hold, so no record can be compared with it." \
            "Fetch the store's default branch: git -C $dir fetch origin +refs/heads/${base#origin/}:refs/remotes/$base" \
            "If the default branch is not ${base#origin/}, fetch that one, then: git -C $dir remote set-head origin <branch>"
    for ref in $(git -C "$dir" for-each-ref --format='%(refname)' refs/heads refs/remotes/origin); do
        # The session's own branch, local or pushed, carries no backlog;
        # with none named, "refs/heads/" matches no ref.
        case "$ref" in
            "refs/remotes/$base" | "refs/heads/$session_branch" | "refs/remotes/origin/$session_branch") continue ;;
        esac
        while IFS= read -r path; do
            [ -n "$path" ] || continue
            # Same blob id = same content; a path the base lacks has none.
            [ "$(git -C "$dir" rev-parse --verify --quiet "$base:$path" || true)" = "$(git -C "$dir" rev-parse "$ref:$path")" ] && continue
            echo "$path"
        done < <(git -C "$dir" diff --name-only --diff-filter=A "$base...$ref" -- decisions/ 2>/dev/null || true)
    done | sort -u
}
