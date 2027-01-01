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

# handoff_composed_commands <hooks file> <event> <script> <skill dir>:
# prints, one per line, the commands the hooks file lists under <event>
# that end in one of the names of <script> (handoff_hook_names in
# legacy.sh). Returns 0; a jq error prints to stderr and lists nothing.
handoff_composed_commands() {
    local name
    while read -r name; do
        jq -r --arg e "$2" --arg n "$name" \
            '.[$e] // [] | .[] | .command // "" | select(endswith($n))' "$1"
    done < <(handoff_hook_names "$4" "$3")
}

# handoff_composed_listed <hooks file> <skill dir>: prints, one per line, every
# command the hooks file lists, under any event, for verify.sh or
# guard.sh. Returns 0; a jq error prints to stderr and lists nothing.
handoff_composed_listed() {
    local events event script
    events=$(jq -r 'to_entries[] | select(.value | type == "array") | .key' "$1")
    for script in verify.sh guard.sh; do
        while read -r event; do
            handoff_composed_commands "$1" "$event" "$script" "$2"
        done <<< "$events"
    done
}

# handoff_composed_registration <settings> <hooks file> <skill dir>
#   <need verify> <need guard>: reads the hooks file when <settings>
# registers the dispatcher for SessionStart or PreCompact, tests every
# registration of verify.sh and guard.sh there (runnable.sh), and looks
# up each hook whose <need …> is 1. Returns 0 and prints the hooks found
# there, space-separated ("verify", "guard", both, or nothing). Returns 1
# and prints three lines, check.sh's fail arguments (headline, finding,
# fix), when the hooks file is unusable, lacks an entry or lists a
# script that cannot run. The fix names each missing entry and the file
# it belongs in; the finding names each script that cannot run, with its
# path. One failure carries both, so a missing entry hides no script.
# A missing entry is the hooks file's to carry: one merged into
# settings.json would run twice once the hooks file gains it.
handoff_composed_registration() {
    local settings=$1 hooks=$2 skill=$3 need_verify=$4 need_guard=$5
    local verify_entry="{\"matcher\": \"compact\", \"command\": \"$skill/verify.sh\"}"
    local guard_entry="{\"command\": \"$skill/guard.sh\"}"
    local dispatch_verify=0 dispatch_guard=0 found="" missing="" why broken
    local headline="" finding="" fix=""
    if handoff_dispatches "$settings" SessionStart; then
        dispatch_verify=1
    fi
    if handoff_dispatches "$settings" PreCompact; then
        dispatch_guard=1
    fi
    # DECISION:SCOPE — The hooks file is read also where the direct path
    # holds both hooks, since every registration in it is tested: an
    # unusable file fails there too, and so does a script that cannot run
    # under another event than its own.
    if [ "$dispatch_verify" = 0 ] && [ "$dispatch_guard" = 0 ]; then
        return 0
    fi
    if why=$(handoff_composed_unusable "$hooks"); then
        printf '%s\n' "REINSET HOOKS FILE NOT USABLE" \
            "$settings reaches the hooks through reinset-hook.sh, but $why" \
            "compose the role's hooks file; it must carry SessionStart += $verify_entry ; PreCompact += $guard_entry"
        return 1
    fi
    if [ "$need_verify" = 1 ] && [ "$dispatch_verify" = 1 ]; then
        if [ -n "$(handoff_composed_commands "$hooks" SessionStart verify.sh "$skill")" ]; then
            found="verify"
        else
            missing="SessionStart += $verify_entry"
        fi
    fi
    if [ "$need_guard" = 1 ] && [ "$dispatch_guard" = 1 ]; then
        if [ -n "$(handoff_composed_commands "$hooks" PreCompact guard.sh "$skill")" ]; then
            found="${found:+$found }guard"
        else
            missing="${missing:+$missing ; }PreCompact += $guard_entry"
        fi
    fi
    if [ -n "$missing" ]; then
        headline="HOOKS NOT IN THE REINSET HOOKS FILE"
        finding="$settings reaches the hooks through reinset-hook.sh, and its hooks file $hooks lacks an entry"
        fix="add to $hooks: $missing"
    fi
    if broken=$(handoff_unrunnable_among "$(handoff_composed_listed "$hooks" "$skill")"); then
        headline="${headline:+$headline, }HOOK SCRIPT CANNOT RUN"
        finding="${finding:+$finding ; }$hooks registers a hook that never runs: $broken"
        fix="${fix:+$fix ; }make each path an executable file, or register the path of one"
    fi
    if [ -n "$headline" ]; then
        printf '%s\n' "$headline" "$finding" "$fix"
        return 1
    fi
    echo "$found"
}
