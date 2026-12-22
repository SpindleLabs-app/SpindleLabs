fix

- A notice at the foot of the page (a new version ready, the kernel lost) no longer places itself again on every frame while it is up: the bottom bar is watched again only when the bars change.
- TestLab keeps a number typed in a box and not yet entered when the panel is drawn again (an angle typed while the view was still being looked up was put back to the stored one); the browser check no longer retries its typing to hide that.
- Live design's room is shared out by who started each session: every starter keeps 8 MiB whatever the others keep, and only one at a time grows past that, so two accounts can no longer make every live session answer "busy". Live design stays behind its switch.
- The coming-soon test says where its step check lives now.
- README, llms.txt, the home page's measured card and the guide give the flat-faced second run as measured again on the current kernel, with its commands kept: 396,023 built, 3,977 refused and checked as right, 0 false refusals, 0 wrong solids; over both runs 0 false refusals in 800,000 (the earlier second run's one was fixed). The tests hold the new count, with deliberate breaks for both a count of none and of one. A test comment no longer names a kernel pull request.

public:
- The home page and guide now say every refusal in the 800,000-operation flat-faced measurement was checked as right.
