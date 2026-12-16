// The Join chooser's live preview (join-preview.ts), worked by hand: which bodies a Join of the ticks tests (the same
// as Join stores), each face's colour from the union's answer, the words, and newestOnly against a simple model over
// seeded runs of asks and answers. The real kernel's union, previewed and then Run: packages/testing
// `journeys/testlab-join-preview.journey.ts`; the browser: apps/fission `e2e/testlab-join.mjs`.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { StableId } from "@fission/core";
import { DROPPED, fateCounts, joinPlan, MERGED, newestOnly, previewColours, previewWords, TICKED } from "../src/join-preview.ts";
import { apartWords } from "../src/join.ts";
import { SUGGESTS } from "./shape-words.ts";

const body = (n: number) => ({ ref: { kind: "body" as const, id: `body:feature-${n}` as StableId }, label: `Body ${n}` });
const ids = (...ns: number[]) => new Set(ns.map((n) => body(n).ref.id));
const labels = (p: ReturnType<typeof joinPlan>) => p?.bodies.map((b) => b.label) ?? null;

test("hand-worked: the bodies a Join of the ticks tests, in Design's order with the study's own body first", () => {
  const listed = [body(1), body(2), body(3)];
  // Only the study's own body ticked: Join is off.
  assert.equal(joinPlan(body(2).ref.id, listed, { all: false, ids: ids(2) }), null);
  // Bodies 2 and 3 ticked, the study on Body 3: Body 3 first, then Body 2 (Design lists it before 1's absence).
  assert.deepEqual(labels(joinPlan(body(3).ref.id, listed, { all: false, ids: ids(2, 3) })), ["Body 3", "Body 2"]);
  // All three, the study on Body 2: Body 2, then 1 and 3 as Design lists them.
  assert.deepEqual(labels(joinPlan(body(2).ref.id, listed, { all: false, ids: ids(1, 2, 3) })), ["Body 2", "Body 1", "Body 3"]);
  // All: every body listed, whatever is ticked; even one alone (All takes bodies made later).
  assert.deepEqual(joinPlan(body(1).ref.id, listed, { all: true, ids: ids(1) }), { bodies: [body(1), body(2), body(3)], all: true });
  assert.deepEqual(joinPlan(body(1).ref.id, [body(1)], { all: true, ids: ids() }), { bodies: [body(1)], all: true });
  // Nothing listed: nothing to join.
  assert.equal(joinPlan(body(1).ref.id, [], { all: true, ids: ids() }), null);
  // The study's own body unticked: the others, in Design's order.
  assert.deepEqual(labels(joinPlan(body(1).ref.id, listed, { all: false, ids: ids(2, 3) })), ["Body 2", "Body 3"]);
});

test("hand-worked: each face's colour: grey off the join, blue on it, then its fate's colour once the union is in", () => {
  // Three bodies side by side: Body 1 faces 0-1, Body 2 faces 2-4, Body 3 face 5.
  const owner = [0, 0, 1, 1, 1, 2];
  const shown = ["b1", "b2", "b3"];
  // Nothing ticked enough to join: all grey.
  assert.deepEqual(previewColours(owner, shown, null, null), [null, null, null, null, null, null]);
  // Bodies 3 and 1 joined (Body 3 the study's, so first): their faces blue until the union answers; Body 2 grey.
  assert.deepEqual(previewColours(owner, shown, ["b3", "b1"], null), [TICKED, TICKED, null, null, null, TICKED]);
  // The union's fates by the plan's order: Body 3's one face merged; Body 1's first kept, second dropped.
  assert.deepEqual(previewColours(owner, shown, ["b3", "b1"], [["merged"], ["kept", "dropped"]]), [TICKED, DROPPED, null, null, null, MERGED]);
  // A body whose fates don't number its faces here (rebuilt between the looks) stays plain blue, never marked wrong.
  assert.deepEqual(previewColours(owner, shown, ["b3", "b1"], [["merged"], ["dropped"]]), [TICKED, TICKED, null, null, null, MERGED]);
  // A missing answer for a body (fewer fates than bodies) is blue too.
  assert.deepEqual(previewColours(owner, shown, ["b3", "b1"], [["merged"]]), [TICKED, TICKED, null, null, null, MERGED]);
  assert.deepEqual(fateCounts([["merged"], ["kept", "dropped", "dropped"]]), { kept: 1, merged: 1, dropped: 2 });
});

test("the preview's words: tick another, joining, one part with its marks and Run's notes, or Run's refusal word for word", () => {
  assert.deepEqual(previewWords(["Body 1"], null), ["Tick another body to see the join."]);
  assert.deepEqual(previewWords(["Body 1", "Body 2"], null), ["Joining Body 1 and Body 2…"]);
  assert.deepEqual(previewWords(["Body 1", "Body 2"], { fates: [["kept"], ["kept"]], lost: [], notes: [] }), ["Body 1 and Body 2 make one part: blue faces stay as they are."]);
  // Body 1's second face and Body 2's first merged (2 orange), Body 2's second dropped (1 red).
  assert.deepEqual(previewWords(["Body 1", "Body 2"], { fates: [["kept", "merged"], ["merged", "dropped"]], lost: [], notes: [] }), [
    "Body 1 and Body 2 make one part: blue faces stay as they are, 2 faces in orange become one with another body's face and 1 face in red goes, where the bodies meet.",
  ]);
  assert.deepEqual(previewWords(["A", "B", "C"], { fates: [["dropped"], ["dropped"], ["kept"]], lost: ["Held here lost its face x."], notes: ["Load 1: joining makes y one face."] }), [
    "A, B and C make one part: blue faces stay as they are and 2 faces in red go, where the bodies meet.",
    "Held here lost its face x.",
    "Load 1: joining makes y one face.",
  ]);
  // Ben's patent rule: the preview's own words never suggest a change (Run's refusals are Run's, checked where they're made).
  for (const w of [...previewWords(["A"], null), ...previewWords(["A", "B"], null), ...previewWords(["A", "B"], { fates: [["merged", "dropped"], ["kept"]], lost: [], notes: [] })]) assert.doesNotMatch(w, SUGGESTS, w);
  // A refusal is Run's own words, unchanged.
  const apart = apartWords(["Body 1", "Body 2"], 2);
  assert.deepEqual(previewWords(["Body 1", "Body 2"], { refused: apart }), [apart]);
});

test("newestOnly: one run at a time, only the newest ask run next, only the newest answer handed on (2,000 seeded steps against a model)", async () => {
  // Hand-worked first: a, then b and c while a runs: a's answer is dropped (b is newer), b is never run, c runs and is handed on.
  {
    const runs: string[] = [];
    const done: string[] = [];
    const gates: (() => void)[] = [];
    const q = newestOnly(
      (k: string) => new Promise<string>((ok) => { runs.push(k); gates.push(() => ok(k.toUpperCase())); }),
      (k, a) => done.push(`${k}=${a}`),
    );
    q.ask("a");
    q.ask("b");
    q.ask("c");
    assert.deepEqual(runs, ["a"]);
    gates[0]();
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(runs, ["a", "c"]);
    assert.deepEqual(done, []);
    gates[1]();
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(done, ["c=C"]);
    // The same key asked again while newest: nothing new runs.
    q.ask("c");
    assert.deepEqual(runs, ["a", "c"]);
    // Forget: an answer under way is never handed on.
    q.ask("d");
    q.forget();
    gates[2]();
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(done, ["c=C"]);
    assert.equal(q.busy(), false);
  }
  // Seeded: asks, answers and forgets in random order; a model says what may run and what is handed on.
  let seed = 20261216;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let round = 0; round < 20; round++) {
    const runs: string[] = [];
    const done: string[] = [];
    const gates: { key: string; ok: () => void; bad: () => void }[] = [];
    const failed: unknown[] = [];
    const q = newestOnly(
      (k: string) => new Promise<string>((ok, no) => { runs.push(k); gates.push({ key: k, ok: () => ok(k), bad: () => no(new Error(k)) }); }),
      (k, a) => done.push(`${k}=${a}`),
      (e) => failed.push(e),
    );
    // The model: what is running, what waits, the newest.
    let running: string | null = null;
    let waiting: string | null = null;
    let newest: string | null = null;
    const wantDone: string[] = [];
    const wantRuns: string[] = [];
    let n = 0;
    for (let step = 0; step < 100; step++) {
      const r = rand();
      if (r < 0.5) {
        const k = rand() < 0.2 && newest !== null ? newest : `k${n++}`;
        q.ask(k);
        if (newest !== k) {
          newest = k;
          if (running !== null) waiting = k;
          else (running = k), wantRuns.push(k);
        }
      } else if (r < 0.9 && running !== null) {
        const g = gates.shift()!;
        assert.equal(g.key, running);
        const bad = rand() < 0.1;
        if (bad) g.bad();
        else g.ok();
        await new Promise((res) => setImmediate(res));
        if (!bad && newest === running) wantDone.push(`${running}=${running}`);
        running = null;
        if (waiting !== null) (running = waiting), (waiting = null), wantRuns.push(running);
      } else if (r >= 0.9) {
        q.forget();
        newest = null;
        waiting = null;
      }
      assert.deepEqual(runs, wantRuns, `round ${round} step ${step}`);
      assert.deepEqual(done, wantDone, `round ${round} step ${step}`);
      assert.equal(q.busy(), running !== null);
    }
    assert.ok(failed.every((e) => e instanceof Error));
  }
});
