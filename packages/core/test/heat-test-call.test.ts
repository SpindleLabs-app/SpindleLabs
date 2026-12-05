// TestLab H4: the heat test through the kernel bridge (kernel-client.ts): sent with the kernel's own body number,
// refused for a body the client doesn't know, its stages heard while it waits, stopped by stopTesting like the stress
// test, and timed by the body's box (time-limit.ts, heatUnits). Each worked by hand on a worker the test answers.
import assert from "node:assert/strict";
import { test } from "node:test";
import { isTest, KERNEL_RESTARTED, KERNEL_TEST_STOPPED, KernelClient, KernelError, UNKNOWN_BODY_WORDS, type KernelResponse } from "../src/kernel/kernel-client.ts";
import { callUnits, heatUnits, stressUnits, STRESS_WORST_UNITS } from "../src/kernel/time-limit.ts";
import type { HeatTest } from "../src/kernel/kernel-types.ts";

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
  reply(data: KernelResponse | Record<string, unknown>) {
    this.onmessage?.({ data });
  }
  postMessage(m: { id: number; op: string; args: unknown[] }) {
    this.posted.push(m);
  }
  answerLast(value: unknown) {
    this.onmessage?.({ data: { id: this.posted.at(-1)!.id, ok: true, value } });
  }
  ready(unitMs?: number) {
    this.onmessage?.({ data: unitMs === undefined ? { ready: true } : { ready: true, unitMs } });
  }
}

async function withFakeWorker(fn: (client: KernelClient, worker: FakeWorker) => Promise<void>) {
  const g = globalThis as { Worker?: unknown };
  const real = g.Worker;
  g.Worker = FakeWorker;
  try {
    await fn(new KernelClient(), FakeWorker.last);
  } finally {
    g.Worker = real;
  }
}

/** A 10 mm cube held at 100 °C on face 0 and cooled by still air on face 1. */
const HEAT: HeatTest = { conductivity: 0.182, held: [{ faces: [0], temperature: 100 }], cooled: [{ faces: [1], coefficient: 10, ambient: 20 }] };

async function build(client: KernelClient, worker: FakeWorker, body: number) {
  const p = client.call("body_build", { box: { width: 10, depth: 10, height: 10 } });
  worker.answerLast(body);
  return p;
}

test("a heat test is sent with the kernel's own number for the body, the test as given", () =>
  withFakeWorker(async (client, worker) => {
    worker.ready(1);
    // The kernel numbers the box 41; the app knows it as 1.
    const b = await build(client, worker, 41);
    assert.equal(b, 1);
    const run = client.call("heat_test", b, HEAT);
    assert.deepEqual(worker.posted.at(-1), { id: 2, op: "heat_test", args: [41, HEAT] });
    worker.answerLast("answer");
    assert.equal(await run, "answer");
  }));

test("a heat test on a body the client doesn't know is refused before sending, in the kernel's words", () =>
  withFakeWorker(async (client, worker) => {
    worker.ready(1);
    const sent = worker.posted.length;
    await assert.rejects(client.call("heat_test", 7, HEAT), (e: KernelError) => e.kind === "unknown-body" && e.message === UNKNOWN_BODY_WORDS && e.inputs.length === 0);
    assert.equal(worker.posted.length, sent);
  }));

test("a heat test's stages reach the listeners while it waits", () =>
  withFakeWorker(async (client, worker) => {
    worker.ready(1);
    const b = await build(client, worker, 11);
    const heard: unknown[] = [];
    const off = client.onTestProgress((stage) => heard.push(stage));
    const run = client.call("heat_test", b, HEAT);
    const id = worker.posted.at(-1)!.id;
    worker.reply({ id, testStage: "meshing" });
    worker.reply({ id, testStage: "solving" });
    worker.reply({ id: 99, testStage: "flux" });
    assert.deepEqual(heard, ["meshing", "solving"]);
    off();
    worker.answerLast("done");
    assert.equal(await run, "done");
  }));

test("stopTesting stops a waiting heat test in its own words, the other calls with KERNEL_RESTARTED", () =>
  withFakeWorker(async (client, worker) => {
    worker.ready(1);
    assert.equal(isTest("heat_test"), true);
    assert.equal(isTest("stress_test"), true);
    assert.equal(isTest("body_view"), false);
    const b = await build(client, worker, 11);
    const run = client.call("heat_test", b, HEAT);
    const other = client.call("body_count");
    assert.equal(client.stopTesting(), true);
    await assert.rejects(run, (e: KernelError) => e.kind === "internal" && e.message === KERNEL_TEST_STOPPED);
    await assert.rejects(other, (e: KernelError) => e.kind === "internal" && e.message === KERNEL_RESTARTED);
    assert.equal(worker.terminated, true);
  }));

test("heat test units: the stress test's for the same box and size (see heatUnits), the worst before a view", () => {
  // Hand-worked: a 100 × 10 × 10 bar at the default size 5 mm: cells 20 · 2 · 2 = 80, 4 · 80 + 300 = 620 units.
  assert.equal(heatUnits([100, 10, 10]), 620);
  assert.equal(heatUnits([100, 10, 10], 2), stressUnits([100, 10, 10], 2));
  assert.equal(heatUnits(undefined), STRESS_WORST_UNITS);
  const sizeOf = () => ({ faces: 6, mesh: 1, sides: [100, 10, 10] as const });
  assert.equal(callUnits("heat_test", [1, HEAT], sizeOf), 620);
  assert.equal(callUnits("heat_test", [1, { ...HEAT, size: 2 }], sizeOf), stressUnits([100, 10, 10], 2));
  // A body whose size the app doesn't know (no view yet, or a handle that has gone): timed as the worst the default
  // size can give, as the stress test is, not left to the floor (the nightly mutation run found this unread on 4 Dec).
  const unknown = (h: number) => (h === 1 ? { faces: 6, mesh: 1, sides: [100, 10, 10] as const } : undefined);
  assert.equal(callUnits("heat_test", [9, HEAT], unknown), STRESS_WORST_UNITS);
  assert.ok(STRESS_WORST_UNITS > 620, "the worst is more than the bar's own units, so the two answers differ");
});
