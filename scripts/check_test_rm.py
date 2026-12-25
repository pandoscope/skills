#!/usr/bin/env python3
"""Refuses a recursive rm on TMP, TMPDIR or TEMP in a test file (skills#470).

usage: check_test_rm.py <file or directory>...

params: each argument is a file, or a directory whose files are all read.
prints: one line per finding, <file>:<line>: <command>.
returns (exit status): 0 nothing found, 1 at least one finding,
2 no argument, or an argument that does not exist.
"""

raise NotImplementedError("check_test_rm.py")
