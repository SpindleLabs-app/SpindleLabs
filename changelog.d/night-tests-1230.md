fix

- Sketch: whether Separate is on is read when a drag's turn comes, not as the point is pressed. A shape button pressed just before the drag was still waiting then, so the drag separated the corner although Separate had been turned off (private bug-reports #100; three rows in the press-pairs table).
- The random tester never presses Enter on a control that leaves the app (#114), and the hunt for the planted Delete question bug goes for that question as soon as the page offers it (#112).
- The memory check waits for SliceLab's answer before it leaves (#113): left at once, a slow machine was still slicing and a quick one was not, and the memory read level or growing by luck.
- Tests for the gaps found by changing the code on purpose, in the project reader, TestLab's suggestions, the shared view and the browser's store (#19, #27, #103, #110, #111); the project reader's run gives a slow machine more time, so a change nothing catches no longer counts as caught because it ran out.

public:
- Sketch: dragging a corner right after turning Separate off with another tool moves the corner instead of pulling it apart.
