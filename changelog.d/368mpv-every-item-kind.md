fix

- A Shell that leaves two separate bodies now lists both, and both go into the STL and to SliceLab; one was left out while the app said the solid was checked.
- Dragging a Move in the timeline to before a sketch drawn on a Chamfer's or Shell's face is refused in words, as for every other kind of item, instead of carrying what was drawn there away.
- Create sketch no longer lights up the faces of a Pattern's copies, and a click on one says why it can't be used.
- Pattern takes the separate body an Extrude Join leaves.
- Refusals name items, never inside ids, and call a Combine, Chamfer, Pattern or Shell what it is.
- A test walks every kind of timeline item through every list that goes by kind.

public: none
