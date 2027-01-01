"""One GitHub issue per kind of problem random testing finds.

Called by collect-results.sh after a "Random testing" run is on the
test-results branch (with the golden models' golden/seed-golden-<seed>/
golden-report.txt: one kind per failing model, step 28b; and the monkey's
monkey/seed-monkey-<seed>/monkey-report.txt: one kind per failing seed, hunt 3f), and by collect-fuzz.sh after a "Fuzzing" run (its
fuzz-<target>/seed-<seed>/fuzz-report.txt: one kind per failure line). Every failure folder the run produced (endless.sh's
seed-<seed>/: the harness report, the OpenCascade disagreements,
the devious parts' output and the boolean leg's output and judge, issue #22) is
reduced to its kinds: a harness failure's kind is the operation and the
message with every number replaced by #, an oracle disagreement's kind is
the shape, whether its profile has arcs, and which check failed. So a
thousand rotations that drift by different amounts are one kind, and a
rotation that drifts and an extrusion with the wrong volume are two.

Each kind has one issue, labelled `random-testing` and found again by a
marker in its body (the kind's hash), so issues never pile up:
- a kind with no issue gets a new one, with an example and how to replay it;
- an open issue gets one comment per run listing the new seeds;
- an issue closed as fixed is reopened if the kind comes back on main (a
  branch may not have the fix yet, so there it only gets a comment);
- an issue closed as not planned (a known OpenCascade weakness, say) is
  left alone;
- one run opens at most MAX_NEW issues; the rest wait in one issue
  listing them (`cap`);
- every issue it files or updates is locked, so strangers can't comment on
  it (Claude sessions read these issues; see `lock`).

Failures that leave no failure folder are filed too (`check_kinds`, from
the run's reports and its jobs' results in JOBS): a journey that FAILs, an
UNEXPLAINED TypeScript mutant, a whole-kernel mutants shard that stopped
with an error, and any job that went red without reporting anything more
specific (a fuzzer that crashed or ran out of time, a golden run that
stopped). Before 2026-10-28 only failure folders filed anything, so these
went red on the Actions tab and nowhere else.

`kinds_of`, `check_kinds`, `plan` and `cap` are pure (tested in test_file_issues.py); `run` does
the `gh` calls.

Where issues go (owner, 2026-12-11): only into a private tracker
(PRIVATE_TRACKERS), named by GH_REPO, never into the public app repository.
Sites scrape public issues and show half-triaged bot findings as product
failures, and the findings may name engine internals. `tracker` refuses
loudly (NoPrivateTracker, exit 3, nothing filed) when GH_TOKEN is set without
GH_REPO (gh would file into the repository the workflow runs in), when
GH_REPO is not a private tracker, or when GH_REPO is set but its token is
missing (a secret not added yet): a missing secret is never a quiet night.
RESULTS_REPO names the repository whose test-results branch the issues link
to (the public app's results, linked from the private issue); GH_REPO when unset.

Usage: file_issues.py <incoming dir> [--dry-run]; needs RUN_URL, COMMIT,
BRANCH, and GH_TOKEN with GH_REPO for `gh` (with neither, it prints what it would do).
"""

import glob
import hashlib
import json
import os
import re
import subprocess
import sys
from urllib.parse import quote

LABEL = "random-testing"
MARK = "<!-- random-testing-kind: {} -->"
MARK_RE = re.compile(r"<!-- random-testing-kind: ([0-9a-f]+) -->")
MAX_SEEDS = 10  # listed per comment; the rest are counted
NUMBER = re.compile(r"[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?|\binf\b|\bNaN\b")


def numbers_out(text):
    return NUMBER.sub("#", text)


# A kind names no sizes, so a kind closed as not planned (OpenCascade's own
# rounding, say) would also hide a later error of the same shape and check
# a thousand times bigger, for ever (test audit E-9). Such an error is its
# own kind: more than FAR_MM apart, or more than FAR_TIMES its allowance.
FAR_MM = 1.0
FAR_TIMES = 1e4
FAR = " (far off: over 1 mm or 10,000 times its allowance)"
PAIRS = (r"fission (\S+?),? occ (\S+?)(?:,|$)", r"read (\S+?) from the file, exact (\S+?),", r"occ (\S+?), exact (\S+?)(?:,|$)",
         r"changed (\S+) → (\S+)")


def far_off(line):
    """Whether a reported error is far off: the first pair of values it
    compares (fission/occ, OpenCascade's reading/exact, before → after) more
    than FAR_MM apart, or more than FAR_TIMES the allowance it states."""
    allowed = re.search(r"allowed (\S+?)(?:[,)\s]|$)", line)
    for pattern in PAIRS:
        m = re.search(pattern, line)
        if not m:
            continue
        try:
            gap = abs(float(m.group(1)) - float(m.group(2)))
            limit = min(FAR_MM, FAR_TIMES * float(allowed.group(1))) if allowed else FAR_MM
        except ValueError:
            return False
        return gap > limit
    return False


def harness_kinds(report):
    """Kinds of the failures in a harness report.txt: one per failing seed,
    from lines like '  seed 0x..: step 3 (Rotate { .. }): message (minimal
    chain: 3 ops)'."""
    kinds = []
    for line in report.splitlines():
        m = re.match(r"\s*seed 0x[0-9a-f]+: step \d+ \((.*)$", line)
        if not m:
            continue
        rest = m.group(1)
        op, _, msg = rest.partition("): ")
        name = re.match(r"[A-Za-z ]*[A-Za-z]", op)
        name = name.group(0).strip() if name else "?"
        if name == "Add":
            shape = re.search(r"shape: (\w+)", op)
            name = f"Add {shape.group(1)}" if shape else name
        msg = re.sub(r"\s*\(minimal chain: \d+ ops?\)\s*$", "", msg)
        kinds.append((f"harness, {name}: {numbers_out(msg).strip()[:120]}{FAR if far_off(msg) else ''}", line.strip()))
    return kinds


def shape_name(shape):
    (kind, p), = shape.items()
    if kind != "Extrude":
        return kind
    rings = [p["outer"]] + p.get("holes", [])
    curved = any("Circle" in r or any(float(b) != 0.0 for b in r["Path"]["bulges"]) for r in rings)
    return "Extrude with arcs" if curved else "Extrude"


def oracle_kinds(disagreements):
    """Kinds in compare.py's disagreements file: blocks of 'line N: {shape}'
    followed by indented 'check: details' lines."""
    kinds = []
    shape = None
    for line in disagreements.splitlines():
        if line.startswith("line "):
            try:
                shape = shape_name(json.loads(line.split(": ", 1)[1]))
            except Exception:  # an older or broken line: still a disagreement
                shape = "?"
            first = line
        elif not line.startswith(" "):
            # "occ-rounding, line N": only OpenCascade was off the exact
            # value, which is not a SpindleLabs problem.
            shape = None
            if line.startswith("oracle crashed"):
                kinds.append(("OpenCascade oracle crashed", line))
        elif line.strip() and shape is not None:
            check = line.strip().split(":", 1)[0]
            # "bounds x" (older runs) or "bounds highest x": one check.
            check = re.sub(r"^bounds ((lowest|highest) )?[xyz]$", "bounds", check)
            kinds.append((f"OpenCascade disagrees, {shape}: {check}{FAR if far_off(line) else ''}", f"{first[:300]}\n  {line.strip()}"))
    return kinds


FUZZ_TARGETS = {
    "STL reader fuzzing": "STL reader",
    "Project loader fuzzing": "project loader",
    "Sketch-extrude sessions": "sketch-extrude sessions",
    # packages/testing/fuzz/timeline.ts (step 25b3)
    "Timeline sessions": "timeline sessions",
    # packages/testing/fuzz/face-stack.ts (stacked face sketches)
    "Stacked face sketches": "stacked face sketches",
    # packages/testing/fuzz/press-pairs.ts (quick presses judged against the same presses made slowly)
    "Quick presses": "quick presses",
    # the kernel's coverage-guided fuzzing targets
    "Kernel extrude fuzzing": "kernel's extrude",
    "Kernel sketch fuzzing": "kernel's sketch outline",
    "Kernel placed fuzzing": "kernel's moves and turns",
    "Kernel boolean fuzzing": "kernel's booleans",
    "Kernel solve fuzzing": "kernel's sketch solver",
    "Kernel regions fuzzing": "kernel's sketch regions",
    "Kernel brep_cache fuzzing": "kernel's saved-shapes reader",
    # .github/scripts/fuzz_matrix.py (every target in the nightly matrix)
    "Kernel fuzz matrix check": "kernel's list of fuzz targets",
}


def fuzz_kinds(report):
    """Kinds in a fuzzer's fuzz-report.txt (the kernel's STL fuzzer,
    packages/testing/src/project-fuzz.ts, packages/testing/fuzz/sketch-extrude.ts,
    packages/testing/fuzz/timeline.ts, packages/testing/fuzz/face-stack.ts): a first line naming the target,
    then one 'failure: <kind> | <case and input>' line per kind, each
    already one example; numbers are taken out as for the harness."""
    lines = report.splitlines()
    target = next((name for head, name in FUZZ_TARGETS.items() if lines and lines[0].startswith(head)), "?")
    kinds = []
    for line in lines[1:]:
        if line.startswith("failure: "):
            kind = line[len("failure: "):].split(" | ", 1)[0]
            kinds.append((f"fuzzing the {target}: {numbers_out(kind).strip()[:150]}", line))
    return kinds


def golden_kinds(report):
    """Kinds in the golden models' golden-report.txt (packages/testing/src/
    golden-night.ts, step 28b): one 'failure: <model>: <first problem> |
    <the rest>' line per failing model, numbers taken out as for the
    harness, so one wrong volume on many nights is one kind."""
    kinds = []
    for line in report.splitlines()[1:]:
        if line.startswith("failure: "):
            kind = line[len("failure: "):].split(" | ", 1)[0]
            kinds.append((f"golden model {numbers_out(kind).strip()[:150]}", line))
    return kinds


def monkey_kinds(report):
    """Kinds in the nightly monkey's monkey-report.txt (.github/scripts/
    monkey_night.py, hunt 3f): one 'failure: <check>: <message> | <where>'
    line per failing seed; numbers taken out as for the harness, so a page
    4 px or 6 px too wide is one kind."""
    kinds = []
    for line in report.splitlines()[1:]:
        if line.startswith("failure: "):
            kind = line[len("failure: "):].split(" | ", 1)[0]
            kinds.append((f"monkey {numbers_out(kind).strip()[:150]}", line))
    return kinds


def devious_kinds(output):
    """Kinds in devious-output.txt (the kernel's endless run of its
    devious parts, issue #315): one per failing case, from
    lines like 'case 882 (FISSION_SEED=.. FISSION_DEVIOUS_CASE=882),
    case-882-from-random-16: refused: <message>; expected Builds', the
    part's name and every number taken out; one for a starting part the
    kernel and the clearance model measure differently; and one for a run
    that panicked without naming a case."""
    kinds = []
    for line in output.splitlines():
        m = re.match(r"case \d+ \(FISSION_SEED=\d+ FISSION_DEVIOUS_CASE=\d+\), [^:]+: (.*)$", line)
        if m:
            kinds.append((f"devious part {numbers_out(m.group(1)).strip()[:150]}", line))
        elif "the kernel refuses it below a thinnest feature of" in line:
            kinds.append(("devious generator: the kernel and the model measure a starting part's thinnest feature differently", line))
    if not kinds and "panicked" in output:
        tail = [l for l in output.splitlines() if l.strip()][-3:]
        kinds.append(("devious generator crashed", "\n".join(tail)))
    return kinds


def boolean_kinds(output):
    """Kinds in booleans-output.txt (the boolean leg of a random-testing
    round, issue #22): the boolean chains' failing cases, read like the
    harness's report.txt; and every test that panicked with a message no
    case line explains, named by its test with the numbers taken out."""
    kinds = [(f"boolean chains, {k.removeprefix('harness, ')}", line) for k, line in harness_kinds(output)]
    lines = output.splitlines()
    for i, line in enumerate(lines):
        m = re.match(r"thread '([^']+)'.* panicked at ", line)
        if not m:
            continue
        after = [l.rstrip() for l in lines[i + 1:i + 6] if l.strip() and not l.startswith("note: run with")]
        msg = after[0].strip() if after else ""
        if kinds and msg.startswith("Stateful kernel test:"):
            continue  # the chains' own summary: their cases are kinds already
        kinds.append((f"boolean test {m.group(1)}: {numbers_out(msg).strip()[:150]}", "\n".join([line] + after[:4])))
    return kinds


def judge_kinds(judge):
    """Kinds in booleans-judge.txt (the judge's verdict on the kernel's
    boolean answers, issue #22): one per indented 'line N (<family and
    case> at <size>, <op>): <what differs>' line, the size and numbers
    taken out (a case's own too), so
    one disagreement at every scale is one kind."""
    kinds = []
    for line in judge.splitlines():
        m = re.match(r"\s+line \d+ \((.+?)(?: at [^,]+)?, (\w+)\): (.*)$", line)
        if m:
            what = f"{numbers_out(m.group(1))}, {m.group(2)}: {numbers_out(m.group(3)).strip()}"[:150]
            kinds.append((f"boolean judge disagrees, {what}", line.strip()))
    return kinds


# The output each leg of a round leaves when it fails, read for a crash
# without a report: the leg that failed, not the harness that passed.
LEG_OUTPUTS = (("booleans-output.txt", "boolean tests"), ("devious-output.txt", "devious parts"), ("harness-output.txt", "harness"))


def kinds_of(folder_files):
    """{kind: example} for one failure folder, given {file name: text}."""
    found = []
    if "fuzz-report.txt" in folder_files:
        found += fuzz_kinds(folder_files["fuzz-report.txt"])
    if "golden-report.txt" in folder_files:
        found += golden_kinds(folder_files["golden-report.txt"])
    if "monkey-report.txt" in folder_files:
        found += monkey_kinds(folder_files["monkey-report.txt"])
    if "report.txt" in folder_files:
        found += harness_kinds(folder_files["report.txt"])
    if "oracle-disagreements.txt" in folder_files:
        found += oracle_kinds(folder_files["oracle-disagreements.txt"])
    if "devious-output.txt" in folder_files:
        found += devious_kinds(folder_files["devious-output.txt"])
    if "booleans-output.txt" in folder_files:
        found += boolean_kinds(folder_files["booleans-output.txt"])
    if "booleans-judge.txt" in folder_files:
        found += judge_kinds(folder_files["booleans-judge.txt"])
    # A leg died before writing a report (a crash outside a case): the
    # first leg in LEG_OUTPUTS whose output is there (each but the
    # harness's is kept only when that leg failed).
    leg = next((l for l in LEG_OUTPUTS if l[0] in folder_files), None)
    if not found and leg:
        tail = [l for l in folder_files[leg[0]].splitlines() if l.strip()][-3:]
        found.append((f"{leg[1]} crashed without a report", "\n".join(tail)))
    out = {}
    for kind, example in found:
        out.setdefault(kind, example)
    return out


# Which artifact folders each job of the four workflows writes, so a red
# job whose folders gave a kind already isn't filed twice. A job missing
# here is always filed when it goes red. A name ending in "-" is a matrix
# job's legs (each leg its own folder); any other names one folder exactly,
# so "fuzz-sessions" is not "fuzz-sessions-oracle" (weak-spot hunt 10-29).
JOB_DIRS = {
    "journeys": ("journeys",), "golden": ("golden",), "golden-step": ("golden",), "monkey": ("monkey",), "ts-mutants": ("ts-mutants-",), "ts-mutants-design": ("ts-mutants-design",),
    "project": ("fuzz-project",), "sessions": ("fuzz-sessions",), "sessions-oracle": ("fuzz-sessions-oracle",), "timeline": ("fuzz-timeline",), "stack": ("fuzz-stack",), "presses": ("fuzz-presses",),
    "test": ("endless-a-",), "test-second-leg": ("endless-b-",), "mutants": ("mutants-",), "plants": ("plants-",),
    "stl": ("fuzz-stl",), "kernel": ("fuzz-kernel-",), "seeds": ("seeds",), "app-plants": ("app-plants",),
}


def job_dir(d, prefixes):
    """Whether incoming folder `d` is one of a job's (JOB_DIRS)."""
    return any(d.startswith(p) if p.endswith("-") else d == p for p in prefixes)
# cargo mutants: 0 all caught, 2 some missed (filed as new survivors), 3
# some timed out; 124/130 the shard was cut off at the deadline (expected).
MUTANTS_FINE = {"0", "2", "3", "124", "130"}
# The kernel's ci/plants.py: each problem line's verdict, as it prints it.
PLANT_PROBLEMS = ("MISSED", "DOES NOT BUILD", "WRONG FAILURE", "NO LONGER APPLIES", "RED UNPLANTED", "NOT JUDGED")


def seed_kinds(text):
    """The nightly seeds job (test audit SF-2): the slicer's and the stress
    solver's tests with a fresh seed. One kind per failing test (or per suite
    that failed with no test named: it didn't build, or ran out of time), with
    the seed in the example so the failure replays (FISSION_SEED). Its text:
    "seed N", then "CRATE PASS|FAIL" with a "  failed TEST" line per failure."""
    seed = re.search(r"^seed (\d+)$", text, re.M)
    seed = seed.group(1) if seed else "unknown"
    found, crate, named = [], None, False
    for line in text.splitlines() + ["END"]:
        m = re.match(r"^(\w+) (PASS|FAIL)$", line)
        if (m or line == "END") and crate and not named:
            found.append((f"check {crate} tests with a fresh seed: failed with no test named", f"FISSION_SEED={seed}: {crate} failed"))
        if m:
            crate, named = (m.group(1), False) if m.group(2) == "FAIL" else (None, True)
        elif line.startswith("  failed ") and crate:
            named = True
            test = line[len("  failed "):].strip()
            found.append((f"check {crate} tests with a fresh seed: {test[:150]}", f"FISSION_SEED={seed}: {crate} {test}"))
    return found


def plant_kinds(text):
    """One kind per problem line of the weekly planted-bugs run (test audit
    E-2), named by its verdict and plant (or test), the reason after it
    left out: "MISSED         a: b" -> "check planted bugs: missed: a: b"."""
    found = []
    for line in text.splitlines():
        for verdict in PLANT_PROBLEMS:
            if line.startswith(verdict + " "):
                what = line[len(verdict):].strip()
                if verdict == "NO LONGER APPLIES":
                    what = what.rpartition(": its text is found")[0] or what
                else:
                    what = re.sub(r" \((red, but without|the planted text|its test is red).*\)$", "", what)
                found.append((f"check planted bugs: {verdict.lower()}: {what[:150]}", line))
    return found


# The ts-mutants matrix in nightly.yml, design's legs as the one target their joined report is (a test keeps the two
# the same): every leg runs whenever the job does.
TS_MUTANT_TARGETS = ("core", "design", "storage", "account", "model", "svg", "viewport", "ai", "naming", "combine", "print",
                     "solid", "slice", "kernel", "testlab")


# The app-plants job's three reports (nightly.yml), each step's output in full: the planted model bugs
# (packages/testing/planted/run.ts), the monkey's plants (e2e/monkey-plants.mjs) and the soak's
# (e2e/soak-plants.mjs). Each prints a last line saying whether all were caught; a report without
# one stopped first (a crash, a time limit, the runner shut down).
APP_PLANT_REPORTS = {
    "planted.txt": ("planted model bugs", r"^(all \d+ caught as recorded|\d+ of \d+ not caught as recorded)$"),
    "monkey.txt": ("the monkey's planted bugs", r"^plants: (all \d+ caught|\d+ of \d+ missed)$"),
    "soak.txt": ("the soak's planted bugs", r"^(PASS|FAIL) soak plants: \d+ of \d+ caught$"),
}


def app_plant_kinds(name, text):
    """Kinds from one app-plants report (issue #908: the job went red and was filed with nothing more
    specific, though its log named the plant every time): one per plant not caught as recorded, named
    by the plant, and one when the report has no last line. Returns (kinds, finished)."""
    what, done = APP_PLANT_REPORTS[name]
    found = []
    for line in text.splitlines():
        m = None
        if name == "planted.txt":
            m = re.match(r"^WRONG\s+([\w-]+): (.*)$", line)
        elif name == "monkey.txt":
            m = re.match(r"^([\w-]+): (MISSED in \d+ seeds.*)$", line)
        elif name == "soak.txt":
            m = re.match(r"^MISSED ([\w-]+) (.*)$", line)
        if m:
            found.append((f"check app plants: {what}: {m.group(1)} not caught as recorded", line[:300]))
    finished = re.search(done, text, re.M) is not None
    if not finished:
        tail = [l for l in text.splitlines() if l.strip()][-3:]
        found.append((f"check app plants: {what} stopped before saying whether all were caught", "\n".join(tail) or "(no output)"))
    return found, finished


def check_kinds(reports, jobs, explained_dirs, present_dirs=()):
    """Kinds for failures without a failure folder. reports: {path in the
    incoming folder: text} for journeys/report.txt, journeys/soak.json,
    ts-mutants-*/<t>.txt, mutants-*/exit-code.txt and any leg's
    job-status.txt (its own result: "success" makes it clean); jobs: {job: result}
    (the workflow's `needs`); explained_dirs: the incoming folders whose
    failure folders gave a kind; present_dirs: every incoming folder, so a
    red matrix job's leg that left a folder with no kind is still filed when
    a sibling leg's folder gave one. Returns [(kind, example)], each kind
    starting "check "."""
    kinds = []
    dirs_with_kinds = set(explained_dirs)
    clean_dirs = set()  # folders whose own report says that leg finished with nothing to file (issue #199)
    for path, text in sorted(reports.items()):
        top = path.split("/")[0]
        found = []
        if path == "journeys/report.txt":
            lines = text.splitlines()
            for i, line in enumerate(lines):
                if line.startswith("FAIL "):
                    detail = [l for l in lines[i + 1:i + 4] if l.startswith("  ")]
                    found.append((f"check journeys: {numbers_out(line[len('FAIL '):]).strip()[:150]}", "\n".join([line, *detail])))
        elif top.startswith("ts-mutants-"):
            # One kind per mutated file, with every survivor in it listed in the example: a night that first mutates
            # new code finds dozens at once, and one issue per survivor buried everything else (100 issues on
            # 2026-10-30). A stale explained.json entry is a kind too (it turns the job red on its own).
            per_file = {}
            for line in text.splitlines():
                m = re.match(r"UNEXPLAINED survivor at (.+?):\d+: ", line)
                if m:
                    per_file.setdefault(f"survivors no test kills in {m.group(1)}", []).append(line)
                elif line.startswith("explained.json lists"):
                    path = line.partition("): ")[2].partition(" | ")[0] or "?"
                    per_file.setdefault(f"explained.json lists mutants that no longer survive in {path}", []).append(line)
            found += [(f"check TypeScript mutants: {what}", "\n".join(lines)) for what, lines in per_file.items()]
            # check.mjs prints "<target>: N survivors, all explained: true" only at the end of a leg that passed.
            if not per_file and re.search(r"^[a-z]+: \d+ survivors, all explained: true$", text, re.M):
                clean_dirs.add(top)
            elif not per_file and not re.search(r"^[a-z]+: \d+ survivors, all explained: (true|false)$", text, re.M):
                # Stryker stopped before check.mjs ran: the leg's last lines say why (issue #199).
                tail = [l for l in text.splitlines() if l.strip()][-3:]
                found.append((f"check TypeScript mutants: the {top[len('ts-mutants-'):]} leg stopped before its report",
                              "\n".join(tail) or "(no output: Stryker stopped before its first line)"))
        elif path == "journeys/soak.json":
            # The long-session soak runs in the journeys job: each problem it judged is a kind, so a soak failure on a
            # night with a journey FAIL is filed too (it was hidden by it, weak-spot hunt 10-29).
            try:
                soak = json.loads(text)
            except json.JSONDecodeError:
                soak = {}
            for problem in soak.get("problems", []) if isinstance(soak, dict) else []:
                found.append((f"check soak: {numbers_out(str(problem)).strip()[:150]}", f"seed {soak.get('seed')}: {problem}"))
        elif top.startswith("mutants-") and path.endswith("/exit-code.txt"):
            code = text.strip()
            if code not in MUTANTS_FINE:
                why = "the unmutated tests failed" if code == "4" else "the rotation stood still (units begun, no mutant tested)" if code == "5" else f"cargo mutants stopped with exit code {code}"
                found.append((f"check whole-kernel mutants: {why}", f"{top}: exit code {code}"))
            else:
                clean_dirs.add(top)
        elif top.startswith("plants-") and path.endswith("/plants.txt"):
            found += plant_kinds(text)
            if not found and re.search(r"^\d+ plants run, 0 problems$", text, re.M):
                clean_dirs.add(top)
        elif top == "app-plants" and path.split("/")[-1] in APP_PLANT_REPORTS:
            found += app_plant_kinds(path.split("/")[-1], text)[0]
        elif path == "seeds/seeds.txt":
            found += seed_kinds(text)
            if not found and re.search(r"^\w+ PASS$", text, re.M):
                clean_dirs.add(top)
        elif path.endswith("/job-status.txt") and path.count("/") == 1:
            # A matrix leg's own result, written by its save step (the job's result in JOBS is one for every leg):
            # a leg that passed is clean beside a sibling leg that failed (kernel-results #25).
            if text.strip() == "success":
                clean_dirs.add(top)
        if found:
            dirs_with_kinds.add(top)
            kinds += found
    if jobs.get("ts-mutants") == "failure" and present_dirs:
        # A leg whose runner shut down (out of memory: testlab's four test processes at 3.5 GB each, issue #199) uploads
        # nothing, and a sibling leg's kind hid it: the job was "explained" and the dead leg never filed.
        for target in TS_MUTANT_TARGETS:
            if f"ts-mutants-{target}" not in present_dirs:
                dirs_with_kinds.add(f"ts-mutants-{target}")
                kinds.append((f"check TypeScript mutants: the {target} leg left no report",
                              f"ts-mutants ({target}): no ts-mutants-{target} folder came in; its runner shut down (most "
                              "often out of memory) or the job ran out of time before its upload; its log says which"))
    for job, result in sorted(jobs.items()):
        # Not "cancelled": a run stopped or replaced by a newer one cancels every job, and isn't a failure to file.
        if result != "failure":
            continue
        prefixes = JOB_DIRS.get(job, ())
        # Explained when one of its folders gave a kind and none of its folders that came in gave none (a matrix leg
        # that crashed beside a leg that found something was hidden, weak-spot hunt 10-29). A leg whose own report
        # says it passed isn't silent: it is why the job's other legs failed (issue #199).
        silent = sorted(d for d in present_dirs if job_dir(d, prefixes) and d not in dirs_with_kinds | clean_dirs)
        if prefixes and any(job_dir(d, prefixes) for d in dirs_with_kinds) and not silent:
            continue
        example = f"job {job}: {result}" + (f" (no kind from {', '.join(silent)})" if silent and prefixes else "")
        kinds.append((f"check the {job} job failed with nothing more specific reported", example))
    return kinds


def read_checks(incoming):
    """({path: text} of the reports `check_kinds` reads, {job: result} from
    JOBS, the workflow's `toJSON(needs)`)."""
    reports = {}
    for run in sorted(os.listdir(incoming)) if os.path.isdir(incoming) else []:
        d = os.path.join(incoming, run)
        if not os.path.isdir(d):
            continue
        names = []
        if run == "journeys":
            names = ["report.txt", "soak.json"]
        elif run.startswith("ts-mutants-"):
            names = [f for f in sorted(os.listdir(d)) if f.endswith(".txt")]
        elif run.startswith("mutants-"):
            names = ["exit-code.txt"]
        elif run.startswith("plants-"):
            names = ["plants.txt"]
        elif run == "seeds":
            names = ["seeds.txt"]
        elif run == "app-plants":
            names = sorted(APP_PLANT_REPORTS)
        names = names + ["job-status.txt"]
        for f in names:
            p = os.path.join(d, f)
            if os.path.isfile(p):
                with open(p, errors="replace") as fh:
                    reports[f"{run}/{f}"] = fh.read()
    try:
        needs = json.loads(os.environ.get("JOBS") or "{}")
    except json.JSONDecodeError:
        needs = {}
    jobs = {j: (v.get("result") if isinstance(v, dict) else v) for j, v in needs.items()} if isinstance(needs, dict) else {}
    return reports, jobs


def key(kind):
    return hashlib.sha1(kind.encode()).hexdigest()[:12]


def plan(found, issues, branch, predates=lambda issue: False):
    """What to do for this run. found: {kind: [(seed, example), ...]};
    issues: [{number, state, stateReason, body}] already labelled. Returns a
    list of ('create', kind, None) / ('comment', kind, number) /
    ('reopen', kind, number) / ('old', kind, number). `predates(issue)`: the
    run tested code older than that closed issue's closing, so a kind closed
    as fixed only gets a comment ('old') instead of being reopened (SL #430
    and #484, 11-11: runs that started before the fix merged reopened them)."""
    by_key = {}
    for issue in issues:
        m = MARK_RE.search(issue.get("body") or "")
        # The newest issue of a kind wins if there are ever two.
        if m and (m.group(1) not in by_key or issue["number"] > by_key[m.group(1)]["number"]):
            by_key[m.group(1)] = issue
    actions = []
    for kind in sorted(found):
        issue = by_key.get(key(kind))
        if issue is None:
            actions.append(("create", kind, None))
        elif issue["state"] == "OPEN":
            actions.append(("comment", kind, issue["number"]))
        elif (issue.get("stateReason") or "").upper() == "NOT_PLANNED":
            continue
        elif branch == "main":
            actions.append(("old" if predates(issue) else "reopen", kind, issue["number"]))
        else:
            actions.append(("comment", kind, issue["number"]))
    return actions


MAX_NEW = 10  # issues one run may open; the rest wait in one issue (OVERFLOW) and are filed on later nights
OVERFLOW = "check more new kinds of problem than one night files"


def cap(actions, found, issues, branch):
    """Keep a run from flooding the issue list: past MAX_NEW new kinds, the
    first MAX_NEW - 1 (problems in the app before TypeScript mutants, which
    only say a test is missing) are filed and the rest are listed in one
    OVERFLOW issue; they get their own issues on a later night if they are
    still there. Returns (actions, found) with OVERFLOW added when needed."""
    creates = sorted((kind for action, kind, _ in actions if action == "create"),
                     key=lambda kind: (kind.startswith("check TypeScript mutants"), kind))
    if len(creates) <= MAX_NEW:
        return actions, found
    waiting = creates[MAX_NEW - 1:]
    found = {**found, OVERFLOW: [("run", f"{len(creates)} new kinds of problem in this run; the first {MAX_NEW - 1} "
                                         f"have issues, these {len(waiting)} wait for a later night:\n"
                                         + "\n".join(f"- {kind}" for kind in waiting))]}
    kept = [a for a in actions if not (a[0] == "create" and a[1] in waiting)]
    return kept + plan({OVERFLOW: found[OVERFLOW]}, issues, branch), found


def seed_list(seeds, where="failures"):
    shown = [f"- `{s}` ({where}/seed-{s}/)" for s in seeds[:MAX_SEEDS]]
    if len(seeds) > MAX_SEEDS:
        shown.append(f"- and {len(seeds) - MAX_SEEDS} more")
    return "\n".join(shown)


MAX_EXAMPLE = 4000  # characters of the example shown in an issue


def fenced(text):
    """text as a Markdown code block it can't break out of: the fence is
    longer than any run of backticks inside (the text comes from the code
    under test, so it could otherwise close the block and add Markdown or
    @mentions to the issue). Long text is cut to MAX_EXAMPLE characters."""
    if len(text) > MAX_EXAMPLE:
        text = text[:MAX_EXAMPLE] + "\n(cut; the whole report is on the test-results branch)"
    longest = max((len(m) for m in re.findall(r"`+", text)), default=0)
    fence = "`" * max(3, longest + 1)
    return f"{fence}\n{text}\n{fence}"


def attachments(incoming, seed, where, repo):
    """Markdown showing a failure's bodies, for its issue: a picture of its
    first 3D dump (dump_pictures.sh) and links to that dump's STEP and OBJ
    files, where collect puts them on the test-results branch
    (<where>/seed-<seed>/failure-dumps/<dump>/). "" when the seed's
    incoming folder has no dump, or with no repo to link to."""
    if not repo:
        return ""
    dumps = sorted(glob.glob(os.path.join(glob.escape(incoming), "*", f"seed-{glob.escape(seed)}", "failure-dumps", "*", "")))
    if not dumps:
        return ""
    dump = dumps[0].rstrip(os.sep)
    name = os.path.basename(dump)
    base = f"https://github.com/{repo}/blob/test-results/{where}/seed-{quote(seed)}/failure-dumps/{quote(name)}/"
    files = set(os.listdir(dump))
    stems = sorted({os.path.splitext(f)[0] for f in files if f.endswith((".step", ".obj"))}, key=str.lower)
    links = [f"[{f}]({base}{quote(f)})" for stem in stems for f in (f"{stem}.step", f"{stem}.obj") if f in files]
    if "index.html" in files:
        links.append(f"[the 3D page]({base}index.html) (download it and open it in a browser)")
    lines = []
    if "picture.png" in files:
        lines += [f"![a picture of {name}]({base}picture.png?raw=true)", ""]
    if links:
        lines.append("Its bodies, to open in a CAD program (STEP) or a mesh viewer (OBJ): " + " · ".join(links))
    return "\n".join(lines)


def texts(action, kind, hits, run_url, commit, branch):
    """(title, body) for a create; body for a comment or reopen."""
    seeds = [s for s, _ in hits]
    seed, example = hits[0]
    where = f"run {run_url}, commit {commit} on {branch}"
    if action == "create" and kind.startswith("fuzzing the "):
        body = (
            f"{MARK.format(key(kind))}\n"
            f"Fuzzing found a new kind of problem ({where}).\n\n"
            f"**Kind:** {kind}\n\n"
            f"Example (seed `{seed}`):\n{fenced(example)}\n\n"
            f"Seen in {len(seeds)} round(s):\n{seed_list(seeds, 'fuzz/failures')}\n\n"
            "Each folder is on the test-results branch: fuzz-report.txt lists every kind the round found, "
            "and input-<case> is the failing input, shrunk. Make the input a regression test first "
            "(kernel/tests/regressions/fuzz-stl/*.stl or packages/testing/test/regressions/project-fuzz/*.json "
            "are replayed by every test run), then fix it. Replay a whole round: in kernel/, "
            "`FISSION_SEED=<seed> FISSION_FUZZ_SECONDS=1 cargo test --test fuzz_stl fuzz_stl_random -- --nocapture`; "
            "for the project loader, `FISSION_SEED=<seed> FISSION_FUZZ_SECONDS=1 npm run fuzz -w @fission/testing`. "
            "For the kernel's coverage-guided targets, copy the input into kernel/tests/regressions/libfuzzer/<target>/ "
            "(`cargo test --test fuzz_corpus` replays it on stable Rust) or run it alone with "
            "`cargo +nightly fuzz run -a <target> <input>` in kernel/.\n\n"
            "Close this issue as completed once it is fixed (with a regression test), or as not planned "
            "if it is not a bug (say why in a comment): a kind closed as fixed that comes back on main reopens it; "
            "one closed as not planned is not reported again."
        )
        return f"Fuzzing: {kind[len('fuzzing the '):]}"[:250], body
    if action == "create" and kind.startswith("golden model "):
        body = (
            f"{MARK.format(key(kind))}\n"
            f"The nightly golden models run found a model that no longer rebuilds to its hand-worked answers ({where}).\n\n"
            f"**Kind:** {kind}\n\n"
            f"Example (seed `{seed}`):\n{fenced(example)}\n\n"
            f"Seen in {len(seeds)} run(s):\n{seed_list(seeds)}\n\n"
            "The model is tests/golden/<model>.panosolid.json and its answers, with the working, are in "
            "<model>.expect.json. `npm run journeys -w @fission/testing` "
            "rebuilds every model once; the replay command in the example runs the night again, in the same order. "
            "\"rebuilt differently\" means the same model gave two answers on one night (the kernel or Design depends on "
            "what ran before). Work out by hand whether the answer or the code is wrong: an expectation changes only with "
            "its working, and a code bug gets a regression test first.\n\n"
            "Close this issue as completed once it is fixed, or as not planned "
            "if it is not a bug (say why in a comment): a kind closed as fixed that comes back on main reopens it; "
            "one closed as not planned is not reported again."
        )
        return f"Golden models: {kind[len('golden model '):]}"[:250], body
    if action == "create" and kind.startswith("monkey "):
        body = (
            f"{MARK.format(key(kind))}\n"
            f"The nightly monkey (a seeded 2,000-action session in the real app, every check after every action) "
            f"found a new kind of problem ({where}).\n\n"
            f"**Kind:** {kind}\n\n"
            f"Example (seed `{seed}`):\n{fenced(example)}\n\n"
            f"Seen in {len(seeds)} session(s):\n{seed_list(seeds)}\n\n"
            "Each folder is on the test-results branch: monkey-report.txt has the failing check and the replay "
            "command, actions.json the shrunk action list (`MONKEY_REPLAY=<file> node e2e/monkey.mjs` in "
            "apps/fission replays it). Keep the list in apps/fission/e2e/regressions/monkey-*.json as the "
            "regression test, then fix.\n\n"
            "Close this issue as completed once it is fixed, or as not planned "
            "if it is not a bug (say why in a comment): a kind closed as fixed that comes back on main reopens it; "
            "one closed as not planned is not reported again."
        )
        return f"Monkey: {kind[len('monkey '):]}"[:250], body
    if action == "create" and kind.startswith("devious "):
        body = (
            f"{MARK.format(key(kind))}\n"
            f"Random testing's devious parts (awkward sketches moved, turned "
            f"and scaled, each judged by an exact model) found a new kind of problem ({where}).\n\n"
            f"**Kind:** {kind}\n\n"
            f"Example (seed `{seed}`):\n{fenced(example)}\n\n"
            f"Seen in {len(seeds)} round(s):\n{seed_list(seeds)}\n\n"
            "Each folder is on the test-results branch: devious-output.txt names the failing case, how it was made "
            "and the part. Replay it in kernel/ with the FISSION_SEED and FISSION_DEVIOUS_CASE it names: "
            "`FISSION_SEED=<seed> FISSION_DEVIOUS_CASES=3000 FISSION_DEVIOUS_CASE=<n> cargo test --release --test devious "
            "devious_random -- --nocapture`. Work out by hand whether the kernel or the generator's verdict is wrong, "
            "and keep the case as a test first.\n\n"
            "Close this issue as completed once it is fixed (with a regression test), or as not planned "
            "if it is not a SpindleLabs bug (say why in a comment): a kind closed as fixed that comes back on "
            "main reopens it; one closed as not planned is not reported again."
        )
        return f"Devious parts: {kind.removeprefix('devious part ').removeprefix('devious ')}"[:250], body
    if action == "create" and kind.startswith("boolean "):
        body = (
            f"{MARK.format(key(kind))}\n"
            f"Random testing's booleans (the boolean chains, the identities and the kernel's answers to the "
            f"generator's pairs, judged against the exact models) found a new kind of problem ({where}).\n\n"
            f"**Kind:** {kind}\n\n"
            f"Example (seed `{seed}`):\n{fenced(example)}\n\n"
            f"Seen in {len(seeds)} round(s):\n{seed_list(seeds)}\n\n"
            "Each folder is on the test-results branch: booleans-output.txt is the boolean leg's output (a chain's "
            "failing case, or the test that panicked), booleans-judge.txt the judge's verdict, the .json file the "
            "shortest failing chain and failure-dumps/*/index.html the bodies in 3D. Replay in kernel/ with "
            "`FISSION_SEED=<seed> FISSION_STATEFUL_CASES=2000 cargo test --release --test stateful "
            "stateful_boolean_chains -- --nocapture`, or `FISSION_SEED=<seed> FISSION_BOOLEAN_SEEDS=1 cargo test "
            "--release --test boolean_identities --test boolean_answers`. Work out by hand whether the kernel or "
            "the model is wrong, and keep the case as a test first.\n\n"
            "Close this issue as completed once it is fixed (with a regression test), or as not planned "
            "if it is not a SpindleLabs bug (say why in a comment): a kind closed as fixed that comes back on "
            "main reopens it; one closed as not planned is not reported again, unless it comes back far bigger (over 1 mm or 10,000 times its allowance: a new kind)."
        )
        return f"Random testing (booleans): {kind.removeprefix('boolean ')}"[:250], body
    if action == "create" and kind.startswith("check "):
        body = (
            f"{MARK.format(key(kind))}\n"
            f"A nightly check failed without leaving a failure folder ({where}).\n\n"
            f"**Kind:** {kind}\n\n"
            f"Example:\n{fenced(example)}\n\n"
            f"Seen {len(seeds)} time(s) in this run.\n\n"
            "The run's logs say more: journeys/latest.txt, ts-mutants/latest.txt and mutants/log.csv on the "
            "test-results branch, and the job's own log at the run's link. A journey FAIL is an extra click or "
            "a walk past its limit (apps/fission/e2e/journeys.mjs); an UNEXPLAINED mutant needs a test that kills "
            "it or a line in packages/testing/stryker/explained.json; a job that failed with nothing more specific "
            "crashed, ran out of time or stopped before writing its report.\n\n"
            "Close this issue as completed once it is fixed, or as not planned "
            "if it is not a bug (say why in a comment): a kind closed as fixed that comes back on main reopens it; "
            "one closed as not planned is not reported again."
        )
        return f"Nightly check: {kind[len('check '):]}"[:250], body
    if action == "create":
        body = (
            f"{MARK.format(key(kind))}\n"
            f"Random testing found a new kind of problem ({where}).\n\n"
            f"**Kind:** {kind}\n\n"
            f"Example (seed `{seed}`):\n{fenced(example)}\n\n"
            f"Seen in {len(seeds)} round(s):\n{seed_list(seeds)}\n\n"
            "Each folder is on the test-results branch: report.txt says what went wrong, "
            "the .json file is the shortest failing chain, failure-dumps/*/index.html shows it in 3D, "
            "oracle-disagreements.txt lists what OpenCascade measured differently. Replay a round with "
            "`FISSION_SEED=<seed> FISSION_STATEFUL_CASES=2000 cargo test --release --test stateful "
            "stateful_random_chains -- --nocapture` in kernel/.\n\n"
            "Close this issue as completed once it is fixed (with a regression test), or as not planned "
            "if it is not a SpindleLabs bug (say why in a comment): a kind closed as fixed that comes back on "
            "main reopens it; one closed as not planned is not reported again, unless it comes back far bigger (over 1 mm or 10,000 times its allowance: a new kind)."
        )
        return f"Random testing: {kind}"[:250], body
    head = {"reopen": "Seen again after this issue was closed",
            "old": "Seen again, on a commit older than this issue's closing, so not reopened"}.get(action, "Seen again")
    if kind.startswith("check "):
        return None, f"{head} ({where}):\n{fenced(example)}"
    folder = "fuzz/failures" if kind.startswith("fuzzing the ") else "failures"
    return None, f"{head} ({where}), in {len(seeds)} round(s):\n{seed_list(seeds, folder)}"


def folder_dirs(incoming, folders):
    """The incoming folders holding a failure folder that gave a kind."""
    dirs = set()
    for run in sorted(os.listdir(incoming)) if os.path.isdir(incoming) else []:
        path = os.path.join(incoming, run)
        if not os.path.isdir(path):
            continue
        for name in os.listdir(path):
            seed = name[len("seed-"):]
            if name.startswith("seed-") and seed in folders and kinds_of(folders[seed]):
                dirs.add(run)
    return dirs


def read_folders(incoming):
    """{seed: {file name: text}} for every endless-*/seed-*/,
    fuzz-*/seed-*/, golden/seed-golden-*/ and monkey/seed-monkey-*/ folder."""
    folders = {}
    # No artifacts at all (a run whose first job failed) leaves no incoming folder: nothing to read, not a crash.
    for run in sorted(os.listdir(incoming)) if os.path.isdir(incoming) else []:
        if not run.startswith(("endless-", "fuzz-")) and run not in ("golden", "monkey"):
            continue
        for name in sorted(os.listdir(os.path.join(incoming, run))):
            path = os.path.join(incoming, run, name)
            if not (name.startswith("seed-") and os.path.isdir(path)):
                continue
            files = {}
            for f in ("report.txt", "oracle-disagreements.txt", "harness-output.txt", "devious-output.txt", "booleans-output.txt", "booleans-judge.txt", "fuzz-report.txt", "golden-report.txt", "monkey-report.txt"):
                p = os.path.join(path, f)
                if os.path.isfile(p):
                    with open(p, errors="replace") as fh:
                        files[f] = fh.read()
            folders[name[len("seed-"):]] = files
    return folders


def gather(folders, checks=()):
    """{kind: [(seed, example), ...]} from the failure folders, then the
    `check_kinds` (each under the seed "run")."""
    found = {}
    for seed, files in sorted(folders.items()):
        for kind, example in kinds_of(files).items():
            found.setdefault(kind, []).append((seed, example))
    for kind, example in checks:
        found.setdefault(kind, []).append(("run", example))
    return found


def gh(*args, stdin=None):
    return subprocess.run(["gh", *args], input=stdin, capture_output=True, text=True, check=True).stdout


def code_api(path):
    """GET on the API of the tested code's repository (CODE_REPO), with
    CODE_TOKEN when set (the kernel's is private), else GH_TOKEN."""
    env = dict(os.environ)
    if os.environ.get("CODE_TOKEN"):
        env["GH_TOKEN"] = os.environ["CODE_TOKEN"]
    return subprocess.run(["gh", "api", path], capture_output=True, text=True, check=True, env=env, timeout=60).stdout


def older_than_close(repo, commit, log=print):
    """predates() for plan(): whether `commit` is older than main was when the
    issue closed: main's last commit at closedAt is ahead of it (compare says
    behind). Without CODE_REPO, or on any failed lookup, False: reopen, as
    before (a missed regression is the worse mistake)."""
    def predates(issue):
        closed = issue.get("closedAt")
        if not repo or not closed:
            return False
        try:
            at_close = json.loads(code_api(f"repos/{repo}/commits?sha=main&until={closed}&per_page=1"))[0]["sha"]
            status = json.loads(code_api(f"repos/{repo}/compare/{at_close}...{commit}"))["status"]
        except (subprocess.SubprocessError, ValueError, KeyError, IndexError, TypeError) as e:
            log(f"Could not tell whether {commit[:7]} predates #{issue.get('number')}'s closing ({type(e).__name__}); reopening")
            return False
        return status == "behind"
    return predates


def lock(number, log):
    """Lock an issue this script filed, so only people with write access (Ben,
    his Claude sessions and this workflow) can comment: anyone on GitHub can
    comment on an open issue of a public repository, and Claude sessions
    read these issues to fix what they report, so a stranger's comment
    there would be text a session reads. Locking an issue that is already
    locked fails; that, or any other failure, only gets a log line."""
    try:
        gh("issue", "lock", str(number))
    except subprocess.CalledProcessError as e:
        log(f"Could not lock #{number} (it may be locked already): {e.stderr.strip()}")


# The only repositories issues are filed into: both private. The public app
# repository (SpindleLabs-app/SpindleLabs) is never one (test_file_issues.py).
PRIVATE_TRACKERS = ("SpindleLabs-app/bug-reports", "SpindleLabs-app/kernel-results")


class NoPrivateTracker(Exception):
    """Filing was asked for but has nowhere private to go: nothing is filed."""


def tracker(env, dry_run=False):
    """(live, repo): whether to make the gh calls, and the private tracker they
    go to. A dry run, or a local run with neither GH_TOKEN nor GH_REPO, only
    prints. Anything half set up raises NoPrivateTracker rather than filing
    somewhere public or quietly filing nothing."""
    repo, token = env.get("GH_REPO", "").strip(), env.get("GH_TOKEN", "").strip()
    if dry_run:
        return False, repo
    if not repo:
        if token:
            raise NoPrivateTracker("GH_TOKEN is set but GH_REPO is not, so gh would file into the repository this "
                                   "workflow runs in, which may be public. Set GH_REPO to a private tracker: "
                                   + ", ".join(PRIVATE_TRACKERS) + ". Nothing was filed.")
        return False, ""
    if repo.lower() not in (t.lower() for t in PRIVATE_TRACKERS):
        raise NoPrivateTracker(f"GH_REPO is {repo}, which is not a private tracker ("
                               + ", ".join(PRIVATE_TRACKERS) + "). Nothing was filed.")
    if not token:
        raise NoPrivateTracker(f"No token to file issues into {repo}: the workflow's secret for it (BUG_REPORTS_WRITE "
                               "for bug-reports, RESULTS_WRITE for kernel-results) is missing or empty. Nothing was "
                               "filed; the results are on test-results all the same.")
    return True, repo


class FilingFailed(Exception):
    """Some kinds could not be filed (each one's gh error is in the log); every other kind was."""

    def __init__(self, kinds):
        super().__init__(f"Could not file {len(kinds)} kind(s): " + "; ".join(kinds))
        self.kinds = kinds


def run(incoming, dry_run=False, log=print):
    run_url, commit, branch = os.environ["RUN_URL"], os.environ["COMMIT"], os.environ["BRANCH"]
    folders = read_folders(incoming)
    reports, jobs = read_checks(incoming)
    present = [d for d in os.listdir(incoming) if os.path.isdir(os.path.join(incoming, d))] if os.path.isdir(incoming) else []
    found = gather(folders, check_kinds(reports, jobs, folder_dirs(incoming, folders), present))
    # Checked before anything else, on a clean night too: a missing secret shows the first night, not the first bad one.
    live, repo = tracker(os.environ, dry_run)
    if not found:
        log("No problems found in this run.")
        return []
    if live:
        log(f"Filing into {repo}.")
    issues = []
    if live:
        try:
            gh("label", "create", LABEL, "--force", "--color", "d93f0b",
               "--description", "Found by the nightly random testing; one issue per kind")
        except subprocess.CalledProcessError as e:
            log(f"Could not create the {LABEL} label (it may exist already): {e.stderr.strip()}")
        issues = json.loads(gh("issue", "list", "--label", LABEL, "--state", "all", "--limit", "1000",
                               "--json", "number,state,stateReason,body,closedAt"))
    predates = older_than_close(os.environ.get("CODE_REPO", ""), commit, log)
    actions, found = cap(plan(found, issues, branch, predates), found, issues, branch)
    failed = []
    for action, kind, number in actions:
        title, body = texts(action, kind, found[kind], run_url, commit, branch)
        # The first example's bodies and picture, when its folder has a 3D dump.
        seed = found[kind][0][0]
        shown = attachments(incoming, seed, "fuzz/failures" if kind.startswith("fuzzing the ") else "failures",
                            os.environ.get("RESULTS_REPO") or os.environ.get("GH_REPO", ""))
        if shown:
            body += "\n\n" + shown
        log(f"{action} {number or ''} {kind}")
        if not live:
            continue
        # One refused gh call (a rate limit, a network blip) skips only its own kind: the rest of the night's kinds
        # are still filed, and the run ends red naming what wasn't (it stopped all filing, quietly, before).
        try:
            if action == "create":
                url = gh("issue", "create", "--title", title, "--label", LABEL, "--body-file", "-", stdin=body)
                m = re.search(r"/issues/(\d+)", url)
                if m:
                    lock(m.group(1), log)
            else:
                if action == "reopen":
                    gh("issue", "reopen", str(number))
                gh("issue", "comment", str(number), "--body-file", "-", stdin=body)
                # Issues filed before locking began get locked the next time they come back.
                lock(number, log)
        except subprocess.CalledProcessError as e:
            log(f"Could not {action} {number or ''} {kind}: {(e.stderr or '').strip()}")
            failed.append(kind)
    if failed:
        raise FilingFailed(failed)
    return actions


def run_kinds(incoming):
    """Every kind of problem this run found, sorted: collect-results.sh keeps them on test-results (kinds-seen.txt) so
    the summary's first line can count the new ones, kinds no earlier run found (35f1d: the streak 35f5 waits on)."""
    folders = read_folders(incoming)
    reports, jobs = read_checks(incoming)
    present = [d for d in os.listdir(incoming) if os.path.isdir(os.path.join(incoming, d))] if os.path.isdir(incoming) else []
    return sorted(gather(folders, check_kinds(reports, jobs, folder_dirs(incoming, folders), present)))


if __name__ == "__main__":
    if "--kinds" in sys.argv:
        for kind in run_kinds(sys.argv[1]):
            print(kind)
        sys.exit(0)
    try:
        run(sys.argv[1], dry_run="--dry-run" in sys.argv)
    except FilingFailed as e:
        print(e, file=sys.stderr)
        sys.exit(2)
    except NoPrivateTracker as e:
        print(e, file=sys.stderr)
        sys.exit(3)
