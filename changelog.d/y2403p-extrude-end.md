none

- Extrude ends on a flat face clicked in the view (Up to a face, in Extrude and in Edit feature, for a separate piece, Join, Cut or Intersect). The face is saved by its name and found again on every rebuild, so the extrude still reaches it after either part changes; it goes whichever way the face lies. Faces must be parallel to the sketch. A face that is gone, curved, tilted, level with the sketch or behind it is refused in words.
- Through this wall only, beside Through all: a Cut as long as the first wall in its way, found on every rebuild. Behind `?combine`, as the Operation row is.
- Design data version 37 holds both ends; older files open as they were.
- The STL of an extrude whose length is found takes the rebuild's length, and the Parameters section shows no distance to type for one.
- Tests: hand-worked parts, 60 seeded stacks of plates against plain arithmetic on heights before and after an edit, planted faults, journeys in the app, and a browser check at 1280 and 375 px.

public:
- Extrude can now go up to a face: press "Up to a face", click a flat face, and the extrude stops there, even after you change the parts.
