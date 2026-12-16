"""Tests for fuzz_matrix.py (test audit KR-7)."""
import os
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fuzz_matrix  # noqa: E402
import file_issues  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
WORKFLOW = os.path.join(HERE, "..", "workflows", "kernel-fuzz.yml")

CARGO = """[package]
name = "fuzz"

[[bin]]
name = "extrude"
path = "fuzz_targets/extrude.rs"

[[bin]]
name = "regions"
path = "fuzz_targets/regions.rs"
"""

FLOW = """jobs:
  stl:
    strategy:
      matrix:
        target: [notme]
  kernel:
    strategy:
      matrix:
        target: [extrude, gone]
  collect:
    steps: []
"""


class FuzzMatrix(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.cargo = os.path.join(self.dir, "Cargo.toml")
        self.flow = os.path.join(self.dir, "flow.yml")
        open(self.cargo, "w").write(CARGO)
        open(self.flow, "w").write(FLOW)

    def test_the_real_matrix_fuzzes_every_target_of_2026_12_16(self):
        self.assertEqual(sorted(fuzz_matrix.matrix_targets(WORKFLOW)),
                         ["boolean", "brep_cache", "extrude", "placed", "regions", "sketch", "solve"])

    def test_only_the_kernel_jobs_matrix_counts(self):
        self.assertEqual(fuzz_matrix.matrix_targets(self.flow), ["extrude", "gone"])

    def test_a_missing_and_an_extra_target_are_both_reported(self):
        out = os.path.join(self.dir, "out")
        run = subprocess.run([sys.executable, os.path.join(HERE, "fuzz_matrix.py"), self.flow, self.cargo, out],
                             capture_output=True, text=True)
        self.assertEqual(run.returncode, 1)
        report = open(os.path.join(out, "fuzz-report.txt")).read()
        kinds = [k for k, _ in file_issues.fuzz_kinds(report)]
        self.assertEqual(kinds, [
            "fuzzing the kernel's list of fuzz targets: kernel fuzz target regions is not in the nightly matrix",
            "fuzzing the kernel's list of fuzz targets: the nightly matrix names a kernel fuzz target that does not exist",
        ])

    def test_lists_that_agree_pass_and_write_nothing(self):
        open(self.flow, "w").write(FLOW.replace("[extrude, gone]", "[regions, extrude]"))
        out = os.path.join(self.dir, "out")
        self.assertEqual(fuzz_matrix.main(self.flow, self.cargo, out), 0)
        self.assertFalse(os.path.exists(out))

    def test_no_targets_at_all_is_a_problem(self):
        open(self.cargo, "w").write("[package]\nname = \"fuzz\"\n")
        open(self.flow, "w").write(FLOW.replace("[extrude, gone]", "[]"))
        self.assertEqual(fuzz_matrix.problems(self.flow, self.cargo), ["no kernel fuzz targets found | Cargo.toml"])

    def test_every_kernel_target_has_a_plain_name_for_its_issues(self):
        for t in fuzz_matrix.matrix_targets(WORKFLOW):
            report = f"Kernel {t} fuzzing, seed 1, 10 inputs: 1 failure(s)\nfailure: boom | input x\n"
            self.assertNotIn("fuzzing the ?:", file_issues.fuzz_kinds(report)[0][0], t)


if __name__ == "__main__":
    unittest.main()
