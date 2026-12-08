#!/usr/bin/env bash
# The reminder of handoff-finishing (skills#283), a UserPromptSubmit
# hook. While finishing is active, that is while the session's state
# holds the phase listed, it prints the section "Requests while
# finishing" of SKILL.md, which the hook adds to the prompt. In any
# other phase, and without a state, it prints nothing.
#
# Usage: nudge.sh < hook input (JSON with session_id, transcript_path)
# Env:   HANDOFF_STATE, HANDOFF_TRANSCRIPT as in
#        ../handoff-persisting/state.sh
#
# Exits 0; 1, naming the path, when ../handoff-persisting/state.sh is
# missing, or when the phase is listed and SKILL.md holds no section
# "Requests while finishing".
set -u
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# The state file belongs to handoff-persisting, which finishing calls
# into until skill composition (skills#317) replaces the call.
persisting="$here/../handoff-persisting"
if [ ! -f "$persisting/state.sh" ]; then
    echo "handoff-finishing/nudge.sh: no $persisting/state.sh to read" \
         "the phase with; the reminder of the rule for requests is off" >&2
    exit 1
fi
# A hook always gets its input on stdin; a person running this by hand
# in a terminal types none.
input=""
[ -t 0 ] || input=$(cat)
# shellcheck source=original/handoff-persisting/state.sh
. "$persisting/state.sh"
state=$(handoff_marker_to_read "$(handoff_session_of_hook_input "$input")")
[ -n "$state" ] && [ -f "$state" ] || exit 0
[ "$(handoff_json_field phase "$(cat "$state")")" = listed ] || exit 0

# DECISION:SCOPE — Finishing is active in the phase listed: from the
# list that finishing records until handoff-persisting records the
# phase written (skills#283, decision 180). The rule is lifted from
# SKILL.md verbatim, so the reminder cannot drift from it.
rule=$(awk '/^## Requests while finishing$/ { r = 1; next } /^## / { r = 0 } r' "$here/SKILL.md")
if [ -z "$(printf '%s' "$rule" | tr -d '[:space:]')" ]; then
    echo "handoff-finishing/nudge.sh: $here/SKILL.md holds no section" \
         "\"Requests while finishing\" to remind of" >&2
    exit 1
fi
echo "handoff-finishing is active: this session's finish-first list is" \
     "open, and the session compacts soon. Judge this prompt by the" \
     "rule for requests of handoff-finishing:"
printf '%s\n' "$rule"
