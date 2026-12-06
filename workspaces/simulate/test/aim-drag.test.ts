// TestLab H5c3: a load's drag arrow. The snap (aim.ts snapAngle, snapAim: 15° steps in both angles, the axes among
// them) worked by hand at 7.4° and 7.6° either side of the 7.5° midpoint and at 0.9×/1.1× of the half step, then
// checked over seeded random vectors against a simple model (the nearest of every multiple of 15° listed, found by
// looking at each); the arrows a study's loads get (load-arrows.ts aimArrows) by hand on an L-shaped face; and the
// drag words checked against Ben's patent rule.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DisplayMesh, FaceFound, FaceReference, StableId } from "@fission/core";
import { AIM_STEP, aimArrows, angleVector, dragWords, snapAim, snapAngle, type Load, type LoadUnit } from "../src/index.ts";
import { SUGGESTS } from "./shape-words.ts";

const rad = (d: number) => (d * Math.PI) / 180;
/** A unit vector at `around` from +X towards +Y and `up` above level, by Math (not by the code under test). */
const way = (around: number, up: number): number[] => [Math.cos(rad(up)) * Math.cos(rad(around)), Math.cos(rad(up)) * Math.sin(rad(around)), Math.sin(rad(up))];

test("by hand: 7.4° snaps to 0°, 7.6° to 15° (either side of the 7.5° midpoint); 0.9× and 1.1× of the half step; −7.4° to 0 (never −0), −7.6° to −15°", () => {
  assert.equal(AIM_STEP, 15);
  assert.equal(snapAngle(7.4), 0);
  assert.equal(snapAngle(7.6), 15);
  // The half step is 7.5°: 0.9× is 6.75° (down to 0), 1.1× is 8.25° (up to 15).
  assert.equal(snapAngle(0.9 * 7.5), 0);
  assert.equal(snapAngle(1.1 * 7.5), 15);
  assert.ok(Object.is(snapAngle(-7.4), 0), "not −0");
  assert.equal(snapAngle(-7.6), -15);
  // The midpoint itself goes away from 0, the same either side.
  assert.equal(snapAngle(7.5), 15);
  assert.equal(snapAngle(-7.5), -15);
  // Round the axes: 82.4° → 75°, 82.6° → 90°; 172.4° → 165°, 172.6° → 180°.
  assert.equal(snapAngle(82.4), 75);
  assert.equal(snapAngle(82.6), 90);
  assert.equal(snapAngle(172.4), 165);
  assert.equal(snapAngle(172.6), 180);
});

test("by hand: a dragged way as a snapped angle aim; straight up or down keeps 0 round; −180° kept as 180°; no direction refused", () => {
  // (1, 1, 0): atan2(1, 1) = 45° round, level.
  assert.deepEqual(snapAim([1, 1, 0]), { kind: "angle", around: 45, up: 0 });
  // (1, 0, −1): 45° down, towards +X.
  assert.deepEqual(snapAim([1, 0, -1]), { kind: "angle", around: 0, up: -45 });
  // 7.4° and 7.6° off +X in the level plane, and up off level towards +Z.
  assert.deepEqual(snapAim(way(7.4, 0)), { kind: "angle", around: 0, up: 0 });
  assert.deepEqual(snapAim(way(7.6, 0)), { kind: "angle", around: 15, up: 0 });
  assert.deepEqual(snapAim(way(0, 7.4)), { kind: "angle", around: 0, up: 0 });
  assert.deepEqual(snapAim(way(0, 7.6)), { kind: "angle", around: 0, up: 15 });
  // 0.01 sideways of straight up: atan2(1, 0.01) = 89.43° up → 90°; its 0° round is kept as 0 (any round would do).
  assert.deepEqual(snapAim([0, 0.01, 1]), { kind: "angle", around: 0, up: 90 });
  assert.deepEqual(snapAim([-0.01, 0.01, -1]), { kind: "angle", around: 0, up: -90 });
  // Just below −X: atan2(−0.001, −1) = −179.94° → −180°, kept as 180° (the range is (−180, 180]).
  assert.deepEqual(snapAim([-1, -0.001, 0]), { kind: "angle", around: 180, up: 0 });
  // −172.4° → −165°.
  assert.deepEqual(snapAim(way(-172.4, 0)), { kind: "angle", around: -165, up: 0 });
  assert.equal(snapAim([0, 0, 0]), null);
  assert.equal(snapAim([NaN, 0, 1]), null);
  assert.equal(snapAim([Infinity, 0, 1]), null);
  // A snapped axis is that axis exactly (angleVector is exact at quarter turns).
  const up = snapAim(way(-30, 86))!;
  assert.deepEqual(angleVector(up.around, up.up), [0, 0, 1]);
  const minusY = snapAim(way(-93, 2))!;
  assert.deepEqual(angleVector(minusY.around, minusY.up), [0, -1, 0]);
});

/** The simple model: the multiple of 15° in [−180, 180] nearest `deg`, found by looking at each; a tie to the one further from 0. */
function nearestStep(deg: number): number {
  let best = 0;
  for (let k = -12; k <= 12; k++) {
    const c = 15 * k;
    const d = Math.abs(deg - c), b = Math.abs(deg - best);
    if (d < b || (d === b && Math.abs(c) > Math.abs(best))) best = c;
  }
  return best;
}

/** A small seeded generator (mulberry32), so every run sees the same vectors. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("seeded: 5,000 random ways (seed 5303) snap as the model says, never more than half a step from the way dragged", () => {
  const random = mulberry32(5303);
  for (let n = 0; n < 5000; n++) {
    // Any length, any way; every fifth one close to an axis or a midpoint, where a mistake would show.
    const near = n % 5 === 0;
    const around = near ? 15 * Math.round(random() * 24 - 12) + (random() < 0.5 ? 7.5 : 0) + (random() - 0.5) * 1e-6 : random() * 360 - 180;
    const up = near ? 15 * Math.round(random() * 12 - 6) + (random() - 0.5) * 1e-6 : random() * 180 - 90;
    const size = 10 ** (random() * 12 - 6);
    const v = way(around, Math.max(-90, Math.min(90, up))).map((x) => x * size);
    const got = snapAim(v)!;
    // The model, from the vector's own angles by Math.
    const level = Math.hypot(v[0], v[1]);
    const trueUp = (Math.atan2(v[2], level) * 180) / Math.PI;
    const trueAround = (Math.atan2(v[1], v[0]) * 180) / Math.PI;
    const wantUp = nearestStep(trueUp);
    let wantAround = Math.abs(wantUp) === 90 ? 0 : nearestStep(trueAround);
    if (wantAround === -180) wantAround = 180;
    assert.deepEqual(got, { kind: "angle", around: wantAround, up: wantUp }, `seed 5303 #${n}: ${v}`);
    assert.ok(Math.abs(got.up - trueUp) <= 7.5 + 1e-9, `#${n} up`);
    if (Math.abs(got.up) !== 90) {
      const off = Math.abs(((got.around - trueAround + 540) % 360) - 180);
      assert.ok(off <= 7.5 + 1e-9, `#${n} around ${got.around} vs ${trueAround}`);
    }
  }
});

test("by hand: one drag arrow a load aimed at an angle, on its first face found now; none for a named way, a pressure, or no face found", () => {
  // The L-shaped face of aim.test.ts in z = 1, face 0: the triangle centroid nearest its area centroid is (2/3, 2/3, 1).
  const top: DisplayMesh = {
    positions: [0, 0, 1, 2, 0, 1, 2, 1, 1, 0, 1, 1, 1, 1, 1, 1, 2, 1, 0, 2, 1],
    normals: [],
    indices: [0, 1, 2, 0, 2, 3, 3, 4, 5, 3, 5, 6],
    triangle_faces: [0, 0, 0, 0],
    edge_lines: [],
    edge_line_edges: [],
  };
  const ref = (id: string) => ({ ref: { kind: "face", id: id as StableId } as FaceReference, label: id });
  const found = new Map<string, FaceFound>([["f:top", { status: "found", face: 0 }], ["f:gone", { status: "gone", why: "the edit took it away" }]]);
  const now = { mesh: top, found };
  const load = (id: string, direction: Load["direction"], faces: string[], unit: LoadUnit = "N"): Load => ({ id, faces: faces.map(ref), amount: 1, unit, direction });
  const arrows = aimArrows(
    [
      load("a", { kind: "angle", around: 90, up: 0 }, ["f:gone", "f:top"]), // the first face lost: stands on the next
      load("b", "down", ["f:top"]),
      load("c", { kind: "face", face: ref("f:top"), reversed: false }, ["f:top"]),
      load("d", { kind: "angle", around: 0, up: 0 }, ["f:top"], "kPa"),
      load("e", { kind: "angle", around: 0, up: 0 }, ["f:gone"]),
      load("f", { kind: "angle", around: 0, up: 0 }, []),
    ],
    now,
  );
  assert.equal(arrows.length, 1);
  assert.equal(arrows[0].id, "a");
  arrows[0].foot.forEach((x, k) => assert.ok(Math.abs(x - [2 / 3, 2 / 3, 1][k]) < 1e-12, `foot ${arrows[0].foot}`));
  // 90° round, level: +Y exactly.
  assert.deepEqual([...arrows[0].direction], [0, 1, 0]);
});

test("the drag words: what to do first with no face, the step otherwise; no word names a change of shape (Ben's patent rule)", () => {
  assert.equal(dragWords({ faces: [] }), "Pick its faces, then drag its arrow on the part to aim it.");
  const one = { faces: [{ ref: { kind: "face", id: "f" as StableId } as FaceReference, label: "Top face" }] };
  assert.equal(dragWords(one), "Or drag its arrow on the part: it turns in 15° steps and snaps to the axes.");
  for (const w of [dragWords({ faces: [] }), dragWords(one)]) assert.doesNotMatch(w, SUGGESTS, w);
});
