// Whether the part tested has a round face (a hole, a rounded edge, a ball), told from its display mesh, so TestLab says
// at the start that it can't test it yet: the kernel's Run refuses any face that isn't flat, and a person met that only
// after answering the whole set-up (beginner run 22 Dec 2026). Goes when Run takes round faces.

import type { DisplayMesh } from "@fission/core";
import { FLAT_FACE } from "./run.ts";

type Mesh = Pick<DisplayMesh, "positions" | "indices" | "triangle_faces">;
const known = new WeakMap<Mesh, boolean>();

/** Whether any face of the mesh turns from its own area-weighted normal by more than FLAT_FACE (run.ts `faceFacts`' rule, for every face in one pass). Kept by mesh. */
export function hasRoundFaces(mesh: Mesh): boolean {
  let round = known.get(mesh);
  if (round === undefined) known.set(mesh, (round = look(mesh)));
  return round;
}

function look({ positions: p, indices, triangle_faces }: Mesh): boolean {
  // Each triangle's cross product (twice its area, along its normal), and each face's sum of them.
  const n = new Float64Array(3 * triangle_faces.length);
  const sums = new Map<number, [number, number, number]>();
  triangle_faces.forEach((f, t) => {
    const [a, b, c] = [3 * indices[3 * t], 3 * indices[3 * t + 1], 3 * indices[3 * t + 2]];
    const [ux, uy, uz] = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]];
    const [vx, vy, vz] = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
    n[3 * t] = uy * vz - uz * vy;
    n[3 * t + 1] = uz * vx - ux * vz;
    n[3 * t + 2] = ux * vy - uy * vx;
    const s = sums.get(f) ?? [0, 0, 0];
    for (let k = 0; k < 3; k++) s[k] += n[3 * t + k];
    sums.set(f, s);
  });
  return triangle_faces.some((f, t) => {
    const [x, y, z] = [n[3 * t], n[3 * t + 1], n[3 * t + 2]];
    const s = sums.get(f)!;
    const [l, m] = [Math.hypot(x, y, z), Math.hypot(...s)];
    if (l === 0) return false;
    // A closed round face (a ball) sums to nothing: round.
    return !(m > 0) || Math.hypot(y * s[2] - z * s[1], z * s[0] - x * s[2], x * s[1] - y * s[0]) / (l * m) > FLAT_FACE || x * s[0] + y * s[1] + z * s[2] < 0;
  });
}

/** What the page says over the set-up of such a part, `label` the body's name. */
export const roundFacesWords = (label: string): string => `${label} has a hole or another curved face. TestLab can only test parts whose faces are all flat so far, so Run will refuse it.`;
