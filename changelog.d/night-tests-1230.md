fix

- Sketch: whether Separate is on is read when a drag's turn comes, not as the point is pressed. Behind other work, the Select press that turns it off was still waiting then, so the drag separated the corner all the same, and a Separate still waiting was missed (private bug-reports #100; rows in the press-pairs table and separate-drags.journey.ts).
- The random tester never presses Enter on a control that leaves the app (#114), and the hunt for the planted Delete question bug goes for that question as soon as the page offers it (#112).
- The memory check waits for SliceLab's answer before it leaves (#113): left at once, a slow machine was still slicing and a quick one was not, and the memory read level or growing by luck.
- When the page hasn't settled 6 s after an action, the random tester's message says how much of that time the kernel worked (#115: whether the page or the kernel was slow could not be told).
- Tests for the gaps found by changing the code on purpose, in the project reader, TestLab's suggestions, the shared view and the browser's store (#19, #27, #103, #110, #111); the project reader's run gives a slow machine more time, so a change nothing catches no longer counts as caught because it ran out.
- Four tests that failed only on a busy machine wait for the thing itself instead of a set time: live design's tests wait until no SHA-256 is under way, and SliceLab's page tests wait for the slice's result. No time limit was raised.

public:
- Sketch: pressing Select to turn Separate off and dragging a corner straight away moves the corner instead of pulling it apart.
