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
echo "nudge.sh: not implemented" >&2
exit 1
