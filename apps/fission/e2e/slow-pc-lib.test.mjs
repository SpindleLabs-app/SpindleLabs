// Hand-worked checks of the slow-PC benchmark's pure parts (perf/slow-pc-lib.mjs).
// Runs with the app's unit checks (`npm test -w @fission/app`).
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseStat, partOf, processKind, ticksSince, waitingSeconds } from "../perf/slow-pc-lib.mjs";

test("parseStat reads name, utime and stime after the last bracket", () => {
  // proc(5): pid (comm) state ppid pgrp session tty tpgid flags minflt cminflt majflt cmajflt utime stime …
  const stat = "1272 (DedicatedWorker) S 1201 1200 1200 0 -1 4194624 12 0 0 0 149 7 0 0 20 0 18 0";
  assert.deepEqual(parseStat(stat), { name: "DedicatedWorker", ticks: 156 });
  // A name holding a space and a bracket: still read from the last ")".
  assert.deepEqual(parseStat("9 (a) b) R 1 1 1 0 -1 0 0 0 0 0 30 12 0 0"), { name: "a) b", ticks: 42 });
});

test("processKind reads --type= whether Chromium split its words with NULs or spaces", () => {
  assert.equal(processKind("/opt/chrome\0--type=renderer\0--gpu-client-id=6\0"), "renderer");
  assert.equal(processKind("/opt/chrome --type=gpu-process --no-sandbox"), "gpu-process");
  assert.equal(processKind("/opt/chrome --headless --remote-debugging-pipe"), "browser");
  // A word that merely contains "type=" is not the switch.
  assert.equal(processKind("/opt/chrome --no-type=renderer"), "browser");
});

test("partOf: workers are the kernel, the renderer's first thread the page, the GPU process the screen", () => {
  assert.equal(partOf("renderer", "DedicatedWorker", false), "kernel");
  assert.equal(partOf("renderer", "chrome", true), "page");
  assert.equal(partOf("renderer", "CrRendererMain", false), "page");
  assert.equal(partOf("renderer", "V8 DefaultWorke", false), "page helpers");
  assert.equal(partOf("renderer", "Compositor", false), "page helpers");
  assert.equal(partOf("gpu-process", "swsf-draw-00", false), "screen");
  assert.equal(partOf("gpu-process", "chrome", true), "screen");
  // A worker-named thread outside a renderer is not the kernel.
  assert.equal(partOf("utility", "DedicatedWorker", false), "browser");
  assert.equal(partOf("browser", "chrome", true), "browser");
});

test("ticksSince counts from the start, new threads from 0, and never goes below 0", () => {
  const start = new Map([
    ["1:1", { part: "page", ticks: 100 }],
    ["1:2", { part: "kernel", ticks: 50 }],
  ]);
  const now = new Map([
    ["1:1", { part: "page", ticks: 130 }], // +30
    ["1:2", { part: "kernel", ticks: 50 }], // +0
    ["1:3", { part: "kernel", ticks: 20 }], // born since: +20
    ["2:9", { part: "screen", ticks: 7 }], // +7
  ]);
  assert.deepEqual(ticksSince(start, now), { kernel: 20, page: 30, "page helpers": 0, screen: 7, browser: 0 });
  // A thread whose count went backwards (a reused tid) adds nothing rather than taking away.
  assert.equal(ticksSince(new Map([["1:1", { part: "page", ticks: 90 }]]), new Map([["1:1", { part: "page", ticks: 10 }]])).page, 0);
});

test("waitingSeconds: a sample is waiting under 2 ticks of kernel + page + helpers + screen; the browser part is ignored", () => {
  const z = { kernel: 0, page: 0, "page helpers": 0, screen: 0, browser: 0 };
  const samples = [
    { ...z }, // waiting
    { ...z, page: 1 }, // waiting (1 < 2)
    { ...z, kernel: 1, screen: 1 }, // 2: busy
    { ...z, browser: 25 }, // waiting: the browser process is not the app
    { ...z, kernel: 25 }, // busy
  ];
  assert.equal(waitingSeconds(samples), 0.75);
  assert.equal(waitingSeconds([]), 0);
});
