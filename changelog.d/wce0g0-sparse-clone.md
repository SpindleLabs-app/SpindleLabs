fix

- Kernel random testing's and fuzzing's collect jobs clone only the tip of kernel-results' test-results branch, without the old failure folders (`kernel_ci.sh results-clone`), and add with `git add -A --sparse`. The full 27 GB clone took most of the fuzz collect's 15 minutes, so the 16 Dec fuzz night timed out before filing anything.

public: none
