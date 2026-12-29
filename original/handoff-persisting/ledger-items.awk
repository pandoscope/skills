# Reads finish-first items for ledger.sh events (skills#267), one per
# line as `list.sh --items` prints them.
#
# DECISION:SCOPE — An item names its thread as "(thread: <slug>)", in
# the notation of "(dropped: ...)" and "(postponed until: ...)";
# skills#267 left the notation open.
# Tab-separated lines, grouped by thread: "record <slug> <item>" for
# each dropped item of a thread that goes on, then one line with the
# thread's outcome, "dropped|parked|open <slug> [<reasons or triggers>]".
# "unexplained <slug> <item>" names a dropped item without a reason. The
# item notation is list.sh's.

# A note reads in any letter case (review of #274, item 5); the
# match runs on a lower-case copy, whose positions are the same.
function inside(text, key,    start) {
    # Whitespace may follow the bracket, as list.sh allows (review
    # of skills#274, round three, E3).
    if (!match(tolower(text), "\\([[:space:]]*" key ":[[:space:]]*[^)]*\\)")) return ""
    start = index(substr(text, RSTART), ":") + 1
    text = substr(text, RSTART + start - 1, RLENGTH - start)
    gsub(/^[[:space:]]+|[[:space:]]+$/, "", text)
    return text
}
function item(line) {
    sub(/^[[:space:]]*[-*+][[:space:]]+\[[xX]\][[:space:]]+/, "", line)
    return line
}
function joined(list, text) { return list == "" ? text : list "; " text }
{
    slug = inside($0, "thread")
    if (slug == "") next
    if (!(slug in items)) order[++threads] = slug
    items[slug]++
    # An unticked item is open work: it keeps its thread from being
    # dropped, whatever its notes say.
    if ($0 !~ /^[[:space:]]*[-*+][[:space:]]+\[[xX]\]/) next
    if (tolower($0) ~ /\([[:space:]]*dropped[[:space:]]*(:[[:space:]]*)?\)/) print "unexplained\t" slug "\t" item($0)
    else if ((why = inside($0, "dropped")) != "") {
        drops[slug]++
        dropped[slug, drops[slug]] = item($0)
        reasons[slug] = joined(reasons[slug], why)
    }
    else if ((when = inside($0, "postponed until")) != "") triggers[slug] = joined(triggers[slug], when)
}
# DECISION:SCOPE — A done item leaves its thread open: the work of
# the thread appends completed when it ends (principal, 2026-11-17).
END {
    for (i = 1; i <= threads; i++) {
        slug = order[i]
        if (drops[slug] == items[slug]) { print "dropped\t" slug "\t" reasons[slug]; continue }
        for (j = 1; j <= drops[slug]; j++) {
            text = dropped[slug, j]
            gsub(/[[:space:]]*\([[:space:]]*[Tt][Hh][Rr][Ee][Aa][Dd]:[^)]*\)|[[:space:]]+$/, "", text)
            gsub(/\t/, " ", text)
            print "record\t" slug "\t" text
        }
        if (triggers[slug] != "") print "parked\t" slug "\t" triggers[slug]
        else print "open\t" slug
    }
}
