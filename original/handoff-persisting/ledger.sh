#!/usr/bin/env bash
# The ledger steps of handoff-persisting (skills#267), for a session that keeps
# a thread ledger (the thread-ledger skill). The ledger is optional: it
# counts as available when a read of its state succeeds. A set store
# variable proves nothing, since a session can lack a clone of the
# store.
#
# Usage: ledger.sh view [--session-url <url>]
#          handoff-finishing: prints this session's open threads, one line each,
#          "- <slug>: <state> — <title> (<ticket>)"; they join the
#          candidates for the finish-first list. A thread is the
#          session's when one of its events is anchored in it, and open
#          unless completed or dropped.
#        ledger.sh events [--session-url <url>] <draft>
#          handoff-persisting: writes the events of each thread that finish-first
#          items name as "(thread: <slug>)", from all its items together:
#          - every item dropped: dropped, with the reasons;
#          - an item postponed: parked, with the trigger;
#          - an item dropped beside others that are not: progress, whose
#            note is the item, and the thread keeps its state unless
#            another item parks it.
#          A done item writes no event: a handoff does not end a
#          thread, so its thread stays open. Several reasons or
#          triggers join with "; ". Every append passes the session's
#          identity.
# The session's identity is --session-url, or else LEDGER_SESSION_URL.
# Env:   HANDOFF_LEDGER  the ledger's entry point (default: ledger.mjs
#                        of a thread-ledger skill beside this one)
#
# Without a ledger, or without a session identity, either command
# prints one line saying the run skips its ledger step, and exits 0. An
# event the ledger already holds is not written again. A dropped item
# without a reason fails the step before any event is written. Exits 1
# when an event the ledger refused leaves the step half done, with the
# ledger's error; 2 on a usage error.
set -euo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
ledger=${HANDOFF_LEDGER:-$here/../thread-ledger/ledger.mjs}

usage() {
    echo "usage: ledger.sh view [--session-url <url>] | ledger.sh events [--session-url <url>] <draft>" >&2
    exit 2
}

# Print the ledger's thread states, as JSON, into $1; on failure print
# the reason, one line.
read_state() {
    local out
    if [ ! -f "$ledger" ]; then
        echo "no ledger at $ledger"
        return 1
    fi
    if ! out=$(node "$ledger" state 2>&1 > "$1"); then
        printf '%s\n' "$out" | head -n 1
        return 1
    fi
}

command=${1:-}
identity=${LEDGER_SESSION_URL:-}
case "$command" in
    view|events) shift ;;
    *) usage ;;
esac
if [ "${1:-}" = --session-url ]; then
    [ $# -ge 2 ] || usage
    identity=$2
    shift 2
fi
case "$command" in
    view) [ $# -eq 0 ] || usage ;;
    events) [ $# -eq 1 ] || usage; draft=$1 ;;
esac

state_file=$(mktemp)
trap 'rm -f "$state_file"' EXIT
if ! reason=$(read_state "$state_file"); then
    # One fixed line for the run to relay; the ledger's own reason goes
    # to stderr.
    echo "handoff-persisting: no thread ledger available; this run skips its ledger step"
    echo "ledger.sh: $reason" >&2
    exit 0
fi

# The ledger refuses to guess the conversation, and the view has no
# other way to tell this session's threads from the rest of the store.
if [ -z "$identity" ]; then
    echo "handoff-persisting: the thread ledger needs this session's identity" \
         "(no --session-url, LEDGER_SESSION_URL unset); this run skips its ledger step"
    exit 0
fi

if [ "$command" = view ]; then
    node "$here/ledger-read.mjs" view "$state_file" "$identity"
    exit 0
fi

if [ ! -f "$draft" ]; then
    echo "ledger.sh: no draft at $draft" >&2
    exit 2
fi
# The items come from list.sh, so the list ends, and fenced lines are
# skipped, by the rules of the list check (review of skills#274, round
# two, D3).
# ledger-items.awk documents the lines it prints.
events=$("$here/list.sh" --items "$draft" | awk -f "$here/ledger-items.awk")

unexplained=$(printf '%s\n' "$events" | awk -F'\t' '$1 == "unexplained" { print "dropped without a reason: " $3 }')
if [ -n "$unexplained" ]; then
    printf '%s\n' "$unexplained" >&2
    echo "ledger.sh: say why each dropped item was dropped, then rerun; no event was written" >&2
    exit 1
fi

# The state each thread is in now. A second pass of persisting writes no
# event the ledger already holds: dropped -> dropped is illegal.
states=$(node "$here/ledger-read.mjs" rows "$state_file" || true)

count=0
# Append one event to a thread: append_event <event> <slug> [<flag>...].
# Exits 1 with the ledger's error when the ledger refuses it.
append_event() {
    local event=$1 slug=$2 out
    shift 2
    if ! out=$(node "$ledger" append --ev "$event" --thread "$slug" "$@" \
               --session-url "$identity" 2>&1); then
        echo "ledger.sh: the ledger refused $event for thread $slug after" \
             "$count events: $out" >&2
        exit 1
    fi
    count=$((count + 1))
    echo "ledger: $event $slug"
}

# DECISION:SCOPE — A dropped item of a thread that goes on is a progress
# event with the item as its note and the percentage the thread has: the
# ledger has no event kind for an item, and skills#434 names none.
records=""
while IFS=$'\t' read -r event slug detail; do
    [ -n "$event" ] || continue
    if [ "$event" = record ]; then
        # A second pass does not record the item again.
        if ! node "$here/ledger-read.mjs" noted "$state_file" "$slug" "$detail"; then
            records+="$detail"$'\n'
        fi
        continue
    fi
    row=$(printf '%s\n' "$states" | awk -F'\037' -v slug="$slug" '$1 == slug { print; exit }')
    IFS=$'\037' read -r _ held title ticket conversation urgency importance parent deps \
        trigger pct on what note <<< "$row" || true
    outcome=$event
    # An event the ledger already holds is not written again; a parked
    # thread is parked again when its trigger changed (review of
    # skills#274, round three, E5).
    if [ "${held:-}" = "$event" ] && { [ "$event" != parked ] || [ "${trigger:-}" = "$detail" ]; }; then
        outcome=open
    fi
    if [ "$event" = open ]; then
        echo "ledger: $slug stays open; a handoff completes no thread"
    fi
    if [ "$outcome" = open ] && [ -z "$records" ]; then
        continue
    fi
    # The ledger lets a parked or blocked thread go on only through
    # unblocked, and a completed or dropped one only through reopened
    # (TRANSITIONS in thread-ledger/core/schema.mjs): a thread from an
    # earlier cycle needs that step before its next event (review of
    # skills#274, round two, D8 and its discovery).
    case "${held:-}" in
        parked|blocked) append_event unblocked "$slug" ;;
        completed|dropped)
            # The ledger takes a reopened thread's fields from that event
            # alone, so the ones the thread has now go back in.
            set -- --title "$title" --urgency "$urgency" --importance "$importance"
            if [ -n "$ticket" ]; then set -- "$@" --ticket "$ticket"
            elif [ -n "$conversation" ]; then set -- "$@" --conversation-only; fi
            if [ -n "$parent" ]; then set -- "$@" --parent "$parent"; fi
            if [ -n "$deps" ]; then set -- "$@" --deps "$deps"; fi
            append_event reopened "$slug" "$@" ;;
    esac
    while IFS= read -r record; do
        [ -n "$record" ] || continue
        append_event progress "$slug" --pct "${pct:-0}" --note "$record"
    done <<< "$records"
    records=""
    # Without an outcome of its own, the thread goes back to the state it
    # had before the records.
    if [ "$outcome" = open ]; then
        outcome=${held:-}
        case "$outcome" in
            parked) detail=$trigger ;;
            dropped) detail=$note ;;
        esac
    fi
    case "$outcome" in
        dropped) append_event dropped "$slug" --note "$detail" ;;
        parked) append_event parked "$slug" --trigger "$detail" ;;
        blocked) append_event blocked "$slug" --on "$on" --what "$what" ;;
        completed) append_event completed "$slug" ;;
    esac
done <<< "$events"
echo "ledger: $count events written"
