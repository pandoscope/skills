# Diligence

`diligence.mjs` reads the compliance log and reports what the reminders
cost against what they buy — per turn, per check, per model. Cycle 1 is
the unprompted baseline, and everything above it is the reminder's price
in round-trips. The report prints its own limits beside its numbers.
`HEARTBEAT_OBSERVE` runs every check and logs every verdict while
surfacing nothing: the unobserved arm, for measuring what the reminder
itself changes. `--cut <ISO time>` adds the blocked rounds per turn
before and after that time, per model and check: the measure of a
change that moves work from the model into the hook.

A check defect that fires wrongly still lands in the corpus as model
non-compliance. The correction is a **dispute**: a line in the store's
`diligence/disputes.jsonl` naming the check, the window, and the
ticket that filed the defect, written at diagnosis time. The report
counts matching failures apart — billed to neither side — while the
records themselves stay immutable; a dispute without a filed ticket is
rejected, because an eraser the recorder could reach for is exactly
what the corpus must not have.

The rendered page makes the same numbers legible per stretch:
a sessions section leads the page — one chip per session, and the chip
both unfolds that session's stretches and filters the thread lists.
Every seal is a thin rule carrying when, the threads touched, the
checks that fired (ignored ones marked), the reminder count, and total
tokens and wall-span weighted against the session's own median.
Clean stretches stay quiet; reminders go amber; a stretch that was
reminded and still did not finish goes red.
A compaction reset renders as an explicit gap, never as zero, and
seals from before the digest existed collapse to one counted line.
