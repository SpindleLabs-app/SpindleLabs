fix

- Flip on an extrude carries the sketches and extrudes standing on its ends: they turn round with it instead of ending up inside the body, and a hole cut into an end still goes into the body. Each keeps the x and y it was drawn at. The same when a side of an extrude is dragged round to face the other way.
- Design data version 38: files saved before look as they were saved. A part saved with its extrude not flipped carries its pegs from its next Flip.
- The naming and stack models follow the new rule, with its hand-worked cases worked again.
- Tests: hand-worked parts, 40 seeded towers flipped at random against plain arithmetic, a journey in the app and a browser check at 1280 and 375 px.

public:
- Flipping an extrude now turns whatever is built on its ends round with it, instead of leaving it inside the part.
