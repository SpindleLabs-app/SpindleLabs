none

- Nightly TypeScript mutation testing: the TestLab leg runs again (a test read the guide's chapters by a path that only works outside Stryker's sandbox copy, so the first run failed and the leg ended with no report two nights running); a new check refuses any test in a sandboxed target that imports from outside its folder.
- The mutation check no longer calls an explanation stale when its mutant only ran out of time on a busy runner; Design's eighth equivalent `maker === null` explanation is back, and a leftover naming-model explanation for removed code is gone.

public: none
