fix

- Dragging a sketch corner moves every line that meets there, also in sketches whose lines only touched (the example models). A line's end let go on another point joins it, or a body's corner, shown before it is let go. The new Separate button takes one line off a corner on purpose.
- A sketch point whose body edge is gone can be dragged again.
- Changing a dimension or adding a constraint no longer pulls touching corners apart.

public:
- Dragging a corner in a sketch now keeps every line that meets there together, in the example models too.
- Drag a line's end onto another point to join them: you see the join before you let go. To pull one line off a corner, press Separate, then drag.
- A sketch point that was attached to a body you have since deleted can be dragged again.
