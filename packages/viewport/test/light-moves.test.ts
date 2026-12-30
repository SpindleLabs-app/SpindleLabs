// Lighter frames while a slow computer moves the view (light-moves.ts): a pretend computer whose frame takes
// `fixed + pixels × share²` ms, rounded up to its screen's next frame, moved and stopped by hand-worked cases and a seeded walk.
import { test } from "node:test";
import assert from "node:assert/strict";
import { AGAIN_MS, AIM_MS, HELPED, LightMoves, NO_HELP_MS, SLOW_MS, STILL_MS, TIMED_FRAMES, fewest } from "../src/light-moves.ts";

class Computer {
  now = 1000;
  share = 1;
  readonly moves = new LightMoves();
  fixed: number;
  pixels: number;
  screen: number;
  ratio: number;
  constructor(fixed: number, pixels: number, screen = 0.001, ratio = 1) {
    [this.fixed, this.pixels, this.screen, this.ratio] = [fixed, pixels, screen, ratio];
  }
  /** `n` frames, moving or still; the share each was drawn with. */
  frames(n: number, moving: boolean): number[] {
    return Array.from({ length: n }, () => {
      this.share = this.moves.frame(this.now, moving, this.ratio);
      this.now += Math.max(1, Math.ceil((this.fixed + this.pixels * this.share ** 2) / this.screen - 1e-9)) * this.screen;
      return this.share;
    });
  }
}
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-3, `${a} is ${b}`);

test("a computer that keeps up is never changed, just under the slow line for good, and just over it is", () => {
  assert.ok(new Computer(0, 1000 / 60).frames(500, true).every((s) => s === 1));
  assert.ok(new Computer(0, 0.9 * SLOW_MS).frames(500, true).every((s) => s === 1)); // 21.6 ms
  assert.ok(new Computer(0, 1.1 * SLOW_MS).frames(500, true).some((s) => s < 1)); // 26.4 ms
});

test("a slow one: 7 frames timed whole, then fewer pixels, whole again 100 ms after it stops, and fewer from the next move's first frame", () => {
  // 40 ms a frame, all of it pixels: 16.67 ms needs 16.67 / 40 = 0.4167 of them, a share of sqrt(0.4167) = 0.6455 each way.
  const c = new Computer(0, 40);
  const shares = c.frames(20, true);
  // The first frame has none before it to be timed against, so the 7th time is known at the 8th frame.
  assert.deepEqual(shares.slice(0, TIMED_FRAMES), Array(TIMED_FRAMES).fill(1));
  for (const s of shares.slice(TIMED_FRAMES)) near(s, 0.6455);
  // Frames now 16.67 ms: the last move was a frame before the first still one, so still frames 1 to 5 come 16.67 to 83.3 ms
  // after it, the 6th at 100.0 (not under STILL_MS or just under it by rounding), the 7th at 116.7.
  const after = c.frames(8, false);
  for (const s of after.slice(0, 5)) near(s, 0.6455);
  assert.deepEqual(after.slice(6), [1, 1]);
  near(c.frames(1, true)[0], 0.6455);
});

test("never fewer than the least: 0.6 of a plain screen's pixels, 0.4 where there are several to each", () => {
  assert.equal(fewest(1), 0.6);
  assert.ok(Math.abs(fewest(1.25) - 0.48) < 1e-12); // 0.6 / 1.25
  assert.equal(fewest(2), 0.4); // 0.3, held at 0.4
  assert.equal(fewest(0.5), 0.9); // 1.2: zoomed far out there are few enough already
  assert.equal(new Computer(0, 300).frames(100, true).at(-1), 0.6);
  assert.equal(new Computer(0, 300, 0.001, 2).frames(100, true).at(-1), 0.4);
});

test("fewer pixels that don't help go: a screen of 30 a second is whole again after 7 more frames, for ten minutes", () => {
  const c = new Computer(0, 5, 1000 / 30);
  const shares = c.frames(400, true);
  // sqrt(16.67 / 33.33) = 0.7071, from the 8th frame; its own times: the 7th is known at the 15th.
  for (const s of shares.slice(7, 14)) near(s, 0.7071);
  assert.ok(shares.slice(14).every((s) => s === 1));
  const start = c.now;
  while (c.now < start + NO_HELP_MS - 400 * 34) assert.equal(c.frames(1, true)[0], 1);
  assert.ok(c.frames(600, true).some((s) => s < 1), "tried again after that");
});

test("helped means under 0.85 of the time: 0.9 of the line keeps fewer, 1.1 of it goes back", () => {
  // At 50 ms the share is 0.6 (sqrt(1/3) = 0.577, held), so 0.64 of the pixels' time is saved: pixels = saved / 0.64.
  const after = (times: number) => {
    const saved = 50 * (1 - times);
    return new Computer(50 - saved / 0.64, saved / 0.64).frames(60, true).at(-1);
  };
  assert.equal(after(0.9 * HELPED), 0.6); // 38.25 ms
  assert.equal(after(1.1 * HELPED), 1); // 46.75 ms
});

test("one slow frame, or the page away for a while, changes nothing", () => {
  const c = new Computer(0, 16);
  for (let i = 0; i < 50; i++) {
    c.frames(6, true);
    c.now += i % 2 ? 300 : 5000;
  }
  assert.equal(c.share, 1);
});

test("a computer only busy for a while: whole again from the first move after a minute, not in the middle of one", () => {
  const c = new Computer(0, 40);
  c.frames(20, true);
  c.pixels = 10; // no longer busy
  const until = c.now + AGAIN_MS;
  while (c.now < until) assert.ok(c.frames(1, true)[0] < 1);
  c.frames(60, false);
  assert.ok(c.frames(200, true).every((s) => s === 1));
});

test("another pixel ratio starts again", () => {
  const c = new Computer(0, 40);
  c.frames(20, true);
  c.ratio = 2;
  assert.equal(c.frames(1, true)[0], 1);
});

test("seeded walks: still for 100 ms is always whole, a share is never outside its bounds, a fast computer always whole", () => {
  let seed = 1230;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let run = 0; run < 200; run++) {
    const [fixed, pixels, ratio] = [random() * 30, random() * 80, [1, 1.25, 1.5, 2, 3][Math.floor(random() * 5)]];
    const c = new Computer(fixed, pixels, random() < 0.5 ? 1000 / 60 : 0.001, ratio);
    const fast = Math.ceil((fixed + pixels) / c.screen - 1e-9) * c.screen <= SLOW_MS;
    let moved = -Infinity;
    for (let i = 0; i < 300; i++) {
      const moving = Math.floor(i / 40) % 2 === 0 || random() < 0.1;
      const at = c.now;
      const [s] = c.frames(1, moving);
      if (moving) moved = at;
      assert.ok(s === 1 || (s >= fewest(ratio) && s < 1), `run ${run}: ${s}`);
      if (at - moved >= STILL_MS || fast) assert.equal(s, 1, `run ${run} frame ${i}`);
    }
  }
  assert.ok(AIM_MS < SLOW_MS);
});
