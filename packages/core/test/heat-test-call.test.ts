// TestLab H4: the heat test through the kernel bridge (kernel-client.ts): sent with the kernel's own body number,
// refused for a body the client doesn't know, its stages heard while it waits, stopped by stopTesting like the stress
// test, and timed by the body's box (time-limit.ts, heatUnits). Each worked by hand on a worker the test answers.
import assert from "node:assert/strict";
import { test } from "node:test";
import { isTest, KERNEL_RESTARTED, KERNEL_TEST_STOPPED, KernelClient, KernelError, UNKNOWN_BODY_WORDS, type KernelResponse } from "../src/kernel/kernel-client.ts";
import { callUnits, heatUnits, HEAT_MOST_UNITS, stressUnits } from "../src/kernel/time-limit.ts";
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

test("heat test units (H4q): its own rule, by hand, the most before a view", () => {
  // Hand-worked: a 100 × 10 × 10 bar at the default size: max(10/2, √10200/60 = 1.68) = 5, under 10/1.5; cells
  // 20 · 2 · 2 = 80; 0.4 · 80 + 300 = 332 units.
  assert.equal(heatUnits([100, 10, 10]), 332);
  // At a named 2 mm: cells 50 · 5 · 5 = 1,250; 0.4 · 1,250 + 300 = 800.
  assert.equal(heatUnits([100, 10, 10], 2), 800);
  // The 100 × 60 × 4 plate at Fine's 1 mm: cells 100 · 60 · 4 = 24,000; 0.4 · 24,000 + 300 = 9,900.
  assert.equal(heatUnits([100, 60, 4], 1), 9900);
  // At 0.83 mm: (100/0.83)(60/0.83)(4/0.83) = 41,973.7 cells, 0.4 of it + 300 = 17,089: past the most, 15,000.
  assert.equal(heatUnits([100, 60, 4], 0.83), HEAT_MOST_UNITS);
  assert.equal(HEAT_MOST_UNITS, 15000);
  assert.equal(heatUnits(undefined), HEAT_MOST_UNITS);
  const sizeOf = () => ({ faces: 6, mesh: 1, sides: [100, 10, 10] as const });
  assert.equal(callUnits("heat_test", [1, HEAT], sizeOf), 332);
  assert.equal(callUnits("heat_test", [1, { ...HEAT, size: 2 }], sizeOf), 800);
  // A body whose size the app doesn't know (no view yet, or a handle that has gone): timed as the most, not left to the
  // floor (the nightly mutation run found this unread on 4 Dec).
  const unknown = (h: number) => (h === 1 ? { faces: 6, mesh: 1, sides: [100, 10, 10] as const } : undefined);
  assert.equal(callUnits("heat_test", [9, HEAT], unknown), HEAT_MOST_UNITS);
  assert.ok(HEAT_MOST_UNITS > 332, "the most is more than the bar's own units, so the two answers differ");
  // The stress test keeps its own rule: the same bar 4 · 80 + 300 = 620.
  assert.equal(stressUnits([100, 10, 10]), 620);
});

test("heat test units: at least twice every timed run (kernel 0.33.102, wasm in Node, 6 Dec)", () => {
  // Box sides, named size (none: the kernel's default), milliseconds, counted in the smallest warm calibration unit
  // seen on that machine (5.38 ms) so the units are the most a device could need. Four were refused (marked).
  const UNIT_MS = 5.38;
  const timed: [[number, number, number], number | undefined, number][] = [
    [[100, 10, 10], undefined, 294], [[100, 60, 4], undefined, 2456], [[100, 60, 4], 1, 18561], [[100, 60, 4], 0.83, 31450],
    [[100, 60, 2], undefined, 2598], [[100, 100, 2], undefined, 4981], [[100, 60, 1], undefined, 14755],
    // Refused: past 450,000 points while refining (Fine on 2 mm, Normal on 0.3 mm); the surface over its cap at once.
    [[100, 60, 2], 0.667, 5632], [[40, 30, 0.3], undefined, 14663], [[100, 60, 1], 0.333, 1], [[40, 30, 0.2], undefined, 1],
  ];
  for (const [sides, size, ms] of timed) assert.ok(heatUnits(sides, size) > 2 * (ms / UNIT_MS), `${sides} @${size}: ${heatUnits(sides, size)} against ${ms / UNIT_MS}`);
  // The slowest, 31,450 ms = 5,846 units, against the most: 15,000 / 5,846 = 2.57. At 2.5 · 5,846 = 14,615 the most
  // would still pass; at 2.4 times the slowest (as a planted cut of the most to 14,000) it would not reach the 2.5 asked.
  assert.ok(HEAT_MOST_UNITS >= 2.5 * (31450 / UNIT_MS));
});
