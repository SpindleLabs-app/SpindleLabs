// The Pattern overlap warning (pattern-overlap.ts): which copies touch,
// found by the kernel's exact least distance between the body and itself
// moved, the box screen that picks which offsets to ask, and the count or
// spacing said to clear them. Hand-worked from a 10 mm cube's corners;
// seeded against a plain model (two boxes touch exactly when their boxes
// meet), on the real kernel; and the suggested count proved apart on it.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { BodyHandle, BodyView, Motion } from "@fission/core";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { patternRequest, type PatternValues } from "../src/pattern-values.ts";
import { partDocument } from "../src/document.ts";
import { BodyCache, rebuildTimeline } from "../src/rebuild.ts";
import { apartAngle, clearCount, clearSpacing, MAX_EXACT, overlapChecks, overlapWords, touchingOffsets, turnSpan, type Box3 } from "../src/pattern-overlap.ts";

const kernel = nodeKernel();
const TOL = 1e-5;

/** A box body of `w` × `d` × `h` at the origin, built, with its view and a distance-to-moved-self on the real kernel. */
async function boxBody(w: number, d: number, h: number, shape: "box" | "l-bracket" = "box") {
  const cache = new BodyCache(kernel);
  const build = await rebuildTimeline(partDocument(shape, w, d, h), cache, kernel);
  const handle: BodyHandle = build.bodies["body:feature-1"].handle;
  const view: BodyView = await cache.view(handle);
  const distanceTo = async (m: Motion) => {
    const moved = await cache.moved(handle, [m]);
    return (await kernel.call("body_measure", { body: handle }, { body: moved })).distance!.distance;
  };
  return { cache, view, box: view.bounds as Box3, distanceTo };
}

async function found(values: PatternValues, w = 10, d = 10, h = 10, max = MAX_EXACT, shape: "box" | "l-bracket" = "box") {
  const b = await boxBody(w, d, h, shape);
  const motions = await kernel.call("pattern_motions", patternRequest(values));
  const { checks, more } = overlapChecks(values, b.box, motions, TOL, max);
  const { touching, unchecked } = await touchingOffsets(checks, TOL, b.distanceTo);
  await b.cache.close();
  return { checks: checks.map((c) => c.offset), more, touching, unchecked, box: b.box };
}

test("hand-worked: a row of 10 mm cubes 10 apart touches face to face (exact distance 0); 10.1 mm or more keeps them apart; 15 apart asks nothing", async () => {
  const row = (spacing: number, count = 5): PatternValues => ({ kind: "linear", direction: "X", spacing, count, join: false });
  // Cube x 0..10, the copy at x 10..20: the faces x = 10 meet. Copy 2 at 20..30 is 10 clear, so its box is apart: not asked.
  const at10 = await found(row(10));
  assert.deepEqual(at10.checks, [[1, 0]]);
  assert.deepEqual(at10.touching, [[1, 0]]);
  assert.equal(overlapWords(row(10), [{ name: "Box 1", touching: at10.touching, box: at10.box, tolerance: TOL }]), "Each copy touches or overlaps the next one along X. A spacing of 10.1 mm or more keeps them apart.");
  // 6 apart: copy 1 overlaps by 4 mm; copy 2 (12 apart) is clear.
  const at6 = await found(row(6));
  assert.deepEqual(at6.touching, [[1, 0]]);
  // 4 apart: copies 1 and 2 overlap the cube (4 and 8 along), copy 3 (12) is clear.
  const at4 = await found(row(4));
  assert.deepEqual(at4.checks, [[1, 0], [2, 0]]);
  assert.deepEqual(at4.touching, [[1, 0], [2, 0]]);
  // 10.1 apart: boxes meet within nothing: 0.1 mm gap, nothing asked, nothing said.
  assert.deepEqual((await found(row(10.1))).checks, []);
  assert.deepEqual((await found(row(15))).checks, []);
  assert.equal(overlapWords(row(15), [{ name: "Box 1", touching: [], box: at10.box, tolerance: TOL }]), "");
  // Negative spacing: the same, said the other way.
  assert.equal(clearSpacing(at10.box, "X", -10, TOL), -10.1);
  // Join on: said calmly, as what Join will do.
  assert.match(overlapWords({ ...row(10), join: true }, [{ name: "Box 1", touching: [[1, 0]], box: at10.box, tolerance: TOL }]), /With Join on, the copies that meet are joined into one body\.$/);
});

test("hand-worked: a 3 × 3 grid of 10 mm cubes 10 apart both ways asks the side and diagonal neighbours, nearest first, and all touch (edges and corners meet)", async () => {
  const grid: PatternValues = { kind: "linear", direction: "X", spacing: 10, count: 3, direction2: "Y", spacing2: 10, count2: 3, join: false };
  const g = await found(grid, 10, 10, 10, 20);
  // Offsets (1,0) and (0,1) 10 away; (−1,1), (1,1) 14.1 away; 2 along anything is clear by 10.
  assert.deepEqual(g.checks, [[1, 0], [0, 1], [-1, 1], [1, 1]]);
  assert.deepEqual(g.touching, g.checks, "a corner meeting is touching");
  // 15 along X, 10 along Y: only the Y neighbour.
  const rows = await found({ ...grid, spacing: 15 } as PatternValues);
  assert.deepEqual(rows.touching, [[0, 1]]);
  assert.equal(overlapWords({ ...grid, spacing: 15 } as PatternValues, [{ name: "Box 1", touching: rows.touching, box: rows.box, tolerance: TOL }]), "Each copy touches or overlaps the next one along Y. A spacing 2 of 10.1 mm or more keeps them apart.");
});

test("hand-worked: a grid of L-brackets 7 apart both ways: (1, 1) is clear but (−1, 1) overlaps, so the two diagonals are told apart", async () => {
  // The L (10 × 10, arms 3 thick): x 0..10 by y 0..3, and x 0..3 by y 0..10. Moved (7, 7) its corner is 4 clear of
  // (7, 3); moved (−7, 7) its arm x −7..3, y 7..10 overlaps the upright arm's x 0..3, y 7..10.
  const grid: PatternValues = { kind: "linear", direction: "X", spacing: 7, count: 2, direction2: "Y", spacing2: 7, count2: 2, join: false };
  const g = await found(grid, 10, 10, 5, 20, "l-bracket");
  assert.deepEqual(g.checks, [[1, 0], [0, 1], [-1, 1], [1, 1]]);
  assert.deepEqual(g.touching, [[1, 0], [0, 1], [-1, 1]]);
});

test("hand-worked: a cube 20..30 out from the Z axis spans 28.07° round it; 13 round touch (27.69° steps), 12 (30°) are apart, and 12 is the count said", async () => {
  // The cube x 0..10, y 0..10 turned round the line through (−20, 5) along Z: 20..30 out, 5 either side of the line out.
  const round = (count: number): PatternValues => ({ kind: "circular", axis: "Z", centre: [-20, 5, 0], count, angle: 360, join: false });
  const box: Box3 = [[0, 0, 0], [10, 10, 10]];
  const span = turnSpan(box, [-20, 5, 0], [0, 0, 1], TOL);
  // Inner corners at 20 out, 5 across: 2·atan(5/20) = 28.0725°.
  assert.ok(Math.abs((span * 180) / Math.PI - 28.072486935852954) < 1e-9, String((span * 180) / Math.PI));
  assert.equal(clearCount(span, 360), 12);
  // The exact touch is at the same 28.07° (the inner corner meets the next copy's side), so 13 touch and 12 don't.
  const t13 = await found(round(13));
  assert.deepEqual(t13.touching, [[1]]);
  assert.equal(overlapWords(round(13), [{ name: "Box 1", touching: t13.touching, box, span, tolerance: TOL }]), "Each copy touches or overlaps the next one round the axis. A count of 12 or fewer keeps them apart.");
  assert.deepEqual((await found(round(12))).checks, [], "30° steps clear the 28.07° wedge: nothing to ask");
  // Over a partial 90°: steps of 90/(n−1); 4 copies 30° apart clear, 5 at 22.5° touch.
  assert.equal(clearCount(span, 90), 4);
  assert.deepEqual((await found({ ...round(5), angle: 90 } as PatternValues)).touching, [[1]]);
});

test("a body round the axis spans the whole turn: every offset is asked and the words say to move the centre, never a count", async () => {
  // The cube 0..10 round the Z axis through its own middle: every copy overlaps the cube.
  const values: PatternValues = { kind: "circular", axis: "Z", centre: [5, 5, 0], count: 6, angle: 360, join: false };
  const box: Box3 = [[0, 0, 0], [10, 10, 10]];
  const span = turnSpan(box, [5, 5, 0], [0, 0, 1], TOL);
  assert.equal(span, 2 * Math.PI);
  assert.equal(clearCount(span, 360), null);
  const f = await found(values);
  // Full turn of 6: offsets 1, 2, 3 (4 and 5 are 2 and 1 the other way).
  assert.deepEqual(f.checks, [[1], [2], [3]]);
  assert.deepEqual(f.touching, [[1], [2], [3]]);
  assert.equal(overlapWords(values, [{ name: "Box 1", touching: f.touching, box, span, tolerance: TOL }]), "Each copy touches or overlaps the next one round the axis. Move the centre further from the body to keep them apart.");
  // Joined round the axis it reaches (a drone's arms from the hub): meeting there is what Join is for, said so, no fix.
  assert.equal(overlapWords({ ...values, join: true } as PatternValues, [{ name: "Box 1", touching: f.touching, box, span, tolerance: TOL }]), "The copies meet each other at the axis, where Join joins them into one body.");
  // The edge of the box on the axis: still the whole turn (the shadow reaches the axis).
  assert.equal(turnSpan(box, [10, 5, 0], [0, 0, 1], TOL), 2 * Math.PI);
  // Within the tolerance of it (5 nm off the face x = 10): still the whole turn, so a copy turned a half turn is asked.
  assert.equal(turnSpan(box, [10 + 5e-6, 5, 0], [0, 0, 1], TOL), 2 * Math.PI);
  assert.equal(turnSpan(box, [5, -5e-6, 0], [0, 0, 1], TOL), 2 * Math.PI, "the low side too");
  assert.ok(turnSpan(box, [5, -2e-5, 0], [0, 0, 1], TOL) < Math.PI + 1e-6, "20 nm off: clear of it");
  // Just clear of it: a half turn less a little.
  assert.ok(turnSpan(box, [10.001, 5, 0], [0, 0, 1], TOL) < Math.PI);
});

test("the cap: at most MAX_EXACT asked, nearest first, the rest counted; a body the kernel can't measure is never said to touch", async () => {
  const values: PatternValues = { kind: "linear", direction: "X", spacing: 1, count: 12, join: false };
  const f = await found(values, 10, 10, 10);
  // 1 mm apart, a 10 mm cube meets the copies 1..10 along: 10 offsets, 6 asked.
  assert.equal(f.checks.length, MAX_EXACT);
  assert.deepEqual(f.checks.map((o) => o[0]), [1, 2, 3, 4, 5, 6]);
  assert.equal(f.more, 4);
  const none = await touchingOffsets([{ offset: [1], motion: { move: [1, 0, 0] } }], TOL, async () => null);
  assert.deepEqual(none, { touching: [], unchecked: 1 });
  assert.equal(apartAngle(-Math.PI / 2), Math.PI / 2);
  assert.equal(apartAngle((3 * Math.PI) / 2), Math.PI / 2);
});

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
const SEEDS = process.env.FISSION_SEED ? [Number(process.env.FISSION_SEED)] : Array.from({ length: 16 }, (_, k) => 6200 + k);

test("seeded against a plain model: for rows and grids of boxes, the copies found touching are exactly the offsets whose boxes meet (boxes are their own bodies)", async () => {
  for (const seed of SEEDS) {
    const r = random(seed);
    const [w, d, h] = [2 + Math.round(r() * 12), 2 + Math.round(r() * 12), 2 + Math.round(r() * 12)];
    const axes = ["X", "Y", "Z"] as const;
    const d1 = axes[Math.floor(r() * 3)];
    const d2 = axes.filter((a) => a !== d1)[Math.floor(r() * 2)];
    // Spacings near the box's own sizes, often exactly on them (touching faces), either way.
    const near = (size: number) => (r() < 0.3 ? size : Math.max(1, Math.round((size + (r() - 0.5) * size) * 2) / 2)) * (r() < 0.3 ? -1 : 1);
    const size = { X: w, Y: d, Z: h };
    const grid = r() < 0.5;
    const values: PatternValues = grid ? { kind: "linear", direction: d1, spacing: near(size[d1]), count: 2 + Math.floor(r() * 3), direction2: d2, spacing2: near(size[d2]), count2: 2, join: false } : { kind: "linear", direction: d1, spacing: near(size[d1]), count: 2 + Math.floor(r() * 4), join: false };
    const f = await found(values, w, d, h, 1000);
    // The model: copies (a, b) apart touch when |a·s1| ≤ size1 and |b·s2| ≤ size2 (the other axis lengths are equal).
    const want: number[][] = [];
    const n1 = values.count;
    const n2 = values.kind === "linear" && values.direction2 !== undefined ? values.count2! : 1;
    for (let b = 0; b < n2; b++)
      for (let a = -(n1 - 1); a < n1; a++) {
        if (b === 0 && a <= 0) continue;
        const along1 = Math.abs(a * (values as { spacing: number }).spacing);
        const along2 = Math.abs(b * ((values as { spacing2?: number }).spacing2 ?? 0));
        const ok1 = d1 === d2 ? true : along1 <= size[d1] + TOL;
        const ok2 = b === 0 || along2 <= size[d2] + TOL;
        if (ok1 && ok2) want.push([a, b]);
      }
    const key = (o: readonly number[]) => o.join(",");
    assert.deepEqual(f.touching.map(key).sort(), want.map(key).sort(), `seed ${seed}: ${JSON.stringify(values)} ${w}×${d}×${h}`);
  }
});

test("seeded: the count said for copies round an axis is proved apart by the kernel's exact distances, at every offset", async () => {
  let ran = 0;
  for (const seed of SEEDS.slice(0, 8)) {
    const r = random(seed);
    const [w, d] = [2 + Math.round(r() * 10), 2 + Math.round(r() * 10)];
    const centre: [number, number, number] = [-(5 + Math.round(r() * 30)), Math.round(r() * d), 0];
    const box: Box3 = [[0, 0, 0], [w, d, 5]];
    const span = turnSpan(box, centre, [0, 0, 1], TOL);
    const angle = r() < 0.5 ? 360 : 30 + Math.round(r() * 300);
    const n = clearCount(span, angle);
    if (n === null) continue;
    ran++;
    const values: PatternValues = { kind: "circular", axis: "Z", centre, count: n, angle, join: false };
    const b = await boxBody(w, d, 5);
    const motions = await kernel.call("pattern_motions", patternRequest(values));
    // Every offset, not only those the box screen keeps.
    for (const m of motions) assert.ok((await b.distanceTo(m))! > TOL, `seed ${seed}: ${n} round ${JSON.stringify(centre)} over ${angle}° touches`);
    await b.cache.close();
  }
  assert.ok(ran >= 4 || process.env.FISSION_SEED !== undefined, `only ${ran} seeds made a pattern`);
});
