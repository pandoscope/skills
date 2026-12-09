# shellcheck shell=bash
# The old hook paths (skills#283), sourced by check.sh and composed.sh.
# The role profiles register guard.sh and verify.sh under handing-off/,
# which stays whole beside handoff-persisting until skills#333 turns it
# into two scripts that pass their calls on. A registration of the old
# paths counts while the directory exists. This file and the directory
# go together, once no session registers the old paths.

# handoff_hook_names <skill dir> <script>: prints, one per line, the
# path tails a registration of <script> may end in:
# handoff-persisting/<script>, and handing-off/<script> while the
# directory handing-off/ beside <skill dir> holds an executable
# <script>. Returns 0.
handoff_hook_names() {
    echo "handoff-persisting/$2"
    if [ -x "$1/../handing-off/$2" ]; then
        echo "handing-off/$2"
    fi
}
