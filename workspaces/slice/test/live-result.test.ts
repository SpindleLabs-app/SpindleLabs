// The live result's timing (live-result.ts): hand-worked cases, then seeded random sequences of changes, cancels,
// clock steps and engine answers checked against a plain model of what must happen.
import { test } from "node:test";
import assert from "node:assert/strict";
import { liveResult, type LiveOutcome } from "../src/live-result.ts";

/** A fake clock: timers fire only when the test moves time on. */
function clock() {
  let now = 0;
  let next = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => now,
    timers: {
      set: (fn: () => void, ms: number) => {
        const id = next++;
        timers.set(id, { at: now + ms, fn });
        return id;
      },
      clear: (h: unknown) => void timers.delete(h as number),
    },
    /** Moves time on by `ms`, firing every timer due, in time order. */
    advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].fn();
      }
      now = end;
    },
    waiting: () => timers.size,
  };
}

/** The engine: every run waits until the test answers it. */
function engine() {
  const runs: { key: string; startedAt: number; answer: (o: LiveOutcome<string>) => void }[] = [];
  return {
    runs,
    run(c: { now(): number }) {
      return (key: string) =>
        new Promise<string>((resolve, reject) => {
          runs.push({ key, startedAt: c.now(), answer: (o) => (o.ok ? resolve(o.value) : reject(o.error)) });
        });
    },
  };
}

const flush = () => new Promise((r) => setImmediate(r));

test("hand-worked: one change slices once after the 400 ms pause, not before, and shows that result", async () => {
  const c = clock();
  const e = engine();
  const shown: [string, LiveOutcome<string>][] = [];
  const live = liveResult({ delayMs: 400, timers: c.timers, run: e.run(c), show: (k, o) => shown.push([k, o]) });
  live.request("walls=3");
  c.advance(399);
  assert.equal(e.runs.length, 0, "399 ms: still waiting");
  c.advance(1);
  assert.equal(e.runs.length, 1, "400 ms: sliced");
  assert.equal(e.runs[0].key, "walls=3");
  assert.equal(live.running(), true);
  e.runs[0].answer({ ok: true, value: "12 layers" });
  await flush();
  assert.deepEqual(shown, [["walls=3", { ok: true, value: "12 layers" }]]);
  assert.equal(live.running(), false);
  assert.equal(live.pending(), false);
});

test("hand-worked: stepping through a list (three changes 100 ms apart) slices once, for the last", async () => {
  const c = clock();
  const e = engine();
  const shown: string[] = [];
  const live = liveResult({ delayMs: 400, timers: c.timers, run: e.run(c), show: (k) => shown.push(k) });
  for (const k of ["infill=10", "infill=15", "infill=20"]) {
    live.request(k);
    c.advance(100);
  }
  c.advance(299);
  assert.equal(e.runs.length, 0, "the pause runs from the last change: 200 + 299 = 499 ms after the first, 299 after the last");
  c.advance(1);
  assert.deepEqual(e.runs.map((r) => r.key), ["infill=20"]);
  e.runs[0].answer({ ok: true, value: "x" });
  await flush();
  assert.deepEqual(shown, ["infill=20"]);
});

test("hand-worked: a change while a slice runs waits for it (never two at once), the old answer is dropped and the new settings are sliced next", async () => {
  const c = clock();
  const e = engine();
  const shown: string[] = [];
  const live = liveResult({ delayMs: 400, timers: c.timers, run: e.run(c), show: (k) => shown.push(k) });
  live.request("A");
  c.advance(400);
  live.request("B");
  c.advance(400); // B's pause is over, but A is still with the engine
  assert.equal(e.runs.length, 1, "B waits for A");
  e.runs[0].answer({ ok: true, value: "for A" });
  await flush();
  assert.deepEqual(shown, [], "A's answer is not for the settings on screen");
  assert.deepEqual(e.runs.map((r) => r.key), ["A", "B"], "B starts the moment A ends");
  e.runs[1].answer({ ok: false, error: new Error("too tall") });
  await flush();
  assert.deepEqual(shown, ["B"], "a refusal is a result too");
});

test("hand-worked: changed and changed back while it slices, the running slice is for the settings on screen and is shown, with no second slice", async () => {
  const c = clock();
  const e = engine();
  const shown: string[] = [];
  const live = liveResult({ delayMs: 400, timers: c.timers, run: e.run(c), show: (k) => shown.push(k) });
  live.request("A");
  c.advance(400);
  live.request("B");
  live.request("A");
  e.runs[0].answer({ ok: true, value: "for A" });
  await flush();
  assert.deepEqual(shown, ["A"]);
  c.advance(1000);
  assert.equal(e.runs.length, 1, "nothing more to slice");
  assert.equal(c.waiting(), 0, "and no timer left behind");
});

test("hand-worked: cancel (Slice pressed, page left) drops what was asked, the slice running ends unshown and nothing follows", async () => {
  const c = clock();
  const e = engine();
  const shown: string[] = [];
  const live = liveResult({ delayMs: 400, timers: c.timers, run: e.run(c), show: (k) => shown.push(k) });
  live.request("A");
  c.advance(100);
  live.cancel();
  c.advance(1000);
  assert.equal(e.runs.length, 0, "cancelled in the pause: never sliced");
  live.request("B");
  c.advance(400);
  live.cancel();
  assert.equal(live.running(), true, "the engine is not stopped for it");
  e.runs[0].answer({ ok: true, value: "b" });
  await flush();
  c.advance(1000);
  assert.deepEqual(shown, []);
  assert.equal(e.runs.length, 1);
  assert.equal(live.pending(), false);
});

test("a run that throws at once is a refusal shown like any other, and the next change still slices", async () => {
  const c = clock();
  const shown: [string, boolean][] = [];
  let n = 0;
  const live = liveResult<string>({
    delayMs: 0,
    timers: c.timers,
    run: (k) => {
      if (n++ === 0) throw new Error("no bodies");
      return Promise.resolve(k);
    },
    show: (k, o) => shown.push([k, o.ok]),
  });
  live.request("A");
  c.advance(0);
  await flush();
  live.request("B");
  c.advance(0);
  await flush();
  assert.deepEqual(shown, [["A", false], ["B", true]]);
});

/** A small seeded generator (mulberry32), so a failure names its seed. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("seeded: 400 random sequences of changes, cancels, clock steps and answers keep every rule of the model", async () => {
  const DELAY = 400;
  for (let seed = 1; seed <= 400; seed++) {
    const r = rng(seed);
    const c = clock();
    const e = engine();
    // The model: the newest settings asked for (null once cancelled or answered), when they were asked, and every request.
    let wanted: string | null = null;
    let lastRequestAt = -Infinity;
    let requests = 0;
    const shows: string[] = [];
    const answered = new Set<number>();
    const live = liveResult({
      delayMs: DELAY,
      timers: c.timers,
      run: (key) => {
        // Rule: a slice starts only for the settings on screen, a full pause after the last change, and never beside another.
        assert.equal(key, wanted, `seed ${seed}: sliced settings no longer on screen`);
        assert.ok(c.now() - lastRequestAt >= DELAY, `seed ${seed}: sliced ${c.now() - lastRequestAt} ms after a change`);
        assert.equal(e.runs.length - answered.size, 0, `seed ${seed}: two slices at once`);
        return e.run(c)(key);
      },
      show: (key) => {
        // Rule: shown only for the settings on screen, once per request.
        assert.equal(key, wanted, `seed ${seed}: showed ${key} while ${wanted} is on screen`);
        shows.push(key);
        wanted = null;
      },
    });
    const steps = 5 + Math.floor(r() * 40);
    for (let s = 0; s < steps; s++) {
      const x = r();
      if (x < 0.4) {
        wanted = "k" + Math.floor(r() * 3);
        lastRequestAt = c.now();
        requests++;
        live.request(wanted);
      } else if (x < 0.47) {
        wanted = null;
        live.cancel();
      } else if (x < 0.75) {
        c.advance(Math.floor(r() * 2 * DELAY));
      } else {
        const open = e.runs.findIndex((_, i) => !answered.has(i));
        if (open >= 0) {
          answered.add(open);
          e.runs[open].answer(r() < 0.8 ? { ok: true, value: "v" } : { ok: false, error: new Error("refused") });
          await flush();
        }
      }
      assert.equal(live.pending(), wanted !== null, `seed ${seed}: pending() disagrees with the model`);
    }
    // Quiet: time passes and the engine answers everything; whatever is on screen gets its result.
    const endWanted = wanted;
    for (let k = 0; k < 10; k++) {
      c.advance(DELAY);
      const open = e.runs.findIndex((_, i) => !answered.has(i));
      if (open >= 0) {
        answered.add(open);
        e.runs[open].answer({ ok: true, value: "v" });
      }
      await flush();
    }
    if (endWanted !== null) assert.equal(shows.at(-1), endWanted, `seed ${seed}: the settings left on screen never got their result`);
    assert.equal(live.pending(), false, `seed ${seed}`);
    assert.equal(live.running(), false, `seed ${seed}`);
    assert.ok(shows.length <= requests, `seed ${seed}: more results than changes`);
    assert.ok(e.runs.length <= requests, `seed ${seed}: more slices than changes`);
  }
});
