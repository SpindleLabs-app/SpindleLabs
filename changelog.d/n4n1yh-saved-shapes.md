none

- An opened .spindle package's mesh cache is now shown at once while the design is rebuilt from its history (.spindle plan PR 5a2): grey and see-through, with the note "Showing the saved shapes while the design rebuilds…", framed as the rebuild will be, in place of the loading picture. Nothing in it can be hovered, picked, measured or exported (the old body is dropped from the view meanwhile). The rebuild takes its place the moment its body is drawn (the cache always loses), and the shell ends it once the design is on screen or the project is replaced. A cache made by another kernel build is shown and rebuilt the same way; a stale cache is never shown. Viewport: SavedShapesLayer, Viewer.showSavedShapes. Tests: hand-worked flat normals, 200 seeded meshes against three.js, the shell's note rules, mutation testing (two equivalent survivors: an over-read loop bound reads NaN, which is dropped anyway), and a browser check at 1280 and 375 px with a held-back kernel.

public:
- Opening a saved project file now shows its shapes straight away, greyed out, while the design is rebuilt and checked.
