// The history's line of presses (`History.presses`, private bug-reports #62, #76): it waits for held work, and presses
// waiting in it hold the page as an OK the kernel still checks does.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHistory } from "../src/model/history.ts";

const tick = () => new Promise((r) => setImmediate(r));

test("a press waits for held work, recorded or not, and leaving asks while it waits", async () => {
  const h = createHistory({ capture: () => "s", restore: () => {} });
  let settled!: () => void;
  let checked!: () => void;
  void h.hold(new Promise<void>((r) => (settled = r)));
  void h.hold(new Promise<void>((r) => (checked = r)), true);
  const log: string[] = [];
  h.presses.press(() => log.push("next"));
  checked();
  await tick();
  assert.deepEqual(log, [], "the settle still runs");
  assert.equal(h.waitingToRecord(), true, "a press waits: leaving would lose it");
  let idle = false;
  void h.whenIdle().then(() => (idle = true));
  settled();
  await tick();
  assert.deepEqual(log, ["next"]);
  assert.equal(h.waitingToRecord(), false);
  assert.equal(h.busy(), false);
  assert.equal(idle, true);
});

test("the wait itself is no work the line waits for, and idle comes after the last press's own work", async () => {
  const h = createHistory({ capture: () => "s", restore: () => {} });
  const ends: (() => void)[] = [];
  const held = () => h.hold(new Promise<void>((r) => ends.push(r)));
  h.presses.press(held);
  h.presses.press(held);
  let idle = false;
  void h.whenIdle().then(() => (idle = true));
  ends[0]();
  await tick();
  assert.equal(ends.length, 2, "the second has begun");
  assert.equal(idle, false);
  ends[1]();
  await tick();
  assert.equal(idle, true);
  assert.equal(h.presses.clear(), true);
});

test("the shell hears of a press that failed and of one nothing takes", () => {
  const told: string[] = [];
  const h = createHistory({ capture: () => "s", restore: () => {}, presses: { failed: (e, what) => void told.push(`${what} ${(e as Error).message}`), lost: (what) => void told.push(`${what} lost`) } });
  h.presses.press(() => { throw new Error("broke"); }, { what: "Rename" });
  const handlers = { go() {} };
  const door = h.presses.door("design", handlers, { go: { what: "Eye" } });
  h.presses.shut("design", handlers);
  door.go();
  assert.deepEqual(told, ["Rename broke", "Eye lost"]);
});

test("calledOffHere: true from a call-off until a step is recorded", () => {
  let text = "a";
  const h = createHistory({ capture: () => text, restore: (s) => (text = s) });
  assert.equal(h.calledOffHere(), false);
  h.callOff();
  assert.equal(h.calledOffHere(), true);
  text = "b";
  h.record("Later step");
  assert.equal(h.calledOffHere(), false, "a press made now is for the later step");
});

test("a press nothing takes, with nobody to tell, is no error", () => {
  const h = createHistory({ capture: () => "s", restore: () => {} });
  const handlers = { go() {} };
  const door = h.presses.door("design", handlers);
  h.presses.shut("design", handlers);
  assert.equal(door.go(), true);
});

test("a press at work with another in line is work, with no question up", async () => {
  // The first press's own promise is work of the line's, not held; what the history holds is only the wait of the second.
  const h = createHistory({ capture: () => "s", restore: () => {} });
  let end!: () => void;
  h.presses.press(() => new Promise<void>((r) => (end = r)));
  h.presses.press(() => {});
  assert.equal(h.working(), true, "one held wait, no question");
  end();
  await tick();
  assert.equal(h.working(), false);
});

test("a line that has ended is forgotten: later work beside a question is still work", async () => {
  const h = createHistory({ capture: () => "s", restore: () => {} });
  let end!: () => void;
  h.presses.press(() => new Promise<void>((r) => (end = r)));
  h.presses.press(() => {});
  end();
  await tick();
  // Two pieces of work, one of them waiting on the person: 2 held, 1 asked, nothing in line, so the other one runs.
  void h.hold(h.asking(new Promise<void>(() => {})));
  void h.hold(new Promise<void>(() => {}));
  assert.equal(h.presses.waiting(), 0);
  assert.equal(h.working(), true);
});
