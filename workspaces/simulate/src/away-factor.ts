// The safety factor away from sharp spots (TestLab trust step TV2, first part): the strength over the biggest
// governing stress more than AWAY of Normal's elements from every held face and sharp inside corner, on the Normal and
// the Fine mesh of a mesh check (mesh-check.ts).
//
// Why: at a perfectly still held edge or a perfectly sharp inside corner the model's stress has no top, so the
// card's safety factor, read at the biggest stress, shrinks with every finer mesh and says nothing on its own (Ben's
// 12 Dec critique). Away from those spots the stress settles (mesh-check.ts, H4i), so a factor read there means
// something, and the spot itself is reported apart.
//
// Governing stress: at each point the larger of its von Mises stress and its largest principal stress σ1 (the
// kernel's per-point `principal`), the same rule as the kernel's own factor (strength over the larger of the biggest
// von Mises stress and the biggest tension), point by point, so a point pulled several ways at once is not rated
// stronger than it is. An answer from a kernel without per-point tension gives no factor here ("no-tension"), never one
// from von Mises alone.
//
// Safe side: both meshes are read at both away peaks (as awayOf does, and why), and the factor uses the largest of
// those four readings; how much they moved from Normal to Fine at the spot that moved most is kept beside it.
//
// EXTRA INFORMATION ONLY, never the card's factor and never a reason to raise a verdict (independent check, 22 Dec
// 2026): AWAY is 2 of Normal's elements, often 8 to 30 mm, and on short or notched parts that band covers the very
// section that breaks. A 40 x 8 x 12 stub under 120 N sideways is 0.93 by hand (6FL / bh², 37.5 MPa), 0.74 on the
// card, 1.16 here; a notched 80 x 15 x 15 bar is 1.31 by hand, 4.75 here. Whatever shows it must keep the card's own
// factor and verdict as they are and label this number as read away from the held and sharp spots.
//
// Only a report (Ben's patent rule, 5 Dec 2026): a number read off the answers, nothing about the shape. Not shown in
// the page yet.

import type { StressTestResult } from "@fission/core";
import { AWAY, meshChange, settles, type Settles } from "./mesh-check.ts";
import { awayPeakOf, stressAt } from "./sharp-spots.ts";

/** Each surface point's governing stress, max(von Mises, σ1), MPa; null when the answer carries no per-point tension. */
export function governingOf(r: Pick<StressTestResult, "vonMises" | "principal">): number[] | null {
  const p = r.principal;
  if (p === undefined || p.length !== r.vonMises.length) return null;
  return r.vonMises.map((vm, i) => Math.max(vm, p[i]));
}

/** The away factor of a Normal and a Fine answer, or why there is none. */
export type AwayFactor =
  | {
      kind: "factor";
      /** The distance from the sharp spots, mm (AWAY × Normal's size). */
      distance: number;
      /** The governing stress the factor is read at: the largest of both meshes read at both away peaks, MPa. */
      stress: number;
      /** Where that reading is. */
      at: [number, number, number];
      /** strength / stress; null when nothing away is stressed. */
      factor: number | null;
      /** (Fine − Normal) / Normal at the away peak that moved most, and whether that settled. */
      change: number;
      settles: Settles;
    }
  | { kind: "no-tension" }
  | { kind: "nothing-away"; distance: number };

export function awayFactorOf(normal: StressTestResult, fine: StressTestResult, strength: number): AwayFactor {
  const gn = governingOf(normal);
  const gf = governingOf(fine);
  if (gn === null || gf === null) return { kind: "no-tension" };
  const distance = AWAY * normal.size;
  const n = awayPeakOf(normal, distance, undefined, gn);
  const f = awayPeakOf(fine, distance, undefined, gf);
  if (n === null || f === null) return { kind: "nothing-away", distance };
  const fineAtN = stressAt(fine, n.at, gf);
  const normalAtF = stressAt(normal, f.at, gn);
  if (fineAtN === null || normalAtF === null) return { kind: "nothing-away", distance };
  const spots = [
    { at: n.at, normal: n.stress, fine: fineAtN },
    { at: f.at, normal: normalAtF, fine: f.stress },
  ];
  let moved = spots[0];
  for (const s of spots) if (Math.abs(meshChange(s.normal, s.fine)) > Math.abs(meshChange(moved.normal, moved.fine))) moved = s;
  let stress = -Infinity;
  let at = spots[0].at;
  for (const s of spots)
    for (const v of [s.normal, s.fine])
      if (v > stress) {
        stress = v;
        at = s.at;
      }
  const change = meshChange(moved.normal, moved.fine);
  return { kind: "factor", distance, stress, at, factor: stress > 0 ? strength / stress : null, change, settles: settles(change) };
}
