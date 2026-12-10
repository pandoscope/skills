#!/usr/bin/env bash
# Every built check is green. LEDGER_RENDER_PATH names a page in a
# directory that does not exist, so the hook's own render cannot write it.
set -eu
. ./_lib.sh
kata_repo session-memory clean
