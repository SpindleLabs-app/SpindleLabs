// The demo tour's early stress test (2026-12-11): a TestLab stress test started before step 12 asks for it, kept in the
// kernel client, and handed to the step's own Run only when that Run sends the very same test on a body made the very
// same way by the same kernel. Anything else runs as it always did.
// Run with `npm test` (Node's built-in test runner).
import assert from "node:assert/strict";
import { test } from "node:test";
import { BodyContents, exactWords } from "../src/kernel/body-contents.ts";
import { KERNEL_TEST_STOPPED, KernelClient, KernelError } from "../src/kernel/kernel-client.ts";
import type { StressTest, StressTestResult } from "../src/kernel/kernel-types.ts";

test("exact words: the same value whatever the key order; any other value, however close, is other words", () => {
  assert.equal(exactWords({ a: 1, b: [2, { c: "x" }] }), exactWords({ b: [2, { c: "x" }], a: 1 }));
  const apart: [unknown, unknown][] = [
    [0, -0],
    [0.1 + 0.2, 0.3],
    [1, 1 + Number.EPSILON],
    [5e-324, 0],
    [NaN, null],
    [Infinity, -Infinity],
    [{ a: undefined }, {}],
    [{ a: null }, {}],
    [[1, 2], new Float64Array([1, 2])],
    [new Float32Array([1]), new Float64Array([1])],
    ["1", 1],
    [true, 1],
    [[], {}],
    [[[1], 2], [1, [2]]],
    [{ "a,b": 1 }, { a: 1, b: 1 }],
  ];
  for (const [x, y] of apart) assert.notEqual(exactWords(x), exactWords(y), `${String(x)} and ${String(y)} must not read the same`);
  // Each double is written so that it reads back as itself (seeded: 2,000 random doubles from their bits).
  let seed = 0x9e3779b9;
  const rand = () => ((seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0), seed);
  const bits = new DataView(new ArrayBuffer(8));
  for (let i = 0; i < 2000; i++) {
    bits.setUint32(0, rand());
    bits.setUint32(4, rand());
    const x = bits.getFloat64(0);
    const words = exactWords(x);
    assert.ok(Object.is(words === "-0" ? -0 : Number(words), x), `${x} reads back as itself`);
  }
  assert.throws(() => exactWords(() => 1), /can't be written exactly/);
});

test("body contents: the same calls on the same bodies give the same number; any other call, value, piece or input another", () => {
  const c = new BodyContents();
  c.made(1, "build", [], [{ box: { width: 1, depth: 2, height: 3 } }]);
  c.made(2, "build", [], [{ box: { height: 3, depth: 2, width: 1 } }]);
  assert.equal(c.of(1), c.of(2), "the same spec, written in another order");
  c.made(3, "build", [], [{ box: { width: 1 + Number.EPSILON, depth: 2, height: 3 } }]);
  assert.notEqual(c.of(3), c.of(1));
  c.made(4, "move", [1], [[{ by: [1, 0, 0] }]]);
  c.made(5, "move", [2], [[{ by: [1, 0, 0] }]]);
  c.made(6, "move", [3], [[{ by: [1, 0, 0] }]]);
  assert.equal(c.of(4), c.of(5), "the same move of the same body");
  assert.notEqual(c.of(6), c.of(4), "the same move of another body");
  c.made(7, "boolean", [4, 1], ["union"], 0);
  c.made(8, "boolean", [5, 2], ["union"], 0);
  c.made(9, "boolean", [5, 2], ["union"], 1);
  c.made(10, "boolean", [1, 4], ["union"], 0);
  c.made(11, "chamfer", [5], [[1, 2], { distance: 1 }, false]);
  assert.equal(c.of(7), c.of(8));
  assert.notEqual(c.of(9), c.of(7), "another piece of the answer");
  assert.notEqual(c.of(10), c.of(7), "the tools in another order");
  assert.notEqual(c.of(11), c.of(5), "another op");
  // A body made from one this file doesn't know has no number: it can never match anything.
  c.made(12, "move", [99], [[]]);
  assert.equal(c.of(12), undefined);
});

test("body contents: a number lives while anything holds it, its inputs with it; once nothing does, it is never given again", () => {
  const c = new BodyContents();
  c.made(1, "build", [], ["spec"]);
  c.made(2, "move", [1], ["m"]);
  const moved = c.of(2)!;
  c.keep(moved); // an answer kept for it
  c.forget(1);
  c.forget(2);
  assert.equal(c.size, 2, "the kept answer holds the moved body's recipe and the build it came from");
  c.made(3, "build", [], ["spec"]);
  c.made(4, "move", [3], ["m"]);
  assert.equal(c.of(4), moved, "a rebuild of the same body, after every handle went, gets the kept number");
  c.release(moved);
  c.forget(3);
  c.forget(4);
  assert.equal(c.size, 0, "nothing is kept once nothing holds it");
  c.made(5, "build", [], ["spec"]);
  c.made(6, "move", [5], ["m"]);
  assert.ok(c.of(6)! > moved, "a number that went is never given again");
  // Forgetting a handle twice, or one never made, changes nothing.
  c.forget(6);
  c.forget(6);
  c.forget(42);
  assert.equal(c.size, 1);
});

/** A stand-in for the browser's Worker (as kernel-client.test.ts's): records what is posted, answers by hand. */
class FakeWorker {
  static last: FakeWorker;
  terminated = false;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { message?: string; preventDefault(): void }) => void) | null = null;
  posted: { id: number; op: string; args: unknown[] }[] = [];
  constructor() {
    FakeWorker.last = this;
  }
  terminate() {
    this.terminated = true;
  }
  postMessage(m: { id: number; op: string; args: unknown[] }) {
    this.posted.push(m);
  }
  answer(id: number, value: unknown) {
    this.onmessage?.({ data: { id, ok: true, value } });
  }
  stage(id: number, testStage: string) {
    this.onmessage?.({ data: { id, testStage } });
  }
  trap(id: number) {
    this.onmessage?.({ data: { id, ok: false, error: { kind: "internal", inputs: [], message: "unreachable" }, stopped: true } });
  }
  /** The last call posted of `op`. */
  lastOf(op: string) {
    return [...this.posted].reverse().find((m) => m.op === op)!;
  }
  count(op: string) {
    return this.posted.filter((m) => m.op === op).length;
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

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const SPEC = { box: { width: 10, depth: 20, height: 5 } };
const STUDY: StressTest = { youngsModulus: 2100, poissonsRatio: 0.38, strength: 50, held: [1, 2], loads: [{ faces: [3], force: [0, 0, 4] }], size: 5.33 };
const ANSWER = { verdict: "the kernel's own answer" } as unknown as StressTestResult;

/** A body built on the fake worker: the call, answered with the kernel's number `kernelNumber`. */
async function build(client: KernelClient, spec: unknown = SPEC, kernelNumber = 1): Promise<number> {
  const p = client.call("body_build", spec as never);
  FakeWorker.last.answer(FakeWorker.last.lastOf("body_build").id, kernelNumber);
  return p;
}

/** Starts the early test on `body` and answers its version ask with `version`; returns the early call's promise. */
async function startEarly(client: KernelClient, body: number, test: StressTest = STUDY, version = "0.33.110") {
  const w = FakeWorker.last;
  const started = client.startTestEarly(body, test);
  await tick();
  const v = w.posted.find((m) => m.op === "kernel_version" && !(m as { answered?: true }).answered);
  if (v) {
    (v as { answered?: true }).answered = true;
    w.answer(v.id, version);
  }
  await tick();
  return started;
}

test("the early test's answer goes to the next Run of the same test on a body made the same way, without asking the kernel again, once", () =>
  withFake(async (client) => {
    const w = FakeWorker.last;
    const first = await build(client);
    const early = startEarly(client, first);
    await tick();
    assert.equal(w.count("stress_test"), 1, "the early test was sent");
    w.answer(w.lastOf("stress_test").id, ANSWER);
    assert.equal(await early, true, "its answer is kept");
    // Step 12's Run: the design built again on its own body store (another handle, the same calls).
    const again = await build(client, { box: { height: 5, depth: 20, width: 10 } }, 7);
    assert.notEqual(again, first);
    const got = await client.call("stress_test", again, structuredClone(STUDY));
    assert.equal(got, ANSWER, "the kept answer, the kernel's own");
    assert.equal(w.count("stress_test"), 1, "nothing more was sent");
    // Used once: a second Run asks the kernel.
    const second = client.call("stress_test", again, STUDY);
    await tick();
    assert.equal(w.count("stress_test"), 2);
    w.answer(w.lastOf("stress_test").id, { verdict: "asked again" });
    assert.deepEqual(await second, { verdict: "asked again" });
  }));

test("any difference in the test, the body or the kernel misses, and the test runs as it always did", async () => {
  const cases: [string, (client: KernelClient) => Promise<{ body: number; test: StressTest }>][] = [
    ["a load one bit bigger", async (c) => ({ body: await build(c), test: { ...STUDY, loads: [{ faces: [3], force: [0, 0, 4 + 4 * Number.EPSILON] }] } })],
    ["another mesh size", async (c) => ({ body: await build(c), test: { ...STUDY, size: undefined } })],
    ["another held face", async (c) => ({ body: await build(c), test: { ...STUDY, held: [1, 3] } })],
    ["another material", async (c) => ({ body: await build(c), test: { ...STUDY, youngsModulus: 2100.0000000000005 } })],
    ["a body one bit wider", async (c) => ({ body: await build(c, { box: { width: 10.000000000000002, depth: 20, height: 5 } }), test: STUDY })],
    [
      "the same body moved",
      async (c) => {
        const b = await build(c);
        const p = c.call("body_move", b, [{ translate: [0, 0, 0] }] as never);
        FakeWorker.last.answer(FakeWorker.last.lastOf("body_move").id, 9);
        return { body: await p, test: STUDY };
      },
    ],
  ];
  for (const [what, make] of cases)
    await withFake(async (client) => {
      const w = FakeWorker.last;
      const early = startEarly(client, await build(client));
      await tick();
      w.answer(w.lastOf("stress_test").id, ANSWER);
      assert.equal(await early, true);
      const { body, test: t } = await make(client);
      const run = client.call("stress_test", body, t);
      await tick();
      assert.equal(w.count("stress_test"), 2, `${what}: sent to the kernel`);
      w.answer(w.lastOf("stress_test").id, { fresh: true });
      assert.deepEqual(await run, { fresh: true }, what);
    });
  // Another kernel: the worker was let go (a trap) and its fresh one says another version.
  await withFake(async (client) => {
    const early = startEarly(client, await build(client));
    await tick();
    FakeWorker.last.answer(FakeWorker.last.lastOf("stress_test").id, ANSWER);
    assert.equal(await early, true);
    const other = client.call("body_count");
    FakeWorker.last.trap(FakeWorker.last.lastOf("body_count").id);
    await assert.rejects(other);
    const w = FakeWorker.last;
    const body = await build(client);
    const run = client.call("stress_test", body, STUDY);
    await tick();
    w.answer(w.lastOf("kernel_version").id, "0.33.111");
    await tick();
    assert.equal(w.count("stress_test"), 1, "another kernel version: sent");
    w.answer(w.lastOf("stress_test").id, { fresh: true });
    assert.deepEqual(await run, { fresh: true });
  });
  // The same version after a restart is the same kernel: the kept answer still goes.
  await withFake(async (client) => {
    const early = startEarly(client, await build(client));
    await tick();
    FakeWorker.last.answer(FakeWorker.last.lastOf("stress_test").id, ANSWER);
    assert.equal(await early, true);
    const other = client.call("body_count");
    FakeWorker.last.trap(FakeWorker.last.lastOf("body_count").id);
    await assert.rejects(other);
    const w = FakeWorker.last;
    const run = client.call("stress_test", await build(client), STUDY);
    await tick();
    w.answer(w.lastOf("kernel_version").id, "0.33.110");
    assert.equal(await run, ANSWER);
    assert.equal(w.count("stress_test"), 0);
  });
});

test("a body freed after the early test still matches its rebuild: the kept answer holds what it was made of", () =>
  withFake(async (client) => {
    const w = FakeWorker.last;
    const first = await build(client);
    const early = startEarly(client, first);
    await tick();
    w.answer(w.lastOf("stress_test").id, ANSWER);
    assert.equal(await early, true);
    const freed = client.call("body_free", first);
    w.answer(w.lastOf("body_free").id, undefined);
    await freed;
    await tick();
    const again = await build(client, SPEC, 3);
    assert.equal(await client.call("stress_test", again, STUDY), ANSWER);
  }));

test("while the early test works its stages are heard by no one; a Run that joins it hears the stage it is at, then the rest", () =>
  withFake(async (client) => {
    const w = FakeWorker.last;
    const heard: string[] = [];
    client.onTestProgress((s) => heard.push(s));
    const early = startEarly(client, await build(client));
    await tick();
    const id = w.lastOf("stress_test").id;
    assert.equal(client.earlyTestStage(), null, "no stage yet");
    w.stage(id, "meshing");
    w.stage(id, "solving");
    assert.deepEqual(heard, [], "nothing is said while no one asked");
    assert.equal(client.earlyTestStage(), "solving", "the stage it is at, for the tour to say");
    const run = client.call("stress_test", await build(client, SPEC, 2), STUDY);
    await tick();
    assert.deepEqual(heard, ["solving"], "the Run hears the stage the test is at, at once");
    assert.equal(client.earlyTestStage(), null, "the Run's own now");
    assert.equal(w.count("stress_test"), 1, "and waits on it rather than sending its own");
    w.stage(id, "stresses");
    assert.deepEqual(heard, ["solving", "stresses"]);
    w.answer(id, ANSWER);
    assert.equal(await run, ANSWER);
    assert.equal(await early, true);
  }));

test("dropping the early test lets the kernel go only while it works and no Run waits on it", async () => {
  // Working, no Run: stopped (the kernel let go, as TestLab's Cancel does), and it says it kept nothing.
  await withFake(async (client) => {
    const w = FakeWorker.last;
    let restarts = 0;
    client.onRestart(() => restarts++);
    const early = startEarly(client, await build(client));
    await tick();
    const id = w.lastOf("stress_test").id;
    client.dropEarlyTest();
    assert.equal(w.terminated, true);
    assert.equal(restarts, 1);
    assert.equal(await early, false);
    // A late answer from the let-go kernel is never taken; a Run now asks the fresh one.
    w.answer(id, ANSWER);
    const fresh = FakeWorker.last;
    assert.notEqual(fresh, w);
    const run = client.call("stress_test", await build(client), STUDY);
    await tick();
    assert.equal(fresh.count("stress_test"), 1);
    fresh.answer(fresh.lastOf("stress_test").id, { fresh: true });
    assert.deepEqual(await run, { fresh: true });
  });
  // Done: nothing is stopped, the answer is let go.
  await withFake(async (client) => {
    const w = FakeWorker.last;
    const early = startEarly(client, await build(client));
    await tick();
    w.answer(w.lastOf("stress_test").id, ANSWER);
    assert.equal(await early, true);
    client.dropEarlyTest();
    assert.equal(w.terminated, false);
    const run = client.call("stress_test", await build(client), STUDY);
    await tick();
    assert.equal(w.count("stress_test"), 2, "the dropped answer is not used");
    w.answer(w.lastOf("stress_test").id, { fresh: true });
    await run;
  });
  // Joined by a Run: it is the Run's now (only TestLab's own Cancel stops it).
  await withFake(async (client) => {
    const w = FakeWorker.last;
    const early = startEarly(client, await build(client));
    await tick();
    const run = client.call("stress_test", await build(client), STUDY);
    await tick();
    client.dropEarlyTest();
    assert.equal(w.terminated, false);
    w.answer(w.lastOf("stress_test").id, ANSWER);
    assert.equal(await run, ANSWER);
    assert.equal(await early, true);
  });
  // Nothing started: nothing happens.
  await withFake(async (client) => {
    client.dropEarlyTest();
    assert.equal(FakeWorker.last.terminated, false);
  });
});

test("a Run joined to the early test is stopped by TestLab's Cancel, in TestLab's words", () =>
  withFake(async (client) => {
    const w = FakeWorker.last;
    void startEarly(client, await build(client));
    await tick();
    const run = client.call("stress_test", await build(client), STUDY);
    await tick();
    assert.equal(client.stopTesting(), true);
    await assert.rejects(run, (e: KernelError) => e.message === KERNEL_TEST_STOPPED);
    assert.equal(w.terminated, true);
  }));

test("an early test the kernel refuses, or one whose kernel traps, keeps nothing: the Run asks again", () =>
  withFake(async (client) => {
    const w = FakeWorker.last;
    const early = startEarly(client, await build(client));
    await tick();
    w.onmessage?.({ data: { id: w.lastOf("stress_test").id, ok: false, error: { kind: "invalid-input", inputs: [], message: "too thin" } } });
    assert.equal(await early, false);
    const run = client.call("stress_test", await build(client), STUDY);
    await tick();
    assert.equal(w.count("stress_test"), 2);
    w.answer(w.lastOf("stress_test").id, ANSWER);
    await run;
    const again = startEarly(client, await build(client));
    await tick();
    FakeWorker.last.trap(FakeWorker.last.lastOf("stress_test").id);
    assert.equal(await again, false);
  }));

test("an early test on a body whose making this client didn't follow is never started", () =>
  withFake(async (client) => {
    assert.equal(await client.startTestEarly(12345, STUDY), false);
    assert.equal(FakeWorker.last.count("stress_test"), 0);
  }));

test("a later early test replaces the one before (stopped if it still works)", () =>
  withFake(async (client) => {
    const w = FakeWorker.last;
    const one = startEarly(client, await build(client));
    await tick();
    w.answer(w.lastOf("stress_test").id, ANSWER);
    assert.equal(await one, true);
    const other = { ...STUDY, size: 4 };
    const two = startEarly(client, await build(client), other);
    await tick();
    w.answer(w.lastOf("stress_test").id, { second: true });
    assert.equal(await two, true);
    // The first one's answer is gone: its test runs again; the second's is kept.
    const body = await build(client);
    assert.deepEqual(await client.call("stress_test", body, other), { second: true });
    const first = client.call("stress_test", body, STUDY);
    await tick();
    assert.equal(w.count("stress_test"), 3);
    w.answer(w.lastOf("stress_test").id, ANSWER);
    await first;
  }));
