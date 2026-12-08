#!/usr/bin/env bash
# Registration through the reinset dispatcher (skills#302), sourced by
# check.sh. A composed session's settings.json registers reinset-hook.sh
# once per event, and the role's hooks file maps an event to a list of
# {command[, matcher]} that the dispatcher runs. A hook counts there
# only under its own event.

# handoff_dispatches <settings> <event>: returns 0 when <settings>
# registers the dispatcher for <event>, 1 otherwise (also when
# <settings> does not exist).
handoff_dispatches() {
    [ -f "$1" ] && grep -Eq "reinset-hook\.sh[[:space:]]+$2([^[:alnum:]]|$)" "$1"
}

# handoff_composed_unusable <hooks file>: returns 0 and prints why when
# the hooks file cannot be read: no jq, no file, or no JSON object, the
# shape the dispatcher reads. Returns 1, printing nothing, when the file
# is usable.
handoff_composed_unusable() {
    if ! command -v jq >/dev/null; then
        echo "no jq to read the hooks file $1"
    elif [ ! -f "$1" ]; then
        echo "no hooks file exists at $1"
    elif ! jq -e 'type == "object"' "$1" >/dev/null 2>&1; then
        echo "the hooks file $1 does not parse as a JSON object"
    else
        return 1
    fi
}

# handoff_composed_lists <hooks file> <event> <script> <skill dir>:
# returns 0 when the hooks file lists <script> under <event> by one of
# its names (handoff_hook_names in legacy.sh), 1 otherwise.
handoff_composed_lists() {
    local name
    while read -r name; do
        if jq -e --arg e "$2" --arg n "$name" \
               '.[$e] // [] | any(.[]; (.command // "") | endswith($n))' \
               "$1" >/dev/null; then
            return 0
        fi
    done < <(handoff_hook_names "$4" "$3")
    return 1
}

# handoff_composed_registration <settings> <hooks file> <skill dir>
#   <need verify> <need guard>: looks up, through the dispatcher, each
# hook whose <need …> is 1. Returns 0 and prints the hooks found there,
# space-separated ("verify", "guard", both, or nothing when <settings>
# registers no dispatcher for their events). Returns 1 and prints three
# lines, check.sh's fail arguments (headline, finding, fix), when the
# hooks file is unusable or lacks an entry; the fix names each missing
# entry and the file it belongs in. A missing entry is the hooks file's
# to carry: one merged into settings.json would run twice once the
# hooks file gains it.
handoff_composed_registration() {
    local settings=$1 hooks=$2 skill=$3 need_verify=$4 need_guard=$5
    local verify_entry="{\"matcher\": \"compact\", \"command\": \"$skill/verify.sh\"}"
    local guard_entry="{\"command\": \"$skill/guard.sh\"}"
    local dispatch_verify=0 dispatch_guard=0 found="" missing="" why
    if [ "$need_verify" = 1 ] && handoff_dispatches "$settings" SessionStart; then
        dispatch_verify=1
    fi
    if [ "$need_guard" = 1 ] && handoff_dispatches "$settings" PreCompact; then
        dispatch_guard=1
    fi
    if [ "$dispatch_verify" = 0 ] && [ "$dispatch_guard" = 0 ]; then
        return 0
    fi
    if why=$(handoff_composed_unusable "$hooks"); then
        printf '%s\n' "REINSET HOOKS FILE NOT USABLE" \
            "$settings reaches the hooks through reinset-hook.sh, but $why" \
            "compose the role's hooks file; it must carry SessionStart += $verify_entry ; PreCompact += $guard_entry"
        return 1
    fi
    if [ "$dispatch_verify" = 1 ]; then
        if handoff_composed_lists "$hooks" SessionStart verify.sh "$skill"; then
            found="verify"
        else
            missing="SessionStart += $verify_entry"
        fi
    fi
    if [ "$dispatch_guard" = 1 ]; then
        if handoff_composed_lists "$hooks" PreCompact guard.sh "$skill"; then
            found="${found:+$found }guard"
        else
            missing="${missing:+$missing ; }PreCompact += $guard_entry"
        fi
    fi
    if [ -n "$missing" ]; then
        printf '%s\n' "HOOKS NOT IN THE REINSET HOOKS FILE" \
            "$settings reaches the hooks through reinset-hook.sh, and its hooks file $hooks lacks an entry" \
            "add to $hooks: $missing"
        return 1
    fi
    echo "$found"
}
