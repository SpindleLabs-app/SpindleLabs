// The demo tour's early stress test on a helper kernel (2026-12-12): Ben's grandad's old computer took 46 s and more on
// step 12, because the test started only at step 11. Started on a second kernel (a helper client of its own worker) as
// the demo opens, it works while the tour's steps are read, and the main kernel stays free for their rebuilds. The
// answer is handed to step 12's Run on the main kernel only when that Run sends the very same test on a body made by
// the very same calls with the very same values, on a kernel of the same version: the body's whole recipe, written the
// same in any client (BodyContents.recipeOf), is the key. Anything else runs as it always did.
// Run with `npm test` (Node's built-in test runner).
import assert from "node:assert/strict";
import { test } from "node:test";
import { BodyContents } from "../src/kernel/body-contents.ts";
import { KERNEL_RESTARTED, KERNEL_TEST_STOPPED, KernelClient, KernelError } from "../src/kernel/kernel-client.ts";
import type { StressTest, StressTestResult } from "../src/kernel/kernel-types.ts";

test("recipe words: the same calls give the same words in two clients, whatever the handles and the order bodies were made in", () => {
  const a = new BodyContents();
  const b = new BodyContents();
  // a: an unrelated body first, so every number differs from b's.
  a.made(50, "build", [], ["other"]);
  a.made(1, "build", [], [{ box: { width: 1, depth: 2, height: 3 } }]);
  a.made(2, "build", [], ["pad"]);
  a.made(3, "boolean", [1, 2], ["union"], 0);
  a.made(4, "move", [3], [[{ by: [1, 0, 0] }]]);
  b.made(9, "build", [], ["pad"]);
  b.made(7, "build", [], [{ box: { height: 3, depth: 2, width: 1 } }]);
  b.made(8, "boolean", [7, 9], ["union"], 0);
  b.made(11, "move", [8], [[{ by: [1, 0, 0] }]]);
  assert.notEqual(a.of(4), b.of(11), "the numbers differ");
  assert.equal(a.recipeOf(4), b.recipeOf(11), "the words don't");
  // Worked by hand: inputs first, each line naming its inputs by line.
  assert.equal(b.recipeOf(11), ['build()#0:[{"box":{"depth":2,"height":3,"width":1}}]', 'build()#0:["pad"]', 'boolean(0,1)#0:["union"]', 'move(2)#0:[[{"by":[1,0,0]}]]'].join("\n"));
  assert.equal(a.recipeOf(99), undefined, "no number, no words");
});

test("recipe words: any difference in a call, a value, a piece, the order of inputs or an input's own making is other words", () => {
  const make = (tweak: (c: BodyContents) => void) => {
    const c = new BodyContents();
    tweak(c);
    return c.recipeOf(10);
  };
  const base = (c: BodyContents, o: { w?: number; piece?: number; op?: string; swap?: boolean; inner?: string } = {}) => {
    c.made(1, "build", [], [{ w: o.w ?? 1 }]);
    c.made(2, "build", [], [o.inner ?? "pad"]);
    c.made(10, o.op ?? "boolean", o.swap ? [2, 1] : [1, 2], ["union"], o.piece ?? 0);
  };
  const same = make((c) => base(c));
  for (const [what, o] of [
    ["a value one bit apart", { w: 1 + Number.EPSILON }],
    ["0 for -0", { w: -0 }],
    ["another piece", { piece: 1 }],
    ["another op", { op: "boolean2" }],
    ["inputs swapped", { swap: true }],
    ["an input made otherwise", { inner: "pad2" }],
  ] as const)
    assert.notEqual(make((c) => base(c, o as never)), same, what);
});

test("recipe words: a body used many times is written once, so the words grow as the calls do (a pattern of a pattern)", () => {
  const c = new BodyContents();
  c.made(1, "build", [], ["arm"]);
  // Each step joins the body before with itself: 2^30 leaves written out in full, 31 lines here.
  for (let h = 2; h <= 31; h++) c.made(h, "boolean", [h - 1, h - 1], ["union"]);
  const words = c.recipeOf(31)!;
  assert.equal(words.split("\n").length, 31);
  assert.equal(words.split("\n")[30], 'boolean(29,29)#0:["union"]');
});

/** A stand-in for the browser's Worker: records what is posted, answers by hand. Every one made is in `all`. */
class FakeWorker {
  static all: FakeWorker[] = [];
  terminated = false;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { message?: string; preventDefault(): void }) => void) | null = null;
  posted: { id: number; op: string; args: unknown[] }[] = [];
  constructor() {
    FakeWorker.all.push(this);
  }
  terminate() {
    this.terminated = true;
  }
  postMessage(m: { id: number; op: string; args: unknown[] }) {
    this.posted.push(m);
  }
  answer(id: number, value: unknown) {
    this.onmessage?.({ data: { id, ok: true, value } });
  }
  stage(id: number, testStage: string) {
    this.onmessage?.({ data: { id, testStage } });
  }
  lastOf(op: string) {
    return [...this.posted].reverse().find((m) => m.op === op)!;
  }
  count(op: string) {
    return this.posted.filter((m) => m.op === op).length;
  }
}

/** The app's client (`main`) and a helper (`aside`), each on its own fake worker. */
async function withTwo(fn: (main: KernelClient, mw: () => FakeWorker, aside: KernelClient, aw: () => FakeWorker) => Promise<void>) {
  const real = (globalThis as { Worker?: unknown }).Worker;
  (globalThis as { Worker?: unknown }).Worker = FakeWorker;
  FakeWorker.all = [];
  try {
    const main = new KernelClient();
    const mainWorker = FakeWorker.all[0];
    const aside = new KernelClient();
    const asideWorker = FakeWorker.all[1];
    await fn(main, () => mainWorker, aside, () => asideWorker);
  } finally {
    (globalThis as { Worker?: unknown }).Worker = real;
  }
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const SPEC = { box: { width: 10, depth: 20, height: 5 } };
const STUDY: StressTest = { youngsModulus: 2100, poissonsRatio: 0.38, strength: 50, held: [1, 2], loads: [{ faces: [3], force: [0, 0, 4] }], size: 5.33 };
const ANSWER = { verdict: "the kernel's own answer" } as unknown as StressTestResult;

/** A body built on `client` (its worker `w`), moved once, so its recipe has an input: the handle. */
async function build(client: KernelClient, w: FakeWorker, spec: unknown = SPEC, by = 1): Promise<number> {
  const p = client.call("body_build", spec as never);
  w.answer(w.lastOf("body_build").id, 1);
  const built = await p;
  const m = client.call("body_move", built, [{ translate: [by, 0, 0] }] as never);
  w.answer(w.lastOf("body_move").id, 2);
  return m;
}

/** Answers the oldest unanswered kernel_version ask on `w` with `version`. */
function sayVersion(w: FakeWorker, version: string) {
  const v = w.posted.find((m) => m.op === "kernel_version" && !(m as { answered?: true }).answered);
  if (!v) return false;
  (v as { answered?: true }).answered = true;
  w.answer(v.id, version);
  return true;
}

/** Starts the early test on the helper's body; answers the helper's version ask. */
async function startAside(main: KernelClient, aside: KernelClient, aw: FakeWorker, body: number, test: StressTest = STUDY, version = "0.33.110") {
  const started = main.startTestEarly(body, test, aside);
  await tick();
  sayVersion(aw, version);
  await tick();
  return started;
}

/** Step 12's Run on the main kernel; answers its version ask with `version`. The Run's call, in a box (an async function would wait for it). */
async function run(main: KernelClient, mw: FakeWorker, body: number, test: StressTest = STUDY, version = "0.33.110") {
  const got = main.call("stress_test", body, test);
  await tick();
  sayVersion(mw, version);
  await tick();
  return { got };
}

test("the test is worked out on the helper kernel, and its answer goes to the main kernel's Run of the same test on a body made the same way, once", () =>
  withTwo(async (main, mw, aside, aw) => {
    const early = startAside(main, aside, aw(), await build(aside, aw()));
    await tick();
    assert.equal(aw().count("stress_test"), 1, "sent to the helper");
    assert.equal(mw().count("stress_test"), 0, "not to the main kernel");
    assert.equal(mw().count("body_build"), 0, "the main kernel was asked nothing");
    aw().answer(aw().lastOf("stress_test").id, ANSWER);
    assert.equal(await early, true);
    const { got } = await run(main, mw(), await build(main, mw(), { box: { height: 5, depth: 20, width: 10 } }), structuredClone(STUDY));
    assert.equal(await got, ANSWER, "the helper's answer, the kernel's own");
    assert.equal(mw().count("stress_test"), 0);
    // Used once.
    const again = main.call("stress_test", await build(main, mw()), STUDY);
    await tick();
    assert.equal(mw().count("stress_test"), 1);
    mw().answer(mw().lastOf("stress_test").id, { fresh: true });
    assert.deepEqual(await again, { fresh: true });
  }));

test("on the helper: any difference in the test, the body's making or the kernel's version misses, and the Run is sent", async () => {
  const cases: [string, (main: KernelClient, w: FakeWorker) => Promise<{ body: number; test: StressTest; version?: string }>][] = [
    ["a load one bit bigger", async (m, w) => ({ body: await build(m, w), test: { ...STUDY, loads: [{ faces: [3], force: [0, 0, 4 + 4 * Number.EPSILON] }] } })],
    ["another mesh size", async (m, w) => ({ body: await build(m, w), test: { ...STUDY, size: 5.330000000000001 } })],
    ["a body one bit wider", async (m, w) => ({ body: await build(m, w, { box: { width: 10.000000000000002, depth: 20, height: 5 } }), test: STUDY })],
    ["the same box moved otherwise", async (m, w) => ({ body: await build(m, w, SPEC, -1), test: STUDY })],
    ["another kernel version", async (m, w) => ({ body: await build(m, w), test: STUDY, version: "0.33.111" })],
  ];
  for (const [what, make] of cases)
    await withTwo(async (main, mw, aside, aw) => {
      const early = startAside(main, aside, aw(), await build(aside, aw()));
      await tick();
      aw().answer(aw().lastOf("stress_test").id, ANSWER);
      assert.equal(await early, true);
      const { body, test: t, version } = await make(main, mw());
      const { got } = await run(main, mw(), body, t, version);
      assert.equal(mw().count("stress_test"), 1, `${what}: sent to the main kernel`);
      mw().answer(mw().lastOf("stress_test").id, { fresh: true });
      assert.deepEqual(await got, { fresh: true }, what);
    });
});

test("dropped while it works on the helper: the helper is let go for good, the main kernel never", () =>
  withTwo(async (main, mw, aside, aw) => {
    let restarts = 0;
    main.onRestart(() => restarts++);
    const early = startAside(main, aside, aw(), await build(aside, aw()));
    await tick();
    main.dropEarlyTest();
    assert.equal(aw().terminated, true, "the helper's worker let go");
    assert.equal(FakeWorker.all.length, 2, "and no fresh one made for it");
    assert.equal(mw().terminated, false);
    assert.equal(restarts, 0, "the main kernel's bodies are kept");
    assert.equal(await early, false);
    await assert.rejects(aside.call("body_count"), (e: KernelError) => e.message === KERNEL_TEST_STOPPED, "the helper takes no more calls");
  }));

test("a Run joined to the helper's test hears its stages; TestLab's Cancel stops the helper, not the main kernel", () =>
  withTwo(async (main, mw, aside, aw) => {
    const heard: string[] = [];
    main.onTestProgress((s) => heard.push(s));
    let restarts = 0;
    main.onRestart(() => restarts++);
    const early = startAside(main, aside, aw(), await build(aside, aw()));
    await tick();
    const id = aw().lastOf("stress_test").id;
    aw().stage(id, "meshing");
    assert.deepEqual(heard, [], "no one asked yet");
    assert.equal(main.earlyTestStage(), "meshing", "the tour can say it");
    const { got } = await run(main, mw(), await build(main, mw()));
    assert.deepEqual(heard, ["meshing"], "the Run hears the stage it is at");
    aw().stage(id, "solving");
    assert.deepEqual(heard, ["meshing", "solving"], "then the rest");
    assert.equal(main.stopTesting(), true, "Cancel stops it");
    await assert.rejects(got, (e: KernelError) => e.message === KERNEL_TEST_STOPPED);
    assert.equal(aw().terminated, true);
    assert.equal(mw().terminated, false);
    assert.equal(restarts, 0);
    assert.equal(await early, false);
    assert.equal(main.stopTesting(), false, "nothing left to stop");
  }));

test("a Run joined to the helper's test gets its answer when it comes", () =>
  withTwo(async (main, mw, aside, aw) => {
    const early = startAside(main, aside, aw(), await build(aside, aw()));
    await tick();
    const { got } = await run(main, mw(), await build(main, mw()));
    aw().answer(aw().lastOf("stress_test").id, ANSWER);
    assert.equal(await got, ANSWER);
    assert.equal(await early, true);
    assert.equal(mw().count("stress_test"), 0);
  }));

test("a helper whose test is refused or whose kernel traps keeps nothing: the Run is sent", () =>
  withTwo(async (main, mw, aside, aw) => {
    const early = startAside(main, aside, aw(), await build(aside, aw()));
    await tick();
    aw().onmessage?.({ data: { id: aw().lastOf("stress_test").id, ok: false, error: { kind: "internal", inputs: [], message: "unreachable" }, stopped: true } });
    assert.equal(await early, false);
    const { got } = await run(main, mw(), await build(main, mw()));
    assert.equal(mw().count("stress_test"), 1);
    mw().answer(mw().lastOf("stress_test").id, { fresh: true });
    assert.deepEqual(await got, { fresh: true });
  }));

test("close: every call waiting fails, and every later one, in the words given; closing twice changes nothing", () =>
  withTwo(async (_main, _mw, aside, aw) => {
    const waiting = aside.call("body_count");
    aside.close(KERNEL_RESTARTED);
    aside.close(KERNEL_TEST_STOPPED);
    assert.equal(aw().terminated, true);
    await assert.rejects(waiting, (e: KernelError) => e.message === KERNEL_RESTARTED && e.kind === "internal" && e.inputs.length === 0, "the kernel's own kind of failure, on no input of the call");
    await assert.rejects(aside.call("body_count"), (e: KernelError) => e.message === KERNEL_RESTARTED);
    assert.equal(FakeWorker.all.length, 2, "no fresh worker");
  }));

test("once the helper's answer is in, Cancel has nothing of it to stop, and the helper's later stages reach no one here", async () => {
  // Answered.
  await withTwo(async (main, mw, aside, aw) => {
    const heard: string[] = [];
    main.onTestProgress((s) => heard.push(s));
    void startAside(main, aside, aw(), await build(aside, aw()));
    await tick();
    const { got } = await run(main, mw(), await build(main, mw()));
    aw().answer(aw().lastOf("stress_test").id, ANSWER);
    assert.equal(await got, ANSWER);
    await tick();
    assert.equal(main.stopTesting(), false, "nothing to stop");
    assert.equal(aw().terminated, false, "the helper isn't let go by it (the tour closes it)");
    // Another test on the helper: its stages are its own.
    void aside.call("stress_test", await build(aside, aw()), STUDY);
    await tick();
    aw().stage(aw().lastOf("stress_test").id, "solving");
    assert.deepEqual(heard, []);
  });
  // Refused.
  await withTwo(async (main, mw, aside, aw) => {
    void startAside(main, aside, aw(), await build(aside, aw()));
    await tick();
    const { got } = await run(main, mw(), await build(main, mw()));
    aw().onmessage?.({ data: { id: aw().lastOf("stress_test").id, ok: false, error: { kind: "invalid-input", inputs: [], message: "too thin" } } });
    await assert.rejects(got);
    await tick();
    assert.equal(main.stopTesting(), false, "nothing to stop");
    assert.equal(aw().terminated, false);
  });
});

test("a later early test on another helper replaces the one before: the first helper let go, the second's answer kept", () =>
  withTwo(async (main, mw, aside, aw) => {
    const one = startAside(main, aside, aw(), await build(aside, aw()));
    await tick();
    const second = new KernelClient();
    const sw = FakeWorker.all[FakeWorker.all.length - 1];
    const two = startAside(main, second, sw, await build(second, sw));
    await tick();
    assert.equal(aw().terminated, true, "the first helper let go");
    assert.equal(await one, false);
    assert.equal(sw.count("stress_test"), 1, "the second started");
    sw.answer(sw.lastOf("stress_test").id, ANSWER);
    assert.equal(await two, true);
    const { got } = await run(main, mw(), await build(main, mw()));
    assert.equal(await got, ANSWER);
  }));

test("a Run joined to an earlier helper's test that answers late leaves Cancel to the later one's Run", () =>
  withTwo(async (main, mw, aside, aw) => {
    // Helper A's test, joined by a Run.
    void startAside(main, aside, aw(), await build(aside, aw()));
    await tick();
    const first = await run(main, mw(), await build(main, mw()));
    // Helper B's test (a moved body, another recipe), joined by another Run.
    const second = new KernelClient();
    const sw = FakeWorker.all[FakeWorker.all.length - 1];
    void startAside(main, second, sw, await build(second, sw, SPEC, 5));
    await tick();
    const later = await run(main, mw(), await build(main, mw(), SPEC, 5));
    // A answers now: Cancel still reaches B's Run.
    aw().answer(aw().lastOf("stress_test").id, ANSWER);
    assert.equal(await first.got, ANSWER);
    await tick();
    assert.equal(main.stopTesting(), true);
    await assert.rejects(later.got, (e: KernelError) => e.message === KERNEL_TEST_STOPPED);
    assert.equal(sw.terminated, true);
  }));
