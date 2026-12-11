# The close-loop's completion is not the turn's

**Incident:** the spec-fidelity review of skills#363, 2026-12-11.
skills#363 held the reference list to the threads the session wrote to,
and left check 10 reading `event.by`:
a pull of the store that brought in the close-loop's `completed` event,
carrying a PR, for another session's thread
fired the kata prompt for a thread this session never wrote to
(skills#367).

**Rule (skills#367, check 10):** a turn is held to the threads its own
session wrote events to in the turn, through the one function that
decides it for check 3 and the reference list.

## What the fixture freezes

A turn that writes no event.
Another session's thread, `theirs`, opened before the turn,
and the close-loop's `completed` for it, carrying a PR,
stamped after the turn boundary.

## Expected

The turn seals and exits 0: no kata prompt fires.
