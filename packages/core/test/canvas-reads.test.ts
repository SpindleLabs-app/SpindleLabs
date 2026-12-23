import { test } from "node:test";
import assert from "node:assert/strict";
import { canvasReads, PATTERN_SIDE, type PatternCanvas } from "../src/canvas-reads.ts";

/** A canvas that keeps what is drawn; `back` changes what is read. */
function canvas(back: (d: number[]) => ArrayLike<number> = (d) => d): PatternCanvas {
  const px = new Array<number>(PATTERN_SIDE * PATTERN_SIDE * 4).fill(0);
  return {
    fillStyle: "",
    fillRect(x, y) {
      const c = String(this.fillStyle).match(/\d+/g)!.map(Number);
      px.splice((y * PATTERN_SIDE + x) * 4, 4, ...c, 255);
    },
    getImageData: () => ({ data: back([...px]) }),
  };
}

test("a canvas that gives back what was drawn reads; noise, one blank answer, one pixel out by 1 and a refusal do not", () => {
  assert.equal(canvasReads(canvas()), true);
  assert.equal(canvasReads(canvas((d) => d.map((_, i) => (i * 97) % 256))), false);
  assert.equal(canvasReads(canvas((d) => d.map(() => 255))), false);
  assert.equal(canvasReads(canvas((d) => d.map((v, i) => (i === 252 ? v - 1 : v)))), false);
  assert.equal(canvasReads(canvas(() => { throw new Error("SecurityError"); })), false);
});
