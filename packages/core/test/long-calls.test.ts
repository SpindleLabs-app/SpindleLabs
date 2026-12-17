// Long kernel calls (16 Dec 2026, speed on old computers): a call out LONG_CALL_MS makes the views quiet until no long
// call is left; short calls never do. Hand-worked cases on a clock stepped by hand, a seeded random run against a plain
// model, and the kernel client's own calls on a stand-in worker.
// Run with `npm test` (Node's built-in test runner).
import assert from "node:assert/strict";
import { test } from "node:test";
import { LONG_CALL_MS, LongCalls, type LongCallTimers } from "../src/kernel/long-calls.ts";
import { KernelClient } from "../src/kernel/kernel-client.ts";

/** Timers on a clock moved by hand (`to`), each run once when the clock reaches its time, in time order. */
class Clock implements LongCallTimers {
  now = 0;
  private next = 1;
  private due = new Map<number, { at: number; run: () => void }>();
  set(run: () => void, ms: number) {
    const id = this.next++;
    this.due.set(id, { at: this.now + ms, run });
    return id;
  }
  clear(timer: unknown) {
    this.due.delete(timer as number);
  }
  to(t: number) {
    for (;;) {
      const first = [...this.due.entries()].filter(([, d]) => d.at <= t).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!first) break;
      this.due.delete(first[0]);
      this.now = first[1].at;
      first[1].run();
    }
    this.now = t;
  }
}

function heard(long: LongCalls): boolean[] {
  const said: boolean[] = [];
  long.listen((on) => said.push(on));
  return said;
}

test("a call answered before LONG_CALL_MS says nothing; one still out at LONG_CALL_MS makes the views quiet until it is answered", () => {
  assert.equal(LONG_CALL_MS, 300);
  const clock = new Clock();
  const long = new LongCalls(clock);
  const said = heard(long);
  const short = long.start();
  clock.to(299);
  short();
  clock.to(1000);
  assert.deepEqual(said, [], "answered at 299 ms: never long");
  assert.equal(long.on, false);

  const solve = long.start(); // at 1000
  clock.to(1299);
  assert.deepEqual(said, [], "299 ms out: not yet");
  clock.to(1300);
  assert.deepEqual(said, [true], "300 ms out: long");
  assert.equal(long.on, true);
  clock.to(50_000);
  assert.deepEqual(said, [true], "still the one true while it works");
  solve();
  assert.deepEqual(said, [true, false]);
  solve(); // answered twice (a failure after a stop): nothing more
  assert.deepEqual(said, [true, false]);
  assert.equal(long.on, false);
});

test("two long calls overlapping: true once at the first, false once after the last; a short one meanwhile changes nothing", () => {
  const clock = new Clock();
  const long = new LongCalls(clock);
  const said = heard(long);
  const a = long.start(); // 0, long at 300
  clock.to(100);
  const b = long.start(); // 100, long at 400
  clock.to(350);
  assert.deepEqual(said, [true]);
  const c = long.start(); // 350, answered at 500: short
  clock.to(450);
  a();
  assert.deepEqual(said, [true], "b is still long");
  clock.to(500);
  c();
  b();
  assert.deepEqual(said, [true, false]);
  // A listener that stopped listening hears nothing more.
  const more: boolean[] = [];
  const stop = long.listen((on) => more.push(on));
  stop();
  const d = long.start();
  clock.to(2000);
  d();
  assert.deepEqual(more, []);
  assert.deepEqual(said, [true, false, true, false]);
});

test("seeded random calls agree with a plain model: long while any call sent at least 300 ms ago is not answered", () => {
  for (let seed = 1; seed <= 200; seed++) {
    let s = seed;
    const rand = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 2 ** 32);
    const clock = new Clock();
    const long = new LongCalls(clock);
    const said = heard(long);
    const calls: { sent: number; answered: number | null; end: () => void }[] = [];
    const model = (t: number) => calls.some((c) => c.answered === null && t - c.sent >= LONG_CALL_MS);
    const expected: boolean[] = [];
    let was = false;
    const check = (t: number, why: string) => {
      const now = model(t);
      if (now !== was) expected.push(now), (was = now);
      assert.deepEqual(said, expected, `seed ${seed}: ${why} at ${t}`);
      assert.equal(long.on, now, `seed ${seed}: on at ${t}`);
    };
    let t = 0;
    for (let step = 0; step < 60; step++) {
      const r = rand();
      if (r < 0.4) {
        calls.push({ sent: t, answered: null, end: long.start() });
      } else if (r < 0.7) {
        const open = calls.filter((c) => c.answered === null);
        if (open.length) {
          const c = open[Math.floor(rand() * open.length)];
          c.answered = t;
          c.end();
          if (rand() < 0.2) c.end(); // answered twice does nothing
        }
      } else {
        // Step the clock one ms at a time near the 300 ms marks would be slow: step to each due mark in turn.
        const target = t + Math.floor(rand() * 700);
        const marks = [...new Set(calls.map((c) => c.sent + LONG_CALL_MS))].filter((m) => m > t && m <= target).sort((a, b) => a - b);
        for (const m of marks) {
          clock.to(m - 1);
          check(m - 1, "just before a mark");
          clock.to(m);
          check(m, "at a mark");
        }
        clock.to(target);
        t = target;
      }
      check(t, "after a step");
    }
  }
});

/** A stand-in for the browser's Worker (as early-test.test.ts's): records what is posted, answers by hand. */
class FakeWorker {
  static last: FakeWorker;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { message?: string; preventDefault(): void }) => void) | null = null;
  posted: { id: number; op: string; args: unknown[] }[] = [];
  constructor() {
    FakeWorker.last = this;
  }
  terminate() {}
  postMessage(m: { id: number; op: string; args: unknown[] }) {
    this.posted.push(m);
  }
  answer(id: number, value: unknown) {
    this.onmessage?.({ data: { id, ok: true, value } });
  }
  refuse(id: number) {
    this.onmessage?.({ data: { id, ok: false, error: { kind: "invalid-input", inputs: [], message: "no" } } });
  }
}

async function withFake(fn: (client: KernelClient) => Promise<void>) {
  const real = (globalThis as { Worker?: unknown }).Worker;
  (globalThis as { Worker?: unknown }).Worker = FakeWorker;
  try {
    await fn(new KernelClient());
  } finally {
    (globalThis as { Worker?: unknown }).Worker = real;
  }
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

test("the kernel client: a call out past LONG_CALL_MS is heard by onLong, its answer and its refusal pass on unchanged", () =>
  withFake(async (client) => {
    const w = FakeWorker.last;
    const said: boolean[] = [];
    client.onLong((on) => said.push(on));
    // Answered at once: never long, and the answer is the kernel's.
    const quick = client.call("kernel_version");
    w.answer(w.posted.at(-1)!.id, "0.33.110");
    assert.equal(await quick, "0.33.110");
    await wait(LONG_CALL_MS + 50);
    assert.deepEqual(said, []);
    // Out a while: long until answered.
    const slow = client.call("kernel_version");
    await wait(LONG_CALL_MS + 50);
    assert.deepEqual(said, [true]);
    w.answer(w.posted.at(-1)!.id, "0.33.111");
    assert.equal(await slow, "0.33.111");
    assert.deepEqual(said, [true, false]);
    // Refused after a while: still rejects as the kernel said, and the views are loud again.
    const refused = client.call("kernel_version");
    await wait(LONG_CALL_MS + 50);
    w.refuse(w.posted.at(-1)!.id);
    await assert.rejects(refused, /no/);
    assert.deepEqual(said, [true, false, true, false]);
  }));
