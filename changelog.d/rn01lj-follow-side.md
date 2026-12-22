fix

- Design: a point dimensioned from a corner of an earlier body kept the distance but jumped to the other side of the corner when the body changed by more than that distance, with no warning (a peg 10 mm in from a plate's edge landed 10 mm outside it when the plate went from 100 to 80 mm). The sketch's points are now carried along with the corner before the solve, so it keeps its side however far the corner goes. A big design with many sketches on faces also rebuilds several times faster.

public:
- When you resize a part, everything measured from its corners stays on the same side of them, however big the change.
- Designs with many linked parts update much faster after an edit.
