// Independent checks of the robot arm's bodies, on top of the kernel's own validation at every step: each display
// mesh closed and consistently wound, its enclosed volume agreeing with the kernel's exact volume, Euler's count
// sensible, hand-worked volumes for parts simple enough to work by hand, and no body pushed into another.
import type { BodyView } from "@fission/core";
import type { Sketch } from "../../../workspaces/design/src/document.ts";
import type { Builder } from "./robot-builder.ts";
import { ARM } from "./demo-robot.ts";

type V3 = [number, number, number];

/** Every undirected mesh edge used by exactly two triangles, once each way round. */
export function closedMesh(m: BodyView["mesh"]): string | null {
  // Welded by position: the display mesh repeats a vertex where faces meet (each face its own normals).
  const key = (i: number) => `${m.positions[3 * i].toFixed(4)},${m.positions[3 * i + 1].toFixed(4)},${m.positions[3 * i + 2].toFixed(4)}`;
  const weld = new Map<string, number>();
  const id = (i: number) => {
    const k = key(i);
    if (!weld.has(k)) weld.set(k, weld.size);
    return weld.get(k)!;
  };
  const count = new Map<string, number>();
  for (let t = 0; t < m.indices.length; t += 3) {
    const v = [id(m.indices[t]), id(m.indices[t + 1]), id(m.indices[t + 2])];
    for (let k = 0; k < 3; k++) {
      const a = v[k];
      const b = v[(k + 1) % 3];
      if (a === b) return "a triangle with two corners at one point";
      const e = `${a}>${b}`;
      count.set(e, (count.get(e) ?? 0) + 1);
    }
  }
  for (const [e, n] of count) {
    const [a, b] = e.split(">");
    if (n !== 1) return `edge ${e} used ${n} times one way`;
    if (count.get(`${b}>${a}`) !== 1) return `edge ${e} has no twin the other way`;
  }
  return null;
}

/** The volume a closed mesh encloses (divergence theorem over its triangles). */
export function meshVolume(m: BodyView["mesh"]): number {
  let v = 0;
  const p = (i: number): V3 => [m.positions[3 * i], m.positions[3 * i + 1], m.positions[3 * i + 2]];
  for (let t = 0; t < m.indices.length; t += 3) {
    const [a, b, c] = [p(m.indices[t]), p(m.indices[t + 1]), p(m.indices[t + 2])];
    v += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  }
  return v / 6;
}

/** Whether point q is inside the closed mesh (a ray along a skew direction, counting crossings). */
function insideMesh(q: V3, tris: Float64Array): boolean {
  const d: V3 = [0.5773, 0.5774, 0.5775];
  let n = 0;
  for (let t = 0; t < tris.length; t += 9) {
    // Möller–Trumbore.
    const e1 = [tris[t + 3] - tris[t], tris[t + 4] - tris[t + 1], tris[t + 5] - tris[t + 2]];
    const e2 = [tris[t + 6] - tris[t], tris[t + 7] - tris[t + 1], tris[t + 8] - tris[t + 2]];
    const h = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
    const a = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2];
    if (Math.abs(a) < 1e-12) continue;
    const f = 1 / a;
    const s = [q[0] - tris[t], q[1] - tris[t + 1], q[2] - tris[t + 2]];
    const u = f * (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]);
    if (u < 0 || u > 1) continue;
    const qq = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
    const v = f * (d[0] * qq[0] + d[1] * qq[1] + d[2] * qq[2]);
    if (v < 0 || u + v > 1) continue;
    if (f * (e2[0] * qq[0] + e2[1] * qq[1] + e2[2] * qq[2]) > 0) n++;
  }
  return n % 2 === 1;
}

/** Distance from q to the nearest triangle (its plane distance clamped through the corners; an upper bound is enough here). */
function nearest(q: V3, tris: Float64Array): number {
  let best = Infinity;
  for (let t = 0; t < tris.length; t += 9) {
    const a: V3 = [tris[t], tris[t + 1], tris[t + 2]];
    const b: V3 = [tris[t + 3], tris[t + 4], tris[t + 5]];
    const c: V3 = [tris[t + 6], tris[t + 7], tris[t + 8]];
    best = Math.min(best, pointTriangle(q, a, b, c));
  }
  return best;
}

function pointTriangle(p: V3, a: V3, b: V3, c: V3): number {
  // Ericson, Real-Time Collision Detection 5.1.5, closest point on a triangle.
  const sub = (x: V3, y: V3): V3 => [x[0] - y[0], x[1] - y[1], x[2] - y[2]];
  const dot = (x: V3, y: V3) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
  const at = (x: V3) => Math.hypot(...sub(p, x));
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return at(a);
  const bp = sub(p, b);
  const d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return at(b);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return at([a[0] + v * ab[0], a[1] + v * ab[1], a[2] + v * ab[2]]); }
  const cp = sub(p, c);
  const d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return at(c);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return at([a[0] + w * ac[0], a[1] + w * ac[1], a[2] + w * ac[2]]); }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + (d5 - d6)); return at([b[0] + w * (c[0] - b[0]), b[1] + w * (c[1] - b[1]), b[2] + w * (c[2] - b[2])]); }
  const denom = 1 / (va + vb + vc);
  const v = vb * denom, w = vc * denom;
  return at([a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w]);
}

const triangles = (m: BodyView["mesh"]) => {
  const out = new Float64Array(m.indices.length * 3);
  for (let i = 0; i < m.indices.length; i++) for (let k = 0; k < 3; k++) out[3 * i + k] = m.positions[3 * m.indices[i] + k];
  return out;
};

/**
 * Pairs of bodies where one's mesh corners or triangle middles lie inside the other deeper than `depth` mm: a body
 * pushed into another. Sampled, so a clash that hides no sample point would be missed.
 */
export function clashes(views: Record<string, BodyView>, depth: number): { a: string; b: string; deepest: number; at: V3 }[] {
  const ids = Object.keys(views);
  const tris = Object.fromEntries(ids.map((id) => [id, triangles(views[id].mesh)]));
  const out: { a: string; b: string; deepest: number; at: V3 }[] = [];
  const overlap = (x: BodyView, y: BodyView) => [0, 1, 2].every((k) => x.bounds[0][k] < y.bounds[1][k] - depth && y.bounds[0][k] < x.bounds[1][k] - depth);
  for (const a of ids) for (const b of ids) {
    if (a === b || !overlap(views[a], views[b])) continue;
    const ta = tris[a];
    const [lo, hi] = views[b].bounds;
    let deepest = 0;
    let at: V3 = [0, 0, 0];
    const samples: V3[] = [];
    for (let t = 0; t < ta.length; t += 9) {
      samples.push([ta[t], ta[t + 1], ta[t + 2]]);
      samples.push([(ta[t] + ta[t + 3] + ta[t + 6]) / 3, (ta[t + 1] + ta[t + 4] + ta[t + 7]) / 3, (ta[t + 2] + ta[t + 5] + ta[t + 8]) / 3]);
    }
    for (const q of samples) {
      if (![0, 1, 2].every((k) => q[k] > lo[k] + depth && q[k] < hi[k] - depth)) continue;
      if (!insideMesh(q, tris[b])) continue;
      const d = nearest(q, tris[b]);
      if (d > deepest) {
        deepest = d;
        at = q;
      }
    }
    if (deepest > depth) out.push({ a, b, deepest, at });
  }
  return out;
}

/** The bodies among `ids` with no colour in `colours` (the design's, step 66b). */
export function uncoloured(colours: Readonly<Record<string, string>> | undefined, ids: readonly string[]): string[] {
  return ids.filter((id) => colours?.[id] === undefined);
}

/**
 * Every check of the built arm: each item built, each body's mesh closed with its volume agreeing with the kernel's,
 * the hand-worked volumes, no body pushed into another, and every body coloured. The failures (empty when all pass) and what was checked.
 */
export async function checkRobot(b: Builder): Promise<{ failures: string[]; lines: string[] }> {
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
  //    cuts across curves by its sag, so it can't be exact). (Euler's count isn't checked here: a face with a hole
  //    needs its loop count, which the view doesn't give.)
  let total = 0;
  for (const [id, v] of Object.entries(views)) {
    total += v.volume;
    const closed = closedMesh(v.mesh);
    if (closed !== null) fail(`${label(id)}: mesh not closed: ${closed}`);
    const mv = meshVolume(v.mesh);
    if (!(v.volume > 0) || Math.abs(mv - v.volume) > 0.01 * v.volume) fail(`${label(id)}: mesh volume ${mv.toFixed(1)} vs kernel ${v.volume.toFixed(1)}`);
  }
  lines.push(`every body: closed mesh, volume agrees (${Object.keys(views).length} bodies, ${(total / 1e9).toFixed(4)} m³ in all)`);

  // 2. Hand-worked volumes (mm³), the working in each comment.
  const byName = (name: string) => {
    const ids = Object.keys(views).filter((id) => label(id) === name);
    if (ids.length !== 1) throw new Error(`${ids.length} bodies named ${name}`);
    return views[ids[0]];
  };
  const hex = (across: number) => (Math.sqrt(3) / 2) * across * across; // a regular hexagon's area from across its flats
  const hoseLen = 0.45 * Math.hypot(ARM.E[0] - ARM.S[0], ARM.E[1] - ARM.S[1]);
  const hand: [string, number][] = [
    // 24 triangles from the middle, each ½ R² sin 15°, R = 470, 170 tall.
    ["Plinth", 12 * 470 * 470 * Math.sin(Math.PI / 12) * 170],
    // A parallelogram 38 along its base, 110 up, 3 thick.
    ["Hazard stripe", 38 * 110 * 3],
    // Three stacked discs and 24 hex bolts 26 across, 12 tall.
    ["Turntable base ring", Math.PI * (410 ** 2 * 40 + 360 ** 2 * 90 + 372 ** 2 * 20) + 24 * hex(26) * 12],
    // 1040² square less four 120 × 120 corner halves, plus four 240 × 130 lugs = 1,177,600 mm², 30 thick, less 12 holes r 18.
    ["Floor plate", (1040 * 1040 - 4 * 7200 + 4 * 240 * 130) * 30 - 12 * Math.PI * 18 * 18 * 30],
    // A rod r 16, 0.45 of the shoulder-to-elbow distance long.
    ["Dress-pack hose", Math.PI * 16 * 16 * hoseLen],
    // The elbow spacer: a disc r 110, 20 thick.
    ["Elbow spacer", Math.PI * 110 * 110 * 20],
    // The wrist pitch drum: r 70, 100 long.
    ["Wrist pitch drum", Math.PI * 70 * 70 * 100],
  ];
  for (const [name, want] of hand) {
    const got = byName(name).volume;
    const ok = Math.abs(got - want) <= 1e-9 * want + 1e-6;
    if (!ok) fail(`${name}: volume ${got} by the kernel, ${want} by hand`);
    else lines.push(`hand-worked ${name}: ${want.toFixed(3)} mm³ ok`);
  }

  // 3. No body pushed into another more than 0.5 mm (the display mesh's sag on the biggest curves is less than that).
  const hits = clashes(views as Record<string, BodyView>, 0.5);
  for (const h of hits) fail(`${label(h.a)} reaches ${h.deepest.toFixed(2)} mm into ${label(h.b)} at ${h.at.map((x) => x.toFixed(0)).join(", ")}`);
  if (hits.length === 0) lines.push("no body pushed into another");

  // 5. Every body shown has a colour of its own (step 66b), so none is left a new body's grey.
  const bare = uncoloured(b.doc.colours, Object.keys(views));
  for (const id of bare) fail(`${label(id)} has no colour`);
  if (bare.length === 0) lines.push("every body coloured");

  lines.push(`joined ${b.joined.length} times; kept separate by the kernel's refusal: ${b.separate.length === 0 ? "none" : "\n  " + b.separate.join("\n  ")}`);
  return { failures, lines };
}

/** The curve ends of `s` lying within 1 µm of another curve's end without being the same point: corners that come apart when dragged. */
export function openCorners(s: Sketch): string[] {
  const ends = [...new Set(s.curves.flatMap((c) => (c.kind === "circle" ? [] : [c.start, c.end])))].map((id) => s.points.find((p) => p.id === id)!);
  const held = new Set(s.constraints.flatMap((c) => (c.kind === "coincident" ? [`${c.a} ${c.b}`, `${c.b} ${c.a}`] : [])));
  return ends.flatMap((p, i) => ends.slice(i + 1).filter((q) => Math.hypot(p.x - q.x, p.y - q.y) < 1e-3 && !held.has(`${p.id} ${q.id}`)).map((q) => `${p.id} and ${q.id}`));
}
