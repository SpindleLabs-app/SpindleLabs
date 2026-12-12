import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { coverOf, coverShare, LEAST_SHOWN_PX, shownHeight, shownNdc, viewWindow } from "../src/cover.ts";
import { faceLookPose, faceLook } from "../src/face-look.ts";
import { focusPoint, panBy, zoomAt, type CameraPose, type Vec3 } from "../src/navigation.ts";

/** A camera as the viewer sets it for a `w` × `h` view with `cover` px under a sheet (viewer.ts resize). */
function cameraFor(w: number, h: number, cover: number, fov = 90, pose: CameraPose = { position: [0, 0, 10], target: [0, 0, 0], up: [0, 1, 0] }) {
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 1000);
  const lens = viewWindow(w, h, cover);
  if (lens.offset) camera.setViewOffset(...lens.offset);
  camera.aspect = lens.aspect;
  camera.updateProjectionMatrix();
  camera.position.set(...pose.position);
  camera.up.set(...pose.up);
  camera.lookAt(...pose.target);
  camera.updateMatrixWorld();
  return camera;
}

/** Where a world point lands on a `w` × `h` canvas, in px from its top left. */
function onCanvas(camera: THREE.PerspectiveCamera, p: Vec3, w: number, h: number) {
  const v = new THREE.Vector3(...p).project(camera);
  return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h };
}

const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} is not ${b}`);

test("by hand: a 400 × 600 view with 200 px under a sheet frames the 400 × 400 strip above it", () => {
  // fov 90°, so tan(45°) = 1: from 10 mm away the strip's half-height is 10 mm, and its aspect is 400 / 400 = 1, so its
  // half-width is 10 mm too. The target (0, 0, 0) is the strip's middle (200, 200), not the canvas's (200, 300); (0, 10, 0)
  // is on the strip's top edge (y 0), (0, −10, 0) on its bottom edge, the sheet's top (y 400), and (10, 0, 0) on its right
  // edge (x 400). (0, −20, 0) is 20 mm down = 2 half-heights, 400 px below the middle: y 600, the canvas's bottom, under the sheet.
  const camera = cameraFor(400, 600, 200);
  const at = (p: Vec3) => onCanvas(camera, p, 400, 600);
  near(at([0, 0, 0]).x, 200);
  near(at([0, 0, 0]).y, 200);
  near(at([0, 10, 0]).y, 0);
  near(at([0, -10, 0]).y, 400);
  near(at([10, 0, 0]).x, 400);
  near(at([0, -20, 0]).y, 600);
});

test("by hand: with no sheet the same view is centred on the canvas as before", () => {
  // aspect 400 / 600: the half-height is 10 mm over 300 px, so (0, 10, 0) is at y 0 and the target at (200, 300); the
  // half-width is 10 · 400 / 600 mm, so (10 · 2/3, 0, 0) is on the right edge.
  const camera = cameraFor(400, 600, 0);
  assert.equal(camera.view, null);
  const at = (p: Vec3) => onCanvas(camera, p, 400, 600);
  near(at([0, 0, 0]).y, 300);
  near(at([0, 10, 0]).y, 0);
  near(at([20 / 3, 0, 0]).x, 400);
});

test("a click's ray from the whole canvas (picking) goes through what is drawn there", () => {
  // Picking turns a click into -1…1 over the whole canvas (clientToNdc) and asks three.js for the ray; with the view
  // offset that ray must pass through the point drawn under the click. (0, −10, 0) is drawn at (200, 400) (above).
  const camera = cameraFor(400, 600, 200);
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2(0, 1 - (2 * 400) / 600), camera);
  const d = ray.ray.distanceToPoint(new THREE.Vector3(0, -10, 0));
  near(d, 0, 1e-9);
});

test("the strip is never framed shorter than LEAST_SHOWN_PX: 1.1× of it is framed as asked, 0.9× is held at it", () => {
  // A 600 px view from y 0: a sheet starting at y 132 (1.1 × 120) leaves 132 px, framed as asked (cover 468); one at
  // y 108 (0.9 × 120) would leave 108, so the cover stops at 600 − 120 = 480 and the strip stays 120 px.
  assert.equal(LEAST_SHOWN_PX, 120);
  assert.equal(coverOf(0, 600, 1.1 * LEAST_SHOWN_PX), 600 - 132);
  assert.equal(coverOf(0, 600, 0.9 * LEAST_SHOWN_PX), 600 - LEAST_SHOWN_PX);
  assert.equal(shownHeight(600, coverOf(0, 600, 0.9 * LEAST_SHOWN_PX)), LEAST_SHOWN_PX);
});

test("coverOf: no sheet, a sheet below the view or a view with no height covers nothing; one over the view's top covers all it may", () => {
  assert.equal(coverOf(100, 700, null), 0);
  assert.equal(coverOf(100, 700, 700), 0); // starts at the view's bottom edge
  assert.equal(coverOf(100, 700, 750), 0);
  assert.equal(coverOf(100, 100, 50), 0);
  assert.equal(coverOf(100, 700, Number.NaN), 0);
  assert.equal(coverOf(100, 700, 400), 300); // by hand: 700 − 400
  assert.equal(coverOf(100, 700, 0), 600 - LEAST_SHOWN_PX); // above the view's top: as much as the floor lets
  assert.equal(coverOf(0, 100, 50), 0); // a view shorter than LEAST_SHOWN_PX is never covered
});

test("viewWindow: no offset without a cover, and a cover outside the canvas counts as none", () => {
  assert.deepEqual(viewWindow(400, 600, 0), { aspect: 400 / 600, offset: null });
  assert.deepEqual(viewWindow(400, 600, 600), { aspect: 400 / 600, offset: null });
  assert.deepEqual(viewWindow(400, 600, -5), { aspect: 400 / 600, offset: null });
  assert.deepEqual(viewWindow(400, 600, 200), { aspect: 1, offset: [400, 400, 0, 0, 400, 600] });
});

test("shownNdc: −1…1 over the strip (by hand), below −1 under the sheet", () => {
  const rect = { left: 10, top: 20, width: 400, height: 600 };
  assert.deepEqual(shownNdc({ x: 210, y: 220 }, rect, 200), { x: 0, y: 0 }); // the strip's middle, 200 px down
  assert.deepEqual(shownNdc({ x: 410, y: 20 }, rect, 200), { x: 1, y: 1 });
  assert.deepEqual(shownNdc({ x: 10, y: 420 }, rect, 200), { x: -1, y: -1 }); // the sheet's top edge
  assert.deepEqual(shownNdc({ x: 210, y: 620 }, rect, 200), { x: 0, y: -2 });
  assert.deepEqual(shownNdc({ x: 210, y: 320 }, rect, 0), { x: 0, y: 0 }); // no sheet: the canvas's middle
  assert.equal(shownNdc({ x: 0, y: 0 }, { ...rect, height: 0 }, 0), null);
});

/** A seeded random number from 0 to 1 (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("by hand: a sheet opening over 270 of 600 px brings the camera from 100 mm to 55 mm, so the part keeps its size", () => {
  // At the target, mm a pixel = 2 · d · tan(fov/2) / shown. Before: 2 · 100 · t / 600; after: 2 · d · t / 330. Equal when
  // d = 100 · 330 / 600 = 55. Shutting it again: 55 · 600 / 330 = 100, back where it was.
  near(coverShare(600, 270) * 100, 55, 1e-12);
  near((55 * coverShare(600, 0)) / coverShare(600, 270), 100, 1e-12);
  assert.equal(coverShare(600, 0), 1);
  assert.equal(coverShare(0, 270), 1);
  assert.equal(coverShare(600, 600), 1); // a cover of the whole view counts as none (viewWindow)
});

test("seeded: with the camera moved by coverShare, the target's plane keeps its size on screen about the strip's middle (seed 515)", () => {
  // A point on the plane through the target square to the line of sight, `a` px from the canvas's middle before the
  // sheet opened, is `a` px from the strip's middle after.
  const r = rng(515);
  for (let i = 0; i < 300; i++) {
    const w = 300 + Math.floor(r() * 700), h = 300 + Math.floor(r() * 500), fov = 20 + r() * 70;
    const cover = Math.floor(r() * (h - LEAST_SHOWN_PX));
    const target: Vec3 = [r() * 20 - 10, r() * 20 - 10, r() * 20 - 10];
    const position: Vec3 = [target[0] + r() * 200 - 100, target[1] + r() * 200 - 100, target[2] + 50 + r() * 200];
    const pose: CameraPose = { position, target, up: [0, 0, 1] };
    const k = coverShare(h, cover);
    const moved: CameraPose = { position: position.map((p, j) => target[j] + (p - target[j]) * k) as Vec3, target, up: [0, 0, 1] };
    const before = cameraFor(w, h, 0, fov, pose), after = cameraFor(w, h, cover, fov, moved);
    const ndc = [r() * 2 - 1, r() * 2 - 1] as const;
    const p = focusPoint(pose, ndc, { fov, aspect: w / h });
    const a = onCanvas(before, p, w, h), b = onCanvas(after, p, w, h);
    near(b.x - w / 2, a.x - w / 2, 1e-6 * w);
    near(b.y - (h - cover) / 2, a.y - h / 2, 1e-6 * h);
  }
});

test("seeded: whatever was on the canvas before a sheet opened is in the strip above it, smaller by shown / height (seed 2026_1211)", () => {
  const r = rng(2026_1211);
  for (let i = 0; i < 400; i++) {
    const w = 200 + Math.floor(r() * 1000), h = 200 + Math.floor(r() * 800), fov = 20 + r() * 70;
    const cover = Math.floor(r() * (h - LEAST_SHOWN_PX));
    const pose: CameraPose = { position: [r() * 200 - 100, r() * 200 - 100, 50 + r() * 200], target: [r() * 20 - 10, r() * 20 - 10, r() * 20 - 10], up: [0, 0, 1] };
    const before = cameraFor(w, h, 0, fov, pose), after = cameraFor(w, h, cover, fov, pose);
    const shown = h - cover;
    const middle = onCanvas(before, pose.target, w, h), middleAfter = onCanvas(after, pose.target, w, h);
    near(middleAfter.y, shown / 2, 1e-6);
    for (let k = 0; k < 5; k++) {
      // A point drawn somewhere on the canvas before, at a random depth.
      const ndc = new THREE.Vector3(r() * 2 - 1, r() * 2 - 1, r() * 1.8 - 0.9);
      const p = ndc.unproject(before).toArray() as Vec3;
      const a = onCanvas(before, p, w, h), b = onCanvas(after, p, w, h);
      assert.ok(b.y >= -1e-6 && b.y <= shown + 1e-6, `seed 2026_1211 case ${i}: y ${b.y} is not in the 0…${shown} strip`);
      assert.ok(b.x >= -1e-6 && b.x <= w + 1e-6, `case ${i}: x ${b.x} off the strip`);
      // About the middle, every distance on screen scales by shown / h.
      near(b.y - middleAfter.y, ((a.y - middle.y) * shown) / h, 1e-6 * h);
      near(b.x - middleAfter.x, ((a.x - middle.x) * shown) / h, 1e-6 * w);
    }
  }
});

test("seeded: a pan by the strip's height keeps the grabbed point under the finger (seed 77)", () => {
  // viewer.ts pans by the strip's height: the focus-plane point under the finger before the move is under it after.
  const r = rng(77);
  for (let i = 0; i < 200; i++) {
    const w = 300 + Math.floor(r() * 700), h = 300 + Math.floor(r() * 500), cover = Math.floor(r() * (h - LEAST_SHOWN_PX)), fov = 45;
    const pose: CameraPose = { position: [r() * 100 - 50, r() * 100 - 50, 100], target: [0, 0, 0], up: [0, 0, 1] };
    const x = r() * w, y = r() * h, dx = r() * 80 - 40, dy = r() * 80 - 40;
    const lens = { fov, aspect: viewWindow(w, h, cover).aspect };
    const rect = { left: 0, top: 0, width: w, height: h };
    const grabbed = focusPoint(pose, [shownNdc({ x, y }, rect, cover)!.x, shownNdc({ x, y }, rect, cover)!.y], lens);
    const moved = panBy(pose, dx, dy, lens, shownHeight(h, cover));
    const at = onCanvas(cameraFor(w, h, cover, fov, moved), grabbed, w, h);
    near(at.x, x + dx, 1e-6 * w);
    near(at.y, y + dy, 1e-6 * h);
  }
});

test("seeded: a zoom toward the cursor in the strip keeps the point under it still (seed 91)", () => {
  const r = rng(91);
  for (let i = 0; i < 200; i++) {
    const w = 300 + Math.floor(r() * 700), h = 300 + Math.floor(r() * 500), cover = Math.floor(r() * (h - LEAST_SHOWN_PX)), fov = 45;
    const pose: CameraPose = { position: [r() * 100 - 50, r() * 100 - 50, 100], target: [0, 0, 0], up: [0, 0, 1] };
    const x = r() * w, y = r() * (h - cover);
    const lens = { fov, aspect: viewWindow(w, h, cover).aspect };
    const ndc = shownNdc({ x, y }, { left: 0, top: 0, width: w, height: h }, cover)!;
    const held = focusPoint(pose, [ndc.x, ndc.y], lens);
    const zoomed = zoomAt(pose, [ndc.x, ndc.y], lens, 0.5 + r(), null);
    const at = onCanvas(cameraFor(w, h, cover, fov, zoomed), held, w, h);
    near(at.x, x, 1e-6 * w);
    near(at.y, y, 1e-6 * h);
  }
});

test("a face looked at with a sheet open is framed in the strip above it, not under the sheet", () => {
  // A 20 × 20 mm square face on z = 0 seen from above; the view is 375 × 600 with 270 px under a sheet. faceLookPose
  // frames it from the strip's aspect (viewer.ts passes camera.aspect), so all four corners land in y 0…330.
  const mesh = {
    positions: [-10, -10, 0, 10, -10, 0, 10, 10, 0, -10, 10, 0],
    indices: [0, 1, 2, 0, 2, 3],
    triangle_faces: [0, 0],
    edge_lines: [],
    edge_line_edges: [],
  };
  const look = faceLook(mesh as never, 0);
  assert.ok(look);
  const w = 375, h = 600, cover = 270, fov = 45;
  const lens = viewWindow(w, h, cover);
  const pose = faceLookPose(look!, [0, 0, 1], fov, lens.aspect);
  const camera = cameraFor(w, h, cover, fov, pose as CameraPose);
  for (const k of [0, 1, 2, 3]) {
    const at = onCanvas(camera, [mesh.positions[3 * k], mesh.positions[3 * k + 1], mesh.positions[3 * k + 2]], w, h);
    assert.ok(at.y > 0 && at.y < h - cover, `corner ${k} at y ${at.y} is not above the sheet (0…${h - cover})`);
    assert.ok(at.x > 0 && at.x < w, `corner ${k} at x ${at.x} is off the view`);
  }
  // The same pose with the sheet's cover ignored (the old framing) puts a corner under it: the check can fail.
  const old = cameraFor(w, h, 0, fov, faceLookPose(look!, [0, 0, 1], fov, w / h) as CameraPose);
  const lowest = Math.max(...[0, 1, 2, 3].map((k) => onCanvas(old, [mesh.positions[3 * k], mesh.positions[3 * k + 1], 0], w, h).y));
  assert.ok(lowest > h - cover, `the old framing's lowest corner ${lowest} would be under the sheet`);
});

test("by hand: sphereWhole of a sphere just fitted, just inside and just outside the picture's top", async () => {
  const { sphereWhole } = await import("../src/cover.ts");
  // fov 90°, aspect 1: the side planes are y = ±z and x = ±z. From 10 mm away a sphere at the target fits when its
  // distance to the top plane, z / √2 = 10 / √2 ≈ 7.071, is at least its radius.
  const pose = { position: [0, 0, 10], target: [0, 0, 0], up: [0, 1, 0] };
  const lens = { fov: 90, aspect: 1 };
  const r = 10 / Math.SQRT2;
  assert.equal(sphereWhole(pose, lens, [0, 0, 0], 0.9 * r), true);
  assert.equal(sphereWhole(pose, lens, [0, 0, 0], 1.1 * r), false);
  // Moved up 2 mm, the top plane is (10 − 2) / √2 away: radius 5.5 fits (5.657), 5.8 doesn't.
  assert.equal(sphereWhole(pose, lens, [0, 2, 0], 5.5), true);
  assert.equal(sphereWhole(pose, lens, [0, 2, 0], 5.8), false);
  assert.equal(sphereWhole(pose, lens, [0, -2, 0], 5.8), false); // and down 2 mm, by the bottom plane alike
  assert.equal(sphereWhole(pose, lens, [-2, 0, 0], 5.8), false); // and left, by the left plane
  // Aspect 0.5 halves the sideways slope: x = ±z/2, the side plane (z/2) / √(1 + 1/4) = 5 / 1.118 ≈ 4.472 away.
  assert.equal(sphereWhole(pose, { fov: 90, aspect: 0.5 }, [0, 0, 0], 4.4), true);
  assert.equal(sphereWhole(pose, { fov: 90, aspect: 0.5 }, [0, 0, 0], 4.6), false);
  // Behind the camera, or reaching past it, is never whole.
  assert.equal(sphereWhole(pose, lens, [0, 0, 20], 1), false);
  assert.equal(sphereWhole({ position: [0, 0, 2], target: [0, 0, 0], up: [0, 1, 0] }, lens, [0, 0, 0], 3), false);
});

test("by hand: wholeScale moves out just enough, never in, and leaves a hopeless sphere alone", async () => {
  const { wholeScale, WHOLE_SCALE_MOST } = await import("../src/cover.ts");
  // fov 90°, aspect 1, a sphere of radius 10 at the target: whole once 10·k / √2 ≥ 10, k = √2 from 10 mm away.
  const pose = { position: [0, 0, 10], target: [0, 0, 0], up: [0, 1, 0] };
  near(wholeScale(pose, { fov: 90, aspect: 1 }, [0, 0, 0], 10), Math.SQRT2, 1e-5);
  assert.equal(wholeScale(pose, { fov: 90, aspect: 1 }, [0, 0, 0], 5), 1); // already whole
  assert.equal(wholeScale(pose, { fov: 90, aspect: 1 }, [0, 0, 0], 0), 1);
  // Far off to the side of the line of sight no move out along it makes the sphere whole: left alone.
  assert.equal(wholeScale(pose, { fov: 90, aspect: 1 }, [1e6, 0, 0], 1e5), 1);
  assert.ok(WHOLE_SCALE_MOST >= 100);
});

test("seeded: a part whole on the canvas stays whole in the strip once wholeScale has moved the camera (seed 4242)", async () => {
  const { sphereWhole, wholeScale } = await import("../src/cover.ts");
  const r = rng(4242);
  for (let i = 0; i < 300; i++) {
    const w = 300 + Math.floor(r() * 700), h = 300 + Math.floor(r() * 500), cover = Math.floor(r() * (h - LEAST_SHOWN_PX)), fov = 20 + r() * 70;
    const target: Vec3 = [r() * 20 - 10, r() * 20 - 10, r() * 20 - 10];
    const pose: CameraPose = { position: [target[0] + r() * 300 - 150, target[1] + r() * 300 - 150, target[2] + 50 + r() * 300], target, up: [0, 0, 1] };
    const centre: Vec3 = [target[0] + r() * 10 - 5, target[1] + r() * 10 - 5, target[2] + r() * 10 - 5];
    const radius = 1 + r() * 30;
    if (!sphereWhole(pose, { fov, aspect: w / h }, centre, radius)) continue;
    const k = coverShare(h, cover);
    const moved = { position: pose.position.map((p, j) => target[j] + (p - target[j]) * k) as Vec3, target, up: pose.up };
    const strip = { fov, aspect: viewWindow(w, h, cover).aspect };
    const out = wholeScale(moved, strip, centre, radius);
    assert.ok(out >= 1);
    const after = { position: moved.position.map((p, j) => target[j] + (p - target[j]) * out) as Vec3, target, up: pose.up };
    assert.ok(sphereWhole(after, strip, centre, radius * (1 - 1e-5)), `case ${i}: the sphere whole in the strip`);
    // …and every point of it projected by three.js lands in the strip (8 points on its surface).
    const camera = cameraFor(w, h, cover, fov, after);
    for (const d of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as Vec3[]) {
      const at = onCanvas(camera, centre.map((c, j) => c + radius * d[j]) as Vec3, w, h);
      assert.ok(at.y >= -1e-6 * h && at.y <= h - cover + 1e-6 * h && at.x >= -1e-6 * w && at.x <= w + 1e-6 * w, `case ${i}: a point of the sphere at (${at.x}, ${at.y}) is off the ${w} × ${h - cover} strip`);
    }
  }
});
