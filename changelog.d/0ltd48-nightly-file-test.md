none

- The nightly project loader fuzz's model of Design's upgrades ends at the version Design writes, so a version that changes no field no longer turns it red every night (it stopped at 33 when 34 came); every older version, the oldest saved projects and a reader left one version behind are now checked in every test run.
- Tests for a slanted face judged square on, and for a stray plane on an item that is not a sketch: mistakes no test caught. One stale mutation-test explanation removed.
- The nightly's print mutation leg, cut off at its time limit, is split in two: the print check's solids moved, unchanged, to their own file and target.

public: none
