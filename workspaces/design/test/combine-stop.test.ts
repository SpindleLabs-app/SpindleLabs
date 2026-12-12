// Combine's Stop (Ben's robot arm join, 2026-12-11): the check's kernel calls are gated, so a check between calls as
// Stop is pressed asks nothing more and starts no boolean of minutes on the fresh kernel (cut-ask.ts `stoppable`).
import { test } from "node:test";
import assert from "node:assert/strict";
import { KERNEL_BOOLEAN_STOPPED, KernelError, type KernelCalls } from "@fission/core";
import { stoppable } from "../src/cut-ask.ts";

test("stoppable: calls go through until stopped, then fail at once in the stopped words and never reach the kernel", async () => {
  const asked: string[] = [];
  const kernel = { call: async (op: string) => (asked.push(op), 7) } as unknown as KernelCalls;
  let stopped = false;
  const gated = stoppable(kernel, () => stopped);
  assert.equal(await gated.call("body_count"), 7);
  assert.deepEqual(asked, ["body_count"]);
  stopped = true;
  await assert.rejects(gated.call("body_boolean", 1, [2], "union"), (e: unknown) => e instanceof KernelError && e.kind === "internal" && e.message === KERNEL_BOOLEAN_STOPPED);
  assert.deepEqual(asked, ["body_count"], "the boolean never reached the kernel");
});
