// Independent checks of the gingerbread house's bodies (demo-gingerbread.ts), on top of the kernel's own validation
// at every step, with the robot arm's tools (robot-checks.ts): each display mesh closed and wound one way, its
// enclosed volume agreeing with the kernel's exact volume, hand-worked volumes, no body pushed into another, and every
// body coloured. And, once a size has been changed (`checkFollows`, Ben 2026-12-22), that every part followed: nothing
// failed, warned, came away from what it touched or was pushed into its neighbour.
import type { BodyView } from "@fission/core";
import type { Builder } from "./robot-builder.ts";
import { clashes, closedMesh, meshVolume, uncoloured } from "./robot-checks.ts";
import type { DesignDocument } from "../../../workspaces/design/src/document.ts";
import type { TimelineBuild } from "../../../workspaces/design/src/rebuild.ts";

/** The volumes worked by hand (mm³), the working in each comment. */
export function handVolumes(): [string, number][] {
  return [
    // A disc r 210, 6 thick.
    ["Cake board", Math.PI * 210 * 210 * 6],
    // 160 × 120, 4 thick.
    ["Floor", 160 * 120 * 4],
    // The gable 160 × 100 plus a triangle ½ × 160 × 70, less the door (34 × 52 and a half disc r 17) and two 30 mm
    // square windows; 8 thick.
    ["Front wall", (160 * 100 + 0.5 * 160 * 70 - 34 * 52 - 0.5 * Math.PI * 17 * 17 - 2 * 30 * 30) * 8],
    // The door's opening: 34 × 52 and a half disc r 17, 4 thick.
    ["Door", (34 * 52 + 0.5 * Math.PI * 17 * 17) * 4],
    // 12 thick straight up over a run of 80 to the eave and 16 past it: 12 × 96, 152 long.
    ["Left roof", 12 * 96 * 152],
    // 40 wide from the snow's top a quarter of the way down each slope (x = ±20, 20 × 7/8 = 17.5 below the ridge) to 5
    // over the ridge, less the V of snow: 40 × 22.5 − ½ × 40 × 17.5 = 550 mm², 152 long.
    ["Ridge cap", 550 * 152],
    // A dome: 14 × 6 under a half disc r 7, 10 long.
    ["Jelly sweet", (14 * 6 + 0.5 * Math.PI * 7 * 7) * 10],
    // An octagon 28 across its flats, 8 × 14² × tan 22.5° (= √2 − 1), 22 high.
    ["Marshmallow 1", 8 * 14 * 14 * (Math.SQRT2 - 1) * 22],
  ];
}

/**
 * Every check of the built house: each item built, each body's mesh closed with its volume agreeing with the
 * kernel's, the hand-worked volumes, no body pushed into another, every body coloured. The failures (empty when all
 * pass) and what was checked.
 */
export async function checkHouse(b: Builder): Promise<{ failures: string[]; lines: string[] }> {
  const failures: string[] = [];
  const lines: string[] = [];
  const fail = (what: string) => failures.push(what);
  const build = await b.build();
  const items = b.doc.timeline.features;
  const bad = items.filter((f) => build.results[f.id]?.status !== "built" || (build.results[f.id] as { warning?: unknown }).warning !== undefined);
  for (const f of bad) fail(`${f.provenance.self.label} did not build: ${JSON.stringify(build.results[f.id]).slice(0, 300)}`);
  const views = await b.views();
  const label = (body: string) => {
    const item = body.slice("body:".length).split("/")[0];
    const piece = body.includes("/piece:") ? ` (piece ${body.split("/piece:")[1]})` : "";
    return (items.find((f) => f.id === item)?.provenance.self.label ?? body) + piece;
  };
  lines.push(`items ${items.length}, bodies ${Object.keys(views).length}`);

  // 1. Each body: display mesh closed and wound one way; its volume within 1% of the kernel's exact volume (the mesh
  //    cuts across curves by its sag, so it can't be exact).
  let total = 0;
  for (const [id, v] of Object.entries(views)) {
    total += v.volume;
    const closed = closedMesh(v.mesh);
    if (closed !== null) fail(`${label(id)}: mesh not closed: ${closed}`);
    const mv = meshVolume(v.mesh);
    if (!(v.volume > 0) || Math.abs(mv - v.volume) > 0.01 * v.volume) fail(`${label(id)}: mesh volume ${mv.toFixed(3)} vs kernel ${v.volume.toFixed(3)}`);
  }
  lines.push(`every body: closed mesh, volume agrees (${Object.keys(views).length} bodies, ${(total / 1e6).toFixed(4)} litres in all)`);

  // 2. Hand-worked volumes.
  const byName = (name: string) => {
    const ids = Object.keys(views).filter((id) => label(id) === name);
    if (ids.length !== 1) throw new Error(`${ids.length} bodies named ${name}`);
    return views[ids[0]];
  };
  for (const [name, want] of handVolumes()) {
    const got = byName(name).volume;
    if (Math.abs(got - want) > 1e-9 * want + 1e-6) fail(`${name}: volume ${got} by the kernel, ${want} by hand`);
    else lines.push(`hand-worked ${name}: ${want.toFixed(3)} mm³ ok`);
  }

  // 3. No body pushed into another more than 0.3 mm (pieces only touch; the display mesh's sag is below that).
  const hits = clashes(views as Record<string, BodyView>, 0.3);
  for (const h of hits) fail(`${label(h.a)} reaches ${h.deepest.toFixed(2)} mm into ${label(h.b)} at ${h.at.map((x) => x.toFixed(1)).join(", ")}`);
  if (hits.length === 0) lines.push("no body pushed into another");

  // 4. Every body has a colour of its own (step 66b).
  const bare = uncoloured(b.doc.colours, Object.keys(views));
  for (const id of bare) fail(`${label(id)} has no colour`);
  if (bare.length === 0) lines.push("every body coloured");
  return { failures, lines };
}

/** A body's flat faces as triangles in their plane: the plane (unit normal n, n · p = d) and each triangle's corners. */
function flats(v: BodyView): { n: readonly number[]; d: number; tris: number[][][] }[] {
  const out = v.face_normals.map((n, f) => (n ? { n, d: n[0] * v.face_centroids[f][0] + n[1] * v.face_centroids[f][1] + n[2] * v.face_centroids[f][2], tris: [] as number[][][] } : null));
  const p = (i: number) => [0, 1, 2].map((k) => v.mesh.positions[3 * i + k]);
  v.mesh.triangle_faces.forEach((f, t) => out[f]?.tris.push([0, 1, 2].map((k) => p(v.mesh.indices[3 * t + k]))));
  return out.filter((x) => x !== null);
}

/** Whether two triangles in one plane (unit normal n) overlap by more than `by` mm every way (separating axes: each side's normal in the plane). */
function overlap(a: number[][], b: number[][], n: readonly number[], by: number): boolean {
  for (const t of [a, b])
    for (let k = 0; k < 3; k++) {
      const e = [0, 1, 2].map((i) => t[(k + 1) % 3][i] - t[k][i]);
      const m = [e[1] * n[2] - e[2] * n[1], e[2] * n[0] - e[0] * n[2], e[0] * n[1] - e[1] * n[0]];
      const len = Math.hypot(...m);
      if (len === 0) return false;
      const along = (q: number[][]) => q.map((p) => (p[0] * m[0] + p[1] * m[1] + p[2] * m[2]) / len);
      const [x, y] = [along(a), along(b)];
      if (Math.min(Math.max(...x), Math.max(...y)) - Math.max(Math.min(...x), Math.min(...y)) <= by) return false;
    }
  return true;
}

/** Pairs of bodies resting flat against each other: two faces in one plane (within 1 µm), looking opposite ways and overlapping. As "a|b", a before b. */
export function touching(views: Readonly<Record<string, BodyView>>): Set<string> {
  const ids = Object.keys(views).sort();
  const faces = ids.map((id) => flats(views[id]));
  const out = new Set<string>();
  const near = (a: BodyView, b: BodyView) => [0, 1, 2].every((k) => a.bounds[0][k] <= b.bounds[1][k] + 1e-3 && b.bounds[0][k] <= a.bounds[1][k] + 1e-3);
  for (let i = 0; i < ids.length; i++)
    for (let j = i + 1; j < ids.length; j++) {
      if (!near(views[ids[i]], views[ids[j]])) continue;
      const rests = faces[i].some((f) => faces[j].some((g) => f.n[0] * g.n[0] + f.n[1] * g.n[1] + f.n[2] * g.n[2] < -1 + 1e-9 && Math.abs(f.d + g.d) < 1e-3 && f.tris.some((s) => g.tris.some((t) => overlap(s, t, f.n, 1e-3)))));
      if (rests) out.add(`${ids[i]}|${ids[j]}`);
    }
  return out;
}

/** A rebuild as `checkFollows` reads it. */
export interface Rebuilt {
  doc: DesignDocument;
  build: TimelineBuild;
  views: Record<string, BodyView>;
}

/** What a built item's result holds when something it follows was lost or could not be kept. */
const WARNINGS = ["warning", "plane", "points", "projections", "constraints", "source", "missing"] as const;

/**
 * What went wrong when one size of a design was changed (`before` it, `after` it): an item that failed or warns, a body
 * gone or new, a body come away from one it rested on, one pushed more than 0.3 mm into another. Empty when every part
 * followed.
 */
export function checkFollows(before: Rebuilt, after: Rebuilt): string[] {
  const out: string[] = [];
  const items = after.doc.timeline.features;
  const label = (body: string) => items.find((f) => f.id === body.slice("body:".length).split("/")[0])?.provenance.self.label ?? body;
  for (const f of items) {
    const r = after.build.results[f.id];
    if (r?.status !== "built") out.push(`${f.provenance.self.label} is ${r?.status}`);
    else for (const w of WARNINGS) if ((r as unknown as Record<string, unknown>)[w] !== undefined) out.push(`${f.provenance.self.label} warns (${w})`);
  }
  const [was, now] = [Object.keys(before.views).sort(), Object.keys(after.views).sort()];
  for (const id of was) if (!now.includes(id)) out.push(`${label(id)} is gone`);
  for (const id of now) if (!was.includes(id)) out.push(`${label(id)} is new`);
  const rests = touching(after.views);
  for (const pair of touching(before.views)) if (!rests.has(pair)) out.push(`${pair.split("|").map(label).join(" came away from ")}`);
  for (const h of clashes(after.views, 0.3)) out.push(`${label(h.a)} reaches ${h.deepest.toFixed(2)} mm into ${label(h.b)}`);
  return out;
}
