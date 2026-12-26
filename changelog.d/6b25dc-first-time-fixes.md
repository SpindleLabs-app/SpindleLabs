fix

- A Cut that reaches some of the bodies ticked and not others says which it cuts and which it doesn't, in OK's question ("This cuts Body 2, not Body 1", its button "Cut Body 2") and on the timeline row; it said "The cut removes nothing" while it cut the other body (`misses.ts` `cutBodies`, `cut-ask.ts`).
- Through all pressed for a sketch drawn on a body's face goes into that body; it went away from it. Flip still turns it round. The note after such a Cut no longer says it is cut from a body it only touches.
- A step that kept its old shape because its new one can't be built is named by every export (STL, 3MF, OBJ), by the print's words and on the Slice page, and the file isn't called checked solid; exports said nothing.
- TestLab's guided set-ups with a weight (shelf bracket, hook, shelf, stand) ask "Which way is down when it's in use?" last, with nothing chosen for the person and a big arrow for the answer; Set it up waits for it. They took the drawing's down without asking, so a bracket drawn lying flat got a verdict for the wrong direction.
- TestLab says before the first question that a part with a curved face can't be tested yet (`round-faces.ts`); it said so only at Run.
- The home page, README, llms.txt and the guide name Extrude's join, cut and intersect as a preview while Combine's switch holds them back, held by a check; the home page's two preview cards and the guide's "guided tour" link the tour. `e2e/works-now.mjs` maps every "Works now" line to controls that work at the plain address.

public:
- Exporting or slicing a design with a step that still has its old shape now says so and names the step.
- The home page and the guide say more exactly which tools are open today and which are in preview, and link straight to the guided tour.
