// Supports the slicing engine left out because they had nothing to stand on (its leftOutSupports list): the warning's
// words, and where each one is. An empty list means nothing is known to say, never that every overhang is held up: a gap
// too narrow for a line of support isn't listed. So nothing here, and nothing that uses it, may say "all supported".

import type { LeftOutSupport, Playback } from "@fission/core";

/** What a slice says of its left-out supports; an engine from before the list (kernel 0.34.27 and older) sends none. */
export type LeftOutFacts = { leftOutSupports?: readonly LeftOutSupport[] };

/** The supports left out, as a list whatever the engine sent. */
export const leftOutSupportsOf = (print: LeftOutFacts): readonly LeftOutSupport[] => print.leftOutSupports ?? [];

/** The warning for supports left out, or null with none. It says "may": a small gap often bridges fine. */
export function leftOutSupportsWords(print: LeftOutFacts): string | null {
  const out = leftOutSupportsOf(print);
  if (out.length === 0) return null;
  if (out.length === 1) return `One support was left out because there was nothing for it to stand on. The overhang above it, about ${out[0].max[2].toFixed(1)} mm up, may sag. Try turning the part over, or leave more room under it.`;
  return `${out.length} supports were left out because there was nothing for them to stand on. The overhangs above them may sag. Try turning the part over, or leave more room under them.`;
}

/** The same in the preview, short since it lies over the picture. `outlined`: each place has its white outline (there is none without 3D drawing). `at`: which place is shown now, from 0, of several. */
export function leftOutPreviewWords(count: number, outlined: boolean, at: number | null = null): string {
  const place = at === null || count === 1 ? "" : `Place ${at + 1} of ${count}. `;
  if (count === 1) return `One support was left out${outlined ? " around the white outline" : ""}. The overhang above it may sag.`;
  return `${place}${count} supports were left out${outlined ? " around the white outlines" : ""}. The overhangs above them may sag.`;
}

/** The layer (from 0) whose top is nearest `z` mm above the bed: for a support's own top, the last layer before what it should have held. */
export function layerNearest(p: Pick<Playback, "layers">, z: number): number {
  let best = 0;
  for (let k = 1; k < p.layers.length; k++) if (Math.abs(p.layers[k].z - z) < Math.abs(p.layers[best].z - z)) best = k;
  return best;
}
