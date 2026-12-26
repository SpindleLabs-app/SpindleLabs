"""Splits the accounts database's tests across CI's parallel jobs.

`python3 -u supabase/test/parts.py 1 2` runs the first of two parts; `parts.py 1 1` is the whole suite, the same
tests as `python3 -m unittest discover -s supabase/test`. `--list` prints a part's tests instead of running them.

The tests are whatever unittest discovers in this folder, so a new test file or class runs in some part without
touching CI. A class is never divided (its tests share one PostgreSQL). A file that fails to import is a failing test
of one part, as unittest makes it. .github/scripts/test_accounts_db_parts.py, in the required kernel job, checks that
every test is in exactly one part and that ci.yml runs them all.
"""

import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))

# Seconds each class took on CI: the median of six runs of 24 Dec 2026 (532 tests, 550 to 854 s in all);
# test_design_space's are from one run in a container. A class not listed counts as UNKNOWN. Only the balance depends
# on them: a wrong or missing entry makes one part slower, never skips a test.
SECONDS = {
    "test_admin_dashboard.AdminDashboard": 16,
    "test_database.AccountsDatabase": 11,
    "test_design_space.Breaks": 80,
    "test_design_space.Model": 12,
    "test_design_space.Versions": 12,
    "test_design_versions.DesignVersionsDatabase": 10,
    "test_designs.DesignsDatabase": 13,
    "test_friends.FriendsDatabase": 75,
    "test_library.LibraryDatabase": 19,
    "test_likes.LikesDatabase": 14,
    "test_live.DeliberateBreaks": 32,
    "test_live.PenFights": 29,
    "test_live.Sessions": 14,
    "test_live.Steps": 14,
    "test_live_guards.DeliberateBreaks": 115,
    "test_live_guards.Pieces": 58,
    "test_live_room_shares.DeliberateBreaks": 57,
    "test_live_room_shares.RoomShares": 31,
    "test_moderation.ModerationDatabase": 11,
    "test_preview_password.PreviewPassword": 35,
    "test_print_log.PrintLogDatabase": 12,
    "test_security_1211.LiveKeep": 17,
    "test_security_1211.PreviewPassword": 31,
    "test_shares.SharesDatabase": 20,
}
UNKNOWN = 6
# The most a part may be planned to take: 60% of the job's 15 minutes, since a busy runner is slower than the median.
# Past it, refresh SECONDS from a run's log and add a part (ci.yml's matrix, name and command); don't raise the limit.
BUDGET = 540


def seconds(name):
    return SECONDS.get(name, UNKNOWN)


def tests_in(suite):
    for t in suite:
        if isinstance(t, unittest.TestSuite):
            yield from tests_in(t)
        else:
            yield t


def discover():
    """{class name: its tests}, in unittest's order."""
    found = {}
    for t in tests_in(unittest.TestLoader().discover(HERE)):
        found.setdefault(f"{type(t).__module__}.{type(t).__qualname__}", []).append(t)
    return found


def split(names, of):
    """`names` dealt into `of` lists: the slowest first, each to the part with least so far. Every name goes to
    exactly one, and every job works out the same answer."""
    parts = [[] for _ in range(of)]
    for name in sorted(names, key=lambda n: (-seconds(n), n)):
        min(parts, key=lambda p: sum(map(seconds, p))).append(name)
    return parts


def main(args):
    listing = "--list" in args
    try:
        part, of = (int(a) for a in args if a != "--list")
    except ValueError:
        part, of = 0, 0
    if not 1 <= part <= of:
        print("usage: parts.py [--list] <part> <of>, such as: parts.py 1 2", file=sys.stderr)
        return 2
    found = discover()
    mine = set(split(found, of)[part - 1])
    tests = [t for name, group in found.items() if name in mine for t in group]
    if listing:
        print("\n".join(t.id() for t in tests))
        return 0
    if not tests:
        print(f"part {part} of {of} has no tests", file=sys.stderr)
        return 1
    print(f"part {part} of {of}: {len(tests)} of {sum(map(len, found.values()))} tests", flush=True)
    return 0 if unittest.TextTestRunner(verbosity=2).run(unittest.TestSuite(tests)).wasSuccessful() else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
