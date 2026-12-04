none

- TestLab's re-run checker, its largest-bend check and its drawn normals have tests at the edges of their limits.
- The Slice page's "the design changed" handling, the slicing arguments sent to the kernel and the preview password's byte limit have tests.
- Four browser checks (opening a file, saving to a file, offline mode on and off) now fail on an error in the page instead of printing it.
- The nightly mutation run's time limit was too short; it now follows how long the tests take, and a slice that mostly ran out of time is tested again.
- The nightly summary no longer opens with an empty random-testing block.

public: none
