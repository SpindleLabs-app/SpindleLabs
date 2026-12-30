// The room the part is lit by (studio.ts): where its lamps are, and that its picture is laid out as three.js reads it.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { LAMPS, studioLight, studioRoom, texelDirection } from "../src/studio.ts";

const bright = (c: readonly number[]) => (c[0] + c[1] + c[2]) / 3;

test("straight up is the ceiling, straight down the floor, and the wall between is evenly eased", () => {
  // No lamp reaches straight up or down: the main lamp stands at 2.2/|(1.1,-1.7,2.2)| = 2.2/2.990 = 0.736 from it, less than its 0.8 edge.
  assert.deepEqual(studioLight([0, 0, 1]).map((v) => +v.toFixed(6)), [0.84, 0.9, 1]);
  assert.deepEqual(studioLight([0, 0, -1]).map((v) => +v.toFixed(6)), [0.07, 0.11, 0.19]);
  // Level, to the right and slightly behind, no lamp is near: the bare wall.
  assert.deepEqual(studioLight([1, 0, 0]).map((v) => +v.toFixed(6)), [0.15, 0.19, 0.27]);
});

test("each lamp is full in its middle, gone past its edge, and the window is the coolest", () => {
  for (const lamp of LAMPS) {
    assert.ok(Math.abs(Math.hypot(...lamp.at) - 1) < 1e-12);
    const middle = studioLight(lamp.at);
    for (let i = 0; i < 3; i++) assert.ok(middle[i] >= lamp.colour[i], "its own light on top of the room's");
    // Tipped up or down by more than the lamp's half width: only the bare room's own light: the wall (0.15, 0.19, 0.27) eased by how far up or down it looks, t²(3 − 2t), towards the ceiling (0.84, 0.9, 1) or the floor (0.07, 0.11, 0.19).
    const off = Math.acos(lamp.edge) * 1.1;
    const side = new THREE.Vector3(...lamp.at).applyAxisAngle(new THREE.Vector3(-lamp.at[1], lamp.at[0], 0).normalize(), -off);
    const [t, to] = [Math.abs(side.z), side.z > 0 ? [0.84, 0.9, 1] : [0.07, 0.11, 0.19]];
    const bare = [0.15, 0.19, 0.27].map((v, i) => v + (to[i] - v) * t * t * (3 - 2 * t));
    assert.ok(Math.abs(bright(studioLight([side.x, side.y, side.z])) - bright(bare)) < 1e-9, "dark past its edge");
  }
  assert.ok(LAMPS[1].colour[2] / LAMPS[1].colour[0] > 2 && LAMPS[0].colour[0] > LAMPS[0].colour[2], "cool window, warm lamp");
});

test("the picture is laid out as three.js samples it", () => {
  // three's equirectUv: u = atan2(z, x) / 2π + 0.5, v = asin(y) / π + 0.5, for the direction looked in.
  const w = 64;
  for (const [x, y] of [[0, 0], [63, 31], [40, 20], [17, 3]]) {
    const d = texelDirection(x, y, w);
    assert.ok(Math.abs(Math.hypot(...d) - 1) < 1e-12);
    assert.ok(Math.abs((Math.atan2(d[2], d[0]) / (2 * Math.PI) + 0.5) * w - (x + 0.5)) < 1e-9);
    assert.ok(Math.abs((Math.asin(d[1]) / Math.PI + 0.5) * (w / 2) - (y + 0.5)) < 1e-9);
  }
  const room = studioRoom(w);
  assert.equal(room.mapping, THREE.EquirectangularReflectionMapping);
  const data = room.image.data as unknown as Uint16Array;
  assert.equal(data.length, 4 * 64 * 32);
  const at = 4 * (20 * w + 40);
  const want = studioLight(texelDirection(40, 20, w));
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(THREE.DataUtils.fromHalfFloat(data[at + i]) - want[i]) < 0.002 * (1 + want[i]));
  assert.equal(THREE.DataUtils.fromHalfFloat(data[at + 3]), 1);
});
