// The saved shapes drawn while an opened package rebuilds (saved-shapes.ts, .spindle plan PR 5a2): every triangle flat,
// its own unit normal at its three corners, counter-clockwise seen from outside; triangles with no area or a corner
// past the body's points left out; the layer grey and see-through, its box what Fit frames, and emptied by null.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { flatTriangles, SAVED_LOOK, SAVED_ORDER, SavedShapesLayer, type SavedShape } from "../src/saved-shapes.ts";

/** A seeded generator (mulberry32), so a failure names its seed. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("by hand: the right triangle (0,0,0) (2,0,0) (0,3,0) looks up +z; written the other way round it looks down", () => {
  // u = (2,0,0), v = (0,3,0): u × v = (0·0 − 0·3, 0·0 − 2·0, 2·3 − 0·0) = (0, 0, 6), length 6, so the normal is (0, 0, 1).
  const up = flatTriangles([{ positions: [0, 0, 0, 2, 0, 0, 0, 3, 0], indices: [0, 1, 2] }]);
  assert.equal(up.triangles, 1);
  assert.deepEqual([...up.positions], [0, 0, 0, 2, 0, 0, 0, 3, 0]);
  assert.deepEqual([...up.normals], [0, 0, 1, 0, 0, 1, 0, 0, 1]);
  // Corners 0, 2, 1: v × u = (0, 0, −6), so (0, 0, −1), and the corners in that order.
  const down = flatTriangles([{ positions: [0, 0, 0, 2, 0, 0, 0, 3, 0], indices: [0, 2, 1] }]);
  assert.deepEqual([...down.positions], [0, 0, 0, 0, 3, 0, 2, 0, 0]);
  assert.deepEqual([...down.normals], [0, 0, -1, 0, 0, -1, 0, 0, -1]);
});

test("by hand: a slanted triangle (1,0,0) (0,1,0) (0,0,1) has the normal (1,1,1)/√3", () => {
  // u = (−1,1,0), v = (−1,0,1): u × v = (1·1 − 0·0, 0·(−1) − (−1)·1, (−1)·0 − 1·(−1)) = (1, 1, 1), length √3.
  const { normals } = flatTriangles([{ positions: [1, 0, 0, 0, 1, 0, 0, 0, 1], indices: [0, 1, 2] }]);
  const k = Math.fround(1 / Math.sqrt(3));
  assert.deepEqual([...normals], Array(9).fill(k));
});

test("a triangle with no area (a corner twice, or three in a line) and one with a corner past the points are left out", () => {
  const positions = [0, 0, 0, 1, 0, 0, 2, 0, 0, 0, 1, 0];
  const shapes: SavedShape[] = [{ positions, indices: [0, 0, 1, /* a line: */ 0, 1, 2, /* past: */ 0, 1, 4, /* kept: */ 0, 1, 3] }];
  const flat = flatTriangles(shapes);
  assert.equal(flat.triangles, 1);
  assert.deepEqual([...flat.positions], [0, 0, 0, 1, 0, 0, 0, 1, 0]);
  assert.equal(flat.normals.length, 9);
  // Exactly at the last point (index 3 of 4) is kept, one past (4) is not: the boundary both ways.
  assert.equal(flatTriangles([{ positions, indices: [1, 2, 3] }]).triangles, 1);
  assert.equal(flatTriangles([{ positions, indices: [1, 2, 4] }]).triangles, 0);
  // A short tail of indices (not a whole triangle) is no triangle.
  assert.equal(flatTriangles([{ positions, indices: [0, 1, 3, 0, 1] }]).triangles, 1);
});

test("several bodies follow one another in order, each with its own points", () => {
  const a: SavedShape = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2] };
  const b: SavedShape = { positions: [9, 9, 9, 5, 5, 5, 5, 6, 5, 5, 5, 6], indices: [1, 2, 3] };
  const flat = flatTriangles([a, b]);
  assert.equal(flat.triangles, 2);
  assert.deepEqual([...flat.positions.subarray(9)], [5, 5, 5, 5, 6, 5, 5, 5, 6]);
  // b's triangle: u = (0,1,0), v = (0,0,1), u × v = (1, 0, 0).
  assert.deepEqual([...flat.normals.subarray(9)], [1, 0, 0, 1, 0, 0, 1, 0, 0]);
});

test("seeded: every kept triangle matches three.js's own Triangle.getNormal, and a dropped one has no area there either", () => {
  for (let seed = 1; seed <= 200; seed++) {
    const random = rng(seed);
    const points = 3 + Math.floor(random() * 12);
    // Coordinates from a small grid so repeats and lines happen often, and from 1 µm to 1 km apart.
    const scale = [1e-3, 1, 1e6][seed % 3];
    const positions = Array.from({ length: 3 * points }, () => Math.fround(Math.floor(random() * 4) * scale));
    const indices = Array.from({ length: 3 * (1 + Math.floor(random() * 10)) }, () => Math.floor(random() * (points + 1))); // now and then one past
    const flat = flatTriangles([{ positions, indices }]);
    let n = 0;
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = indices.slice(t, t + 3);
      if (a >= points || b >= points || c >= points) continue;
      const at = (i: number) => new THREE.Vector3(positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]);
      const tri = new THREE.Triangle(at(a), at(b), at(c));
      if (tri.getArea() === 0) continue;
      const want = tri.getNormal(new THREE.Vector3());
      for (let k = 0; k < 3; k++) {
        for (let j = 0; j < 3; j++) {
          assert.ok(Math.abs(flat.normals[9 * n + 3 * k + j] - want.getComponent(j)) < 1e-6, `seed ${seed}: triangle ${t / 3} normal`);
          assert.equal(flat.positions[9 * n + 3 * k + j], positions[3 * [a, b, c][k] + j], `seed ${seed}: triangle ${t / 3} corner`);
        }
      }
      n++;
    }
    assert.equal(flat.triangles, n, `seed ${seed}: triangles kept`);
  }
});

test("the layer: one grey see-through mesh, counted; its box is the shapes'; null empties it and frees what it drew", () => {
  const layer = new SavedShapesLayer();
  assert.deepEqual(layer.counts, { bodies: 0, triangles: 0 });
  assert.deepEqual(layer.corners(), []);
  const box: SavedShape = { positions: [0, 0, 0, 40, 0, 0, 0, 30, 0, 0, 0, 20], indices: [0, 1, 2, 0, 1, 3, 0, 0, 0] };
  layer.show([box, { positions: [-5, -6, -7, -5, -5, -7, -4, -6, -7], indices: [0, 2, 1] }]);
  assert.deepEqual(layer.counts, { bodies: 2, triangles: 3 });
  const [mesh] = layer.group.children as THREE.Mesh[];
  assert.equal(layer.group.children.length, 1);
  const material = mesh.material as THREE.MeshStandardMaterial;
  assert.equal(material.transparent, true);
  assert.equal(material.opacity, SAVED_LOOK.opacity);
  assert.equal(material.color.getHex(), new THREE.Color(SAVED_LOOK.colour).getHex());
  assert.equal(mesh.renderOrder, SAVED_ORDER);
  assert.equal(material.depthWrite, true, "the shapes hide what is behind them, as a body does");
  // Flat normals go in as the mesh's own: the first triangle (0,0,0) (40,0,0) (0,30,0) looks up +z.
  assert.deepEqual([...(mesh.geometry.getAttribute("normal").array as Float32Array).subarray(0, 3)], [0, 0, 1]);
  assert.deepEqual(layer.corners(), [[-5, -6, -7], [40, 30, 20]]);
  let freed = 0;
  mesh.geometry.addEventListener("dispose", () => freed++);
  material.addEventListener("dispose", () => freed++);
  layer.show(null);
  assert.equal(freed, 2);
  assert.deepEqual(layer.counts, { bodies: 0, triangles: 0 });
  assert.equal(layer.group.children.length, 0);
  assert.deepEqual(layer.corners(), []);
  // Shapes whose every triangle is dropped draw nothing and count no triangle.
  layer.show([{ positions: [0, 0, 0], indices: [0, 0, 0] }]);
  assert.deepEqual(layer.corners(), []);
  assert.equal(layer.counts.triangles, 0);
  layer.show([]);
  assert.deepEqual(layer.counts, { bodies: 0, triangles: 0 });
  assert.equal(layer.group.children.length, 0, "no bodies, no mesh");
});
