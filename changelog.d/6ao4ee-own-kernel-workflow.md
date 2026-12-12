none

- The outside judges' package pins (the kernel judge, Manifold and the sketch-solver judge, all test-only) move from `.github/scripts/*-requirements.txt` to `.github/scripts/judges/*.pins`, a name dependency indexes don't read: GitHub's dependency graph and ecosyste.ms had listed the judge's kernel as the app's own dependency, and an AI concluded SpindleLabs was built on it. Every workflow installs from the new files; `test_judge_pins.py` fails if a Python-manifest name comes back or a workflow names a missing file, with deliberate breaks.
- README, llms.txt (summary and Kernel facts) say plainly that the geometry kernel is our own, written from scratch in Rust, uses no third-party CAD kernel, and that an independent kernel is used only in testing to judge its answers.
- Positioning (Ben, 2026-12-12): SpindleLabs is exact CAD with the rest of the workflow built in (slicing, laser cutting and strength and heat testing in preview, CNC to come), not "CAD for 3D printing". Title, meta and link-preview tags, the home page's eyebrow, README, llms.txt and the app manifest change; `meta-tags.test.mjs` fails if any of them calls it CAD for 3D printing again, and the unlisted-workspace and TestLab rules accept a workspace only where the text marks it "in preview".
- The assistant panel lists what the AI does today in DesignLab (shapes to size, sketches, extrude, rename, STL export) above what is planned; `ai-today.test.mjs` checks each line against the commands DesignLab really offers. The Ollama hint's example address is the real site address.

public:
- The home page and app description now say what SpindleLabs is: exact CAD with slicing built in, and laser cutting and strength testing in preview, so you don't have to export between programs.
- The AI assistant's panel shows what it can do today, not just what is planned.
