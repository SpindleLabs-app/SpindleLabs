// Mirror body's live preview (live previews batch 3, mirror-preview.ts): the picked bodies' meshes reflected across the
// row's plane. Checked here: the reflection worked by hand, the mesh's triangles turned round so its front stays
// outside (a signed volume that stays positive; the deliberate break, triangles left as they were, comes out
// negative), the cap, and, seeded against the real kernel, that the preview has the box and volume of the body the
// rebuild's own Mirror makes (duplicate.ts mirrorMotion, built by the kernel).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { BodySpec, DisplayMesh } from "@fission/core";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { landsInPlace, mirroredMesh, mirrorPreviewWords, MIRROR_TOO_BIG, reflectPoint } from "../src/mirror-preview.ts";
import { mirrorMotion } from "../src/duplicate.ts";
import { movedSpec } from "../src/move.ts";
import { buildSpec } from "../src/spec.ts";

const kernel = nodeKernel();

/** The volume a closed mesh holds, signed: positive when its triangles' fronts face out. */
function signedVolume(m: Pick<DisplayMesh, "positions" | "indices">): number {
  let v = 0;
  const p = (i: number) => [m.positions[3 * i], m.positions[3 * i + 1], m.positions[3 * i + 2]];
  for (let t = 0; t + 2 < m.indices.length; t += 3) {
    const [a, b, c] = [p(m.indices[t]), p(m.indices[t + 1]), p(m.indices[t + 2])];
    v += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  }
  return v / 6;
}

function bounds(positions: readonly number[]): [number[], number[]] {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let n = 0; n < positions.length; n += 3)
    for (const k of [0, 1, 2]) {
      lo[k] = Math.min(lo[k], positions[n + k]);
      hi[k] = Math.max(hi[k], positions[n + k]);
    }
  return [lo, hi];
}

/** A small random generator from a seed (mulberry32). */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const SEEDS = process.env.FISSION_SEED ? [Number(process.env.FISSION_SEED)] : Array.from({ length: 16 }, (_, k) => 7300 + k);

test("reflectPoint by hand: the XY plane turns z round, a plane off the origin reflects about itself, a slanted plane swaps across it, and a direction ignores the plane's point", () => {
  assert.deepEqual(reflectPoint([1, 2, 3], [0, 0, 0], [0, 0, 1]), [1, 2, -3]);
  // z = 5, normal given long: 3 is 2 below, so it lands 2 above at 7; the normal's length changes nothing.
  assert.deepEqual(reflectPoint([1, 2, 3], [9, -4, 5], [0, 0, 2]), [1, 2, 7]);
  // The plane x = y (normal (1, -1, 0)): (1, 2, 3) becomes (2, 1, 3).
  const s = reflectPoint([1, 2, 3], [0, 0, 0], [1, -1, 0]);
  for (const [k, want] of [2, 1, 3].entries()) assert.ok(Math.abs(s[k] - want) < 1e-15, `${s}`);
  // A normal (direction) only turns: the plane's point is not taken off it.
  assert.deepEqual(reflectPoint([0, 0, 1], [0, 0, 5], [0, 0, 1], true), [0, 0, -1]);
  assert.deepEqual(reflectPoint([0, 0, 1], [0, 0, 5], [0, 0, 1], false), [0, 0, 9]);
  assert.throws(() => reflectPoint([1, 2, 3], [0, 0, 0], [0, 0, 0]), /needs a normal/);
});

test("mirroredMesh by hand: one triangle across YZ, its corners put the other way round, faces and edges carried with it", () => {
  const tri: DisplayMesh = { positions: [1, 0, 0, 2, 0, 0, 1, 1, 0], normals: [0, 0, 1, 0, 0, 1, 1, 0, 0], indices: [0, 1, 2], triangle_faces: [4], edge_lines: [1, 0, 0, 2, 0, 0], edge_line_edges: [7] };
  const m = mirroredMesh([{ body: "b", view: { mesh: tri } }], ["b"], [0, 0, 0], [1, 0, 0])!;
  assert.deepEqual(m.positions, [-1, 0, 0, -2, 0, 0, -1, 1, 0]);
  assert.deepEqual(m.normals, [0, 0, 1, 0, 0, 1, -1, 0, 0]);
  assert.deepEqual(m.indices, [0, 2, 1]);
  assert.deepEqual(m.triangle_faces, [4]);
  assert.deepEqual(m.edge_lines, [-1, 0, 0, -2, 0, 0]);
  assert.deepEqual(m.edge_line_edges, [7]);
  // Two bodies, in the order picked: the second's corners numbered on from the first's.
  const two = mirroredMesh([{ body: "a", view: { mesh: tri } }, { body: "b", view: { mesh: tri } }], ["b", "a"], [0, 0, 0], [1, 0, 0])!;
  assert.deepEqual(two.indices, [0, 2, 1, 3, 5, 4]);
  // None of the picked bodies drawn, or past the cap: nothing, never part of them.
  assert.equal(mirroredMesh([{ body: "a", view: { mesh: tri } }], ["c"], [0, 0, 0], [1, 0, 0]), null);
  assert.equal(mirroredMesh([{ body: "a", view: { mesh: tri } }], ["a"], [0, 0, 0], [1, 0, 0], 4), null);
  assert.notEqual(mirroredMesh([{ body: "a", view: { mesh: tri } }], ["a"], [0, 0, 0], [1, 0, 0], 5), null);
});

test("the words: one body or several, landing in the same place, and too big", () => {
  assert.equal(mirrorPreviewWords(1, false), "The see-through body is the mirror image OK makes.");
  assert.equal(mirrorPreviewWords(3, false), "The see-through bodies are the mirror images OK makes.");
  assert.equal(mirrorPreviewWords(1, true), "The mirror image lands exactly where the body is. To see both, press Cancel and move it to one side first.");
  assert.match(MIRROR_TOO_BIG, /^No preview: /);
});

test("hand-worked: a box standing on the origin mirrored across the side plane lands on itself, across the ground it doesn't, and 40 mm wide counts as the same place up to 0.04 mm", () => {
  // Two opposite corners are enough for a box's extent: x −20..20 (moved by dx), y −15..15, z 0..20; the longest side is 40, so near is 0.04.
  const box = (dx: number) => [{ body: "a", view: { mesh: { positions: [-20 + dx, -15, 0, 20 + dx, 15, 20] } } }] as unknown as Parameters<typeof landsInPlace>[0];
  const O = [0, 0, 0];
  assert.equal(landsInPlace(box(0), ["a"], O, [1, 0, 0]), true);
  assert.equal(landsInPlace(box(0), ["a"], O, [0, 1, 0]), true);
  assert.equal(landsInPlace(box(0), ["a"], O, [0, 0, 1]), false); // z 0..20 becomes −20..0
  // Moved dx, the image's sides are 2·dx away: 0.9 × 0.04 is the same place, 1.1 × 0.04 is not.
  assert.equal(landsInPlace(box((0.9 * 0.04) / 2), ["a"], O, [1, 0, 0]), true);
  assert.equal(landsInPlace(box((1.1 * 0.04) / 2), ["a"], O, [1, 0, 0]), false);
  assert.equal(landsInPlace(box(0), ["b"], O, [1, 0, 0]), false, "none of them drawn");
});

test("a real box mirrored keeps its front outside: the signed volume stays the box's; left unturned (the deliberate break) it would come out negative", async () => {
  const view = await kernel.call("make_box", 40, 30, 20);
  assert.ok(Math.abs(signedVolume(view.mesh) - 24000) < 1e-6, `${signedVolume(view.mesh)}`);
  const m = mirroredMesh([{ body: "b", view }], ["b"], [0, 0, 0], [0, 0, 1])!;
  assert.ok(Math.abs(signedVolume(m) - 24000) < 1e-6, `${signedVolume(m)}`);
  const unturned = { positions: m.positions, indices: view.mesh.indices };
  assert.ok(signedVolume(unturned) < 0, "the break is seen");
  assert.deepEqual(bounds(m.positions), [[0, 0, -20], [40, 30, 0]]);
});

test("seeded against the real kernel: the preview has the box and volume of the body the rebuild's Mirror builds, for boxes and cylinders across slanted planes", async () => {
  for (const seed of SEEDS) {
    const r = random(seed);
    const size = () => 1 + 99 * r();
    const shape: BodySpec = r() < 0.5 ? { box: { width: size(), depth: size(), height: size() } } : { cylinder: { radius: size() / 2, height: size() } };
    const placed = movedSpec(shape, [{ move: [200 * r() - 100, 200 * r() - 100, 200 * r() - 100] }]);
    const point = [100 * r() - 50, 100 * r() - 50, 100 * r() - 50];
    const normal = [2 * r() - 1, 2 * r() - 1, 2 * r() - 1];
    const what = `seed ${seed} ${JSON.stringify(shape)}`;
    const source = await buildSpec(kernel, placed);
    const preview = mirroredMesh([{ body: "s", view: source }], ["s"], point, normal)!;
    // The rebuild's own Mirror: the source's spec mirrored by the kernel (duplicate.ts mirrorMotion, a construction plane's answer).
    const motion = mirrorMotion("construct:feature-9", { kind: "plane", point: point as [number, number, number], normal: normal as [number, number, number] } as never);
    const made = await buildSpec(kernel, movedSpec(placed, [motion]));
    const [a, b] = [bounds(preview.positions), bounds(made.mesh.positions)];
    const scale = Math.max(...b[1].map((x, k) => Math.abs(x - b[0][k])));
    // A box's corners are mesh corners, the same to the display mesh's float32 rounding (about 1 part in 8 million of
    // the largest coordinate, here under 400 mm); a cylinder's rim is meshed again on the mirrored body, so it agrees
    // to the mesh's own sag (the display tolerance), well under 1% of its size.
    const far = Math.max(...b.flat().map(Math.abs), ...a.flat().map(Math.abs));
    const within = "box" in shape ? 1e-6 * far : 0.01 * scale;
    for (const k of [0, 1]) for (const c of [0, 1, 2]) assert.ok(Math.abs(a[k][c] - b[k][c]) <= within, `${what}: preview box ${JSON.stringify(a)} kernel ${JSON.stringify(b)}`);
    const [va, vb] = [signedVolume(preview), signedVolume(made.mesh)];
    assert.ok(va > 0 && vb > 0, `${what}: front outside (${va}, ${vb})`);
    assert.ok(Math.abs(va - vb) <= ("box" in shape ? 1e-5 : 0.02) * vb, `${what}: volume ${va} vs ${vb}`);
  }
});
