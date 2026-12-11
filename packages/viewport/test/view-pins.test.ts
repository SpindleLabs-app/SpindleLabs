// Pinned labels (view-pins.ts, TestLab H5a): each element kept at its point's spot on screen, hidden behind the camera
// or off the view (the edges themselves count as on), nothing moved while the camera and pins are still, and pins
// replaced without losing an element shown again. The spots come from a stand-in `screen`, so each is known by hand.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ViewPin } from "@fission/core";
import { ViewPins } from "../src/view-pins.ts";

const { Window } = await import("happy-dom");

function setUp() {
  const doc = new Window().document as unknown as Document;
  const host = doc.createElement("div");
  doc.body.append(host);
  const pins = new ViewPins(host);
  const pin = (id: string, world: [number, number, number]): ViewPin => {
    const element = doc.createElement("div");
    element.dataset.id = id;
    return { id, world, element };
  };
  return { host, pins, pin };
}

const size = { width: 200, height: 100 };
/** A stand-in camera looking down −z: x and y in mm are pixels, the y axis turned down the screen; z > 10 is behind it. */
const look = (points: readonly (readonly number[])[]) => points.map((p) => (p[2] > 10 ? null : { x: p[0], y: 100 - p[1] }));

test("each pin sits at its point's spot on screen, by left and top", () => {
  const { pins, pin } = setUp();
  const a = pin("a", [40, 30, 0]);
  pins.show([a]);
  pins.place("camera 1", size, look);
  // x = 40 px across; y = 100 − 30 = 70 px down (the stand-in turns y down the screen).
  assert.equal(a.element.style.left, "40px");
  assert.equal(a.element.style.top, "70px");
  assert.equal(a.element.hidden, false);
  assert.deepEqual(pins.counts(), { pins: 1, seen: 1 });
});

test("a point behind the camera, or off the view, hides its pin; the view's own edges are on it", () => {
  const { pins, pin } = setUp();
  const behind = pin("behind", [50, 50, 11]);
  const left = pin("left", [-0.1, 50, 0]);
  const right = pin("right", [200.1, 50, 0]);
  const corner = pin("corner", [0, 100, 0]); // spot (0, 0): the top left corner, on the view
  const far = pin("far", [200, 0, 0]); // spot (200, 100): the bottom right corner, on the view
  pins.show([behind, left, right, corner, far]);
  pins.place("camera 1", size, look);
  assert.deepEqual([behind, left, right, corner, far].map((p) => p.element.hidden), [true, true, true, false, false]);
  assert.deepEqual(pins.counts(), { pins: 5, seen: 2 });
});

test("a spot that is not a number hides its pin", () => {
  const { pins, pin } = setUp();
  const a = pin("a", [1, 2, 3]);
  pins.show([a]);
  pins.place("k", size, () => [{ x: NaN, y: 4 }]);
  assert.equal(a.element.hidden, true);
});

test("the camera still and the pins the same: nothing is placed again; a camera move places them again", () => {
  const { pins, pin } = setUp();
  const a = pin("a", [10, 10, 0]);
  pins.show([a]);
  let asked = 0;
  const counting = (points: readonly (readonly number[])[]) => (asked++, look(points));
  pins.place("camera 1", size, counting);
  pins.place("camera 1", size, counting);
  assert.equal(asked, 1);
  pins.place("camera 2", size, counting);
  assert.equal(asked, 2);
  // A new size places them again too (a phone turned round).
  pins.place("camera 2", { width: 300, height: 100 }, counting);
  assert.equal(asked, 3);
});

test("showing new pins places them on the next frame even with the camera still", () => {
  const { pins, pin } = setUp();
  const a = pin("a", [10, 10, 0]);
  pins.show([a]);
  pins.place("camera 1", size, look);
  const b = pin("b", [20, 20, 0]);
  pins.show([a, b]);
  pins.place("camera 1", size, look);
  assert.equal(b.element.style.left, "20px");
});

test("pins replaced: an element shown again stays, one left out is taken off the layer, none at all empties it", () => {
  const { host, pins, pin } = setUp();
  const a = pin("a", [1, 1, 0]);
  const b = pin("b", [2, 2, 0]);
  pins.show([a, b]);
  assert.equal(pins.root.parentNode, host);
  assert.equal(pins.root.children.length, 2);
  pins.show([b]);
  assert.equal(a.element.parentNode, null);
  assert.equal(b.element.parentNode, pins.root);
  pins.show([]);
  assert.equal(pins.root.children.length, 0);
  assert.deepEqual(pins.counts(), { pins: 0, seen: 0 });
});

test("the layer takes no pointer, so the view under it still hears every press", () => {
  const { pins } = setUp();
  assert.equal(pins.root.style.pointerEvents, "none");
});

test("a pane passes its pins to the viewer (one layer for the scene), and a viewer without pins is left alone", async () => {
  const { paneViewports } = await import("../src/pane.ts");
  const got: (readonly ViewPin[])[] = [];
  const view = { element: {} as HTMLElement } as unknown as import("../src/pane.ts").PaneCamera;
  const scene = (extra: object) => ({ onPick: null, onSketchPointer: null, onExtrudePointer: null, onMovePointer: null, ...extra }) as unknown as import("@fission/core").SharedViewport;
  const { pin } = setUp();
  const a = pin("a", [1, 2, 3]);
  const pane = paneViewports(scene({ showPins: (p: readonly ViewPin[]) => void got.push(p) }))(view);
  pane.showPins?.([a]);
  pane.showPins?.([]);
  // Compared by identity, never deepEqual: a pin holds its page element, and a failing deepEqual printed the whole
  // page round it, which took a mutation run's test process past 13 GB and shut the nightly's runner down (#199).
  assert.equal(got.length, 2);
  assert.ok(got[0].length === 1 && got[0][0] === a, "the pin itself");
  assert.equal(got[1].length, 0);
  assert.doesNotThrow(() => paneViewports(scene({}))(view).showPins?.([a]));
});

test("the layer goes just after the view's canvas, so what the view puts over the canvas later stays over the labels", () => {
  const doc = new Window().document as unknown as Document;
  const host = doc.createElement("div");
  const canvas = doc.createElement("canvas");
  const bar = doc.createElement("div");
  host.append(canvas, bar);
  const pins = new ViewPins(host);
  assert.deepEqual([...host.children], [canvas, pins.root, bar]);
  // With no canvas (a view not drawn yet), first.
  const bare = doc.createElement("div");
  bare.append(doc.createElement("p"));
  assert.equal(new ViewPins(bare).root, bare.firstElementChild);
});
