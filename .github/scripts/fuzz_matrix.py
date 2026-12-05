"""Every kernel fuzz target is in the nightly fuzzing's matrix (test audit KR-7).

The kernel's coverage-guided fuzz targets are the [[bin]]s of its
kernel/fuzz/Cargo.toml; kernel-fuzz.yml fuzzes only those named in its
`kernel` job's matrix. A target added to one and not the other was never
fuzzed and nothing said so (the regions target, step 48b to 2026-12-04).

    python3 fuzz_matrix.py <kernel-fuzz.yml> <kernel/fuzz/Cargo.toml> <report-dir>

Exit 0 when the two lists agree. Otherwise writes <report-dir>/fuzz-report.txt
(the shape file_issues.py reads: one failure line per target) and exits 1.
Prints only target names, which the public workflow names anyway.
"""
import os
import re
import sys


def matrix_targets(workflow):
    """The `target: [...]` list of the workflow's kernel job."""
    text = open(workflow).read()
    job = re.search(r"^  kernel:\n(.*?)(?=^  \S|\Z)", text, re.M | re.S)
    if not job:
        return []
    m = re.search(r"^\s+target:\s*\[([^\]]*)\]", job.group(1), re.M)
    return [t.strip() for t in m.group(1).split(",") if t.strip()] if m else []


def cargo_targets(cargo_toml):
    """The [[bin]] names of a fuzz crate's Cargo.toml."""
    return re.findall(r'^\[\[bin\]\]\s*\nname\s*=\s*"([^"]+)"', open(cargo_toml).read(), re.M)


def problems(workflow, cargo_toml):
    fuzzed, built = matrix_targets(workflow), cargo_targets(cargo_toml)
    out = [f"kernel fuzz target {t} is not in the nightly matrix | {t}" for t in built if t not in fuzzed]
    out += [f"the nightly matrix names a kernel fuzz target that does not exist | {t}" for t in fuzzed if t not in built]
    if not built:
        out.append("no kernel fuzz targets found | Cargo.toml")
    return out


def main(workflow, cargo_toml, report_dir):
    found = problems(workflow, cargo_toml)
    if not found:
        print("every kernel fuzz target is fuzzed")
        return 0
    os.makedirs(report_dir, exist_ok=True)
    with open(os.path.join(report_dir, "fuzz-report.txt"), "w") as f:
        f.write(f"Kernel fuzz matrix check: {len(found)} problem(s)\n")
        for p in found:
            f.write(f"failure: {p}\n")
    for p in found:
        print(p)
    return 1


if __name__ == "__main__":
    sys.exit(main(*sys.argv[1:4]))
