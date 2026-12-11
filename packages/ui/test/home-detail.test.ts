// A big build brought down to what the home picture can draw (home-detail.ts): worked by hand, then seeded random
// shapes against plain brute-force checks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chainsOf, decimate, LINE_TOL, LINE_TOL_MAX, MIN_CHAIN, simplifyLines, standOnFoot, straighten, TURNTABLE_MARGIN, TURNTABLE_MAX, TURNTABLE_MIN } from "../src/home-detail.ts";
import { prismSurface, seeded, surfaceVolume } from "../src/home-backdrop.ts";

const near = (a: number, b: number, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);
const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
/** Segments (x y z x y z …) from a list of points joined in turn. */
const path = (...pts: number[][]) => pts.slice(1).flatMap((p, k) => [...pts[k], ...p]);

test("hand-worked: segments given out of order and either way round join into one chain", () => {
  // (0,0,0)–(1,0,0), then (2,0,0)–(1,0,0) (backwards), then (2,0,0)–(2,1,0), listed middle first.
  const lines = [2, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 2, 0, 0, 2, 1, 0];
  const chains = chainsOf(lines);
  assert.equal(chains.length, 1);
  const pts = chains[0];
  // Read from either end: (0,0,0) (1,0,0) (2,0,0) (2,1,0).
  const want = [0, 0, 0, 1, 0, 0, 2, 0, 0, 2, 1, 0];
  const back = [2, 1, 0, 2, 0, 0, 1, 0, 0, 0, 0, 0];
  assert.ok(JSON.stringify(pts) === JSON.stringify(want) || JSON.stringify(pts) === JSON.stringify(back), JSON.stringify(pts));
});

test("hand-worked: three segments meeting at a point are three chains; a closed square is one closed chain", () => {
  const t = [...path([0, 0, 0], [1, 0, 0]), ...path([0, 0, 0], [0, 1, 0]), ...path([0, 0, 0], [0, 0, 1])];
  assert.equal(chainsOf(t).length, 3);
  const square = path([0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 0]);
  const c = chainsOf(square);
  assert.equal(c.length, 1);
  assert.equal(c[0].length / 3, 5, "4 corners and back to the first");
  assert.deepEqual(c[0].slice(0, 3), c[0].slice(-3));
});

test("hand-worked: straightening keeps a bend bigger than the tolerance and drops one smaller", () => {
  // (1, 0.001, 0) is 0.001 off the line (0,0,0)–(2,0,0).
  const chain = [0, 0, 0, 1, 0.001, 0, 2, 0, 0];
  assert.deepEqual(straighten(chain, 0.002), [0, 0, 0, 2, 0, 0], "0.001 < 0.002: dropped");
  assert.deepEqual(straighten(chain, 0.0005), chain, "0.001 > 0.0005: kept");
  // At exactly the tolerance it is dropped (more than `tol` off is kept).
  assert.deepEqual(straighten(chain, 0.001), [0, 0, 0, 2, 0, 0]);
  // A closed square with the middle of each side: the 4 corners stay (and the start again), the 4 middles go.
  const sq = [0, 0, 0, 0.5, 0, 0, 1, 0, 0, 1, 0.5, 0, 1, 1, 0, 0.5, 1, 0, 0, 1, 0, 0, 0.5, 0, 0, 0, 0];
  assert.deepEqual(straighten(sq, 0.01), [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 0]);
});

test("simplifyLines: at or under the cap the segments are kept exactly", () => {
  const lines = path([0, 0, 0], [0.5, 0.001, 0], [1, 0, 0]);
  assert.deepEqual([...simplifyLines(lines, 2)], lines.map((v) => Math.fround(v)));
});

test("hand-worked: past the cap, specks go first and then whole chains, shortest first", () => {
  // Chain A: a straight line of length 1.6 in 40 pieces (straightens to 1 segment). Chain B: a square of side 0.4 (4 segments,
  // length 1.6). Chain C: a square of side 0.2 (4 segments, length 0.8). D: a speck, a square of side 0.002 (length 0.008
  // < MIN_CHAIN 0.012). 49 segments in all, past a cap of 8.
  const a = Array.from({ length: 41 }, (_, k) => [-0.8 + (k / 40) * 1.6, 0.9, 0]);
  const sq = (x: number, y: number, s: number) => [[x, y, 0], [x + s, y, 0], [x + s, y + s, 0], [x, y + s, 0], [x, y, 0]];
  // Listed shortest first, so taking them in turn would keep C and A and leave B out.
  const lines = [...path(...sq(-0.6, 0, 0.2)), ...path(...a), ...path(...sq(0, 0, 0.4)), ...path(...sq(0.6, -0.6, 0.002))];
  // Straightened: A 1 + B 4 + C 4 = 9 > 8, so the shortest whole chain (C) goes: 5 segments, A and B.
  const out = simplifyLines(lines, 8);
  assert.equal(out.length / 6, 5);
  const xs = new Set<number>();
  for (let i = 0; i < out.length; i += 3) xs.add(r6(out[i]));
  assert.deepEqual([...xs].sort((p, q) => p - q), [-0.8, 0, 0.4, 0.8]);
  // A cap of 9 takes all three (and still never the speck).
  assert.equal(simplifyLines(lines, 9).length / 6, 9);
  assert.ok(MIN_CHAIN > 0.008);
});

test("simplifyLines never comes back empty: one long chain past the cap is straightened further until it fits", () => {
  // A zigzag of 20 segments whose every bend (0.05) is bigger than LINE_TOL_MAX: straightened at 0.064 (past 0.05) it is
  // its two ends, one segment, from (−1, 0, 0) to (1, 0, 0).
  const zig = Array.from({ length: 21 }, (_, k) => [-1 + k * 0.1, k % 2 ? 0.05 : 0, 0]);
  const out = simplifyLines(path(...zig), 5);
  assert.deepEqual([...out].map(r6), [-1, 0, 0, 1, 0, 0]);
  // All specks: the longest is kept so the picture has a size.
  const specks = [...path([0, 0, 0], [0.001, 0, 0]), ...path([0.5, 0, 0], [0.503, 0, 0]), ...path([0.9, 0, 0], [0.902, 0, 0])];
  assert.deepEqual([...simplifyLines(specks, 2)].map(r6), [0.5, 0, 0, 0.503, 0, 0]);
});

/** The distance from point p to the nearest of the segments (x y z pairs). */
function toLines(p: number[], segs: ArrayLike<number>): number {
  let best = Infinity;
  for (let i = 0; i + 5 < segs.length; i += 6) {
    const a = [segs[i], segs[i + 1], segs[i + 2]];
    const d = [segs[i + 3] - a[0], segs[i + 4] - a[1], segs[i + 5] - a[2]];
    const l2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / l2)) : 0;
    best = Math.min(best, Math.hypot(p[0] - a[0] - t * d[0], p[1] - a[1] - t * d[1], p[2] - a[2] - t * d[2]));
  }
  return best;
}

test("seeded: random curves and loops past the cap stay within the tolerance of every point they keep (300 shapes)", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const rnd = seeded(seed);
    const lines: number[] = [];
    const curves = 1 + Math.floor(rnd() * 6);
    for (let c = 0; c < curves; c++) {
      // A circle arc or a whole circle (a curved CAD edge), in many short pieces, somewhere in the unit ball.
      const [cx, cy, cz] = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5];
      const r = 0.05 + rnd() * 0.4;
      const turn = rnd() < 0.5 ? Math.PI * 2 : rnd() * Math.PI * 2;
      const n = 20 + Math.floor(rnd() * 200);
      const pts = Array.from({ length: n + 1 }, (_, k) => {
        const a = (k / n) * turn;
        return [cx + r * Math.cos(a), cy + r * Math.sin(a), cz];
      });
      if (turn === Math.PI * 2) pts[n] = pts[0];
      lines.push(...path(...pts));
    }
    const count = lines.length / 6;
    const max = Math.max(4, Math.floor(count * (0.05 + rnd() * 0.5)));
    const out = simplifyLines(lines, max);
    assert.ok(out.length / 6 <= max, `seed ${seed}: ${out.length / 6} > ${max}`);
    assert.ok(out.length >= 6, `seed ${seed}: empty`);
    // Every kept point is one of the input's (straightening only leaves points out).
    const input = new Set<string>();
    for (let i = 0; i < lines.length; i += 3) input.add(`${Math.fround(lines[i])},${Math.fround(lines[i + 1])},${Math.fround(lines[i + 2])}`);
    for (let i = 0; i < out.length; i += 3) assert.ok(input.has(`${out[i]},${out[i + 1]},${out[i + 2]}`), `seed ${seed}: a new point`);
    // Each curve either kept whole (every point of it within LINE_TOL_MAX of the output) or left out whole (none of its
    // segment ends on an output point other than where it touches another curve: here curves do not touch).
    const chains = chainsOf(lines);
    for (const ch of chains) {
      const pts = Array.from({ length: ch.length / 3 }, (_, k) => ch.slice(k * 3, k * 3 + 3));
      const off = pts.map((p) => toLines(p, out));
      // Kept within LINE_TOL_MAX; or, when no curve fits whole even then, the longest alone, straightened further: within
      // the first doubling of LINE_TOL_MAX at which it fits.
      const none = chains.every((c) => straighten(c, LINE_TOL_MAX).length / 3 - 1 > max);
      let loose = LINE_TOL_MAX;
      while (straighten(ch, loose).length / 3 - 1 > max) loose *= 2;
      const kept = off.every((d) => d <= (none ? loose : LINE_TOL_MAX) + 1e-6);
      const gone = off.filter((d) => d <= 1e-7).length <= 2; // a dropped chain can only touch at most at its ends by chance
      assert.ok(kept || gone, `seed ${seed}: a curve half kept (${off.filter((d) => d > LINE_TOL_MAX).length} of ${off.length} points off)`);
    }
  }
});

test("seeded: under the cap after straightening at LINE_TOL, nothing is left out (100 shapes)", () => {
  for (let seed = 1; seed <= 100; seed++) {
    const rnd = seeded(1000 + seed);
    const r = 0.2 + rnd() * 0.6;
    const n = 500 + Math.floor(rnd() * 1000);
    const pts = Array.from({ length: n + 1 }, (_, k) => [r * Math.cos((k / n) * Math.PI * 2), r * Math.sin((k / n) * Math.PI * 2), 0]);
    pts[n] = pts[0];
    const out = simplifyLines(path(...pts), 400);
    // A circle of radius r in sides each bending less than LINE_TOL: about π / acos(1 − LINE_TOL / r) sides, well under 400.
    for (const p of pts) assert.ok(toLines(p, out) <= LINE_TOL + 1e-6, `seed ${seed}`);
    assert.ok(out.length / 6 < 0.5 * n, `seed ${seed}: ${out.length / 6} of ${n}`);
  }
});

/** A cube of half-size 1 with each face split into `k` × `k` squares (2 triangles each), wound outwards. */
function cube(k: number) {
  const positions: number[] = [];
  const indices: number[] = [];
  const faces: [number[], number[], number[]][] = [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
    [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
    [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
  ];
  for (const [n, u, v] of faces) {
    const base = positions.length / 3;
    for (let i = 0; i <= k; i++)
      for (let j = 0; j <= k; j++) {
        const [s, t] = [-1 + (2 * i) / k, -1 + (2 * j) / k];
        positions.push(n[0] + s * u[0] + t * v[0], n[1] + s * u[1] + t * v[1], n[2] + s * u[2] + t * v[2]);
      }
    const at = (i: number, j: number) => base + i * (k + 1) + j;
    for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) indices.push(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j), at(i + 1, j + 1), at(i, j + 1));
  }
  return { positions, indices };
}

test("hand-worked: a cube of 6 × 32 triangles merges to 12, exactly the cube (volume 8, corners ±1, nothing moved)", () => {
  const c = cube(4);
  near(surfaceVolume(c), 8, 1e-9);
  assert.equal(c.indices.length / 3, 192);
  const out = decimate(c, 12)!;
  assert.equal(out.indices.length / 3, 12);
  near(surfaceVolume(out), 8, 1e-6);
  for (const v of out.positions) near(Math.abs(v), 1, 1e-6);
  near(out.error, 0, 1e-6);
});

test("hand-worked: an open flat sheet keeps its outline (its open edges held)", () => {
  // A 2 × 2 square in z = 0 as a fan of 8 triangles round its middle, its side middles on the outline.
  const p = [0, 0, 0, -1, -1, 0, 0, -1, 0, 1, -1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, -1, 1, 0, -1, 0, 0];
  const i = [0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5, 0, 5, 6, 0, 6, 7, 0, 7, 8, 0, 8, 1];
  const out = decimate({ positions: p, indices: i }, 2)!;
  assert.equal(out.indices.length / 3, 2);
  const corners = new Set<string>();
  for (let k = 0; k < out.positions.length; k += 3) corners.add(`${out.positions[k]},${out.positions[k + 1]}`);
  assert.deepEqual([...corners].sort(), ["-1,-1", "-1,1", "1,-1", "1,1"]);
  // The two triangles still cover the whole square: area 4, facing up (+z) as the fan did.
  let area = 0;
  for (let t = 0; t < 6; t += 3) {
    const [a, b, c] = [out.indices[t], out.indices[t + 1], out.indices[t + 2]].map((v) => [out.positions[v * 3], out.positions[v * 3 + 1]]);
    area += ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
  }
  near(area, 4, 1e-9);
});

test("decimate refuses what cannot be drawn and copies what already fits", () => {
  const c = cube(1);
  assert.equal(decimate({ positions: c.positions, indices: [] }, 10), null);
  assert.equal(decimate({ positions: c.positions, indices: [0, 1, 99] }, 10), null);
  assert.equal(decimate({ positions: c.positions, indices: [0, 1, 1.5] }, 10), null);
  assert.equal(decimate({ positions: [NaN, ...c.positions.slice(1)], indices: c.indices }, 10), null);
  const same = decimate(c, 12)!;
  assert.deepEqual([...same.indices], c.indices);
  assert.deepEqual([...same.positions], c.positions);
  assert.equal(same.error, 0);
  // A cube cannot be drawn in 3 triangles without turning one over or losing it: refused, never an empty picture.
  const few = decimate(c, 3);
  assert.ok(few === null || few.indices.length > 0);
});

/** How many triangles use each edge (corner numbers, either way round). */
function edgeUses(indices: ArrayLike<number>): Map<string, number> {
  const use = new Map<string, number>();
  for (let t = 0; t + 2 < indices.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const [a, b] = [indices[t + k], indices[t + ((k + 1) % 3)]];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      use.set(key, (use.get(key) ?? 0) + 1);
    }
  return use;
}

test("seeded: random closed bodies merged down stay closed, a cube stays exact, a round one never grows or loses 10% (150 bodies)", () => {
  for (let seed = 1; seed <= 150; seed++) {
    const rnd = seeded(2000 + seed);
    let body: { positions: ArrayLike<number>; indices: ArrayLike<number> };
    let reach: number;
    let convex = true;
    if (seed % 3 === 0) {
      body = cube(2 + Math.floor(rnd() * 6));
      reach = Math.sqrt(3);
    } else {
      // A round or star-shaped prism (a turned CAD part's wall), closed: caps of its own corners only.
      const sides = 24 + Math.floor(rnd() * 120);
      const star = seed % 3 === 2;
      convex = !star;
      const r = 0.5 + rnd() * 0.5;
      const profile = Array.from({ length: sides }, (_, k) => {
        const rr = star && k % 2 ? r * 0.7 : r;
        return [rr * Math.cos((k / sides) * Math.PI * 2), rr * Math.sin((k / sides) * Math.PI * 2)] as [number, number];
      });
      body = prismSurface(profile, -0.5, -0.5 + 0.2 + rnd() * 0.8);
      reach = r;
    }
    const tris = body.indices.length / 3;
    // Down to between half and four fifths (a round body of n sides then keeps at least about n/2 of them, over 96% of its
    // volume); a cube's 12 flat-faced triangles can be reached exactly from any cap.
    const max = Math.max(12, Math.floor(tris * (seed % 3 === 0 ? rnd() * 0.5 : 0.5 + rnd() * 0.3)));
    const out = decimate(body, max);
    assert.ok(out, `seed ${seed}: refused`);
    assert.ok(out.indices.length / 3 <= max, `seed ${seed}: ${out.indices.length / 3} > ${max}`);
    // Welded, a closed body stays closed: every edge on exactly two triangles.
    const after = edgeUses(out.indices);
    assert.ok([...after.values()].every((n) => n === 2), `seed ${seed}: opened`);
    const v0 = surfaceVolume(body);
    const v1 = surfaceVolume(out);
    if (seed % 3 === 0) near(v1, 8, 1e-6); // a cube stays the cube
    else assert.ok(v1 >= 0.9 * v0, `seed ${seed}: volume ${v1} vs ${v0}`);
    // Every merged corner is an old corner or between two: inside a convex body, so its volume cannot grow.
    if (convex) assert.ok(v1 <= v0 + 1e-9, `seed ${seed}: grew ${v1} vs ${v0}`);
    for (let i = 0; i < out.positions.length; i += 3) assert.ok(Math.hypot(out.positions[i], out.positions[i + 1]) <= reach + 1e-6, `seed ${seed}: outside`);
  }
});

test("seeded: low-poly round and star prisms merged hard stay closed (400 bodies: a pinched edge opens them)", () => {
  for (let seed = 1; seed <= 400; seed++) {
    const rnd = seeded(3000 + seed);
    const sides = 3 + Math.floor(rnd() * 20);
    const star = rnd() < 0.5;
    const profile = Array.from({ length: sides }, (_, k) => {
      const rr = star && k % 2 ? 0.5 : 1;
      return [rr * Math.cos((k / sides) * Math.PI * 2), rr * Math.sin((k / sides) * Math.PI * 2)] as [number, number];
    });
    const body = prismSurface(profile, 0, 0.1 + rnd());
    const tris = body.indices.length / 3;
    const max = 4 + Math.floor(rnd() * (tris - 5)); // always under what it has, so it is merged
    const out = decimate(body, max);
    if (out === null) continue; // refusing is allowed; opening is not
    assert.ok(out.indices.length / 3 <= max);
    assert.ok([...edgeUses(out.indices).values()].every((n) => n === 2), `seed ${seed}: opened`);
  }
});

test("hand-worked: a shape on a foot to one side turns about its foot, and its turntable fits the foot", () => {
  // The foot: a square, x −1..−0.6, y −0.2..0.2, at z −1. An arm up and over to (1, 0, 1).
  const foot = path([-1, -0.2, -1], [-0.6, -0.2, -1], [-0.6, 0.2, -1], [-1, 0.2, -1], [-1, -0.2, -1]);
  const arm = path([-0.8, 0, -1], [-0.8, 0, 1], [1, 0, 1]);
  const shape = Float32Array.from([...foot, ...arm]);
  const out = standOnFoot(shape, null);
  // The foot's middle is (−0.8, 0): the axis. Farthest from the old axis: (−1, ±0.2) at √1.04 = 1.0198; from the new: (1, 0)
  // at 1.8. So it shrinks by k = 1.0198 / 1.8 = 0.56656, and the foot's far corner (±0.2, ±0.2) is √0.08 · k = 0.16024 out:
  // under TURNTABLE_MIN, so the turntable is TURNTABLE_MIN.
  const k = Math.sqrt(1.04) / 1.8;
  near(out.shape[0], (-1 + 0.8) * k, 1e-6);
  near(out.shape[2], -1 * k, 1e-6);
  near(out.turntable, TURNTABLE_MIN);
  let reach = 0;
  for (let i = 0; i < out.shape.length; i += 3) reach = Math.max(reach, Math.hypot(out.shape[i], out.shape[i + 1]));
  near(reach, Math.sqrt(1.04), 1e-6);
  // A wide foot: x −1..0.6, y −0.5..0.5, middle (−0.2, 0); farthest corner from it (0.8, 0.5) at 0.9434; the shape reached
  // √(1 + 0.25) = 1.1180 from the old axis and 1.2 · … from the new: (1, 0, 1) is 1.2 away, so k = 1.1180 / 1.2 = 0.93169
  // and the turntable is 0.9434 · 0.93169 + TURNTABLE_MARGIN = 0.93896.
  const wide = Float32Array.from([...path([-1, -0.5, -1], [0.6, -0.5, -1], [0.6, 0.5, -1], [-1, 0.5, -1], [-1, -0.5, -1]), ...path([0.6, 0, -1], [1, 0, 1])]);
  const w = standOnFoot(wide, null);
  const kw = Math.sqrt(1.25) / 1.2;
  near(w.turntable, Math.hypot(0.8, 0.5) * kw + TURNTABLE_MARGIN, 1e-6);
});

test("a shape already standing on its middle is unchanged, and its faces move with its lines", () => {
  const box = Float32Array.from(path([-1, -0.75, -0.5], [1, -0.75, -0.5], [1, 0.75, -0.5], [-1, 0.75, -0.5], [-1, -0.75, -0.5]));
  const faces = { positions: Float32Array.from([-1, -0.75, -0.5, 1, -0.75, -0.5, 1, 0.75, -0.5]), indices: Uint32Array.from([0, 1, 2]) };
  const out = standOnFoot(box, faces);
  assert.equal(out.shape, box, "the same numbers");
  assert.equal(out.faces, faces);
  near(out.turntable, TURNTABLE_MAX, 1e-9); // its corners are 1.25 out: 1.25 + margin, capped at 1.25
  // On a foot to one side (the first case's): a face corner at the foot's corner (−1, −0.2, −1) lands where the line's does.
  const side = Float32Array.from([...path([-1, -0.2, -1], [-0.6, -0.2, -1], [-0.6, 0.2, -1]), ...path([-0.8, 0, -1], [1, 0, 1])]);
  const sideFaces = { positions: Float32Array.from([-1, -0.2, -1, -0.6, -0.2, -1, -0.6, 0.2, -1]), indices: Uint32Array.from([0, 1, 2]) };
  const moved = standOnFoot(side, sideFaces);
  assert.notEqual(moved.shape, side);
  for (let k = 0; k < 3; k++) near(moved.faces!.positions[k], moved.shape[k], 1e-6);
  assert.deepEqual([...moved.faces!.indices], [0, 1, 2]);
});
