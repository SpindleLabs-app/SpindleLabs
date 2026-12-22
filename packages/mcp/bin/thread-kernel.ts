// The app's own kernel client in Node: the kernel runs on a thread of its own
// (kernel-thread.ts), so the server still answers while it works, with the
// app's time limits, and a call that crashes it or runs past its limit is
// failed alone and a fresh kernel started. KernelClient starts a browser's
// Worker; here that is this one, over node:worker_threads.

import { Worker as Thread } from "node:worker_threads";
import { KernelClient } from "@fission/core";

/** As much of a browser's Worker as KernelClient uses. */
class KernelThread {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message: string; preventDefault(): void }) => void) | null = null;
  private thread: Thread;

  constructor() {
    this.thread = new Thread(new URL("./kernel-thread.ts", import.meta.url));
    this.thread.on("message", (data) => this.onmessage?.({ data }));
    this.thread.on("error", (e) => this.onerror?.({ message: e instanceof Error ? e.message : String(e), preventDefault() {} }));
  }

  postMessage(message: unknown) {
    this.thread.postMessage(message);
  }

  terminate() {
    void this.thread.terminate();
  }
}

/** `floorMs`: the shortest time limit (the tests shorten it). */
export function threadKernel(options: { floorMs?: number } = {}): KernelClient {
  (globalThis as { Worker?: unknown }).Worker = KernelThread;
  return new KernelClient(options);
}
