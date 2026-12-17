none

- While a kernel call works more than 300 ms (a TestLab stress or heat test, a Combine, a join of many bodies), every view draws only frames that show something new (camera moves, input, or at most 4 a second), and a left-out frame no longer places the labels and pins over the view, so on a busy or one-core computer the redraws stop taking the kernel's time. Nothing drawn or answered changes. Slow-PC bench: a drone-run scenario (a TestLab Run on the app's own kernel), E2E_DIST and BENCH_REDUCED_MOTION.

public:
- TestLab tests, Combine and other long jobs finish sooner on older or busy computers.
