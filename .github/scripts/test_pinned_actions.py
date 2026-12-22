"""Every action a workflow uses is pinned to a full commit: python3 -m unittest discover -s .github/scripts

A tag (@v4) or a branch (@stable) can be moved by whoever controls the
action's repository, or by someone who has taken it over (in March 2025 the
tj-actions/changed-files tags were moved to a commit that printed every
secret of the workflows using it). Pages' build job runs these actions and
publishes what it builds, so a moved tag could change the app every visitor
runs (audit 2026-10-22, H1). A commit id can't be moved: the code at it is
fixed. The tag it was taken from is kept in a comment after it, so an update
is a deliberate edit of both.

Each action is pinned to the same commit in every workflow, so one copy
can't be updated and the others forgotten. The one exception is
dtolnay/rust-toolchain, whose branches are the toolchain it installs: one
commit for each branch used (stable, nightly).

The same goes for anything else a job runs from the internet: a container
image is named by its sha256 digest, never a tag, and nothing downloaded is
piped straight into a shell (`curl ... | sh`), whose script whoever serves
it can change between two runs (security hunt 2026-12-11, H5: ai-eval.yml
installed Ollama that way). A Rust tool built from crates.io names its exact
version and uses its own lock file, so two nights run the same tool."""

import glob
import os
import re
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
WORKFLOWS = os.path.join(os.path.dirname(HERE), "workflows")

USES = re.compile(r"^\s*(?:-\s+)?uses:\s*(\S+)(.*)$")
PINNED = re.compile(r"^([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+(?:/[^@\s]+)?)@([0-9a-f]{40})$")
COMMENT = re.compile(r"^\s+#\s+\S+")
BY_BRANCH = {"dtolnay/rust-toolchain"}


def problem(ref, rest):
    """Why a `uses:` value and the text after it are not a pinned action, or None when they are."""
    if ref.startswith("./"):
        return None  # an action in this repository, at the commit being run
    if not PINNED.match(ref):
        return f"{ref} is not pinned to a full 40-character commit id"
    if not COMMENT.match(rest):
        return f"{ref} has no comment naming the tag or branch its commit was taken from"
    return None


IMAGE = re.compile(r"^\s*(?:-\s+)?image:\s*(\S+)")
DIGEST = re.compile(r"^[a-z0-9./_-]+(?::[A-Za-z0-9._-]+)?@sha256:[0-9a-f]{64}$")
PIPED = re.compile(r"\b(?:curl|wget)\b[^|#]*\|\s*(?:sudo\s+)?(?:ba|z|da)?sh\b")


def unpinned_downloads(text):
    """Lines of a workflow that run an image by tag or pipe a download into a shell."""
    found = []
    for number, line in enumerate(text.split("\n"), 1):
        image = IMAGE.match(line)
        if image and not DIGEST.match(image.group(1).strip("'\"")):
            found.append(f"{number}: image {image.group(1)} is not pinned by digest")
        if PIPED.search(line):
            found.append(f"{number}: a download piped into a shell")
    return found


def unpinned_tools(text):
    """`cargo install` lines of a workflow without an exact --version, or without --locked."""
    found = []
    for number, line in enumerate(text.split("\n"), 1):
        if line.lstrip().startswith("#"):
            continue
        for args in re.findall(r"\bcargo (?:\+\S+ )?(?:install|binstall)\b([^|;&>]*)", line):
            if not re.search(r"(?:--version[ =]|@)=?\d+\.\d+\.\d+(?=\s|$)", args) or not re.search(r"--locked\b", args):
                found.append(f"{number}: cargo install without an exact --version and --locked")
    return found


def uses_lines():
    """(file, line number, ref, rest of the line) for every `uses:` in the workflows."""
    for path in sorted(glob.glob(os.path.join(WORKFLOWS, "*.yml"))):
        with open(path) as f:
            lines = f.readlines()
        for number, line in enumerate(lines, 1):
            found = USES.match(line)
            if found:
                yield os.path.basename(path), number, found.group(1), found.group(2)


class CheckerTest(unittest.TestCase):
    """The checker itself, so a weakened pattern can't pass the workflows unnoticed."""

    SHA = "11d5960a326750d5838078e36cf38b85af677262"

    def test_a_full_commit_with_its_tag_passes(self):
        self.assertIsNone(problem(f"actions/checkout@{self.SHA}", " # v4.4.0"))
        self.assertIsNone(problem(f"actions/cache/restore@{self.SHA}", " # v4"))
        self.assertIsNone(problem("./.github/actions/local", ""))

    def test_a_tag_or_branch_fails(self):
        for ref in ["actions/checkout@v4", "dtolnay/rust-toolchain@stable", "actions/checkout@main", "actions/checkout"]:
            self.assertIn("not pinned", problem(ref, " # v4"), ref)

    def test_a_short_or_wrong_commit_id_fails(self):
        # 40 hex characters exactly: GitHub resolves a 7- or 39-character prefix, but a
        # prefix can come to match a second commit, and a tag could be named like one.
        for sha in [self.SHA[:7], self.SHA[:39], self.SHA + "0", self.SHA.upper(), self.SHA[:39] + "g"]:
            self.assertIn("not pinned", problem(f"actions/checkout@{sha}", " # v4"), sha)

    def test_a_commit_without_its_tag_fails(self):
        self.assertIn("no comment", problem(f"actions/checkout@{self.SHA}", ""))
        self.assertIn("no comment", problem(f"actions/checkout@{self.SHA}", " #"))


class DownloadCheckerTest(unittest.TestCase):
    DIGEST = "ollama/ollama@sha256:" + "d7" * 32

    def test_a_pinned_image_passes(self):
        self.assertEqual(unpinned_downloads(f"    services:\n      o:\n        image: {self.DIGEST}\n"), [])
        self.assertEqual(unpinned_downloads(f"        image: 'ollama/ollama:0.40.22@sha256:{'0' * 64}'\n"), [])
        self.assertEqual(unpinned_downloads("        run: curl -fsS http://localhost:11434/api/tags > /dev/null\n"), [])
        self.assertEqual(unpinned_downloads("        run: curl -fsS x -d @- | grep -q success\n"), [])

    def test_a_tagged_image_fails(self):
        for image in ["ollama/ollama", "ollama/ollama:latest", "ollama/ollama:0.40.22", "ollama/ollama@sha256:abc",
                      "ollama/ollama@sha512:" + "0" * 64]:
            self.assertEqual(unpinned_downloads(f"        image: {image}\n"), [f"1: image {image} is not pinned by digest"], image)

    def test_a_download_into_a_shell_fails(self):
        for line in ["curl -fsSL https://ollama.com/install.sh | sh", "curl -fsSL x|bash", "wget -qO- x | sudo sh",
                     "          curl https://sh.rustup.rs -sSf | sh -s -- -y", "curl -L x | zsh"]:
            self.assertEqual(unpinned_downloads(line), ["1: a download piped into a shell"], line)


class ToolCheckerTest(unittest.TestCase):
    def test_an_exact_version_with_its_lock_file_passes(self):
        for line in ["- run: cargo install cargo-fuzz --version 0.13.2 --locked >/dev/null 2>&1", "cargo install --locked cargo-fuzz@0.13.2",
                     "cargo +nightly install cargo-fuzz --version =0.13.2 --locked", "# cargo install cargo-fuzz", "cargo build"]:
            self.assertEqual(unpinned_tools(line), [], line)

    def test_anything_looser_fails(self):
        for line in ["cargo install cargo-fuzz --locked", "cargo install cargo-fuzz --version 0.13.2", "cargo install cargo-fuzz",
                     "cargo install cargo-fuzz --version 0.13 --locked", "cargo install cargo-fuzz --version ^0.13.2 --locked"]:
            self.assertEqual(unpinned_tools(line), ["1: cargo install without an exact --version and --locked"], line)


class WorkflowsTest(unittest.TestCase):
    def test_every_cargo_tool_is_pinned(self):
        bad, seen = [], 0
        for path in sorted(glob.glob(os.path.join(WORKFLOWS, "*.yml"))):
            with open(path) as f:
                text = f.read()
            seen += text.count("cargo install ")
            bad += [f"{os.path.basename(path)}:{p}" for p in unpinned_tools(text)]
        self.assertGreater(seen, 0)
        self.assertEqual(bad, [])

    def test_no_tagged_image_or_download_into_a_shell(self):
        bad = []
        for path in sorted(glob.glob(os.path.join(WORKFLOWS, "*.yml"))):
            with open(path) as f:
                bad += [f"{os.path.basename(path)}:{p}" for p in unpinned_downloads(f.read())]
        self.assertEqual(bad, [])

    def test_every_action_is_pinned(self):
        lines = list(uses_lines())
        self.assertGreater(len(lines), 50)  # the pattern still finds them all
        bad = [f"{f}:{n}: {why}" for f, n, ref, rest in lines if (why := problem(ref, rest))]
        self.assertEqual(bad, [])

    def test_each_action_has_one_commit(self):
        commits = {}
        for f, n, ref, rest in uses_lines():
            if "@" in ref:
                name, sha = ref.split("@", 1)
                # The toolchain action's commits are told apart by the branch named in the comment.
                key = (name, (rest.split("#", 1)[-1].split() or [""])[0]) if name in BY_BRANCH else name
                commits.setdefault(key, set()).add(sha)
        self.assertEqual({k: v for k, v in commits.items() if len(v) > 1}, {})
        self.assertEqual(sorted(k[1] for k in commits if isinstance(k, tuple)), ["nightly", "stable"])


if __name__ == "__main__":
    unittest.main()
