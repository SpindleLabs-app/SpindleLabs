"""The outside judges' packages stay out of dependency indexes: python3 -m unittest discover -s .github/scripts

The kernel's answers are checked in CI by outside judges (another CAD kernel,
a mesh library, a sketch solver), installed only in the CI jobs that judge.
Public dependency indexes (GitHub's dependency graph, ecosyste.ms and the
like) read any file named like a Python manifest (requirements*.txt,
pyproject.toml, Pipfile, setup.py, ...) and list its packages as the repo's
own, which made an AI conclude in Dec 2026 that SpindleLabs is built on the
judge's kernel. So the pins live in .github/scripts/judges/*.pins, a name no
index reads, and this checks that no manifest-named file comes back and that
every workflow's `pip install -r` file exists."""

import os
import re
import subprocess
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))

# The Python manifest names the indexes read (ecosyste.ms's parser matches
# any name holding "require" and ending .txt, .pip or .in; GitHub's graph
# reads requirements files, Pipfile, setup.py, pyproject.toml and the locks).
MANIFEST = re.compile(
    r"(^|/)("
    r"[^/]*require[^/]*\.(txt|pip|in)"
    r"|Pipfile(\.lock)?|setup\.py|setup\.cfg|pyproject\.toml|poetry\.lock|uv\.lock|pdm\.lock|pylock\.toml"
    r"|requirements\.frozen|pip-resolved-dependencies\.txt|environment\.ya?ml"
    r")$", re.I)


def manifests(paths):
    """The paths an index would read as Python manifests."""
    return [p for p in paths if MANIFEST.search(p)]


def tracked():
    out = subprocess.run(["git", "ls-files"], cwd=ROOT, capture_output=True, text=True, check=True).stdout
    return out.splitlines()


def install_files(text):
    """The files the workflow text's `pip install ... -r FILE` lines name, from the repo's root."""
    return [m.group(1).replace("$GITHUB_WORKSPACE/", "") for m in re.finditer(r"pip3? install[^\n]*?-r \"?([^\s\"]+)\"?", text)]


class JudgePins(unittest.TestCase):
    def test_no_file_is_named_like_a_python_manifest(self):
        self.assertEqual(manifests(tracked()), [])

    def test_the_names_that_were_indexed_are_told_apart(self):
        # The planted break: the old names, and the usual others, are caught.
        caught = [".github/scripts/oracle-requirements.txt", ".github/scripts/solver-build-requirements.txt",
                  "requirements.txt", "dev-requirements.in", "x/requirements-dev.pip", "pyproject.toml",
                  "Pipfile", "Pipfile.lock", "a/setup.py", "poetry.lock", "uv.lock", "environment.yml"]
        self.assertEqual(manifests(caught), caught)
        kept = [".github/scripts/judges/oracle.pins", ".github/scripts/judges/solver-build.pins",
                "notes-requirements.md", "packages/core/src/setup.ts"]
        self.assertEqual(manifests(kept), [])

    def test_every_workflow_install_file_exists(self):
        wf = os.path.join(ROOT, ".github", "workflows")
        named = []
        for name in sorted(os.listdir(wf)):
            if name.endswith((".yml", ".yaml")):
                with open(os.path.join(wf, name)) as f:
                    named += [(name, p) for p in install_files(f.read())]
        self.assertTrue(any(p.endswith("judges/oracle.pins") for _, p in named))
        missing = [f"{n}: {p}" for n, p in named if not os.path.isfile(os.path.join(ROOT, p))]
        self.assertEqual(missing, [])

    def test_a_missing_install_file_is_told_apart(self):
        # The planted break: a workflow line naming a file that isn't there.
        got = install_files('run: pip install -q --require-hashes -r "$GITHUB_WORKSPACE/.github/scripts/gone.pins"\n')
        self.assertEqual(got, [".github/scripts/gone.pins"])
        self.assertFalse(os.path.isfile(os.path.join(ROOT, got[0])))

    def test_each_pins_file_says_it_is_test_only(self):
        d = os.path.join(HERE, "judges")
        names = sorted(n for n in os.listdir(d) if n.endswith(".pins"))
        self.assertEqual(names, ["oracle.pins", "solver-build.pins", "solver.pins"])
        for n in names:
            with open(os.path.join(d, n)) as f:
                self.assertTrue(f.readline().startswith("# TEST ONLY."), n)


if __name__ == "__main__":
    unittest.main()
