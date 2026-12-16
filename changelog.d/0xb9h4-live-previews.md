none

- Combine previews live (preview-tint.ts): a new Combine's tool bodies are drawn see-through in the operation's colour (Join blue, Cut red, Intersect amber) over the target, and the panel says what OK does with them and that the result shows after OK; the boolean is still worked out only by OK, so no result is ever drawn. An edited Combine says there is no preview (its tools are part of the result shown).
- Extrude's preview is amber for Intersect (red for Cut, blue for Join, as before), in a new Extrude and in Edit feature, and the panel names the colour.
- Mirror body previews live (mirror-preview.ts): while a Modify ▾ Mirror row is pointed at, focused or held under a finger, each picked body's mirror image across that plane is drawn see-through where OK puts it, with words over the view; Modify ▾ rows can now carry a preview (menu-button.ts `preview`).
- A sketch dimension's typed value re-solves the sketch live (the same solve Enter uses), drawn before Enter; a value the solver refuses says why and draws the sketch as it is; Escape draws it back.
- Delete's question draws what goes red in the view while it asks: the item's bodies and those of items built from it that fail (delete-ask.ts `goes`).
- Edit feature on a Through all Cut or Intersect previews it at the length the rebuild gives it (from the boxes of its bodies as built just before it), in place of "No preview".

public:
- Typing a sketch dimension now moves the sketch live as you type, before you press Enter.
- Pointing at a Mirror body choice in Modify now shows the mirror image where it will go before you pick it.
- When Delete asks before removing something, the bodies that will go are shown in red.
