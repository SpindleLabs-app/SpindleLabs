// The Pattern overlap warning, from the test audit of 22 December 2026: mistakes planted in pattern-overlap.ts that no
// test caught. Hand-worked, the touching itself asked of the real kernel.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nodeKernel } from "../../../packages/testing/src/node-kernel.ts";
import { partDocument } from "../src/document.ts";
import { clearCount, overlapChecks, overlapWords, touchingOffsets, turnSpan, type Box3 } from "../src/pattern-overlap.ts";
import { patternRequest, type PatternValues } from "../src/pattern-values.ts";
import { BodyCache, rebuildTimeline } from "../src/rebuild.ts";

const kernel = nodeKernel();
const TOL = 1e-5;

/** The offsets asked and those that touch, for a `w` × `d` × `h` box at the origin repeated by `values`. */
async function found(values: PatternValues, w: number, d: number, h: number) {
  const cache = new BodyCache(kernel);
  try {
    const { handle } = (await rebuildTimeline(partDocument("box", w, d, h), cache, kernel)).bodies["body:feature-1"];
    const box = (await cache.view(handle)).bounds as Box3;
    const { checks } = overlapChecks(values, box, await kernel.call("pattern_motions", patternRequest(values)), TOL);
    const { touching } = await touchingOffsets(checks, TOL, async (m) => (await kernel.call("body_measure", { body: handle }, { body: await cache.moved(handle, [m]) })).distance!.distance);
    return { asked: checks.map((c) => c.offset), touching, box };
  } finally {
    await cache.close();
  }
}

test("hand-worked: over a partial turn the last copy can come round onto the first, and no count clears that", async () => {
  // A 10 mm cube 20 to 30 mm out from the axis spans 2·atan(5/20) = 28.07° round it. Four copies over 350° stand at
  // 0°, 116.67°, 233.33° and 350°: neighbours are 116.67° apart, well clear, but the last is 360 − 350 = 10° short of
  // the first, under 28.07°, so copies 3 steps apart overlap.
  // Plants: only offsets up to half the count asked (right for a full turn alone); the count said without that check.
  const values: PatternValues = { kind: "circular", axis: "Z", centre: [-20, 5, 0], count: 4, angle: 350, join: false };
  const f = await found(values, 10, 10, 10);
  assert.deepEqual(f.asked, [[3]]);
  assert.deepEqual(f.touching, [[3]]);
  const span = turnSpan(f.box, [-20, 5, 0], [0, 0, 1], TOL);
  // Even 2 copies stand at 0° and 350°, 10° apart: no count of copies over 350° is clear.
  assert.equal(clearCount(span, 350), null);
  assert.equal(overlapWords(values, [{ name: "Box 1", touching: f.touching, box: f.box, span, tolerance: TOL }]), "Each copy touches or overlaps the one 3 round the axis. Move the centre further from the body to keep them apart.");
  // The boundary: the gap left must be wider than the span. 330° leaves 30° (clear: 28.07° steps fit floor(330/28.07) =
  // 11 times, so 12 copies); 333° leaves 27° (none).
  assert.equal(clearCount(span, 330), 12);
  assert.equal(clearCount(span, 333), null);
});

test("hand-worked: a grid's second spacing is worked out from the body's length the second way", async () => {
  // A 10 × 30 × 5 box, 20 apart along X (10 clear) and 20 apart along Y (30 long, so 10 of overlap). Diagonal copies
  // are 20 apart along X too, so clear. Along Y it needs more than 30: 30.1 mm, never X's 10.1.
  // Plant: the length along the first direction used for the second.
  const values: PatternValues = { kind: "linear", direction: "X", spacing: 20, count: 2, direction2: "Y", spacing2: 20, count2: 2, join: false };
  const f = await found(values, 10, 30, 5);
  assert.deepEqual(f.touching, [[0, 1]]);
  const say = (touching: readonly (readonly number[])[]) => overlapWords(values, [{ name: "Box 1", touching, box: f.box, tolerance: TOL }]);
  assert.equal(say(f.touching), "Each copy touches or overlaps the next one along Y. A spacing 2 of 30.1 mm or more keeps them apart.");
  assert.equal(say([[1, 1]]), "Copies touch or overlap diagonally across the grid. A spacing of 10.1 mm along X, or 30.1 mm along Y, keeps them apart.");
});

test("hand-worked: the wedge a box spans round a slanted axis (a construction axis), all three of its coordinates used", () => {
  // Axis through the origin along (1, 0, 1)/√2. Seen down it, a point is at y across and (x − z)/√2 out. The box x 20..30,
  // y −5..5, z 0..10 has x − z from 10 to 30, so its nearest edge is 10/√2 = 7.0711 out and 5 to either side:
  // 2·atan(5·√2/10) = 2·atan(1/√2) = arccos(1/3) = 70.5288°.
  // Plant: y used in place of z in the second direction, which no axis along X, Y or Z shows.
  const s = Math.SQRT1_2;
  const span = turnSpan([[20, -5, 0], [30, 5, 10]], [0, 0, 0], [s, 0, s], TOL);
  assert.ok(Math.abs(span - Math.acos(1 / 3)) < 1e-12, `${(span * 180) / Math.PI}°`);
});
