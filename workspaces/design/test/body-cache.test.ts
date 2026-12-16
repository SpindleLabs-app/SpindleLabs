// BodyCache's overlapping uses (26g, the monkey's seed 8): the app's
// rebuilds and its settling share one cache, so a body is held once, and
// nothing is freed while a use runs. On a stand-in kernel whose handles
// count from 1 and whose frees can be held back, so each interleaving is
// set up exactly.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { BodyHandle, BodySpec, KernelCalls } from "@fission/core";
import { BodyCache } from "../src/rebuild.ts";

/** A kernel that builds handles 1, 2, 3… and keeps them until freed; a view of one not held is refused, as the real one does. */
function standIn() {
  const live = new Set<BodyHandle>();
  let next = 1;
  let gate: Promise<void> | null = null;
  let pieces = 1;
  const asked = { boolean: 0, move: 0 };
  const kernel: KernelCalls = {
    call: (async (op: string, arg: unknown) => {
      if (op === "body_build") {
        const h = next++ as BodyHandle;
        live.add(h);
        return h;
      }
      if (op === "body_view") {
        if (!live.has(arg as BodyHandle)) throw new Error(`body ${arg} is not held`);
        return { handle: arg };
      }
      if (op === "body_boolean") {
        // Each answer is `pieces` new bodies (the inputs stay held, as the real kernel's do).
        const bodies = Array.from({ length: pieces }, () => next++ as BodyHandle);
        for (const h of bodies) live.add(h);
        asked.boolean++;
        return { bodies, history: [] };
      }
      if (op === "body_move") {
        const h = next++ as BodyHandle;
        live.add(h);
        asked.move++;
        return h;
      }
      if (op === "body_free") {
        if (gate) await gate;
        if (!live.delete(arg as BodyHandle)) throw new Error(`body ${arg} freed twice`);
        return;
      }
      throw new Error(`no ${op}`);
    }) as KernelCalls["call"],
  };
  return {
    kernel,
    live: () => [...live].sort((a, b) => a - b),
    asked,
    /** How many bodies each body_boolean answers with. */
    pieces(n: number) {
      pieces = n;
    },
    /** The kernel replaced by a fresh one (KernelCalls.onRestart): nothing held, handles counting from 1 again. */
    restart() {
      live.clear();
      next = 1;
    },
    /** Frees wait until the returned function is called. */
    hold() {
      let open = () => {};
      gate = new Promise<void>((r) => (open = r));
      return () => {
        gate = null;
        open();
      };
    },
  };
}

const box = (h: number): BodySpec => ({ box: { width: 40, depth: 30, height: h } }) as unknown as BodySpec;

/** A promise and the function that settles it. */
function later() {
  let done = () => {};
  const p = new Promise<void>((r) => (done = r));
  return { p, done };
}

test("hand-worked: a settle overlapping a rebuild reuses the drawn body, keeps it while it runs, and frees only what no rebuild keeps", async () => {
  const k = standIn();
  const cache = new BodyCache(k.kernel);
  // Rebuild 1 draws the 20-high box: handle 1, kept.
  const one = await cache.using(async () => {
    const h = await cache.body(box(20));
    await cache.keepOnly([h]);
    return h;
  });
  assert.deepEqual([one, k.live()], [1, [1]]);
  // A settle starts: the 20-high box again is handle 1 (reused, not built twice), and it builds the 25-high one: 2.
  const settleGoesOn = later();
  const settle = cache.using(async () => {
    const before = await cache.body(box(20));
    const after = await cache.body(box(25));
    await settleGoesOn.p;
    // Still held while it runs, though rebuild 2 kept neither: their views are read.
    await cache.view(before);
    await cache.view(after);
    return [before, after];
  });
  await new Promise((r) => setImmediate(r));
  // Rebuild 2, meanwhile, draws a 30-high box (3) and keeps only that: nothing is freed yet, the settle is running.
  await cache.using(async () => {
    const h = await cache.body(box(30));
    await cache.keepOnly([h]);
  });
  assert.deepEqual(k.live(), [1, 2, 3], "nothing freed while the settle runs");
  settleGoesOn.done();
  assert.deepEqual(await settle, [1, 2]);
  // The settle ended, the last use: what rebuild 2 didn't keep (1 and 2) is freed; 3 stays, the one drawn.
  assert.deepEqual(k.live(), [3]);
  assert.equal(cache.size, 1);
});

test("with no use running, keepOnly frees at once, as before", async () => {
  const k = standIn();
  const cache = new BodyCache(k.kernel);
  const a = await cache.body(box(20));
  await cache.body(box(25));
  await cache.keepOnly([a]);
  assert.deepEqual(k.live(), [1]);
  await cache.clear();
  assert.deepEqual(k.live(), []);
});

test("a use's own bodies are freed when it ends, unless a keepOnly kept them meanwhile", async () => {
  // A cache never asked to keep anything (a settle's own, delete-ask's): all it built goes when the use ends.
  const k = standIn();
  const cache = new BodyCache(k.kernel);
  await cache.using(async () => {
    await cache.body(box(20));
    await cache.body(box(25));
  });
  assert.deepEqual(k.live(), []);
  // Kept by a keepOnly made during the use: it stays.
  await cache.using(async () => {
    const h = await cache.body(box(20)); // 3
    await cache.body(box(25)); // 4
    await cache.keepOnly([h]);
    assert.deepEqual(k.live(), [3, 4], "deferred while the use runs");
  });
  assert.deepEqual(k.live(), [3]);
});

test("a use that throws still ends: its bodies are freed and the error is its own", async () => {
  const k = standIn();
  const cache = new BodyCache(k.kernel);
  await assert.rejects(
    cache.using(async () => {
      await cache.body(box(20));
      throw new Error("the kernel refused the extrude");
    }),
    /the kernel refused the extrude/,
  );
  assert.deepEqual(k.live(), []);
  // Nothing is left counted as running: a keepOnly frees at once again.
  await cache.body(box(25));
  await cache.keepOnly([]);
  assert.deepEqual(k.live(), []);
});

test("a use begun while the last one's bodies are being freed keeps what it builds until it ends", async () => {
  // Use 1 ends and frees body 1 (the kernel slow to answer); use 2 begins meanwhile and builds 2, which no keepOnly
  // kept: it must not be freed under use 2, which reads its view, only once use 2 ends.
  const k = standIn();
  const cache = new BodyCache(k.kernel);
  await cache.using(async () => void (await cache.body(box(20))));
  // (Freed at once: the first use found nothing to wait for.) Again, with the free held back this time.
  await cache.using(async () => void (await cache.body(box(21)))); // 2, freed
  const open = k.hold();
  const ending = cache.using(async () => void (await cache.body(box(22)))); // 3: its free waits at the gate
  await new Promise((r) => setImmediate(r));
  const twoGoesOn = later();
  const two = cache.using(async () => {
    const h = await cache.body(box(23)); // 4
    await twoGoesOn.p;
    await cache.view(h);
    return h;
  });
  await new Promise((r) => setImmediate(r));
  open(); // 3 is freed; the loop must stop there, 4 belongs to a running use
  await ending;
  assert.deepEqual(k.live(), [4]);
  twoGoesOn.done();
  assert.equal(await two, 4);
  assert.deepEqual(k.live(), []);
});

test("closed during a use: everything is freed once the use ends, and nothing more is built", async () => {
  const k = standIn();
  const cache = new BodyCache(k.kernel);
  const goesOn = later();
  const use = cache.using(async () => {
    const h = await cache.body(box(20));
    await goesOn.p;
    await cache.view(h);
  });
  await new Promise((r) => setImmediate(r));
  await cache.close();
  assert.deepEqual(k.live(), [1], "still in use");
  goesOn.done();
  await use;
  assert.deepEqual(k.live(), []);
  await assert.rejects(cache.body(box(25)), /closed/);
});

test("closed during a rebuild: the rebuild's own keepOnly at its end keeps nothing (two quick Undos, real-use hunt C1)", async () => {
  // rebuildTimeline is cache.using(build, then keepOnly(what it built)). Every Undo remounts Design, closing the old cache
  // while its rebuild runs. Worked by hand: handle 1 is built, the cache is closed (it frees nothing yet, the use runs),
  // then the rebuild asks to keep [1]. A closed cache keeps nothing, so when the use ends handle 1 is freed: live is [].
  // Before the fix keepOnly put [1] back as wanted and the end of the use kept it, out of reach of any cache, for good.
  const k = standIn();
  const cache = new BodyCache(k.kernel);
  const goesOn = later();
  const rebuild = cache.using(async () => {
    const h = await cache.body(box(20));
    await goesOn.p;
    await cache.keepOnly([h]);
  });
  await new Promise((r) => setImmediate(r));
  await cache.close();
  assert.deepEqual(k.live(), [1], "still in use");
  goesOn.done();
  await rebuild;
  assert.deepEqual(k.live(), [], "the closed cache's body is freed");
});

test("a fresh kernel: forget drops every old handle unfreed, and each body is built again", async () => {
  const k = standIn();
  const cache = new BodyCache(k.kernel);
  assert.equal(await cache.body(box(10)), 1);
  assert.equal(await cache.body(box(20)), 2);
  await cache.keepOnly([1, 2]);
  k.restart();
  cache.forget();
  assert.equal(cache.size, 0);
  // The fresh kernel hands out 1 again, now for the 20 mm box: asked for it, the cache builds it (one build, handle 1)
  // and never answers the old handle 2, which the fresh kernel doesn't hold.
  assert.equal(await cache.body(box(20)), 1);
  assert.deepEqual(await cache.view(1), { handle: 1 });
  // Keeping it frees nothing: the old 1 and 2 are not freed on the fresh kernel (that would free the new 1, or fail).
  await cache.keepOnly([1]);
  assert.deepEqual(k.live(), [1]);
  // The 10 mm box is built anew too, as 2.
  assert.equal(await cache.body(box(10)), 2);
  assert.deepEqual(k.live(), [1, 2]);
});

// Issue #487 (the monkey's seed 202611100): typing a height in Properties settles each keystroke's design while the
// last one still settles, so two uses asked the same Combine's boolean at once. Both asked the kernel, the second
// answer was stored over the first under the same key, and the first answer's body was never freed (the kernel held
// one body more than any rebuild kept). Worked by hand: target 1 and tool 2 built, then one answer, 3, for both asks.
test("issue #487: the same boolean asked by two uses at once is asked of the kernel once, and every body is freed", async () => {
  const k = standIn();
  const cache = new BodyCache(k.kernel);
  const [target, tool] = [await cache.body(box(20)), await cache.body(box(25))];
  await cache.keepOnly([target, tool]);
  const ask = () => cache.using(async () => (await cache.boolean(target, [tool], "intersect")).bodies);
  const [a, b] = await Promise.all([ask(), ask()]);
  assert.deepEqual([a, b, k.asked.boolean], [[3], [3], 1], "one answer, handed to both");
  assert.deepEqual(k.live(), [1, 2], "the answer no keepOnly kept is freed when the uses end");
  await cache.clear();
  assert.deepEqual(k.live(), [], "nothing left in the kernel");
});

test("issue #487: the same move asked by two uses at once is asked of the kernel once, and every body is freed", async () => {
  const k = standIn();
  const cache = new BodyCache(k.kernel);
  const body = await cache.body(box(20));
  const motions = [{ shift: [5, 0, 0] }] as never;
  const ask = () => cache.using(() => cache.moved(body, motions));
  const [a, b] = await Promise.all([ask(), ask()]);
  assert.deepEqual([a, b, k.asked.move], [2, 2, 1], "one answer, handed to both");
  await cache.clear();
  assert.deepEqual(k.live(), [], "nothing left in the kernel");
});

test("a boolean asked again after one of its two pieces was freed never loses the piece still held", async () => {
  // Target 1, tool 2; the first answer is pieces 3 and 4. A rebuild keeps only piece 3 (4 is freed), so the answer is
  // asked again: pieces 5 and 6. Piece 3 is still in the kernel and must still be freed once nothing keeps it.
  const k = standIn();
  k.pieces(2);
  const cache = new BodyCache(k.kernel);
  const [target, tool] = [await cache.body(box(20)), await cache.body(box(25))];
  assert.deepEqual((await cache.boolean(target, [tool], "subtract")).bodies, [3, 4]);
  await cache.keepOnly([1, 2, 3]);
  assert.deepEqual(k.live(), [1, 2, 3]);
  assert.deepEqual((await cache.boolean(target, [tool], "subtract")).bodies, [5, 6], "asked again: 4 is gone");
  await cache.keepOnly([1, 2, 5, 6]);
  assert.deepEqual(k.live(), [1, 2, 5, 6], "piece 3 freed once nothing keeps it");
  await cache.clear();
  assert.deepEqual(k.live(), []);
});

// Body stores of their own (bug-reports #23): an STL export, a TestLab Run's body or a check of an edit rebuilds on a
// store of its own and closes it; the monkey counts a leak only once none is open, so the count must say exactly when
// the kernel no longer holds any of their bodies. Counted from the count before each test (the count is one per page).

test("hand-worked: a store of its own counts while open and until its bodies are freed; the app's own store never counts", async () => {
  const k = standIn();
  const was = BodyCache.ownStoresOpen();
  const main = new BodyCache(k.kernel);
  await main.body(box(10)); // 1
  assert.equal(BodyCache.ownStoresOpen(), was, "the app's store is not one of its own");
  const own = BodyCache.ofItsOwn(k.kernel);
  assert.equal(BodyCache.ownStoresOpen(), was + 1);
  await own.body(box(20)); // 2
  await own.body(box(25)); // 3
  assert.deepEqual(k.live(), [1, 2, 3]);
  // The kernel frees slowly: closed, the store still counts while its bodies 2 and 3 are held.
  const open = k.hold();
  const closing = own.close();
  await new Promise((r) => setImmediate(r));
  assert.equal(BodyCache.ownStoresOpen(), was + 1, "counted out only once its bodies are freed");
  open();
  await closing;
  assert.deepEqual([BodyCache.ownStoresOpen(), k.live()], [was, [1]]);
  // Closed again, it is not counted out twice.
  await own.close();
  assert.equal(BodyCache.ownStoresOpen(), was);
  await main.close();
  assert.deepEqual([BodyCache.ownStoresOpen(), k.live()], [was, []]);
});

test("hand-worked: a store of its own closed while a use runs counts until that use ends and frees its bodies", async () => {
  const k = standIn();
  const was = BodyCache.ownStoresOpen();
  const own = BodyCache.ofItsOwn(k.kernel);
  const goesOn = later();
  const use = own.using(async () => {
    await own.body(box(20)); // 1
    await goesOn.p;
  });
  await new Promise((r) => setImmediate(r));
  await own.close();
  assert.deepEqual([BodyCache.ownStoresOpen(), k.live()], [was + 1, [1]], "closed, but its use still holds body 1");
  goesOn.done();
  await use;
  assert.deepEqual([BodyCache.ownStoresOpen(), k.live()], [was, []]);
});

test("hand-worked: a store of its own whose free the kernel refuses still counts out when closed (its free is tried once more)", async () => {
  const k = standIn();
  const was = BodyCache.ownStoresOpen();
  const own = BodyCache.ofItsOwn(k.kernel);
  await own.body(box(20)); // 1
  k.restart(); // the kernel forgot body 1: freeing it is refused
  await own.close();
  assert.equal(BodyCache.ownStoresOpen(), was);
});

test("seeded: across random builds, uses and closes of stores of their own, the count is the stores whose bodies the kernel may still hold", async () => {
  // Model: a store of its own counts until it is closed and no use of it runs; once none counts, the kernel holds only
  // the app's own store's bodies.
  for (let seed = 1; seed <= 40; seed++) {
    let s = seed * 2654435761;
    const rand = (n: number) => {
      s = (s ^ (s << 13)) >>> 0;
      s = (s ^ (s >>> 17)) >>> 0;
      s = (s ^ (s << 5)) >>> 0;
      return s % n;
    };
    const k = standIn();
    const was = BodyCache.ownStoresOpen();
    const main = new BodyCache(k.kernel);
    const kept = new Set<BodyHandle>();
    const stores: { cache: BodyCache; closed: boolean; uses: { end: () => void; ended: Promise<void> }[] }[] = [];
    const counting = () => stores.filter((x) => !x.closed || x.uses.length > 0).length;
    for (let step = 0; step < 30; step++) {
      const pick = rand(6);
      const open = stores.filter((x) => !x.closed);
      if (pick === 0 || open.length === 0) stores.push({ cache: BodyCache.ofItsOwn(k.kernel), closed: false, uses: [] });
      else if (pick === 1) kept.add(await main.body(box(1 + rand(5))));
      else if (pick === 2) await open[rand(open.length)].cache.body(box(1 + rand(5)), rand(2));
      else if (pick === 3) {
        const x = open[rand(open.length)];
        const goesOn = later();
        let started = () => {};
        const going = new Promise<void>((r) => (started = r));
        const ended = x.cache.using(async () => {
          await x.cache.body(box(1 + rand(5)));
          started();
          await goesOn.p;
        });
        await going;
        const use = { end: goesOn.done, ended };
        x.uses.push(use);
        void ended.then(() => x.uses.splice(x.uses.indexOf(use), 1));
      } else if (pick === 4) {
        const x = open[rand(open.length)];
        await x.cache.close();
        x.closed = true;
      } else {
        const busy = stores.filter((x) => x.uses.length > 0);
        if (busy.length > 0) {
          const x = busy[rand(busy.length)];
          const use = x.uses[0];
          use.end();
          await use.ended;
          await new Promise((r) => setImmediate(r));
        }
      }
      assert.equal(BodyCache.ownStoresOpen() - was, counting(), `seed ${seed} step ${step}`);
    }
    for (const x of stores) {
      if (!x.closed) await x.cache.close();
      x.closed = true;
      for (const use of [...x.uses]) {
        use.end();
        await use.ended;
      }
      await new Promise((r) => setImmediate(r));
    }
    assert.equal(BodyCache.ownStoresOpen(), was, `seed ${seed}: every store closed`);
    assert.deepEqual(k.live(), [...kept].sort((a, b) => a - b), `seed ${seed}: only the app's own store's bodies are left`);
    await main.close();
  }
});

test("every store Design makes for one piece of work is one of its own: only the app's store and ofItsOwn say new BodyCache", async () => {
  // A store made with `new BodyCache` for an export or a check would hold its bodies unseen by the count, and the monkey
  // would read them as a leak again (bug-reports #23). Broken on purpose (representations.ts bodyMeshes made with
  // `new BodyCache`), this lists it.
  const { readdirSync, readFileSync } = await import("node:fs");
  const dir = new URL("../src/", import.meta.url);
  const found = readdirSync(dir).filter((f) => f.endsWith(".ts")).flatMap((f) => readFileSync(new URL(f, dir), "utf8").split("\n").flatMap((line, i) => (/new BodyCache\(/.test(line) ? [`${f}:${i + 1}`] : [])));
  assert.equal(found.length, 2, found.join(", "));
  assert.ok(found.some((at) => at.startsWith("rebuild.ts:")), "ofItsOwn's own");
  assert.ok(found.some((at) => at.startsWith("workspace.ts:")), "the app's store, kept while Design is open");
  // A store on a helper kernel is not counted (its bodies are never the app kernel's): only Combine's exact preview makes
  // one, from the helper kernel main.ts hands it. Broken on purpose (the Through all boxes' store made onHelperKernel on
  // the app's kernel), this lists it.
  const helper = readdirSync(dir).filter((f) => f.endsWith(".ts")).flatMap((f) => readFileSync(new URL(f, dir), "utf8").split("\n").flatMap((line, i, lines) => (/BodyCache\.onHelperKernel\(/.test(line) ? [{ at: `${f}:${i + 1}`, line, before: lines[i - 1] }] : [])));
  assert.equal(helper.length, 1, helper.map((h) => h.at).join(", "));
  assert.match(helper[0].at, /^workspace\.ts:/);
  assert.match(helper[0].before, /const k = ctx\.helperKernel\?\.\(\) \?\? null;/, "k is the kernel ctx.helperKernel gave");
  assert.match(helper[0].line, /BodyCache\.onHelperKernel\(k\)/, "made only on that kernel, never the app's");
});
