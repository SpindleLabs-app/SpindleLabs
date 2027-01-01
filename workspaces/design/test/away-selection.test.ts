import { test } from "node:test";
import assert from "node:assert/strict";
import { createSelection } from "@fission/core";
import { awaySelection } from "../src/away-selection.ts";

const body = (n: number) => ({ kind: "body", id: `body:feature-${n}` }) as const;
const sketch = { kind: "sketch", id: "sketch-1" } as const;
const ids = (items: readonly { id: unknown }[]) => items.map((r) => r.id);

test("what Design's waiting presses pick while LaserLab is on screen leaves LaserLab's pick alone, and is the selection on coming back", () => {
  const shared = createSelection();
  let shown = true;
  const mine = awaySelection(shared, () => shown);
  mine.set([body(1)]);
  assert.deepEqual(ids(shared.items), ["body:feature-1"], "on screen it is the app's own selection");
  mine.toggle(body(2));
  assert.deepEqual(ids(shared.items), ["body:feature-1", "body:feature-2"]);

  shown = false;
  shared.set([sketch]); // picked in LaserLab
  const heard: unknown[] = [];
  shared.onChange((items) => void heard.push(ids(items)));
  assert.deepEqual(ids(mine.items), ["sketch-1"], "nothing picked while away yet: what the app has");
  mine.set([body(3), body(3)]); // a paste's copy, named twice: kept once, as the app's selection does
  mine.toggle(body(1)); // the row clicked before leaving
  assert.deepEqual(ids(mine.items), ["body:feature-3", "body:feature-1"]);
  mine.toggle(body(3));
  assert.deepEqual(ids(mine.items), ["body:feature-1"]);
  assert.deepEqual(ids(shared.items), ["sketch-1"], "LaserLab's pick stands");
  assert.deepEqual(heard, [], "and nobody was told of a change");

  shown = true;
  mine.land();
  assert.deepEqual(ids(shared.items), ["body:feature-1"]);
  assert.deepEqual(heard, [["body:feature-1"]], "told once");
  shared.set([sketch]);
  mine.land(); // nothing picked away since: nothing changes
  assert.deepEqual(ids(mine.items), ["sketch-1"]);
});

test("an Undo while away takes the pick along only when no other workspace picked anything since Design was left", () => {
  for (const [picksInLaser, want] of [[false, "body:feature-3"], [true, "sketch-1"]] as const) {
    const shared = createSelection();
    let shown = true;
    const mine = awaySelection(shared, () => shown);
    mine.set([body(1)]);
    shown = false;
    mine.leave();
    if (picksInLaser) shared.set([sketch]);
    mine.set([body(3)]);
    mine.landUntouched();
    assert.deepEqual(ids(shared.items), [want]);
  }
});

test("nothing picked while away leaves the app's selection as another workspace left it; a clear made while away counts as a pick", () => {
  const shared = createSelection();
  let shown = false;
  const mine = awaySelection(shared, () => shown);
  shared.set([sketch]);
  mine.land();
  assert.deepEqual(ids(shared.items), ["sketch-1"]);
  mine.clear();
  assert.deepEqual([ids(mine.items), ids(shared.items)], [[], ["sketch-1"]]);
  shown = true;
  mine.land();
  assert.deepEqual(ids(shared.items), []);
});
