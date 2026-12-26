fix

- Design no longer moves a body without saying so (Design data version 33). An extrude of one of two overlapping circles' crescents keeps its last shape when a curve drawn across it takes the crescent away, instead of taking the other one; what is drawn on an extrude from XZ or YZ stays on it when that extrude's sketch is deleted or crossed, and a design saved with a Join after it opens as it was on screen; a sketch on a deleted construction plane stays where the plane last was; a sketch on a Chamfer's sloping face goes with its body's Moves.
- A Move no longer warns that a body was used up when it is part of another body the Move holds.
- Files saved before open where they were saved.

public:
- Fixed: a body could jump to another place, with no warning, after you deleted or changed a sketch earlier in the timeline.
- Fixed: an extrude of one of two overlapping circles could switch to the other side when you drew across it. It now keeps its shape and tells you.
