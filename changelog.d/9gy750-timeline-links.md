fix

- A sketch point snapped to a corner or an edge of a body hangs on the item that corner comes from, not on the last Cut, Join or Chamfer that changed the body (bug-reports #43): suppressing or deleting an unrelated cut no longer turns off or unlinks later sketches. Older files are upgraded when opened (Design data version 32).
- A Cut, Join or Chamfer put in earlier in the timeline than a sketch already snapped to the body no longer breaks the sketch's links.
- A design with a sketch snapped to a chamfered, shelled or patterned body, or to a cut later changed to a new body, opens again after saving, and files already saved that way open (part of bug-reports #60). A Pattern's copies share their names, so points line up with them but are not pinned to them.
- Changing a Pattern's count changes the later Cuts, Joins, Moves and Patterns that used every one of its copies too, so a drilled plate gets the holes (bug-reports #45); ones that used some copies keep those.

public:
- A project with a sketch snapped to a chamfered, hollowed or patterned body, as in some of the examples, opens again after saving. Projects already saved that way open too.
