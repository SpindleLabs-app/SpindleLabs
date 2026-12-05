// The biggest stress away from sharp spots (sharp-spots.ts, H4i): distances worked by hand, the distance at 0.9× and
// 1.1× (exactly at it counts as near), the lookup grid's cell edges and negative coordinates, an outside edge never
// counted, 500 seeded surfaces against a plain every-point-against-every-spot model (mulberry32, seed 4949), and the
// spots found the same way as suggest.ts's insideCornerNear and heldNear.
import { test } from "node:test";
import assert from "node:assert/strict";
import { awayPeakOf, BIG_BOX, nearestWeights, sharpSpotsOf, stressAt, toSegment, toTriangle, type SharpSpots } from "../src/sharp-spots.ts";
import { heldNear, insideCornerNear } from "../src/suggest.ts";

type Answer = Parameters<typeof awayPeakOf>[0];

/** Loose points (no triangles): `held` ones exactly still, the rest moved; each with its stress. */
function loose(points: number[][], stress: number[], held: number[] = []): Answer {
  return {
    points: points.flat(),
    triangles: [],
    triangleFaces: [],
    displacement: points.flatMap((_, i) => (held.includes(i) ? [0, 0, 0] : [0.1, 0, 0])),
    vonMises: stress,
  };
}

/**
 * suggest.test.ts's crease: a floor (face 1) and a wall (face 2) meeting along x = 5, z = 0 from (5, 0, 0) to
 * (5, 10, 0). `inside`: the wall stands up on the floor's outside (a sharp inside corner); else it hangs below.
 */
function crease(inside: boolean, stress: number[]): Answer {
  return {
    points: [5, 0, 0, 15, 0, 0, 5, 10, 0, 5, 0, inside ? 10 : -10],
    triangles: [0, 1, 2, 0, 2, 3],
    triangleFaces: [1, 2],
    displacement: [0.1, 0, 0, 0.1, 0, 0, 0.1, 0, 0, 0.1, 0, 0],
    vonMises: stress,
  };
}

test("hand-worked: a held point at the origin, the distance 2: points 1 and 2 away are near, 3 is the biggest away", () => {
  // Points on the x axis at 0 (held), 1, 2, 3, 4 with stresses 9, 8, 7, 5, 6. Within 2 of the held point (≤ 2): x = 0, 1, 2.
  // Away: x = 3 (5 MPa) and x = 4 (6 MPa): the biggest is 6 at (4, 0, 0), 2 kept of 5.
  const r = loose([[0, 0, 0], [1, 0, 0], [2, 0, 0], [3, 0, 0], [4, 0, 0]], [9, 8, 7, 5, 6], [0]);
  assert.deepEqual(awayPeakOf(r, 2), { stress: 6, at: [4, 0, 0], kept: 2, of: 5 });
});

test("the distance at 0.9× and 1.1×: a point 0.9 d off is near, 1.1 d off is away; exactly d is near", () => {
  for (const d of [1e-3, 0.37, 2, 250]) {
    const at = (k: number) => awayPeakOf(loose([[0, 0, 0], [0, k * d, 0]], [1, 7], [0]), d);
    assert.equal(at(0.9), null, `${d}: 0.9× near`);
    assert.equal(at(1.1)?.stress, 7, `${d}: 1.1× away`);
  }
  // Exactly at the distance: (3, 4, 0) is 5 from the origin, exactly (3² + 4² = 25).
  assert.equal(awayPeakOf(loose([[0, 0, 0], [3, 4, 0]], [1, 7], [0]), 5), null);
  // The same for a corner side: the crease's point 1 (15, 0, 0) is 10 from the edge x = 5.
  assert.equal(awayPeakOf(crease(true, [1, 7, 1, 1]), 10), null);
  assert.equal(awayPeakOf(crease(true, [1, 7, 1, 1]), 9)?.stress, 7);
  assert.equal(awayPeakOf(crease(true, [1, 7, 1, 1]), 11), null);
  assert.equal(awayPeakOf(crease(true, [1, 7, 1, 1]), 10 * 0.9)?.stress, 7);
  assert.equal(awayPeakOf(crease(true, [1, 7, 1, 1]), 10 * 1.1), null);
});

test("hand-worked: an inside corner keeps its edge's points out; an outside edge keeps nothing out", () => {
  // Inside: points 0 and 2 lie on the edge (distance 0); 1 (15, 0, 0) and 3 (5, 0, 10) are 10 off. Distance 3:
  // the biggest away is 4 at point 3, of the two kept.
  assert.deepEqual(awayPeakOf(crease(true, [9, 2, 8, 4]), 3), { stress: 4, at: [5, 0, 10], kept: 2, of: 4 });
  // The same crease folded the other way is an ordinary outside edge: nothing near, the biggest is point 0's 9.
  assert.deepEqual(awayPeakOf(crease(false, [9, 2, 8, 4]), 3), { stress: 9, at: [5, 0, 0], kept: 4, of: 4 });
  const spots = sharpSpotsOf(crease(true, [0, 0, 0, 0]));
  assert.deepEqual(spots, { held: [], heldTriangles: [], corners: [[[5, 0, 0], [5, 10, 0]]] });
  assert.deepEqual(sharpSpotsOf(crease(false, [0, 0, 0, 0])).corners, []);
});

test("the grid: a held point in the next cell over, across zero and at negative coordinates, is still found", () => {
  // Distance 2, cells [-2, 0), [0, 2), [2, 4): held at 1.999 (cell 0) and a point at 3.9 (cell 1), 1.901 apart: near.
  assert.equal(awayPeakOf(loose([[1.999, 0, 0], [3.9, 0, 0]], [1, 5], [0]), 2), null);
  // Across zero: held at −0.5 (cell −1), the point at 1.4 (cell 0), 1.9 apart: near; at 1.6, 2.1 apart: away.
  assert.equal(awayPeakOf(loose([[-0.5, 0, 0], [1.4, 0, 0]], [1, 5], [0]), 2), null);
  assert.equal(awayPeakOf(loose([[-0.5, 0, 0], [1.6, 0, 0]], [1, 5], [0]), 2)?.stress, 5);
  // Diagonal neighbour: held at (−1, −1, −1), the point at (0.1, 0.1, 0.1): √3 × 1.1 = 1.905 apart: near.
  assert.equal(awayPeakOf(loose([[-1, -1, -1], [0.1, 0.1, 0.1]], [1, 5], [0]), 2), null);
});

test("refusals: nothing away gives null; a distance of 0, below 0, NaN or Infinity gives null", () => {
  const r = loose([[0, 0, 0], [1, 0, 0]], [1, 2], [0]);
  assert.equal(awayPeakOf(r, 5), null);
  for (const d of [0, -1, NaN, Infinity]) assert.equal(awayPeakOf(r, d), null, String(d));
  // Nothing held and no corner: every point counts, and the biggest is the biggest of all.
  assert.deepEqual(awayPeakOf(loose([[0, 0, 0], [1, 0, 0]], [3, 2]), 5), { stress: 3, at: [0, 0, 0], kept: 2, of: 2 });
});

test("toSegment by hand: to the line inside it, to the nearer end past it, and a segment of no length", () => {
  // From (2, 3, 0) to the segment (0,0,0)–(4,0,0): the foot (2, 0, 0) is inside it, 3 away.
  assert.equal(toSegment([2, 3, 0], [0, 0, 0], [4, 0, 0]), 3);
  // From (7, 4, 0): past the end (4, 0, 0): 3-4-5, 5 away.
  assert.equal(toSegment([7, 4, 0], [0, 0, 0], [4, 0, 0]), 5);
  assert.equal(toSegment([3, 4, 0], [0, 0, 0], [0, 0, 0]), 5);
});

test("toTriangle by hand: above the inside, beside a side, past a corner, and a triangle of no area", () => {
  const [a, b, c] = [[0, 0, 0], [4, 0, 0], [0, 4, 0]];
  // (1, 1, 3): its foot (1, 1, 0) is inside (1 + 1 < 4), so 3 away.
  assert.equal(toTriangle([1, 1, 3], a, b, c), 3);
  // (2, −3, 0): beside the side y = 0, foot (2, 0, 0): 3 away.
  assert.equal(toTriangle([2, -3, 0], a, b, c), 3);
  // (7, −4, 0): past the corner (4, 0, 0): 3-4-5, 5 away.
  assert.equal(toTriangle([7, -4, 0], a, b, c), 5);
  // (3, 3, 0): beside the long side x + y = 4, foot (2, 2, 0): √2 away.
  assert.ok(Math.abs(toTriangle([3, 3, 0], a, b, c) - Math.SQRT2) < 1e-15);
  // Of no area (three points on a line): its sides, so (2, 3, 0) is 3 from the segment (0,0,0)–(4,0,0).
  assert.equal(toTriangle([2, 3, 0], a, b, [2, 0, 0]), 3);
});

test("the held face counts, not only its points: a point 10.5 from a held square's middle but 17.5 from its corners", () => {
  // A held square x = 0, y and z from −10 to 10 (two triangles, its four corners held). The point (10.5, 0, 0) is
  // 10.5 from the square (its foot (0, 0, 0) is inside) but √(10.5² + 10² + 10²) = 17.5 from each held corner. At a
  // distance 11 it is near (10.5 ≤ 11), though no held point is; at 10 it is away (10.5 > 10).
  const r: Answer = {
    points: [0, -10, -10, 0, 10, -10, 0, 10, 10, 0, -10, 10, 10.5, 0, 0],
    triangles: [0, 1, 2, 0, 2, 3],
    triangleFaces: [1, 1],
    displacement: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.1, 0, 0],
    vonMises: [9, 9, 9, 9, 4],
  };
  assert.equal(sharpSpotsOf(r).heldTriangles.length, 2);
  assert.equal(awayPeakOf(r, 11), null);
  assert.equal(awayPeakOf(r, 10)?.stress, 4);
  // Filed in the grid (distance 11: each triangle's box meets 1 × 3 × 3 cells) and checked on its own (distance 0.2:
  // 1 × 101 × 101 cells, over BIG_BOX), both find the face: a point 0.19 off the middle is near at 0.2, 0.21 is away.
  assert.ok(101 * 101 > BIG_BOX);
  const at = (x: number, d: number) => awayPeakOf({ ...r, points: [...r.points.slice(0, 12), x, 0, 0] }, d)?.stress ?? null;
  assert.equal(at(0.19, 0.2), null);
  assert.equal(at(0.21, 0.2), 4);
});

test("stressAt by hand: a stress σ = x + 2y on one triangle, read inside, above, beside a side, past a corner", () => {
  // Corners (0,0,0), (4,0,0), (0,4,0) with σ = x + 2y: 0, 4, 8. The weighted reading is exact for a stress linear in x, y.
  const r = { points: [0, 0, 0, 4, 0, 0, 0, 4, 0], triangles: [0, 1, 2], vonMises: [0, 4, 8] };
  const near = (p: number[], want: number) => assert.ok(Math.abs(stressAt(r, p)! - want) < 1e-12, `${p}: ${stressAt(r, p)} not ${want}`);
  near([1, 1, 0], 3); // inside: 1 + 2
  near([1, 1, 5], 3); // above it: its foot (1, 1, 0)
  near([2, -3, 0], 2); // beside the side y = 0: (2, 0, 0)
  near([-1, -1, 0], 0); // past the corner (0, 0, 0)
  near([7, -1, 0], 4); // past the corner (4, 0, 0)
  near([5, 5, 0], 6); // beside the long side: its foot (2, 2, 0), 2 + 4
  near([-2, 6, 0], 8); // past the corner (0, 4, 0)
  near([-3, 2, 0], 4); // beside the side x = 0: (0, 2, 0)
  // Two triangles: the nearer one is read. A second triangle far off at x = 100 with σ 99 changes nothing here.
  const two = { points: [...r.points, 100, 0, 0, 104, 0, 0, 100, 4, 0], triangles: [0, 1, 2, 3, 4, 5], vonMises: [0, 4, 8, 99, 99, 99] };
  assert.equal(stressAt(two, [1, 1, 0]), 3);
  assert.equal(stressAt(two, [101, 1, 0]), 99);
  assert.equal(stressAt({ points: [], triangles: [], vonMises: [] }, [0, 0, 0]), null);
  // A triangle of no area (three points on the x axis, σ = x): its sides; (3, 2, 0) reads its foot (3, 0, 0), 3.
  assert.ok(Math.abs(stressAt({ points: [0, 0, 0, 4, 0, 0, 2, 0, 0], triangles: [0, 1, 2], vonMises: [0, 4, 2] }, [3, 2, 0])! - 3) < 1e-12);
});

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The plain model: every point against every held point, held triangle and corner side, no grid, no box test. */
function model(r: Answer, d: number, s: SharpSpots): number | null {
  let best: number | null = null;
  for (let i = 0; 3 * i + 2 < r.points.length; i++) {
    const q = [r.points[3 * i], r.points[3 * i + 1], r.points[3 * i + 2]];
    if (s.held.some((h) => Math.hypot(q[0] - h[0], q[1] - h[1], q[2] - h[2]) <= d)) continue;
    if (s.heldTriangles.some(([a, b, c]) => toTriangle(q, a, b, c) <= d)) continue;
    if (s.corners.some(([a, b]) => toSegment(q, a, b) <= d)) continue;
    if (best === null || r.vonMises[i] > best) best = r.vonMises[i];
  }
  return best;
}

test("500 seeded surfaces (seed 4949): the grid and box tests agree with the plain model, and the spots with suggest.ts", () => {
  const r = rng(4949);
  let nulls = 0;
  let some = 0;
  let withTriangles = 0;
  for (let seed = 0; seed < 500; seed++) {
    // A random triangle soup over a few faces, some points held, coordinates from −50 to 50 (some snapped to a
    // 1 mm lattice so points land on cell edges), a distance from 0.5 to 20, or 60 to 180 a fifth of the time.
    const n = 4 + Math.floor(r() * 40);
    const coord = () => (r() < 0.3 ? Math.round(r() * 100 - 50) : r() * 100 - 50);
    const points = Array.from({ length: n }, () => [coord(), coord(), coord()]);
    const triangles: number[] = [];
    const triangleFaces: number[] = [];
    for (let t = 0; t < n; t++) {
      const a = Math.floor(r() * n);
      const b = (a + 1 + Math.floor(r() * (n - 1))) % n;
      let c = Math.floor(r() * n);
      if (c === a || c === b) c = (Math.max(a, b) + 1) % n;
      if (c === a || c === b) continue;
      triangles.push(a, b, c);
      triangleFaces.push(Math.floor(r() * 4));
    }
    const held = points.map((_, i) => i).filter(() => r() < 0.4);
    const answer: Answer = { ...loose(points, points.map(() => r() * 100), held), triangles, triangleFaces };
    const d = r() < 0.2 ? 60 + r() * 120 : 0.5 + r() * 19.5;
    const spots = sharpSpotsOf(answer);
    const got = awayPeakOf(answer, d, spots);
    assert.equal(got?.stress ?? null, model(answer, d, spots), `seed ${seed}`);
    if (got === null) nulls++;
    else some++;
    // Self-consistency with suggest.ts (which this repeats): near a held point or a corner side here exactly when
    // heldNear or insideCornerNear says so at the same radius.
    for (const q of points) {
      assert.equal(spots.held.some((h) => Math.hypot(q[0] - h[0], q[1] - h[1], q[2] - h[2]) <= d), heldNear(answer as never, q, d), `seed ${seed} held at ${q}`);
      assert.equal(spots.corners.some(([a, b]) => toSegment(q, a, b) <= d), insideCornerNear(answer, q, d), `seed ${seed} corner at ${q}`);
    }
    if (spots.heldTriangles.length > 0) withTriangles++;
  }
  assert.ok(nulls > 20 && some > 20, `both outcomes reached: ${nulls} null, ${some} with a number`);
  assert.ok(withTriangles > 20, `held triangles reached: ${withTriangles}`);
});

test("500 seeded triangles and points (seed 5050): nearestWeights against a dense search of the triangle, and toTriangle", () => {
  // The model: 60 × 60 barycentric samples of the triangle (every point within the triangle's size / 60 of one); the
  // nearest point the weights give is never farther than the best sample, and the distance agrees with toTriangle.
  const r = rng(5050);
  for (let seed = 0; seed < 500; seed++) {
    const v = () => [r() * 20 - 10, r() * 20 - 10, r() * 20 - 10];
    const [a, b, c, p] = [v(), v(), v(), v()];
    if (seed % 50 === 0) c.splice(0, 3, ...a.map((x, k) => (x + b[k]) / 2)); // now and then a triangle of no area
    const w = nearestWeights(p, a, b, c);
    assert.ok(w.every((x) => x >= -1e-12) && Math.abs(w[0] + w[1] + w[2] - 1) < 1e-12, `seed ${seed}: weights ${w}`);
    const q = [0, 1, 2].map((k) => w[0] * a[k] + w[1] * b[k] + w[2] * c[k]);
    const d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    let best = Infinity;
    for (let i = 0; i <= 60; i++)
      for (let j = 0; i + j <= 60; j++) {
        const [u, t] = [i / 60, j / 60];
        best = Math.min(best, Math.hypot(...[0, 1, 2].map((k) => (1 - u - t) * a[k] + u * b[k] + t * c[k] - p[k])));
      }
    assert.ok(d <= best + 1e-9, `seed ${seed}: ${d} farther than a sample's ${best}`);
    assert.ok(Math.abs(d - toTriangle(p, a, b, c)) < 1e-9, `seed ${seed}: ${d} against toTriangle ${toTriangle(p, a, b, c)}`);
  }
});
