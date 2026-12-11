// History.lastChange (live design, LV1d): what each change the listeners hear was, read inside the listener. Each
// expected value is worked out by hand beside it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHistory, type HistoryChange } from "../src/model/history.ts";

/** A history over one number with a fake clock; `heard` is lastChange() as each listener call saw it. */
function rig() {
  const doc = { w: 40 };
  let t = 0;
  const h = createHistory({ capture: () => JSON.stringify(doc), restore: (s) => void (doc.w = JSON.parse(s).w), now: () => t, mergeMs: 1000 });
  const heard: HistoryChange[] = [];
  h.onChange(() => heard.push(h.lastChange()));
  const set = (w: number) => void (doc.w = w);
  return { h, set, heard, tick: (ms: number) => (t += ms) };
}

test("a new history says start, before any listener is called", () => {
  const { h, heard } = rig();
  assert.deepEqual(h.lastChange(), { kind: "start" });
  assert.deepEqual(heard, []);
});

test("records: a new step, then one merged into it (same key, inside the merge time), then a new one", () => {
  const { h, set, heard, tick } = rig();
  set(41);
  h.record("Width", "w"); // new step
  tick(500);
  set(42);
  h.record("Width 42", "w"); // 500 ms < 1000 ms, same key: merged, carrying the newer label
  tick(2000);
  set(43);
  h.record("Width 43", "w"); // 2000 ms later: a new step
  assert.deepEqual(heard, [
    { kind: "record", label: "Width", merged: false },
    { kind: "record", label: "Width 42", merged: true },
    { kind: "record", label: "Width 43", merged: false },
  ]);
});

test("a record folded back to where its step started is still a record, merged", () => {
  const { h, set, heard } = rig();
  set(41);
  h.record("W", "w");
  set(40);
  h.record("W", "w"); // back to 40: the step is gone
  assert.equal(h.canUndo(), false);
  assert.deepEqual(heard.at(-1), { kind: "record", label: "W", merged: true });
});

test("a record of nothing new is not heard and leaves the last change as it was", () => {
  const { h, set, heard } = rig();
  set(41);
  h.record("A");
  h.record("B"); // the same text
  assert.equal(heard.length, 1);
  assert.deepEqual(h.lastChange(), { kind: "record", label: "A", merged: false });
});

test("undo names the step taken back; redo the step done again", () => {
  const { h, set, heard } = rig();
  set(41);
  h.record("A");
  set(42);
  h.record("B");
  h.undo(); // takes back B
  h.undo(); // takes back A
  h.redo(); // does A again
  assert.deepEqual(heard.slice(2), [
    { kind: "undo", label: "B" },
    { kind: "undo", label: "A" },
    { kind: "redo", label: "A" },
  ]);
});

test("a jump names the step landed on and which way it went; the start is \"\"", () => {
  const { h, set, heard } = rig();
  for (const [w, l] of [[41, "A"], [42, "B"], [43, "C"]] as const) {
    set(w);
    h.record(l);
  }
  h.jumpTo(0); // back to the start
  h.jumpTo(2); // forward to B
  h.jumpTo(1); // back to A
  assert.deepEqual(heard.slice(3), [
    { kind: "jump", label: "", back: true },
    { kind: "jump", label: "B", back: false },
    { kind: "jump", label: "A", back: true },
  ]);
});

test("amend and amendStep are amends; reset and load are starts; a fence up and down is a fence", () => {
  const { h, set, heard } = rig();
  set(41);
  h.record("A");
  set(42);
  h.amend(); // the present step takes 42 in
  const step = h.present();
  set(43);
  h.record("B");
  h.amendStep(step, () => JSON.stringify({ w: 50 })); // A's step rewritten
  const release = h.fence();
  release();
  const saved = h.save();
  h.reset();
  h.load(saved); // the reset project (43) is the present it was saved at: loaded
  assert.deepEqual(heard.map((c) => c.kind), ["record", "amend", "record", "amend", "fence", "fence", "start", "start"]);
});

test("a whole step() is one record, never merged; a failed restore changes nothing heard", () => {
  const { h, set, heard } = rig();
  h.step("Group", () => {
    set(41);
    h.record("inner"); // folded into the step: not heard
    set(42);
  });
  assert.deepEqual(heard, [{ kind: "record", label: "Group", merged: false }]);
  const broken = createHistory({
    capture: () => "x" + Math.random(),
    restore: () => {
      throw new Error("no");
    },
  });
  const seen: HistoryChange[] = [];
  broken.onChange(() => seen.push(broken.lastChange()));
  broken.record("R");
  assert.throws(() => broken.undo());
  assert.deepEqual(seen, [{ kind: "record", label: "R", merged: false }]);
  assert.deepEqual(broken.lastChange(), { kind: "record", label: "R", merged: false });
});
