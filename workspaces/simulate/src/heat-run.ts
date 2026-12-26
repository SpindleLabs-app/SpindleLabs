// A heat study (heat-study.ts, H4b) turned into the kernel's heat test (core's `HeatTest`) on the body as it is now.
// Everything the kernel refuses is refused here first, in words (`heatProblems`, then the one check that needs the
// body's faces: touching faces held at different temperatures), so Run never meets a surprise refusal. H4c adds the
// answer's checks and the screen.
//
// Units: the library's conductivity is W/(m·K), a power W, a flux W/m², a film coefficient W/(m²·K) and a temperature
// °C: the kernel's heat test takes each as it is, so nothing is converted.

import type { DisplayMesh, HeatHeated, HeatTest } from "@fission/core";
import { materialLibrary } from "@fission/core";
import type { StudyNow } from "./faces.ts";
import { meshSizeOf } from "./heat-mesh.ts";
import { filmCoefficient, groupName, heatProblems, type HeatStudy } from "./heat-study.ts";
import { pickKey, type HeldFace, type PickKey } from "./picks.ts";

/**
 * How close two faces' mesh points must be for the faces to touch, mm: 1e-5 (10 nm), the kernel's own tolerance.
 * Faces that share an edge or a corner share its points exactly (both faces' triangles are cut from the one edge's
 * points); faces that don't touch are kept apart by far more than this by the kernel, which merges anything closer.
 */
export const TOUCH = 1e-5;

/** The faces of a group found on the body now, by index, each once; a face a join cut into pieces is every piece (as run.ts). */
export function heatIndices(faces: readonly HeldFace[], now: StudyNow & { pieces?: ReadonlyMap<PickKey, readonly number[]> }): number[] {
  const out = new Set<number>();
  for (const f of faces) {
    const pieces = now.pieces?.get(pickKey(f));
    if (pieces !== undefined) for (const p of pieces) out.add(p);
    else {
      const at = now.found.get(pickKey(f));
      if (at?.status === "found") out.add(at.face);
    }
  }
  return [...out];
}

/** Each mesh's sealed faces, found once (a mesh is never changed once made). */
const sealedOf = new WeakMap<object, ReadonlySet<number>>();

/**
 * The faces that wall a space sealed inside the part (a Shell with no face open), by index. The triangles joined side to
 * side make up the part's skins; the one round a sealed space is wound to face into it, so as a solid of its own its
 * volume, Σ a·(b × c)/6, comes out below 0 where an outside skin's is above. A skin with a side that isn't shared by
 * exactly two triangles isn't closed, so it says nothing and is taken as outside.
 */
export function sealedFaces(mesh: Pick<DisplayMesh, "positions" | "indices" | "triangle_faces">): ReadonlySet<number> {
  const kept = sealedOf.get(mesh);
  if (kept !== undefined) return kept;
  const count = mesh.triangle_faces.length;
  // Faces that meet share their edge's points exactly (TOUCH, above) though each has its own copies: one number a place.
  const places = new Map<string, number>();
  const place = Array.from({ length: mesh.positions.length / 3 }, (_, i) => {
    const key = `${mesh.positions[3 * i]},${mesh.positions[3 * i + 1]},${mesh.positions[3 * i + 2]}`;
    if (!places.has(key)) places.set(key, places.size);
    return places.get(key)!;
  });
  const sides = new Map<string, number[]>();
  for (let t = 0; t < count; t++)
    for (let k = 0; k < 3; k++) {
      const [a, b] = [place[mesh.indices[3 * t + k]], place[mesh.indices[3 * t + ((k + 1) % 3)]]];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      const has = sides.get(key);
      if (has) has.push(t);
      else sides.set(key, [t]);
    }
  const next: number[][] = Array.from({ length: count }, () => []);
  const open = new Set<number>();
  for (const ts of sides.values()) {
    if (ts.length !== 2) ts.forEach((t) => open.add(t));
    for (const t of ts) next[t].push(...ts);
  }
  const out = new Set<number>();
  const seen = new Uint8Array(count);
  const at = (i: number) => [mesh.positions[3 * i], mesh.positions[3 * i + 1], mesh.positions[3 * i + 2]];
  for (let start = 0; start < count; start++) {
    if (seen[start]) continue;
    const skin = [start];
    seen[start] = 1;
    let closed = true;
    let six = 0;
    for (let i = 0; i < skin.length; i++) {
      const t = skin[i];
      if (open.has(t)) closed = false;
      const [a, b, c] = [0, 1, 2].map((k) => at(mesh.indices[3 * t + k]));
      six += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
      for (const n of next[t]) if (!seen[n]) (seen[n] = 1), skin.push(n);
    }
    if (closed && six < 0) for (const t of skin) out.add(mesh.triangle_faces[t]);
  }
  sealedOf.set(mesh, out);
  return out;
}

/**
 * The faces a cooling on every other face takes on the part now (H5b), in face order: every face of the part (`now`'s
 * faces, the joined part's on a join) that no hold, heater or other cooling has, and that isn't the wall of a sealed
 * space (`sealedFaces`): air shut in the part has nowhere to take the heat, so cooling those walls as the room does read
 * far too cool (bug-reports #40: 37.8 °C where 53.3 is right). Left with no fluid they err warm, the safe side. Heated faces are left out too: a
 * heater's face cooled as well would take heat away the person never set, and leaving it out errs warm, the safe side.
 * Worked out afresh from the part each time, so faces an edit adds or splits are in it, and a face picked into
 * another group leaves it.
 */
export function othersIndices(study: HeatStudy, now: StudyNow & { pieces?: ReadonlyMap<PickKey, readonly number[]> }): number[] {
  const taken = new Set([...study.held, ...study.heated, ...study.cooled.filter((c) => !c.others)].flatMap((g) => heatIndices(g.faces, now)));
  const sealed = sealedFaces(now.faces.mesh);
  const out: number[] = [];
  for (let f = 0; f < now.faces.faces.length; f++) if (!taken.has(f) && !sealed.has(f)) out.push(f);
  return out;
}

/** The words for a cooling on every other face that has no face left on the part now; empty when there is none such. */
export function othersProblems(study: HeatStudy, now: StudyNow & { pieces?: ReadonlyMap<PickKey, readonly number[]> }): string[] {
  const i = study.cooled.findIndex((c) => c.others);
  if (i < 0 || othersIndices(study, now).length > 0) return [];
  return [`${groupName("cooled", i)} is on every other face, but no face is left: every face${sealedFaces(now.faces.mesh).size > 0 ? " but the walls of the sealed space inside" : ""} is held, heated or cooled by another group. Take it off.`];
}

/** A cooled group's faces on the part now: its own picks, or every other face for a cooling on every other face. */
export const coolerIndices = (study: HeatStudy, c: HeatStudy["cooled"][number], now: StudyNow & { pieces?: ReadonlyMap<PickKey, readonly number[]> }): number[] => (c.others ? othersIndices(study, now) : heatIndices(c.faces, now));

/**
 * Whether two faces of a display mesh touch: some point of one lies within TOUCH of some point of the other. Points
 * are binned in cubes TOUCH wide, so each is compared only with the 27 cubes round it.
 */
export function facesTouch(mesh: Pick<DisplayMesh, "positions" | "indices" | "triangle_faces">, a: number, b: number): boolean {
  const pointsOf = (face: number): number[] => {
    const out = new Set<number>();
    mesh.triangle_faces.forEach((f, t) => {
      if (f === face) for (let k = 0; k < 3; k++) out.add(mesh.indices[3 * t + k]);
    });
    return [...out];
  };
  const cell = (i: number) => [0, 1, 2].map((k) => Math.floor(mesh.positions[3 * i + k] / TOUCH));
  const bins = new Map<string, number[]>();
  for (const i of pointsOf(a)) {
    const key = cell(i).join(",");
    bins.set(key, [...(bins.get(key) ?? []), i]);
  }
  for (const j of pointsOf(b)) {
    const [x, y, z] = cell(j);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++)
          for (const i of bins.get(`${x + dx},${y + dy},${z + dz}`) ?? []) {
            const d = Math.hypot(mesh.positions[3 * i] - mesh.positions[3 * j], mesh.positions[3 * i + 1] - mesh.positions[3 * j + 1], mesh.positions[3 * i + 2] - mesh.positions[3 * j + 2]);
            if (d <= TOUCH) return true;
          }
  }
  return false;
}

/**
 * Said when two holds at one temperature touch: the kernel counts the heat through the edge they share for the first of
 * them, so each one's share leans on their order (an even L read 695.7 and 504.0 W, 594.4 each by hand; bug-reports #40).
 * Null when none do.
 */
export function sharedHoldWords(study: HeatStudy, now: StudyNow & { pieces?: ReadonlyMap<PickKey, readonly number[]> }): string | null {
  const groups = study.held.map((g, i) => ({ name: groupName("held", i), t: g.temperature, faces: heatIndices(g.faces, now) }));
  for (let i = 0; i < groups.length; i++)
    for (let j = i + 1; j < groups.length; j++)
      if (groups[i].t === groups[j].t && groups[i].faces.some((a) => groups[j].faces.some((b) => a !== b && facesTouch(now.faces.mesh, a, b))))
        return `${groups[i].name} and ${groups[j].name} touch at one temperature, so the heat where they meet all counts for ${groups[i].name}: trust the two added together, not each. The temperatures are right.`;
  return null;
}

/**
 * The words for each pair of touching faces held at different temperatures (the kernel's refusal: the heat between
 * them would be endless along where they meet, so no mesh gives a number to trust); empty when there are none.
 */
export function touchingProblems(study: HeatStudy, now: StudyNow & { pieces?: ReadonlyMap<PickKey, readonly number[]> }): string[] {
  const out: string[] = [];
  const named = now.faces.labels;
  const groups = study.held.map((g, i) => ({ name: groupName("held", i), t: g.temperature, faces: heatIndices(g.faces, now) }));
  for (let i = 0; i < groups.length; i++)
    for (let j = i + 1; j < groups.length; j++) {
      if (groups[i].t === groups[j].t) continue;
      for (const a of groups[i].faces)
        for (const b of groups[j].faces)
          if (a !== b && facesTouch(now.faces.mesh, a, b))
            out.push(
              `${named[a] ?? `Face ${a + 1}`} (${groups[i].name}) and ${named[b] ?? `Face ${b + 1}`} (${groups[j].name}) touch but are held at different temperatures: the heat between them would be endless where they meet. Hold faces that don't touch, or give them one temperature.`,
            );
    }
  return out;
}

/**
 * The study as the kernel's heat test on the body now (`now`, from the same look-up whose body is tested): the
 * material's conductivity, each group's faces by index and its numbers as they are, and the mesh size the study asks
 * for (H4f, heat-mesh.ts: Normal leaves it to the kernel, Fine and Coarse are worked out from the part's display mesh).
 * Refused in words, first problem first, for anything the kernel would refuse (and the app's own limits).
 */
export function heatTestOf(study: HeatStudy, now: StudyNow & { pieces?: ReadonlyMap<PickKey, readonly number[]> }): HeatTest | { refused: string } {
  const problems = [...heatProblems(study, now.lost), ...touchingProblems(study, now)];
  problems.push(...othersProblems(study, now));
  if (problems.length > 0) return { refused: problems[0] };
  // heatProblems has checked the material is in the library with a usable conductivity.
  const conductivity = materialLibrary().get(study.material!)!.thermal!.conductivity;
  const size = meshSizeOf(study.mesh, now.faces.mesh);
  if (typeof size === "object") return size;
  const test: HeatTest = { conductivity };
  const held = study.held.map((g) => ({ faces: heatIndices(g.faces, now), temperature: g.temperature }));
  const heated = study.heated.map((g): HeatHeated => (g.unit === "W" ? { faces: heatIndices(g.faces, now), power: g.amount } : { faces: heatIndices(g.faces, now), flux: g.amount }));
  const cooled = study.cooled.map((g) => ({ faces: coolerIndices(study, g, now), coefficient: filmCoefficient(g), ambient: g.temperature }));
  if (held.length > 0) test.held = held;
  if (heated.length > 0) test.heated = heated;
  if (cooled.length > 0) test.cooled = cooled;
  if (size !== undefined) test.size = size;
  return test;
}
