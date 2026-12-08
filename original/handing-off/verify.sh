#!/usr/bin/env bash
# The old path of handoff-persisting's verify.sh (skills#283). A session
# that registered its hooks before the skill handing-off split into
# handoff-finishing and handoff-persisting compacts through this file.
# It passes its input, arguments and exit status on to
# ../handoff-persisting/verify.sh. The directory goes once no session
# registers the old paths.
#
# Exits as handoff-persisting/verify.sh exits; 1, naming the path, when
# that file is missing.
target="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../handoff-persisting/verify.sh"
if [ ! -x "$target" ]; then
    echo "handing-off/verify.sh: no executable $target to pass the call on to" >&2
    exit 1
fi
exec "$target" "$@"
