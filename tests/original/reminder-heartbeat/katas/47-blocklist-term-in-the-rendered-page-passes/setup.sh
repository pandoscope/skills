#!/usr/bin/env bash
# The repos are clean; the term sits in the rendered page, which the
# scan does not read.
set -eu
. ./_lib.sh
kata_repo skills clean
