none

- CI: the night clock (kernel-night-clock.yml) now starts the nightly fuzzers (fuzz.yml, kernel-fuzz.yml) at 23:10 UTC with `night=true`, because GitHub started their cron 12 to 13 hours late or not at all (10-12 Dec 2026). Each fuzzer's idle job gates first (nightly_gate.py: main only, within 12 hours of 23:10 UTC, once a fuzzing night), so the cron, kept as a spare, skips once the clock's run took the night.

public: none
