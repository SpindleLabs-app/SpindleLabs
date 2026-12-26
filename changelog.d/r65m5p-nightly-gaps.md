fix

- A sketch whose face is gone, held where it was, keeps the side its face last looked from: suppressing or rolling back
  a step before it could turn it to face the other way (found by the nightly timeline sessions; two cases, each with a
  journey that fails without its fix).
- A crash inside a press (a button, a click in a sketch) is reported again, so it reaches bug reports and the random
  testers: since presses stand in one line it was only a short note, or in a sketch nothing at all, and every later
  click of that sketch was dropped. The journeys' harness now fails on any press that crashed.
- A local AI model's version name with a slash in it is read as its runner reads it.
- The timeline model turns a face's sketches with the face, remembers which way a lost face looked, and compares which
  way tops and ends look.
- Nightly kernel mutants: a unit cut off at the deadline keeps the mutants it tested, and a night that tests none is red.
- Tests for the gaps the nightly mutation runs found in saving, sign-in, AI, presses, names, print and the kernel bridge.

public:
- A sketch that lost the face it was drawn on no longer turns round when an earlier step is switched off.
- If something goes wrong inside a sketch click, the clicks after it still draw, and the problem can be sent with a bug report.
