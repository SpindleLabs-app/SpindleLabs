fix

- SliceLab, LaserLab, TestLab, File > New and Restore wait for an OK the kernel is still checking, and SliceLab and LaserLab read the design again when it changes.
- SliceLab's print settings, supports among them, stay through Undo and Redo.
- Print check uses the slicer's real least wall and measures bridges to where the material starts; a body resting on another needs no supports; the off-plate words say what to turn off.
- TestLab: the resting shelf is gone (its ends were tested as held solid) and a study that could be one says so; Check the mesh compares what the safety factor uses and says when Fine is hardly finer; material suggestions keep a margin.
- TestLab heat: walls of a sealed space aren't cooled with every other face; plain words for a fluid that warms the part, shared holds and readings beside a hold.
- LaserLab: rolled-back sketches stay off the bed, a refused bed size keeps Save off, and more than 400 overlapping pairs are each asked once.
- Insert > Example models says it is loading and ignores a second press.

public:
- SliceLab always slices your latest design, even if you switch to it right after pressing OK.
- Undo no longer resets your print settings or turns supports off.
- Starting a new design or restoring an earlier version right after OK no longer loses that step from Undo.
- Print check now warns about walls too thin to print that it used to pass, and no longer asks for supports under a part that rests on another.
- Example models say they are loading, and a second press no longer adds them twice.
