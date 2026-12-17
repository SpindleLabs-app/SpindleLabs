// Pointers and "look here" on the page (src/live-pointers.ts, LV1f) with a scripted 3D view, link and clock in a real
// DOM (happy-dom), no network: our pointer sent only with someone else here, once a frame at most, the newest place
// winning, quantised; a finger points only while down; everyone else's eased and drawn in their colour, unknown people
// and people gone left out, frames only while a pointer shows; Show sends what the view looks at (once a second at
// most); a look glides the camera with Back offered (back to where it was before the first of several), or offers
// Look to someone dragging their view; the session ending takes it all away.
import { test } from "node:test";
import assert from "node:assert/strict";
import { browserClock, livePointers, SHOW_GAP_MS, SOMEONE, LOOK_GAP_MS, LOOK_GLIDES, LOOK_WINDOW_MS } from "../src/live-pointers.ts";
import { POINTER_EASE_MS, POINTER_FADE_MS, POINTER_STILL_MS } from "@fission/live";

const { Window } = await import("happy-dom");
const S = "0f0e0d0c-0b0a-4908-8706-050403020100";
const id = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ME = id(1);
const SAM = id(2);
const KIM = id(3);
const onView = (people = [[ME, "Ada", 0, true], [SAM, "Sam", 5, false]]) => ({ phase: "on", people: people.map(([i, name, colour, me]) => ({ id: i, name, colour, me })) });

function rig({ withCanvas = true } = {}) {
  const win = new Window();
  const doc = win.document;
  const errors = [];
  win.addEventListener("error", (e) => errors.push(e.error ?? e.message));
  const element = doc.createElement("div");
  element.id = "viewport";
  const canvas = doc.createElement("canvas");
  const cube = doc.createElement("div");
  if (withCanvas) element.append(canvas, cube);
  else element.append(cube);
  doc.body.append(element);
  const calls = [];
  let pose = { position: [0, -100, 0], target: [0, 0, 0], up: [0, 0, 1] };
  const view = {
    element,
    hit: [1.234, -5, 0.06],
    pointOnBody: (x, y) => (calls.push(`point ${x},${y}`), view.hit),
    // Off the view (behind the camera) beyond x = 1,000 mm.
    whereOnScreen: (p) => (p[0] > 1000 ? null : { x: p[0] * 2, y: p[1] * 2, hidden: p[2] < 0 }),
    lookNow: () => view.now,
    now: { point: [10.04, -20, 3.33], size: 42.06 },
    glideToPoint: (p, size) => (calls.push(`glide ${p.join(",")} ${size}`), (pose = { position: [p[0], p[1] - size, p[2]], target: [...p], up: [0, 0, 1] })),
    glideToPose: (p) => (calls.push(`back ${p.target.join(",")}`), (pose = p)),
    cameraPose: () => pose,
  };
  let now = 0;
  let frames = [];
  const timers = [];
  const clock = {
    now: () => now,
    frame: (run) => {
      const f = { run, cancelled: false };
      frames.push(f);
      return () => void (f.cancelled = true);
    },
    later: (ms, run) => {
      const t = { ms, run, cancelled: false };
      timers.push(t);
      return () => void (t.cancelled = true);
    },
  };
  const p = livePointers(doc, view, clock);
  element.append(p.showButton, p.chip);
  const sent = [];
  let listener = null;
  const link = { send: (m) => sent.push(m), on: (l) => ((listener = l), () => void (listener = null)) };
  /** Runs the frames asked for so far, at time `t`. */
  const tick = (t) => {
    now = t;
    const due = frames.filter((f) => !f.cancelled);
    frames = [];
    for (const f of due) f.run();
    return due.length;
  };
  const pending = () => frames.filter((f) => !f.cancelled).length;
  const hear = (m) => listener?.(m);
  const move = (x, y, o = {}) => element.dispatchEvent(new win.PointerEvent("pointermove", { clientX: x, clientY: y, pointerType: "mouse", bubbles: true, ...o }));
  const drawn = () => [...doc.querySelectorAll(".live-pointer")].map((e) => ({ id: e.dataset.person, t: e.style.transform, o: e.style.opacity, name: e.lastChild.textContent }));
  const fire = (ms) => {
    for (const t of timers.filter((t) => !t.cancelled && t.ms === ms)) (t.cancelled = true, t.run());
  };
  return { errors, cube, win, doc, element, canvas, view, calls, p, link, sent, hear, move, tick, pending, drawn, fire, setNow: (t) => (now = t), get listening() { return listener !== null; } };
}

test("the words, by hand", () => {
  assert.equal(SOMEONE, "Someone");
  assert.equal(SHOW_GAP_MS, 1000);
});

test("with no canvas yet the layer goes at the end of the view", () => {
  const r = rig({ withCanvas: false });
  assert.equal(r.element.lastElementChild === r.p.layer || r.cube.nextElementSibling === r.p.layer, true);
  assert.equal(r.p.layer.parentElement, r.element);
});

test("the layer sits just after the canvas; the Show button and chip are the caller's to place", () => {
  const r = rig();
  assert.equal(r.canvas.nextElementSibling, r.p.layer);
  assert.equal(r.p.showButton.id, "live-show");
  assert.equal(r.p.chip.id, "live-look");
  assert.equal(r.p.showButton.hidden, true);
  r.p.dispose();
  assert.equal(r.p.layer.isConnected, false);
});

test("our pointer: nothing alone; with someone here, once a frame, the newest place, in tenths of a millimetre", () => {
  const r = rig();
  r.p.attach(r.link, { session: S, me: ME });
  r.p.render(onView([[ME, "Ada", 0, true]]));
  r.move(5, 6);
  r.tick(1);
  assert.deepEqual(r.calls, []);
  r.p.render(onView());
  r.tick(2);
  r.move(5, 6);
  r.move(7, 8);
  assert.equal(r.pending(), 1, "one frame asked for both moves");
  r.tick(16);
  assert.deepEqual(r.calls, ["point 7,8"]);
  assert.deepEqual(r.sent, [{ type: "pointer", session: S, user: ME, x: 12, y: -50, z: 1 }]);
  // Off the body: nothing sent.
  r.view.hit = null;
  r.move(1, 1);
  r.tick(32);
  assert.equal(r.sent.length, 1);
  // A finger points only while it is down.
  r.view.hit = [0, 0, 0];
  r.move(2, 2, { pointerType: "touch", buttons: 0 });
  assert.equal(r.pending(), 0);
  r.move(2, 2, { pointerType: "touch", buttons: 1 });
  r.tick(48);
  assert.equal(r.sent.length, 2);
  r.element.dispatchEvent(new r.win.PointerEvent("pointerdown", { clientX: 3, clientY: 4, pointerType: "touch", bubbles: true }));
  r.tick(64);
  assert.equal(r.sent.length, 3);
  assert.equal(r.calls.at(-1), "point 3,4");
  // A mouse press points nothing by itself (its moves do).
  r.element.dispatchEvent(new r.win.PointerEvent("pointerdown", { clientX: 3, clientY: 4, pointerType: "mouse", bubbles: true }));
  assert.equal(r.pending(), 0);
  // A place that can't be said (too far out) is not sent.
  r.view.hit = [1e9, 0, 0];
  r.move(9, 9);
  r.tick(80);
  assert.equal(r.sent.length, 3);
  // Detached: the moves send nothing.
  r.view.hit = [0, 0, 0];
  r.move(9, 9);
  r.p.render({ phase: "off", people: [] });
  r.tick(96);
  assert.equal(r.sent.length, 3);
  assert.deepEqual(r.errors, []);
});

test("our pointer: nothing scheduled alone; one frame for several fingers; nobody left or the link gone by the frame, nothing sent", () => {
  const r = rig();
  const stop = r.p.attach(r.link, { session: S, me: ME });
  r.p.render(onView([[ME, "Ada", 0, true]]));
  r.tick(1);
  r.move(5, 6);
  r.element.dispatchEvent(new r.win.PointerEvent("pointerdown", { clientX: 3, clientY: 4, pointerType: "touch", bubbles: true }));
  assert.equal(r.pending(), 0, "alone: no frame asked for");
  r.p.render(onView());
  r.tick(2);
  for (const [x, y] of [[1, 1], [2, 2]]) r.element.dispatchEvent(new r.win.PointerEvent("pointerdown", { clientX: x, clientY: y, pointerType: "touch", bubbles: true }));
  assert.equal(r.pending(), 1, "two fingers down in one frame: one frame");
  r.tick(3);
  assert.equal(r.sent.length, 1);
  assert.equal(r.calls.at(-1), "point 2,2");
  // Sam leaves before the frame: nothing sent.
  r.move(7, 7);
  r.p.render(onView([[ME, "Ada", 0, true]]));
  r.tick(4);
  assert.equal(r.sent.length, 1);
  // The link let go before the frame: nothing sent, and nothing breaks.
  r.p.render(onView());
  r.tick(5);
  r.move(8, 8);
  stop();
  r.tick(6);
  assert.equal(r.sent.length, 1);
  assert.deepEqual(r.errors, []);
});

test("our pointer: a mouse leaving the view before its frame sends nothing (a lifted finger still points); back in, it points again", () => {
  const r = rig();
  r.p.attach(r.link, { session: S, me: ME });
  r.p.render(onView());
  r.tick(0); // the frame the session showing asks for (to take away anyone who left)
  r.move(5, 6);
  assert.equal(r.pending(), 1);
  r.element.dispatchEvent(new r.win.PointerEvent("pointerleave", { clientX: 900, clientY: 6, pointerType: "mouse" }));
  assert.equal(r.pending(), 0, "the waiting frame is let go");
  r.tick(1);
  assert.equal(r.sent.length, 0);
  assert.equal(r.calls.filter((c) => c.startsWith("point")).length, 0, "the model isn't even asked");
  // Leaving with nothing waiting is fine too.
  r.element.dispatchEvent(new r.win.PointerEvent("pointerleave", { pointerType: "mouse" }));
  // Back over the model: one frame, one pointer, at the newest place.
  r.move(7, 8);
  r.move(9, 10);
  assert.equal(r.pending(), 1);
  r.tick(2);
  assert.equal(r.sent.length, 1);
  assert.equal(r.calls.at(-1), "point 9,10");
  // A finger lifted straight after a tap "leaves" the view too: its place still goes (a quick tap points).
  r.element.dispatchEvent(new r.win.PointerEvent("pointerdown", { clientX: 20, clientY: 21, pointerType: "touch", bubbles: true }));
  r.element.dispatchEvent(new r.win.PointerEvent("pointerleave", { clientX: 20, clientY: 21, pointerType: "touch" }));
  assert.equal(r.pending(), 1);
  r.tick(2.5);
  assert.equal(r.sent.length, 2);
  assert.equal(r.calls.at(-1), "point 20,21");
  // Off the body (the view finds no model under the mouse): nothing sent.
  r.view.hit = null;
  r.move(11, 12);
  r.tick(3);
  assert.equal(r.sent.length, 2);
  assert.deepEqual(r.errors, []);
});

test("a press is seen even when something inside the view stops it going further", () => {
  const r = rig();
  r.p.attach(r.link, { session: S, me: ME });
  r.p.render(onView());
  r.cube.addEventListener("pointerdown", (e) => e.stopPropagation());
  r.cube.dispatchEvent(new r.win.PointerEvent("pointerdown", { pointerType: "mouse", bubbles: true }));
  r.hear({ type: "look", session: S, user: SAM, x: 0, y: 0, z: 0, size: 10 });
  assert.deepEqual(r.calls, [], "held: not moved");
  assert.equal(r.p.chip.dataset.kind, "asked");
});

test("once taken off the page, presses are no longer heard", () => {
  const r = rig();
  r.p.attach(r.link, { session: S, me: ME });
  r.p.render(onView());
  r.p.dispose();
  r.element.dispatchEvent(new r.win.PointerEvent("pointerdown", { pointerType: "mouse", bubbles: true }));
  r.hear({ type: "look", session: S, user: SAM, x: 0, y: 0, z: 0, size: 10 });
  assert.deepEqual(r.calls, ["glide 0,0,0 1"]);
});

test("messages other than pointers, byes and looks move nothing; a pointer off the view is not drawn", () => {
  const r = rig();
  r.p.attach(r.link, { session: S, me: ME });
  r.p.render(onView());
  r.hear({ type: "hello", session: S, user: SAM, name: "Sam", kernel: "1" });
  r.hear({ type: "pen", session: S, rev: 2, holder: SAM, user: SAM });
  assert.deepEqual(r.calls, []);
  assert.equal(r.p.chip.hidden, true);
  // Off the view: not drawn, and nothing breaks; the layer's own place is taken off.
  r.p.layer.getBoundingClientRect = () => ({ left: 10, top: 20, right: 0, bottom: 0, width: 0, height: 0, x: 10, y: 20 });
  r.setNow(0);
  r.hear({ type: "pointer", session: S, user: SAM, x: 20000, y: 0, z: 0 });
  r.tick(500);
  assert.deepEqual(r.drawn(), []);
  r.hear({ type: "pointer", session: S, user: SAM, x: 100, y: 200, z: 0 });
  r.tick(2500); // eased there long since (2,000 ms is 20 time constants) and not yet still for 3 s
  assert.deepEqual(r.drawn().map((d) => d.t), ["translate3d(10.0px, 20.0px, 0)"], "(20, 40) on the screen less the layer's (10, 20)");
  assert.deepEqual(r.errors, []);
});

test("everyone else's pointers: eased, drawn in their colour with their name; unknown people left out; frames only while shown", () => {
  const r = rig();
  r.p.attach(r.link, { session: S, me: ME });
  r.p.render(onView([[ME, "Ada", 0, true], [SAM, "Sam", 5, false], [KIM, "Kim", 7, false]]));
  r.tick(0);
  assert.equal(r.pending(), 0, "nothing to draw, no frames");
  r.setNow(100);
  r.hear({ type: "pointer", session: S, user: SAM, x: 100, y: 200, z: 0 });
  r.hear({ type: "pointer", session: S, user: id(9), x: 1, y: 1, z: 1 }); // not someone the session shows
  assert.equal(r.pending(), 1);
  r.tick(100);
  assert.deepEqual(r.drawn(), [], "not drawn at no strength");
  r.tick(175);
  // First heard: drawn at the place (10, 20 mm -> 20, 40 px), fading in.
  assert.deepEqual(r.drawn(), [{ id: SAM, t: "translate3d(20.0px, 40.0px, 0)", o: "0.500", name: "Sam" }]);
  r.hear({ type: "pointer", session: S, user: SAM, x: 200, y: 200, z: 0 });
  r.tick(175 + POINTER_EASE_MS);
  const k = 1 - 1 / Math.E;
  assert.equal(r.drawn()[0].t, `translate3d(${(2 * (10 + 10 * k)).toFixed(1)}px, 40.0px, 0)`);
  // Hidden by the model (this fake: z below 0) is drawn faint.
  r.hear({ type: "pointer", session: S, user: KIM, x: 0, y: 0, z: -10 });
  r.tick(450); // 175 ms after it was heard: faded in
  const kim = r.drawn().find((d) => d.id === KIM);
  assert.equal(kim.name, "Kim");
  assert.equal(kim.o, (1 * 0.4).toFixed(3), "faint where the model hides it");
  // A bye takes Kim away at once.
  r.hear({ type: "bye", session: S, user: KIM });
  r.tick(470);
  assert.deepEqual(r.drawn().map((d) => d.id), [SAM]);
  // Sam leaves the session's people: gone at the next frame.
  r.p.render(onView([[ME, "Ada", 0, true], [KIM, "Kim", 7, false]]));
  r.tick(490);
  assert.deepEqual(r.drawn(), []);
  assert.equal(r.pending(), 0, "frames stop with no pointer left");
  // Two pointers heard before a frame ask for one frame.
  r.hear({ type: "pointer", session: S, user: KIM, x: 1, y: 1, z: 1 });
  r.hear({ type: "pointer", session: S, user: KIM, x: 2, y: 1, z: 1 });
  assert.equal(r.pending(), 1);
  // A still pointer fades and frames stop once it has gone.
  r.hear({ type: "pointer", session: S, user: KIM, x: 5, y: 5, z: 5 });
  let t = 500;
  while (r.pending() && t < 20000) r.tick((t += 50));
  // Heard at 490 ms (the last frame's time): gone at the first frame from 490 + 3,600 ms.
  assert.equal(t, 4100, `stopped at ${t}`);
  assert.equal(490 + POINTER_STILL_MS + POINTER_FADE_MS, 4090);
  assert.deepEqual(r.drawn(), []);
});

test("Show sends what this view looks at, once a second at most, and only with someone here to see", () => {
  const r = rig();
  r.p.attach(r.link, { session: S, me: ME });
  r.p.render(onView([[ME, "Ada", 0, true]]));
  r.p.showButton.click();
  assert.deepEqual(r.sent, []);
  r.p.render(onView());
  assert.equal(r.p.showButton.hidden, false);
  r.setNow(5000);
  r.p.showButton.click();
  assert.deepEqual(r.sent, [{ type: "look", session: S, user: ME, x: 100, y: -200, z: 33, size: 421 }]);
  r.setNow(5000 + SHOW_GAP_MS - 1);
  r.p.showButton.click();
  assert.equal(r.sent.length, 1);
  r.setNow(5000 + SHOW_GAP_MS);
  r.view.now = { point: [0, 0, 0], size: 0.001 }; // a tiny view: at least one tenth
  r.p.showButton.click();
  assert.equal(r.sent[1].size, 1);
  r.setNow(9000);
  r.view.now = null; // the view shows an image
  r.p.showButton.click();
  for (const point of [[1e9, 0, 0], [0, 1e9, 0], [0, 0, 1e9]]) {
    r.view.now = { point, size: 1 }; // can't be said
    r.p.showButton.click();
  }
  assert.equal(r.sent.length, 2);
  assert.deepEqual(r.errors, [], "a view with nothing to show is no fault");
  r.view.now = { point: [0, 0, 0], size: 1e12 }; // too big: the largest a look can say
  r.p.showButton.click();
  assert.equal(r.sent[2].size, 20_000_000);
});

test("a look glides the camera there and offers Back, which glides back to where it was before the first look", () => {
  const r = rig();
  r.p.attach(r.link, { session: S, me: ME });
  r.p.render(onView());
  const start = r.view.cameraPose();
  r.hear({ type: "look", session: S, user: SAM, x: 100, y: 0, z: -5, size: 400 });
  assert.deepEqual(r.calls, ["glide 10,0,-0.5 40"]);
  assert.equal(r.p.chip.hidden, false);
  assert.equal(r.p.chip.textContent, "Sam showed you thisBack");
  r.hear({ type: "look", session: S, user: KIM, x: 0, y: 0, z: 0, size: 10 });
  assert.equal(r.calls.at(-1), "glide 0,0,0 1");
  assert.equal(r.p.chip.textContent, `${SOMEONE} showed you thisBack`, "Kim's name isn't known to this session yet");
  r.doc.getElementById("live-look-act").click();
  assert.equal(r.calls.at(-1), `back ${start.target.join(",")}`);
  assert.equal(r.p.chip.hidden, true);
  // After the chip has gone by itself, a new look keeps the camera as it is then.
  r.setNow(LOOK_GAP_MS);
  r.hear({ type: "look", session: S, user: SAM, x: 10, y: 10, z: 10, size: 10 });
  assert.equal(r.calls.at(-1), "glide 1,1,1 1");
  r.fire(5000);
  assert.equal(r.p.chip.hidden, true);
  const there = r.view.cameraPose();
  r.setNow(2 * LOOK_GAP_MS);
  r.hear({ type: "look", session: S, user: SAM, x: 50, y: 50, z: 50, size: 10 });
  assert.equal(r.calls.at(-1), "glide 5,5,5 1");
  r.doc.getElementById("live-look-act").click();
  assert.equal(r.calls.at(-1), `back ${there.target.join(",")}`);
});

test("a look that comes while the view is being dragged waits for Look; the session ending takes everything away", () => {
  const r = rig();
  r.p.attach(r.link, { session: S, me: ME });
  r.p.render(onView());
  r.element.dispatchEvent(new r.win.PointerEvent("pointerdown", { pointerType: "mouse", bubbles: true }));
  r.hear({ type: "look", session: S, user: SAM, x: 100, y: 0, z: 0, size: 400 });
  assert.deepEqual(r.calls, []);
  assert.equal(r.p.chip.textContent, "Sam wants to show you somethingLook");
  r.win.dispatchEvent(new r.win.PointerEvent("pointerup", { pointerType: "mouse" }));
  r.doc.getElementById("live-look-act").click();
  assert.deepEqual(r.calls, ["glide 10,0,0 40"]);
  assert.equal(r.p.chip.textContent, "Sam showed you thisBack");
  // A cancelled press counts as let go too.
  r.element.dispatchEvent(new r.win.PointerEvent("pointerdown", { pointerType: "touch", bubbles: true }));
  r.win.dispatchEvent(new r.win.PointerEvent("pointercancel", { pointerType: "touch" }));
  r.setNow(LOOK_GAP_MS);
  r.hear({ type: "look", session: S, user: SAM, x: 0, y: 0, z: 0, size: 10 });
  assert.equal(r.calls.at(-1), "glide 0,0,0 1");
  // Ending: pointers, chip and button gone; nothing heard or sent after.
  r.hear({ type: "pointer", session: S, user: SAM, x: 1, y: 1, z: 1 });
  r.tick(10);
  r.p.render({ phase: "off", people: [] });
  assert.equal(r.p.chip.hidden, true);
  assert.equal(r.p.showButton.hidden, true);
  assert.deepEqual(r.drawn(), []);
  const before = r.calls.length;
  r.setNow(3 * LOOK_GAP_MS);
  r.hear({ type: "look", session: S, user: SAM, x: 0, y: 0, z: 0, size: 10 });
  assert.equal(r.calls.length, before);
});

test("LV7 B4: looks from one person closer than LOOK_GAP_MS are dropped; past LOOK_GLIDES glides a minute, Look is offered instead", () => {
  assert.deepEqual([LOOK_GAP_MS, LOOK_GLIDES, LOOK_WINDOW_MS], [2000, 5, 60_000]);
  const r = rig();
  r.p.attach(r.link, { session: S, me: ME });
  r.p.render(onView());
  const glides = () => r.calls.filter((c) => c.startsWith("glide")).length;
  // Sam floods: a look every 100 ms for a second. Only the first glides.
  for (let t = 0; t < 1000; t += 100) {
    r.setNow(t);
    r.hear({ type: "look", session: S, user: SAM, x: t, y: 0, z: 0, size: 10 });
  }
  assert.equal(glides(), 1);
  // One just under the gap after the first is dropped; one at the gap glides.
  r.setNow(LOOK_GAP_MS - 1);
  r.hear({ type: "look", session: S, user: SAM, x: 1, y: 1, z: 1, size: 10 });
  assert.equal(glides(), 1);
  r.setNow(LOOK_GAP_MS);
  r.hear({ type: "look", session: S, user: SAM, x: 1, y: 1, z: 1, size: 10 });
  assert.equal(glides(), 2);
  // Another person isn't held back by Sam's gap.
  r.hear({ type: "look", session: S, user: KIM, x: 2, y: 2, z: 2, size: 10 });
  assert.equal(glides(), 3);
  // Glides 4 and 5 within the minute; the 6th is only offered (Look), the camera stays.
  r.setNow(2 * LOOK_GAP_MS);
  r.hear({ type: "look", session: S, user: SAM, x: 3, y: 3, z: 3, size: 10 });
  r.setNow(3 * LOOK_GAP_MS);
  r.hear({ type: "look", session: S, user: SAM, x: 4, y: 4, z: 4, size: 10 });
  assert.equal(glides(), LOOK_GLIDES);
  r.setNow(4 * LOOK_GAP_MS);
  r.hear({ type: "look", session: S, user: SAM, x: 50, y: 0, z: 0, size: 10 });
  assert.equal(glides(), LOOK_GLIDES, "the camera stays put");
  assert.equal(r.p.chip.textContent, "Sam wants to show you somethingLook");
  r.doc.getElementById("live-look-act").click();
  assert.equal(r.calls.at(-1), "glide 5,0,0 1", "Look still goes there when pressed");
  // A minute after the first glide, glides come by themselves again.
  r.setNow(LOOK_WINDOW_MS);
  r.hear({ type: "look", session: S, user: SAM, x: 60, y: 0, z: 0, size: 10 });
  assert.equal(r.calls.at(-1), "glide 6,0,0 1");
  // Many made-up people at once: still at most LOOK_GLIDES glides a minute (the one at LOOK_WINDOW_MS counts), the rest
  // only offered; none of it piles up (the map is kept small).
  const flood = glides();
  for (let i = 0; i < 200; i++) {
    r.setNow(LOOK_WINDOW_MS + 10 * LOOK_GAP_MS + i);
    r.hear({ type: "look", session: S, user: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, x: 0, y: 0, z: 0, size: 10 });
  }
  assert.equal(glides() - flood, LOOK_GLIDES - 1, "at most LOOK_GLIDES a minute, whoever says they are sending");
  assert.deepEqual(r.errors, []);
});

test("attach's own stop lets go of that link only", () => {
  const r = rig();
  const stop = r.p.attach(r.link, { session: S, me: ME });
  r.p.render(onView());
  const second = { send: () => assert.fail("old link"), on: () => () => {} };
  const sent2 = [];
  const stop2 = r.p.attach({ send: (m) => sent2.push(m), on: () => () => {} }, { session: S, me: ME });
  stop(); // the first link's stop must not drop the second
  r.p.showButton.click();
  assert.equal(sent2.length, 1);
  stop2();
  r.p.render(onView());
  r.setNow(99999);
  r.p.showButton.click();
  assert.equal(sent2.length, 1);
  assert.equal(r.listening, false);
  void second;
});

test("the session shown again with the same people keeps their pointers where they are", () => {
  const r = rig();
  r.p.attach(r.link, { session: S, me: ME });
  r.p.render(onView());
  r.setNow(0);
  r.hear({ type: "pointer", session: S, user: SAM, x: 100, y: 200, z: 0 });
  r.tick(200);
  r.p.render(onView()); // the pen moved, someone's name came in: the same people
  r.tick(250);
  assert.deepEqual(r.drawn().map((d) => d.id), [SAM]);
});

test("the browser's clock: the page's time, animation frames and timers, each cancelled by what it gives back", () => {
  const was = { raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame };
  const log = [];
  globalThis.requestAnimationFrame = (run) => (log.push("raf"), run(16), 7);
  globalThis.cancelAnimationFrame = (id) => log.push(`caf ${id}`);
  try {
    const a = performance.now();
    const t = browserClock.now();
    assert.ok(t >= a && t <= performance.now());
    let ran = 0;
    const cancel = browserClock.frame(() => ran++);
    assert.equal(ran, 1);
    cancel();
    assert.deepEqual(log, ["raf", "caf 7"]);
  } finally {
    globalThis.requestAnimationFrame = was.raf;
    globalThis.cancelAnimationFrame = was.caf;
  }
});

test("the browser's clock: a timer runs after its time unless cancelled", async () => {
  let ran = 0;
  browserClock.later(1, () => ran++);
  const cancel = browserClock.later(1, () => (ran += 10));
  cancel();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(ran, 1);
});
