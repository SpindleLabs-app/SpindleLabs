none

- README Measured reliability, llms.txt Kernel facts, the home page's measured card and the guide's testing chapter give the 16 Dec 2026 flat-faced run (kernel PR #502): 400,000 booleans, 0 wrong solids, 0 crashes, first run 0 false refusals, 4,070 refusals each checked right (3,842 edge or point self-touch, 228 under 1 µm), after the too-cautious corner fix; second 400,000 on new cases: 0 wrong, 3,905 right refusals, 1 false; plus the 48,000-op near-flush stress run (0 wrong, 0.06% too cautious), with shapes, placements and sizes; replaces the old 99.85% flat build rate. kernel-evidence, landing-depth and landing-kernel tests hold the new figures, with deliberate breaks.

public:
- The home page and guide now show the latest measured result for flat-faced parts: 800,000 random joins, cuts and intersections with no wrong parts and no crashes.
