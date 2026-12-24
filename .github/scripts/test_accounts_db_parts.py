"""The accounts database's tests split across CI jobs (supabase/test/parts.py): python3 -m unittest discover -s .github/scripts

Here, in the required kernel job, and not beside parts.py: a split that lost tests could lose its own check. Needs no
PostgreSQL: listing the tests only imports them."""

import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from collections import Counter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
FOLDER = os.path.join(ROOT, "supabase", "test")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_ci_mode import jobs  # noqa: E402

# unittest's own list of a folder's tests, worked out without parts.py.
LIST = """
import sys, unittest
def walk(s):
    for t in s:
        if isinstance(t, unittest.TestSuite): walk(t)
        else: print(t.id())
walk(unittest.TestLoader().discover(sys.argv[1]))
"""


def python(*args):
    return subprocess.run([sys.executable, *args], capture_output=True, text=True, timeout=120)


def lines(*args):
    p = python(*args)
    if p.returncode:
        raise AssertionError(p.stderr)
    return p.stdout.split("\n")[:-1]


def ci_parts():
    """(the parts ci.yml's matrix runs, how many its command says there are, the job's block)."""
    block = jobs(os.path.join(ROOT, ".github", "workflows", "ci.yml"))["accounts-db"]
    matrix = [int(n) for n in re.search(r"(?m)^        part: \[(.*)\]$", block).group(1).split(",")]
    of = int(re.search(r"(?m)^        run: python3 -u supabase/test/parts\.py \$\{\{ matrix\.part \}\} (\d+)$", block).group(1))
    return matrix, of, block


class Parts(unittest.TestCase):
    def test_ci_runs_every_test_exactly_once(self):
        matrix, of, block = ci_parts()
        self.assertEqual(matrix, list(range(1, of + 1)))
        self.assertIn(f"    name: accounts database (${{{{ matrix.part }}}}/{of})\n", block)
        every = lines("-c", LIST, FOLDER)
        self.assertGreater(len(every), 500)
        ran = [t for k in matrix for t in lines(os.path.join(FOLDER, "parts.py"), "--list", str(k), str(of))]
        self.assertEqual(Counter(ran), Counter(every))
        self.assertEqual(max(Counter(ran).values()), 1)

    def test_no_part_is_planned_past_its_budget(self):
        _, of, _ = ci_parts()
        plan = "import sys; sys.path.insert(0, sys.argv[1]); import parts; f = parts.discover(); " \
               "print(max(sum(map(parts.seconds, p)) for p in parts.split(f, int(sys.argv[2]))), parts.BUDGET); " \
               "print(*sorted(set(parts.SECONDS) - set(f)))"
        numbers, gone = lines("-c", plan, FOLDER, str(of))
        heaviest, budget = map(int, numbers.split())
        self.assertLessEqual(heaviest, budget, "refresh parts.py's SECONDS from a run's log, then add a part")
        self.assertEqual(gone, "", "parts.py's SECONDS names classes that no longer exist")

    def test_a_failure_or_a_broken_file_fails_exactly_one_part(self):
        ok = "import unittest\nclass {0}(unittest.TestCase):\n    def test_a(self): pass\n    def test_b(self): {1}\n"
        for bad in (ok.format("Bad", "self.fail()"), "import no_such_module\n", None):
            with self.subTest(bad=bad), tempfile.TemporaryDirectory() as d:
                shutil.copy(os.path.join(FOLDER, "parts.py"), d)
                files = {"test_one.py": ok.format("One", "pass"), "test_two.py": ok.format("Two", "pass"), "test_bad.py": bad}
                for name, text in files.items():
                    if text:
                        with open(os.path.join(d, name), "w") as f:
                            f.write(text)
                codes = [python(os.path.join(d, "parts.py"), str(k), "2").returncode for k in (1, 2)]
                self.assertEqual(sorted(codes), [0, 1] if bad else [0, 0])

    def test_a_part_that_would_run_nothing_is_an_error(self):
        script = os.path.join(FOLDER, "parts.py")
        for args in ((), ("0", "2"), ("3", "2"), ("1",), ("x", "2")):
            self.assertEqual(python(script, *args).returncode, 2, args)
        self.assertEqual(python(script, "999", "999").returncode, 1)


if __name__ == "__main__":
    unittest.main()
