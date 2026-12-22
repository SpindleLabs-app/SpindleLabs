// Unit tests for the main-thread kernel client helpers.
// Run with `npm test` (Node's built-in test runner).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { BodySpec } from "../src/kernel/kernel-types.ts";
import { isTrap, KERNEL_NOT_DOWNLOADED, KERNEL_RESTARTED, KERNEL_SLICE_STOPPED, KERNEL_BOOLEAN_STOPPED, KERNEL_STOPPED_FOR_ANOTHER, KERNEL_TOOK_TOO_LONG, KernelClient, KernelError, SHELL_INSIDE, UNKNOWN_BODY_WORDS, kernelFailure, latestOnly, type KernelResponse, progressPoster, PROGRESS_EVERY_MS } from "../src/kernel/kernel-client.ts";

/** A promise we resolve by hand, to force replies out of order. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

test("latestOnly marks only the most recent call as current, even when replies arrive out of order", async () => {
  const replies = [deferred<string>(), deferred<string>(), deferred<string>()];
  let call = 0;
  const wrapped = latestOnly(() => replies[call++].promise);

  const first = wrapped();
  const second = wrapped();
  const third = wrapped();
  // Answer the newest first, then the older ones late.
  replies[2].resolve("third");
  replies[0].resolve("first");
  replies[1].resolve("second");

  assert.deepEqual(await third, { current: true, value: "third" });
  assert.deepEqual(await first, { current: false, value: "first" });
  assert.deepEqual(await second, { current: false, value: "second" });
});

test("latestOnly with a single call is current", async () => {
  const wrapped = latestOnly(async (x: number) => x * 2);
  assert.deepEqual(await wrapped(21), { current: true, value: 42 });
});

test("latestOnly passes errors through", async () => {
  const wrapped = latestOnly(async () => {
    throw new Error("width must be positive");
  });
  await assert.rejects(wrapped(), /width must be positive/);
});

test("kernelFailure keeps the kernel's kind, inputs and message", () => {
  // What the WASM kernel throws: an Error with kind and inputs beside the message.
  const thrown = Object.assign(new Error("width must be between 0.001 and 1000000 mm, got -1"), {
    kind: "invalid-input",
    inputs: [{ input: "param", name: "width" }],
  });
  const failure = kernelFailure(thrown);
  assert.deepEqual(failure, { kind: "invalid-input", inputs: [{ input: "param", name: "width" }], message: "width must be between 0.001 and 1000000 mm, got -1" });
  // Rebuilt on the main thread it is still an Error with the same message,
  // so code that shows e.message keeps working.
  const e = new KernelError(failure);
  assert.ok(e instanceof Error);
  assert.equal(e.message, failure.message);
  assert.equal(e.kind, "invalid-input");
  assert.deepEqual(e.inputs, failure.inputs);
  // Printed as any Error was, which tests matching /^Error: …/ rely on.
  assert.equal(String(e), "Error: width must be between 0.001 and 1000000 mm, got -1");
});

test("a thin result keeps its kind and the places it is too thin", () => {
  // What the kernel throws since step 36c3 when a boolean's result would have a wall, gap or
  // step thinner than 0.001 mm or an edge shorter: kind "thin-result" and `thin`, each an
  // edge (its two ends) or a gap (the nearest points of its two sides), in world mm.
  const message = "it would leave a gap or sliver thinner than 1 µm: an edge 5e-4 mm long, from [0, 0, 0] to [0.0005, 0, 0]";
  const thin = [
    { at: "edge", from: [0, 0, 0], to: [0.0005, 0, 0] },
    { at: "gap", from: [2, 2, 0.0009], to: [2, 2, 0] },
  ];
  const failure = kernelFailure(Object.assign(new Error(message), { kind: "thin-result", inputs: [], thin }));
  assert.deepEqual(failure, { kind: "thin-result", inputs: [], message, thin });
  const e = new KernelError(failure);
  assert.equal(e.kind, "thin-result");
  assert.deepEqual(e.thin, thin);
  assert.deepEqual(e.touches, []);
  // A place that isn't one (a point of two numbers, a word, an `at` that is a corner or
  // unknown, a number that isn't finite) is left out; the rest are kept.
  const odd = [{ at: "gap", from: [1, 1], to: [1, 1, 1] }, "gap", { at: "corner", from: [0, 0, 0], to: [0, 0, 1] }, { at: "edge", from: [0, NaN, 0], to: [0, 0, 1] }, { at: "gap", from: [3, 4, 5], to: [3, 4, 5.0005] }];
  assert.deepEqual(kernelFailure(Object.assign(new Error(message), { kind: "thin-result", inputs: [], thin: odd })).thin, [{ at: "gap", from: [3, 4, 5], to: [3, 4, 5.0005] }]);
  // No list at all: the kind stands with no places.
  assert.deepEqual(kernelFailure(Object.assign(new Error(message), { kind: "thin-result", inputs: [] })).thin, []);
  // Every other kind carries no thin places, even if the error had some (a non-manifold
  // result keeps only its touches).
  const other = kernelFailure(Object.assign(new Error("x"), { kind: "non-manifold-result", inputs: [], thin }));
  assert.equal(other.thin, undefined);
  assert.deepEqual(new KernelError(other).thin, []);
});

test("a non-manifold result keeps its kind and the places it touches", () => {
  // What the kernel throws since step 36b when a boolean's result would touch itself: kind
  // "non-manifold-result" and `touches`, each an edge (from, to) or a corner, in world mm.
  const message = "the parts only touch along a line; overlap the parts or move them apart by at least 0.001 mm";
  const touches = [
    { at: "edge", from: [1, 1, 0.5], to: [1, 1, 1] },
    { at: "corner", point: [0, 0, 2] },
  ];
  const failure = kernelFailure(Object.assign(new Error(message), { kind: "non-manifold-result", inputs: [], touches }));
  assert.deepEqual(failure, { kind: "non-manifold-result", inputs: [], message, touches });
  const e = new KernelError(failure);
  assert.equal(e.kind, "non-manifold-result");
  assert.deepEqual(e.touches, touches);
  // Before this the app read the kind as "internal", a kernel bug, and dropped the places.
  assert.notEqual(failure.kind, "internal");
  // A place that isn't one (a point of two numbers, a word, an unknown `at`, a number that
  // isn't finite) is left out; the rest are kept.
  const odd = [{ at: "edge", from: [1, 1], to: [1, 1, 1] }, "edge", { at: "face", point: [0, 0, 0] }, { at: "corner", point: [0, Infinity, 0] }, { at: "corner", point: [3, 4, 5] }];
  assert.deepEqual(kernelFailure(Object.assign(new Error(message), { kind: "non-manifold-result", inputs: [], touches: odd })).touches, [{ at: "corner", point: [3, 4, 5] }]);
  // No list at all: the kind stands with no places.
  assert.deepEqual(kernelFailure(Object.assign(new Error(message), { kind: "non-manifold-result", inputs: [] })).touches, []);
  // Every other kind carries no places, even if the error had some.
  const other = kernelFailure(Object.assign(new Error("x"), { kind: "invalid-input", inputs: [], touches }));
  assert.equal(other.touches, undefined);
  assert.deepEqual(new KernelError(other).touches, []);
});

test("anything else thrown is an internal failure with no inputs", () => {
  // A WASM crash: a plain Error with no kind.
  assert.deepEqual(kernelFailure(new Error("unreachable")), { kind: "internal", inputs: [], message: "unreachable" });
  // A kind the kernel never gives is not trusted, and neither are its inputs.
  const odd = Object.assign(new Error("x"), { kind: "made-up", inputs: [{ input: "line", index: 0 }] });
  assert.deepEqual(kernelFailure(odd), { kind: "internal", inputs: [], message: "x" });
  // A known kind with inputs that aren't a list keeps the kind, no inputs.
  const bare = Object.assign(new Error("y"), { kind: "unknown-body", inputs: "body" });
  assert.deepEqual(kernelFailure(bare), { kind: "unknown-body", inputs: [], message: "y" });
  // Not an Error at all.
  assert.deepEqual(kernelFailure("text"), { kind: "internal", inputs: [], message: "text" });
  assert.deepEqual(kernelFailure(null), { kind: "internal", inputs: [], message: "null" });
});

/**
 * A stand-in for the browser's Worker: records what is posted and lets a test
 * fire the worker's error event, as a browser does when the worker's script
 * can't be fetched (the page left while it loaded, a dropped connection) or
 * throws while it starts. Daily bug hunt 3e: WebKit's smoke test found a page
 * whose worker load was cancelled reporting "kernel worker crashed: undefined"
 * as an uncaught error, and every call made after that waited forever.
 */
class FakeWorker {
  static last: FakeWorker;
  static made = 0;
  terminated = false;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { message?: string; preventDefault(): void }) => void) | null = null;
  posted: unknown[] = [];
  constructor() {
    FakeWorker.last = this;
    FakeWorker.made++;
  }
  terminate() {
    this.terminated = true;
  }
  reply(data: KernelResponse) {
    this.onmessage?.({ data });
  }
  postMessage(m: unknown) {
    this.posted.push(m);
  }
  /** Fires the error event; true if the client took it (preventDefault), so the browser doesn't also report it. */
  fail(message?: string) {
    let prevented = false;
    this.onerror?.({ message, preventDefault: () => (prevented = true) });
    return prevented;
  }
  answer(id: number, value: unknown) {
    this.onmessage?.({ data: { id, ok: true, value } });
  }
  /** The kernel downloaded, started and timed its calibration boolean (`unitMs`, kernel.worker.ts): from now on its calls are timed. */
  ready(unitMs?: unknown) {
    this.onmessage?.({ data: unitMs === undefined ? { ready: true } : { ready: true, unitMs } });
  }
}

async function withFakeWorker(fn: (client: KernelClient, worker: FakeWorker) => Promise<void>, options?: ConstructorParameters<typeof KernelClient>[0]) {
  const real = (globalThis as { Worker?: unknown }).Worker;
  (globalThis as { Worker?: unknown }).Worker = FakeWorker;
  try {
    await fn(new KernelClient(options), FakeWorker.last);
  } finally {
    (globalThis as { Worker?: unknown }).Worker = real;
  }
}

test("calls are answered by id through the worker", () =>
  withFakeWorker(async (client, worker) => {
    const v = client.call("kernel_version");
    assert.deepEqual(worker.posted, [{ id: 1, op: "kernel_version", args: [] }]);
    worker.answer(1, "0.30.1");
    assert.equal(await v, "0.30.1");
  }));

test("a worker that didn't load fails the call waiting on it and every later one, in words, and is taken as handled", () =>
  withFakeWorker(async (client, worker) => {
    const waiting = client.call("kernel_version");
    // A script that can't be fetched fires an error event with no message.
    assert.equal(worker.fail(undefined), true);
    const words = /The geometry kernel didn't start \(its worker didn't load\)\. Reload the page to try again\.$/;
    await assert.rejects(waiting, (e: KernelError) => e instanceof KernelError && e.kind === "internal" && words.test(e.message));
    // Nothing answers a worker that never loaded: a later call fails at once instead of waiting forever.
    const later = client.call("body_count");
    assert.equal(worker.posted.length, 1, "nothing more is posted to the dead worker");
    await assert.rejects(later, words);
  }));

test("a worker that throws while it starts says what it threw, for this call and every later one", () =>
  withFakeWorker(async (client, worker) => {
    const waiting = client.call("kernel_version");
    assert.equal(worker.fail("SyntaxError: unexpected token"), true);
    const words = /The geometry kernel stopped unexpectedly\. Reload the page to try again\.$/;
    await assert.rejects(waiting, words);
    await assert.rejects(client.call("body_count"), words);
    // An empty message is no message: the same words as a worker that didn't load.
    await withFakeWorker(async (c2, w2) => {
      const p = c2.call("kernel_version");
      w2.fail("");
      await assert.rejects(p, /didn't load/);
    });
  }));

/** `(module (func (export "f") unreachable))`, by hand: calling f traps, as a kernel call that runs out of memory does. */
const TRAPS = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, // "\0asm", version 1
  0x01, 0x04, 0x01, 0x60, 0x00, 0x00, // types: one, () -> ()
  0x03, 0x02, 0x01, 0x00, // functions: one, of type 0
  0x07, 0x05, 0x01, 0x01, 0x66, 0x00, 0x00, // exports: "f", function 0
  0x0a, 0x05, 0x01, 0x03, 0x00, 0x00, 0x0b, // code: no locals, unreachable, end
]);

test("a trap is told apart from a refusal", () => {
  const f = new WebAssembly.Instance(new WebAssembly.Module(TRAPS)).exports.f as () => void;
  let trapped: unknown;
  try {
    f();
  } catch (e) {
    trapped = e;
  }
  assert.ok(trapped !== undefined, "f trapped");
  assert.equal(isTrap(trapped), true);
  // The kernel's own refusals are plain Errors with a kind: never a trap.
  assert.equal(isTrap(Object.assign(new Error("width must be positive"), { kind: "invalid-input", inputs: [] })), false);
  assert.equal(isTrap(new Error("unreachable")), false, "the word alone is not a trap");
  assert.equal(isTrap("unreachable"), false);
  assert.equal(isTrap(undefined), false);
});

const stoppedReply = (id: number): KernelResponse => ({ id, ok: false, error: { kind: "internal", inputs: [], message: "unreachable" }, stopped: true });

test("a call that stops the kernel starts a fresh one: every call sent to the old one fails, later ones go to the new one", () =>
  withFakeWorker(async (client, old) => {
    let heard = 0;
    client.onRestart(() => heard++);
    const made = FakeWorker.made;
    const first = client.call("body_build", { box: { width: 1, depth: 1, height: 1 } });
    const second = client.call("body_count");
    old.reply(stoppedReply(1));
    // Both calls the old kernel had fail with the same words; it is let go, and one new worker is made.
    await assert.rejects(first, (e: KernelError) => e instanceof KernelError && e.kind === "internal" && e.message === KERNEL_RESTARTED);
    await assert.rejects(second, (e: KernelError) => e.message === KERNEL_RESTARTED);
    assert.equal(old.terminated, true);
    assert.equal(FakeWorker.made, made + 1);
    assert.equal(heard, 1, "the listener hears of it once");
    const fresh = FakeWorker.last;
    assert.notEqual(fresh, old);
    // The next call goes to the new kernel (ids go on counting) and its answer is used.
    const third = client.call("body_count");
    assert.deepEqual(fresh.posted, [{ id: 3, op: "body_count", args: [] }]);
    // A late word from the old kernel is never taken, even for an id the new one is waiting on.
    old.answer(3, 99);
    fresh.answer(3, 0);
    assert.equal(await third, 0);
    // An error event from the old worker no longer counts either: the new one keeps working.
    old.fail("gone");
    const fourth = client.call("kernel_version");
    fresh.answer(4, "0.32.30");
    assert.equal(await fourth, "0.32.30");
  }));

test("a refusal is only a refusal: the kernel is kept, and a listener that stopped listening hears nothing", () =>
  withFakeWorker(async (client, worker) => {
    let heard = 0;
    const stop = client.onRestart(() => heard++);
    const made = FakeWorker.made;
    const refused = client.call("make_box", -1, 1, 1);
    worker.reply({ id: 1, ok: false, error: { kind: "invalid-input", inputs: [], message: "width must be positive" } });
    await assert.rejects(refused, /width must be positive/);
    assert.equal(FakeWorker.made, made, "no new worker");
    assert.equal(worker.terminated, false);
    assert.equal(heard, 0);
    stop();
    client.call("body_count").catch(() => {});
    worker.reply(stoppedReply(2));
    assert.equal(heard, 0, "stopped listening");
    assert.equal(FakeWorker.made, made + 1, "the kernel is still replaced");
  }));

const missingReply = (id: number): KernelResponse => ({ id, ok: false, error: { kind: "internal", inputs: [], message: KERNEL_NOT_DOWNLOADED }, missing: true });

test("a kernel whose .wasm didn't download is told once; retry starts a fresh one, and the design's listeners hear of it", () =>
  withFakeWorker(async (client, old) => {
    let missing = 0;
    let restarted = 0;
    client.onMissing(() => missing++);
    client.onRestart(() => restarted++);
    // A working kernel is never replaced by retry.
    const made = FakeWorker.made;
    client.retry();
    assert.equal(FakeWorker.made, made, "retry leaves a working kernel alone");
    const a = client.call("body_count");
    const b = client.call("kernel_version");
    old.reply(missingReply(1));
    old.reply(missingReply(2));
    await assert.rejects(a, (e: KernelError) => e.message === KERNEL_NOT_DOWNLOADED);
    await assert.rejects(b, (e: KernelError) => e.message === KERNEL_NOT_DOWNLOADED);
    assert.equal(missing, 1, "told once, however many calls fail");
    assert.equal(restarted, 0, "nothing rebuilds on a kernel that isn't there");
    // A plain failure is not a missing kernel.
    const c = client.call("make_box", -1, 1, 1);
    old.reply({ id: 3, ok: false, error: { kind: "invalid-input", inputs: [], message: "width must be positive" } });
    await assert.rejects(c, /width must be positive/);
    assert.equal(missing, 1);

    client.retry();
    assert.equal(old.terminated, true, "the old worker is let go");
    assert.equal(FakeWorker.made, made + 1, "one fresh worker");
    assert.equal(restarted, 1, "the design is built again on it");
    const fresh = FakeWorker.last;
    const d = client.call("body_count");
    fresh.answer(4, 0);
    assert.equal(await d, 0);
    // The fresh worker failing too is told again.
    const e = client.call("body_count");
    fresh.reply(missingReply(5));
    await assert.rejects(e);
    assert.equal(missing, 2);
  }));

test("a worker script that didn't load (a deploy took it away) is a missing kernel: retry clears the failure", () =>
  withFakeWorker(async (client, old) => {
    let missing = 0;
    client.onMissing(() => missing++);
    old.fail(undefined);
    assert.equal(missing, 1);
    await assert.rejects(client.call("body_count"), /didn't load/);
    // A worker that crashed with a message did load: it is not a missing file.
    await withFakeWorker(async (c2, w2) => {
      let m2 = 0;
      c2.onMissing(() => m2++);
      w2.fail("SyntaxError: unexpected token");
      assert.equal(m2, 0);
    });
    client.retry();
    const fresh = FakeWorker.last;
    const p = client.call("body_count");
    assert.equal(fresh.posted.length, 1, "calls go to the fresh worker, the old failure forgotten");
    fresh.answer((fresh.posted[0] as { id: number }).id, 2);
    assert.equal(await p, 2);
  }));

// Blind spots B2b (2026-10-29): the worker lost in the middle of a call. Seen
// in a real browser first (e2e/kernel-lost.mjs): a worker that stopped
// answering (a kernel stuck in a loop, or a worker the browser closed, which
// fires no event at all) left the design "rebuilding" for good, every later
// edit queued behind it and nothing said; one that crashed with an uncaught
// error said "Reload the page" for good, though a fresh kernel works.
// Timers here are Node's mock timers, so each wait is exact.
const DEADLINE = 1000;
// Their calibration is 1 ms a unit (`ready(1)`), so every call here is
// small enough for the floor, DEADLINE, to be its limit (a box: 44 × 1 × 4).

test("a call past its limit is let go with its kernel: it alone took too long, every other call waiting fails in words, a fresh one is started, the design hears once", (t) =>
  withFakeWorker(
    async (client, old) => {
      t.mock.timers.enable({ apis: ["setTimeout"] });
      let heard = 0;
      client.onRestart(() => heard++);
      const made = FakeWorker.made;
      old.ready(1);
      const stuck = client.call("body_build", { box: { width: 1, depth: 1, height: 1 } });
      const queued = client.call("body_count");
      // 1.1 × the deadline with no answer at all: the kernel is lost.
      t.mock.timers.tick(DEADLINE * 1.1);
      await assert.rejects(stuck, (e: KernelError) => e instanceof KernelError && e.kind === "timed-out" && e.message === KERNEL_TOOK_TOO_LONG);
      await assert.rejects(queued, (e: KernelError) => e.kind === "internal" && e.message === KERNEL_STOPPED_FOR_ANOTHER);
      assert.equal(old.terminated, true, "the silent worker is let go");
      assert.equal(FakeWorker.made, made + 1, "one fresh worker");
      assert.equal(heard, 1, "the design is built again, once");
      const fresh = FakeWorker.last;
      const next = client.call("body_count");
      assert.equal(fresh.posted.length, 1, "the next call goes to the fresh kernel");
      fresh.answer((fresh.posted[0] as { id: number }).id, 0);
      assert.equal(await next, 0);
      // The old kernel's late answer is never taken.
      old.answer(1, 7);
    },
    { floorMs: DEADLINE },
  ));

/** A fake page (`document`) whose visibility the test sets, for the time-limit tests of a phone that sleeps. */
function withFakeDocument<T>(fn: (page: { hidden: boolean; fire(type: string): void }) => Promise<T>) {
  const listeners = new Map<string, Array<() => void>>();
  const page = {
    hidden: false,
    addEventListener(type: string, fn: () => void) {
      listeners.set(type, [...(listeners.get(type) ?? []), fn]);
    },
    fire(type: string) {
      (listeners.get(type) ?? []).forEach((f) => f());
    },
  };
  const g = globalThis as { document?: unknown };
  const real = g.document;
  g.document = page;
  return fn(page).finally(() => (g.document = real));
}

test("a page already hidden before the call (no event while it waits) keeps its healthy kernel (test audit D-9)", (t) =>
  withFakeDocument((page) =>
    withFakeWorker(
      async (client, old) => {
        t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
        let heard = 0;
        client.onRestart(() => heard++);
        old.ready(1);
        // The tab went to the background before the call was made, so no visibilitychange or freeze fires while it
        // waits, and the timer is on time: only document.hidden says the worker got no CPU time.
        page.hidden = true;
        const call = client.call("body_count");
        t.mock.timers.tick(DEADLINE * 1.1);
        t.mock.timers.tick(DEADLINE * 1.1);
        assert.equal(old.terminated, false, "a hidden page is not blamed on the kernel");
        assert.equal(heard, 0);
        // Shown again, it answers within its limit and is used.
        page.hidden = false;
        t.mock.timers.tick(DEADLINE * 0.9);
        old.answer(1, 0);
        assert.equal(await call, 0);
      },
      { floorMs: DEADLINE },
    ),
  ));

test("a phone that sleeps mid-call does not make a healthy kernel 'take too long' (hidden page, frozen page, late timer)", (t) =>
  withFakeDocument((page) =>
    withFakeWorker(
      async (client, old) => {
        t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
        let heard = 0;
        client.onRestart(() => heard++);
        const made = FakeWorker.made;
        old.ready(1);
        const call = client.call("body_build", { box: { width: 1, depth: 1, height: 1 } });
        // Hidden for ten minutes, then the timer fires on resume (both clocks jump).
        page.hidden = true;
        page.fire("visibilitychange");
        t.mock.timers.tick(600_000);
        page.hidden = false;
        page.fire("visibilitychange");
        assert.equal(old.terminated, false, "the kernel is kept");
        assert.equal(FakeWorker.made, made);
        assert.equal(heard, 0, "the design is not rebuilt");
        // The call gets its whole limit again; the worker answers in time.
        t.mock.timers.tick(DEADLINE * 0.9);
        old.answer(1, 5);
        await call; // answered, not failed
        // A frozen page (no visibility change) that wakes much later is the same.
        const second = client.call("body_count");
        t.mock.timers.tick(600_000);
        assert.equal(old.terminated, false, "a late timer alone is not a slow kernel");
        old.answer(2, 0);
        assert.equal(await second, 0);
        // A device that slept with no events at all: the timer only fires late.
        const frozen = client.call("body_count");
        page.fire("freeze");
        t.mock.timers.tick(DEADLINE * 1.1);
        assert.equal(old.terminated, false, "frozen: not blamed");
        // And a kernel really stuck, with the page awake, is still let go (1.1 ×).
        t.mock.timers.tick(DEADLINE * 1.1);
        await assert.rejects(frozen, (e: KernelError) => e.kind === "timed-out");
        assert.equal(old.terminated, true);
        assert.equal(heard, 1);
      },
      { floorMs: DEADLINE },
    ),
  ));

test("a kernel answering each call within its limit is kept, however long the calls take together (0.9 × each)", (t) =>
  withFakeWorker(
    async (client, worker) => {
      t.mock.timers.enable({ apis: ["setTimeout"] });
      let heard = 0;
      client.onRestart(() => heard++);
      worker.ready(1);
      const calls = [client.call("body_count"), client.call("body_count"), client.call("body_count")];
      // Each answer comes 0.9 × the deadline after the one before: 2.7 × in all, never cut.
      for (let id = 1; id <= 3; id++) {
        t.mock.timers.tick(DEADLINE * 0.9);
        worker.answer(id, id);
      }
      assert.deepEqual(await Promise.all(calls), [1, 2, 3]);
      assert.equal(worker.terminated, false);
      assert.equal(heard, 0);
      // Nothing waiting: a kernel left idle for any time is never let go.
      t.mock.timers.tick(DEADLINE * 100);
      assert.equal(worker.terminated, false, "idle is not lost");
    },
    { floorMs: DEADLINE },
  ));

test("more calls sent to a silent kernel never push the oldest call's limit back", (t) =>
  withFakeWorker(
    async (client, worker) => {
      t.mock.timers.enable({ apis: ["setTimeout"] });
      worker.ready(1);
      const waiting = [client.call("body_count")];
      t.mock.timers.tick(DEADLINE * 0.6);
      waiting.push(client.call("body_count"));
      t.mock.timers.tick(DEADLINE * 0.5); // 1.1 × since the first call, 0.5 × since the second
      assert.equal(worker.terminated, true, "timed from the first call left waiting");
      await assert.rejects(waiting[0], (e: KernelError) => e.message === KERNEL_TOOK_TOO_LONG);
      await assert.rejects(waiting[1], (e: KernelError) => e.message === KERNEL_STOPPED_FOR_ANOTHER);
    },
    { floorMs: DEADLINE },
  ));

test("the kernel's download is never timed: calls wait for it however long it takes, then each is timed", (t) =>
  withFakeWorker(
    async (client, worker) => {
      t.mock.timers.enable({ apis: ["setTimeout"] });
      const first = client.call("kernel_version");
      // A slow phone network: the .wasm takes 50 × the deadline to arrive.
      t.mock.timers.tick(DEADLINE * 50);
      assert.equal(worker.terminated, false, "still downloading, not lost");
      worker.ready(1);
      // From the moment it started, the call waiting is timed: 0.9 × is fine, then it answers.
      t.mock.timers.tick(DEADLINE * 0.9);
      worker.answer(1, "0.32.30");
      assert.equal(await first, "0.32.30");
      assert.equal(worker.terminated, false);
    },
    { floorMs: DEADLINE },
  ));

test("a started kernel that crashes in the middle of a call is started again, never left failing for good", () =>
  withFakeWorker(async (client, old) => {
    let heard = 0;
    client.onRestart(() => heard++);
    old.ready(1);
    const waiting = client.call("body_build", { box: { width: 1, depth: 1, height: 1 } });
    assert.equal(old.fail("Uncaught Error: planted crash"), true, "taken as handled");
    await assert.rejects(waiting, (e: KernelError) => e.message === KERNEL_RESTARTED);
    assert.equal(old.terminated, true);
    assert.equal(heard, 1);
    const fresh = FakeWorker.last;
    assert.notEqual(fresh, old);
    const next = client.call("body_count");
    fresh.answer((fresh.posted[0] as { id: number }).id, 0);
    assert.equal(await next, 0, "later calls work on the fresh kernel");
  }));

test("a crash or trap while a slice waits says the kernel restarted, never that the slice was stopped (test audit D-7)", () =>
  withFakeWorker(async (client, old) => {
    old.ready(1);
    // A slice running and an edit behind it; the worker crashes (out of memory, say): nobody pressed Stop, so both
    // fail as restarted. "The slice was stopped." would tell the user they stopped it and hide the restart.
    const sliced = client.call("slice_stl", new Uint8Array(84), 0.2, 2, 15, "off");
    const edit = client.call("body_count");
    assert.equal(old.fail("Uncaught Error: planted crash"), true);
    await assert.rejects(sliced, (e: KernelError) => e.message === KERNEL_RESTARTED);
    await assert.rejects(edit, (e: KernelError) => e.message === KERNEL_RESTARTED);
    // The same for a trap the kernel reports on the slice's own call.
    const fresh = FakeWorker.last;
    fresh.ready(1);
    const again = client.call("print_file_stl", new Uint8Array(84), 0.2, 2, 15, "off", "textured", "standard", true, false);
    fresh.reply(stoppedReply((fresh.posted[0] as { id: number }).id));
    await assert.rejects(again, (e: KernelError) => e.message === KERNEL_RESTARTED);
  }));

test("the default floor is 10 s: a quick call on a busy device is never cut short at 9 s", (t) =>
  withFakeWorker(async (client, worker) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    worker.ready();
    const call = client.call("body_count");
    // 0.9 × 10 s: kept.
    t.mock.timers.tick(9_000);
    assert.equal(worker.terminated, false);
    // 1.1 × 10 s: lost.
    t.mock.timers.tick(2_000);
    assert.equal(worker.terminated, true);
    await assert.rejects(call, (e: KernelError) => e.kind === "timed-out");
  }));

// Step 35d3: each call's limit from its size and the device's calibration
// (time-limit.ts): the floor, or units × the calibration's ms × HEADROOM 4.

/** An extrude of a path with `n` corners (a regular n-gon of radius 100 mm). */
const ngon = (n: number): BodySpec => ({
  extrude: { profile: { outer: { path: { corners: Array.from({ length: n }, (_, k) => [100 * Math.cos((2 * Math.PI * k) / n), 100 * Math.sin((2 * Math.PI * k) / n)]).flat(), bulges: [] } }, holes: [] }, distance: 5 },
});

/** Ticks `ms` and says whether the worker is still kept. */
function keptAfter(t: { mock: { timers: { tick(ms: number): void } } }, worker: FakeWorker, ms: number) {
  t.mock.timers.tick(ms);
  return !worker.terminated;
}

test("a big build's limit grows with its corners and the device's calibration: kept at 0.9 ×, failed alone at 1.1 ×", (t) =>
  withFakeWorker(async (client, worker) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    // Calibration: one unit takes 2 ms here. A 1,000-corner profile: 1,000 × 11 units = 11,000 units,
    // × 2 ms × 4 = 88,000 ms (by hand), well over the 10 s floor.
    worker.ready(2);
    const done = client.call("body_count");
    worker.answer(1, 0);
    assert.equal(await done, 0);
    const big = client.call("body_build", ngon(1000));
    const after = client.call("body_count");
    assert.equal(keptAfter(t, worker, 88_000 * 0.9), true, "0.9 × the limit: kept");
    assert.equal(keptAfter(t, worker, 88_000 * 0.2), false, "1.1 × the limit: let go");
    await assert.rejects(big, (e: KernelError) => e.kind === "timed-out" && e.message === KERNEL_TOOK_TOO_LONG);
    await assert.rejects(after, (e: KernelError) => e.kind === "internal" && e.message === KERNEL_STOPPED_FOR_ANOTHER);
  }));

test("a slow device's calibration is never failed by the limit: the same build ten times slower is kept at ten times the time", (t) =>
  withFakeWorker(async (client, worker) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    // A device whose calibration took 20 ms (ten times the one above): the 1,000-corner build's limit is
    // 11,000 × 20 × 4 = 880,000 ms. Answered at 0.9 × that, it is kept and answered.
    worker.ready(20);
    const big = client.call("body_build", ngon(1000));
    assert.equal(keptAfter(t, worker, 880_000 * 0.9), true);
    worker.answer(1, 1);
    assert.equal(typeof (await big), "number");
    // The next call is timed from that answer, with its own (floor) limit: 9 s kept, 11 s let go.
    const next = client.call("body_count");
    assert.equal(keptAfter(t, worker, 9_000), true);
    assert.equal(keptAfter(t, worker, 2_000), false);
    await assert.rejects(next, (e: KernelError) => e.kind === "timed-out");
  }));

test("a calibration the worker couldn't take, or took wrong, is the default 20 ms a unit", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    for (const unitMs of [undefined, 0, -3, Number.NaN, Infinity, "5"]) {
      await withFakeWorker(async (client, worker) => {
        worker.ready(unitMs);
        const big = client.call("body_build", ngon(1000));
        // 11,000 units × 20 ms × 4 = 880,000 ms.
        assert.equal(keptAfter(t, worker, 880_000 * 0.9), true, `${String(unitMs)}: 0.9 × kept`);
        assert.equal(keptAfter(t, worker, 880_000 * 0.2), false, `${String(unitMs)}: 1.1 × let go`);
        await assert.rejects(big);
      });
    }
});

test("a stuck call between answered ones fails alone: the one before keeps its answer, the ones after are sent again by the design", (t) =>
  withFakeWorker(async (client, old) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let heard = 0;
    client.onRestart(() => heard++);
    old.ready(1);
    const before = client.call("kernel_version");
    const stuck = client.call("body_build", { box: { width: 1, depth: 1, height: 1 } });
    const after = client.call("body_count");
    // The first answers after 9 s (its floor is 10 s); the stuck build is timed from then, so 9 s more is kept.
    t.mock.timers.tick(9_000);
    old.answer(1, "0.35.0");
    assert.equal(await before, "0.35.0");
    assert.equal(keptAfter(t, old, 9_000), true, "timed from the answer before it, not from when it was sent");
    assert.equal(keptAfter(t, old, 2_000), false);
    await assert.rejects(stuck, (e: KernelError) => e.kind === "timed-out");
    await assert.rejects(after, (e: KernelError) => e.message === KERNEL_STOPPED_FOR_ANOTHER);
    assert.equal(heard, 1);
    // The fresh kernel times again only after its own calibration.
    const fresh = FakeWorker.last;
    const next = client.call("body_count");
    t.mock.timers.tick(100_000);
    assert.equal(fresh.terminated, false, "not timed before its ready");
    fresh.ready(1);
    fresh.answer((fresh.posted[0] as { id: number }).id, 0);
    assert.equal(await next, 0);
  }));

test("a body's view, STL and STEP are timed by the body it is: a sphere's mesh is 60 units, a box's 44", (t) =>
  withFakeWorker(async (client, worker) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    // 100 ms a unit: the sphere's view 60 × 100 × 4 = 24,000 ms; the box's 4 corners × 11 × 100 × 4 = 17,600 ms.
    worker.ready(100);
    const sphere = client.call("body_build", { sphere: { radius: 5 } });
    worker.answer(1, 1);
    const box = client.call("body_build", { box: { width: 1, depth: 1, height: 1 } });
    worker.answer(2, 2);
    const [s, b] = [await sphere, await box];
    for (const [handle, ms, op] of [
      [s, 24_000, "body_view"],
      [b, 17_600, "body_stl"],
      [s, 24_000, "body_step"],
    ] as const) {
      const call = op === "body_stl" ? client.call(op, handle, "part") : client.call(op, handle);
      const id = (worker.posted.at(-1) as { id: number }).id;
      assert.equal(keptAfter(t, worker, ms * 0.9), true, `${op} at 0.9 ×`);
      worker.answer(id, op === "body_view" ? { faces: 2 } : "x");
      await call;
    }
    const last = client.call("body_view", b);
    assert.equal(keptAfter(t, worker, 17_600 * 1.1), false, "the box's view at 1.1 ×");
    await assert.rejects(last, (e: KernelError) => e.kind === "timed-out");
  }));

test("a stress test is timed by the box its body's view said (TestLab T5b): worst case before any view", (t) =>
  withFakeWorker(async (client, worker) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    // 100 ms a unit. Before a view: the most any run can take, 60,000 units (STRESS_MOST_UNITS) × 100 ms × 4.
    worker.ready(100);
    const built = client.call("body_build", { box: { width: 100, depth: 10, height: 10 } });
    worker.answer(1, 1);
    const b = await built;
    const test = { youngsModulus: 2000, poissonsRatio: 0.35, strength: 30, held: [0], loads: [{ faces: [1], force: [0, 0, -10] as [number, number, number] }] };
    const worst = 60_000 * 100 * 4;
    const first = client.call("stress_test", b, test);
    assert.equal(keptAfter(t, worker, worst * 0.9), true, "unviewed at 0.9 ×");
    worker.answer(2, "done");
    await first;
    // A view says the bar's box 100 × 10 × 10: default size 5, cells 20 · 2 · 2 = 80, 4 · 80 + 300 = 620 units, 248,000 ms (over the 10 s floor).
    const view = client.call("body_view", b);
    worker.answer(3, { faces: 6, bounds: [[0, 0, 0], [100, 10, 10]] });
    await view;
    const bar = 620 * 100 * 4;
    const second = client.call("stress_test", b, test);
    assert.equal(keptAfter(t, worker, bar * 0.9), true, "the bar at 0.9 ×");
    worker.answer(4, "done");
    await second;
    const third = client.call("stress_test", b, test);
    assert.equal(keptAfter(t, worker, bar * 1.1), false, "the bar at 1.1 ×");
    await assert.rejects(third, (e: KernelError) => e.kind === "timed-out");
  }));

test("body_boolean with the app's handles: the kernel's numbers sent, the results given handles of their own, the history named by the app's handles", () =>
  withFakeWorker(async (client, worker) => {
    worker.ready(1);
    // Two bodies built: the kernel numbers them 11 and 12, the app 1 and 2.
    const a = client.call("body_build", { box: { width: 10, depth: 10, height: 10 } });
    worker.answer(1, 11);
    const b = client.call("body_build", CUBE_MOVED);
    worker.answer(2, 12);
    assert.deepEqual([await a, await b], [1, 2]);
    const joined = client.call("body_boolean", 1, [2], "union");
    assert.deepEqual(worker.posted.at(-1), { id: 3, op: "body_boolean", args: [11, [12], "union"] });
    worker.answer(3, {
      bodies: [13],
      history: [{ faces: [{ body: 11, face: 0, whole: false, turned: false }, { body: 12, face: 4, whole: true, turned: false }], edges: [{ along: [{ body: 12, edge: 1, whole: true }], crossing: [[{ body: 11, face: 0 }, { body: 12, face: 3 }]] }] }],
    });
    assert.deepEqual(await joined, {
      bodies: [3],
      history: [{ faces: [{ body: 1, face: 0, whole: false, turned: false }, { body: 2, face: 4, whole: true, turned: false }], edges: [{ along: [{ body: 2, edge: 1, whole: true }], crossing: [[{ body: 1, face: 0 }, { body: 2, face: 3 }]] }] }],
    });
    // The result is held by its own handle: hiding it sends the kernel's number.
    const hidden = client.call("body_hide", 3);
    assert.deepEqual(worker.posted.at(-1), { id: 4, op: "body_hide", args: [13] });
    worker.answer(4, undefined);
    await hidden;
    // An unknown input is refused before anything is sent.
    const sent = worker.posted.length;
    await assert.rejects(client.call("body_boolean", 1, [9], "subtract"), (e: KernelError) => e.kind === "unknown-body" && e.message === UNKNOWN_BODY_WORDS);
    assert.equal(worker.posted.length, sent);
  }));

test("body_boolean keeps a merged face's other origins (also), named by the app's handles (SL #502)", () =>
  withFakeWorker(async (client, worker) => {
    // Regression: two joined blocks whose tops are level give one top (kernel 36c1) lying on both inputs' tops; the
    // kernel lists the second in `also`, and the client dropped it, so the merged top answered to one block's name only.
    worker.ready(1);
    const a = client.call("body_build", { box: { width: 10, depth: 10, height: 10 } });
    worker.answer(1, 11);
    const b = client.call("body_build", CUBE_MOVED);
    worker.answer(2, 12);
    await Promise.all([a, b]);
    const joined = client.call("body_boolean", 1, [2], "union");
    const top = (body: number) => ({ body, face: 5, whole: false, turned: false });
    worker.answer(3, { bodies: [13], history: [{ faces: [top(11), top(12)], also: [[top(12)], []], edges: [] }] });
    assert.deepEqual((await joined).history[0].also, [[top(2)], []]);
    // A kernel answer with no `also` (nothing merged) gives none.
    const plain = client.call("body_boolean", 1, [2], "subtract");
    worker.answer(4, { bodies: [14], history: [{ faces: [top(11)], edges: [] }] });
    assert.equal("also" in (await plain).history[0], false);
  }));

test("body_measure with the app's handles: the kernel's numbers sent for each pick, the answer as it came; an unknown body refused before sending", () =>
  withFakeWorker(async (client, worker) => {
    // Regression (35e2l2, found by the browser check): Measure sent the app's handles, which the kernel has never heard of.
    worker.ready(1);
    const a = client.call("body_build", { box: { width: 10, depth: 10, height: 10 } });
    worker.answer(1, 11);
    const b = client.call("body_build", CUBE_MOVED);
    worker.answer(2, 12);
    assert.deepEqual([await a, await b], [1, 2]);
    const two = client.call("body_measure", { body: 1, face: 3 }, { body: 2, edge: 5 });
    assert.deepEqual(worker.posted.at(-1), { id: 3, op: "body_measure", args: [{ body: 11, face: 3 }, { body: 12, edge: 5 }] });
    const answer = { first: { kind: "plane", area: 100 }, second: { kind: "line", length: 10 }, distance: { distance: 5, from: [10, 5, 5], to: [15, 5, 5] } };
    worker.answer(3, answer);
    assert.deepEqual(await two, answer);
    // One pick: the second stays null.
    const one = client.call("body_measure", { body: 2 }, null);
    assert.deepEqual(worker.posted.at(-1), { id: 4, op: "body_measure", args: [{ body: 12 }, null] });
    worker.answer(4, { first: { kind: "body", volume: 1000, area: 600 } });
    await one;
    // An unknown body, first or second, is refused in the kernel's words before anything is sent.
    const sent = worker.posted.length;
    await assert.rejects(client.call("body_measure", { body: 9, face: 0 }, null), (e: KernelError) => e.kind === "unknown-body" && e.message === UNKNOWN_BODY_WORDS);
    await assert.rejects(client.call("body_measure", { body: 1, face: 0 }, { body: 8 }), (e: KernelError) => e.kind === "unknown-body" && e.message === UNKNOWN_BODY_WORDS);
    assert.equal(worker.posted.length, sent);
  }));

test("body_brep_cache with the app's handles (.spindle plan PR 5c): each body's kernel number sent, ids, numbers and names as given; an unknown body refused before sending", () =>
  withFakeWorker(async (client, worker) => {
    worker.ready(1);
    const a = client.call("body_build", { box: { width: 10, depth: 10, height: 10 } });
    worker.answer(1, 11);
    const b = client.call("body_build", CUBE_MOVED);
    worker.answer(2, 12);
    assert.deepEqual([await a, await b], [1, 2]);
    const source = { historySha256: "a".repeat(64), kernel: "0.33.999" };
    const body = (handle: number, number: number) => ({ handle, id: `body:feature-${number}`, number, faceNames: ["face:x", null], edgeNames: [null] });
    const written = client.call("body_brep_cache", { source, bodies: [body(2, 1), body(1, 2)] });
    assert.deepEqual(worker.posted.at(-1), { id: 3, op: "body_brep_cache", args: [{ source, bodies: [body(12, 1), body(11, 2)] }] });
    worker.answer(3, { text: "{}" });
    assert.deepEqual(await written, { text: "{}" });
    // A refusal is an answer, handed on as it came.
    const refused = client.call("body_brep_cache", { source, bodies: [body(1, 1)] });
    worker.answer(4, { refused: "unsupported", message: "unsupported: a cone" });
    assert.deepEqual(await refused, { refused: "unsupported", message: "unsupported: a cone" });
    const sent = worker.posted.length;
    await assert.rejects(client.call("body_brep_cache", { source, bodies: [body(1, 1), body(9, 2)] }), (e: KernelError) => e.kind === "unknown-body" && e.message === UNKNOWN_BODY_WORDS);
    assert.equal(worker.posted.length, sent);
  }));

test("body_construct with the app's handles (step 59): each pick's kernel number sent, values and the kind as given; an unknown body refused before sending", () =>
  withFakeWorker(async (client, worker) => {
    worker.ready(1);
    const a = client.call("body_build", { box: { width: 10, depth: 10, height: 10 } });
    worker.answer(1, 11);
    const b = client.call("body_build", CUBE_MOVED);
    worker.answer(2, 12);
    assert.deepEqual([await a, await b], [1, 2]);
    // Two picks on two bodies: each body as the kernel holds it, the face and edge numbers as given.
    const mid = client.call("body_construct", { kind: "mid_plane", first: { pick: { body: 1, face: 5 } }, second: { pick: { body: 2, face: 4 } } });
    assert.deepEqual(worker.posted.at(-1), { id: 3, op: "body_construct", args: [{ kind: "mid_plane", first: { pick: { body: 11, face: 5 } }, second: { pick: { body: 12, face: 4 } } }] });
    const plane = { kind: "plane", point: [0, 0, 10], normal: [0, 0, 1], near: [5, 5, 10] };
    worker.answer(3, plane);
    assert.deepEqual(await mid, plane);
    // A value and a number are sent untouched.
    const offset = client.call("body_construct", { kind: "offset_plane", plane: { plane: { point: [0, 0, 0], normal: [0, 0, 1] } }, distance: 5 });
    assert.deepEqual(worker.posted.at(-1), { id: 4, op: "body_construct", args: [{ kind: "offset_plane", plane: { plane: { point: [0, 0, 0], normal: [0, 0, 1] } }, distance: 5 }] });
    worker.answer(4, { kind: "plane", point: [0, 0, 5], normal: [0, 0, 1], near: [0, 0, 5] });
    await offset;
    // An unknown body in any slot is refused in the kernel's words before anything is sent.
    const sent = worker.posted.length;
    await assert.rejects(client.call("body_construct", { kind: "point_at", point: { pick: { body: 9, vertex: 0 } } }), (e: KernelError) => e.kind === "unknown-body" && e.message === UNKNOWN_BODY_WORDS);
    await assert.rejects(client.call("body_construct", { kind: "axis_through_points", first: { pick: { body: 1, vertex: 0 } }, second: { pick: { body: 8, vertex: 1 } } }), (e: KernelError) => e.kind === "unknown-body" && e.message === UNKNOWN_BODY_WORDS);
    assert.equal(worker.posted.length, sent);
  }));

test("body_move with the app's handles (35f1f2a): the kernel's number sent, the moved body given a handle of its own, timed and sized as the body moved", (t) =>
  withFakeWorker(async (client, worker) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    // 100 ms a unit: a box's mesh is 44 units (4 corners × 11), so its move's limit is 44 × 100 × 4 = 17,600 ms.
    worker.ready(100);
    const a = client.call("body_build", { box: { width: 10, depth: 10, height: 10 } });
    worker.answer(1, 11);
    assert.equal(await a, 1);
    const moves = [{ turn: { pivot: [0, 0, 0] as [number, number, number], axis: [0, 0, 1] as [number, number, number], angle: Math.PI / 2 } }, { move: [20, 0, 0] as [number, number, number] }];
    const moved = client.call("body_move", 1, moves);
    assert.deepEqual(worker.posted.at(-1), { id: 2, op: "body_move", args: [11, moves] });
    assert.equal(keptAfter(t, worker, 17_600 * 0.9), true, "the move at 0.9 ×");
    worker.answer(2, 12);
    assert.equal(await moved, 2);
    // The moved body is held by its own handle, sized as the body it was: its view sends the kernel's number and is
    // kept at 0.9 × the box's 17,600 ms (15,840 ms, past the 10 s floor an unsized body would get).
    const view = client.call("body_view", 2);
    assert.deepEqual(worker.posted.at(-1), { id: 3, op: "body_view", args: [12] });
    assert.equal(keptAfter(t, worker, 17_600 * 0.9), true, "its view at 0.9 ×");
    worker.answer(3, { faces: 6 });
    await view;
  }));

test("body_move refuses a body the kernel doesn't hold before sending anything", () =>
  withFakeWorker(async (client, worker) => {
    worker.ready(1);
    const sent = worker.posted.length;
    await assert.rejects(client.call("body_move", 7, [{ move: [1, 0, 0] }]), (e: KernelError) => e.kind === "unknown-body" && e.message === UNKNOWN_BODY_WORDS);
    assert.equal(worker.posted.length, sent);
  }));

test("body_chamfer with the app's handles (step 44a): the kernel's number sent, the chamfered body given a handle of its own, sized by its faces", (t) =>
  withFakeWorker(async (client, worker) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    worker.ready(100);
    const a = client.call("body_build", { box: { width: 10, depth: 10, height: 10 } });
    worker.answer(1, 11);
    assert.equal(await a, 1);
    // Sent as the kernel holds it: body 11, the edges and size as given; timed as a move of the box is (its mesh,
    // 44 units: 44 × 100 × 4 = 17,600 ms, kept at 0.9 ×).
    const chamfered = client.call("body_chamfer", 1, [3], { equal: 2 }, false);
    assert.deepEqual(worker.posted.at(-1), { id: 2, op: "body_chamfer", args: [11, [3], { equal: 2 }, false] });
    assert.equal(keptAfter(t, worker, 17_600 * 0.9), true, "the chamfer at 0.9 ×");
    const faces = [...[0, 1, 2, 3, 4, 5].map((face) => ({ from: "face" as const, face })), { from: "edge" as const, edge: 3 }];
    worker.answer(2, { body: 12, faces });
    // The app's own handle, 2, for the kernel's 12; the faces' origins as the kernel gave them.
    assert.deepEqual(await chamfered, { body: 2, faces });
    const view = client.call("body_view", 2);
    assert.deepEqual(worker.posted.at(-1), { id: 3, op: "body_view", args: [12] });
    worker.answer(3, { faces: 7 });
    await view;
  }));

test("body_chamfer refuses a body the kernel doesn't hold before sending anything", () =>
  withFakeWorker(async (client, worker) => {
    worker.ready(1);
    const sent = worker.posted.length;
    await assert.rejects(client.call("body_chamfer", 7, [0], { equal: 1 }, false), (e: KernelError) => e.kind === "unknown-body" && e.message === UNKNOWN_BODY_WORDS);
    assert.equal(worker.posted.length, sent);
  }));

test("body_shell with the app's handles (step 35h2c): the kernel's number sent, each piece given a handle of its own, the body's own faces named by its handle and the inside (0) kept", (t) =>
  withFakeWorker(async (client, worker) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    worker.ready(100);
    const a = client.call("body_build", { box: { width: 10, depth: 10, height: 10 } });
    worker.answer(1, 11);
    assert.equal(await a, 1);
    // Sent as the kernel holds it: body 11, the open faces and thickness as given. Timed as the box's mesh (44 units)
    // plus a boolean of its 6 faces with its own 6: 36 pairs x 0.17 = 6.12 units, so (44 + 6.12) x 100 ms x 4 =
    // 20,048 ms: kept at 0.9 x, timed out at 1.1 x (a move of the box alone, 17,600 ms, would be under 0.9 x of it).
    const shelled = client.call("body_shell", 1, [5], 1);
    assert.deepEqual(worker.posted.at(-1), { id: 2, op: "body_shell", args: [11, [5], 1] });
    assert.equal(keptAfter(t, worker, 20_048 * 0.9), true, "the shell at 0.9 x");
    // The answer: one body, its first face the box's face 0 as it was, its second the inside wall moved in from the
    // box's face 0 (body 0, turned over), an edge along the box's edge 2 and one along the inside edge from it.
    worker.answer(2, {
      bodies: [12],
      history: [{
        faces: [{ body: 11, face: 0, whole: true, turned: false }, { body: 0, face: 0, whole: true, turned: true }],
        edges: [{ along: [{ body: 11, edge: 2, whole: true }], crossing: [] }, { along: [{ body: 0, edge: 2, whole: true }], crossing: [[{ body: 0, face: 0 }, { body: 11, face: 1 }]] }],
      }],
    });
    // The app's own handle, 2, for the kernel's 12; the box named by its handle 1; the inside stays 0 (SHELL_INSIDE).
    assert.equal(SHELL_INSIDE, 0);
    assert.deepEqual(await shelled, {
      bodies: [2],
      history: [{
        faces: [{ body: 1, face: 0, whole: true, turned: false }, { body: SHELL_INSIDE, face: 0, whole: true, turned: true }],
        edges: [{ along: [{ body: 1, edge: 2, whole: true }], crossing: [] }, { along: [{ body: SHELL_INSIDE, edge: 2, whole: true }], crossing: [[{ body: SHELL_INSIDE, face: 0 }, { body: 1, face: 1 }]] }],
      }],
    });
    const view = client.call("body_view", 2);
    assert.deepEqual(worker.posted.at(-1), { id: 3, op: "body_view", args: [12] });
    worker.answer(3, { faces: 2 });
    await view;
    // Two pieces (a prism with both caps open): two handles, in the kernel's order.
    const two = client.call("body_shell", 1, [4, 5], 1);
    assert.deepEqual(worker.posted.at(-1), { id: 4, op: "body_shell", args: [11, [4, 5], 1] });
    worker.answer(4, { bodies: [13, 14], history: [{ faces: [], edges: [] }, { faces: [], edges: [] }] });
    assert.deepEqual((await two).bodies, [3, 4]);
  }));

test("a shell past its time limit fails as timed-out", (t) =>
  withFakeWorker(async (client, worker) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    worker.ready(100);
    const a = client.call("body_build", { box: { width: 10, depth: 10, height: 10 } });
    worker.answer(1, 11);
    await a;
    const shelled = client.call("body_shell", 1, [5], 1);
    assert.equal(keptAfter(t, worker, 20_048 * 1.1), false, "the shell at 1.1 x");
    await assert.rejects(shelled, (e: KernelError) => e.kind === "timed-out");
  }));

test("body_shell refuses a body the kernel doesn't hold before sending anything", () =>
  withFakeWorker(async (client, worker) => {
    worker.ready(1);
    const sent = worker.posted.length;
    await assert.rejects(client.call("body_shell", 7, [0], 1), (e: KernelError) => e.kind === "unknown-body" && e.message === UNKNOWN_BODY_WORDS);
    assert.equal(worker.posted.length, sent);
  }));

test("pattern_motions (step 61b) is sent as given and answered as the kernel gave it, holding no body", () =>
  withFakeWorker(async (client, worker) => {
    worker.ready(1);
    const request = { linear: { along: [1, 0, 0] as [number, number, number], spacing: 10, count: 3 } };
    const motions = client.call("pattern_motions", request);
    const sent = worker.posted.at(-1) as { id: number };
    assert.deepEqual(sent, { id: sent.id, op: "pattern_motions", args: [request] });
    // A row of 3 along X, 10 apart: the original left out, the copies moved 10 and 20.
    worker.answer(sent.id, [{ move: [10, 0, 0] }, { move: [20, 0, 0] }]);
    assert.deepEqual(await motions, [{ move: [10, 0, 0] }, { move: [20, 0, 0] }]);
  }));

const CUBE_MOVED: BodySpec = { moved: { body: { box: { width: 10, depth: 10, height: 10 } }, moves: [{ move: [5, 5, 5] }] } };

test("a boolean's limit grows with its inputs' faces; its result's view with the result's faces", (t) =>
  withFakeWorker(async (client, worker) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    worker.ready(1);
    // Two 1,000-corner plates: 1,002 faces each, 1,004,004 pairs, capped at 202,500: × 0.17 = 34,425
    // units, × 1 ms × 4 = 137,700 ms.
    const a = client.call("body_build", ngon(1000));
    worker.answer(1, 1);
    const b = client.call("body_build", ngon(1000));
    worker.answer(2, 2);
    await Promise.all([a, b]);
    const cut = client.call("body_boolean", 1, [2], "subtract");
    assert.equal(keptAfter(t, worker, 137_700 * 0.9), true, "the boolean at 0.9 ×");
    worker.answer(3, { bodies: [3], history: [{ faces: Array(120).fill({ body: 1, face: 0, whole: false, turned: false }), edges: [] }] });
    const [piece] = (await cut).bodies;
    // The piece's 120 faces, shapes unknown: 120 × 30 = 3,600 units, × 1 ms × 4 = 14,400 ms.
    const view = client.call("body_view", piece);
    assert.equal(keptAfter(t, worker, 14_400 * 0.9), true);
    assert.equal(keptAfter(t, worker, 14_400 * 0.2), false);
    await assert.rejects(view, (e: KernelError) => e.kind === "timed-out");
  }));

test("a boolean's limit at 1.1 × lets it go: it alone took too long", (t) =>
  withFakeWorker(async (client, worker) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    worker.ready(1);
    client.call("body_build", ngon(1000));
    worker.answer(1, 1);
    client.call("body_build", ngon(1000));
    worker.answer(2, 2);
    await Promise.resolve();
    const cut = client.call("body_boolean", 1, [2], "subtract");
    assert.equal(keptAfter(t, worker, 137_700 * 1.1), false);
    await assert.rejects(cut, (e: KernelError) => e.kind === "timed-out" && e.message === KERNEL_TOOK_TOO_LONG);
  }));

test("a slice's progress reaches the listeners while its call waits, and stops with the answer or the listener", () =>
  withFakeWorker(async (client, worker) => {
    worker.ready(1);
    const heard: number[] = [];
    const stop = client.onProgress((p) => heard.push(p.fraction));
    const stl = new Uint8Array(84);
    const sliced = client.call("slice_stl", stl, 0.2, 2, 15, "normal");
    const say = (id: number, fraction: number) => worker.onmessage?.({ data: { id, progress: { fraction, stage: "walls", done: 1, total: 2 } } });
    say(1, 0.25);
    say(1, 0.5);
    // Another call's id (never sent) is not this slice's: not heard.
    say(7, 0.9);
    worker.answer(1, { layers: 1 });
    await sliced;
    // After the answer a late report says nothing.
    say(1, 0.75);
    assert.deepEqual(heard, [0.25, 0.5]);
    // Once stopped, a second slice's reports go nowhere.
    stop();
    const again = client.call("slice_stl", stl, 0.2, 2, 15, "normal");
    say(2, 0.3);
    worker.answer(2, {});
    await again;
    assert.deepEqual(heard, [0.25, 0.5]);
  }));

test("stopping the slices lets the kernel go only while one waits: the slice fails as stopped, the calls behind it as restarted, the design hears once (slicer hunt 11-04, ui 3)", () =>
  withFakeWorker(async (client, old) => {
    old.ready(1);
    let heard = 0;
    client.onRestart(() => heard++);
    // Nothing slicing: nothing is stopped, the kernel is kept.
    const count = client.call("body_count");
    assert.equal(client.stopSlicing(), false);
    assert.equal(old.terminated, false);
    old.answer(1, 0);
    assert.equal(await count, 0);
    // A slice running, an edit's call waiting behind it.
    const made = FakeWorker.made;
    const sliced = client.call("print_file_stl", new Uint8Array(84), 0.2, 2, 15, "tree", "textured", "standard", true, false);
    const edit = client.call("body_build", { box: { width: 1, depth: 1, height: 1 } });
    assert.equal(client.stopSlicing(), true);
    await assert.rejects(sliced, (e: KernelError) => e instanceof KernelError && e.message === KERNEL_SLICE_STOPPED);
    await assert.rejects(edit, (e: KernelError) => e.message === KERNEL_RESTARTED);
    assert.equal(old.terminated, true);
    assert.equal(FakeWorker.made, made + 1);
    assert.equal(heard, 1);
    // The fresh kernel answers at once: nothing waits behind the stopped slice.
    const fresh = FakeWorker.last;
    fresh.ready(1);
    const next = client.call("body_count");
    assert.deepEqual(fresh.posted, [{ id: 4, op: "body_count", args: [] }]);
    fresh.answer(4, 0);
    assert.equal(await next, 0);
    // A slice waiting behind another call is stopped too (the plain slice after the file's).
    const first = client.call("body_count");
    const queued = client.call("slice_stl", new Uint8Array(84), 0.2, 2, 15, "off");
    assert.equal(client.stopSlicing(), true);
    await assert.rejects(first, (e: KernelError) => e.message === KERNEL_RESTARTED);
    await assert.rejects(queued, (e: KernelError) => e.message === KERNEL_SLICE_STOPPED);
    assert.equal(heard, 2);
  }));

test("the worker's progress poster sends a stage's reports at most every PROGRESS_EVERY_MS, but every new stage and the end at once", () => {
  const sent: { id: number; progress: { fraction: number; stage: string } }[] = [];
  let t = 1000;
  const told = progressPoster(5, (m) => sent.push(m), () => t);
  told(0.1, "walls", 0, 10); // first: sent
  t += PROGRESS_EVERY_MS - 1;
  told(0.13, "walls", 1, 10); // 99 ms later, same stage: dropped
  t += 1;
  told(0.16, "walls", 2, 10); // 100 ms after the last sent: sent
  t += 1;
  told(0.4, "infill", 1, 1); // a new stage: sent at once
  told(0.95, "file", 0, 1); // and another
  told(1, "file", 1, 1); // the end, 0 ms later: sent
  assert.deepEqual(
    sent.map((m) => [m.id, m.progress.stage, m.progress.fraction]),
    [
      [5, "walls", 0.1],
      [5, "walls", 0.16],
      [5, "infill", 0.4],
      [5, "file", 0.95],
      [5, "file", 1],
    ],
  );
});

test("stopping the calls lets the kernel go only while one waits: a boolean fails as stopped, every other call as restarted, the design hears once (robot arm join, 2026-12-11)", () =>
  withFakeWorker(async (client, old) => {
    old.ready(1);
    let heard = 0;
    client.onRestart(() => heard++);
    // Nothing waiting: nothing is stopped, the kernel is kept.
    assert.equal(client.stopCalls(), false);
    assert.equal(old.terminated, false);
    // A body being built (the check builds the design first): stopped too, as restarted.
    const count = client.call("body_count");
    assert.equal(client.stopCalls(), true);
    await assert.rejects(count, (e: KernelError) => e.message === KERNEL_RESTARTED);
    assert.equal(old.terminated, true);
    assert.equal(heard, 1);
    old = FakeWorker.last;
    old.ready(1);
    // Two bodies built (the kernel's 11 and 12, the app's 1 and 2); a Combine's boolean of them running, a call waiting behind it.
    const a = client.call("body_build", { box: { width: 10, depth: 10, height: 10 } });
    old.answer(2, 11);
    const b = client.call("body_build", CUBE_MOVED);
    old.answer(3, 12);
    assert.deepEqual([await a, await b], [1, 2]);
    const made = FakeWorker.made;
    const joined = client.call("body_boolean", 1, [2], "union");
    const view = client.call("body_count");
    assert.equal(client.stopCalls(), true);
    await assert.rejects(joined, (e: KernelError) => e instanceof KernelError && e.message === KERNEL_BOOLEAN_STOPPED);
    await assert.rejects(view, (e: KernelError) => e.message === KERNEL_RESTARTED);
    assert.equal(old.terminated, true);
    assert.equal(FakeWorker.made, made + 1);
    assert.equal(heard, 2);
    // The fresh kernel is not stopped again with nothing waiting.
    FakeWorker.last.ready(1);
    assert.equal(client.stopCalls(), false);
    assert.equal(FakeWorker.last.terminated, false);
  }));

test("build times (Ben, 2026-12-11): each answer's worker time is told, with its call, before the answer is handed on", () =>
  withFakeWorker(async (client, worker) => {
    const heard: { op: string; args: readonly unknown[]; ms: number }[] = [];
    const order: string[] = [];
    const stop = client.onTimed((c) => {
      heard.push(c);
      order.push(`timed ${c.op}`);
    });
    const lines: never[] = [];
    const built = client.call("sketch_outline", lines, [], []).then(() => order.push("answered sketch_outline"));
    const count = client.call("body_count");
    const refused = client.call("kernel_version");
    worker.reply({ id: 1, ok: true, value: { loops: [] }, ms: 12.5 });
    await built; // told, then answered
    // A worker from before build times says no time: nothing is told, the answer comes all the same.
    worker.reply({ id: 2, ok: true, value: 3 });
    // A refusal took time too; a time that is not a time (negative, not finite) is not told.
    worker.reply({ id: 3, ok: false, error: { kind: "internal", inputs: [], message: "no" }, ms: 4 });
    assert.equal(await count, 3);
    await assert.rejects(refused);
    assert.deepEqual(heard.map((c) => [c.op, c.ms]), [["sketch_outline", 12.5], ["kernel_version", 4]]);
    // The very values it was called with, so the rebuild can tell whose call it was.
    assert.equal(heard[0].args[0], lines);
    assert.deepEqual(order.slice(0, 2), ["timed sketch_outline", "answered sketch_outline"]);
    const late = client.call("body_count");
    worker.reply({ id: 4, ok: true, value: 1, ms: -1 });
    await late;
    const inf = client.call("body_count");
    worker.reply({ id: 5, ok: true, value: 1, ms: Number.POSITIVE_INFINITY });
    await inf;
    assert.equal(heard.length, 2);
    // A listener that throws never stops an answer; one that stopped listening hears nothing more.
    const stopBad = client.onTimed(() => {
      throw new Error("broken listener");
    });
    const after = client.call("body_count");
    worker.reply({ id: 6, ok: true, value: 9, ms: 1 });
    assert.equal(await after, 9);
    stopBad();
    stop();
    const quiet = client.call("body_count");
    worker.reply({ id: 7, ok: true, value: 9, ms: 1 });
    await quiet;
    assert.equal(heard.length, 3);
  }));
