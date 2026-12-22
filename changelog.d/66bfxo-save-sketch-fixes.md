fix

- Save (Ctrl+S, the Save icon and Save as plain JSON) pressed while a step's OK is still being checked now waits for it, so the file holds that step; it was left out while the page said Saved.
- Saving from another workspace while Design's rebuild was still under way no longer stores the shape before the change as the file's saved shapes.
- Save picture waits for the design's own shapes when an opened file's saved shapes still show.
- A design whose drawn shapes are too big for a file's saved shapes now saves without them, instead of failing; a file holding a part named "Mesh.json" saves again.
- Editing a sketch on a construction plane (deleting a line or point, pinning, projecting) no longer makes a project that won't open; files saved that way open again.
- A dimension's size typed without pressing Enter is now kept when you press Finish Sketch, choose another tool or click elsewhere; it went back to the old size without a word.
- The angle boxes in a sketch take a decimal comma ("22,5"), as the length boxes do.
- While dragging a sketch point, the live view now shows what letting go leaves: an extrude whose outline the drag spoils keeps its last shape, instead of vanishing until you let go.

public:
- Saving straight after pressing OK now always includes that last step.
- Saving from another workspace while the design is still updating no longer stores an out-of-date shape in the file.
- Save picture waits until the design itself is on screen.
- Very large designs save without failing.
- A dimension typed in a sketch is kept when you press Finish Sketch, pick another tool or click elsewhere, without needing Enter.
- Sketch angle boxes accept a decimal comma, like 22,5.
- While dragging a sketch point, the live view shows exactly what letting go will give.
