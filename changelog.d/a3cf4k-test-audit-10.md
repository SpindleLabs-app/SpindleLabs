none

- Test audit CI-5: the kernel's checks on this repo's public runners can no longer write the run page's summary or change later steps of their job; a test proves it and another that every workflow starts the kernel's scripts that way.
- Test audit SF-2: each night the slicer's and the strength solver's whole test suites also run with a fresh seed, and each test that fails files its own issue with the seed that replays it.

public: none
