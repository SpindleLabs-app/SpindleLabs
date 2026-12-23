fix

- An edit no longer leaves a later item on the wrong side or on half a body (bug-reports #75). A body an earlier edit cuts in two is worked on whole by the Mirror, Copy, Pattern, Combine and Extrude (Cut, Join, Intersect) that were given it: each keeps the new piece as it takes it (`splits`, as a Move does), says nothing while the pieces are one body again, and a piece that was there to pick when the item was made is still left alone. A hidden body's new half is hidden too.
- An uneven Chamfer remembers which face its first distance lies along, so a flipped extrude or a cut at the edge's corner no longer swaps the two; its own Flip still does.
- A construction axis keeps the way it pointed when an edit turns the edge it is made from round in the kernel, and a sketch on a plane made from a body goes with that body as one on its face does.
- A Move of a body whose halves a later-made Join puts together again no longer says a piece is missing.
- Design data version 35 (`splits`, a Chamfer's `sides`, a construction's kept way). Version 34 files open as they were saved.
- Tests: the timeline model works bodies in parts out for itself in whole blocks, with sessions aimed at bodies coming apart (journeys/timeline-splits, two planted bugs), and a browser check (e2e/edit-sides).

public: none
