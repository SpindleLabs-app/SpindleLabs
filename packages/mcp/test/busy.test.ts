// The server while the kernel works on a big design: it still answers a ping,
// and a kernel let go in the middle of a call leaves a working server.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { emptyProject, projectToJson, type KernelCalls } from "@fission/core";
import { insertPreset, partDocument } from "../../../workspaces/design/src/document.ts";
import { nodeKernel } from "../../testing/src/node-kernel.ts";
import { threadKernel } from "../bin/thread-kernel.ts";
import { Session } from "../src/session.ts";

/** A project of `n` spheres of about 1.6 m across, each a fine mesh, so building them takes the kernel seconds. */
function spheres(n: number): string {
  let doc = partDocument("sphere", 800, 800, 800);
  for (let i = 1; i < n; i++) doc = insertPreset(doc, "sphere", 800 + i, 800 + i, 800 + i).doc;
  const project = emptyProject("Spheres");
  return projectToJson({ ...project, workspaces: { ...project.workspaces, design: doc } });
}

test("a ping is answered at once while a big design builds", { timeout: 120000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "mcp-"));
  writeFileSync(join(dir, "big.spindle"), spheres(60));
  const main = new URL("../bin/main.ts", import.meta.url).pathname;
  const child = spawn(process.execPath, ["--experimental-strip-types", "--no-warnings", main, "--folder", dir], { stdio: ["pipe", "pipe", "inherit"] });
  const at = new Map<number, number>();
  const heard = new Map<number, () => void>();
  createInterface({ input: child.stdout }).on("line", (line) => {
    const { id } = JSON.parse(line);
    at.set(id, performance.now());
    heard.get(id)?.();
  });
  const reply = (id: number) => (at.has(id) ? Promise.resolve() : new Promise<void>((r) => heard.set(id, r)));
  const send = (id: number, method: string, params = {}) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  try {
    send(1, "initialize", { protocolVersion: "2025-06-18" });
    await reply(1);
    send(2, "tools/call", { name: "open_project", arguments: { path: join(dir, "big.spindle") } });
    await new Promise((r) => setTimeout(r, 1000)); // the file is read and the kernel at work
    const asked = performance.now();
    send(3, "ping");
    await reply(3);
    assert.ok(at.get(3)! - asked < 1000, `answered after ${at.get(3)! - asked} ms`);
    assert.equal(at.has(2), false, "the design was still building");
    await reply(2);
  } finally {
    child.kill();
    rmSync(dir, { recursive: true, force: true });
  }
});

const files = { exists: () => false, size: () => 0, read: () => new Uint8Array(), write: () => {} };

test("a kernel let go in the middle of a call costs that call only: the next builds the design again on a fresh one", { timeout: 60000 }, async () => {
  const kernel = threadKernel();
  // The kernel is let go during the first body_view, as one past its time limit is.
  let stuck = true;
  const calls: KernelCalls = {
    onRestart: (l) => kernel.onRestart(l),
    call: ((op: string, ...args: unknown[]) => {
      const ask = () => (kernel.call as (op: string, ...a: unknown[]) => Promise<unknown>)(op, ...args);
      if (op !== "body_view" || !stuck) return ask();
      stuck = false;
      const answer = ask();
      kernel.stopCalls();
      return answer;
    }) as KernelCalls["call"],
  };
  const session = new Session(calls, files);
  try {
    assert.equal((await session.call("new_project", {}))!.ok, true);
    assert.equal((await session.call("set_part", { shape: "box", width: 10, depth: 20, height: 30 }))!.ok, true);
    const first = await session.call("measure_body", { body: "Body 1" }).catch(() => null);
    if (first !== null) assert.equal(first.ok, false);
    const again = await session.call("measure_body", { body: "Body 1" });
    assert.ok(again!.ok);
    assert.equal((again.data as { volume_mm3: number }).volume_mm3, 6000); // 10 · 20 · 30
  } finally {
    await session.close();
    kernel.close();
  }
});

test("the kernel on its thread answers as the one on this thread does", { timeout: 60000 }, async () => {
  const kernel = threadKernel();
  try {
    for (const k of [kernel, nodeKernel()]) {
      const box = await k.call("body_build", { box: { width: 2, depth: 3, height: 4 } });
      assert.equal((await k.call("body_view", box)).volume, 24); // 2 · 3 · 4
      await k.call("body_free", box);
      await assert.rejects(k.call("make_sphere", -1), (e: { kind?: string }) => e.kind === "invalid-input");
    }
  } finally {
    kernel.close();
  }
});
