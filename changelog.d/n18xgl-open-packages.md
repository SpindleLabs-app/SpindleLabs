none

- Open, drop and paste read .spindle packages (zip, docs/open-format/spec.md phase 1, .spindle plan PR 3): the history part's exact bytes open as a plain file does, caches are ignored, a damaged package is refused naming its error code, and what a plain save won't keep (licence, author, picture) is said. Saving still writes plain JSON. Tests: a Python judge writing and checking packages, seeded number round trips, a structure-aware package fuzzer (also nightly), real files cut and flipped, a browser check.

public:
- SpindleLabs now opens project packages (zipped .spindle files) as well as plain project files, and says clearly when one is damaged.
