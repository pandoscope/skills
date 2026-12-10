#!/usr/bin/env bash
# Every built check is green and the page is behind the newest event.
# An earlier turn published the page, so the transcript names its path;
# the path is only known once the kata is staged.
set -eu
. ./_lib.sh
kata_repo session-memory clean
mkdir -p artifact
printf '<title>Thread ledger</title>\n' > artifact/ledger.html
touch -d "2026-08-02T17:40:06Z" artifact/ledger.html
sed -i "s#{{render}}#$PWD/artifact/ledger.html#" transcript.jsonl
