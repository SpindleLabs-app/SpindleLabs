none

- Pattern previews its copies when editing a joined Pattern, one whose bodies a later item changes, and one that failed after finding its bodies: drawn from the bodies as the Pattern copies them (rebuild.ts `patterned`), never drawn as joined; the panel says the copies are unjoined until OK, and how many are drawn when a big pattern is capped for speed (from SL #997).
- Pattern warns before OK when copies would touch or overlap each other, from the kernel's exact distance between the body and its moved copy, and suggests a spacing or count that keeps them apart; with Join on it is a quiet note. Nothing is refused (from SL #997).
- Edit feature on an Extrude, Box, Cylinder or Sphere previews live as sizes are typed (edit-preview.ts): the item's own body built again at the typed sizes, drawn in place when nothing after it changes that body (exactly what OK makes), else see-through (red for a Cut) with words; sizes that build nothing, and Through all, say there is no preview.
- An edited Chamfer or Shell whose body a later item changes now previews too: the body it was made from, cut or hollowed at the new size, drawn see-through with words, in place of "No preview".

public:
- Editing a Box, Cylinder, Sphere or Extrude now shows the new shape live as you type its sizes, before you press OK.
- Editing a Chamfer or Shell now always shows a live preview, even when later steps change the body.
- Pattern now shows a live preview when you edit a joined pattern, like the drone frame's arms, instead of waiting for OK.
- Pattern now warns you before you press OK if the copies would touch or overlap each other, and suggests a spacing or count that keeps them apart.
