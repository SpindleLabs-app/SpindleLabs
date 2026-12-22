// A design left behind by another project (left-behind.ts), over the app's own
// KernelClient on a stand-in worker: one that answers one call at a time, each
// body build after `BUILD_MS`, as the real kernel's worker does.
import { test } from "node:test";
import assert from "node:assert/strict";
import { KernelClient, type KernelRequest, type KernelResponse } from "@fission/core";
import { insertPreset, partDocument, type DesignDocument } from "../src/document.ts";
import { leavable } from "../src/left-behind.ts";
import { BodyCache, rebuildTimeline } from "../src/rebuild.ts";
import { BOX_VIEW } from "./views.ts";

const GRACE_MS = 40;
const BUILD_MS = 30;

class SlowWorker {
  static all: SlowWorker[] = [];
  onmessage: ((e: { data: KernelResponse | { ready: true; unitMs: number } }) => void) | null = null;
  onerror: unknown = null;
  builds = 0;
  next = 1;
  gone = false;
  queue = Promise.resolve();
  constructor() {
    SlowWorker.all.push(this);
    queueMicrotask(() => this.onmessage?.({ data: { ready: true, unitMs: 1 } }));
  }
  terminate() {
    this.gone = true;
  }
  postMessage({ id, op }: KernelRequest) {
    this.queue = this.queue.then(async () => {
      if (this.gone) return;
      if (op === "body_build") {
        this.builds++;
        await new Promise((r) => setTimeout(r, BUILD_MS));
      }
      this.onmessage?.({ data: { id, ok: true, value: op === "body_build" ? this.next++ : op === "body_view" ? BOX_VIEW : null } });
    });
  }
}

/** A design of `n` boxes of different sizes. */
function boxes(n: number, from = 1): DesignDocument {
  let doc = partDocument("box", from, 1, 1);
  for (let i = 1; i < n; i++) doc = insertPreset(doc, "box", from + i, 1, 1).doc;
  return doc;
}

function app() {
  SlowWorker.all = [];
  (globalThis as { Worker?: unknown }).Worker = SlowWorker;
  const kernel = new KernelClient();
  let restarts = 0;
  kernel.onRestart(() => restarts++);
  return { kernel, restarts: () => restarts };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("a big design left behind mid-build: its kernel is let go after the grace, and the next project's calls are answered by a fresh one", async () => {
  const { kernel, restarts } = app();
  const calls = leavable(kernel, GRACE_MS);
  const cache = new BodyCache(calls);
  // 100 builds of 30 ms on one worker: 3 s of work.
  const old = rebuildTimeline(boxes(100), cache, calls).catch(() => "left");
  await wait(5);
  calls.leave();
  void cache.close();
  const started = performance.now();
  // The next project builds, and once more on the fresh kernel, as Design's own heal does.
  const next = new BodyCache(kernel);
  const healed = new Promise<void>((done) => kernel.onRestart(() => (next.forget(), done())));
  void rebuildTimeline(boxes(1, 500), next, kernel).catch(() => {});
  await healed;
  const build = await rebuildTimeline(boxes(1, 500), next, kernel);
  // Grace 40 ms + one 30 ms build; behind the old calls it would be 3 s.
  assert.ok(performance.now() - started < 1000, `built after ${performance.now() - started} ms`);
  assert.deepEqual(Object.values(build.results).map((r) => r.status), ["built"]);
  assert.equal(restarts(), 1);
  assert.equal(SlowWorker.all[1].builds, 1, "nothing of the design left behind reached the fresh kernel");
  await old;
  await assert.rejects(calls.call("body_count"), /./, "nothing more is asked for it");
});

test("a design whose calls end within the grace, or that waits for none, keeps the kernel", async () => {
  const { kernel, restarts } = app();
  const calls = leavable(kernel, GRACE_MS * 5);
  const cache = new BodyCache(calls);
  await rebuildTimeline(boxes(2), cache, calls);
  // One 30 ms build left behind, well inside a 200 ms grace.
  const last = calls.call("body_build", { box: { width: 3, depth: 1, height: 1 } });
  calls.leave();
  await last;
  void cache.close();
  await wait(GRACE_MS * 6);
  assert.equal(restarts(), 0);
  const idle = leavable(kernel, 0);
  idle.leave();
  await wait(5);
  assert.equal(restarts(), 0);
});

test("the next project's own calls never count as left behind", async () => {
  const { kernel, restarts } = app();
  const calls = leavable(kernel, GRACE_MS);
  const cache = new BodyCache(calls);
  await rebuildTimeline(boxes(1), cache, calls);
  calls.leave();
  const next = new BodyCache(kernel);
  // Five 30 ms builds: still going when a grace would end.
  const building = rebuildTimeline(boxes(5, 700), next, kernel);
  void cache.close(); // its frees wait behind them
  await building;
  assert.equal(restarts(), 0);
});
