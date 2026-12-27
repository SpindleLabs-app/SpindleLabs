"""join_coverage.py: the kernel's coverage parts joined into one report, and refused when anything is missing."""
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(HERE, "join_coverage.py")
TESTS = ["lib a::one", "lib a::two", "lib b::three", "whole golden"]

# Two files, two parts. a.rs: f (lines 1 to 3) and g (line 5); b.rs: h (line 1).
# Part 1 runs f twice (its line 3 never) and nothing else; part 2 runs f once,
# line 3 included, and h. g's line 5 runs in neither.
LCOV = {
    1: "SF:/k/src/a.rs\nFN:1,f\nFN:5,g\nFNDA:2,f\nFNDA:0,g\nFNF:2\nFNH:1\nBRF:0\nBRH:0\n"
       "DA:1,2\nDA:2,2\nDA:3,0\nDA:5,0\nLF:4\nLH:2\nend_of_record\n"
       "SF:/k/src/sub/b.rs\nFN:1,h\nFNDA:0,h\nFNF:1\nFNH:0\nDA:1,0\nLF:1\nLH:0\nend_of_record\n",
    2: "SF:/k/src/a.rs\nFN:1,f\nFN:5,g\nFNDA:1,f\nFNDA:0,g\nFNF:2\nFNH:1\nBRF:0\nBRH:0\n"
       "DA:1,1\nDA:2,0\nDA:3,1\nDA:5,0\nLF:4\nLH:2\nend_of_record\n"
       "SF:/k/src/sub/b.rs\nFN:1,h\nFNDA:4,h\nFNF:1\nFNH:1\nDA:1,4\nLF:1\nLH:1\nend_of_record\n",
}
SPOTS = {
    1: "/k/src/a.rs\tF\t1:1\t2\n/k/src/a.rs\tF\t5:1\t0\n/k/src/a.rs\tR\t1:1-2:9\t2\n/k/src/a.rs\tR\t3:1-3:9\t0\n"
       "/k/src/a.rs\tR\t5:1-5:9\t0\n/k/src/sub/b.rs\tF\t1:1\t0\n/k/src/sub/b.rs\tR\t1:1-1:9\t0\n",
    2: "/k/src/a.rs\tF\t1:1\t1\n/k/src/a.rs\tF\t5:1\t0\n/k/src/a.rs\tR\t1:1-2:9\t1\n/k/src/a.rs\tR\t3:1-3:9\t1\n"
       "/k/src/a.rs\tR\t5:1-5:9\t0\n/k/src/sub/b.rs\tF\t1:1\t4\n/k/src/sub/b.rs\tR\t1:1-1:9\t4\n",
}


class Join(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.dir)
        self.parts, self.out = os.path.join(self.dir, "parts"), os.path.join(self.dir, "out")
        for k in (1, 2):
            self.put(k, "part.txt", f"{k} 2\n")
            self.put(k, "tests-all.txt", "".join(t + "\n" for t in TESTS))
            self.put(k, "tests-ran.txt", "".join(t + "\n" for t in TESTS[k - 1::2]))
            self.put(k, "lcov.info", LCOV[k])
            self.put(k, "spots.tsv", SPOTS[k])
            self.put(k, "coverage.log", f"log {k}\n")

    def put(self, k, name, text):
        os.makedirs(os.path.join(self.parts, f"coverage-{k}"), exist_ok=True)
        with open(os.path.join(self.parts, f"coverage-{k}", name), "w") as f:
            f.write(text)

    def read(self, name):
        with open(os.path.join(self.out, name)) as f:
            return f.read()

    def join(self):
        done = subprocess.run([sys.executable, "-I", SCRIPT, self.parts, "2", self.out], capture_output=True, text=True)
        self.assertEqual(done.stderr, "")
        return done.returncode, done.stdout

    def refused(self, words, detail=""):
        code, said = self.join()
        self.assertEqual(code, 1, said)
        self.assertIn(words, said)
        # The log is public: no test, file or function of the kernel's in it.
        for private in ("a::", "golden", "b::", ".rs", "secret"):
            self.assertNotIn(private, said)
        self.assertIn(detail, self.read("incomplete.txt"))
        self.assertFalse(os.path.exists(os.path.join(self.out, "coverage.txt")))
        self.assertFalse(os.path.exists(os.path.join(self.out, "lcov.info")))
        self.assertEqual(self.read("coverage-2.log"), "log 2\n")

    def test_two_parts_by_hand(self):
        self.assertEqual(self.join(), (0, "joined 2 parts into one report\n"))
        # Line by line: 2+1, 2+0, 0+1, 0+0; b.rs 0+4. Functions: f 2+1, g 0, h 0+4.
        self.assertEqual(self.read("lcov.info"),
                         "SF:/k/src/a.rs\nFN:1,f\nFN:5,g\nFNDA:3,f\nFNDA:0,g\nFNF:2\nFNH:1\n"
                         "DA:1,3\nDA:2,2\nDA:3,1\nDA:5,0\nLF:4\nLH:3\nend_of_record\n"
                         "SF:/k/src/sub/b.rs\nFN:1,h\nFNDA:4,h\nFNF:1\nFNH:1\nDA:1,4\nLF:1\nLH:1\nend_of_record\n")
        rows = [line.split() for line in self.read("coverage.txt").splitlines()]
        # a.rs: 3 regions, 1 missed (g's), 2 functions, 1 missed, 4 lines, 1 missed (3 of 4 = 75%).
        self.assertIn(["a.rs", "3", "1", "66.67%", "2", "1", "50.00%", "4", "1", "75.00%"], rows)
        self.assertIn(["sub/b.rs", "1", "0", "100.00%", "1", "0", "100.00%", "1", "0", "100.00%"], rows)
        self.assertEqual(rows[-1], ["TOTAL", "4", "1", "75.00%", "3", "1", "66.67%", "5", "1", "80.00%"])
        self.assertEqual((self.read("coverage-1.log"), self.read("coverage-2.log")), ("log 1\n", "log 2\n"))
        self.assertFalse(os.path.exists(os.path.join(self.out, "incomplete.txt")))
        self.assertFalse(os.path.exists(os.path.join(self.out, "failed-under-coverage.txt")))

    def test_failed_tests_of_every_part_are_listed(self):
        self.put(1, "failed-under-coverage.txt", "lib b::three\n")
        self.put(2, "failed-under-coverage.txt", "lib a::two\n")
        self.assertEqual(self.join()[0], 0)
        self.assertEqual(self.read("failed-under-coverage.txt"), "lib a::two\nlib b::three\n")

    def test_a_missing_part_is_refused(self):
        shutil.rmtree(os.path.join(self.parts, "coverage-1"))
        self.refused("part 1 of 2 gave no report")

    def test_a_part_cut_off_before_its_report_is_refused(self):
        os.remove(os.path.join(self.parts, "coverage-1", "lcov.info"))
        self.refused("part 1 of 2 gave no report", "lcov.info")

    def test_a_part_that_ran_as_another_is_refused(self):
        self.put(1, "part.txt", "2 2\n")
        self.refused("part 1 of 2 says it is another part")

    def test_a_test_that_ran_nowhere_is_refused(self):
        self.put(1, "tests-ran.txt", "lib a::one\n")
        self.refused("1 test(s) ran in no part", "lib b::three")

    def test_a_test_that_ran_twice_is_refused(self):
        self.put(2, "tests-ran.txt", "lib a::one\nlib a::two\nwhole golden\n")
        self.refused("1 test(s) ran more than once or are not listed", "lib a::one")

    def test_parts_with_different_lists_are_refused(self):
        self.put(2, "tests-all.txt", "".join(t + "\n" for t in TESTS + ["lib c::new"]))
        self.refused("part 2 lists other tests than part 1")

    def test_an_empty_list_is_refused(self):
        for k in (1, 2):
            self.put(k, "tests-all.txt", "")
            self.put(k, "tests-ran.txt", "")
        self.refused("the list of tests is empty")

    def test_empty_counts_are_refused(self):
        for name in ("lcov.info", "spots.tsv"):
            with self.subTest(name):
                self.setUp()
                self.put(2, name, "")
                self.refused("part 2 measured other code than part 1", "/k/src/a.rs")
        self.setUp()
        for k in (1, 2):
            self.put(k, "lcov.info", "")
            self.put(k, "spots.tsv", "")
        self.refused("part 1 names no line")

    def test_parts_of_different_code_are_refused(self):
        # One line, one stretch of code or one function more in part 2 than in part 1.
        for name, old, new in (("lcov.info", "DA:3,1\n", "DA:3,1\nDA:4,1\n"), ("spots.tsv", "3:1-3:9", "3:1-3:8"),
                               ("lcov.info", "FN:5,g\n", "FN:5,g\nFN:6,k\n")):
            with self.subTest(new):
                self.setUp()
                self.put(2, name, {"lcov.info": LCOV, "spots.tsv": SPOTS}[name][2].replace(old, new))
                self.refused("part 2 measured other code than part 1", "/k/src/a.rs")

    def test_a_garbled_file_says_so_without_quoting_it(self):
        self.put(2, "spots.tsv", SPOTS[2].replace("1:1-1:9\t4", "1:1-1:9\tsecret"))
        self.assertEqual(self.join(), (1, "no coverage report: a part's file can't be read\n"))
        self.assertFalse(os.path.exists(os.path.join(self.out, "coverage.txt")))
        self.assertIn("secret", self.read("incomplete.txt"))
        # Counts before any file's name.
        self.put(2, "lcov.info", "DA:1,1\n")
        self.assertEqual(self.join(), (1, "no coverage report: a part's file can't be read\n"))


class Workflow(unittest.TestCase):
    def test_the_jobs_agree_on_the_parts(self):
        with open(os.path.join(HERE, "..", "workflows", "kernel-ci.yml")) as f:
            text = f.read()
        listed = re.findall(r"^        part: \[([0-9, ]+)\]$", text, re.M)
        self.assertEqual(len(listed), 1)
        parts = [int(p) for p in listed[0].split(",")]
        self.assertEqual(parts, list(range(1, len(parts) + 1)))
        self.assertEqual(re.findall(r"^          PARTS: ([0-9]+)$", text, re.M), [str(len(parts))] * 2)


if __name__ == "__main__":
    unittest.main()
