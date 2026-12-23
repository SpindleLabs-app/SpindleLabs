fix

- Dragging a corner of a sized sketch never turns a dimension the other way round (kernel-results #338, Q-1): a drag step tells the solver where the point was, and a step whose answer turns a sized line by more than a quarter turn is tried again half as far, then refused.

public:
- Dragging a corner of a sketch with dimensions no longer flips part of it: a keyway stays cut in, however far off the pointer goes.
