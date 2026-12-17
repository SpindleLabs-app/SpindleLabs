// Slow-PC benchmark (speed on slow computers, step 1, Ben 12 Dec 2026): times the app's heavy moments in a real
// browser on the built app and says where the time went: the geometry kernel (its Web Workers), the page's own main
// thread (and how much of that was drawing frames), the screen (the GPU process: software GL here), or nothing at all
// (waiting on timers, pacing, messages). Run it under perf/slow-pc.sh to act like an old two-core PC:
//
//   npm run build                                  (once, in the repo root)
//   cd apps/fission && perf/slow-pc.sh node perf/slow-pc-bench.mjs demo arm-open arm-join
//
// Scenarios (any order; all by default except arm-join, which takes minutes):
//   demo       ?demo: the drone frame opening, then Watch the tour, Next through all 13 steps (step 12 = TestLab's
//              stress solve of the frame). Each step timed on its own. Its step 12 test is the helper kernel's, started early.
//   drone-run  The same tour with no early test (test-hooks&no-early-test): step 12 runs the stress test on the app's
//              own kernel when it starts, as anyone's own Run in TestLab does. Labelled "drone-run".
//   arm-open   Insert ▾ > Robot arm into an empty design: 272 timeline items, 91 bodies built.
//   arm-join   The robot arm, Select all, Combine (Join) all 91 bodies; stops at JOIN_CAP_S seconds (default 1200).
//
// Not a pass/fail check (it is not in e2e/, so `npm run e2e` never runs it); it prints a table, and with
// BENCH_JSON=file also writes every number. Nothing in the app is changed: the page is watched from outside.
// E2E_DIST=folder benches that build instead of dist (two builds side by side, before and after a change).
//
// How each number is found:
// - wall: seconds on the clock from the press to the result.
// - CPU by part: each browser thread's own CPU time from /proc (Linux), before and after, sampled every 250 ms so a
//   worker that ends mid-way still counts. kernel = the page's DedicatedWorker threads (the kernel and any helper
//   kernel); page = the renderer's main thread; page helpers = its other threads (V8 compiling and collecting
//   garbage, the compositor); screen = the GPU process (in this headless Chromium that is SwiftShader, software GL,
//   so it costs far more than on a real graphics chip: read it as an upper bound); browser = the rest.
// - kernel calls: each reply carries the time the worker spent on it (kernel.worker.ts, `ms`); the page's Worker is
//   wrapped to read the op it answered, so time is split by op (stress_test, body_boolean, body_view…).
// - frames: the page's requestAnimationFrame callbacks counted and timed (three.js draws in them).
// - waiting: the 250 ms samples in which the app's threads used under 8% of one core between them: time the page
//   spent waiting on timers, pacing or a message, not computing.
import { readFileSync, readdirSync, readlinkSync, writeFileSync } from "node:fs";
import { preview } from "vite";
import { launch } from "../e2e/browser.mjs";
import { HZ, PARTS, parseStat, partOf, processKind, ticksSince, waitingSeconds } from "./slow-pc-lib.mjs";

const ALL = ["demo", "arm-open"];
const asked = process.argv.slice(2);
const scenarios = asked.length ? asked : ALL;
for (const s of scenarios) if (!["demo", "drone-run", "arm-open", "arm-join"].includes(s)) throw new Error(`unknown scenario ${s}`);
const JOIN_CAP_S = Number(process.env.JOIN_CAP_S ?? 1200);
const PORT = 4899;
// ---- CPU per browser thread, from /proc ----
function chromePids() {
  const out = [];
  for (const d of readdirSync("/proc")) {
    if (!/^\d+$/.test(d)) continue;
    try {
      if (/chrom/i.test(readlinkSync(`/proc/${d}/exe`))) out.push(d);
    } catch {
      /* gone, or not ours */
    }
  }
  return out;
}
/** Every browser thread's CPU ticks so far, by pid:tid, with its part. */
function threads() {
  const out = new Map();
  for (const pid of chromePids()) {
    let kind;
    let tids;
    try {
      kind = processKind(readFileSync(`/proc/${pid}/cmdline`, "latin1"));
      tids = readdirSync(`/proc/${pid}/task`);
    } catch {
      continue;
    }
    for (const tid of tids) {
      try {
        const { name, ticks } = parseStat(readFileSync(`/proc/${pid}/task/${tid}/stat`, "latin1"));
        out.set(`${pid}:${tid}`, { part: partOf(kind, name, tid === pid), ticks });
      } catch {
        /* the thread ended */
      }
    }
  }
  return out;
}

/** Watches the browser's threads from now: `.stop()` gives CPU seconds by part and the seconds spent waiting. */
function watchCpu() {
  const start = threads();
  const last = new Map(start);
  const samples = [];
  let prev = ticksSince(start, last);
  const timer = setInterval(() => {
    for (const [key, th] of threads()) last.set(key, th); // a thread that ended keeps its last count
    const now = ticksSince(start, last);
    samples.push(Object.fromEntries(PARTS.map((p) => [p, now[p] - prev[p]])));
    prev = now;
  }, 250);
  return {
    stop() {
      clearInterval(timer);
      for (const [key, th] of threads()) last.set(key, th);
      const by = ticksSince(start, last);
      return { cpu: Object.fromEntries(PARTS.map((p) => [p, by[p] / HZ])), waiting: waitingSeconds(samples) };
    },
  };
}

// ---- in the page: kernel calls and frames ----
function pageProbe(quiet) {
  const perf = { calls: [], frames: 0, frameMs: 0, stages: [], solves: [] };
  // BENCH_QUIET=1 (an experiment, not the app): no frame is drawn while a stress or heat test or a boolean (Join,
  // Combine, Cut…) is in the kernel; the frames asked for meanwhile run once it answers. What a perfectly quiet screen
  // would give the kernel back.
  const QUIET_OPS = ["stress_test", "heat_test", "body_boolean"];
  let solving = 0;
  const held = [];
  Object.defineProperty(window, "__slowPcBench", { value: perf });
  const RealWorker = window.Worker;
  let workers = 0;
  window.Worker = class extends RealWorker {
    constructor(url, options) {
      super(url, options);
      const w = ++workers;
      const sent = new Map();
      this.__benchSent = sent;
      this.addEventListener("message", (e) => {
        const d = e.data;
        // A stress or heat test's stage as it starts (meshing, solving, stresses…): timed between stages.
        if (d && typeof d === "object" && typeof d.testStage === "string") perf.stages.push({ w, stage: d.testStage, at: performance.now() });
        if (!d || typeof d !== "object" || typeof d.ms !== "number" || !("id" in d)) return;
        const v = d.value;
        if (v && typeof v === "object" && typeof v.method === "string" && typeof v.nodes === "number") perf.solves.push({ w, method: v.method, nodes: v.nodes, elements: v.elements, iterations: v.iterations, ms: d.ms, at: performance.now() });
        const s = sent.get(d.id);
        sent.delete(d.id);
        perf.calls.push({ w, op: s?.op ?? "?", sent: s?.t ?? null, got: performance.now(), ms: d.ms });
        if (s && QUIET_OPS.includes(s.op)) {
          solving--;
          if (solving === 0) for (const f of held.splice(0)) f();
        }
      });
    }
    postMessage(m, ...rest) {
      if (m && typeof m === "object" && "op" in m && "id" in m) {
        this.__benchSent.set(m.id, { op: m.op, t: performance.now() });
        if (QUIET_OPS.includes(m.op)) solving++;
      }
      return super.postMessage(m, ...rest);
    }
  };
  const raf = window.requestAnimationFrame.bind(window);
  const counted = (cb) => (t) => {
      const a = performance.now();
      try {
        cb(t);
      } finally {
        perf.frames++;
        perf.frameMs += performance.now() - a;
      }
    };
  window.requestAnimationFrame = (cb) => {
    if (quiet && solving > 0) {
      held.push(() => raf(counted(cb)));
      return -1;
    }
    return raf(counted(cb));
  };
}
/** The page's calls and frames so far (a copy), to diff against a later read. */
const pageMarks = (page) => page.evaluate(() => ({ calls: window.__slowPcBench.calls.length, frames: window.__slowPcBench.frames, frameMs: window.__slowPcBench.frameMs, stages: window.__slowPcBench.stages.length, solves: window.__slowPcBench.solves.length }));
async function pageSince(page, mark) {
  const now = await page.evaluate((m) => ({ calls: window.__slowPcBench.calls.slice(m.calls), frames: window.__slowPcBench.frames - m.frames, frameMs: window.__slowPcBench.frameMs - m.frameMs, stages: window.__slowPcBench.stages.slice(m.stages), solves: window.__slowPcBench.solves.slice(m.solves) }), mark);
  const byOp = {};
  for (const c of now.calls) {
    byOp[c.op] ??= { n: 0, ms: 0 };
    byOp[c.op].n++;
    byOp[c.op].ms += c.ms;
  }
  // Time on the main thread's side of a call: sent to answer read, less the worker's own time (queue + transfer + a busy main thread).
  const around = now.calls.filter((c) => c.sent !== null).reduce((s, c) => s + Math.max(0, c.got - c.sent - c.ms), 0);
  // Each test's stages: seconds from one stage's start to the next (the last to the answer).
  const tests = now.solves.map((sv) => {
    const mine = now.stages.filter((st) => st.w === sv.w && st.at <= sv.at && st.at >= sv.at - sv.ms - 50);
    const stages = mine.map((st, i) => [st.stage, ((mine[i + 1]?.at ?? sv.at) - st.at) / 1000]);
    return { method: sv.method, nodes: sv.nodes, elements: sv.elements, iterations: sv.iterations, seconds: sv.ms / 1000, stages };
  });
  return { calls: now.calls.length, kernelMs: now.calls.reduce((s, c) => s + c.ms, 0), byOp, aroundMs: around, frames: now.frames, frameMs: now.frameMs, tests };
}

/** Times `fn` (which ends when the work is done): wall seconds, CPU by part, waiting, kernel calls and frames. */
async function measure(page, label, fn) {
  const mark = await pageMarks(page);
  const cpu = watchCpu();
  const t0 = Date.now();
  let outcome = "done";
  try {
    outcome = (await fn()) ?? "done";
  } catch (e) {
    outcome = `failed: ${e.message.split("\n")[0]}`;
  }
  const wall = (Date.now() - t0) / 1000;
  const used = cpu.stop();
  const inPage = await pageSince(page, mark).catch(() => null);
  const row = { label, wall, outcome, ...used, page: inPage };
  results.push(row);
  print(row);
  return row;
}
const s1 = (x) => x.toFixed(1);
function print(r) {
  const c = r.cpu;
  const top = r.page
    ? Object.entries(r.page.byOp)
        .sort((a, b) => b[1].ms - a[1].ms)
        .slice(0, 4)
        .map(([op, v]) => `${op} ${s1(v.ms / 1000)} s ×${v.n}`)
        .join(", ")
    : "";
  console.log(
    `${r.label.padEnd(34)} wall ${s1(r.wall).padStart(6)} s | CPU kernel ${s1(c.kernel)} page ${s1(c.page)} helpers ${s1(c["page helpers"])} screen ${s1(c.screen)} browser ${s1(c.browser)} | waiting ${s1(r.waiting)} s` +
      (r.page ? ` | ${r.page.calls} calls, kernel ${s1(r.page.kernelMs / 1000)} s (${top}); around calls ${s1(r.page.aroundMs / 1000)} s | ${r.page.frames} frames, ${s1(r.page.frameMs / 1000)} s in them` : "") +
      (r.outcome !== "done" ? ` | ${r.outcome}` : ""),
  );
  for (const t of r.page?.tests ?? []) console.log(`    test: ${t.method}, ${t.nodes} nodes, ${t.elements} elements, ${t.iterations} iterations, ${s1(t.seconds)} s: ${t.stages.map(([n, s]) => `${n} ${s1(s)} s`).join(", ")}`);
}

const results = [];
const server = await preview({ ...(process.env.E2E_DIST ? { build: { outDir: process.env.E2E_DIST } } : {}), preview: { port: PORT, strictPort: true }, logLevel: "error" });
const browser = await launch();
const errors = [];
console.log(`slow-pc bench: ${process.env.SLOW_PC ?? "no slow harness (full speed)"}${process.env.BENCH_QUIET === "1" ? ", EXPERIMENT: no frames while a test or boolean is in the kernel" : ""}; ${new Date().toISOString()}`);

async function fresh(query, hash = "#design") {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...(process.env.BENCH_REDUCED_MOTION === "1" ? { reducedMotion: "reduce" } : {}) });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  await page.addInitScript(pageProbe, process.env.BENCH_QUIET === "1");
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`http://localhost:${PORT}/${query}${hash}`);
  return page;
}
const until = (page, fn, arg, what, timeout) => page.waitForFunction(fn, arg, { timeout, polling: 100 }).catch(() => Promise.reject(new Error(`${what}: not within ${timeout / 1000} s`)));
const rebuilt = (page, timeout) => until(page, () => document.getElementById("viewport")?.dataset.rebuilding === "false", null, "rebuilt", timeout);

async function demo(name = "demo", query = "?demo") {
  const page = await fresh(query);
  try {
    await measure(page, `${name}: open, frame built`, async () => {
      await until(page, () => document.getElementById("demo-tour-offer") !== null, null, "the offer", 300000);
      await rebuilt(page, 300000);
    });
    const onStep = (i) => until(page, (k) => document.getElementById("demo-tour")?.dataset.step === String(k) && document.getElementById("demo-tour")?.dataset.busy === "false", i, `step ${i}`, 600000);
    const whole = watchCpu();
    const t0 = Date.now();
    const mark = await pageMarks(page);
    await page.click("#demo-tour-watch");
    await onStep(0);
    for (let i = 1; i < 14; i++) {
      await measure(page, `${name}: step ${i}`, async () => {
        await page.click("#demo-tour-next");
        await onStep(i);
        if (i === 12) return `TestLab says ${(await page.textContent(".testlab-results-verdict").catch(() => "?"))?.trim()}, factor ${(await page.textContent(".testlab-results-factor-value").catch(() => "?"))?.trim()}`;
      });
    }
    const used = whole.stop();
    const row = { label: `${name}: whole tour (steps 1-13)`, wall: (Date.now() - t0) / 1000, outcome: "done", ...used, page: await pageSince(page, mark) };
    results.push(row);
    print(row);
  } finally {
    await page.context().close();
  }
}

async function insertArm(page) {
  await page.locator("#start-hint").waitFor({ timeout: 300000 });
  await page.click("#insert");
  await page.click("#insert-example-robot-arm");
  await until(page, () => document.querySelectorAll("#timeline li[data-item]").length === 272, null, "272 items", 600000);
  await rebuilt(page, 1800000);
  const red = await page.$$eval("#timeline li[data-item][data-failed=true]", (l) => l.length);
  return red ? `${red} items red` : "done";
}

async function armOpen() {
  const page = await fresh("?test-hooks");
  try {
    await measure(page, "arm-open: insert robot arm", () => insertArm(page));
  } finally {
    await page.context().close();
  }
}

async function armJoin() {
  const page = await fresh("?test-hooks&combine");
  try {
    await insertArm(page);
    await page.click("#viewport canvas", { position: { x: 5, y: 5 } }).catch(() => {});
    await page.keyboard.press("Control+a");
    await until(page, () => (document.body.dataset.selection ?? "").split(" ").filter(Boolean).length === 91, null, "91 bodies selected", 30000);
    await page.click("#modify-menu");
    await page.click("#modify-menu-combine");
    await until(page, () => document.getElementById("combine-panel")?.hidden === false, null, "Combine open", 30000);
    await until(page, () => !document.getElementById("combine-ok")?.disabled, null, "Combine ready", 30000);
    await measure(page, "arm-join: Join all 91 bodies", async () => {
      await page.click("#combine-ok");
      await until(
        page,
        () => document.getElementById("combine-panel")?.hidden === true || document.getElementById("combine-error")?.hidden === false,
        null,
        "the Join's answer",
        JOIN_CAP_S * 1000,
      );
      const err = await page.evaluate(() => (document.getElementById("combine-error")?.hidden === false ? document.getElementById("combine-error")?.textContent : null));
      return err ? `refused: ${err.slice(0, 160)}` : "joined";
    });
  } finally {
    await page.context().close();
  }
}

try {
  for (const s of scenarios) {
    if (s === "demo") await demo();
    if (s === "drone-run") await demo("drone-run", "?demo&test-hooks&no-early-test&skip-after=600");
    if (s === "arm-open") await armOpen();
    if (s === "arm-join") await armJoin();
  }
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
if (process.env.BENCH_JSON) writeFileSync(process.env.BENCH_JSON, JSON.stringify({ harness: process.env.SLOW_PC ?? "full speed", at: new Date().toISOString(), results, errors }, null, 1));
if (errors.length) console.log(`page errors: ${errors.slice(0, 5).join(" / ")}`);
