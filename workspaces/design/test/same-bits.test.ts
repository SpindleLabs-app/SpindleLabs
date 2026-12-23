// same-bits.ts: sine and cosine from + − × ÷ alone. Expected values by hand from geometry, to more digits than a number
// holds: sin 30° = 1/2, cos 45° = √2/2, cos 30° = √3/2, sin 18° = (√5 − 1)/4.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lengthOf, sinCos } from "../src/same-bits.ts";

const LAST = 2 ** -52;

test("known angles", () => {
  assert.deepEqual(sinCos(0), [0, 1]);
  const deg = (d: number) => sinCos((d * Math.PI) / 180);
  for (const [got, want] of [
    [deg(30)[0], 0.5],
    [deg(45)[1], Math.SQRT1_2],
    [deg(45)[0], Math.SQRT1_2],
    [deg(150)[1], -Math.sqrt(3) / 2],
    [deg(18)[0], (Math.sqrt(5) - 1) / 4],
    [deg(-162)[0], -(Math.sqrt(5) - 1) / 4],
    [deg(270)[0], -1],
  ] as const)
    assert.ok(Math.abs(got - want) <= LAST, `${got} for ${want}`);
  // The number nearest π/2 is 6.123233995736766e-17 short of it, so that is its cosine; as near π, twice that is its sine.
  assert.equal(sinCos(Math.PI / 2)[1], 6.123233995736766e-17);
  assert.equal(sinCos(Math.PI)[0], 1.2246467991473532e-16);
});

test("within a last digit of Math's own over 20,000 angles, small, large and near the quarter turns; sine odd, cosine even", () => {
  let seed = 7;
  const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  for (let i = 0; i < 20000; i++) {
    const a = i % 3 === 0 ? (random() - 0.5) * 2e3 : i % 3 === 1 ? Math.round(random() * 40 - 20) * (Math.PI / 2) + (random() - 0.5) * 1e-6 : (random() - 0.5) * 7;
    const [s, c] = sinCos(a);
    for (const [got, want] of [[s, Math.sin(a)], [c, Math.cos(a)]]) assert.ok(Math.abs(got! - want!) <= 1.5 * LAST * Math.max(Math.abs(want!), 2 ** -40), `${a}: ${got} for ${want}`);
    assert.deepEqual(sinCos(-a), [-s, c]);
  }
});

test("a length is the root of the squares' sum: 3, 4, 12 is 13", () => {
  assert.equal(lengthOf(3, 4, 12), 13);
  assert.equal(lengthOf(-3, 4), 5);
});

test("what goes to the kernel for a turned body's sketch and several joined profiles is worked out without Math's own", () => {
  const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
  assert.doesNotMatch(src("same-bits.ts").replace(/\/\/.*/g, ""), /Math\.(sin|cos|tan|atan2?|hypot|pow|exp)\b/);
  assert.doesNotMatch(src("face-sketch.ts"), /Math\.(sin|cos|tan|atan2?|hypot)\(/);
  const merge = src("extrude-merge.ts");
  assert.doesNotMatch(merge.slice(merge.indexOf("function joinArcs"), merge.indexOf("function mergedOutline") > 0 ? merge.indexOf("function mergedOutline") : merge.indexOf("const left = ")), /Math\.(sin|cos|tan|atan2?|hypot)\(/);
});
