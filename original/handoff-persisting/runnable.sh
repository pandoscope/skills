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
