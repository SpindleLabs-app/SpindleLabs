"""kernel_ci.sh filter lets only the kernel ci scripts' public lines through:
python3 -m unittest discover -s .github/scripts

kernel-ci.yml runs the private kernel's checks on this public repo's
runners, whose logs anyone can read, so every line of their output passes
through this filter first. Hand-worked cases: each allowed form, and lines a
leak would look like (a panic naming a source file, a mutant quoting a
source line, a RESULT line with something extra after it)."""

import os
import re
import shutil
import subprocess
import tempfile
import unittest

SCRIPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "kernel_ci.sh")


def filtered(text):
    return subprocess.run(["bash", SCRIPT, "filter"], input=text, capture_output=True, text=True, check=True).stdout


class Filter(unittest.TestCase):
    def test_public_lines_pass(self):
        lines = "RESULT clippy PASS 12\nRESULT boolean-facts FAIL 340\nRESULT mutants-shard-3 PASS 900\ncount 41\ncount error\nshards [0,1]\nshards []\nmissed 0\n"
        # Which crates the mutants plan found changed lines in (test audit E-3): fixed names only.
        lines += "crates none\ncrates kernel\ncrates slice,fea\ncrates kernel,slice,fea\ncrates kernel,iga\n"
        self.assertEqual(filtered(lines), lines)

    def test_leaks_are_dropped(self):
        leaks = [
            "thread 'main' panicked at src/widget/gear.rs:812:9",
            "src/widget/cog.rs:40:5: replace + with - in Cog::from_teeth",
            "RESULT clippy PASS 12 fn spin_gear(g: Gear)",
            "RESULT Clippy PASS 12",
            "result clippy PASS 12",
            "count 4 mutants in fn x",
            "shards [0,1] ok",
            "missed 1: src/x.rs",
            "crates kernel,src/x.rs",
            "crates widgets",
            "crates ",
            "",
        ]
        self.assertEqual(filtered("\n".join(leaks) + "\n"), "")

    def test_mixed_keeps_only_the_safe_lines_in_order(self):
        text = "RESULT tests FAIL 30\ntest boolean::facts::corner ... FAILED\nRESULT all FAIL 31\n"
        self.assertEqual(filtered(text), "RESULT tests FAIL 30\nRESULT all FAIL 31\n")


class Run(unittest.TestCase):
    """kernel_ci.sh run: the command's output only in its log, one RESULT line in public, its exit code kept."""

    def run_it(self, *command):
        d = tempfile.mkdtemp()
        out = subprocess.run(["bash", SCRIPT, "run", "rounds", d, *command], capture_output=True, text=True)
        with open(os.path.join(d, "rounds.log")) as f:
            return out, f.read()

    def test_a_pass_prints_one_line_and_logs_the_rest(self):
        out, log = self.run_it("bash", "-c", "echo 'panicked at src/widget/gear.rs:812:9'; echo seed 42 >&2")
        self.assertRegex(out.stdout, r"^RESULT rounds PASS [0-9]+\n$")
        self.assertEqual((out.stderr, out.returncode), ("", 0))
        self.assertEqual(log, "panicked at src/widget/gear.rs:812:9\nseed 42\n")

    def test_a_failure_keeps_its_exit_code(self):
        out, log = self.run_it("bash", "-c", "echo leak >&2; exit 3")
        self.assertRegex(out.stdout, r"^RESULT rounds FAIL [0-9]+\n$")
        self.assertEqual((out.stderr, out.returncode, log), ("", 3, "leak\n"))

    def test_the_command_never_sees_a_key(self):
        # Kernel code runs here, and anything in its environment is readable by
        # it (and by a compromised dependency it builds): none of the keys, nor
        # the run's own tokens, reach the command, while other variables do.
        keys = ["KERNEL_READ", "RESULTS_WRITE", "GH_TOKEN", "GITHUB_TOKEN", "CODE_TOKEN", "APP_PR", "APP_DISPATCH", "MERGE_QUEUE_TOKEN"]
        env = dict(os.environ, KEEP="kept", **{k: "SECRET-" + k for k in keys})
        d = tempfile.mkdtemp()
        command = "echo KEEP=${KEEP:-none}; " + "; ".join(f"echo {k}=${{{k}:-none}}" for k in keys)
        out = subprocess.run(["bash", SCRIPT, "run", "rounds", d, "bash", "-c", command], capture_output=True, text=True, env=env)
        with open(os.path.join(d, "rounds.log")) as f:
            log = f.read()
        self.assertEqual(log.split("\n")[0], "KEEP=kept")
        self.assertEqual(log.count("=none"), len(keys), log)
        self.assertNotIn("SECRET-", log + out.stdout + out.stderr)

    def test_the_command_cannot_write_the_jobs_files(self):
        # Test audit CI-5: the step summary is shown on the public run page, and
        # GITHUB_OUTPUT/ENV/PATH/STATE change later steps (the seal step among
        # them). Kernel code started by run or bare finds none of them set, so a
        # tool that appends to one fails instead of publishing; the files stay
        # empty. Hand-worked: each of the five files gets one line appended, so
        # unprotected each would hold exactly that line.
        files = ["GITHUB_STEP_SUMMARY", "GITHUB_OUTPUT", "GITHUB_ENV", "GITHUB_PATH", "GITHUB_STATE"]
        for how in ("run", "bare"):
            with self.subTest(how=how):
                d = tempfile.mkdtemp()
                env = dict(os.environ, **{k: os.path.join(d, k) for k in files})
                for k in files:
                    open(env[k], "w").close()
                command = "; ".join(f'echo "kernel source line" >> "${k}"' for k in files)
                args = ["run", "leak", os.path.join(d, "logs")] if how == "run" else ["bare"]
                out = subprocess.run(["bash", SCRIPT, *args, "bash", "-uc", command], capture_output=True, text=True, env=env)
                self.assertNotEqual(out.returncode, 0)
                for k in files:
                    with open(env[k]) as f:
                        self.assertEqual(f.read(), "", k)

    def test_the_check_of_the_files_can_fail(self):
        # The same command run without kernel_ci.sh does write all five: the
        # test above is not passing because the writes never happen.
        files = ["GITHUB_STEP_SUMMARY", "GITHUB_OUTPUT", "GITHUB_ENV", "GITHUB_PATH", "GITHUB_STATE"]
        d = tempfile.mkdtemp()
        env = dict(os.environ, **{k: os.path.join(d, k) for k in files})
        command = "; ".join(f'echo "kernel source line" >> "${k}"' for k in files)
        subprocess.run(["bash", "-uc", command], check=True, env=env)
        for k in files:
            with open(env[k]) as f:
                self.assertEqual(f.read(), "kernel source line\n", k)

    def test_bare_keeps_output_and_exit_code_and_hides_keys(self):
        env = dict(os.environ, KEEP="kept", KERNEL_READ="SECRET-K", GITHUB_TOKEN="SECRET-T")
        out = subprocess.run(["bash", SCRIPT, "bare", "bash", "-c", "echo RESULT x PASS 1; echo ${KEEP:-none} ${KERNEL_READ:-none} ${GITHUB_TOKEN:-none}; exit 4"],
                             capture_output=True, text=True, env=env)
        self.assertEqual((out.stdout, out.returncode), ("RESULT x PASS 1\nkept none none\n", 4))

    def test_quiet_lets_only_the_filing_tokens_through(self):
        # The collect jobs' own scripts file the night's issues with gh (GH_TOKEN, into GH_REPO) and look up the
        # kernel's closing dates (CODE_TOKEN): those two reach the command. Every other key, and the job's files,
        # stay out as under run; the output stays in the log. Under run the filing had no token, so nothing was
        # filed in kernel-results from 13 Nov to 15 Dec 2026.
        keys = ["KERNEL_READ", "RESULTS_WRITE", "GH_TOKEN", "GITHUB_TOKEN", "CODE_TOKEN", "APP_PR", "APP_DISPATCH", "MERGE_QUEUE_TOKEN"]
        files = ["GITHUB_STEP_SUMMARY", "GITHUB_OUTPUT", "GITHUB_ENV", "GITHUB_PATH", "GITHUB_STATE"]
        d = tempfile.mkdtemp()
        env = dict(os.environ, GH_REPO="SpindleLabs-app/kernel-results", **{k: "SECRET-" + k for k in keys},
                   **{k: os.path.join(d, k) for k in files})
        command = "; ".join(f"echo {k}=${{{k}:-none}}" for k in ["GH_REPO", *keys, *files]) + "; exit 5"
        out = subprocess.run(["bash", SCRIPT, "quiet", "collect", os.path.join(d, "logs"), "bash", "-c", command],
                             capture_output=True, text=True, env=env)
        self.assertRegex(out.stdout, r"^RESULT collect FAIL [0-9]+\n$")
        self.assertEqual((out.stderr, out.returncode), ("", 5))
        with open(os.path.join(d, "logs", "collect.log")) as f:
            log = f.read()
        want = ["GH_REPO=SpindleLabs-app/kernel-results"]
        want += [f"{k}=SECRET-{k}" if k in ("GH_TOKEN", "CODE_TOKEN") else f"{k}=none" for k in keys]
        want += [f"{k}=none" for k in files]
        self.assertEqual(log.split("\n")[:-1], want)

    def test_filing_gets_its_token_through_quiet_and_not_through_run(self):
        # The real filer, end to end: file_issues.py with GH_REPO and GH_TOKEN set in the step, as the collect jobs
        # set them, and a fake gh that records the token it was given. Through run it stops with "No token" (exit 3,
        # the 13 Nov to 15 Dec bug); through quiet it reaches gh with the step's token.
        here = os.path.dirname(os.path.abspath(__file__))
        d = tempfile.mkdtemp()
        bin_dir = os.path.join(d, "bin")
        os.makedirs(bin_dir)
        with open(os.path.join(bin_dir, "gh"), "w") as f:
            f.write('#!/bin/sh\necho "$GH_TOKEN" >>"$GH_SEEN"\necho "[]"\n')
        os.chmod(os.path.join(bin_dir, "gh"), 0o755)
        found = os.path.join(d, "in", "endless-a-0", "seed-7")
        os.makedirs(found)
        with open(os.path.join(found, "report.txt"), "w") as f:
            f.write("Failures: 1\n  seed 0x7: step 3 (Mirror { target: 1 }): a wall face's area became NaN (minimal chain: 3 ops)\n")
        results = {}
        for how in ("run", "quiet"):
            seen = os.path.join(d, how + ".seen")
            env = dict(os.environ, PATH=bin_dir + os.pathsep + os.environ["PATH"], GH_TOKEN="SECRET-results",
                       GH_REPO="SpindleLabs-app/kernel-results", GH_SEEN=seen, RUN_URL="https://example.invalid/runs/1",
                       COMMIT="abc1234", BRANCH="main")
            env.pop("CODE_TOKEN", None)
            env.pop("JOBS", None)
            out = subprocess.run(["bash", SCRIPT, how, "collect", os.path.join(d, how), "python3",
                                  os.path.join(here, "file_issues.py"), os.path.join(d, "in")],
                                 capture_output=True, text=True, env=env)
            with open(os.path.join(d, how, "collect.log")) as f:
                log = f.read()
            tokens = []
            if os.path.exists(seen):
                with open(seen) as f:
                    tokens = f.read().split()
            results[how] = (out.returncode, "No token to file issues" in log, bool(tokens), set(tokens) <= {"SECRET-results"})
            self.assertNotIn("SECRET-", out.stdout + out.stderr)
        self.assertEqual(results["run"], (3, True, False, True))
        self.assertEqual(results["quiet"][1:], (False, True, True), results)

    def test_the_line_passes_the_filter(self):
        out, _ = self.run_it("true")
        self.assertEqual(filtered(out.stdout), out.stdout)


class QuietOnlyForCollect(unittest.TestCase):
    """kernel_ci.sh quiet lets gh's token through, so it may start only the collect jobs' own scripts (which run no
    kernel code), and those scripts must go through quiet: under run they had no token and nothing was filed in
    kernel-results from 13 Nov to 15 Dec 2026."""
    WORKFLOWS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "workflows")
    COLLECT = ("collect-results.sh", "collect-fuzz.sh")
    USE = re.compile(r'kernel_ci\.sh"?\s+(run|quiet|bare)\b([^\n]*)')

    def problems(self, name, text):
        out = []
        for how, rest in self.USE.findall(text):
            collect = any(f"/{c}" in rest for c in self.COLLECT)
            if how == "quiet" and not collect:
                out.append(f"{name}: quiet starts something other than a collect script:{rest}")
            if how != "quiet" and collect:
                out.append(f"{name}: a collect script runs through {how}, which keeps gh's token from it")
        return out

    def test_every_workflow(self):
        found, collects = [], 0
        for name in sorted(os.listdir(self.WORKFLOWS)):
            with open(os.path.join(self.WORKFLOWS, name)) as f:
                text = f.read()
            found += self.problems(name, text)
            collects += sum(1 for how, rest in self.USE.findall(text) if how == "quiet")
        self.assertEqual(found, [])
        self.assertEqual(collects, 2, "kernel-nightly.yml and kernel-fuzz.yml each file through quiet")

    def test_the_check_catches_each_break(self):
        line = '          cd "$r" && "$GITHUB_WORKSPACE/.github/scripts/kernel_ci.sh" {how} collect "$RUNNER_TEMP/logs" bash "$RUNNER_TEMP/{script}"\n'
        self.assertEqual(self.problems("w", line.format(how="quiet", script="collect-results.sh")), [])
        self.assertEqual(self.problems("w", line.format(how="quiet", script="collect-fuzz.sh")), [])
        self.assertEqual(self.problems("w", line.format(how="run", script="collect-results.sh")),
                         ["w: a collect script runs through run, which keeps gh's token from it"])
        self.assertEqual(self.problems("w", line.format(how="bare", script="collect-fuzz.sh")),
                         ["w: a collect script runs through bare, which keeps gh's token from it"])
        kernel = '          .github/scripts/kernel_ci.sh quiet rounds "$RUNNER_TEMP/out" k/kernel/scripts/run-until.sh "$DEADLINE"\n'
        self.assertEqual(len(self.problems("w", kernel)), 1)
        self.assertEqual(self.problems("w", kernel.replace(" quiet ", " run ")), [])


class ResultsClone(unittest.TestCase):
    """kernel_ci.sh results-clone: the collect jobs take only test-results' tip, without the old failure folders (the
    full 27 GB clone timed the fuzz collect out on 16 Dec 2026, so nothing was filed). Run for real on a local origin:
    the old folders must survive every collect (a sparse clone that deleted them would wipe the night's history), the
    new ones must land, and the old ones are never fetched."""

    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.tmp, True)
        src = os.path.join(self.tmp, "src")
        self.origin = os.path.join(self.tmp, "origin.git")
        git("init", "-q", "-b", "main", src)
        with open(os.path.join(src, "readme.txt"), "w") as f:
            f.write("main\n")
        git("add", "-A", cwd=src)
        git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "main", cwd=src)
        git("switch", "-qc", "test-results", cwd=src)
        self.old = {"failures/seed-1/report.txt": "old round\n", "fuzz/failures/seed-9/fuzz-report.txt": "old fuzz\n",
                    "log.csv": "finished,seed\n", "fuzz/log.csv": "target,seed,cases,failures,seconds,run,commit,branch\n",
                    "markers/latest.txt": "kept\n"}
        for path, text in self.old.items():
            os.makedirs(os.path.dirname(os.path.join(src, path)) or src, exist_ok=True)
            with open(os.path.join(src, path), "w") as f:
                f.write(text)
        git("add", "-A", cwd=src)
        git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "results", cwd=src)
        git("clone", "-q", "--bare", src, self.origin)
        # Served over file:// so --depth and --filter are honoured as on GitHub.
        git("config", "uploadpack.allowFilter", "true", cwd=self.origin)

    def clone(self):
        work = os.path.join(self.tmp, "work")
        out = subprocess.run(["bash", SCRIPT, "results-clone", work], capture_output=True, text=True,
                             env=dict(os.environ, RESULTS_REPO="file://" + self.origin))
        self.assertEqual((out.returncode, out.stdout, out.stderr), (0, "", ""))
        return work

    def files(self, branch="test-results"):
        names = git("ls-tree", "-r", "--name-only", branch, cwd=self.origin).split()
        return {n: git("show", f"{branch}:{n}", cwd=self.origin) for n in names}

    def test_the_tip_without_old_failures(self):
        work = self.clone()
        shown = sorted(os.path.relpath(os.path.join(r, n), work) for r, _, ns in os.walk(work) if ".git" not in r.split(os.sep) for n in ns)
        self.assertEqual(shown, ["fuzz/log.csv", "log.csv", "markers/latest.txt", "readme.txt"])
        self.assertEqual(git("rev-parse", "--is-shallow-repository", cwd=work).strip(), "true")

    def run_collect(self, script, incoming, extra_scripts):
        work = self.clone()
        for name in (script, *extra_scripts):
            shutil.copy(os.path.join(os.path.dirname(SCRIPT), name), self.tmp)
        env = {k: v for k, v in os.environ.items() if k not in ("GH_TOKEN", "GH_REPO", "GITHUB_STEP_SUMMARY", "JOBS", "MUTANT_SHARDS", "CODE_REPO")}
        env.update(IN=incoming, RUN_URL="https://example.invalid/runs/1", COMMIT="abcdef1234567", BRANCH="main",
                   GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@t", GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@t", CHROME="/nonexistent")
        out = subprocess.run(["bash", os.path.join(self.tmp, script)], cwd=work, env=env, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout + out.stderr)
        return self.files()

    def test_random_testing_adds_a_round_and_keeps_the_old_ones(self):
        incoming = os.path.join(self.tmp, "in")
        seed = os.path.join(incoming, "endless-a-0", "seed-2")
        os.makedirs(seed)
        with open(os.path.join(seed, "report.txt"), "w") as f:
            f.write("Failures: 1\n  seed 0x2: step 3 (Mirror { target: 1 }): a wall face's area became NaN (minimal chain: 3 ops)\n")
        with open(os.path.join(incoming, "endless-a-0", "log.csv"), "w") as f:
            f.write("finished,seed\n2026-12-16,2,2000,FAIL\n")
        files = self.run_collect("collect-results.sh", incoming, ("file_issues.py", "coverage_issue.py", "mutant_rotation.py", "dump_pictures.sh"))
        self.assertEqual(files["failures/seed-1/report.txt"], "old round")
        self.assertEqual(files["fuzz/failures/seed-9/fuzz-report.txt"], "old fuzz")
        self.assertIn("wall face's area became NaN", files["failures/seed-2/report.txt"])
        self.assertIn("tested commit abcdef1234567", files["failures/seed-2/commit.txt"])

    def test_fuzzing_adds_a_round_and_keeps_the_old_ones(self):
        incoming = os.path.join(self.tmp, "in")
        seed = os.path.join(incoming, "fuzz-kernel-boolean", "seed-5")
        os.makedirs(seed)
        with open(os.path.join(seed, "fuzz-report.txt"), "w") as f:
            f.write("Kernel boolean fuzzing, seed 5, 10 inputs: 1 failure(s)\nfailure: kernel produced an invalid body | input input-1 (3 bytes)\n")
        with open(os.path.join(incoming, "fuzz-kernel-boolean", "log.csv"), "w") as f:
            f.write("target,seed,cases,failures,seconds\nboolean,5,10,1,60\n")
        files = self.run_collect("collect-fuzz.sh", incoming, ("file_issues.py", "sim_numbers.py", "dump_pictures.sh"))
        self.assertEqual(files["failures/seed-1/report.txt"], "old round")
        self.assertEqual(files["fuzz/failures/seed-9/fuzz-report.txt"], "old fuzz")
        self.assertIn("invalid body", files["fuzz/failures/seed-5/fuzz-report.txt"])
        self.assertIn("boolean,5,10,1,60", files["fuzz/log.csv"])

    def test_the_collect_scripts_run_with_pythons_own_modules(self):
        # Python's own is used, and the night is still collected.
        ran = os.path.join(self.tmp, "ran")
        with open(os.path.join(self.tmp, "json.py"), "w") as f:
            f.write(f"open({ran!r}, 'a').write('x')\nraise SystemExit(3)\n")
        probe = subprocess.run(["python3", os.path.join(self.tmp, "json.py")])
        self.assertEqual((probe.returncode, os.path.exists(ran)), (3, True))
        os.remove(ran)
        incoming = os.path.join(self.tmp, "in")
        os.makedirs(os.path.join(incoming, "endless-a-0"))
        with open(os.path.join(incoming, "endless-a-0", "markers.txt"), "w") as f:
            f.write("union.disjoint 3\n")
        os.makedirs(os.path.join(incoming, "fuzz-timeline"))
        with open(os.path.join(incoming, "fuzz-timeline", "numbers.jsonl"), "w") as f:
            f.write("{}\n")
        with open(os.path.join(incoming, "fuzz-timeline", "log.csv"), "w") as f:
            f.write("target,seed,cases,failures,seconds\ntimeline,5,10,0,60\n")
        files = self.run_collect("collect-results.sh", incoming, ("file_issues.py", "coverage_issue.py", "mutant_rotation.py", "dump_pictures.sh"))
        self.assertIn("union.disjoint 3", files["markers/latest.txt"])
        shutil.rmtree(os.path.join(self.tmp, "work"))
        files = self.run_collect("collect-fuzz.sh", incoming, ("file_issues.py", "sim_numbers.py", "dump_pictures.sh"))
        self.assertIn("timeline,5,10,0,60", files["fuzz/log.csv"])
        self.assertFalse(os.path.exists(ran))

    def test_every_python_of_the_keyed_scripts_is_isolated(self):
        # -I: only Python's own modules, none from the script's folder or the current one (the scripts import no others).
        for name, count in (("kernel_ci.sh", 4), ("collect-fuzz.sh", 3), ("collect-results.sh", 5)):
            with open(os.path.join(os.path.dirname(SCRIPT), name)) as f:
                calls = re.findall(r"\bpython3 +(\S+)", "\n".join(line for line in f.read().split("\n") if not line.lstrip().startswith("#")))
            self.assertEqual(calls, ["-I"] * count, name)

    def test_every_collect_clones_this_way(self):
        # Both collect steps clone through results-clone, and no workflow clones the whole of kernel-results.
        workflows = os.path.join(os.path.dirname(SCRIPT), "..", "workflows")
        uses = 0
        for name in sorted(os.listdir(workflows)):
            with open(os.path.join(workflows, name)) as f:
                text = f.read()
            uses += text.count("kernel_ci.sh results-clone")
            self.assertNotRegex(text, r"git clone[^\n]*kernel-results\.git", name)
        self.assertEqual(uses, 2)


class Describe(unittest.TestCase):
    """kernel_ci.sh describe: the kernel commit's status text. It once printed the failing list twice
    ("Failed: tests,clippytests,clippy") from ${failing:+...}${failing:-...}."""

    def describe(self, results, outcome="failure"):
        with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False) as f:
            f.write(results)
        return subprocess.run(["bash", SCRIPT, "describe", f.name, outcome], capture_output=True, text=True, check=True).stdout

    def test_failing_checks_are_named_once(self):
        # Worked by hand: tests and boolean-facts failed, "all" is the summary line, not a check.
        text = "RESULT clippy PASS 3\nRESULT tests FAIL 40\nRESULT boolean-facts FAIL 9\nRESULT all FAIL 52\n"
        self.assertEqual(self.describe(text), "Failed: tests,boolean-facts\n")

    def test_at_most_five_are_named(self):
        text = "".join(f"RESULT c{i} FAIL 1\n" for i in range(7))
        self.assertEqual(self.describe(text), "Failed: c0,c1,c2,c3,c4\n")

    def test_no_failing_check_gives_the_outcome(self):
        self.assertEqual(self.describe("RESULT clippy PASS 3\nRESULT all PASS 3\n", "success"), "success\n")
        # A step that died before any RESULT line (no file at all) still says what happened.
        self.assertEqual(subprocess.run(["bash", SCRIPT, "describe", "/nonexistent", "cancelled"], capture_output=True, text=True).stdout, "cancelled\n")

    def test_the_old_expression_repeats_the_list(self):
        old = subprocess.run(["bash", "-c", 'failing=tests,clippy; OUTCOME=failure; echo "${failing:+Failed: $failing}${failing:-$OUTCOME}"'],
                             capture_output=True, text=True).stdout
        self.assertEqual(old, "Failed: tests,clippytests,clippy\n")




class Save(unittest.TestCase):
    """kernel_ci.sh save against a local bare repo standing in for
    kernel-results (RESULTS_REPO)."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        t = self.tmp.name
        self.remote = os.path.join(t, "results.git")
        subprocess.run(["git", "init", "-q", "--bare", "-b", "main", self.remote], check=True)
        seed = os.path.join(t, "seed")
        subprocess.run(["git", "clone", "-q", self.remote, seed], check=True, capture_output=True)
        open(os.path.join(seed, "README"), "w").close()
        git = ["git", "-C", seed, "-c", "user.name=t", "-c", "user.email=t@t"]
        subprocess.run(git + ["add", "README"], check=True)
        subprocess.run(git + ["commit", "-qm", "seed"], check=True)
        subprocess.run(git + ["push", "-q", "origin", "HEAD:main"], check=True, capture_output=True)
        self.logs = os.path.join(t, "logs")
        os.makedirs(os.path.join(self.logs, "release"))
        with open(os.path.join(self.logs, "tests.log"), "w") as f:
            f.write("all passed\n")

    def save(self):
        env = dict(os.environ, RESULTS_REPO=self.remote, RESULTS_PATH="ci/pr-3/abc/1-1", LABEL="pr-3", HEAD_SHA="abc", SAVE_WAIT_SCALE="0")
        return subprocess.run(["bash", SCRIPT, "save", "checks", self.logs], capture_output=True, text=True, env=env)

    def saved(self):
        return subprocess.run(["git", "-C", self.remote, "ls-tree", "-r", "--name-only", "main"], capture_output=True, text=True, check=True).stdout.split()

    def test_fetch_gives_back_a_saved_folder_and_refuses_a_missing_one(self):
        self.assertEqual(self.save().returncode, 0)
        env = dict(os.environ, RESULTS_REPO=self.remote)
        out = os.path.join(self.tmp.name, "got")
        ok = subprocess.run(["bash", SCRIPT, "fetch", "ci/pr-3/abc/1-1/checks", out], capture_output=True, text=True, env=env)
        self.assertEqual((ok.returncode, ok.stdout), (0, ""))
        with open(os.path.join(out, "tests.log")) as f:
            self.assertEqual(f.read(), "all passed\n")
        bad = subprocess.run(["bash", SCRIPT, "fetch", "ci/none", os.path.join(self.tmp.name, "x")], capture_output=True, text=True, env=env)
        self.assertNotEqual(bad.returncode, 0)
        evil = subprocess.run(["bash", SCRIPT, "fetch", "../x", os.path.join(self.tmp.name, "y")], capture_output=True, text=True, env=env)
        self.assertNotEqual(evil.returncode, 0)

    def test_save_sealed_opens_each_artifact_and_names_one_it_cannot(self):
        keys = os.path.join(self.tmp.name, "keys")
        subprocess.run(["bash", SCRIPT, "keygen", keys], check=True)
        root = os.path.join(self.tmp.name, "downloaded")
        for name in ("checks-rest", "mutants-plan"):
            subprocess.run(["bash", SCRIPT, "seal", self.logs, os.path.join(root, "sealed-" + name), os.path.join(keys, "public.pem")], check=True)
        # A third bundle, changed after sealing.
        bad = os.path.join(root, "sealed-checks-solver")
        subprocess.run(["bash", SCRIPT, "seal", self.logs, bad, os.path.join(keys, "public.pem")], check=True)
        with open(os.path.join(bad, "data.enc"), "r+b") as f:
            f.seek(5)
            f.write(b"\x00\x01")
        env = dict(os.environ, RESULTS_REPO=self.remote, RESULTS_PATH="ci/pr-3/abc/1-1", LABEL="pr-3", HEAD_SHA="abc", SAVE_WAIT_SCALE="0")
        out = subprocess.run(["bash", SCRIPT, "save-sealed", root, os.path.join(keys, "private.pem"), os.path.join(self.tmp.name, "opened")],
                             capture_output=True, text=True, env=env)
        self.assertEqual(out.returncode, 1)
        self.assertIn("saved checks-rest", out.stdout)
        self.assertIn("saved mutants-plan", out.stdout)
        self.assertIn("could not open checks-solver", out.stdout)
        saved = self.saved()
        self.assertIn("ci/pr-3/abc/1-1/checks-rest/tests.log", saved)
        self.assertIn("ci/pr-3/abc/1-1/mutants-plan/tests.log", saved)
        self.assertFalse([f for f in saved if "checks-solver" in f])

    def test_open_sealed_opens_each_artifact_saves_nothing_and_names_one_it_cannot(self):
        keys = os.path.join(self.tmp.name, "keys")
        subprocess.run(["bash", SCRIPT, "keygen", keys], check=True)
        root = os.path.join(self.tmp.name, "downloaded")
        for name in ("endless-a-0", "mutants-1"):
            subprocess.run(["bash", SCRIPT, "seal", self.logs, os.path.join(root, "sealed-" + name), os.path.join(keys, "public.pem")], check=True)
        bad = os.path.join(root, "sealed-endless-b-3")
        subprocess.run(["bash", SCRIPT, "seal", self.logs, bad, os.path.join(keys, "public.pem")], check=True)
        with open(os.path.join(bad, "data.enc"), "r+b") as f:
            f.seek(5)
            f.write(b"\x00\x01")
        opened = os.path.join(self.tmp.name, "opened")
        env = dict(os.environ, RESULTS_REPO=self.remote, SAVE_WAIT_SCALE="0")
        out = subprocess.run(["bash", SCRIPT, "open-sealed", root, os.path.join(keys, "private.pem"), opened], capture_output=True, text=True, env=env)
        self.assertEqual(out.returncode, 1)
        self.assertEqual(sorted(out.stdout.split("\n")), ["", "could not open endless-b-3", "opened endless-a-0", "opened mutants-1"])
        with open(os.path.join(opened, "endless-a-0", "tests.log")) as f:
            self.assertEqual(f.read(), "all passed\n")
        self.assertFalse(os.path.exists(os.path.join(opened, "endless-b-3", "tests.log")))
        self.assertEqual(self.saved(), ["README"])
        # Then one save of them all lands as runs/<run>/<name>/.
        env = dict(env, RESULTS_PATH="runs")
        self.assertEqual(subprocess.run(["bash", SCRIPT, "save", "9-1", opened], capture_output=True, text=True, env=env).returncode, 0)
        self.assertIn("runs/9-1/mutants-1/tests.log", self.saved())

    def test_only_the_names_the_workflows_give_are_opened(self):
        keys = os.path.join(self.tmp.name, "keys")
        subprocess.run(["bash", SCRIPT, "keygen", keys], check=True)
        odd = ["..", ".", "...", ".hidden", "-x", "_x", "a.b", "A", "a b", "a\nb", "\u00e9", ""]
        good = ["checks", "endless-a-0", "fuzz-kernel-brep_cache"]
        for cmd in ("open-sealed", "save-sealed"):
            box = os.path.join(self.tmp.name, "box-" + cmd)
            root, opened = os.path.join(box, "downloaded"), os.path.join(box, "opened")
            for name in odd + good:
                subprocess.run(["bash", SCRIPT, "seal", self.logs, os.path.join(root, "sealed-" + name), os.path.join(keys, "public.pem")], check=True)
            env = dict(os.environ, RESULTS_REPO=self.remote, RESULTS_PATH="runs/" + cmd, SAVE_WAIT_SCALE="0")
            out = subprocess.run(["bash", SCRIPT, cmd, root, os.path.join(keys, "private.pem"), opened], capture_output=True, text=True, env=env)
            self.assertEqual(out.returncode, 1, cmd)
            self.assertEqual(out.stdout.count("skipped a folder with an odd name\n"), len(odd), cmd)
            self.assertEqual(sorted(os.listdir(opened)), good, cmd)
            self.assertEqual(sorted(os.listdir(box)), ["downloaded", "opened"], cmd)
            self.assertEqual(sorted(os.listdir(os.path.join(opened, "checks"))), ["release", "tests.log"], cmd)
        saved = [f for f in self.saved() if f != "README"]
        self.assertEqual(saved, [f"runs/save-sealed/{name}/tests.log" for name in good])

    def test_every_name_the_workflows_give_is_opened(self):
        # The rule in kernel_ci.sh, held against every sealed artifact a workflow makes (a matrix value counts as "a").
        with open(SCRIPT) as f:
            rule = re.search(r"\[\[ \$1 =~ (\S+) \]\]", f.read()).group(1)
        workflows = os.path.join(os.path.dirname(SCRIPT), "..", "workflows")
        names = []
        for flow in sorted(os.listdir(workflows)):
            with open(os.path.join(workflows, flow)) as f:
                names += re.findall(r"\bname: sealed-(.+)", re.sub(r"\$\{\{ matrix\.\w+ \}\}", "a", f.read()))
        self.assertGreater(len(names), 9)
        self.assertEqual([n for n in names if not re.fullmatch(rule, n)], [])

    def test_a_lone_artifact_downloaded_flat_is_named_not_passed_over(self):
        # download-artifact unpacks a pattern that matches one artifact straight
        # into its path, with no sealed-NAME folder: the 18 Nov 2026 random
        # testing night's golden-step findings were sealed, downloaded, then
        # "no findings to save", green. Both openers must say so and fail.
        keys = os.path.join(self.tmp.name, "keys")
        subprocess.run(["bash", SCRIPT, "keygen", keys], check=True)
        root = os.path.join(self.tmp.name, "downloaded")
        subprocess.run(["bash", SCRIPT, "seal", self.logs, root, os.path.join(keys, "public.pem")], check=True)
        env = dict(os.environ, RESULTS_REPO=self.remote, RESULTS_PATH="runs", SAVE_WAIT_SCALE="0")
        for cmd in ("open-sealed", "save-sealed"):
            opened = os.path.join(self.tmp.name, "opened-" + cmd)
            out = subprocess.run(["bash", SCRIPT, cmd, root, os.path.join(keys, "private.pem"), opened], capture_output=True, text=True, env=env)
            self.assertEqual(out.returncode, 1, cmd)
            self.assertEqual(out.stdout, "found files but no sealed-NAME folder (one artifact downloaded flat?)\n", cmd)
        self.assertEqual(self.saved(), ["README"])
        # An empty or missing root (nothing was handed on) is still no error.
        for empty in (os.path.join(self.tmp.name, "empty"), os.path.join(self.tmp.name, "missing")):
            if empty.endswith("empty"):
                os.makedirs(empty)
            out = subprocess.run(["bash", SCRIPT, "open-sealed", empty, os.path.join(keys, "private.pem"), os.path.join(self.tmp.name, "o")], capture_output=True, text=True, env=env)
            self.assertEqual((out.returncode, out.stdout), (0, ""))

    def test_files_over_50_mb_stay_behind_and_are_counted(self):
        # 50 MiB + 1 byte is over the limit (find -size +50M counts whole
        # MiB: over 50 means at least 50 MiB + 1 byte); exactly 50 MiB is
        # not. Sparse files, so the test writes almost nothing.
        for name, size in [("release/plain.jsonl", 50 * 2**20 + 1), ("release/at-limit.bin", 50 * 2**20)]:
            with open(os.path.join(self.logs, name), "wb") as f:
                f.truncate(size)
        out = self.save()
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertEqual(out.stdout, "saved checks (1 over 50 MB left out)\n")
        files = self.saved()
        self.assertIn("ci/pr-3/abc/1-1/checks/tests.log", files)
        self.assertIn("ci/pr-3/abc/1-1/checks/release/at-limit.bin", files)
        self.assertNotIn("ci/pr-3/abc/1-1/checks/release/plain.jsonl", files)

    def test_other_runs_folders_survive_a_save_through_a_filtered_clone(self):
        # The save clones without file contents and checks out only its own folder (it was most of a save's
        # time); the folders of other runs, never checked out, must still be there after the push, and the
        # clone must really have been filtered (a file:// remote that allows it, as GitHub does).
        t = self.tmp.name
        subprocess.run(["git", "-C", self.remote, "config", "uploadpack.allowFilter", "true"], check=True)
        seed2 = os.path.join(t, "seed2")
        subprocess.run(["git", "clone", "-q", self.remote, seed2], check=True, capture_output=True)
        os.makedirs(os.path.join(seed2, "ci", "pr-1", "old", "checks"))
        with open(os.path.join(seed2, "ci", "pr-1", "old", "checks", "tests.log"), "w") as f:
            f.write("an earlier run\n")
        git = ["git", "-C", seed2, "-c", "user.name=t", "-c", "user.email=t@t"]
        subprocess.run(git + ["add", "-A"], check=True)
        subprocess.run(git + ["commit", "-qm", "an earlier run"], check=True)
        subprocess.run(git + ["push", "-q", "origin", "HEAD:main"], check=True, capture_output=True)
        env = dict(os.environ, RESULTS_REPO="file://" + self.remote, RESULTS_PATH="ci/pr-3/abc/1-1", LABEL="pr-3", HEAD_SHA="abc", SAVE_WAIT_SCALE="0")
        out = subprocess.run(["bash", SCRIPT, "save", "checks", self.logs], capture_output=True, text=True, env=env)
        self.assertEqual((out.returncode, out.stdout), (0, "saved checks\n"), out.stderr)
        files = self.saved()
        self.assertIn("ci/pr-1/old/checks/tests.log", files)
        self.assertIn("ci/pr-3/abc/1-1/checks/tests.log", files)
        self.assertIn("README", files)
        # the whole history the old way (a full clone) would have kept every file; here the save committed one folder
        last = subprocess.run(["git", "-C", self.remote, "show", "--stat", "--format=%s", "main"], capture_output=True, text=True, check=True).stdout
        self.assertIn("kernel-ci ci/pr-3/abc/1-1/checks", last)
        self.assertNotIn("old", last)

    def test_small_logs_save_with_no_note(self):
        out = self.save()
        self.assertEqual((out.returncode, out.stdout), (0, "saved checks\n"))
        self.assertIn("ci/pr-3/abc/1-1/checks/tests.log", self.saved())

    def test_random_testing_saves_without_a_label(self):
        # Regression: random testing's and fuzzing's jobs set RESULTS_PATH but
        # not LABEL or HEAD_SHA, and the commit message read both, so every
        # save there died with "LABEL: unbound variable" (set -u).
        env = {k: v for k, v in os.environ.items() if k not in ("LABEL", "HEAD_SHA")}
        env.update(RESULTS_REPO=self.remote, RESULTS_PATH="runs/7-1")
        out = subprocess.run(["bash", SCRIPT, "save", "test-0", self.logs], capture_output=True, text=True, env=env)
        self.assertEqual((out.returncode, out.stdout, out.stderr), (0, "saved test-0\n", ""))
        self.assertIn("runs/7-1/test-0/tests.log", self.saved())

    def test_a_save_that_races_another_lands_with_no_git_identity(self):
        # Regression: the 2026-11-03 nightly's extrude leg printed "saved fuzz-kernel-extrude" but its folder never
        # reached kernel-results. Another leg pushed first; the runner has no git identity, so the rebase that
        # follows a refused push stopped ("Committer identity unknown") with HEAD on the other leg's commit, and
        # the next push of HEAD was "up to date": a success that saved nothing. Here a git shim pushes a rival
        # commit just before the save's first push, with HOME empty as on a runner.
        t = self.tmp.name
        rival = os.path.join(t, "rival")
        subprocess.run(["git", "clone", "-q", self.remote, rival], check=True, capture_output=True)
        os.makedirs(os.path.join(rival, "runs", "other"))
        with open(os.path.join(rival, "runs", "other", "log.txt"), "w") as f:
            f.write("the other leg\n")
        g = ["git", "-C", rival, "-c", "user.name=t", "-c", "user.email=t@t"]
        subprocess.run(g + ["add", "-A"], check=True)
        subprocess.run(g + ["commit", "-qm", "rival"], check=True)
        real = shutil.which("git")
        shim = os.path.join(t, "bin")
        os.makedirs(shim)
        flag = os.path.join(t, "raced")
        with open(os.path.join(shim, "git"), "w") as f:
            f.write(f"""#!/bin/sh
for a in "$@"; do
  if [ "$a" = push ] && [ ! -e {flag} ]; then
    touch {flag}
    {real} -C {rival} push -q origin HEAD:main >/dev/null 2>&1
  fi
done
exec {real} "$@"
""")
        os.chmod(os.path.join(shim, "git"), 0o755)
        home = os.path.join(t, "home")
        os.makedirs(home)
        env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
        env.update(RESULTS_REPO=self.remote, RESULTS_PATH="runs/7-1", HOME=home, GIT_CONFIG_NOSYSTEM="1",
                   PATH=shim + os.pathsep + os.environ["PATH"])
        out = subprocess.run(["bash", SCRIPT, "save", "fuzz-kernel-extrude", self.logs], capture_output=True, text=True, env=env)
        self.assertTrue(os.path.exists(flag), "the shim never raced the save")
        self.assertEqual((out.returncode, out.stdout), (0, "saved fuzz-kernel-extrude\n"), out.stderr)
        files = self.saved()
        self.assertIn("runs/other/log.txt", files)
        self.assertIn("runs/7-1/fuzz-kernel-extrude/tests.log", files)

    def test_a_save_in_a_busy_hour_keeps_trying(self):
        # Regression (kernel PR #129's run, 2026-11-04): with many branch runs saving at once, two mutant shards
        # that passed lost the race six times running and gave up, turning the run red. Here another job lands
        # just before each of the save's first eight pushes; the save must still land, after all of them.
        t = self.tmp.name
        rival = os.path.join(t, "rival")
        subprocess.run(["git", "clone", "-q", self.remote, rival], check=True, capture_output=True)
        real = shutil.which("git")
        shim = os.path.join(t, "bin")
        os.makedirs(shim)
        count = os.path.join(t, "pushes")
        with open(os.path.join(shim, "git"), "w") as f:
            f.write(f"""#!/bin/sh
for a in "$@"; do
  if [ "$a" = push ]; then
    n=$(cat {count} 2>/dev/null || echo 0); n=$((n + 1)); echo $n >{count}
    if [ $n -le 8 ]; then
      {real} -C {rival} pull -q --rebase origin main >/dev/null 2>&1
      mkdir -p {rival}/runs/other-$n && echo $n >{rival}/runs/other-$n/log.txt
      {real} -C {rival} -c user.name=t -c user.email=t@t add -A >/dev/null 2>&1
      {real} -C {rival} -c user.name=t -c user.email=t@t commit -qm rival-$n >/dev/null 2>&1
      {real} -C {rival} push -q origin HEAD:main >/dev/null 2>&1
    fi
  fi
done
exec {real} "$@"
""")
        os.chmod(os.path.join(shim, "git"), 0o755)
        env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
        env.update(RESULTS_REPO=self.remote, RESULTS_PATH="runs/7-1", SAVE_WAIT_SCALE="0",
                   PATH=shim + os.pathsep + os.environ["PATH"])
        out = subprocess.run(["bash", SCRIPT, "save", "mutants-shard-3", self.logs], capture_output=True, text=True, env=env)
        self.assertEqual((out.returncode, out.stdout), (0, "saved mutants-shard-3\n"), out.stderr)
        files = self.saved()
        self.assertIn("runs/other-8/log.txt", files)
        self.assertIn("runs/7-1/mutants-shard-3/tests.log", files)

    def test_a_push_refused_for_a_secret_or_by_the_server_says_so(self):
        # Kernel PR #144's run, 2026-11-05: two mutant shards that passed were "rejected" twelve times in a quiet
        # hour, with no word saying why. GitHub's push protection and its server errors now say so, still in
        # words only (the file a secret was found in is a private path).
        hook = os.path.join(self.remote, "hooks", "pre-receive")
        with open(hook, "w") as f:
            f.write("#!/bin/sh\necho 'remote: error: GH013: Repository rule violations found for refs/heads/main.' >&2\n"
                    "echo 'remote: - GITHUB PUSH PROTECTION: Push cannot contain secrets' >&2\n"
                    "echo 'remote:   path: ci/pr-3/abc/1-1/checks/secret_name.log:12' >&2\nexit 1\n")
        os.chmod(hook, 0o755)
        out = self.save()
        self.assertEqual((out.returncode, out.stdout), (1, "could not save checks (GH013,rejected,secrets)\n"))
        self.assertNotIn("secret_name", out.stdout + out.stderr)
        with open(hook, "w") as f:
            f.write("#!/bin/sh\necho 'remote: Internal Server Error' >&2\nexit 1\n")
        out = self.save()
        self.assertEqual((out.returncode, out.stdout), (1, "could not save checks (Internal Server Error,rejected)\n"))

    def test_403_is_the_servers_answer_never_digits_in_the_repositorys_path(self):
        # Pull request #1160's queue run, 2026-12-26: the push's message says where it pushed to, and a temporary folder
        # with 403 in its random name was reported as the server refusing.
        moved = os.path.join(self.tmp.name, "x403y.git")
        os.rename(self.remote, moved)
        self.remote = moved
        hook = os.path.join(self.remote, "hooks", "pre-receive")
        for said, why in (("remote: error: GH013: Repository rule violations", "GH013,rejected"),
                          ("fatal: unable to access: The requested URL returned error: 403", "403,rejected")):
            with open(hook, "w") as f:
                f.write(f"#!/bin/sh\necho '{said}' >&2\nexit 1\n")
            os.chmod(hook, 0o755)
            out = self.save()
            self.assertEqual((out.returncode, out.stdout), (1, f"could not save checks ({why})\n"))

    def test_nothing_to_save_says_so(self):
        # A job whose folder is empty makes no commit, so no push could ever save it: said at once, not after
        # twelve tries called "rejected".
        empty = os.path.join(self.tmp.name, "empty")
        os.makedirs(empty)
        env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
        env.update(RESULTS_REPO=self.remote, RESULTS_PATH="runs/7-1", SAVE_WAIT_SCALE="0")
        out = subprocess.run(["bash", SCRIPT, "save", "checks", empty], capture_output=True, text=True, env=env)
        self.assertEqual((out.returncode, out.stdout), (1, "could not save checks (nothing to save)\n"))

    def test_a_refused_push_says_why_without_naming_files(self):
        # The way GitHub refuses a file over 100 MB, from a hook.
        hook = os.path.join(self.remote, "hooks", "pre-receive")
        with open(hook, "w") as f:
            f.write("#!/bin/sh\necho 'error: GH001: Large files detected.' >&2\n"
                    "echo 'error: File ci/pr-3/abc/1-1/checks/secret_name.rs is 1242 MB; this exceeds the limit' >&2\nexit 1\n")
        os.chmod(hook, 0o755)
        out = self.save()
        self.assertEqual(out.returncode, 1)
        self.assertEqual(out.stdout, "could not save checks (GH001,exceeds,rejected)\n")
        self.assertNotIn("secret_name", out.stdout + out.stderr)


def git(*args, cwd=None):
    return subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, check=True).stdout.strip()


class Checkout(unittest.TestCase):
    """kernel_ci.sh checkout against a local repo standing in for the kernel
    (KERNEL_SOURCE). actions/checkout printed the kernel commit's subject
    ("HEAD is now at <sha> <subject>") and, with fetch-depth 0, every kernel
    branch and tag name into the public log; this prints nothing.

    The repo, worked by hand: base (on main) <- feature (branch
    "claude/secret-branch", subject "Secret subject"), and merge, GitHub's
    merge of feature into main: parents base (first) and feature (second).
    So for a pull request run sha=merge, the statuses may go on feature
    (merge's second parent) and nowhere else; for main, sha=head=base."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        t = self.tmp.name
        self.src = os.path.join(t, "kernel")
        g = lambda *a: git("-c", "user.name=t", "-c", "user.email=t@t", *a, cwd=self.src)
        os.makedirs(os.path.join(self.src, "prototypes", "oracle"))
        os.makedirs(os.path.join(self.src, "kernel", "src"))
        git("init", "-q", "-b", "main", self.src)
        g("config", "uploadpack.allowAnySHA1InWant", "true")
        for name in ("prototypes/oracle/o.py", "kernel/lib.txt", "kernel/src/widget.rs", "kernel/src/secret.rs"):
            with open(os.path.join(self.src, name), "w") as f:
                f.write("base\n")
        g("add", "-A"); g("commit", "-qm", "Base")
        self.base = g("rev-parse", "HEAD")
        g("checkout", "-qb", "claude/secret-branch")
        with open(os.path.join(self.src, "kernel", "lib.txt"), "w") as f:
            f.write("feature\n")
        g("commit", "-qam", "Secret subject"); g("tag", "kernel-9.9.9-secret-tag")
        self.feature = g("rev-parse", "HEAD")
        g("checkout", "-q", "main")
        g("merge", "-q", "--no-ff", "-m", "Merge", self.feature)
        self.merge = g("rev-parse", "HEAD")
        self.dest = os.path.join(t, "k")

    def checkout(self, *args, **env):
        e = {k: v for k, v in os.environ.items() if k not in ("HEAD_SHA", "SPARSE")}
        e.update(KERNEL_SOURCE=self.src, KERNEL_READ="the-secret-key", **env)
        return subprocess.run(["bash", SCRIPT, "checkout", self.dest, *args], capture_output=True, text=True, env=e)

    def assert_quiet_ok(self, out):
        self.assertEqual((out.returncode, out.stdout, out.stderr), (0, "", ""))

    def test_checks_out_the_commit_and_prints_nothing(self):
        out = self.checkout(self.merge, self.base)
        self.assert_quiet_ok(out)
        self.assertEqual(git("rev-parse", "HEAD", cwd=self.dest), self.merge)
        with open(os.path.join(self.dest, "kernel", "lib.txt")) as f:
            self.assertEqual(f.read(), "feature\n")
        # The mutants' base is there too, for git diff BASE HEAD.
        git("cat-file", "-e", self.base + "^{commit}", cwd=self.dest)
        # No other branch or tag came along, and the key is nowhere in .git.
        self.assertEqual(git("for-each-ref", "--format=%(refname)", cwd=self.dest), "refs/heads/tested")
        config = open(os.path.join(self.dest, ".git", "config")).read()
        self.assertNotIn("the-secret-key", config)

    def test_the_history_comes_along(self):
        # Regression: a depth-1 checkout broke the release build, which
        # numbers itself from the merge order in main's history (every
        # Kernel CI run's release-build failed, 2026-10-29). Merge's history
        # holds three commits: base, feature and merge itself.
        self.assert_quiet_ok(self.checkout(self.merge))
        self.assertEqual(git("rev-parse", "--is-shallow-repository", cwd=self.dest), "false")
        self.assertEqual(git("rev-list", "--count", "HEAD", cwd=self.dest), "3")

    def test_a_sparse_checkout_stays_shallow(self):
        self.assert_quiet_ok(self.checkout("main", SPARSE="prototypes/oracle"))
        self.assertEqual(git("rev-parse", "--is-shallow-repository", cwd=self.dest), "true")

    def test_a_branch_name_works(self):
        self.assert_quiet_ok(self.checkout("main"))
        self.assertEqual(git("rev-parse", "HEAD", cwd=self.dest), self.merge)

    def test_sparse_limits_the_files(self):
        self.assert_quiet_ok(self.checkout("main", SPARSE="prototypes/oracle"))
        self.assertTrue(os.path.exists(os.path.join(self.dest, "prototypes", "oracle", "o.py")))
        self.assertFalse(os.path.exists(os.path.join(self.dest, "kernel", "lib.txt")))

    def oracle_list(self, text):
        """Commits prototypes/oracle/checkout.txt on main with TEXT, as the kernel would."""
        g = lambda *a: git("-c", "user.name=t", "-c", "user.email=t@t", *a, cwd=self.src)
        with open(os.path.join(self.src, "prototypes", "oracle", "checkout.txt"), "w") as f:
            f.write(text)
        g("add", "-A"); g("commit", "-qm", "Oracle list")

    def test_the_oracle_gets_the_files_it_lists_and_no_others(self):
        # Regression (SL #939, #943): the oracle began reading a kernel constants file, and a checkout of its folder
        # alone crashed every oracle run on import (6 to 10 Dec). The files beside a listed one stay out: the
        # oracle's checkout is no copy of the kernel.
        self.oracle_list("# the oracle reads these too\nkernel/src/widget.rs\r\n\n")
        self.assert_quiet_ok(self.checkout("main", SPARSE="oracle"))
        here = lambda *p: os.path.exists(os.path.join(self.dest, *p))
        self.assertTrue(here("prototypes", "oracle", "o.py"))
        self.assertTrue(here("kernel", "src", "widget.rs"))
        self.assertFalse(here("kernel", "src", "secret.rs"))
        self.assertFalse(here("kernel", "lib.txt"))
        self.assertEqual(git("rev-parse", "--is-shallow-repository", cwd=self.dest), "true")

    def test_without_a_list_the_oracle_gets_its_folder(self):
        self.assert_quiet_ok(self.checkout("main", SPARSE="oracle"))
        self.assertTrue(os.path.exists(os.path.join(self.dest, "prototypes", "oracle", "o.py")))
        self.assertFalse(os.path.exists(os.path.join(self.dest, "kernel", "src", "widget.rs")))

    def test_a_list_line_reaching_out_is_refused(self):
        for bad in ("../outside\n", "kernel/../../x\n", "kernel/*\n", "/kernel/src/widget.rs\n", "a b\n"):
            with self.subTest(bad=bad):
                self.oracle_list(bad)
                shutil.rmtree(self.dest, ignore_errors=True)
                out = self.checkout("main", SPARSE="oracle")
                self.assertEqual((out.returncode, out.stdout, out.stderr), (1, "bad line in the oracle's checkout list\n", ""))

    def test_every_oracle_checkout_asks_for_the_oracle_set(self):
        # The workflows name the set, not its paths, so a new file the oracle reads is added in one place.
        root = os.path.join(os.path.dirname(SCRIPT), "..", "workflows")
        found = []
        for name in sorted(os.listdir(root)):
            for line in open(os.path.join(root, name)):
                if line.strip().startswith("SPARSE:"):
                    found.append((name, line.split(":", 1)[1].strip()))
        self.assertEqual(found, [("fuzz.yml", "oracle"), ("nightly.yml", "oracle")])

    def test_a_failed_fetch_says_so_in_words_only(self):
        out = self.checkout("claude/no-such-branch")
        self.assertEqual((out.returncode, out.stdout, out.stderr), (1, "could not check out the kernel\n", ""))

    def test_bad_refs_are_refused_before_git_runs(self):
        for args in (["-x"], ["main;id"], ["main", "not-a-sha"]):
            out = self.checkout(*args)
            self.assertEqual((out.returncode, out.stdout), (1, "bad kernel ref\n"), args)

    def test_statuses_go_on_the_tested_head_only(self):
        # Pull request: merge tested, statuses on feature (its second parent).
        self.assert_quiet_ok(self.checkout(self.merge, HEAD_SHA=self.feature))
        # main: tested and statuses on the same commit.
        shutil.rmtree(self.dest)
        self.assert_quiet_ok(self.checkout(self.base, HEAD_SHA=self.base))
        # Refused: the first parent (main's tip, not the pull request), and a
        # commit merge doesn't contain at all (base tested, feature marked).
        for sha, head in ((self.merge, self.base), (self.base, self.feature)):
            shutil.rmtree(self.dest)
            out = self.checkout(sha, HEAD_SHA=head)
            self.assertEqual((out.returncode, out.stdout), (1, "the statuses' commit is not the one tested\n"))


class NoNoisyKernelCheckout(unittest.TestCase):
    """No workflow checks the kernel out with actions/checkout, which prints
    the commit's subject (and with fetch-depth 0 every branch and tag name)
    into the public log: they use kernel_ci.sh checkout."""

    WORKFLOWS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "workflows")

    @staticmethod
    def noisy(text):
        return re.findall(r"repository:\s*[\w.-]+/kernel\s*$", text, re.M)

    def test_no_workflow_uses_it(self):
        for name in sorted(os.listdir(self.WORKFLOWS)):
            with open(os.path.join(self.WORKFLOWS, name)) as f:
                self.assertEqual(self.noisy(f.read()), [], name)

    def test_the_check_catches_it(self):
        planted = "      - uses: actions/checkout@abc # v7\n        with:\n          repository: SpindleLabs-app/kernel\n"
        self.assertEqual(len(self.noisy(planted)), 1)
        self.assertEqual(self.noisy("repository: SpindleLabs-app/kernel-results\n"), [])


def jobs(text):
    """{job name: its lines} of a workflow, read by hand (no YAML library on
    the runners): each job starts at a two-space-indented key under jobs:."""
    body = text[text.index("\njobs:\n"):]
    found = {}
    # Any key GitHub takes as a job id: letters, digits, "_" and "-", any case (my_job, Build).
    for part in re.split(r"(?m)^(?=  [A-Za-z_][A-Za-z0-9_-]*:\n)", body)[1:]:
        found[part.split(":", 1)[0].strip()] = part
    return found


class SealedDownloadsKeepTheirFolder(unittest.TestCase):
    """A job that opens sealed artifacts with open-sealed or save-sealed looks
    for ROOT/sealed-NAME folders. download-artifact unpacks a pattern that
    matches a single artifact straight into its path, without that folder, so
    a job whose sealed artifact is always just one takes it by name into
    ROOT/sealed-NAME (18 Nov 2026: a night's oracle findings were lost so).
    A pattern stays only where several artifacts can match."""

    # Jobs whose pattern can match several sealed artifacts (a matrix or parts).
    MANY = {("kernel-ci.yml", "checks-report"), ("kernel-ci.yml", "coverage-save"), ("kernel-ci.yml", "mutants"),
            ("kernel-fuzz.yml", "collect"), ("kernel-nightly.yml", "collect")}

    @staticmethod
    def problems(workflow, text):
        found = []
        for job, lines in jobs(text).items():
            if not re.search(r"\b(open|save)-sealed\b", lines):
                continue
            for step in re.findall(r"uses: actions/download-artifact@.*?(?=\n      - |\Z)", lines, re.S):
                name = re.search(r"\n\s+name: (sealed-[\w.-]+)\s*\n", step)
                path = re.search(r"\n\s+path: (.+)\n", step + "\n")
                if name:
                    if not path or not path.group(1).rstrip().endswith("/" + name.group(1)):
                        found.append(f"{workflow} {job}: {name.group(1)} must go into a folder of that name")
                elif re.search(r"pattern: sealed-", step) and (workflow, job) not in SealedDownloadsKeepTheirFolder.MANY:
                    found.append(f"{workflow} {job}: a pattern matching one artifact unpacks flat")
        return found

    def test_every_workflow(self):
        for name in sorted(os.listdir(NoNoisyKernelCheckout.WORKFLOWS)):
            with open(os.path.join(NoNoisyKernelCheckout.WORKFLOWS, name)) as f:
                self.assertEqual(self.problems(name, f.read()), [], name)

    def test_the_many_list_names_real_jobs(self):
        for workflow, job in sorted(self.MANY):
            with open(os.path.join(NoNoisyKernelCheckout.WORKFLOWS, workflow)) as f:
                self.assertIn(job, jobs(f.read()), workflow)

    def test_the_check_catches_it(self):
        head = "on: push\njobs:\n  oracle-save:\n    steps:\n      - name: Take\n        uses: actions/download-artifact@abc # v8\n        with:\n"
        run = "      - name: Open\n        run: ci open-sealed a b c\n"
        flat = head + "          pattern: sealed-*\n          path: ${{ runner.temp }}/sealed\n" + run
        named_flat = head + "          name: sealed-golden-step\n          path: ${{ runner.temp }}/sealed\n" + run
        good = head + "          name: sealed-golden-step\n          path: ${{ runner.temp }}/sealed/sealed-golden-step\n" + run
        self.assertEqual(len(self.problems("x.yml", flat)), 1)
        self.assertEqual(len(self.problems("x.yml", named_flat)), 1)
        self.assertEqual(self.problems("x.yml", good), [])


class SecretsOnlyOnMain(unittest.TestCase):
    """Every job that uses the kernel's keys or the merge queue's token names
    the environment holding them, which only main may use: as plain
    repository secrets, any branch's workflow could read them (and the key
    clones the private kernel). No such job runs npm, so no npm package's
    install or test code ever runs beside the key (nor npx, yarn, pnpm or
    a node script). A secret this check doesn't know, one named at the
    workflow's top level (every job would get it), and `secrets: inherit`
    are refused too, so a new key can't slip past it (weak-spot hunt 10-29).
    It reads the workflows only: a script a job runs (the kernel's
    ci/checks.sh runs npm ci for its dump-viewer check) is out of its sight,
    which is why the keys are step-scoped and the environments main-only."""

    WORKFLOWS = NoNoisyKernelCheckout.WORKFLOWS
    NEEDS = {"KERNEL_READ": "kernel", "KERNEL_SOURCE": "kernel", "KERNEL_STATUS": "kernel", "RESULTS_WRITE": "kernel", "MERGE_QUEUE_TOKEN": "merge",
             "CLOUDFLARE_API_TOKEN": "cloudfare", "CLOUDFLARE_ACCOUNT_ID": "cloudfare"}
    # The one environment whose job runs npm: its token can only publish the live
    # site to Cloudflare (Ben 2026-12-10), which is the job of the one tool it runs,
    # wrangler, installed from its own lock file with no install scripts
    # (test_cloudflare.py); the token is only in the deploy step's env.
    NPM_OK = {"cloudfare"}  # the environment's name in the settings, spelled so (Ben 2026-12-11)
    # Secrets that are no key: GitHub's own per-run token.
    PLAIN = {"GITHUB_TOKEN"}
    # BUG_REPORTS_WRITE (2026-12-11) only files the bot's issues in the private bug-reports tracker (a fine-grained
    # token, Issues on that repository alone). Its environment is main's too, but the random-testing collect jobs also
    # run for a branch, whose run names no environment and so gets no token: exactly this line, in exactly these jobs.
    ON_MAIN = {"BUG_REPORTS_WRITE": {("fuzz.yml", "collect"), ("nightly.yml", "collect")}}
    ON_MAIN_ENVIRONMENT = "    environment: ${{ github.ref == 'refs/heads/main' && 'bot-issues' || '' }}"
    SECRET = re.compile(r"""secrets\s*(?:\.\s*([A-Za-z_][A-Za-z0-9_]*)|\[\s*['"]([^'"]+)['"]\s*\])""")

    @classmethod
    def secrets(cls, text):
        return {a or b for a, b in cls.SECRET.findall(text)}

    def problems(self, name, text):
        out = []
        top = text[: text.index("\njobs:\n")]
        if self.secrets(top):
            out.append(f"{name}: secrets named for the whole workflow ({', '.join(sorted(self.secrets(top)))})")
        for job, lines in jobs(text).items():
            # Comments say nothing: "# environment: kernel" is no environment.
            code = "\n".join(line for line in lines.split("\n") if not line.lstrip().startswith("#"))
            if re.search(r"(?m)^\s*secrets:\s*inherit\b", code):
                out.append(f"{name} {job}: passes every secret on (secrets: inherit)")
            named = self.secrets(code)
            for unknown in sorted(named - set(self.NEEDS) - self.PLAIN - set(self.ON_MAIN)):
                out.append(f"{name} {job}: uses {unknown}, which this check doesn't know")
            for secret in sorted(named & set(self.ON_MAIN)):
                if (name, job) not in self.ON_MAIN[secret]:
                    out.append(f"{name} {job}: uses {secret}, which only {sorted(self.ON_MAIN[secret])} may")
                elif re.search(r"(?<![\w-])(npm (ci|install|run|exec)|npx|yarn|pnpm|node)(?![\w-])", code):
                    out.append(f"{name} {job}: runs npm beside {secret}")
                elif self.ON_MAIN_ENVIRONMENT not in code.split("\n"):
                    out.append(f"{name} {job}: {secret} without its main-only environment")
            used = {env for secret, env in self.NEEDS.items() if secret in named}
            if not used:
                continue
            m = re.search(r"(?m)^    environment: (\S+)$", code) or re.search(r"(?m)^    environment:\n      name: (\S+)$", code)
            if len(used) > 1 or not m or m.group(1) not in used:
                out.append(f"{name} {job}: needs environment {'/'.join(sorted(used))}")
            # A command, not a name: setup-node and node-version are no node run.
            if not used <= self.NPM_OK and re.search(r"(?<![\w-])(npm (ci|install|run|exec)|npx|yarn|pnpm|node)(?![\w-])", code):
                out.append(f"{name} {job}: runs npm beside a key")
        return out

    def test_every_workflow(self):
        found = []
        for name in sorted(os.listdir(self.WORKFLOWS)):
            with open(os.path.join(self.WORKFLOWS, name)) as f:
                found += self.problems(name, f.read())
        self.assertEqual(found, [])

    def test_the_check_catches_each_break(self):
        def wf(job):
            return "on: push\njobs:\n  a:\n    runs-on: x\n" + job
        ok = "    environment: kernel\n    steps:\n      - env:\n          K: ${{ secrets.KERNEL_READ }}\n"
        self.assertEqual(self.problems("w", wf(ok)), [])
        # No environment, the wrong one, and npm beside the key.
        self.assertEqual(self.problems("w", wf(ok.replace("    environment: kernel\n", ""))), ["w a: needs environment kernel"])
        self.assertEqual(self.problems("w", wf(ok.replace("kernel", "merge"))), ["w a: needs environment kernel"])
        self.assertEqual(self.problems("w", wf(ok + "      - run: npm ci\n")), ["w a: runs npm beside a key"])
        # Weak-spot hunt 10-29: each form the check used to miss, caught.
        key = "    steps:\n      - env:\n          K: ${{ secrets.KERNEL_READ }}\n"
        self.assertEqual(self.problems("w", "on: push\njobs:\n  my_job:\n    runs-on: x\n" + key), ["w my_job: needs environment kernel"])
        self.assertEqual(self.problems("w", "on: push\njobs:\n  Build:\n    runs-on: x\n" + key), ["w Build: needs environment kernel"])
        self.assertEqual(self.problems("w", wf(key.replace("secrets.KERNEL_READ", "secrets['KERNEL_READ']"))), ["w a: needs environment kernel"])
        self.assertEqual(self.problems("w", wf(key.replace("secrets.KERNEL_READ", 'secrets["MERGE_QUEUE_TOKEN"]'))), ["w a: needs environment merge"])
        self.assertEqual(self.problems("w", "on: push\nenv:\n  K: ${{ secrets.KERNEL_READ }}\njobs:\n  a:\n    runs-on: x\n    steps:\n      - run: echo\n"),
                         ["w: secrets named for the whole workflow (KERNEL_READ)"])
        self.assertEqual(self.problems("w", "on: push\njobs:\n  a:\n    uses: ./.github/workflows/x.yml\n    secrets: inherit\n"), ["w a: passes every secret on (secrets: inherit)"])
        for runner in ("npx something", "pnpm install", "yarn", "node scripts/x.js"):
            self.assertEqual(self.problems("w", wf(ok + f"      - run: {runner}\n")), ["w a: runs npm beside a key"], runner)
        self.assertEqual(self.problems("w", wf("    # environment: kernel\n" + key)), ["w a: needs environment kernel"], "a comment is no environment")
        self.assertEqual(self.problems("w", wf("    environment:\n      name: kernel\n" + key)), [], "the mapping form names it too")
        self.assertEqual(self.problems("w", wf(key.replace("KERNEL_READ", "SOME_NEW_KEY"))), ["w a: uses SOME_NEW_KEY, which this check doesn't know"])
        self.assertEqual(self.problems("w", wf(key.replace("KERNEL_READ", "GITHUB_TOKEN"))), [])
        # The bug-reports token: its environment on main, only in the random-testing collect jobs, never beside npm.
        bugs = self.ON_MAIN_ENVIRONMENT + "\n" + "    steps:\n      - env:\n          T: ${{ secrets.BUG_REPORTS_WRITE }}\n"
        collect = "on: push\njobs:\n  collect:\n    runs-on: x\n" + bugs
        self.assertEqual(self.problems("nightly.yml", collect), [])
        for other in ("", "    environment: kernel\n", self.ON_MAIN_ENVIRONMENT.replace("''","'bot-issues'") + "\n", "    #" + self.ON_MAIN_ENVIRONMENT + "\n"):
            self.assertEqual(self.problems("nightly.yml", collect.replace(self.ON_MAIN_ENVIRONMENT + "\n", other)),
                             ["nightly.yml collect: BUG_REPORTS_WRITE without its main-only environment"], other)
        self.assertEqual(self.problems("other.yml", collect), ["other.yml collect: uses BUG_REPORTS_WRITE, which only [('fuzz.yml', 'collect'), ('nightly.yml', 'collect')] may"])
        self.assertEqual(self.problems("nightly.yml", wf(bugs)), ["nightly.yml a: uses BUG_REPORTS_WRITE, which only [('fuzz.yml', 'collect'), ('nightly.yml', 'collect')] may"])
        self.assertEqual(self.problems("fuzz.yml", collect + "      - run: npm ci\n"), ["fuzz.yml collect: runs npm beside BUG_REPORTS_WRITE"])
        # Cloudflare's token: its own environment, and wrangler may run beside it; never with a kernel key.
        cf = "    environment: cloudfare\n    steps:\n      - run: npm ci --ignore-scripts\n      - env:\n          T: ${{ secrets.CLOUDFLARE_API_TOKEN }}\n        run: npx --no-install wrangler deploy\n"
        self.assertEqual(self.problems("w", wf(cf)), [])
        self.assertEqual(self.problems("w", wf(cf.replace("cloudfare\n", "kernel\n", 1))), ["w a: needs environment cloudfare"])
        self.assertEqual(self.problems("w", wf(cf + "      - env:\n          K: ${{ secrets.KERNEL_READ }}\n")), ["w a: needs environment cloudfare/kernel", "w a: runs npm beside a key"])


class Seal(unittest.TestCase):
    """seal / unseal: the keyless job that ran kernel code hands its files over in a sealed bundle, which only the
    keyed job (holding the private key) opens. Nothing readable is left in the bundle, a changed bundle is refused, and
    opening one never writes outside its folder."""

    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.keys = os.path.join(self.tmp, "keys")
        self.ci("keygen", self.keys)
        self.pub = os.path.join(self.keys, "public.pem")
        self.priv = os.path.join(self.keys, "private.pem")
        self.logs = os.path.join(self.tmp, "logs")
        os.makedirs(os.path.join(self.logs, "sub"))
        with open(os.path.join(self.logs, "a.log"), "w") as f:
            f.write("panicked at src/widget/gear.rs:812:9 TOPSECRETWORD\n")
        with open(os.path.join(self.logs, "sub", "b.bin"), "wb") as f:
            f.write(bytes(range(256)) * 40)

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def ci(self, *args, check=True):
        out = subprocess.run(["bash", SCRIPT, *args], capture_output=True, text=True)
        if check:
            self.assertEqual(out.returncode, 0, out.stderr)
        return out

    def seal(self):
        sealed = os.path.join(self.tmp, "sealed")
        out = self.ci("seal", self.logs, sealed, self.pub)
        self.assertEqual((out.stdout, out.stderr), ("", ""))
        return sealed

    def test_round_trip_keeps_every_file(self):
        out = os.path.join(self.tmp, "out")
        self.ci("unseal", self.seal(), out, self.priv)
        for rel in ("a.log", os.path.join("sub", "b.bin")):
            with open(os.path.join(self.logs, rel), "rb") as a, open(os.path.join(out, rel), "rb") as b:
                self.assertEqual(a.read(), b.read())

    def test_the_bundle_shows_no_plaintext(self):
        sealed = self.seal()
        self.assertEqual(sorted(os.listdir(sealed)), ["data.enc", "key.enc"])
        for name in os.listdir(sealed):
            with open(os.path.join(sealed, name), "rb") as f:
                blob = f.read()
            self.assertNotIn(b"TOPSECRETWORD", blob)
            self.assertNotIn(b"gear.rs", blob)

    def test_another_private_key_cannot_open_it(self):
        sealed = self.seal()
        other = os.path.join(self.tmp, "other")
        self.ci("keygen", other)
        out = self.ci("unseal", sealed, os.path.join(self.tmp, "out"), os.path.join(other, "private.pem"), check=False)
        self.assertNotEqual(out.returncode, 0)
        self.assertFalse(os.path.exists(os.path.join(self.tmp, "out", "a.log")))

    def test_a_changed_file_is_refused(self):
        for name in ("data.enc", "key.enc"):
            sealed = self.seal()
            path = os.path.join(sealed, name)
            with open(path, "rb") as f:
                blob = bytearray(f.read())
            blob[len(blob) // 2] ^= 1
            with open(path, "wb") as f:
                f.write(blob)
            out_dir = os.path.join(self.tmp, "out-" + name)
            out = self.ci("unseal", sealed, out_dir, self.priv, check=False)
            self.assertNotEqual(out.returncode, 0, name)
            self.assertFalse(os.path.exists(os.path.join(out_dir, "a.log")), name)
            shutil.rmtree(sealed)

    def hostile(self, build):
        import tarfile
        raw = os.path.join(self.tmp, "raw.tar")
        with tarfile.open(raw, "w") as t:
            build(t)
        sealed = os.path.join(self.tmp, "sealed-h")
        self.ci("seal-tar", raw, sealed, self.pub)
        return sealed

    def test_a_hostile_archive_writes_nothing_outside(self):
        import io
        import tarfile
        cases = {}

        def dotdot(t):
            i = tarfile.TarInfo("../escaped.txt")
            i.size = 3
            t.addfile(i, io.BytesIO(b"bad"))

        def absolute(t):
            i = tarfile.TarInfo(os.path.join(self.tmp, "abs.txt"))
            i.size = 3
            t.addfile(i, io.BytesIO(b"bad"))

        def link(t):
            i = tarfile.TarInfo("ln")
            i.type = tarfile.SYMTYPE
            i.linkname = "/etc/passwd"
            t.addfile(i)

        def hard(t):
            i = tarfile.TarInfo("hl")
            i.type = tarfile.LNKTYPE
            i.linkname = "a.log"
            t.addfile(i)

        def device(t):
            i = tarfile.TarInfo("dev")
            i.type = tarfile.CHRTYPE
            t.addfile(i)

        for name, build in dict(dotdot=dotdot, absolute=absolute, link=link, hard=hard, device=device).items():
            with self.subTest(name):
                sealed = self.hostile(build)
                out_dir = os.path.join(self.tmp, "out-" + name)
                out = self.ci("unseal", sealed, out_dir, self.priv, check=False)
                self.assertNotEqual(out.returncode, 0)
                self.assertFalse(os.path.exists(os.path.join(self.tmp, "escaped.txt")))
                self.assertFalse(os.path.exists(os.path.join(self.tmp, "abs.txt")))
                self.assertEqual(os.listdir(out_dir) if os.path.isdir(out_dir) else [], [])
                shutil.rmtree(sealed)

    def test_keygen_makes_a_matching_pair(self):
        a = subprocess.run(["openssl", "pkey", "-in", self.priv, "-pubout"], capture_output=True, text=True).stdout
        with open(self.pub) as f:
            self.assertEqual(a, f.read())


class NoKeyBesideKernelCode(unittest.TestCase):
    """A step that runs the kernel's code (kernel_ci.sh run, or a script of the
    kernel's checkout) has no key in its environment: not a secret, and not
    the run's own token. Environment variables reach every child process, so
    a build script or dependency of the kernel would see them (security
    hunt H, 2026-11-13, H2). The keys belong to the steps that only check
    out, save or report. (A later step of the same job still shares the
    machine with whatever the kernel's code left running: that is H3's
    larger fix, not this check's.)"""

    WORKFLOWS = NoNoisyKernelCheckout.WORKFLOWS
    KERNEL_CODE = re.compile(r"kernel_ci\.sh run\b|\bk/ci/|\bk/kernel/|cd k/kernel")
    KEY = re.compile(r"secrets\s*(?:\.|\[)|github\.token")

    @classmethod
    def steps(cls, lines):
        return re.split(r"(?m)^      - ", lines)[1:]

    def problems(self, name, text):
        out = []
        for job, lines in jobs(text).items():
            code = "\n".join(line for line in lines.split("\n") if not line.lstrip().startswith("#"))
            for step in self.steps(code):
                if self.KERNEL_CODE.search(step) and self.KEY.search(step):
                    first = step.split("\n")[0].strip()[:50]
                    out.append(f"{name} {job}: a step with a key runs kernel code ({first})")
        return out

    def test_every_workflow(self):
        found = []
        for name in sorted(os.listdir(self.WORKFLOWS)):
            with open(os.path.join(self.WORKFLOWS, name)) as f:
                found += self.problems(name, f.read())
        self.assertEqual(found, [])

    def test_the_check_catches_each_break(self):
        def wf(step):
            return "on: push\njobs:\n  a:\n    runs-on: x\n    steps:\n" + step
        good = "      - run: .github/scripts/kernel_ci.sh run rounds out k/kernel/x.sh\n"
        self.assertEqual(self.problems("w", wf(good)), [])
        keyed = "      - name: n\n        env:\n          K: ${{ secrets.KERNEL_READ }}\n        run: .github/scripts/kernel_ci.sh run rounds out k/kernel/x.sh\n"
        self.assertEqual(len(self.problems("w", wf(keyed))), 1)
        token = keyed.replace("secrets.KERNEL_READ", "github.token")
        self.assertEqual(len(self.problems("w", wf(token))), 1)
        direct = keyed.replace("kernel_ci.sh run rounds out k/kernel/x.sh", "k/ci/checks.sh full out")
        self.assertEqual(len(self.problems("w", wf(direct))), 1)
        # The same key beside a step that only saves is fine; and the later keyless step too.
        save = "      - env:\n          R: ${{ secrets.RESULTS_WRITE }}\n        run: .github/scripts/kernel_ci.sh save a out\n"
        self.assertEqual(self.problems("w", wf(save + good)), [])


class KernelScriptsStartThroughKernelCi(unittest.TestCase):
    """Test audit CI-5: every call of a kernel ci script (k/ci/NAME.sh) in a workflow starts through
    kernel_ci.sh run or bare, so it never sees a key nor the job's summary, output, env, path or state file."""

    WORKFLOWS = NoNoisyKernelCheckout.WORKFLOWS
    CALL = re.compile(r"\bk/ci/[a-z_-]+\.sh\b")

    def problems(self, name, text):
        out = []
        for n, line in enumerate(text.split("\n"), 1):
            code = line.split("#", 1)[0] if line.lstrip().startswith("#") else line
            for m in self.CALL.finditer(code):
                before = code[:m.start()]
                # "[ -x k/ci/x.sh ]" only tests the file is there: no kernel code runs.
                if re.search(r"\[ -[xf] $", before):
                    continue
                if not re.search(r"kernel_ci\.sh (?:run \S+ \S+ |bare )$", before):
                    out.append(f"{name}:{n}: {m.group(0)} not started through kernel_ci.sh run or bare")
        return out

    def test_every_workflow(self):
        found = []
        for name in sorted(os.listdir(self.WORKFLOWS)):
            with open(os.path.join(self.WORKFLOWS, name)) as f:
                found += self.problems(name, f.read())
        self.assertEqual(found, [])

    def test_the_check_catches_it(self):
        self.assertEqual(self.problems("w", '          .github/scripts/kernel_ci.sh bare k/ci/checks.sh full "$L" | x\n'), [])
        self.assertEqual(self.problems("w", '          .github/scripts/kernel_ci.sh run coverage "$L" k/ci/coverage.sh "$L"\n'), [])
        self.assertEqual(self.problems("w", '          [ -x k/ci/coverage.sh ] || exit 0\n'), [])
        self.assertEqual(self.problems("w", '          # k/ci/checks.sh full runs here\n'), [])
        self.assertEqual(self.problems("w", '          k/ci/checks.sh full "$L" | x\n'),
                         ["w:1: k/ci/checks.sh not started through kernel_ci.sh run or bare"])
        self.assertEqual(self.problems("w", '          parts=$(k/ci/parts.sh list)\n'),
                         ["w:1: k/ci/parts.sh not started through kernel_ci.sh run or bare"])
        self.assertEqual(self.problems("w", '          GITHUB_STEP_SUMMARY=x k/ci/mutants.sh plan\n'),
                         ["w:1: k/ci/mutants.sh not started through kernel_ci.sh run or bare"])


class SplitJobsHoldOnlyTheReadKey(unittest.TestCase):
    """Security hunt H3: a job that runs the kernel's code holds no key that can write anything. For the jobs already
    split (SPLIT, which grows as each job is), the only secret such a job may name is KERNEL_SOURCE (read-only on the
    kernel, which the code can read anyway), and no job naming a writing key runs kernel code."""

    SPLIT = {("kernel-ci.yml", job) for job in ("coverage", "checks-plan", "checks", "mutants-plan", "mutants-shard")} | {
        ("kernel-nightly.yml", job) for job in ("test", "test-second-leg", "mutants", "plants", "seeds")} | {
        ("kernel-fuzz.yml", "stl"), ("kernel-fuzz.yml", "kernel"),
        # The oracle (the kernel's prototypes/oracle) judging the app's own sessions and golden models.
        ("fuzz.yml", "sessions-oracle"), ("nightly.yml", "golden-step")}
    # The workflows whose every job is split: none of them holds a writing key beside kernel code.
    DONE = {name for name, _ in SPLIT}
    WRITING = {"RESULTS_WRITE", "KERNEL_STATUS", "KERNEL_READ", "MERGE_QUEUE_TOKEN"}
    KERNEL = re.compile(r"kernel_ci\.sh run\b|\bk/ci/|\bk/kernel/|cd k/kernel|\bk/prototypes/")

    def problems(self, name, text):
        out = []
        for job, lines in jobs(text).items():
            code = "\n".join(line for line in lines.split("\n") if not line.lstrip().startswith("#"))
            named = SecretsOnlyOnMain.secrets(code)
            runs_kernel = bool(self.KERNEL.search(code))
            if name in self.DONE and runs_kernel and named & self.WRITING:
                out.append(f"{name} {job}: runs kernel code beside {', '.join(sorted(named & self.WRITING))}")
            if (name, job) in self.SPLIT:
                if not runs_kernel:
                    out.append(f"{name} {job}: listed as a kernel-code job but runs none")
        return out

    def test_every_workflow(self):
        found = []
        for name in sorted(os.listdir(SecretsOnlyOnMain.WORKFLOWS)):
            with open(os.path.join(SecretsOnlyOnMain.WORKFLOWS, name)) as f:
                found += self.problems(name, f.read())
        self.assertEqual(found, [])

    def test_split_workflows_no_longer_use_the_old_all_in_one_key(self):
        for name in sorted(self.DONE):
            with open(os.path.join(SecretsOnlyOnMain.WORKFLOWS, name)) as f:
                self.assertNotIn("secrets.KERNEL_READ", f.read(), name)

    def test_the_check_catches_a_writing_key_in_a_nightly_test_leg(self):
        with open(os.path.join(SecretsOnlyOnMain.WORKFLOWS, "kernel-nightly.yml")) as f:
            text = f.read()
        self.assertEqual(self.problems("kernel-nightly.yml", text), [])
        # Put back what the leg held before the split: the save step's key.
        bad = text.replace("          PUBLIC: ${{ needs.plan.outputs.public }}\n",
                           "          PUBLIC: ${{ needs.plan.outputs.public }}\n          RESULTS_WRITE: ${{ secrets.RESULTS_WRITE }}\n", 1)
        self.assertNotEqual(bad, text)
        self.assertEqual(self.problems("kernel-nightly.yml", bad), ["kernel-nightly.yml test: runs kernel code beside RESULTS_WRITE"])

    def test_the_check_catches_a_writing_key_in_a_fuzzing_leg(self):
        with open(os.path.join(SecretsOnlyOnMain.WORKFLOWS, "kernel-fuzz.yml")) as f:
            text = f.read()
        self.assertEqual(self.problems("kernel-fuzz.yml", text), [])
        # Put back what the legs held before the split: the save step's key, in each leg.
        bad = text.replace("          PUBLIC: ${{ needs.plan.outputs.public }}\n",
                           "          PUBLIC: ${{ needs.plan.outputs.public }}\n          RESULTS_WRITE: ${{ secrets.RESULTS_WRITE }}\n")
        self.assertNotEqual(bad, text)
        self.assertEqual(self.problems("kernel-fuzz.yml", bad), [
            "kernel-fuzz.yml stl: runs kernel code beside RESULTS_WRITE",
            "kernel-fuzz.yml kernel: runs kernel code beside RESULTS_WRITE"])

    def test_the_check_counts_the_oracle_as_kernel_code(self):
        # The app's own workflows run the kernel's oracle (prototypes/oracle): the old all-in-one key back beside it is caught.
        with open(os.path.join(SecretsOnlyOnMain.WORKFLOWS, "fuzz.yml")) as f:
            text = f.read()
        self.assertEqual(self.problems("fuzz.yml", text), [])
        bad = text.replace("KERNEL_READ: ${{ secrets.KERNEL_SOURCE }}", "KERNEL_READ: ${{ secrets.KERNEL_READ }}", 1)
        self.assertNotEqual(bad, text)
        self.assertEqual(self.problems("fuzz.yml", bad), ["fuzz.yml sessions-oracle: runs kernel code beside KERNEL_READ"])

    def test_no_workflow_uses_the_old_all_in_one_key(self):
        # KERNEL_READ (kernel read + commit statuses) is retired: KERNEL_SOURCE and KERNEL_STATUS replaced it (H3).
        # A secret name can be spelled secrets.X or secrets['X'].
        old = re.compile(r"secrets\s*(?:\.\s*KERNEL_READ\b|\[\s*['\"]KERNEL_READ['\"]\s*\])")
        for name in sorted(os.listdir(SecretsOnlyOnMain.WORKFLOWS)):
            with open(os.path.join(SecretsOnlyOnMain.WORKFLOWS, name)) as f:
                self.assertIsNone(old.search(f.read()), name)
        for spelled in ("${{ secrets.KERNEL_READ }}", "${{ secrets['KERNEL_READ'] }}", '${{ secrets [ "KERNEL_READ" ] }}'):
            self.assertIsNotNone(old.search(spelled), spelled)
        self.assertIsNone(old.search("KERNEL_READ: ${{ secrets.KERNEL_SOURCE }}"))
        self.assertIsNone(old.search("${{ secrets.KERNEL_READER }}"))

    def test_the_check_catches_a_writing_key_beside_kernel_code(self):
        job = "on: push\njobs:\n  coverage:\n    runs-on: x\n    steps:\n      - run: .github/scripts/kernel_ci.sh run a d k/ci/x.sh\n"
        self.assertEqual(self.problems("kernel-ci.yml", job), [])
        bad = job + "      - env:\n          K: ${{ secrets.RESULTS_WRITE }}\n"
        self.assertEqual(self.problems("kernel-ci.yml", bad), ["kernel-ci.yml coverage: runs kernel code beside RESULTS_WRITE"])
        ok = job + "      - env:\n          K: ${{ secrets.KERNEL_SOURCE }}\n"
        self.assertEqual(self.problems("kernel-ci.yml", ok), [])


class LabelCheck(unittest.TestCase):
    """kernel-ci.yml's input check accepts the kernel repo's merge queue's
    label train-<number> beside pr-<number> and main, and nothing looser
    (the label becomes a folder name in kernel-results)."""

    def patterns(self):
        path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "workflows", "kernel-ci.yml")
        with open(path) as f:
            found = re.findall(r"\$LABEL =~ \^(\([^)]*\))\$", f.read())
        # keys, checks-plan, checks and the three jobs that hold RESULTS_WRITE and KERNEL_STATUS
        self.assertEqual(len(found), 6, "every job that uses the label has the input check")
        return found

    def test_accepted_and_refused(self):
        for pattern in self.patterns():
            for ok in ("pr-1", "pr-215", "train-7", "train-203", "main"):
                self.assertTrue(re.fullmatch(pattern, ok), ok)
            for bad in ("train-", "train-x", "train-1/../x", "pr-1 ", "trains-1", "train", "Main", "main2", "-1", ""):
                self.assertFalse(re.fullmatch(pattern, bad), bad)


def self_hosted_uses(texts):
    """Lines of a set of workflows ({file: text}) that could send a job to a
    self-hosted runner, as "file:line" strings; empty when none can."""
    found = []
    for name, text in sorted(texts.items()):
        for n, line in enumerate(text.split("\n"), 1):
            if not re.match(r"^\s*runs-on:", line):
                continue
            if re.search(r"self-hosted|home-7800x3d", line):
                found.append(f"{name}:{n}")
            # A runner named by a variable: only the paid hosted one's own name may pass.
            elif "vars." in line and not re.fullmatch(
                    r"\s*runs-on: \$\{\{ github\.event_name == 'workflow_dispatch' && vars\.KERNEL_CHECKS_RUNNER == 'spindle-8core' && 'spindle-8core' \|\| 'ubuntu-24\.04' \}\}", line):
                found.append(f"{name}:{n}")
    return found


class NoSelfHostedRunner(unittest.TestCase):
    """Self-hosted runners serve only the private kernel repo (2026-11-19): a
    public repo's workflow can be sent code by anyone, and a self-hosted
    runner runs it on its owner's machine. Their runner group refuses public
    repositories; this makes sure no workflow here even asks."""

    def texts(self):
        root = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "workflows")
        out = {}
        for f in sorted(os.listdir(root)):
            if f.endswith((".yml", ".yaml")):
                with open(os.path.join(root, f)) as fh:
                    out[f] = fh.read()
        return out

    def test_every_workflow(self):
        texts = self.texts()
        self.assertIn("vars.KERNEL_CHECKS_RUNNER == 'spindle-8core'", texts["kernel-ci.yml"])
        self.assertEqual(self_hosted_uses(texts), [])

    def test_the_check_catches_each_way_in(self):
        for line in ("    runs-on: self-hosted",
                     "    runs-on: [self-hosted, linux]",
                     "    runs-on: home-7800x3d",
                     "    runs-on: ${{ vars.KERNEL_CHECKS_RUNNER || 'ubuntu-24.04' }}",
                     "    runs-on: ${{ github.event_name == 'workflow_dispatch' && vars.KERNEL_CHECKS_RUNNER || 'ubuntu-24.04' }}"):
            self.assertEqual(self_hosted_uses({"a.yml": "jobs:\n  x:\n" + line + "\n"}), ["a.yml:3"], line)
        self.assertEqual(self_hosted_uses({"a.yml": "jobs:\n  x:\n    runs-on: ubuntu-24.04\n"}), [])


if __name__ == "__main__":
    unittest.main()
