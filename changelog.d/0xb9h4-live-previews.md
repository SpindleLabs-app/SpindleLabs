none

- Combine previews live (preview-tint.ts, combine-result.ts): a new Combine's tool bodies are drawn see-through in the operation's colour (Join blue, Cut red, Intersect amber), and the result itself is drawn in place exactly as OK makes it, worked out in the background on a helper kernel (a second worker, so the app's kernel is never held up) with the same rebuild OK's check uses, newest picks only. Past 5 s the ghost stays and the line says the result shows after OK (a late answer for the picks shown is still drawn); a refusal says why; with no helper (one core or under 2 GB) the ghost alone. An edited Combine's new result is previewed the same way. A click on the drawn result picks the body whose surface is nearest the point (a cut's wall picks its tool). On a phone the line is said over the view.
- Extrude's preview is amber for Intersect (red for Cut, blue for Join, as before), in a new Extrude and in Edit feature, and the panel names the colour.
- Mirror body previews live (mirror-preview.ts): while a Modify ▾ Mirror row is pointed at, focused or held under a finger, each picked body's mirror image across that plane is drawn see-through where OK puts it, with words over the view; Modify ▾ rows can now carry a preview (menu-button.ts `preview`).
- A sketch dimension's typed value re-solves the sketch live (the same solve Enter uses), drawn before Enter and held from Enter until the record lands (no flash back to the old size); a value the solver refuses says why and draws the sketch as it is; Escape draws it back.
- Delete's question draws what goes red in the view while it asks: the item's bodies and those of items built from it that fail (delete-ask.ts `goes`).
- Edit feature on a Through all Cut or Intersect previews it at the length the rebuild gives it (from the boxes of its bodies as built just before it), in place of "No preview".

public:
- Typing a sketch dimension now moves the sketch live as you type, before you press Enter.
- Pointing at a Mirror body choice in Modify now shows the mirror image where it will go before you pick it.
- When Delete asks before removing something, the bodies that will go are shown in red.
