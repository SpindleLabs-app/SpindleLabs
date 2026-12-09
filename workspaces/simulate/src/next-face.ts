// H5g2 "Next face here": on a phone a face too thin to hit, or hidden behind another, is reached by tapping the same
// spot again. The viewport hands over every face under the finger, nearest first (ViewportPick.under, only on a
// finger's tap on the spot of the one before, the view unchanged); the page swaps the face the last tap picked for the
// next one under the finger the group can take, in one undo step; after the deepest it lets the last one go, so tapping
// on round the same spot ends where it began. Pure, so the rule is tested by hand (test/next-face.test.ts).

/**
 * The face to swap `previous` (the face the last tap left picked) for: the first after it in `under` that `usable`
 * allows (not already in the group, a name of its own); null when none is left (the last is let go); undefined when
 * `previous` is not under the finger at all (then the tap is a plain one).
 */
export function nextFaceHere(previous: number, under: readonly number[], usable: (face: number) => boolean): number | null | undefined {
  const i = under.indexOf(previous);
  if (i < 0) return undefined;
  for (const f of under.slice(i + 1)) if (f !== previous && usable(f)) return f;
  return null;
}

/**
 * The words over the view after a step: which face now, how deep (k of n under the finger, k from 1), and what the next
 * tap on the spot does (`more`: another face there can be taken; else it lets this one go); `label` null when the last
 * was let go.
 */
export function nextFaceWords(label: string | null, k: number, n: number, more: boolean): string {
  if (label === null) return "Next face here: nothing picked here now. Tap the same spot again to start from the front.";
  return `Next face here: ${label} (${k} of ${n} under your finger). Tap the same spot again ${more ? "for the next" : "to let it go"}.`;
}

/** Added to the picking hint on a touch screen, so a person knows the same spot again moves on. */
export const NEXT_FACE_HINT = "Tap the same spot again for the face behind it.";
