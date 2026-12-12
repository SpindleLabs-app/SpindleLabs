fix

- TestLab's material sources now say "an ABS", "an ASA" and "an ABS-GF filament" instead of "a ABS".
- Nightly checks: the monkey tester no longer expects a file's negative extrude distance to build (the app records a negative distance as Flip, and the kernel refuses a negative one in a file); every material's name, sources and notes are now checked word for word; an undo mutant that no test can tell apart is explained.

public: none
