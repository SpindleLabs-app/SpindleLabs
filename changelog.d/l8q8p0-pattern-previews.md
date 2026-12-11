none

- Pattern previews its copies when editing a joined Pattern, one whose bodies a later item changes, and one that failed after finding its bodies: drawn from the bodies as the Pattern copies them (rebuild.ts `patterned`), never drawn as joined; the panel says the copies are unjoined until OK, and how many are drawn when a big pattern is capped for speed.
- Pattern warns before OK when copies would touch or overlap each other, from the kernel's exact distance between the body and its moved copy, and suggests a spacing or count that keeps them apart; with Join on it is a quiet note. Nothing is refused.

public:
- Pattern now shows a live preview when you edit a joined pattern, like the drone frame's arms, instead of waiting for OK.
- Pattern now warns you before you press OK if the copies would touch or overlap each other, and suggests a spacing or count that keeps them apart.
