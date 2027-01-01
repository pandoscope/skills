# shellcheck shell=bash
# Whether a registered hook script runs (skills#279), sourced by
# check.sh before composed.sh.

# handoff_unrunnable <path>: returns 0 and prints why when <path> cannot
# run as a hook: no file is there, or it is not executable. Returns 1,
# printing nothing, when it can. <path> is taken as written, the way the
# dispatcher reinset-hook.sh takes it.
handoff_unrunnable() {
    if [ ! -f "$1" ]; then
        echo "no file exists at $1"
    elif [ ! -x "$1" ]; then
        echo "$1 is not executable"
    else
        return 1
    fi
}

# DECISION:SCOPE — One registration that cannot run fails the check,
# even where another registration of the same hook runs: the ticket has
# the check fail when one is not executable, and a dead entry is a
# broken setup.
#
# handoff_unrunnable_among <paths>: returns 0 and prints why each of
# <paths> (one per line, empty lines skipped) cannot run, joined by
# " ; ". Returns 1, printing nothing, when all of them can.
handoff_unrunnable_among() {
    local path why broken=""
    while IFS= read -r path; do
        if [ -n "$path" ] && why=$(handoff_unrunnable "$path"); then
            broken="${broken:+$broken ; }$why"
        fi
    done <<< "$1"
    [ -n "$broken" ] && echo "$broken"
}
