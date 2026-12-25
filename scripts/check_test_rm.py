#!/usr/bin/env python3
"""Refuses a recursive rm on TMP, TMPDIR or TEMP in a test file (skills#470).

The environment sets those names, so a removal that runs before a test
set one of them takes a directory the test did not create.

usage: check_test_rm.py <file or directory>...

params: each argument is a file, or a directory whose files are all read.
prints: one line per finding, <file>:<line>: <command>.
returns (exit status): 0 nothing found, 1 at least one finding,
2 no argument, or an argument that does not exist.
errors: a file that cannot be read raises, naming the file.
"""

from __future__ import annotations

import re
import sys
from collections.abc import Iterator
from pathlib import Path

# DECISION:SCOPE — Every recursive rm is refused, not only the spelling
# `rm -rf`: -r alone removes the same tree. A removal without -r removes
# no directory and passes.
REMOVAL = re.compile(r"(?<![\w.-])rm\s[^;&|]*")
RECURSIVE = re.compile(r"\s(-[A-Za-z]*[rR]|--recursive)")
ENVIRONMENT_NAME = re.compile(r"\$\{?(TMP|TMPDIR|TEMP)(?!\w)")
COMMENT_MARKS = ("#", "//")


def commands(text: str) -> Iterator[tuple[int, str]]:
    """
    Yield (line number, command line) for each line of `text`.

    A line continued by a backslash comes joined to the next, under the
    number of its first line. Comment lines are left out.
    """
    held, first = "", 0
    for number, line in enumerate(text.splitlines(), start=1):
        if not held:
            if line.lstrip().startswith(COMMENT_MARKS):
                continue
            first = number
        held += line
        if held.endswith("\\"):
            held = held[:-1]
            continue
        yield first, held
        held = ""
    if held:
        yield first, held


def findings(path: Path) -> Iterator[str]:
    """Yield `<file>:<line>: <command>` for each refused removal in `path`."""
    text = path.read_text(encoding="utf-8", errors="replace")
    for number, line in commands(text):
        for removal in REMOVAL.findall(line):
            if RECURSIVE.search(removal) and ENVIRONMENT_NAME.search(removal):
                yield f"{path}:{number}: {removal.strip()}"


def files_of(argument: Path) -> list[Path]:
    """Return `argument` if it is a file, else every file below it, sorted."""
    if argument.is_file():
        return [argument]
    return sorted(path for path in argument.rglob("*") if path.is_file())


def main(arguments: list[str]) -> int:
    """Check every argument and return the exit status the module names."""
    if not arguments:
        print("usage: check_test_rm.py <file or directory>...", file=sys.stderr)
        return 2
    missing = [name for name in arguments if not Path(name).exists()]
    for name in missing:
        print(f"check_test_rm.py: no such file or directory: {name}", file=sys.stderr)
    if missing:
        return 2
    found = [
        finding
        for name in arguments
        for path in files_of(Path(name))
        for finding in findings(path)
    ]
    for finding in found:
        print(finding)
    if not found:
        return 0
    print(
        "check_test_rm.py: the environment sets TMP, TMPDIR and TEMP. "
        "Work in $BATS_TEST_TMPDIR, which bats makes and removes itself.",
        file=sys.stderr,
    )
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
