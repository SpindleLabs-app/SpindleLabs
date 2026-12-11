// Build times on the real kernel (Ben, 2026-12-11; workspaces/design src/build-times.ts): the robot arm example
// (272 items) rebuilt with and without timing gives the same results, every item built gets a time, and the kernel
// time put down to the items adds up to the time the kernel spent. The kernel here answers one call at a time, in
// the order sent, as the app's worker does, timing each call as the worker does.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import type { KernelCalls, KernelOps, TimedCall } from "@fission/core";
import { BodyCache, BuildTimes, ItemTiming, rebuildTimeline, readDesignDocument } from "@fission/design";
import { nodeKernel } from "../src/node-kernel.ts";

/** `inner` behind a queue: one call at a time, in order, each timed and told to the listeners before it is answered. */
function workerLike(inner: KernelCalls): KernelCalls & { heard: TimedCall[] } {
  const listeners = new Set<(c: TimedCall) => void>();
  const heard: TimedCall[] = [];
  let line: Promise<unknown> = Promise.resolve();
  const call = ((op: keyof KernelOps, ...args: unknown[]) => {
    const answer = line.then(async () => {
      await new Promise((r) => setImmediate(r)); // a message's round trip: the page runs meanwhile
      const start = performance.now();
      let value: unknown;
      let error: unknown;
      try {
        value = await (inner.call as (op: string, ...a: unknown[]) => Promise<unknown>)(op, ...args);
      } catch (e) {
        error = e;
      }
      const told = { op, args, ms: performance.now() - start };
      heard.push(told);
      for (const l of listeners) l(told);
      if (error !== undefined) throw error;
      return value;
    });
    line = answer.catch(() => {});
    return answer;
  }) as KernelCalls["call"];
  return {
    call,
    heard,
    onTimed: (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
  };
}

const robotArm = () => {
  const project = JSON.parse(readFileSync(new URL("../../../workspaces/design/src/samples/robot-arm.spindle", import.meta.url), "utf8")) as { workspaces: { design: unknown } };
  return readDesignDocument(project.workspaces.design);
};

test("the robot arm builds the same with build times as without, and every item built has a time that adds up", async () => {
  const doc = robotArm();
  assert.ok(doc.timeline.features.length >= 272, "the 272-item example");
  const plainKernel = workerLike(nodeKernel());
  const plain = await rebuildTimeline(doc, new BodyCache(plainKernel), plainKernel);
  const kernel = workerLike(nodeKernel());
  const cache = new BodyCache(kernel);
  const timing = new ItemTiming(() => performance.now());
  const timed = await rebuildTimeline(doc, cache, kernel, undefined, timing);
  // The same result for every item, and the same bodies from the same specs.
  assert.deepEqual(timed.order, plain.order);
  for (const id of plain.order) assert.equal(timed.results[id].status, plain.results[id].status, id);
  assert.deepEqual(Object.keys(timed.bodies).sort(), Object.keys(plain.bodies).sort());
  for (const [id, b] of Object.entries(plain.bodies)) assert.deepEqual(timed.bodies[id].spec, b.spec, id);
  // Every built item has a time; together the items hold the kernel's time on every call but the frees and hides
  // after the loop (nobody's), and never more than the kernel spent.
  const times = new BuildTimes();
  times.record(timed, timing.times());
  const builtIds = timed.order.filter((id) => timed.results[id].status === "built");
  assert.ok(builtIds.length > 200);
  for (const id of builtIds) assert.ok(times.ms(id) !== undefined && times.ms(id)! >= 0, id);
  const kernelSum = [...timing.times().values()].reduce((a, m) => a + m.kernel, 0);
  const all = kernel.heard.reduce((a, c) => a + c.ms, 0);
  const tidying = kernel.heard.filter((c) => c.op === "body_free" || c.op === "body_hide").reduce((a, c) => a + c.ms, 0);
  assert.ok(kernelSum <= all + 1e-6, `${kernelSum} put down, ${all} spent`);
  assert.ok(kernelSum >= all - tidying - 1e-6, `${kernelSum} put down, ${all - tidying} spent building`);
  // Rebuilt unchanged on the same cache: the bodies come from the cache, so those items keep their first times.
  const again = new ItemTiming(() => performance.now());
  const second = await rebuildTimeline(doc, cache, kernel, undefined, again);
  const before = new Map(builtIds.map((id) => [id, times.ms(id)]));
  times.record(second, again.times());
  const kept = builtIds.filter((id) => again.times().get(id)?.calls === 0 && second.bodies[`body:${id}`] !== undefined);
  assert.ok(kept.length > 0, "some bodies came from the cache");
  for (const id of kept) assert.equal(times.ms(id), before.get(id), id);
});
