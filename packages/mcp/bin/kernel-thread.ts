// The kernel on its own thread for thread-kernel.ts: the messages of the
// app's kernel.worker.ts, over Node's worker_threads.

import { parentPort } from "node:worker_threads";
import { isTrap, kernelFailure, type KernelReady, type KernelRequest, type KernelResponse, type KernelTestProgress } from "../../core/src/kernel/kernel-client.ts";
import { calibrate } from "../../core/src/kernel/time-limit.ts";
import { nodeOps } from "../../testing/src/node-kernel.ts";

const port = parentPort!;
/** The call being answered, which a test's stages belong to. */
let current = 0;
const ops = nodeOps((testStage) => port.postMessage({ id: current, testStage } satisfies KernelTestProgress));

let unitMs: number | undefined;
try {
  unitMs = calibrate({ build: ops.body_build, boolean: ops.body_boolean, free: ops.body_free, now: () => performance.now() });
} catch {
  unitMs = undefined; // the client takes its default
}

port.on("message", ({ id, op, args }: KernelRequest) => {
  current = id;
  const start = performance.now();
  let reply: KernelResponse;
  try {
    reply = { id, ok: true, value: (ops[op] as (...a: unknown[]) => unknown)(...args) };
  } catch (e) {
    // A trap leaves this kernel unfit for another call: the client starts a fresh one.
    reply = { id, ok: false, error: kernelFailure(e), ...(isTrap(e) && { stopped: true as const }) };
  }
  reply.ms = performance.now() - start;
  port.postMessage(reply);
});
port.postMessage({ ready: true, ...(unitMs !== undefined && { unitMs }) } satisfies KernelReady);
