none

- Live previews batch 4b and 4c (DesignLab): while a sketch is edited, whatever is built from it (its extrudes and everything after) is rebuilt on the helper kernel 120 ms after the sketch stops changing (a drag, a typed dimension, any edit; newest only) and drawn in place of the bodies, snapped to and picked so; it stays drawn after Finish Sketch until the app's own rebuild lands (no flash of the old shape); past 5 s a line says Finish Sketch shows them, and an item the sketch makes fail is named. The AI assistant's proposed change is played out on a copy exactly as Accept runs it (`aiPlayed`, shared with `aiCheck`; set_part through the same `partEdit` as the size boxes) and drawn in the view until Accept, Reject or any change. Combine, timeline drags, sketches and the AI share the helper through one lane (`oneAtATime`), never two designs at once. `live-bodies.ts`, `MountedWorkspace.previewCommands`, browser check `e2e/live-sketch-bodies.mjs`, AI check in `e2e/assistant.mjs`.

public:
- While you edit a sketch, the bodies built from it now update as you draw, drag or type a size, before you press Finish Sketch.
- The AI assistant now shows its suggested change in the 3D view before you accept it.
