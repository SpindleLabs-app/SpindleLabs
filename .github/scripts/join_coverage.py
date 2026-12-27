"""Joins the parts of the kernel's test coverage into one report.

    join_coverage.py PARTS N OUT

PARTS/coverage-1 to PARTS/coverage-N are what each part of kernel-ci.yml's
coverage job handed on. Writes OUT/coverage.txt (the per-file table), OUT/lcov.info,
OUT/failed-under-coverage.txt when a test failed, and every part's
coverage-<part>.log (all it printed). Each count is the sum over the parts, so
a line is missed only when no part's tests run it.

A report with a part or a test left out would read as code no test runs, so
it is refused: unless every part is there, all of them measured the same code
and together they ran every test exactly once, there is no coverage.txt and no lcov.info, OUT/incomplete.txt
says what is missing, and the exit code is 1.

The table's lines are the source lines with code, and a stretch of code (region)
counts as run when any compiled copy of it ran. llvm-cov's own table, which a
whole local run writes, counts a closure's lines twice and takes each generic
function's best copy, so the two differ by a few per cent in lines: compare
joined reports with joined reports. The lcov.info counts are the same.

It lives here, not in the kernel's repo, because the job that saves the report
holds a key and may run none of the kernel's code. The parts' files are data
only. Its own output is public: words and part numbers, never a name.
Tested in test_join_coverage.py.
"""
import os
import shutil
import sys
from collections import Counter, defaultdict

NEEDED = ("part.txt", "tests-all.txt", "tests-ran.txt", "lcov.info", "spots.tsv")


def lines(path):
    with open(path, encoding="utf-8", errors="replace") as f:
        return f.read().splitlines()


def problems(parts, n):
    """(public words, private details) of what keeps the parts from being the whole run; empty when nothing does."""
    public, private = [], []

    def say(words, *names):
        public.append(words)
        private.append(words + "".join(f"\n  {name}" for name in names))

    here = []
    for k in range(1, n + 1):
        folder = os.path.join(parts, f"coverage-{k}")
        gone = [f for f in NEEDED if not os.path.isfile(os.path.join(folder, f))]
        if gone:
            say(f"part {k} of {n} gave no report", *gone)
        elif lines(os.path.join(folder, "part.txt")) != [f"{k} {n}"]:
            say(f"part {k} of {n} says it is another part")
        else:
            here.append(folder)
    if public:
        return public, private
    whole = lines(os.path.join(here[0], "tests-all.txt"))
    if not whole:
        say("the list of tests is empty")
    ran = Counter()
    for k, folder in enumerate(here, 1):
        if lines(os.path.join(folder, "tests-all.txt")) != whole:
            say(f"part {k} lists other tests than part 1")
        ran.update(lines(os.path.join(folder, "tests-ran.txt")))
    first = places(here[0])
    for kind, words in (("R", "stretch of code"), ("DA", "line")):
        if not any(p[1] == kind for p in first if len(p) > 1):
            say(f"part 1 names no {words}")
    for k, folder in enumerate(here[1:], 2):
        other = places(folder) ^ first
        if other:
            say(f"part {k} measured other code than part 1", *sorted("\t".join(map(str, p)) for p in other)[:20])
    want = Counter(whole)
    for words, found in (("ran in no part", want - ran), ("ran more than once or are not listed", ran - want)):
        if found:
            say(f"{sum(found.values())} test(s) {words}", *sorted(found))
    return public, private


def places(folder):
    """Every place a part's two count files name, without its counts: all parts build the same programs, so all must
    name the same (else one lacks a program, or was built from other code or by another compiler)."""
    out = {tuple(line.split("\t")[:3]) for line in lines(os.path.join(folder, "spots.tsv"))}
    for source, (at, _, das) in one_lcov(os.path.join(folder, "lcov.info")).items():
        out.update((source, "FN", name, line) for name, line in at.items())
        out.update((source, "DA", line) for line in das)
    return out


def empty():
    return defaultdict(lambda: ({}, Counter(), Counter()))


def one_lcov(path):
    files = empty()
    add_lcov(path, files)
    return files


def add_lcov(path, files):
    """Adds one lcov file's counts into files: {source: (function lines, function counts, line counts)}."""
    entry = None
    for line in lines(path):
        key, _, rest = line.partition(":")
        if key == "SF":
            entry = files[rest]
        elif key == "FN":
            at, _, name = rest.partition(",")
            entry[0][name] = int(at)
        elif key == "FNDA":
            count, _, name = rest.partition(",")
            entry[1][name] += int(count)
        elif key == "DA":
            at, count = rest.split(",")[:2]
            entry[2][int(at)] += int(count)


def lcov(files):
    out = []
    for source, (at, functions, das) in sorted(files.items()):
        out.append(f"SF:{source}")
        out += [f"FN:{line},{name}" for name, line in sorted(at.items())]
        out += [f"FNDA:{functions[name]},{name}" for name in sorted(at)]
        out += [f"FNF:{len(at)}", f"FNH:{sum(functions[name] > 0 for name in at)}"]
        out += [f"DA:{line},{count}" for line, count in sorted(das.items())]
        out += [f"LF:{len(das)}", f"LH:{sum(c > 0 for c in das.values())}", "end_of_record"]
    return out


def table(files, spots):
    """The per-file table: regions, functions and lines, each with how many no test ran."""
    counts = {source: [[], [], list(entry[2].values())] for source, entry in files.items()}
    for (source, kind, _), count in spots.items():
        if source in counts:
            counts[source]["RF".index(kind)].append(count)
    root = os.path.commonpath([os.path.dirname(s) for s in counts]) if counts else ""
    rows = [(os.path.relpath(s, root), c) for s, c in sorted(counts.items())]
    rows.append(("TOTAL", [sum((c[i] for _, c in rows), []) for i in range(3)]))
    width = max(len(name) for name, _ in rows) + 2
    head = "Filename".ljust(width) + "".join(
        f"{what:>12}{'Missed':>10}{'Cover':>10}" for what in ("Regions", "Functions", "Lines"))
    out = [head, "-" * len(head)]
    for name, kinds in rows:
        if name == "TOTAL":
            out.append("-" * len(head))
        text = name.ljust(width)
        for found in kinds:
            missed = sum(c == 0 for c in found)
            cover = f"{100 * (len(found) - missed) / len(found):.2f}%" if found else "-"
            text += f"{len(found):>12}{missed:>10}{cover:>10}"
        out.append(text)
    return out


def write(path, text):
    with open(path, "w", encoding="utf-8") as f:
        f.writelines(line + "\n" for line in text)


def join(parts, n, out):
    os.makedirs(out, exist_ok=True)
    failed = set()
    for k in range(1, n + 1):
        folder = os.path.join(parts, f"coverage-{k}")
        if os.path.isfile(os.path.join(folder, "coverage.log")):
            shutil.copyfile(os.path.join(folder, "coverage.log"), os.path.join(out, f"coverage-{k}.log"))
        if os.path.isfile(os.path.join(folder, "failed-under-coverage.txt")):
            failed.update(lines(os.path.join(folder, "failed-under-coverage.txt")))
    if failed:
        write(os.path.join(out, "failed-under-coverage.txt"), sorted(failed))
    public, private = problems(parts, n)
    if public:
        write(os.path.join(out, "incomplete.txt"), private)
        for words in public:
            print(words)
        print("no coverage report: it would be incomplete")
        return 1
    files = empty()
    spots = Counter()
    for k in range(1, n + 1):
        folder = os.path.join(parts, f"coverage-{k}")
        add_lcov(os.path.join(folder, "lcov.info"), files)
        for line in lines(os.path.join(folder, "spots.tsv")):
            source, kind, place, count = line.split("\t")
            spots[source, kind, place] += int(count)
    write(os.path.join(out, "lcov.info"), lcov(files))
    write(os.path.join(out, "coverage.txt"), table(files, spots))
    print(f"joined {n} parts into one report")
    return 0


if __name__ == "__main__":
    try:
        code = join(sys.argv[1], int(sys.argv[2]), sys.argv[3])
    except Exception as e:  # any traceback could quote the private file in the public log
        print("no coverage report: a part's file can't be read")
        write(os.path.join(sys.argv[3], "incomplete.txt"), [f"a part's file can't be read: {type(e).__name__}: {e}"])
        code = 1
    sys.exit(code)
