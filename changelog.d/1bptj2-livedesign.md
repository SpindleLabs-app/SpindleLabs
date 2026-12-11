none

- Live design (LV1d, behind ?live): the pen holder's undo history is sent as steps (each history change once the design is drawn, with words such as "Undo Extrude 1" and a fingerprint of the solids drawn); a viewer takes each step in place without mounting Design again (its built bodies, camera and panels kept), names it "Name: label" in its history, takes back any change made on its side, loads the whole design afresh when the fingerprint differs (and reports it), and only watches when the holder builds with another kernel release. Core: `History.lastChange()` and `MountedWorkspace.follow`/`fingerprint`. Fixed on the way: a holder that never changed the pen kept no heartbeat, so it lost the pen 15 s after starting.

public: none
