// The design left behind when another project takes its place (Open, a shared
// link, New): the kernel does one call at a time, so the calls a big design
// still waits for held the project opened next until every one was answered.
// The mounted Design builds through these calls, which count what is still
// out. As it goes, nothing more is asked for it; and if the kernel is still
// at its calls after a moment, that kernel is let go (KernelCalls.stopCalls)
// and the project now open is built on the fresh one, as after any restart.

import { KERNEL_RESTARTED, KernelError, type KernelCalls } from "@fission/core";

/** How long the calls left behind may still take before the kernel is let go: most end within it, and a fresh kernel costs a start. */
export const LEFT_GRACE_MS = 1000;

export interface LeavableCalls extends KernelCalls {
  /** Another project took the design's place: no more calls for it, and its kernel let go after the grace if it is still at them. */
  leave(): void;
}

/** `kernel`'s calls for one mounted Design. */
export function leavable(kernel: KernelCalls, graceMs = LEFT_GRACE_MS): LeavableCalls {
  const ask = kernel.call.bind(kernel) as (op: string, ...args: unknown[]) => Promise<unknown>;
  /** Calls sent and not answered; frees aren't counted, as they take no time and may be sent after the next project's. */
  let out = 0;
  let left = false;
  return {
    call: ((op: string, ...args: unknown[]) => {
      if (op === "body_free") return ask(op, ...args);
      if (left) return Promise.reject(new KernelError({ kind: "internal", inputs: [], message: KERNEL_RESTARTED }));
      const answer = ask(op, ...args);
      out++;
      const answered = () => void out--;
      answer.then(answered, answered);
      return answer;
    }) as KernelCalls["call"],
    leave() {
      if (left) return;
      left = true;
      if (out === 0) return;
      setTimeout(() => {
        if (out > 0) kernel.stopCalls?.();
      }, graceMs);
    },
  };
}
