"""Tests for collect-results.sh's golden models part (step 28b):
python3 -m unittest discover -s .github/scripts

The script runs for real, on a scratch clone whose origin is a local bare
repository, with no GH_TOKEN, so file_issues.py only prints what it would
file. A night with a failing model must put its folder in failures/, its
lines in summary.txt and file its kind; a clean night files nothing.
"""

import os
import shutil
import subprocess
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))

FAILING = """Golden models, seed 7: 20 rounds of 6 models (tests/golden), 1 failed
failure: l-bracket: Body 1 (feature-15): volume 48000.048 is not 48000 | first in round 3 (order: gear, l-bracket); replay: FISSION_SEED=7 FISSION_GOLDEN_ROUNDS=20 npm run golden -w @fission/testing
"""


CLEAN_NIGHT = "seed 8, 20 rounds of 6 models; every answer right and the same every round\n"


def git(cwd, *args):
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout


class CollectGolden(unittest.TestCase):
    def collect(self, report, failing, extra=None, jobs=None, mutant_shards=None):
        """Runs collect-results.sh on one golden night (plus `extra`, {path in the incoming folder: text}); returns (stdout, the test-results branch's files)."""
        with tempfile.TemporaryDirectory() as d:
            origin, work, incoming = (os.path.join(d, x) for x in ("origin.git", "work", "in"))
            git(d, "init", "-q", "--bare", origin)
            git(d, "init", "-q", work)
            git(work, "remote", "add", "origin", origin)
            golden = os.path.join(incoming, "golden")
            os.makedirs(golden)
            with open(os.path.join(golden, "report.txt"), "w") as f:
                f.write(report)
            if failing:
                os.makedirs(os.path.join(golden, "seed-golden-7"))
                with open(os.path.join(golden, "seed-golden-7", "golden-report.txt"), "w") as f:
                    f.write(failing)
            for path, text in (extra or {}).items():
                os.makedirs(os.path.dirname(os.path.join(incoming, path)), exist_ok=True)
                with open(os.path.join(incoming, path), "w") as f:
                    f.write(text)
            env = {k: v for k, v in os.environ.items() if k not in ("GH_TOKEN", "GITHUB_STEP_SUMMARY")}
            env.pop("JOBS", None)
            if jobs is not None:
                env["JOBS"] = jobs
            env.pop("MUTANT_SHARDS", None)
            if mutant_shards is not None:
                env["MUTANT_SHARDS"] = mutant_shards
            env.update(IN=incoming, RUN_URL="https://example.invalid/runs/1", COMMIT="abcdef1234567", BRANCH="main",
                       GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@t", GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@t")
            # The workflow copies the scripts out first; so does this.
            for s in ("collect-results.sh", "file_issues.py", "coverage_issue.py", "mutant_rotation.py"):
                shutil.copy(os.path.join(HERE, s), d)
            out = subprocess.run(["bash", os.path.join(d, "collect-results.sh")], cwd=work, env=env, capture_output=True, text=True)
            self.assertEqual(out.returncode, 0, out.stdout + out.stderr)
            check = os.path.join(d, "check")
            git(d, "clone", "-q", "-b", "test-results", origin, check)
            files = {}
            for root, _, names in os.walk(check):
                if ".git" in root.split(os.sep):
                    continue
                for n in names:
                    p = os.path.join(root, n)
                    with open(p) as f:
                        files[os.path.relpath(p, check)] = f.read()
            return out.stdout, files

    def test_a_failing_model_files_an_issue_and_is_kept_with_the_failures(self):
        stdout, files = self.collect("seed 7, 20 rounds of 6 models; 1 FAILED\nl-bracket: 20 rebuilds, FAILED\n", FAILING)
        self.assertEqual(files["failures/seed-golden-7/golden-report.txt"], FAILING)
        self.assertIn("tested commit abcdef1234567 on branch main", files["failures/seed-golden-7/commit.txt"])
        self.assertIn("Latest golden models run", files["summary.txt"])
        self.assertIn("  l-bracket: 20 rebuilds, FAILED", files["summary.txt"])
        self.assertRegex(files["golden/log.txt"], r"^\d{4}-\d\d-\d\d \d\d:\d\d,abcdef1,main,seed 7, 20 rounds of 6 models; 1 FAILED\n$")
        # No GH_TOKEN: file_issues.py says what it would file. "-15" goes with its sign, so "feature#".
        self.assertIn("create  golden model l-bracket: Body # (feature#): volume # is not #", stdout)

    def test_the_mutation_rotation_is_recorded_and_summed_up(self):
        # One rotation job that tested one unit of 3 (the whole kernel 3 units,
        # 90 mutants): 30 caught, 1 missed. A first cycle has nothing to
        # compare with, so no new survivors and no issue.
        unit = "mutants-0/units/0/"
        extra = {"mutants-0/plan.txt": "cycle 1\nunits 3\nmutants 90\nleft 3\nsrc/a.rs#0/1\n",
                 "mutants-0/units-all.txt": "src/a.rs#0/1\nsrc/b.rs#0/1\nsrc/c.rs#0/1\n",
                 "mutants-0/baseline.txt": "0\n", "mutants-0/exit-code.txt": "0\n",
                 unit + "unit.txt": "src/a.rs#0/1\n", unit + "exit-code.txt": "2\n", unit + "cycle.txt": "1\n",
                 unit + "caught.txt": "".join(f"src/a.rs:{i}:1: m{i}\n" for i in range(30)),
                 unit + "missed.txt": "src/a.rs:99:1: survivor\n", unit + "timeout.txt": "", unit + "unviable.txt": ""}
        stdout, files = self.collect("seed 7, 20 rounds of 6 models; all passed\n", None, extra, mutant_shards="4")
        self.assertIn("Mutation testing of the whole kernel, a slice a run", files["summary.txt"])
        self.assertIn("cycle 1: 1 of 3 units tested", files["summary.txt"])
        self.assertIn("at this pace a whole cycle takes about 3 run(s)", files["summary.txt"])
        self.assertEqual(files["mutants/missed.txt"], "src/a.rs:99:1: survivor\n")
        self.assertIn(",abcdef1,main,1,1,1,31,30,1,0,0,0,https://example.invalid/runs/1", files["mutants/rotation-log.csv"])
        self.assertNotIn("new survivor", stdout)
        self.assertNotIn("whole-kernel mutants", stdout)

    def test_a_branch_with_no_rounds_says_so_instead_of_zero_hours(self):
        # Test audit 2026-12-04 AE-7: with no round in log.csv the summary opened with "hours of testing: 0.0" and
        # "last problem found: none yet", read as a night that found nothing.
        _, files = self.collect(CLEAN_NIGHT, None)
        self.assertIn("SpindleLabs nightly results (updated ", files["summary.txt"])
        self.assertIn("No random-testing rounds are recorded on this branch", files["summary.txt"])
        self.assertNotIn("hours of testing", files["summary.txt"])
        self.assertNotIn("none yet", files["summary.txt"])
        self.assertIn("Latest golden models run", files["summary.txt"], "the sections after it still follow")

    def test_a_clean_night_files_nothing(self):
        stdout, files = self.collect("seed 8, 20 rounds of 6 models; every answer right and the same every round\n", None)
        self.assertNotIn("create", stdout)
        self.assertFalse(any(p.startswith("failures/") for p in files))
        self.assertIn("every answer right", files["golden/latest.txt"])



CLEAN = "seed 8, 20 rounds of 6 models; every answer right and the same every round\n"


class CollectTsMutants(unittest.TestCase):
    collect = CollectGolden.collect

    def test_a_run_with_ts_mutants_reports_every_target(self):
        _, files = self.collect(CLEAN, None, {"ts-mutants-design/design.txt": "design: 3 survivors, all explained: true\n"})
        latest = files["ts-mutants/latest.txt"]
        self.assertIn("design: 3 survivors, all explained: true", latest)
        self.assertIn("core: no report (the job stopped before the check)", latest)
        self.assertIn("Latest TypeScript mutation run", files["summary.txt"])

    def test_a_run_by_hand_without_them_leaves_the_last_report_alone(self):
        # No ts-mutants-* artifacts (a dispatch that didn't ask): no "no report" lines for all seven.
        _, files = self.collect(CLEAN, None)
        self.assertNotIn("ts-mutants/latest.txt", files)
        self.assertNotIn("TypeScript mutation", files["summary.txt"])

class CollectPlants(unittest.TestCase):
    collect = CollectGolden.collect

    def test_the_weekly_plants_run_lists_its_problems_and_totals(self):
        # Test audit E-2: the problem lines and each share's total, never the
        # caught ones; a share that left no verdicts says so.
        _, files = self.collect(CLEAN, None, {
            "plants-0/plants.txt": "caught         a\nMISSED         b\n2 plants run, 1 problems\n",
            "plants-1/plants.txt": ""})
        latest = files["plants/latest.txt"]
        self.assertIn("MISSED         b", latest)
        self.assertIn("2 plants run, 1 problems", latest)
        self.assertNotIn("caught", latest)
        self.assertIn("plants-1: no verdicts (the job stopped before the end)", latest)
        self.assertIn("Latest run of every planted kernel bug", files["summary.txt"])

    def test_a_night_without_it_keeps_the_last_one(self):
        _, files = self.collect(CLEAN, None)
        self.assertNotIn("plants/latest.txt", files)


class CollectChecks(unittest.TestCase):
    """Failures without a failure folder are filed too (test-the-tests
    hunt, 2026-10-28: on main's scripts each of these printed nothing)."""
    collect = CollectGolden.collect

    def test_a_journey_fail_files_an_issue(self):
        stdout, _ = self.collect(CLEAN, None, {"journeys/report.txt": "FAIL sketch a box: 6 clicks, limit 4\n"})
        self.assertIn("create  check journeys: sketch a box: # clicks, limit #", stdout)

    def test_an_unexplained_ts_mutant_files_an_issue(self):
        stdout, _ = self.collect(CLEAN, None, {"ts-mutants-core/core.txt": "UNEXPLAINED survivor at src/a.ts:3: BooleanLiteral\n"})
        self.assertIn("create  check TypeScript mutants: survivors no test kills in src/a.ts", stdout)

    def test_a_red_job_without_a_folder_files_an_issue(self):
        stdout, _ = self.collect(CLEAN, None, jobs='{"golden": {"result": "failure"}, "monkey": {"result": "success"}}')
        self.assertIn("create  check the golden job failed with nothing more specific reported", stdout)
        self.assertNotIn("monkey job", stdout)

    def test_a_clean_run_with_green_jobs_files_nothing(self):
        stdout, _ = self.collect(CLEAN, None, {"journeys/report.txt": "PASS a: 3 clicks\n"}, jobs='{"golden": {"result": "success"}}')
        self.assertNotIn("create", stdout)


class CollectNewFailures(unittest.TestCase):
    """35f1d: the summary's first line counts the kinds of problem no earlier run found, the line public Combine's
    clean streak is counted from (35f5). Three runs on one test-results branch: a model failing (new), the same
    failure again (not new), then a clean night (none)."""

    def test_only_kinds_never_found_before_count_as_new(self):
        with tempfile.TemporaryDirectory() as d:
            origin = os.path.join(d, "origin.git")
            git(d, "init", "-q", "--bare", origin)
            for s in ("collect-results.sh", "file_issues.py"):
                shutil.copy(os.path.join(HERE, s), d)

            def night(n, failing):
                work, incoming = os.path.join(d, f"work{n}"), os.path.join(d, f"in{n}")
                git(d, "init", "-q", work)
                git(work, "remote", "add", "origin", origin)
                golden = os.path.join(incoming, "golden")
                os.makedirs(golden)
                with open(os.path.join(golden, "report.txt"), "w") as f:
                    f.write(CLEAN if not failing else "seed 7, 20 rounds of 6 models; 1 FAILED\n")
                if failing:
                    os.makedirs(os.path.join(golden, "seed-golden-7"))
                    with open(os.path.join(golden, "seed-golden-7", "golden-report.txt"), "w") as f:
                        f.write(FAILING)
                env = {k: v for k, v in os.environ.items() if k not in ("GH_TOKEN", "GITHUB_STEP_SUMMARY", "JOBS")}
                env.update(IN=incoming, RUN_URL=f"https://example.invalid/runs/{n}", COMMIT="abcdef1234567", BRANCH="main",
                           GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@t", GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@t")
                out = subprocess.run(["bash", os.path.join(d, "collect-results.sh")], cwd=work, env=env, capture_output=True, text=True)
                self.assertEqual(out.returncode, 0, out.stdout + out.stderr)
                check = os.path.join(d, f"check{n}")
                git(d, "clone", "-q", "-b", "test-results", origin, check)
                read = lambda name: open(os.path.join(check, name)).read()
                return read("summary.txt"), read("new-failures.csv"), read("kinds-seen.txt")

            summary, csv, seen = night(1, True)
            kind = "golden model l-bracket: Body # (feature#): volume # is not #"
            self.assertTrue(summary.startswith("New failures this run (kinds of problem no earlier run found): 1\n  - " + kind + "\n"), summary[:300])
            self.assertEqual(seen, kind + "\n")
            summary, csv, seen = night(2, True)
            self.assertTrue(summary.startswith("New failures this run (kinds of problem no earlier run found): 0\nnew-failures.csv"), summary[:300])
            self.assertEqual(seen, kind + "\n")
            summary, csv, seen = night(3, False)
            self.assertTrue(summary.startswith("New failures this run (kinds of problem no earlier run found): 0\n"), summary[:300])
            # One line per run, the count in the second column; the kind found once stays seen.
            self.assertEqual([line.split(",")[1] for line in csv.splitlines()[1:]], ["1", "0", "0"])
            self.assertEqual(csv.splitlines()[0], "finished,new,run,commit,branch")
            self.assertEqual(seen, kind + "\n")
            # The summary's other sections are still there under the line.
            self.assertIn("Latest golden models run", summary)


if __name__ == "__main__":
    unittest.main()
