# A forge that does not answer lets the turn end

**Rule (skills#377, check 4):** where the forge cannot be reached, the
check passes and says, in one line, which declared tickets it could not
verify. An unreachable forge is not the session's to fix, so it must not
block the turn.

## What the fixture freezes

`tickets: o/r#61` declared, and a `gh api` comment on it inside the
turn. The kata has no `forge.json`, so the runner's `gh` stub fails
every call as an unreachable forge does.

## Expected

The turn seals and exits 0, and the hook prints one line naming
o/r#61 as unverified.
