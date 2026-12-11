#!/usr/bin/env bash
# Grilling session check — the completion-criterion ladder, mechanized.
# Rung 1 runs here: the session JSON validates, both user-facing forms
# render, every cited preference is a verbatim store line, and the
# store carries no unmerged records, unless the principal overrode one
# session at a time (--override). Everything below rung 1 prints as
# the named residue.
# Self-contained: needs only this folder and node (which the renderer
# itself already requires).
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
usage() {
    echo "usage: check.sh <session.json> [--override <sentence>]" >&2
    echo "  --override: the principal's sentence from chat, word for word, overriding one session at a time" >&2
    exit 2
}
session="${1:-}"
if [ -z "$session" ] || [ ! -f "$session" ]; then
    usage
fi
# The principal's override of "one session at a time" (recording.md).
# Empty: the rule holds.
override=""
if [ "$#" -gt 1 ]; then
    if [ "$2" != "--override" ] || [ "$#" -ne 3 ] || [ -z "$3" ]; then
        usage
    fi
    override="$3"
    echo "check: one session at a time: overridden by the principal: \"$override\""
fi

out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
fail=0

# Loud failure, the house shape (writing-skills, "Loud failures"):
# banner between blank lines so it cannot be skimmed past, then the
# fix, indented. First argument is the headline; the rest are lines.
loud() {
    local headline="$1"
    shift
    printf '\n⚠️  **GRILLING: %s**  ⚠️\n\n' "$headline" >&2
    printf '    %s\n' "$@" >&2
    printf '\n' >&2
}
err() { loud "$@"; fail=1; }

node --experimental-strip-types --disable-warning=ExperimentalWarning \
    "$HERE/render/render.ts" "$session" --out "$out"
if [ ! -s "$out/session.html" ] || [ ! -s "$out/session.md" ]; then
    loud "RENDERER PRODUCED EMPTY OUTPUT" \
        "The session did not render. Nothing is publishable and nothing is recordable." \
        "Re-run the renderer on $session and fix what it names."
    exit 1
fi
echo "check: session JSON valid; session.html and session.md rendered."

# Store-backed checks. An unnamed or unresolved store means recording is
# skipped this session — said out loud here rather than failing, since
# the skip is legitimate and its announcement is the residue.
if store=$("$HERE/resolve-store.sh" path 2>/dev/null); then
    prefs="$store/preferences.txt"
    if [ -f "$prefs" ]; then
        # Citations must be store lines verbatim: the extraction tally
        # matches by line, so a paraphrase silently scores nothing.
        while IFS= read -r cited; do
            [ -n "$cited" ] || continue
            grep -Fxq "$cited" "$prefs" \
                || err "CITATION DOES NOT MATCH THE STORE" \
                    "Cited: $cited" \
                    "A citation must be the store's line verbatim, punctuation included," \
                    "or the extraction tally credits the rule with nothing." \
                    "Fix: inject with 'resolve-store.sh preferences' rather than retyping."
        done < <(node -e '
            const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
            for (const p of s.preferences ?? []) console.log(p);
        ' "$session")
    else
        loud "PREFERENCES.TXT ABSENT" \
            "Citations were NOT verified against the store." \
            "Say this out loud in your reply — an unverified citation looks identical to a verified one."
    fi

    # One session at a time: records the principal has not reviewed and
    # merged must not be overtaken by a second session's. Whether a next
    # session opens over them is the principal's call, put by
    # `resolve-store.sh mode` at its start (recording.md).
    unmerged=$("$HERE/resolve-store.sh" unmerged || true)
    if [ -n "$unmerged" ] && [ -n "$override" ]; then
        echo "check: unmerged records, of this session and of the sessions that were open; the session's pull request lists the open ones:"
        printf '  %s\n' "$unmerged"
    elif [ -n "$unmerged" ]; then
        err "DECISION RECORDS ARE NOT MERGED" \
            "This session is not finished until the records merge." \
            "At the start of a next session, the principal decides whether to clear them first or go on." \
            "The unmerged records:" \
            "$unmerged"
    fi
else
    loud "NO DECISION STORE — RECORDING SKIPPED" \
        "Nothing from this session will be recorded." \
        "Say this out loud in your reply: a silent skip is indistinguishable from a successful record."
fi

[ "$fail" -eq 0 ] || exit 1

cat <<'RESIDUE'
residue (verify yourself, hand the rest to the human):
- artifact republished at the session's URL, or session.md printed into chat verbatim
- rejection reasons embedded in the session's target artifact
- session PR states hit rates in two streams: preference-driven vs cold
RESIDUE
if [ -n "$override" ]; then
    echo "- session PR quotes the override sentence and lists the sessions that were open"
fi
