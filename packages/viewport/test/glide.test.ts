import { test } from "node:test";
import assert from "node:assert/strict";
import { ease, glidePose, glideStep, GLIDE_MS, lookPose, lookSize, reducedMotion } from "../src/glide.ts";

const close = (a: readonly number[], b: readonly number[], eps = 1e-9) => assert.ok(a.every((x, i) => Math.abs(x - b[i]) <= eps), `${a} is not ${b}`);

const from = { position: [100, 0, 0], target: [0, 0, 0], up: [0, 0, 1] };
const to = { position: [10, 10, 40], target: [10, 10, 0], up: [0, 1, 0] };

test("a glide is about half a second (the app's animation rule)", () => {
  assert.equal(GLIDE_MS, 500);
});

test("a slow computer's glide is still seen on its way: no frame takes more than 100 ms of it", () => {
  // Frames 400 ms apart. By the clock the second is past the end (800 > 500): one frame part way, then a jump.
  // At 100 ms a frame: 100, 200, 300, 400, 500, so four part way and there on the fifth.
  let done = 0;
  const seen: number[] = [];
  while (done < GLIDE_MS) seen.push((done += glideStep(400)));
  assert.deepEqual(seen, [100, 200, 300, 400, 500]);
  // A quick computer's frames keep to the clock; a clock put back stands still.
  assert.deepEqual([glideStep(16), glideStep(90), glideStep(100), glideStep(110), glideStep(-5)], [16, 90, 100, 100, 0]);
});

test("ease starts and ends still: 0 at 0, 1/2 at 1/2, 1 at 1, and clamps outside", () => {
  assert.equal(ease(0), 0);
  assert.equal(ease(0.5), 0.5);
  assert.equal(ease(1), 1);
  assert.equal(ease(-1), 0);
  assert.equal(ease(2), 1);
  // 3t² − 2t³ at 1/4: 3/16 − 2/64 = 10/64.
  assert.equal(ease(0.25), 10 / 64);
});

test("the glide starts where the camera is and ends where it goes", () => {
  const a = glidePose(from, to, 0);
  close(a.position, from.position);
  close(a.target, from.target);
  const b = glidePose(from, to, 1);
  close(b.position, to.position);
  close(b.target, to.target);
  close(b.up, to.up);
});

test("half way (by hand): the target half way, the direction turned half the angle, the distance the geometric mean", () => {
  // From +x at 100 away to +z at 40 away: half way (ease(1/2) = 1/2) the direction is 45° between, (1/√2, 0, 1/√2), and the
  // distance √(100 × 40) = √4000, so a zoom feels even; the target (5, 5, 0).
  const m = glidePose(from, to, 0.5);
  close(m.target, [5, 5, 0]);
  const d = Math.sqrt(4000);
  close(m.position, [5 + d / Math.SQRT2, 5, d / Math.SQRT2]);
});

test("a glide to straight behind turns round the side, never through the target", () => {
  const behind = { position: [-50, 0, 0], target: [0, 0, 0], up: [0, 0, 1] };
  const m = glidePose({ position: [50, 0, 0], target: [0, 0, 0], up: [0, 0, 1] }, behind, 0.5);
  // Half way it is still 50 away, square to the line it turned from.
  assert.ok(Math.abs(Math.hypot(...m.position) - 50) < 1e-9);
  assert.ok(Math.abs(m.position[0]) < 1e-9);
});

test("reduced motion: the computer's setting is read, and no matchMedia means motion", () => {
  assert.equal(reducedMotion({ matchMedia: (q: string) => ({ matches: q === "(prefers-reduced-motion: reduce)" }) }), true);
  assert.equal(reducedMotion({ matchMedia: () => ({ matches: false }) }), false);
  assert.equal(reducedMotion({}), false);
});

test("lookPose (live design's look here): kept direction and up, the ball just filling the narrower side", () => {
  const p = lookPose([0, -2, 0], [0, 0, 1], [10, 20, 30], 20, 90, 1)!;
  // fov 90: half-angle 45°, radius 10 → 10 / sin 45° from the point, along the kept direction.
  const d = 10 / Math.sin(Math.PI / 4);
  assert.deepEqual(p.target, [10, 20, 30]);
  assert.ok(Math.abs(p.position[0] - 10) < 1e-12 && Math.abs(p.position[1] - (20 - d)) < 1e-12 && Math.abs(p.position[2] - 30) < 1e-12);
  assert.deepEqual(p.up, [0, 0, 1]);
  // Taller than wide: the horizontal half-angle is narrower, so further away.
  const tall = lookPose([0, -1, 0], [0, 0, 1], [0, 0, 0], 20, 90, 0.5)!;
  const half = Math.atan(Math.tan(Math.PI / 4) * 0.5);
  assert.ok(Math.abs(-tall.position[1] - 10 / Math.sin(half)) < 1e-9);
  // Refused: no direction, a size not above 0, numbers that are not finite, a point not of three.
  assert.equal(lookPose([0, 0, 0], [0, 0, 1], [0, 0, 0], 1, 45, 1), null);
  assert.equal(lookPose([1, 0, 0], [0, 0, 1], [0, 0, 0], 0, 45, 1), null);
  assert.equal(lookPose([1, 0, 0], [0, 0, 1], [0, 0, 0], -1, 45, 1), null);
  assert.equal(lookPose([1, 0, 0], [0, 0, 1], [0, NaN, 0], 1, 45, 1), null);
  assert.equal(lookPose([1, Infinity, 0], [0, 0, 1], [0, 0, 0], 1, 45, 1), null);
  assert.equal(lookPose([1, 0, 0], [0, 0, 1], [0, 0, 0], Infinity, 45, 1), null);
  assert.equal(lookPose([1, 0, 0], [0, 0, 1], [0, 0], 1, 45, 1), null);
  assert.equal(lookPose([1, 0], [0, 0, 1], [0, 0, 0], 1, 45, 1), null);
});

test("lookSize is lookPose's inverse: what a look says from one view frames the same on another (seeded)", () => {
  assert.ok(Math.abs(lookSize(10 / Math.sin(Math.PI / 4), 90, 1) - 20) < 1e-12);
  let s = 7;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < 500; i++) {
    const toward = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5];
    const point = [(rnd() - 0.5) * 2e6, (rnd() - 0.5) * 2e6, (rnd() - 0.5) * 2e6];
    const size = 10 ** (rnd() * 9 - 3); // 1 µm to 1 km
    const fov = 20 + rnd() * 70;
    const aspect = 0.3 + rnd() * 3;
    const p = lookPose(toward, [0, 0, 1], point, size, fov, aspect);
    if (!p) continue;
    const dist = Math.hypot(...[0, 1, 2].map((k) => p.position[k] - p.target[k]));
    const back = lookSize(dist, fov, aspect);
    // Rounding: the camera's place carries the point's size, so a tiny ball far out loses a few digits (1e-14 of the point).
    const far = Math.max(...point.map(Math.abs));
    assert.ok(Math.abs(back - size) <= size * 1e-9 + 1e-14 * far, `size ${size} back ${back}`);
    // The camera sits along the direction given.
    const l = Math.hypot(...toward);
    for (let k = 0; k < 3; k++) assert.ok(Math.abs((p.position[k] - p.target[k]) / dist - toward[k] / l) < 1e-6 + (1e-14 * far) / dist);
  }
});
