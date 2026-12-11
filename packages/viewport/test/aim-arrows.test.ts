// TestLab H5c3: a load's drag arrow in the shared viewport. The sphere the arrow turns on worked by hand (a ray down
// −Z meeting a unit sphere at z = ±√(1 − a²), its outline when it misses, no answer through the centre), the side of
// the camera, the grip share's floor, the grab reach at 0.9× and 1.1×, the layer's look (cream at rest, white with an amber glow when lit,
// one part an arrow, sized per view), and the pane handing it to the scene.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import type { AimArrow, AimPointer, SharedViewport } from "@fission/core";
import { AIM_GRAB_PX, AIM_GRIP_LEAST, AIM_PX, aimNear, aimOnSphere, facesCamera, gripShare } from "../src/aim-arrows.ts";
import { AimLayer, aimColour } from "../src/aim-layer.ts";
import { paneViewports } from "../src/pane.ts";

const nearV = (a: readonly number[] | null, b: readonly number[], eps = 1e-12) => {
  assert.ok(a !== null, "no answer");
  a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) <= eps, `${a} is not ${b}`));
};

test("by hand: a ray down −Z at x = 0.6 meets the unit sphere at z = ±0.8; the near meeting in front, the far one behind", () => {
  // √(1 − 0.36) = 0.8: the near meeting (0.6, 0, 0.8), the far (0.6, 0, −0.8); both unit already.
  nearV(aimOnSphere([0.6, 0, 10], [0, 0, -1], [0, 0, 0], 1, true), [0.6, 0, 0.8]);
  nearV(aimOnSphere([0.6, 0, 10], [0, 0, -1], [0, 0, 0], 1, false), [0.6, 0, -0.8]);
  // The ray's length doesn't matter, nor where the sphere is: about (5, 5, 5), radius 2, the ray x = 5 + 1.2 → (0.6, 0, 0.8).
  nearV(aimOnSphere([6.2, 5, 50], [0, 0, -7], [5, 5, 5], 2, true), [0.6, 0, 0.8]);
  // A ray through the foot's own spot from straight above: straight up (front) or straight down (behind).
  nearV(aimOnSphere([0, 0.3, 10], [0, 0, -1], [0, 0.3, 0], 1, true), [0, 0, 1]);
});

test("by hand: past the outline the arrow lies on it, towards the pointer; through the centre or with no size, no answer", () => {
  // The ray x = 2 misses the unit sphere: nearest the centre at (2, 0, 0), so the arrow points along +X, square to the sight.
  nearV(aimOnSphere([2, 0, 10], [0, 0, -1], [0, 0, 0], 1, true), [1, 0, 0]);
  // Just at the outline (x = 1) it meets once: (1, 0, 0) from either side.
  nearV(aimOnSphere([1, 0, 10], [0, 0, -1], [0, 0, 0], 1, false), [1, 0, 0]);
  // 0.9× of the radius inside: z = √(1 − 0.81) = 0.4359; 1.1× outside: on the outline.
  nearV(aimOnSphere([0.9, 0, 10], [0, 0, -1], [0, 0, 0], 1, true), [0.9, 0, Math.sqrt(0.19)]);
  nearV(aimOnSphere([1.1, 0, 10], [0, 0, -1], [0, 0, 0], 1, true), [1, 0, 0]);
  // A ray along the line through the foot and the camera, missing nothing: still answered (straight at the camera).
  nearV(aimOnSphere([0, 0, 10], [0, 0, -1], [0, 0, 0], 1, true), [0, 0, 1]);
  // A ray whose nearest point is the centre and which can't meet it? Only with no radius: refused, as is no ray.
  assert.equal(aimOnSphere([0, 0, 10], [0, 0, -1], [0, 0, 0], 0, true), null);
  assert.equal(aimOnSphere([0, 0, 10], [0, 0, 0], [0, 0, 0], 1, true), null);
  assert.equal(aimOnSphere([0, 0, 10], [NaN, 0, -1], [0, 0, 0], 1, true), null);
  assert.equal(aimOnSphere([0, 0, 10], [0, 0, -1], [0, 0, 0], Infinity, true), null);
});

test("seeded: 2,000 rays (seed 5304) that meet the sphere put the answer's point on the ray and on the sphere, on the side asked", () => {
  let a = 5304;
  const random = () => ((a = (a * 1103515245 + 12345) % 2 ** 31), a / 2 ** 31);
  for (let n = 0; n < 2000; n++) {
    const centre = [random() * 200 - 100, random() * 200 - 100, random() * 200 - 100] as const;
    const r = 0.5 + random() * 20;
    // A ray from far off aimed at a point within the sphere, so it meets it.
    const from = [centre[0] + 500 * (random() - 0.5), centre[1] + 500 * (random() - 0.5), centre[2] + 500] as const;
    const target = [centre[0] + (random() - 0.5) * r, centre[1] + (random() - 0.5) * r, centre[2] + (random() - 0.5) * r];
    const ray = [target[0] - from[0], target[1] - from[1], target[2] - from[2]] as const;
    for (const front of [true, false]) {
      const d = aimOnSphere(from, ray, centre, r, front)!;
      const p = d.map((x, k) => centre[k] + r * x);
      // On the ray: (p − from) × ray is 0.
      const q = p.map((x, k) => x - from[k]);
      const cross = [q[1] * ray[2] - q[2] * ray[1], q[2] * ray[0] - q[0] * ray[2], q[0] * ray[1] - q[1] * ray[0]];
      assert.ok(Math.hypot(...cross) <= 1e-9 * Math.hypot(...q) * Math.hypot(...ray), `#${n} off the ray`);
      // In front: nearer the ray's start than the centre is along the ray; behind, further.
      const along = (x: readonly number[]) => x.reduce((s, v, k) => s + (v - from[k]) * ray[k], 0);
      assert.equal(along(p) <= along(centre), front, `#${n} side`);
      assert.ok(Math.abs(Math.hypot(...d) - 1) < 1e-12, `#${n} unit`);
    }
  }
});

test("the side of the camera; the grip's floor; the press reach at 0.9× and 1.1× of AIM_GRAB_PX", () => {
  assert.equal(facesCamera([0, 0, 0], [0, 0, 1], [0, 0, 10]), true);
  assert.equal(facesCamera([0, 0, 0], [0, 0, -1], [0, 0, 10]), false);
  assert.equal(facesCamera([0, 0, 0], [1, 0, 0], [0, 0, 10]), true, "square to the sight counts as towards");
  assert.equal(gripShare(0.75), 0.75);
  assert.equal(gripShare(0.1), AIM_GRIP_LEAST);
  assert.equal(gripShare(1.5), 1);
  assert.equal(gripShare(NaN), 1);
  // An arrow from (100, 100) to (160, 100) on screen; a press 0.9× of the reach below its middle grabs it, 1.1× doesn't.
  const arrows = [{ id: "load-1", foot: { x: 100, y: 100 }, tip: { x: 100 + AIM_PX, y: 100 } }];
  for (const pointer of ["mouse", "touch"] as const) {
    const reach = AIM_GRAB_PX[pointer];
    assert.deepEqual(aimNear(arrows, { x: 130, y: 100 + 0.9 * reach }, reach), { id: "load-1", t: 0.5 });
    assert.equal(aimNear(arrows, { x: 130, y: 100 + 1.1 * reach }, reach), null);
  }
  // Two arrows: the nearer wins; one behind the camera (NaN) is never grabbed.
  const two = [
    { id: "a", foot: { x: 0, y: 0 }, tip: { x: 60, y: 0 } },
    { id: "b", foot: { x: 0, y: 8 }, tip: { x: 60, y: 8 } },
    { id: "c", foot: { x: NaN, y: NaN }, tip: { x: 60, y: 5 } },
  ];
  assert.equal(aimNear(two, { x: 30, y: 5 }, 10)?.id, "b");
  assert.equal(aimNear(two, { x: 30, y: 3 }, 10)?.id, "a");
});

test("the layer: one arrow a load at its foot along its way, cream at rest, white with its glow lit; sized per view; a new list replaces it", () => {
  const layer = new AimLayer();
  const arrows: AimArrow[] = [
    { id: "a", foot: [1, 2, 3], direction: [0, 0, 1] },
    { id: "b", foot: [0, 0, 0], direction: [1, 0, 0] },
  ];
  layer.show(arrows);
  assert.equal(layer.group.children.length, 2);
  const [pa, pb] = layer.group.children;
  assert.deepEqual(pa.position.toArray(), [1, 2, 3]);
  // Built along +Y: turned onto +Z for a, +X for b.
  nearV(new THREE.Vector3(0, 1, 0).applyQuaternion(pa.quaternion).toArray(), [0, 0, 1]);
  nearV(new THREE.Vector3(0, 1, 0).applyQuaternion(pb.quaternion).toArray(), [1, 0, 0]);
  assert.equal(pa.visible, false, "hidden until a view places it");
  layer.placeAt("a", 0.5);
  assert.equal(pa.visible, true);
  assert.equal(pa.scale.x, 0.5);
  layer.placeAt("a", null);
  assert.equal(pa.visible, false);
  // The colour: cream 0xf4efe2 = (244, 239, 226) / 255 at rest; lit, white.
  assert.deepEqual(aimColour(false), [244 / 255, 239 / 255, 226 / 255]);
  assert.deepEqual(aimColour(true), [1, 1, 1]);
  // The material follows: lit after setHot, back after.
  const material = () => ((layer.group.children[0].children[2].children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial).color.clone().convertLinearToSRGB();
  assert.ok(Math.abs(material().r - 244 / 255) < 1e-4, "cream at rest");
  assert.equal(layer.setHot("a"), true);
  assert.ok(Math.abs(material().b - 1) < 1e-4, "white when lit");
  // The glow shows only when lit.
  assert.equal(layer.group.children[0].children[1].visible, true);
  assert.equal(layer.group.children[1].children[1].visible, false);
  assert.equal(layer.setHot("a"), false, "no change");
  assert.equal(layer.hotArrow, "a");
  // Shown again with a's new way (a drag's step): still lit; a list without it: not.
  layer.show([{ id: "a", foot: [1, 2, 3], direction: [0, 1, 0] }]);
  assert.equal(layer.hotArrow, "a");
  assert.equal(layer.group.children.length, 1);
  layer.show([]);
  assert.equal(layer.hotArrow, null);
  assert.equal(layer.group.children.length, 0);
});

test("the pane hands the arrows and their listener to the scene", () => {
  const seen: { arrows: readonly AimArrow[]; onAim: ((p: AimPointer) => void) | null }[] = [];
  const scene = { showAimArrows: (arrows: readonly AimArrow[], onAim: ((p: AimPointer) => void) | null) => void seen.push({ arrows, onAim }) } as unknown as SharedViewport;
  const pane = paneViewports(scene)({ element: {} as HTMLElement } as never);
  const heard: AimPointer[] = [];
  const arrows: AimArrow[] = [{ id: "a", foot: [0, 0, 0], direction: [0, 0, 1] }];
  pane.showAimArrows!(arrows, (p) => heard.push(p));
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].arrows, arrows);
  seen[0].onAim!({ id: "a", direction: [1, 0, 0], done: true });
  assert.deepEqual(heard, [{ id: "a", direction: [1, 0, 0], done: true }]);
  // A scene without arrows (a test's stand-in, a viewport made before H5c3) is passed over, as for the pins
  // (nightly survivor on the optional call, #219).
  const bare = paneViewports({} as unknown as SharedViewport)({ element: {} as HTMLElement } as never);
  assert.doesNotThrow(() => bare.showAimArrows!(arrows, null));
});
