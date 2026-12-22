// Which pointers are down on a view (fingers.ts, touch hunt 22 Dec 2026).
// Every expected answer is worked out by hand from the four rules at the top
// of fingers.ts; the random run checks them against a plain second model.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Fingers, type Press } from "../src/fingers.ts";
import { CLICK_SLOP_PX } from "../src/picking.ts";

const finger = (pointerId: number, isPrimary = false, x = 0, y = 0): Press => ({ pointerId, pointerType: "touch", isPrimary, clientX: x, clientY: y });
const pen = (x = 0, y = 0): Press => ({ pointerId: 50, pointerType: "pen", isPrimary: true, clientX: x, clientY: y });

test("hand-worked: a finger on the view is the first there with a thumb elsewhere on the page (C1-3)", () => {
  const f = new Fingers();
  // The thumb on the timeline is the page's primary finger and never reaches this count; the finger on the part is not primary.
  assert.equal(f.press(finger(7), null), "first");
  assert.equal(f.press(finger(8), null), "more");
  assert.deepEqual(f.release(finger(8)), { muted: false, tap: true });
  assert.deepEqual(f.release(finger(7)), { muted: false, tap: true });
  assert.equal(f.press(finger(9), null), "first");
});

test("hand-worked: a second finger while a handle is held is a pinch until the first has moved past a click (B4-1, B4-2)", () => {
  // A click may move less than CLICK_SLOP_PX: 0.9 of it is still a pinch's first finger, 1.1 a drag.
  for (const [share, kind] of [[0.9, "pinch"], [1.1, "muted"]] as const) {
    const f = new Fingers();
    assert.equal(f.press(finger(1, true, 100, 100), null), "first");
    assert.equal(f.move({ ...finger(1, true, 100 + share * CLICK_SLOP_PX, 100), buttons: 1 }), false);
    assert.equal(f.press(finger(2, false, 200, 100), 1), kind, `${share} of the slop`);
    assert.deepEqual(f.at(1), { x: 100 + share * CLICK_SLOP_PX, y: 100 });
    assert.equal(f.move({ ...finger(2, false, 210, 100), buttons: 1 }), kind === "muted", "a muted finger's moves are heard by nobody");
    assert.equal(f.release(finger(2, false, 210, 100)).muted, kind === "muted");
  }
  // Out past the slop and back again is a drag all the same.
  const f = new Fingers();
  f.press(finger(1, true, 0, 0), null);
  f.move({ ...finger(1, true, 50, 0), buttons: 1 });
  f.move({ ...finger(1, true, 0, 0), buttons: 1 });
  assert.equal(f.press(finger(2), 1), "muted");
});

test("hand-worked: a palm beside a pen is heard by nobody, whichever lifts first; a pen beside a resting palm takes over (B4-4)", () => {
  const f = new Fingers();
  assert.equal(f.press(pen(), null), "first");
  assert.equal(f.press(finger(3, true), null), "muted");
  assert.equal(f.release(finger(3, true)).muted, true);
  assert.equal(f.press(finger(4, true), null), "muted");
  assert.deepEqual(f.release(pen()), { muted: false, tap: false }); // a pen's tap is no finger's
  assert.deepEqual(f.release(finger(4, true)), { muted: true, tap: false });
  // The palm first: the pen drives, and the palm goes quiet from then on, even once the pen has lifted.
  assert.equal(f.press(finger(5, true), null), "first");
  assert.equal(f.press(pen(), null), "takeover");
  assert.equal(f.move({ ...finger(5, true, 30, 0), buttons: 1 }), true);
  f.release(pen());
  assert.equal(f.release(finger(5, true)).muted, true);
  // A pen while a finger drags a handle never takes the drag.
  f.press(finger(6, true), null);
  assert.equal(f.press(pen(), 6), "muted");
});

test("a lift that was never heard makes the view deaf to nothing", () => {
  const f = new Fingers();
  f.press(finger(1, true), null);
  assert.equal(f.press(finger(2, true), null), "first", "a primary finger means no other is down");
  f.forget(2);
  f.press(pen(), null);
  f.move({ ...pen(5, 5), buttons: 0 }); // the pen hovers: let go away from the page
  assert.equal(f.press(finger(3), null), "first");
  assert.equal(f.press(finger(3), null), "first", "the same finger pressed again");
  assert.deepEqual(f.release(finger(99)), { muted: false, tap: false }, "one never pressed here");
});

test("seeded random presses, moves and lifts agree with a plain model of the rules", () => {
  let seed = 20261222;
  const random = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32);
  const seen: Record<string, number> = {};
  for (let run = 0; run < 400; run++) {
    const f = new Fingers();
    const model: { id: number; touch: boolean; muted: boolean; x0: number; strayed: boolean; x: number }[] = [];
    let held: number | null = null;
    for (let step = 0; step < 30; step++) {
      const id = Math.floor(random() * 5); // 4 is the pen
      const touch = id !== 4;
      const e = { pointerId: id, pointerType: touch ? "touch" : "pen", isPrimary: !touch, clientX: Math.floor(random() * 12), clientY: 0 };
      const at = model.findIndex((d) => d.id === id);
      if (at < 0) {
        const live = model.filter((d) => !d.muted);
        const holder = model.find((d) => d.id === held);
        const want = holder ? (touch && holder.touch && !holder.strayed ? "pinch" : "muted")
          : touch ? (live.some((d) => !d.touch) ? "muted" : live.length ? "more" : "first")
          : live.length ? "takeover" : "first";
        assert.equal(f.press(e, held), want, `run ${run} step ${step}`);
        seen[want] = (seen[want] ?? 0) + 1;
        if (want === "takeover") for (const d of live) d.muted = true;
        if (want === "pinch") held = null;
        model.push({ id, touch, muted: want === "muted", x0: e.clientX, strayed: false, x: e.clientX });
        if ((want === "first" || want === "takeover") && random() < 0.5) held = id;
      } else if (random() < 0.6) {
        const d = model[at];
        d.x = e.clientX;
        d.strayed ||= Math.abs(d.x - d.x0) >= CLICK_SLOP_PX;
        assert.equal(f.move({ ...e, buttons: 1 }), d.muted);
      } else {
        const d = model[at];
        d.strayed ||= Math.abs(e.clientX - d.x0) >= CLICK_SLOP_PX;
        assert.deepEqual(f.release(e), { muted: d.muted, tap: touch && !d.muted && !d.strayed });
        model.splice(at, 1);
        if (held === id) held = null;
      }
    }
  }
  for (const kind of ["first", "more", "muted", "pinch", "takeover"]) assert.ok((seen[kind] ?? 0) > 50, `${kind} was tried`);
});
