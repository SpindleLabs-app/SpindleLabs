// Build times (Ben, 2026-12-11; src/build-times.ts): the words a time is shown in, how one rebuild's kernel calls
// and the app's own work are put down to each item, and which times are kept from an earlier rebuild. Hand-worked
// cases with the working shown, the 1 s mark at 0.9x and 1.1x, and a seeded random check against a simple model of
// the worker (one call at a time, in the order sent) and the rebuild loop.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { KernelOps, TimedCall } from "@fission/core";
import { BuildTimes, buildTimeWords, builtInWords, isSlow, ItemTiming, SLOW_MS, type ItemMeasure } from "../src/build-times.ts";
import type { FeatureResult, TimelineBuild } from "../src/rebuild.ts";

test("build time words, worked by hand at every change of unit", () => {
  // Below half a millisecond rounds to 0, which reads as nothing: "<1 ms".
  assert.equal(buildTimeWords(0), "<1 ms");
  assert.equal(buildTimeWords(0.49), "<1 ms");
  // 0.5 rounds up to 1; 12.4 to 12; 999.4 to 999 (still milliseconds).
  assert.equal(buildTimeWords(0.5), "1 ms");
  assert.equal(buildTimeWords(12.4), "12 ms");
  assert.equal(buildTimeWords(999.4), "999 ms");
  // 999.5 would round to "1000 ms": from there it is seconds, to one place: 1.0 s; 1449 ms = 1.449 s -> 1.4 s.
  assert.equal(buildTimeWords(999.5), "1.0 s");
  assert.equal(buildTimeWords(1449), "1.4 s");
  // 9949 ms = 9.949 s -> 9.9 s; 9950 would be "10.0 s", so whole seconds from there: 10 s; 59499 -> 59 s.
  assert.equal(buildTimeWords(9949), "9.9 s");
  assert.equal(buildTimeWords(9950), "10 s");
  assert.equal(buildTimeWords(59499), "59 s");
  // 59500 ms rounds to 60 s = 1 min; 125000 ms = 125 s = 2 min 5 s; 3600000 ms = 3600 s = 60 min.
  assert.equal(buildTimeWords(59500), "1 min");
  assert.equal(buildTimeWords(125000), "2 min 5 s");
  assert.equal(buildTimeWords(3600000), "60 min");
  // Nonsense times say nothing rather than something wrong.
  assert.equal(buildTimeWords(Number.NaN), "");
  assert.equal(buildTimeWords(-1), "");
  assert.equal(buildTimeWords(Number.POSITIVE_INFINITY), "");
  assert.equal(builtInWords(12.4), "Built in 12 ms");
});

test("slow is shown as 1.0 s or more: 0.9x of a second is not, 1.1x is", () => {
  assert.equal(isSlow(900), false);
  assert.equal(isSlow(1100), true);
  // At the mark itself: the first time said in seconds is slow, the last said in milliseconds is not.
  assert.equal(isSlow(SLOW_MS), true);
  assert.equal(buildTimeWords(SLOW_MS), "1.0 s");
  assert.equal(isSlow(999.4), false);
  assert.equal(buildTimeWords(999.4), "999 ms");
});

/** A hand-wound clock. */
const clock = () => {
  let t = 0;
  return { now: () => t, set: (to: number) => void (t = to) };
};
const call = (args: unknown[], ms: number, op: keyof KernelOps = "body_build"): TimedCall => ({ op, args, ms });

test("an answer asked ahead counts for its own item, not the item the loop waits on (hand-worked)", () => {
  // Items A and B. B's body was asked ahead (spec b); A's is asked in the loop (spec a), so it waits behind b.
  // Loop on A from t=0: b answered at 30 (30 ms in the kernel), then a at 50 (20 ms), then A's own work to 55.
  // A: kernel 20, own work 55 - 0 - (30 + 20) = 5, so 25. B: kernel 30 (whenever it came); then the loop on B
  // from 55 to 57 finds b built: 2 ms of its own work, so 32.
  const c = clock();
  const timing = new ItemTiming(c.now);
  const a = { a: 1 };
  const b = { b: 1 };
  timing.owns(b, "B");
  timing.enter("A");
  c.set(30);
  timing.heard(call([b], 30));
  c.set(50);
  timing.heard(call([a], 20));
  c.set(55);
  timing.leave();
  timing.enter("B");
  c.set(57);
  timing.leave();
  assert.deepEqual(timing.times().get("A"), { ms: 25, kernel: 20, calls: 1 });
  assert.deepEqual(timing.times().get("B"), { ms: 32, kernel: 30, calls: 1 });
});

test("an owner counts once; calls after the loop count for nobody; a wait longer than the kernel's time is never negative", () => {
  const c = clock();
  const timing = new ItemTiming(c.now);
  const spec = { s: 1 };
  timing.owns(spec, "B");
  timing.enter("A");
  // The same spec asked again (a body freed meanwhile): the second answer is A's own, the owner having been used.
  timing.heard(call([spec], 4));
  timing.heard(call([spec], 6));
  // The kernel says 10 ms on calls answered in a window of 8 (one began before it): own work 0, not -2.
  c.set(8);
  timing.leave();
  timing.heard(call([{ free: 1 }], 3, "body_free"));
  timing.heard(call([7], 2, "body_free")); // a number first: never an owner, nobody's after the loop
  assert.deepEqual(timing.times().get("B"), { ms: 4, kernel: 4, calls: 1 });
  assert.deepEqual(timing.times().get("A"), { ms: 6, kernel: 6, calls: 1 });
  assert.equal(timing.times().size, 2);
});

/** A small xorshift, seeded, so each run is the same. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

/**
 * A model of one rebuild: the worker answers one call at a time, in the order sent, each taking a whole number of
 * milliseconds; an answer reaches the page only while the loop waits (the page is one thread). Each item has calls
 * asked ahead (all sent at 0, before the loop), calls the loop sends for it, and own work before and after its wait.
 * Returns what ItemTiming measured and what each item really took.
 */
function simulate(seed: number, ahead: boolean) {
  const r = rng(seed);
  const int = (n: number) => Math.floor(r() * n);
  const items = Array.from({ length: 1 + int(8) }, (_, i) => ({
    id: `item-${i}`,
    ahead: ahead ? Array.from({ length: int(3) }, () => 1 + int(40)) : [],
    inLoop: Array.from({ length: int(3) }, () => 1 + int(40)),
    before: int(6),
    after: int(6),
  }));
  const c = clock();
  const timing = new ItemTiming(c.now);
  type Sent = { arg: object; ms: number; item: string; done: number };
  const queue: Sent[] = [];
  let kernelFree = 0;
  const send = (item: string, ms: number, at: number, owned: boolean): Sent => {
    const arg = {};
    if (owned) timing.owns(arg, item);
    const done = Math.max(at, kernelFree) + ms;
    kernelFree = done;
    const s = { arg, ms, item, done };
    queue.push(s);
    return s;
  };
  const delivered = new Set<Sent>();
  let t = 0;
  /** The page waits until `last` is answered: every answer due by then is heard in order, each when it comes or at once if it came while the page was busy. */
  const waitFor = (last: Sent) => {
    for (const s of queue) {
      if (delivered.has(s)) continue;
      t = Math.max(t, s.done);
      c.set(t);
      timing.heard(call([s.arg], s.ms));
      delivered.add(s);
      if (s === last) return;
    }
  };
  const own = new Map(items.map((i) => [i.id, [] as Sent[]]));
  for (const i of items) for (const ms of i.ahead) own.get(i.id)!.push(send(i.id, ms, 0, true));
  for (const i of items) {
    c.set(t);
    timing.enter(i.id);
    t += i.before;
    for (const ms of i.inLoop) own.get(i.id)!.push(send(i.id, ms, t, false));
    const mine = own.get(i.id)!;
    if (mine.length > 0) waitFor(mine.reduce((a, b) => (b.done > a.done ? b : a)));
    t += i.after;
    c.set(t);
    timing.leave();
  }
  const truth = new Map(items.map((i) => [i.id, { kernel: [...i.ahead, ...i.inLoop].reduce((a, b) => a + b, 0), work: i.before + i.after, calls: i.ahead.length + i.inLoop.length }]));
  return { measured: timing.times(), truth, wall: t };
}

test("seeded model: each item's kernel time and calls are exactly its own, asked ahead or not (300 seeds)", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const { measured, truth } = simulate(seed, true);
    for (const [id, want] of truth) {
      const got = measured.get(id) as ItemMeasure;
      assert.ok(got, `seed ${seed}: ${id} measured`);
      assert.equal(got.kernel, want.kernel, `seed ${seed}: ${id} kernel`);
      assert.equal(got.calls, want.calls, `seed ${seed}: ${id} calls`);
      // Its own work can only be under-counted (the kernel busy on a later item's call during it), never over.
      assert.ok(got.ms - got.kernel <= want.work + 1e-9, `seed ${seed}: ${id} own work ${got.ms - got.kernel} > ${want.work}`);
      assert.ok(got.ms >= got.kernel, `seed ${seed}: ${id} under its kernel time`);
    }
  }
});

test("seeded model with nothing asked ahead: each item's time is exactly its kernel time plus its own work (300 seeds)", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const { measured, truth, wall } = simulate(seed, false);
    let sum = 0;
    for (const [id, want] of truth) {
      const got = measured.get(id)!;
      assert.equal(got.ms, want.kernel + want.work, `seed ${seed}: ${id}`);
      sum += got.ms;
    }
    // Nothing overlaps then, so the times add up to the whole loop.
    assert.equal(sum, wall, `seed ${seed}: total`);
  }
});

const built = (): FeatureResult => ({ status: "built" }) as FeatureResult;
const buildOf = (results: Record<string, FeatureResult>, bodies: Record<string, number>): Pick<TimelineBuild, "order" | "results" | "bodies"> => ({
  order: Object.keys(results),
  results,
  bodies: Object.fromEntries(Object.entries(bodies).map(([item, handle]) => [`body:${item}`, { feature: item, handle, spec: null }])) as unknown as TimelineBuild["bodies"],
});
const measure = (ms: number, calls: number): ItemMeasure => ({ ms, kernel: calls > 0 ? ms : 0, calls });

test("an item taken unchanged from the cache keeps its last real time; a rebuilt one takes the new; unbuilt ones have none", () => {
  const times = new BuildTimes();
  times.record(buildOf({ a: built(), b: built(), s: built() }, { a: 1, b: 2 }), new Map([["a", measure(40, 1)], ["b", measure(300, 2)], ["s", measure(3, 0)]]));
  assert.equal(times.ms("a"), 40);
  assert.equal(times.ms("b"), 300);
  assert.equal(times.ms("s"), 3);
  // Next rebuild: a unchanged (same handle, no call): keeps 40, not 0.2. b rebuilt (a new handle): its new 250.
  // s, a sketch, has no body: its new time always (its own work is done again each time).
  times.record(buildOf({ a: built(), b: built(), s: built() }, { a: 1, b: 5 }), new Map([["a", measure(0.2, 0)], ["b", measure(250, 1)], ["s", measure(2, 0)]]));
  assert.equal(times.ms("a"), 40);
  assert.equal(times.ms("b"), 250);
  assert.equal(times.ms("s"), 2);
  // The same handle but a kernel call made (a boolean answered anew into the same body is not possible, but a call
  // means work was done): the new time. A rolled-back, a suppressed and a timed-out item: none. A gone item: forgotten.
  times.record(
    buildOf({ a: built(), b: { status: "rolled-back" }, c: { status: "suppressed" }, d: { status: "failed", cause: "timed-out", message: "x" } as FeatureResult, e: { status: "failed", cause: "kernel", message: "no" } as FeatureResult }, { a: 1 }),
    new Map([["a", measure(7, 1)], ["d", measure(9000, 1)], ["e", measure(12, 1)]]),
  );
  assert.equal(times.ms("a"), 7);
  assert.equal(times.ms("b"), undefined);
  assert.equal(times.ms("c"), undefined);
  assert.equal(times.ms("d"), undefined);
  assert.equal(times.ms("e"), 12); // a refusal took time too, and says so
  assert.equal(times.ms("s"), undefined);
  // Unchanged but never timed before: its time now, whatever it is.
  const fresh = new BuildTimes();
  fresh.record(buildOf({ a: built() }, { a: 1 }), new Map([["a", measure(0.3, 0)]]));
  assert.equal(fresh.ms("a"), 0.3);
});
