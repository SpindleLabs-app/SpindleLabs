// The line presses stand in (presses.ts; private bug-reports #62, #76): hand-worked orders, each written out as what a
// person pressing slowly would get, then seeded sequences against that same slow run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createPresses, type Presses, type PressesOptions } from "../src/model/presses.ts";

const tick = () => new Promise<void>((r) => setImmediate(r));
/** Work that ends when told. */
function work(): { done: Promise<void>; end(): void; fail(e: Error): void } {
  let end!: () => void, fail!: (e: Error) => void;
  const done = new Promise<void>((r, j) => ((end = r), (fail = j)));
  return { done, end, fail };
}

test("with nothing before it a press runs inside the event that made it", () => {
  const p = createPresses();
  const log: string[] = [];
  assert.equal(p.press(() => log.push("a")), true);
  assert.deepEqual(log, ["a"], "already run, no tick waited");
  assert.equal(p.clear(), true);
});

test("a press waits for all the work before it, and the ones behind keep their order", async () => {
  // OK (checked by the kernel), then a click on a body, then its height. Slowly: ok, click, height.
  const p = createPresses();
  const log: string[] = [];
  const ok = work();
  p.press(() => (log.push("ok pressed"), ok.done.then(() => void log.push("ok recorded"))));
  assert.equal(p.press(() => log.push("click")), false);
  assert.equal(p.press(() => log.push("height")), false);
  await tick();
  assert.deepEqual(log, ["ok pressed"]);
  assert.equal(p.waiting(), 2);
  ok.end();
  await tick();
  assert.deepEqual(log, ["ok pressed", "ok recorded", "click", "height"]);
  assert.equal(p.clear(), true);
});

test("work a waiting press begins holds the ones behind it (presses after a waiting Undo are for the design it leaves)", async () => {
  const p = createPresses();
  const log: string[] = [];
  const [draw, undo] = [work(), work()];
  p.press(() => draw.done);
  p.press(() => (log.push("undo"), undo.done));
  p.press(() => log.push("draw right"));
  draw.end();
  await tick();
  assert.deepEqual(log, ["undo"], "the shape drawn after it still waits");
  undo.end();
  await tick();
  assert.deepEqual(log, ["undo", "draw right"]);
});

test("work told of from outside a press (a settle) is waited for too, however it ends", async () => {
  const p = createPresses();
  const log: string[] = [];
  const settle = work();
  assert.equal(p.work(settle.done), settle.done, "given back as it was");
  settle.done.catch(() => {});
  p.press(() => log.push("next"));
  await tick();
  assert.deepEqual(log, []);
  settle.fail(new Error("the kernel said no"));
  await tick();
  assert.deepEqual(log, ["next"]);
});

test("a press made while one is carried out is part of it", async () => {
  // Delete calls the menu's Delete, itself a press: standing behind Delete's own work it would wait for itself.
  const p = createPresses();
  const log: string[] = [];
  const plan = work();
  p.press(() => {
    assert.equal(p.press(() => (log.push("inner"), plan.done)), true);
    log.push("outer");
  });
  p.press(() => log.push("after"));
  await tick();
  assert.deepEqual(log, ["inner", "outer"], "and what the inner one began is waited for");
  plan.end();
  await tick();
  assert.deepEqual(log, ["inner", "outer", "after"]);
});

test("a press that throws or fails is told of, and the line goes on", async () => {
  const told: string[] = [];
  const p = createPresses({ failed: (e, what) => void told.push(`${what}: ${(e as Error).message}`) });
  const log: string[] = [];
  const first = work();
  p.press(() => first.done, { what: "First" });
  p.press(() => { throw new Error("broke"); }, { what: "Rename" });
  p.press(() => log.push("next"));
  first.fail(new Error("refused"));
  await tick();
  assert.deepEqual(told, ["First: refused", "Rename: broke"]);
  assert.deepEqual(log, ["next"]);
  p.press(() => void p.press(() => Promise.reject(new Error("inside"))), { what: "Delete" });
  await tick();
  assert.equal(told.at(-1), "Delete: inside");
});

test("typing on in one box waits for nothing of its own; another press waits for all of it", async () => {
  // Width: 1, 10 while the 1 still settles. The digits go in at once (a reload keeps "10"), Delete waits for both.
  const p = createPresses();
  const log: string[] = [];
  const [one, ten] = [work(), work()];
  p.press(() => (log.push("1"), one.done), { key: "width" });
  assert.equal(p.press(() => (log.push("10"), ten.done), { key: "width" }), true);
  p.press(() => log.push("delete"));
  one.end();
  await tick();
  assert.deepEqual(log, ["1", "10"]);
  ten.end();
  await tick();
  assert.deepEqual(log, ["1", "10", "delete"]);
});

test("typing in line keeps its place and only its last text; another box, or a press between, makes it a new one", async () => {
  const p = createPresses();
  const log: string[] = [];
  const ok = work();
  p.press(() => ok.done);
  const type = (key: string, text: string) => p.press(() => log.push(`${key} ${text}`), { key });
  assert.equal(type("height", "2"), false, "an OK is not its own settling");
  type("height", "23");
  type("width", "4");
  type("height", "5");
  p.press(() => log.push("click"));
  type("height", "6");
  assert.equal(p.waiting(), 5);
  ok.end();
  await tick();
  assert.deepEqual(log, ["height 23", "width 4", "height 5", "click", "height 6"]);
});

test("Cancel straight after an OK takes it back, in line or being checked; later it is a press of its own", async () => {
  const p = createPresses();
  const log: string[] = [];
  const ok = (w: ReturnType<typeof work>) => p.press(() => (log.push("ok"), w.done), { cancellable: true });
  assert.equal(p.callOff(), false, "nothing pressed");
  // Being checked: waited for no longer, so the next tool opens at once.
  const checked = work();
  ok(checked);
  assert.equal(p.calledOff(checked.done), false);
  assert.equal(p.callOff(), true);
  assert.equal(p.calledOff(checked.done), true);
  assert.equal(p.clear(), true);
  checked.end();
  await tick();
  // In line behind a settle: never run.
  const settle = work();
  p.work(settle.done);
  ok(work());
  assert.equal(p.callOff(), true);
  assert.equal(p.waiting(), 0);
  assert.equal(p.clear(), false, "the settle goes on");
  assert.equal(p.callOff(), false, "and is no OK");
  settle.end();
  await tick();
  assert.deepEqual(log, ["ok"]);
  // Something pressed since: Cancel is for that.
  const last = work();
  ok(last);
  p.press(() => log.push("click"));
  assert.equal(p.callOff(), false);
  last.end();
  await tick();
  assert.deepEqual(log, ["ok", "ok", "click"]);
});

test("calling off the only press in line lets the page's hold go", async () => {
  let held = 0;
  const p = createPresses({ hold: (w) => (held++, void w.then(() => held--)) });
  const settle = work();
  p.work(settle.done);
  p.press(() => {}, { cancellable: true });
  assert.equal(held, 1);
  p.callOff();
  await tick();
  assert.equal(held, 0);
});

test("typing never overtakes a press already in line, nor other work under way beside its own settling", async () => {
  const p = createPresses();
  const log: string[] = [];
  const [one, other] = [work(), work()];
  p.press(() => (log.push("1"), one.done), { key: "width" });
  p.press(() => log.push("delete"));
  assert.equal(p.press(() => log.push("10"), { key: "width" }), false, "Delete was pressed first");
  one.end();
  await tick();
  assert.deepEqual(log, ["1", "delete", "10"]);
  // Its own settling and another step's: the other's is waited for.
  const own = work();
  p.press(() => own.done, { key: "width" });
  p.work(other.done);
  assert.equal(p.press(() => log.push("104"), { key: "width" }), false);
  own.end();
  await tick();
  assert.equal(log.length, 3);
  other.end();
  await tick();
  assert.equal(log.at(-1), "104");
});

test("work told of twice is still the press's own: Cancel takes it back once", () => {
  const p = createPresses();
  const ok = work();
  p.press(() => ok.done, { cancellable: true });
  p.work(ok.done);
  assert.equal(p.callOff(), true);
  assert.equal(p.clear(), true);
});

test("calling off from inside a press runs nothing in the middle of it", async () => {
  const p = createPresses();
  const log: string[] = [];
  const first = work();
  p.press(() => first.done);
  p.press(() => {
    log.push("start");
    assert.equal(p.clear(), false, "one still stands in line");
    assert.equal(p.callOff(), true);
    log.push("end");
  });
  p.press(() => log.push("behind"));
  p.press(() => log.push("ok"), { cancellable: true });
  first.end();
  await tick();
  assert.deepEqual(log, ["start", "end", "behind"]);
});

test("with nobody to tell, a press that throws, fails or is lost still leaves the line going", async () => {
  const p = createPresses();
  const handlers = { go() {} };
  const door = p.door("design", handlers);
  p.shut("design", handlers);
  p.press(() => { throw new Error("broke"); });
  p.press(() => Promise.reject(new Error("refused")));
  door.go();
  await tick();
  assert.equal(p.clear(), true);
});

test("a door reaches the workspace on screen when the turn comes, or says it was lost", async () => {
  // Undo mounts Design afresh: a click on Body 2 made while it waits must reach the new Design, not the one put away.
  const lost: (string | undefined)[] = [];
  const p = createPresses({ lost: (what) => void lost.push(what) });
  const log: string[] = [];
  const mount = (n: number) => ({ select: (body: string) => void log.push(`design ${n}: ${body}`) });
  const [first, second] = [mount(1), mount(2)];
  const door = p.door("design", first, { select: { what: "The click" } });
  assert.equal(door.select("body-1"), true);
  const undo = work();
  p.press(() => undo.done.then(() => void p.door("design", second)));
  p.press(() => {});
  assert.equal(door.select("body-2"), false);
  undo.end();
  await tick();
  assert.deepEqual(log, ["design 1: body-1", "design 2: body-2"]);
  p.shut("design", first);
  door.select("body-3");
  assert.equal(log.at(-1), "design 2: body-3", "the old one put away later shuts nothing");
  p.shut("design", second);
  door.select("body-4");
  assert.deepEqual([log.length, lost], [3, ["The click"]]);
});

test("a door's settings may come from what was pressed (a size box's own key)", async () => {
  const p = createPresses();
  const log: string[] = [];
  const door = p.door("design", { size: (box: string, text: string) => void log.push(box + text) }, { size: (box) => ({ key: `size ${box}` }) });
  const ok = work();
  p.press(() => ok.done);
  door.size("w", "1");
  door.size("w", "12");
  door.size("h", "3");
  ok.end();
  await tick();
  assert.deepEqual(log, ["w12", "h3"]);
});

test("ask answers in its turn, holds the next press until it has, and hands its failure to whoever asked", async () => {
  // Height typed, Save, Delete an extrude: the file has the extrude.
  const told: unknown[] = [];
  const p = createPresses({ failed: (e) => void told.push(e) });
  let design = "extrude";
  const [ok, read] = [work(), work()];
  p.press(() => ok.done.then(() => void (design += "+height")));
  const file = p.ask(async () => { await read.done; return design; });
  p.press(() => void (design = "deleted"));
  ok.end();
  await tick();
  assert.equal(design, "extrude+height");
  read.end();
  assert.equal(await file, "extrude+height");
  await tick();
  assert.equal(design, "deleted");
  await assert.rejects(p.ask(() => { throw new Error("no room"); }), /no room/);
  assert.equal(await p.ask(() => 3), 3);
  await tick();
  assert.deepEqual(told, []);
  assert.equal(p.clear(), true);
});

test("the page is held while presses wait, once, until the last has begun", async () => {
  const holds: string[] = [];
  let n = 0;
  const p = createPresses({ hold: (w) => { const k = ++n; holds.push(`hold ${k}`); void w.then(() => holds.push(`let go ${k}`)); } });
  const [a, b] = [work(), work()];
  p.press(() => a.done);
  assert.deepEqual(holds, [], "nothing waits");
  p.press(() => b.done);
  p.press(() => {});
  a.end();
  await tick();
  assert.deepEqual(holds, ["hold 1"]);
  b.end();
  await tick();
  assert.deepEqual(holds, ["hold 1", "let go 1"]);
  const c = work();
  p.press(() => c.done);
  p.press(() => {});
  assert.equal(holds.at(-1), "hold 2");
  c.end();
  await tick();
  assert.equal(holds.at(-1), "let go 2");
});

test("listeners hear of every wait and its end", async () => {
  const p = createPresses();
  const seen: string[] = [];
  const stop = p.onChange(() => void seen.push(`${p.waiting()}${p.clear() ? " clear" : ""}`));
  const a = work();
  p.press(() => a.done);
  p.press(() => {});
  a.end();
  await tick();
  assert.deepEqual(seen, ["0", "1", "0 clear"]);
  stop();
  p.press(() => {});
  assert.equal(seen.length, 3);
});

// ---- Seeded: any presses, at any speed, end as the same presses made slowly ----

function random(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let x = t;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
/** One press of a toy app: a design (its steps), a selected body, an undo that mounts a new view. */
type Toy = { kind: "step" | "ok" | "select" | "size" | "undo" | "save" | "delete"; n: number };
const KINDS = ["step", "ok", "select", "size", "undo", "save", "delete"] as const;

/** The toy app played with `presses`; the kernel's answers come when `kernel` says. Returns what it ends as. */
async function play(list: readonly Toy[], make: (o: PressesOptions) => Presses, kernel: (work: () => void) => void, between: () => Promise<void>) {
  const p = make({});
  let steps: string[] = [];
  let selected = 0;
  const files: string[] = [];
  const answer = () => new Promise<void>((r) => kernel(r));
  /** Records, then settles: the settled step is another object, as Design's is. */
  const record = (name: string) => {
    steps = [...steps, name];
    const mine = steps;
    void p.work(answer().then(() => { if (steps === mine) steps = [...steps.slice(0, -1), `${name}!`]; }));
  };
  let view = 0;
  const mount = () => {
    const mine = ++view;
    const alive = () => { if (mine !== view) throw new Error("a press reached a view put away"); };
    return p.door("toy", {
      step(n: number) { alive(); record(`step ${n}`); },
      async ok(n: number) { alive(); const before = steps; await answer(); if (steps !== before) return void (steps = [...steps, "DROPPED"]); await answer(); record(`ok ${n}`); },
      select(n: number) { alive(); selected = n; },
      size(n: number) { alive(); record(`body ${selected} is ${n}`); },
      delete() { alive(); if (steps.length > 0) p.press(() => answer().then(() => record(`delete ${selected}`))); },
    });
  };
  let door = mount();
  for (const { kind, n } of list) {
    if (kind === "undo") p.press(async () => { await answer(); steps = steps.slice(0, -1); door = mount(); });
    else if (kind === "save") void p.ask(async () => { const read = steps.join(); await answer(); files.push(read); });
    else if (kind === "delete") door.delete();
    else door[kind](n);
    await between();
  }
  return { p, end: () => ({ steps, selected, files }) };
}

test("2,000 seeded sequences: made fast, whatever order the kernel's answers let them on, they end as made slowly", async () => {
  let waited = 0;
  for (let seed = 1; seed <= 2000; seed++) {
    const r = random(seed);
    const list: Toy[] = Array.from({ length: 2 + Math.floor(r() * 9) }, () => ({ kind: KINDS[Math.floor(r() * KINDS.length)], n: Math.floor(r() * 5) }));
    const settle = async (q: (() => void)[], p: Presses) => { for (let idle = 0; idle < 3; ) { const a = q.shift(); a?.(); await tick(); idle = p.clear() && q.length === 0 ? idle + 1 : 0; } };
    const slowQ: (() => void)[] = [];
    let slowP!: Presses;
    const slow = await play(list, (o) => (slowP = createPresses(o)), (w) => void slowQ.push(w), () => settle(slowQ, slowP));
    // Fast: a random few of the answers owed come, in the order asked, between two presses; often none.
    const fastQ: (() => void)[] = [];
    let fastP!: Presses;
    const fast = await play(list, (o) => (fastP = createPresses(o)), (w) => void fastQ.push(w), async () => {
      for (let k = Math.floor(r() * 3); k > 0; k--) { fastQ.shift()?.(); await tick(); }
      if (fastP.waiting() > 0) waited++;
    });
    await settle(fastQ, fastP);
    assert.deepEqual(fast.end(), slow.end(), `seed ${seed}: ${JSON.stringify(list)}`);
    assert.ok(!fast.end().steps.includes("DROPPED"), `seed ${seed}`);
  }
  assert.ok(waited > 2000, `the presses did overtake the kernel (${waited})`);
});

test("the seeded check can fail: with presses that don't wait, most sequences end otherwise", async () => {
  // Today's app in small: every press runs at once, whatever is under way.
  const rash = (): Presses => {
    const real = createPresses();
    return { ...real, press: (run) => (void Promise.resolve(run()).catch(() => {}), true), ask: async (run) => run(), work: (w) => w,
      door: (_n, h) => Object.fromEntries(Object.entries(h).map(([k, f]) => [k, (...a: unknown[]) => (void Promise.resolve((f as (...x: unknown[]) => unknown)(...a)).catch(() => {}), true)])) as never };
  };
  let wrong = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const r = random(seed);
    const list: Toy[] = Array.from({ length: 2 + Math.floor(r() * 9) }, () => ({ kind: KINDS[Math.floor(r() * KINDS.length)], n: Math.floor(r() * 5) }));
    const run = async (make: (o: PressesOptions) => Presses, slow: boolean) => {
      const q: (() => void)[] = [];
      const drain = async () => { for (let idle = 0; idle < 4; ) { const a = q.shift(); a?.(); await tick(); idle = q.length === 0 ? idle + 1 : 0; } };
      const got = await play(list, make, (w) => void q.push(w), slow ? drain : async () => {});
      await drain();
      return got.end();
    };
    if (JSON.stringify(await run(rash, false)) !== JSON.stringify(await run(createPresses, true))) wrong++;
  }
  assert.ok(wrong > 100, `${wrong} of 200 ended otherwise`);
});

test("a press that goes on later keeps its place: what it presses then goes before what was pressed after it", async () => {
  // Duplicate waits for the bodies to be drawn, then presses its own command; Colour was pressed after it. Slowly: duplicate, colour.
  for (const kept of [true, false]) {
    const p = createPresses();
    const log: string[] = [];
    const drawn = work();
    const copied = work();
    p.press(() => {
      const go = () => void p.press(() => (log.push("duplicate"), copied.done));
      return drawn.done.then(kept ? p.within(go) : go);
    });
    p.press(() => log.push("colour"));
    drawn.end();
    await tick();
    // Without `within` it is a new press, at the end of the line: the fault of private bug-reports #100.
    assert.deepEqual(log, kept ? ["duplicate"] : ["colour", "duplicate"]);
    copied.end();
    await tick();
    assert.deepEqual(log, kept ? ["duplicate", "colour"] : ["colour", "duplicate"]);
    assert.equal(p.clear(), true);
  }
});

test("within gives back what it runs, passes its arguments on, and is over when it throws; outside a press it changes nothing", () => {
  const p = createPresses();
  const twice = (n: number) => 2 * n;
  assert.equal(p.within(twice), twice);
  let later!: (n: number) => number;
  let bad!: () => void;
  p.press(() => {
    later = p.within(twice);
    bad = p.within(() => {
      throw new Error("no");
    });
  });
  assert.equal(later(3), 6);
  assert.throws(bad, /no/);
  // A press made now is a press of its own again: its work is under way, so the next one waits.
  p.press(() => new Promise<void>(() => {}));
  assert.equal(p.press(() => {}), false);
});

test("opening: from the press of a tool until it is open, waiting in line or at work, and for no other press", async () => {
  const p = createPresses();
  const [first, tool] = [work(), work()];
  p.press(() => first.done);
  assert.equal(p.opening(), false, "work of a press that opens nothing");
  p.press(() => tool.done, { opens: true });
  assert.equal(p.opening(), true, "in line");
  first.end();
  await tick();
  assert.equal(p.waiting(), 0);
  assert.equal(p.opening(), true, "being opened");
  tool.end();
  await tick();
  assert.equal(p.opening(), false);
});

test("opening: not while a press that opens nothing stands in line, nor for work told of from outside a press", async () => {
  const p = createPresses();
  const [settle, plain] = [work(), work()];
  void p.work(settle.done);
  assert.equal(p.opening(), false, "work from no press");
  p.press(() => plain.done);
  assert.equal(p.waiting(), 1);
  assert.equal(p.opening(), false, "a plain press in line");
  settle.end();
  plain.end();
  await tick();
  assert.equal(p.clear(), true);
});

test("a press nothing takes, with nobody told of lost ones, is no failure", () => {
  const failed: unknown[] = [];
  const p = createPresses({ failed: (e) => void failed.push(e) });
  const handlers = { go() {} };
  const door = p.door("design", handlers);
  p.shut("design", handlers);
  door.go();
  assert.deepEqual(failed, []);
});
