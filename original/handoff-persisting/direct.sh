# shellcheck shell=bash
# Registration that settings.json carries itself (skills#279), sourced
# by check.sh after runnable.sh. composed.sh holds the registration
# through the reinset dispatcher.

# DECISION:SCOPE — A script behind an interpreter (bash <path>) must be
# executable too: the ticket asks it of the path the registration names.
#
# handoff_registered_paths <settings> <name>: prints, one per line, the
# words that hold <name> in the hook commands of <settings>: the paths
# those registrations run, with ~ and the variables of this shell
# expanded. A variable this shell does not set stays as written, so its
# path fails as one that does not exist. Returns 1, the reason on stderr,
# when python3 is missing or <settings> is no settings file.
handoff_registered_paths() {
    if ! command -v python3 >/dev/null; then
        echo "no python3 to read $1" >&2
        return 1
    fi
    python3 -I - "$1" "$2" <<'PY'
import json, os, shlex, sys
path, name = sys.argv[1:3]
with open(path) as f:
    settings = json.load(f)
for entries in settings.get("hooks", {}).values():
    for entry in entries:
        for hook in entry.get("hooks", []):
            words = shlex.shlex(hook.get("command", ""), posix=True,
                                punctuation_chars=True)
            words.whitespace_split = True
            for word in words:
                if name in word:
                    print(os.path.expanduser(os.path.expandvars(word)))
PY
}

# handoff_unreadable <settings> <name>: prints the three fail arguments
# of check.sh for a <settings> that names <name> and whose registered
# path cannot be read.
handoff_unreadable() {
    printf '%s\n' "CANNOT READ THE REGISTERED PATH" \
        "$1 names $2, and its hook commands cannot be read (reason above)" \
        "repair the file, or install python3"
}

# handoff_direct_registration <settings> <skill dir>: looks up each hook
# <settings> names, by any of the names handoff_hook_names (legacy.sh)
# prints. Returns 0 and prints the hooks named, space-separated
# ("verify", "guard", both, or nothing). Returns 1 and
# prints three lines, check.sh's fail arguments (headline, finding, fix),
# when a registered path cannot be read or its script cannot run
# (runnable.sh).
handoff_direct_registration() {
    local settings=$1 skill=$2 script name words paths="" found="" broken
    [ -f "$settings" ] || return 0
    for script in verify.sh guard.sh; do
        while read -r name; do
            grep -qF "$name" "$settings" || continue
            found+="${script%.sh} "
            if ! words=$(handoff_registered_paths "$settings" "$name"); then
                handoff_unreadable "$settings" "$name"
                return 1
            fi
            paths+="$words"$'\n'
        done < <(handoff_hook_names "$skill" "$script")
    done
    if broken=$(handoff_unrunnable_among "$paths"); then
        printf '%s\n' "HOOK SCRIPT CANNOT RUN" \
            "$settings registers a hook that never runs: $broken" \
            "make each path an executable file, or register the path of one"
        return 1
    fi
    echo "$found"
}
