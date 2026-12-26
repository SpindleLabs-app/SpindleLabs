// Where a sketch's outline is open (Ben 2026-12-22: "the end at (-196.48230874518342, 31.120…) is not joined" named a gap
// too small to see by 14 digits). The numbers in such a message are rounded to 0.001 mm, the modeller's smallest
// feature, and when what is left open is a small gap between two ends the sketch panel and the warning after Finish
// Sketch offer to go there.
import type { SketchXY } from "@fission/core";
import type { Sketch } from "./document.ts";
import { SAME_PLACE } from "./snap.ts";

/** `text` with every number of more than three decimals rounded to three: millimetres nobody has to read past a micrometre. */
export const plainNumbers = (text: string): string => text.replace(/-?\d+\.\d{4,}(?:e[-+]?\d+)?/gi, (n) => String(Math.round(Number(n) * 1000) / 1000 + 0));

/** Why an outline isn't closed, in plain words: an end left loose is a gap, wherever it lies. */
export const openWords = (why: string): string => (/is not joined to another/.test(why) ? "the outline has a gap" : why);

/** Two ends nearly meeting: where they are and how far apart. */
export interface OutlineGap {
  a: SketchXY;
  b: SketchXY;
  mm: number;
}

/** A gap wider than this part of the drawing's size is plain to see, and is what a half-drawn outline has: not offered. */
const SMALL_GAP = 0.1;

/**
 * The narrowest gap between two loose ends (an end where no other line or arc ends) of different curves in `sketch`,
 * when it is small beside the drawing; null when there is none.
 */
export function outlineGap(sketch: Sketch): OutlineGap | null {
  const at = new Map(sketch.points.map((p) => [p.id, [p.x, p.y] as const]));
  const ends = sketch.curves.flatMap((c) => (c.kind === "circle" || c.construction === true ? [] : [c.start, c.end].map((id) => ({ curve: c.id, at: at.get(id)! }))));
  const apart = (p: SketchXY, q: SketchXY) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const loose = ends.filter((e) => !ends.some((o) => o !== e && apart(o.at, e.at) <= SAME_PLACE));
  const xs = ends.map((e) => e.at[0]);
  const ys = ends.map((e) => e.at[1]);
  const size = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  let best: OutlineGap | null = null;
  loose.forEach((e, i) => {
    for (const o of loose.slice(i + 1)) {
      const mm = apart(e.at, o.at);
      if (o.curve !== e.curve && mm <= SMALL_GAP * size && (best === null || mm < best.mm)) best = { a: e.at, b: o.at, mm };
    }
  });
  return best;
}

/** The button that goes to `gap`: its size to 0.001 mm. */
export const gapLabel = (gap: OutlineGap): string => `Show the ${Math.max(0.001, Math.round(gap.mm * 1000) / 1000)} mm gap`;
/** What the button says when pointed at. */
export const GAP_TITLE = "Zoom in on the two ends that don't meet. With the Select tool, drag one onto the other to close the outline.";

/** Where to look and how wide (mm) to see `gap`: its middle, five gaps across, at least 0.1 mm. */
export const gapLook = (gap: OutlineGap): { at: SketchXY; size: number } => ({ at: [(gap.a[0] + gap.b[0]) / 2, (gap.a[1] + gap.b[1]) / 2], size: Math.max(0.1, 5 * gap.mm) });
