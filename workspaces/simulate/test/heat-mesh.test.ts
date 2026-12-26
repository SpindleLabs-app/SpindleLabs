// The heat study's mesh size (heat-mesh.ts, H4f): the kernel's own size worked by hand for boxes, turned parts measured
// along their own directions (never the world's box), a cylinder's axis found, the rounding, each direction rule at
// 0.9× and 1.1×, refusals, and a seeded run of turned boxes against the simple model (a box's own size is the
// kernel's formula on its own sides). The real kernel's own size for the same parts: packages/testing
// journeys/testlab-heat-mesh.journey.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DisplayMesh } from "@fission/core";
import { newHeatStudy, setHeatMesh, type HeatMesh } from "../src/heat-study.ts";
import { downTo3, FINE_REFUSED, FINE_SHARE, meshArea, meshSizeOf, meshVolume, MIN_CELLS, THIN_BELOW, THIN_UP_TO, stressMeshSizeOf, wallsTooThin, heatMeshWords, kernelSizeOf, KERNEL_THIN_LAYERS, MOST_DIRECTIONS, partBoxes, partDirections, SAME_DIRECTION, SINGLE_PRECISION } from "../src/heat-mesh.ts";

type V = [number, number, number];
type Mesh = Pick<DisplayMesh, "positions" | "indices" | "triangle_faces">;

/** Turns `p` by `deg` degrees about unit axis `k` (Rodrigues). */
function turn(p: V, k: V, deg: number): V {
  const a = (deg * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const d = k[0] * p[0] + k[1] * p[1] + k[2] * p[2];
  const x: V = [k[1] * p[2] - k[2] * p[1], k[2] * p[0] - k[0] * p[2], k[0] * p[1] - k[1] * p[0]];
  return [0, 1, 2].map((i) => p[i] * c + x[i] * s + k[i] * d * (1 - c)) as V;
}

/** A box a × b × c from the origin, two triangles a face, each face its own (the display mesh repeats corners), turned by `move`. */
function boxMesh(a: number, b: number, c: number, move: (p: V) => V = (p) => p): Mesh {
  const q: V[][] = [
    [[0, 0, 0], [0, b, 0], [a, b, 0], [a, 0, 0]],
    [[0, 0, c], [a, 0, c], [a, b, c], [0, b, c]],
    [[0, 0, 0], [0, 0, c], [0, b, c], [0, b, 0]],
    [[a, 0, 0], [a, b, 0], [a, b, c], [a, 0, c]],
    [[0, 0, 0], [a, 0, 0], [a, 0, c], [0, 0, c]],
    [[0, b, 0], [0, b, c], [a, b, c], [a, b, 0]],
  ];
  const positions: number[] = [];
  const indices: number[] = [];
  const triangle_faces: number[] = [];
  q.forEach((quad, f) => {
    const at = positions.length / 3;
    for (const p of quad) positions.push(...move(p));
    indices.push(at, at + 1, at + 2, at, at + 2, at + 3);
    triangle_faces.push(f, f);
  });
  return { positions, indices, triangle_faces };
}

/** A cylinder radius r, length h along z, its side cut into n strips (each triangle holds a ruling), caps as fans; turned by `move`. */
function cylinderMesh(r: number, h: number, n: number, move: (p: V) => V = (p) => p, caps = true): Mesh {
  const positions: number[] = [];
  const indices: number[] = [];
  const triangle_faces: number[] = [];
  const add = (p: V) => (positions.push(...move(p)), positions.length / 3 - 1);
  const ring = (z: number) => Array.from({ length: n }, (_, i): V => [r * Math.cos((2 * Math.PI * i) / n), r * Math.sin((2 * Math.PI * i) / n), z]);
  const lo = ring(0).map(add);
  const hi = ring(h).map(add);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    indices.push(lo[i], lo[j], hi[j], lo[i], hi[j], hi[i]);
    triangle_faces.push(0, 0);
  }
  if (caps) {
    const b = ring(0).map(add);
    const t = ring(h).map(add);
    for (let i = 1; i + 1 < n; i++) {
      indices.push(b[0], b[i + 1], b[i], t[0], t[i], t[i + 1]);
      triangle_faces.push(1, 2);
    }
  }
  return { positions, indices, triangle_faces };
}

const near = (a: number, b: number, rel = 1e-9) => assert.ok(Math.abs(a - b) <= rel * Math.max(1, Math.abs(b)), `${a} is not ${b}`);

test("hand-worked: the kernel's own size for a bar, a plate and a thin plate", () => {
  // 100 × 10 × 10 bar: thinnest 10, diagonal √(100² + 10² + 10²) = √10200 ≈ 101.0; max(10/2, 101/60 ≈ 1.68) = 5, under
  // 10/1.5 ≈ 6.67: 5 mm.
  near(kernelSizeOf([100, 10, 10])!, 5);
  // 100 × 100 × 4 plate: max(2, √20016/60 ≈ 141.48/60 ≈ 2.358) = 2.358, under 4/1.5 ≈ 2.667.
  near(kernelSizeOf([100, 100, 4])!, Math.sqrt(20016) / 60);
  // 100 × 100 × 2: max(1, 141.44/60 ≈ 2.357) = 2.357, over 2/1.5 ≈ 1.333, so 1.333 (the plate's thin-layer cap).
  near(kernelSizeOf([100, 100, 2])!, 2 / KERNEL_THIN_LAYERS);
  assert.equal(kernelSizeOf([1, 0, 1]), null);
  assert.equal(kernelSizeOf([1, NaN, 1]), null);
  assert.equal(kernelSizeOf([1, 1]), null);
});

test("hand-worked: a 100 × 10 × 10 bar along the world's axes asks Fine 2.5 mm, Coarse 6.66 mm, Normal nothing", () => {
  const bar = boxMesh(100, 10, 10);
  // Every set of directions here is the world's: the one box, the kernel's own 5 mm.
  assert.deepEqual(partBoxes(bar), [[100, 10, 10]].map(() => partBoxes(bar)[0]));
  assert.equal(meshSizeOf("normal", bar), undefined);
  // Fine: half of 5 = 2.5, taken SINGLE_PRECISION smaller (2.4999975), three figures down: 2.49. Coarse: twice 5 = 10,
  // capped at 10/1.5 = 6.666…, three figures down: 6.66.
  assert.equal(meshSizeOf("fine", bar), 2.49);
  assert.equal(meshSizeOf("coarse", bar), 6.66);
});

test("hand-worked: a 100 × 100 × 2 plate turned 5° is sized by its own thickness, not the world's box", () => {
  const plate = boxMesh(100, 100, 2, (p) => turn(p, [1, 0, 0], 5));
  // Along the world's z the turned plate is 2 cos 5° + 100 sin 5° ≈ 10.71 mm thick: the world's box would say
  // min(max(5.36, …), 7.14) ≈ 5.36 mm, four times too coarse. Along its own
  // directions it is 2 thick: the kernel's 1.333 mm; Fine half, 0.6666…, three figures down 0.666.
  const world = kernelSizeOf([100, 100 * Math.cos((5 * Math.PI) / 180) + 2 * Math.sin((5 * Math.PI) / 180), 2 * Math.cos((5 * Math.PI) / 180) + 100 * Math.sin((5 * Math.PI) / 180)])!;
  assert.ok(world > 5, `the world's box gives ${world}`);
  assert.equal(meshSizeOf("fine", plate), 0.666);
  // Coarse: twice 1.333 is past 2/1.5 = 1.333, so the cap: 1.33.
  assert.equal(meshSizeOf("coarse", plate), 1.33);
});

test("hand-worked: a cylinder r 5, 40 long, turned 30° about (1, 1, 0)/√2: its own axis, Fine at most 2.5 mm", () => {
  const k: V = [Math.SQRT1_2, Math.SQRT1_2, 0];
  const cyl = cylinderMesh(5, 40, 64, (p) => turn(p, k, 30));
  // Measured along the side's axis, (0, 0, 1) turned, and a world axis made square to it: the box
  // is 10 × 10 × 40 (the 64-sided display mesh a little under 10 across: 10 cos(π/64) at the least). Own size:
  // max(5, √1800/60 ≈ 0.71) = 5 under 10/1.5: 5 mm. Fine: under 2.5 (the facets, SINGLE_PRECISION), never over.
  const fine = meshSizeOf("fine", cyl) as number;
  assert.ok(fine < 2.5 && fine >= downTo3(2.5 * Math.cos(Math.PI / 64) * (1 - SINGLE_PRECISION)), `fine ${fine}`);
  // The side's axis is found as a direction of its own (the caps' normals are the same line, so look at a tube).
  const tube = partDirections(cylinderMesh(5, 40, 64, (p) => turn(p, k, 30), false));
  assert.equal(tube.flat.length, 0);
  assert.equal(tube.axes.length, 1);
  const axis = turn([0, 0, 1], k, 30);
  near(Math.abs(tube.axes[0][0] * axis[0] + tube.axes[0][1] * axis[1] + tube.axes[0][2] * axis[2]), 1);
});

test("a ball's face is square to no one axis: no direction from it", () => {
  // An octahedron's faces bent into one face (as a ball's display mesh is): its normals share no square axis.
  const P: V[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const T = [[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]];
  const ball = { positions: P.flat(), indices: T.flat(), triangle_faces: T.map(() => 0) };
  assert.deepEqual(partDirections(ball), { flat: [], axes: [] });
  // Still sized by the world's box: 2 × 2 × 2, own size max(1, 0.058) = 1 under 1.333: Fine 0.5.
  assert.equal(meshSizeOf("fine", ball), 0.499);
});

test("two flat faces are one direction within SAME_DIRECTION and two past it (0.9× and 1.1×)", () => {
  const tri = (n: number, f: number, deg: number): Mesh => {
    // A triangle in the plane z = 0 turned `deg` about x: its normal turned by deg.
    const P = ([[0, 0, 0], [1, 0, 0], [0, 1, 0]] as V[]).map((p) => turn(p, [1, 0, 0], deg));
    return { positions: P.flat(), indices: [n, n + 1, n + 2], triangle_faces: [f] };
  };
  const two = (deg: number): Mesh => {
    const a = tri(0, 0, 0);
    const b = tri(3, 1, deg);
    return { positions: [...a.positions, ...b.positions], indices: [...a.indices, ...b.indices], triangle_faces: [...a.triangle_faces, ...b.triangle_faces] };
  };
  const rad = (x: number) => (x * 180) / Math.PI;
  assert.equal(partDirections(two(rad(0.9 * SAME_DIRECTION))).flat.length, 1);
  assert.equal(partDirections(two(rad(1.1 * SAME_DIRECTION))).flat.length, 2);
});

test("a face bent by more than SAME_DIRECTION is not flat (1.1×), by less it is (0.9×)", () => {
  const bent = (x: number): Mesh => {
    // Two triangles of one face: one in z = 0, the other turned x radians about the y axis.
    const P: V[] = [[0, 0, 0], [1, 0, 0], [0, 1, 0], ...([[0, 0, 0], [0, 1, 0], [-1, 0, 0]] as V[]).map((p) => turn(p, [0, 1, 0], (x * 180) / Math.PI))];
    return { positions: P.flat(), indices: [0, 1, 2, 3, 4, 5], triangle_faces: [0, 0] };
  };
  // Two triangles of equal area: each is half the bend off their summed normal, so the face is flat while half the
  // bend is within SAME_DIRECTION.
  assert.equal(partDirections(bent(2 * 0.9 * SAME_DIRECTION)).flat.length, 1);
  // Bent past it the face is not flat; its two normals are square to the y axis, so it reads as a cylinder's side.
  const past = partDirections(bent(2 * 1.1 * SAME_DIRECTION));
  assert.equal(past.flat.length, 0);
  assert.equal(past.axes.length, 1);
});

test("at most MOST_DIRECTIONS flat directions, the largest faces first", () => {
  // MOST_DIRECTIONS + 5 triangles, each its own face, each turned a degree more about x and a size by its number.
  const positions: number[] = [];
  const indices: number[] = [];
  const triangle_faces: number[] = [];
  for (let f = 0; f < MOST_DIRECTIONS + 5; f++) {
    for (const p of [[0, 0, 0], [f + 1, 0, 0], [0, f + 1, 0]] as V[]) positions.push(...turn(p, [1, 0, 0], f));
    indices.push(3 * f, 3 * f + 1, 3 * f + 2);
    triangle_faces.push(f);
  }
  const { flat } = partDirections({ positions, indices, triangle_faces });
  assert.equal(flat.length, MOST_DIRECTIONS);
  // The largest is the last made (turned MOST_DIRECTIONS + 4 degrees): first in the list.
  const n = turn([0, 0, 1], [1, 0, 0], MOST_DIRECTIONS + 4);
  near(Math.abs(flat[0][0] * n[0] + flat[0][1] * n[1] + flat[0][2] * n[2]), 1);
});

test("downTo3: three figures, always down, never past the number", () => {
  assert.equal(downTo3(2.5), 2.5);
  assert.equal(downTo3(0.66666), 0.666);
  assert.equal(downTo3(6.6666), 6.66);
  assert.equal(downTo3(1234.5), 1230);
  assert.equal(downTo3(0.000123456), 0.000123);
  assert.equal(downTo3(5), 5);
  assert.equal(downTo3(0.1 + 0.2), 0.3);
  for (let i = 1; i < 2000; i++) {
    const x = i * 0.0137 + 1 / i;
    const d = downTo3(x);
    assert.ok(d <= x && d > x * (1 - 0.01), `${x} → ${d}`);
  }
});

test("refusals: no mesh to measure, and the words of each choice", () => {
  const none = { positions: [], indices: [], triangle_faces: [] };
  assert.deepEqual(meshSizeOf("fine", none), { refused: "the part's size can't be measured, so the Fine mesh can't be sized: choose Normal, which lets the kernel size it." });
  assert.deepEqual(meshSizeOf("coarse", { positions: [1, 2, 3, 1, 2, 3, 1, 2, 3], indices: [0, 1, 2], triangle_faces: [0] }), {
    refused: "the part's size can't be measured, so the Coarse mesh can't be sized: choose Normal, which lets the kernel size it.",
  });
  assert.equal(meshSizeOf("normal", none), undefined);
  assert.match(heatMeshWords("fine"), /^Fine: half the usual size/);
  assert.match(heatMeshWords("coarse"), /^Coarse:/);
  assert.match(heatMeshWords("normal"), /^Normal:/);
  assert.match(FINE_REFUSED, /Fine mesh/);
});

/** Seeded random numbers (the kernel tests' LCG). */
function lcg(seed: number) {
  let s = BigInt(seed);
  return () => {
    s = (s * 6364136223846793005n + 1442695040888963407n) & 0xffffffffffffffffn;
    return Number(s >> 11n) / 2 ** 53;
  };
}

test("seeded: 300 boxes turned any way get the kernel's own size of their own sides (model: kernelSizeOf of a × b × c)", () => {
  // A box's narrowest width any way is its thinnest side, and any box round it has a diagonal at least its own, so of
  // every set of directions measured its own gives the smallest size: the model is the kernel's formula on a × b × c.
  const seed = Number(process.env.TESTLAB_SEED ?? 4242);
  const r = lcg(seed);
  for (let i = 0; i < 300; i++) {
    const [a, b, c] = [0.5 + 200 * r(), 0.5 + 200 * r(), 0.5 + 200 * r()];
    const k = turn(turn([0, 0, 1], [1, 0, 0], 180 * r()), [0, 0, 1], 360 * r());
    const deg = i % 5 === 0 ? 0 : 360 * r();
    const mesh = boxMesh(a, b, c, (p) => turn(p, k, deg));
    const own = kernelSizeOf([a, b, c])!;
    const got = Math.min(...partBoxes(mesh).map((s) => kernelSizeOf(s)!));
    near(got, own, 1e-9);
    const fine = meshSizeOf("fine", mesh) as number;
    assert.ok(fine <= FINE_SHARE * own && fine > FINE_SHARE * own * 0.99, `seed ${seed} box ${i}: ${a} × ${b} × ${c}, fine ${fine} for own ${own}`);
    const coarse = meshSizeOf("coarse", mesh) as number;
    assert.ok(coarse <= Math.min(a, b, c) / KERNEL_THIN_LAYERS, `seed ${seed} box ${i}: coarse ${coarse} past the thin-layer cap`);
  }
});

test("setHeatMesh: the choice kept, the same choice the same study, anything else a page bug", () => {
  const s = newHeatStudy("study-1", "Study 1", null);
  assert.equal(s.mesh, "normal");
  assert.equal(setHeatMesh(s, "fine").mesh, "fine");
  assert.equal(setHeatMesh(s, "normal"), s);
  assert.throws(() => setHeatMesh(s, "finest" as HeatMesh), /finest is not a mesh size/);
});

test("SINGLE_PRECISION: a box read up to 0.9× of it too big still gets Fine under half the kernel's size; 1.1× may not", () => {
  // The kernel's bar: 100 × t × t with t = 10 (1 − 5e-8), its own size t/2 = 5 (1 − 5e-8), a hair under 5. The display
  // mesh reads the bar (1 + e) too big. Fine is half the read size, taken 1e-6 smaller, three figures down: for
  // e = 0.9e-6 that is 2.5 (1 − 1.5e-7) → 2.49, under the kernel's half; for e = 1.1e-6 it is 2.5 (1 + 5e-8) → 2.5,
  // over the kernel's half 2.5 (1 − 5e-8) by round-off. The guard absorbs a misreading smaller than itself.
  const t = 10 * (1 - 5e-8);
  const half = t / 4;
  const read = (e: number) => boxMesh(100, t * (1 + e), t * (1 + e));
  assert.ok((meshSizeOf("fine", read(0.9 * SINGLE_PRECISION)) as number) <= half);
  assert.ok((meshSizeOf("fine", read(1.1 * SINGLE_PRECISION)) as number) > half);
});

/** A prism's mesh: the convex pieces of its outline (each a list of x, y corners, counter-clockwise) and the outline itself, extruded `h`. */
function prismMesh(outline: [number, number][], pieces: number[][], h: number) {
  const n = outline.length;
  const positions = [0, h].flatMap((z) => outline.flatMap(([x, y]) => [x, y, z]));
  const indices: number[] = [];
  const triangle_faces: number[] = [];
  for (const [a, b, c] of pieces) {
    indices.push(a, c, b, n + a, n + b, n + c);
    triangle_faces.push(0, 1);
  }
  outline.forEach((_, i) => {
    const j = (i + 1) % n;
    indices.push(i, j, n + j, i, n + j, n + i);
    triangle_faces.push(2 + i, 2 + i);
  });
  return { positions, indices, triangle_faces };
}
/** An L-bracket: a 60 tall leg and a 60 long arm, both 5 thick, 30 wide. */
const BRACKET = prismMesh([[0, 0], [5, 0], [5, 55], [60, 55], [60, 60], [0, 60]], [[0, 1, 2], [0, 2, 5], [2, 3, 4], [2, 4, 5]], 30);

test("hand-worked: an L-bracket's stress mesh is sized by its volume, not half its box", () => {
  // 5 × 60 + 55 × 5 = 575 mm² of L, 30 wide: 17,250 mm³. Over 500 cells, 34.5 mm³ each, 3.2553 mm a side: 3.25.
  near(meshVolume(BRACKET), 17250);
  assert.equal(MIN_CELLS, 500);
  // Its box is 60 × 60 × 30: the kernel's own size is half of 30, 15 mm, three times the legs' thickness.
  assert.equal(Math.min(...partBoxes(BRACKET).map((b) => kernelSizeOf(b)!)), 15);
  assert.equal(stressMeshSizeOf("normal", BRACKET), 3.25);
  assert.equal(stressMeshSizeOf("fine", BRACKET), 1.62); // half of it, 1.625
  assert.equal(stressMeshSizeOf("coarse", BRACKET), 6.5); // twice it, under the cap 30/1.5
  // Heat keeps the kernel's own.
  assert.equal(meshSizeOf("normal", BRACKET), undefined);
});

test("a stress mesh is never coarser than the kernel's own: a plate keeps it, either side of where the two rules meet", () => {
  // 100 × 100 × 4: 40,000 mm³ over 500 is 80, 4.31 mm; the kernel's own 2.358 is finer already.
  const plate = boxMesh(100, 100, 4);
  for (const m of ["coarse", "normal", "fine"] as const) assert.deepEqual(stressMeshSizeOf(m, plate), meshSizeOf(m, plate));
  // A 10 × 10 bar L long: the kernel's own is 5; the volume rule gives cbrt(L / 5), which is 5 at L = 625, where the
  // diagonal's sixtieth (10.4) is capped at 10/1.5 = 6.667. So the rules meet at cbrt(L/5) = 6.667: L = 1,481.5.
  // Below it the volume rule's cbrt(266.67) = 6.4366 is past 0.85 of the wall (twice 133,335 over 53,534 mm², 4.9813 mm
  // for a bar 10 thick, a careful reading), so 4.23.
  assert.equal(stressMeshSizeOf("normal", boxMesh(0.9 * 1481.5, 10, 10)), 4.23);
  assert.equal(stressMeshSizeOf("normal", boxMesh(1.1 * 1481.5, 10, 10)), undefined);
});

/** An L with 60 mm legs `t` thick, `d` wide. */
const angle = (t: number, d: number) => prismMesh([[0, 0], [t, 0], [t, 60 - t], [60, 60 - t], [60, 60], [0, 60]], [[0, 1, 2], [0, 2, 5], [2, 3, 4], [2, 4, 5]], d);

test("hand-worked: thin walls get a mesh a little finer than the wall, or the kernel's own where that asks for too many points", () => {
  assert.deepEqual([THIN_BELOW, THIN_UP_TO], [0.85, 1.3]);
  // The bracket (5 thick): 2 × 575 + 240 × 30 = 8,350 mm² of surface, a wall of 34,500 / 8,350 = 4.13 mm; the volume
  // rule's 3.2553 is 0.79 of it, under 0.85 (0.93×): kept, 3.25 above.
  near(meshArea(BRACKET), 8350);
  // 4 thick, 40 wide: 464 mm² × 40 = 18,560 mm³, 3.336 mm by the volume; 928 + 9,600 = 10,528 mm², a wall of 3.5258:
  // 0.946 of it, past 0.85 (1.11×): 0.85 × 3.5258 = 2.9969.
  assert.equal(stressMeshSizeOf("normal", angle(4, 40)), 2.99);
  assert.equal(stressMeshSizeOf("fine", angle(4, 40)), 1.49);
  // 3 thick, 50 wide: 17,550 mm³, 3.274; 12,702 mm², a wall of 2.7633: 1.185 of it, under 1.3 (0.91×): 0.85 × it, 2.3488.
  assert.equal(stressMeshSizeOf("normal", angle(3, 50)), 2.34);
  // 3 thick, 100 wide: 35,100 mm³, 4.125; 24,702 mm², a wall of 2.8419: 1.451 of it, past 1.3 (1.12×): the kernel's own.
  for (const m of ["coarse", "normal", "fine"] as const) assert.deepEqual(stressMeshSizeOf(m, angle(3, 100)), meshSizeOf(m, angle(3, 100)));
  assert.equal(stressMeshSizeOf("normal", angle(3, 100)), undefined);
});

test("walls too thin for the mesh: read from an answer's own surface and size, at 0.9 and 1.1 of each limit", () => {
  const said = (m: { positions: number[]; indices: number[] }, size: number) => wallsTooThin({ points: m.positions, triangles: m.indices, size });
  // 3 thick, 100 wide (1.451 of its wall, past 1.3): 4.125 mm is what the volume asks for.
  assert.equal(said(angle(3, 100), 1.1 * 4.125), true);
  assert.equal(said(angle(3, 100), 0.9 * 4.125), false, "a mesh fine enough, whoever asked for it");
  // 3 thick, 50 wide (1.185, under 1.3): never, however coarse; nor the bracket on Coarse, nor a plate at the kernel's own.
  assert.equal(said(angle(3, 50), 25), false);
  assert.equal(said(BRACKET, 6.5), false);
  assert.equal(said(boxMesh(100, 100, 4), 2.358), false);
  assert.equal(said({ positions: [], indices: [] }, 5), false);
});

test("a mesh's volume holds its figures far from the origin, and a part that can't be measured is left to the kernel", () => {
  const far = { ...BRACKET, positions: BRACKET.positions.map((x) => x + 1e6) };
  near(meshVolume(far), 17250);
  near(meshArea(far), 8350);
  const none = { positions: [], indices: [], triangle_faces: [] };
  assert.equal(stressMeshSizeOf("normal", none), undefined);
  assert.ok(typeof stressMeshSizeOf("fine", none) === "object");
});
