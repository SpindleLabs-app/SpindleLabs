fix

- A sketch point snapped to a corner or an edge of a body hangs on the item that corner comes from, not on the last Cut, Join or Chamfer that changed the body (bug-reports #43): suppressing or deleting an unrelated cut no longer turns off or unlinks later sketches. Older files are upgraded when opened (Design data version 32).
- A Cut, Join or Chamfer put in earlier in the timeline than a sketch already snapped to the body no longer breaks the sketch's links.
- A design with a sketch snapped to a chamfered body or a joined Pattern, or to a cut later changed to a new body, opens again after saving.

public: none
