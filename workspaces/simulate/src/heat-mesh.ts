// The heat study's mesh size (step H4f): Normal leaves the size to the kernel, as every run before H4f did; Fine asks
// for half the kernel's own size (about eight times the points: slower, and the way to check an answer near where a
// held face meets a cooled one, the heat card's outside warning); Coarse asks for twice it, quicker and rougher, but
// never so coarse the mesher has to refine through the part's thickness by itself (minutes, kernel T5c1b).
//
// The kernel's own size is the time limits' formula (core's time-limit.ts) on the part's box, measured along
// directions that turn with the part, so a part gets the same mesh however it is turned:
//   thinnest side t, box diagonal d: size = min(max(t / 2, d / 60), t / KERNEL_THIN_LAYERS).
// The app has only the display mesh, so it measures the box along every set of square directions a part's faces give
// (each flat face's normal, the axis of each face whose triangles are all square to one line, the world's x, y and z,
// each with a partner square to it) and takes the smallest size any of them gives: never more than the kernel's own,
// and the same for the flat-faced parts the kernel's heat test takes now (checked on the real kernel by packages/testing
// journeys/testlab-heat-mesh.journey.ts).

import type { DisplayMesh } from "@fission/core";
import type { HeatMesh } from "./heat-study.ts";

/** The kernel's THIN_LAYERS: its own size is never more than the thinnest side over this (kernel fea limits). */
export const KERNEL_THIN_LAYERS = 1.5;

/** Fine asks for this share of the kernel's own size; Coarse for its inverse, capped by KERNEL_THIN_LAYERS. */
export const FINE_SHARE = 0.5;

/** Mesh sizes as asked: the mesh choices in the order the panel lists them. */
export const HEAT_MESHES: readonly HeatMesh[] = ["coarse", "normal", "fine"];

/**
 * Two directions are one when the sine of the angle between them is at most this; a face's triangles are square to
 * an axis when the cosine is at most this. The display mesh's flat faces are cut exactly from the kernel's planes and a
 * cylinder's triangles each hold a ruling of it, so their normals are true to round-off (about 1e-15 a unit); 1e-6 is
 * far above that and far below any two directions a part is drawn with on purpose (the stress loads' FLAT_FACE).
 */
export const SAME_DIRECTION = 1e-6;

/**
 * The most flat directions measured, largest faces first: keeps a part with hundreds of facets quick. Beyond it, the world's directions and the
 * cylinder axes still count.
 */
export const MOST_DIRECTIONS = 24;

type Vec3 = [number, number, number];
const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: readonly number[], b: readonly number[]): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a: readonly number[], b: readonly number[]): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const norm = (a: readonly number[]) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: readonly number[]): Vec3 | null => {
  const l = norm(a);
  return l > 0 && Number.isFinite(l) ? [a[0] / l, a[1] / l, a[2] / l] : null;
};
const WORLD: readonly Vec3[] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

/** The kernel's own size for a box of `sides` (mm); null for a box with no size. */
export function kernelSizeOf(sides: readonly number[]): number | null {
  if (sides.length !== 3 || !sides.every((s) => Number.isFinite(s) && s > 0)) return null;
  const thinnest = Math.min(...sides);
  return Math.min(Math.max(0.5 * thinnest, norm(sides) / 60), thinnest / KERNEL_THIN_LAYERS);
}

/**
 * The directions the kernel could measure a part by, from its display mesh: each flat face's outward normal (largest
 * face first, at most MOST_DIRECTIONS), the axis of each face whose triangles are all square to one line (a cylinder's
 * side), and the world's x, y and z; each line once, either way along it.
 */
export function partDirections(mesh: Pick<DisplayMesh, "positions" | "indices" | "triangle_faces">): { flat: Vec3[]; axes: Vec3[] } {
  const p = (i: number): Vec3 => [mesh.positions[3 * i], mesh.positions[3 * i + 1], mesh.positions[3 * i + 2]];
  const byFace = new Map<number, Vec3[]>();
  mesh.triangle_faces.forEach((f, t) => {
    const a = p(mesh.indices[3 * t]);
    const b = p(mesh.indices[3 * t + 1]);
    const c = p(mesh.indices[3 * t + 2]);
    const n = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
    if (!(norm(n) > 0)) return;
    const list = byFace.get(f);
    if (list) list.push(n);
    else byFace.set(f, [n]);
  });
  const flats: { n: Vec3; area: number }[] = [];
  const axes: Vec3[] = [];
  for (const each of byFace.values()) {
    const sum: Vec3 = [0, 0, 0];
    let twice = 0;
    for (const n of each) {
      for (let k = 0; k < 3; k++) sum[k] += n[k];
      twice += norm(n);
    }
    const n = unit(sum);
    if (n !== null && each.every((m) => norm(cross(m, n)) / norm(m) <= SAME_DIRECTION)) {
      flats.push({ n, area: twice / 2 });
      continue;
    }
    // Square to one axis: the axis is across the first normal and the one that turns most from it.
    const first = unit(each[0])!;
    let across: Vec3 = [0, 0, 0];
    for (const m of each) {
      const c = cross(first, unit(m)!);
      if (norm(c) > norm(across)) across = c;
    }
    const axis = norm(across) > SAME_DIRECTION ? unit(across) : null;
    if (axis !== null && each.every((m) => Math.abs(dot(m, axis)) / norm(m) <= SAME_DIRECTION)) axes.push(axis);
  }
  flats.sort((a, b) => b.area - a.area);
  const kept: Vec3[] = [];
  const isNew = (d: Vec3, list: readonly Vec3[]) => list.every((e) => norm(cross(d, e)) > SAME_DIRECTION);
  for (const { n } of flats) if (kept.length < MOST_DIRECTIONS && isNew(n, kept)) kept.push(n);
  const keptAxes: Vec3[] = [];
  for (const a of axes) if (isNew(a, keptAxes)) keptAxes.push(a);
  return { flat: kept, axes: keptAxes };
}

/**
 * Every box the part could be measured by, as its three sides (mm), from the display mesh: for each direction (a flat
 * face's normal, a cylinder-like face's axis, a world axis), each partner square to it (a flat face's normal square to
 * it, or a world axis made square to it), and the third square to both.
 */
export function partBoxes(mesh: Pick<DisplayMesh, "positions" | "indices" | "triangle_faces">): number[][] {
  const pos = mesh.positions;
  if (pos.length < 3) return [];
  const width = (d: readonly number[]) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < pos.length; i += 3) {
      const s = pos[i] * d[0] + pos[i + 1] * d[1] + pos[i + 2] * d[2];
      if (s < lo) lo = s;
      if (s > hi) hi = s;
    }
    return hi - lo;
  };
  const { flat, axes } = partDirections(mesh);
  const thirds: Vec3[] = [];
  for (const d of [...flat, ...axes, ...WORLD]) if (thirds.every((e) => norm(cross(d, e)) > SAME_DIRECTION)) thirds.push(d);
  const boxes: number[][] = [];
  const seen = new Set<string>();
  for (const third of thirds) {
    const firsts: Vec3[] = flat.filter((n) => Math.abs(dot(n, third)) <= SAME_DIRECTION);
    for (const w of WORLD) {
      const along = dot(w, third);
      const across: Vec3 = [w[0] - third[0] * along, w[1] - third[1] * along, w[2] - third[2] * along];
      if (norm(across) > 0.5) firsts.push(unit(across)!);
    }
    for (const first of firsts) {
      const second = cross(third, first);
      const key = [first, second, third].map((d) => d.map((x) => Math.abs(x).toFixed(9)).join(",")).sort().join("|");
      if (seen.has(key)) continue;
      seen.add(key);
      boxes.push([width(first), width(second), width(third)]);
    }
  }
  return boxes;
}

/**
 * The display mesh's points are kept in single precision (about 6e-8 of their size), so a box read from them can be a
 * hair over the kernel's (1.8e-8 of it on a plate turned 5°, on the real kernel): each size is taken this share smaller
 * before it is rounded down, so it is never over the kernel's by round-off.
 */
export const SINGLE_PRECISION = 1e-6;

/** Rounded down to three significant figures, so the size sent and shown reads plainly and is never coarser. */
export function downTo3(x: number): number {
  if (!(x > 0) || !Number.isFinite(x)) return x;
  const step = 10 ** (Math.floor(Math.log10(x)) - 2);
  const r = Math.floor(x / step) * step;
  // The step's own rounding can leave 2.4999999999999996 for 2.5: read it back through three figures.
  const shown = Number(r.toPrecision(3));
  return shown <= x ? shown : Number((r - step).toPrecision(3));
}

/**
 * The mesh size (mm) a heat study asks the kernel for: undefined for Normal (the kernel's own); for Fine, FINE_SHARE of
 * the smallest size the kernel could pick (partBoxes); for Coarse, its inverse but no more than the thinnest side any
 * box gives over KERNEL_THIN_LAYERS; each rounded down to three figures. `{ refused }` when the part's size can't be read.
 */
export function meshSizeOf(choice: HeatMesh, mesh: Pick<DisplayMesh, "positions" | "indices" | "triangle_faces">): number | undefined | { refused: string } {
  if (choice === "normal") return undefined;
  const boxes = partBoxes(mesh);
  const sizes = boxes.map(kernelSizeOf);
  if (boxes.length === 0 || sizes.some((s) => s === null))
    return { refused: `the part's size can't be measured, so the ${choice === "fine" ? "Fine" : "Coarse"} mesh can't be sized: choose Normal, which lets the kernel size it.` };
  const own = Math.min(...(sizes as number[]));
  const thinnest = Math.min(...boxes.map((b) => Math.min(...b)));
  return downTo3((1 - SINGLE_PRECISION) * (choice === "fine" ? FINE_SHARE * own : Math.min(own / FINE_SHARE, thinnest / KERNEL_THIN_LAYERS)));
}

/**
 * A stress test's mesh is never coarser than the cube root of the part's volume over this, so a part much bulkier than
 * its walls (an L-bracket, a hook) gets elements that see its arms. Half the box's thinnest side alone gave an L-bracket
 * 60 mm tall and 30 wide with 5 mm legs a 15 mm mesh and a safety factor of 4.26 where a beam sum gives 3.54, the unsafe
 * side; at 500 it reads 3.42. A plate is finer than this already, so its size does not change.
 */
export const MIN_CELLS = 500;

/**
 * Between about 0.9 and 1.4 times a thin wall's thickness the kernel's mesher has to refine its way to a sound mesh, and
 * may pass the solver's cap doing it (U and T shapes with 2 to 3 mm walls, kernel 0.34.27: 76,000 points and 50 s, or a
 * refusal, where the kernel's own size ran). So a size past THIN_BELOW of the usual wall is brought down to it, where
 * the points stay few; past THIN_UP_TO even that asks for more than about 50,000 points, and the kernel's own is kept.
 */
export const THIN_BELOW = 0.85;
export const THIN_UP_TO = 1.3;

/** The surface (mm²) of a display mesh. */
export function meshArea({ positions: p, indices }: Pick<DisplayMesh, "positions" | "indices">): number {
  const at = (i: number): Vec3 => [p[3 * i] - p[0], p[3 * i + 1] - p[1], p[3 * i + 2] - p[2]];
  let twice = 0;
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const [a, b, c] = [at(indices[t]), at(indices[t + 1]), at(indices[t + 2])];
    twice += Math.hypot(...cross(sub(b, a), sub(c, a)));
  }
  return twice / 2;
}

/** The volume (mm³) a closed display mesh holds, by the divergence theorem from its first point (so a part far from the origin loses no figures); exact for flat faces. */
export function meshVolume({ positions: p, indices }: Pick<DisplayMesh, "positions" | "indices">): number {
  const at = (i: number): Vec3 => [p[3 * i] - p[0], p[3 * i + 1] - p[1], p[3 * i + 2] - p[2]];
  let six = 0;
  for (let t = 0; t + 2 < indices.length; t += 3) six += dot(at(indices[t]), cross(at(indices[t + 1]), at(indices[t + 2])));
  return Math.abs(six) / 6;
}

/**
 * The mesh size (mm) a stress study asks for: Normal the smaller of the kernel's own size and the size MIN_CELLS cubes
 * of the volume give (undefined, the kernel's own, where that is the smaller or the walls are too thin for it), Fine FINE_SHARE of that, Coarse its
 * inverse, capped as meshSizeOf's. Heat keeps meshSizeOf: a temperature settles on far fewer points than a stress.
 */
export function stressMeshSizeOf(choice: HeatMesh, mesh: Pick<DisplayMesh, "positions" | "indices" | "triangle_faces">): number | undefined | { refused: string } {
  const plain = meshSizeOf(choice, mesh);
  if (typeof plain === "object") return plain;
  const boxes = partBoxes(mesh);
  const own = Math.min(...boxes.map((b) => kernelSizeOf(b) ?? Number.NaN));
  const count = Math.cbrt(meshVolume(mesh) / MIN_CELLS);
  if (!(count > 0) || !(count < own)) return plain; // also when either can't be measured: the kernel's own
  // Twice the volume over the surface: the thickness of a wide wall, a little under it where the wall has ends.
  const wall = (2 * meshVolume(mesh)) / meshArea(mesh);
  if (count > THIN_UP_TO * wall) return plain;
  const normal = downTo3(Math.min(count, THIN_BELOW * wall));
  if (choice === "normal") return normal;
  return downTo3(choice === "fine" ? FINE_SHARE * normal : Math.min(normal / FINE_SHARE, Math.min(...boxes.flat()) / KERNEL_THIN_LAYERS));
}

/**
 * Whether an answer's mesh is coarser than its walls need and couldn't be made finer (stressMeshSizeOf's THIN_UP_TO):
 * read from the answer's own surface and size, so a Fine run that is still too coarse says so too.
 */
export function wallsTooThin(a: { points: readonly number[]; triangles: readonly number[]; size: number }): boolean {
  const surface = { positions: a.points as number[], indices: a.triangles as number[] };
  const count = Math.cbrt(meshVolume(surface) / MIN_CELLS);
  return a.size > count && count > (THIN_UP_TO * 2 * meshVolume(surface)) / meshArea(surface);
}

/** The panel's words for a mesh choice. */
export function heatMeshWords(choice: HeatMesh): string {
  if (choice === "fine") return "Fine: half the usual size, about eight times the points. Slower, and the way to check an answer, most of all near where a held face meets a cooled one. A big or thin part may be too much for it.";
  if (choice === "coarse") return "Coarse: about twice the usual size. Quicker, for a first look; the numbers are rougher.";
  return "Normal: the size TestLab picks to suit this part.";
}

/**
 * The stress panel's words for a mesh choice (H4g). Fine says why it matters for stress: at a sharp inside corner or
 * the edge of a held face the true stress has no top, so the number found there climbs as the mesh gets finer, while
 * away from them it settles; running Fine and Normal and comparing shows which kind a hot spot is.
 */
export function stressMeshWords(choice: HeatMesh): string {
  if (choice === "fine") return "Fine: half the usual size, about eight times the points. Slower; the stress at sharp inside corners and held edges reads higher the finer the mesh, so compare with Normal to see whether the biggest stress is one of those spots. A big or thin part may be too much for it.";
  if (choice === "coarse") return "Coarse: about twice the usual size. Quicker, for a first look; the numbers are rougher, and the stress usually reads lower than it is.";
  return "Normal: sized to suit this part.";
}

/** Said after the kernel's own words when it refuses a Fine run (most often: too many points for this part). */
export const FINE_REFUSED = " This was with the Fine mesh: Normal asks for about an eighth of the points.";
