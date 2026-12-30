// Lighter frames while a slow computer moves the view (light-moves.ts): a pretend computer whose frame takes
// `fixed + pixels × share²` ms, rounded up to its screen's next frame, moved and stopped by hand-worked cases and a seeded walk.
import { test } from "node:test";
import assert from "node:assert/strict";
import { AGAIN_MS, HELPED, LONGEST_MS, LightMoves, SLOW_MS, STILL_MS, TIMED_FRAMES, WAIT_TIMES, lightShare } from "../src/light-moves.ts";

type Doing = "turn" | "drag" | "busy" | "still";
class Computer {
  now = 1000;
  readonly moves = new LightMoves();
  fixed: number;
  pixels: number;
  screen: number;
  ratio: number;
  constructor(fixed: number, pixels: number, screen = 0.001, ratio = 1) {
    [this.fixed, this.pixels, this.screen, this.ratio] = [fixed, pixels, screen, ratio];
  }
  /** `n` page frames; the share each was drawn with. */
  frames(n: number, doing: Doing): number[] {
    return Array.from({ length: n }, () => {
      const share = this.moves.frame({ time: this.now, turned: doing === "turn" || doing === "busy", dragged: doing === "drag", busy: doing === "busy", ratio: this.ratio });
      this.now += Math.max(1, Math.ceil((this.fixed + this.pixels * share ** 2) / this.screen - 1e-9)) * this.screen;
      return share;
    });
  }
}
const all = (shares: number[], s: number) => shares.every((x) => x === s);

test("a computer that keeps up is never changed; the slow line at 0.9 and 1.1 of it", () => {
  for (const screen of [1000 / 60, 1000 / 144]) assert.ok(all(new Computer(1, 5, screen).frames(500, "turn"), 1));
  assert.ok(all(new Computer(0, 0.9 * SLOW_MS).frames(500, "turn"), 1)); // 18.9 ms
  assert.equal(new Computer(0, 1.1 * SLOW_MS).frames(60, "turn").at(-1), 0.6); // 23.1 ms
});

test("a slow one: 7 frames timed whole, then light ones, whole again 150 ms after it stops, light from the next move's first frame", () => {
  const c = new Computer(0, 40); // 40 ms whole, 40 × 0.36 = 14.4 ms light
  const shares = c.frames(30, "turn");
  // The move's first frame isn't timed; frames 2 to 8 are, and the 8th's time is known at the 9th.
  assert.deepEqual(shares, [...Array(TIMED_FRAMES + 1).fill(1), ...Array(30 - TIMED_FRAMES - 1).fill(0.6)]);
  // Still frames come 14.4, 28.8 ... ms after the last move: the 10th at 144, the 11th at 158.4.
  assert.deepEqual(c.frames(12, "still"), [...Array(10).fill(0.6), 1, 1]);
  assert.equal(c.frames(1, "turn")[0], 0.6);
});

test("a light frame's pixels: 0.6 of a plain screen's each way, never under 0.4 where there are several to each", () => {
  assert.equal(lightShare(1), 0.6);
  assert.ok(Math.abs(lightShare(1.25) - 0.48) < 1e-12); // 0.6 / 1.25
  assert.equal(lightShare(2), 0.4); // 0.3, held at 0.4
  assert.equal(lightShare(0.5), 0.9); // 1.2, held under the whole
});

test("a screen's own frames hide nothing: 5 ms and 26 of pixels show at 33 ms whole, and at 17 light", () => {
  assert.equal(new Computer(5, 26, 1000 / 60).frames(60, "turn").at(-1), 0.6); // 5 + 26 × 0.36 = 14.4 ms
});

test("fewer pixels that don't help go: a screen of 30 a second is whole again after 8 frames, tried 3 s on, then 15, 75 ... ten minutes at most", () => {
  const c = new Computer(0, 5, 1000 / 30);
  const tries: number[] = [];
  let before = 1;
  while (c.now < 3_000_000) {
    const at = c.now;
    const [s] = c.frames(1, "turn");
    if (s < 1 && before === 1) tries.push(at);
    before = s;
  }
  assert.deepEqual(c.frames(1, "turn"), [1]);
  // Each wait is WAIT_TIMES the one before (3, 15, 75, 375 s), then LONGEST_MS; a try and the timing before it take under a second.
  const waits = tries.slice(1).map((t, i) => t - tries[i]);
  for (const [i, wait] of [3000, 15_000, 75_000, 375_000, 600_000, 600_000].entries()) assert.ok(waits[i] >= wait && waits[i] < wait + 1000, `wait ${i}: ${waits[i]}`);
  assert.deepEqual([AGAIN_MS, WAIT_TIMES, LONGEST_MS], [3000, 5, 600_000]);
});

test("helped means at most 0.85 of the time: 0.9 of the line keeps light frames, 1.1 of it goes back", () => {
  // 50 ms whole; light saves 0.64 of the pixels' share of it.
  const after = (times: number) => {
    const pixels = (50 * (1 - times)) / 0.64;
    return new Computer(50 - pixels, pixels).frames(30, "turn").at(-1);
  };
  assert.equal(after(0.9 * HELPED), 0.6); // 38.25 ms
  assert.equal(after(1.1 * HELPED), 1); // 46.75 ms
});

test("a fast computer busy for a moment as the view turns, which ends while light frames are timed: whole again at the first move 3 s on", () => {
  const c = new Computer(40, 5);
  c.frames(10, "turn");
  c.fixed = 1; // done: 46 ms was the page, not the pixels, but it looks as if they helped
  c.frames(20, "turn");
  assert.equal(c.frames(1, "turn")[0], 0.6);
  c.frames(Math.ceil((AGAIN_MS + 200) / 6), "still");
  assert.ok(all(c.frames(500, "turn"), 1));
});

test("a slow computer is asked again too, and stays light: a few whole frames 3 s on, and longer apart each time", () => {
  const c = new Computer(0, 40);
  let whole = 0;
  while (c.now < 120_000) {
    whole += c.frames(40, "turn").filter((s) => s === 1).length;
    c.frames(20, "still");
  }
  // At the start and about 3, 18 and 93 s on: 8 or 9 whole frames each.
  assert.ok(whole >= 4 * 8 && whole <= 4 * 9, `${whole}`);
});

test("what the page is busy with isn't timed: a rebuild's or a drag's slow frames change nothing, but a drag is light where turning is", () => {
  const c = new Computer(0, 200);
  assert.ok(all(c.frames(50, "drag"), 1));
  assert.ok(all(c.frames(50, "busy"), 1));
  c.pixels = 40;
  c.frames(30, "turn");
  assert.ok(all(c.frames(50, "drag"), 0.6));
});

test("one slow frame in seven, or the page away for a while, changes nothing", () => {
  const c = new Computer(0, 16);
  for (let i = 0; i < 50; i++) {
    assert.ok(all(c.frames(7, "turn"), 1));
    c.now += i % 2 ? 100 : 5000;
  }
});

test("panes share it: two of them drawn in each page frame are one time, and the still one is light with the other", () => {
  const moves = new LightMoves();
  let now = 0;
  let last: number[] = [];
  for (let i = 0; i < 40; i++) {
    last = [false, true].map((turned) => moves.frame({ time: now, turned, ratio: 1 }));
    now += 2 * 18 * last[1] ** 2; // 18 ms each, 36 together: neither is slow alone
  }
  assert.deepEqual(last, [0.6, 0.6]);
});

test("another pixel ratio starts again", () => {
  const c = new Computer(0, 40);
  c.frames(20, "turn");
  c.ratio = 2;
  assert.equal(c.frames(1, "turn")[0], 1);
  assert.equal(c.frames(20, "turn").at(-1), 0.4);
});

test("seeded walks: still for 150 ms is always whole, a share is only ever 1 or the light one, a fast computer always whole", () => {
  let seed = 1230;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  let light = 0;
  for (let run = 0; run < 300; run++) {
    const [fixed, pixels, ratio] = [random() * 30, random() * 80, [1, 1.25, 1.5, 2, 3][Math.floor(random() * 5)]];
    const c = new Computer(fixed, pixels, random() < 0.5 ? 1000 / 60 : 0.001, ratio);
    const fast = Math.ceil((fixed + pixels) / c.screen - 1e-9) * c.screen <= SLOW_MS;
    let moved = -Infinity;
    for (let i = 0; i < 300; i++) {
      const doing = Math.floor(i / 40) % 2 === 0 || random() < 0.1 ? (["turn", "turn", "turn", "drag", "busy"] as const)[Math.floor(random() * 5)] : "still";
      if (doing !== "still") moved = c.now;
      const whole = c.now - moved >= STILL_MS || fast;
      const [s] = c.frames(1, doing);
      assert.ok(s === 1 || (!whole && s === lightShare(ratio)), `run ${run} frame ${i}: ${s}`);
      if (s < 1) light++;
    }
  }
  assert.ok(light > 5000, `${light} light frames seen`);
});
