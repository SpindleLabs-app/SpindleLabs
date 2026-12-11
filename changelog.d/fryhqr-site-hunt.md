fix

- Tick boxes and radios inside a label keep their own size (theme.css): beside words that wrap they shrank to 0 px, so LaserLab's parts could not be turned off, and Settings' snap box and TestLab's Body to test radio sat in the middle of their rows.
- The landing page's "Open the robot arm" no longer brings the Start here card over the arm: the card read the pick after the landing page had already taken it.
- LaserLab: more than three parts left off the bed are grouped (too big, no room), six names each and "and N more", instead of a sentence each; part sizes in the list to 0.01 mm.
- Print preview: the thin-walls warning is a whole line of its own over the time-lapse instead of the cut-off end of the heading; the heading shows four lines on a phone.
- The landing page scrolls and its links work with ?all on for the tab: the home screen opened under it and made it inert (main.ts no longer shows Home under the landing page).
- Demo tour step 12 (Will it hold?): waits up to 30 s for TestLab, keeps its card in view with the solver stage and seconds so far, says what to look at when the result comes, and says plainly when no result comes (no stage for 15 s, or Not run/Stopped) instead of moving on; the drone's study uses the coarse mesh.

public:
- LaserLab's tick boxes for putting parts on or off the bed show again for parts with long names.
- Opening the robot arm from the welcome page no longer covers it with the Start here card.
- LaserLab says which parts don't fit the bed in a short list instead of a long wall of text.
- The print preview shows the whole thin-walls warning instead of cutting it off.
- The welcome page scrolls again for testers using the preview switches.
- The demo tour's stress test step shows its progress on the tour card and explains the colours when the result arrives.
