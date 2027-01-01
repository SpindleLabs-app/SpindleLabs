import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_HIGHLIGHT, type Framing, type SharedViewport, type ViewportPick } from "@fission/core";
import { paneViewports, type PaneCamera } from "../src/pane.ts";

/** A viewer that records what it was asked to do. */
function fakeScene() {
  const calls: string[] = [];
  const scene: SharedViewport = {
    element: {} as HTMLElement,
    showBody: () => void calls.push("showBody"),
    bodyFraming: () => ({ centre: [1, 2, 3], radius: 4 }),
    fit: () => (calls.push("scene.fit"), null),
    setView: () => (calls.push("scene.setView"), null),
    fitSelection: () => (calls.push("scene.fitSelection"), null),
    lookAt: () => (calls.push("scene.lookAt"), null),
    setOverlay: (o) => void calls.push(`setOverlay ${o.id}`),
    clearOverlay: (id) => void calls.push(`clearOverlay ${id}`),
    showSelection: (h) => void calls.push(`showSelection faces ${h.faces.join(",")}`),
    showImage: () => void calls.push("scene.showImage"),
    clearImage: () => void calls.push("scene.clearImage"),
    showSketches: (d) => void calls.push(`showSketches ${d.length}`),
    showPlanes: (p, faces) => void calls.push(`showPlanes ${p.map((x) => x.id).join(",")}${faces ? ` faces ${faces.join(",")}` : ""}`),
    showExtrude: (show) => void calls.push(`showExtrude ${show ? show.profiles.map((p) => p.id).join(",") : "none"}`),
    showOrigin: (shown) => void calls.push(`showOrigin ${shown.axes.join(",")} ${shown.planes.length}`),
    showCorners: (c) => void calls.push(`showCorners ${c ? c.length : "none"}`),
    showMoveHandles: (show) => void calls.push(`showMoveHandles ${show ? show.centre.join(",") : "none"}`),
    editedScreenPoints: () => (calls.push("editedScreenPoints"), [{ x: 7, y: 8 }]),
    sketchScreenPoint: (at) => (calls.push(`sketchScreenPoint ${at.join(",")}`), { x: at[0] * 2, y: at[1] * 2 }),
    onPick: null,
    onSketchPointer: null,
    onExtrudePointer: null,
    onMovePointer: null,
  };
  return { scene, calls };
}

/** A view whose camera calls say which view they reached. */
function fakeView(name: string, calls: string[]): PaneCamera {
  const framed: Framing = { centre: [0, 0, 0], radius: name.length };
  return {
    element: { id: name } as unknown as HTMLElement,
    fit: () => (calls.push(`${name}.fit`), framed),
    setView: (v) => (calls.push(`${name}.setView ${v}`), framed),
    fitSelection: () => (calls.push(`${name}.fitSelection`), null),
    lookAt: (p, side) => (calls.push(`${name}.lookAt ${p.normal.join(",")}${side === undefined ? "" : ` side ${side}`}`), framed),
    showImage: (image) => void calls.push(`${name}.showImage ${image.width}x${image.height}`),
    clearImage: () => void calls.push(`${name}.clearImage`),
  };
}

test("camera calls reach the pane's own view; scene calls reach the one viewer", () => {
  const { scene, calls } = fakeScene();
  const pane = paneViewports(scene);
  const left = pane(fakeView("left", calls));
  const right = pane(fakeView("right", calls));
  assert.equal((left.element as unknown as { id: string }).id, "left");
  assert.equal((right.element as unknown as { id: string }).id, "right");
  // The view's own framing comes back: "right" has 5 letters, so radius 5.
  assert.equal(right.setView("top")?.radius, 5);
  left.fit();
  right.fitSelection();
  assert.equal(left.lookAt({ origin: [0, 0, 0], xAxis: [1, 0, 0], normal: [0, 0, 1] })?.radius, 4);
  right.lookAt({ origin: [0, 0, 0], xAxis: [1, 0, 0], normal: [0, 0, 1] }, -1); // a bottom face's side (26d) reaches the view
  // The body's framing is the scene's, the same seen from either pane.
  assert.deepEqual(left.bodyFraming(), { centre: [1, 2, 3], radius: 4 });
  assert.deepEqual(right.bodyFraming(), left.bodyFraming());
  right.setOverlay({ id: "stl", label: "x", faces: [] } as never);
  left.clearOverlay("stl");
  right.showSelection({ body: false, faces: [2, 5], edges: [] });
  left.showBody({} as never);
  // Never the scene's own camera: a pane must not turn another pane's view.
  assert.deepEqual(calls, ["right.setView top", "left.fit", "right.fitSelection", "left.lookAt 0,0,1", "right.lookAt 0,0,1 side -1", "setOverlay stl", "clearOverlay stl", "showSelection faces 2,5", "showBody"]);
  assert.ok(!calls.some((c) => c.startsWith("scene.")));
});

test("an image goes to the pane's own view only, so the other pane keeps the body", () => {
  const { scene, calls } = fakeScene();
  const pane = paneViewports(scene);
  const left = pane(fakeView("left", calls));
  pane(fakeView("right", calls));
  left.showImage({ kind: "image", width: 4, height: 2, mmPerPixel: 1, rgba: new Uint8ClampedArray(32) } as never);
  left.clearImage();
  assert.deepEqual(calls, ["left.showImage 4x2", "left.clearImage"]);
});

test("the viewer picks for the pane that set its handler last and still has one", () => {
  const { scene } = fakeScene();
  const pane = paneViewports(scene);
  const a = pane(fakeView("a", []));
  const b = pane(fakeView("b", []));
  const got: string[] = [];
  const click: ViewportPick = { face: 1, shift: false };
  const handlerA = () => void got.push("a");
  const handlerB = () => void got.push("b");

  a.onPick = handlerA;
  assert.equal(scene.onPick, handlerA);
  b.onPick = handlerB;
  assert.equal(scene.onPick, handlerB, "the newest wins");
  assert.equal(a.onPick, handlerA, "each pane still reads back its own");
  // b hides: a keeps picking, rather than nobody (what a plain forward would do).
  b.onPick = null;
  assert.equal(scene.onPick, handlerA);
  scene.onPick?.(click);
  assert.deepEqual(got, ["a"]);
  // a hides too: nothing listens.
  a.onPick = null;
  assert.equal(scene.onPick, null);
  assert.equal(a.onPick, null);
});

test("a pane clearing a handler it never set leaves the other pane's alone, and setting again moves it to the front", () => {
  const { scene } = fakeScene();
  const pane = paneViewports(scene);
  const a = pane(fakeView("a", []));
  const b = pane(fakeView("b", []));
  const handlerA = () => {};
  const handlerA2 = () => {};
  const handlerB = () => {};
  a.onPick = handlerA;
  b.onPick = null; // a placeholder hiding: it never listened
  assert.equal(scene.onPick, handlerA);
  b.onPick = handlerB;
  a.onPick = handlerA2; // a re-mounts after b: a is newest now
  assert.equal(scene.onPick, handlerA2);
  a.onPick = null;
  assert.equal(scene.onPick, handlerB);
  // Unchanged by showSelection(NO_HIGHLIGHT), which is a scene call only.
  b.showSelection(NO_HIGHLIGHT);
  assert.equal(scene.onPick, handlerB);
});

test("sketches and planes reach the one viewer; the sketch pointer follows the same newest-pane rule as picking", () => {
  const { scene, calls } = fakeScene();
  const pane = paneViewports(scene);
  const a = pane(fakeView("a", []));
  const b = pane(fakeView("b", []));
  a.showSketches([]);
  b.showPlanes([{ id: "XY", plane: { origin: [0, 0, 0], xAxis: [1, 0, 0], normal: [0, 0, 1] }, offered: true }]);
  a.showPlanes([{ id: "XY", plane: { origin: [0, 0, 0], xAxis: [1, 0, 0], normal: [0, 0, 1] }, offered: true }], [0, 4]); // the faces offered with them (26d)
  // Measure's corners (35e2l3) go to the one scene from either pane.
  b.showCorners([[0, 0, 0], [1, 0, 0]]);
  a.showCorners(null);
  assert.deepEqual(calls, ["showSketches 0", "showPlanes XY", "showPlanes XY faces 0,4", "showCorners 2", "showCorners none"]);
  const handlerA = () => {};
  const handlerB = () => {};
  a.onSketchPointer = handlerA;
  b.onSketchPointer = handlerB;
  assert.equal(scene.onSketchPointer, handlerB, "the newest wins");
  b.onSketchPointer = null;
  assert.equal(scene.onSketchPointer, handlerA, "a keeps it when b hides");
  assert.equal(scene.onPick, null, "the pick handler is separate");
  a.onSketchPointer = null;
  assert.equal(scene.onSketchPointer, null);
});

test("issue #219: the sketch's screen points and the origin's look reach the one viewer, and its answers come back", () => {
  const { scene, calls } = fakeScene();
  const make = paneViewports(scene);
  const a = make(fakeView("a", calls));
  const b = make(fakeView("b", calls));
  // The fake viewer answers (7, 8) for the edited points and doubles a sketch point, so (3, -4) is at (6, -8) on screen.
  assert.deepEqual(a.editedScreenPoints(), [{ x: 7, y: 8 }]);
  assert.deepEqual(b.sketchScreenPoint([3, -4]), { x: 6, y: -8 });
  a.showOrigin({ axes: [true, false, true], planes: [] });
  assert.deepEqual(calls, ["editedScreenPoints", "sketchScreenPoint 3,-4", "showOrigin true,false,true 0"], "scene calls, never a view's");
});

test("Extrude's view (UX1b) goes to the scene, and its pointer to the pane that set it most recently and still has one", () => {
  const { scene, calls } = fakeScene();
  const make = paneViewports(scene);
  const a = make(fakeView("a", calls));
  const b = make(fakeView("b", calls));
  const plane = { origin: [0, 0, 0] as [number, number, number], xAxis: [1, 0, 0] as [number, number, number], normal: [0, 0, 1] as [number, number, number] };
  a.showExtrude({ profiles: [{ id: "sketch-2", plane, outline: { outer: { circle: { center: [0, 0], radius: 5 } }, holes: [] } }], chosen: "sketch-2", preview: null, arrow: null });
  b.showExtrude(null);
  assert.deepEqual(calls, ["showExtrude sketch-2", "showExtrude none"]);
  const handlerA = () => {};
  const handlerB = () => {};
  a.onExtrudePointer = handlerA;
  b.onExtrudePointer = handlerB;
  assert.equal(scene.onExtrudePointer, handlerB, "the newest wins");
  assert.equal(a.onExtrudePointer, handlerA, "each pane keeps its own");
  b.onExtrudePointer = null;
  assert.equal(scene.onExtrudePointer, handlerA, "a keeps it when b hides");
  assert.equal(scene.onSketchPointer, null, "the sketch pointer is separate");
  a.onExtrudePointer = null;
  assert.equal(scene.onExtrudePointer, null);
});

test("Move's handles (35e2c) go to the scene, and their drags to the pane that set it most recently and still has one", () => {
  const { scene, calls } = fakeScene();
  const make = paneViewports(scene);
  const a = make(fakeView("a", calls));
  const b = make(fakeView("b", calls));
  a.showMoveHandles({ centre: [1, 2, 3] });
  b.showMoveHandles(null);
  assert.deepEqual(calls, ["showMoveHandles 1,2,3", "showMoveHandles none"]);
  const handlerA = () => {};
  const handlerB = () => {};
  a.onMovePointer = handlerA;
  b.onMovePointer = handlerB;
  assert.equal(scene.onMovePointer, handlerB, "the newest wins");
  assert.equal(a.onMovePointer, handlerA, "each pane keeps its own");
  b.onMovePointer = null;
  assert.equal(scene.onMovePointer, handlerA, "a keeps it when b hides");
  assert.equal(scene.onExtrudePointer, null, "Extrude's pointer is separate");
  a.onMovePointer = null;
  assert.equal(scene.onMovePointer, null);
});

test("issue #219: the view's menu on a body goes to the pane that set it most recently and still has one", () => {
  // Three panes, so "the newest" (the last of three) differs from "the second" a wrong index would give.
  const { scene, calls } = fakeScene();
  const make = paneViewports(scene);
  const [a, b, c] = [make(fakeView("a", calls)), make(fakeView("b", calls)), make(fakeView("c", calls))];
  assert.equal(a.onMenu, null, "nothing set: null, not undefined");
  assert.equal(scene.onMenu, undefined, "untouched until a pane sets one");
  const [menuA, menuB, menuC] = [() => true, () => false, () => true];
  a.onMenu = menuA;
  assert.equal(scene.onMenu, menuA);
  b.onMenu = menuB;
  c.onMenu = menuC;
  assert.equal(scene.onMenu, menuC, "the newest of three wins");
  assert.deepEqual([a.onMenu, b.onMenu, c.onMenu], [menuA, menuB, menuC], "each pane keeps its own");
  c.onMenu = null;
  assert.equal(scene.onMenu, menuB, "c cleared: the next newest, b");
  assert.equal(c.onMenu, null);
  b.onMenu = undefined;
  assert.equal(scene.onMenu, menuA, "b cleared with undefined too");
  a.onMenu = menuA; // set again: still the only one
  assert.equal(scene.onMenu, menuA);
  a.onMenu = null;
  assert.equal(scene.onMenu, null, "none left: null");
  assert.equal(scene.onPick, null, "picking is separate");
});

test("looking at a face (TestLab's card) turns only the pane's own view; a view without it offers none", () => {
  const { scene, calls } = fakeScene();
  const pane = paneViewports(scene);
  const view = fakeView("left", calls);
  const framed: Framing = { centre: [1, 1, 1], radius: 2 };
  const left = pane({ ...view, lookAtFace: (face) => (calls.push(`left.lookAtFace ${face}`), framed) });
  const right = pane(fakeView("right", calls));
  assert.deepEqual(left.lookAtFace?.(3), framed);
  assert.equal(right.lookAtFace, undefined);
  assert.deepEqual(calls, ["left.lookAtFace 3"]);
});

test("looking at a place (TestLab's heat card) turns only the pane's own view; a view without it offers none", () => {
  const { scene, calls } = fakeScene();
  const pane = paneViewports(scene);
  const framed: Framing = { centre: [1, 2, 3], radius: 4 };
  const left = pane({ ...fakeView("left", calls), lookAtPlace: (p) => (calls.push(`left.lookAtPlace ${p.join(",")}`), framed) });
  const right = pane(fakeView("right", calls));
  assert.deepEqual(left.lookAtPlace?.([1, 2, 3]), framed);
  assert.equal(right.lookAtPlace, undefined);
  assert.deepEqual(calls, ["left.lookAtPlace 1,2,3"]);
});

test("gliding to a point (Design's Show the gap) turns only the pane's own view; a view without it offers none", () => {
  const { scene, calls } = fakeScene();
  const pane = paneViewports(scene);
  const framed: Framing = { centre: [1, 2, 3], radius: 2 };
  const left = pane({ ...fakeView("left", calls), glideToPoint: (p, size) => (calls.push(`left.glideToPoint ${p.join(",")} ${size}`), framed) });
  const right = pane(fakeView("right", calls));
  assert.deepEqual(left.glideToPoint?.([1, 2, 3], 4), framed);
  assert.equal(right.glideToPoint, undefined);
  assert.deepEqual(calls, ["left.glideToPoint 1,2,3 4"]);
});

test("gliding to a standard view (the demo tour) turns only the pane's own view, at its pace; a view without it offers none", () => {
  // Nightly survivors (11 Dec run by hand): the pane's glide was never called in a test.
  const { scene, calls } = fakeScene();
  const pane = paneViewports(scene);
  const framed: Framing = { centre: [4, 5, 6], radius: 7 };
  const left = pane({ ...fakeView("left", calls), glideToView: (name, ms) => (calls.push(`left.glideToView ${name} ${ms}`), framed) });
  const right = pane(fakeView("right", calls));
  assert.deepEqual(left.glideToView?.("top", 450), framed);
  assert.deepEqual(left.glideToView?.("front"), framed);
  assert.equal(right.glideToView, undefined);
  assert.deepEqual(calls, ["left.glideToView top 450", "left.glideToView front undefined"]);
});

test("each face's own colour reaches the one viewer, from either pane; a viewer without face colours is passed over", () => {
  // Nightly survivors (11 Dec run by hand): the pane's face colours (step 66b) were never handed on in a test.
  const { scene, calls } = fakeScene();
  const seen: unknown[] = [];
  const withColours = { ...scene, showFaceColours: (c: readonly (readonly [number, number, number] | null)[] | null) => void seen.push(c) } as SharedViewport;
  const pane = paneViewports(withColours);
  const colours = [[1, 0, 0], null] as const;
  pane(fakeView("left", calls)).showFaceColours?.(colours);
  pane(fakeView("right", calls)).showFaceColours?.(null);
  assert.equal(seen.length, 2);
  assert.ok(seen[0] === colours, "the list itself");
  assert.equal(seen[1], null);
  assert.deepEqual(calls, []);
  assert.doesNotThrow(() => paneViewports(scene)(fakeView("left", calls)).showFaceColours?.(colours));
});

test("what a click can pick (pickWants) is the pane's whose pick handler is used", () => {
  const { scene } = fakeScene();
  const pane = paneViewports(scene);
  const a = pane(fakeView("a", []));
  const b = pane(fakeView("b", []));
  const faces = () => "faces" as const;
  a.onPick = () => {};
  a.pickWants = faces; // TestLab: only faces
  assert.equal(scene.pickWants, faces);
  b.onPick = () => {}; // Design picks now, saying nothing: anything
  assert.equal(scene.pickWants ?? null, null);
  assert.equal(a.pickWants, faces, "a still reads back its own");
  b.onPick = null; // Design hides: TestLab's faces again
  assert.equal(scene.pickWants, faces);
  a.pickWants = null;
  assert.equal(scene.pickWants ?? null, null);
  a.onPick = null;
  assert.equal(scene.pickWants ?? null, null);
});

test("who hears what the pointer is over (onHover) is the pane's whose pick handler is used", () => {
  const { scene } = fakeScene();
  const pane = paneViewports(scene);
  const a = pane(fakeView("a", []));
  const b = pane(fakeView("b", []));
  const heard: (number | null)[] = [];
  const hear = (f: number | null) => void heard.push(f);
  a.onHover = hear;
  assert.equal(scene.onHover ?? null, null, "no picking yet: nobody hears");
  a.onPick = () => {};
  scene.onHover!(4);
  scene.onHover!(null);
  assert.deepEqual(heard, [4, null]);
  b.onPick = () => {}; // Design picks now and doesn't listen: TestLab must not light a body from it
  assert.equal(scene.onHover ?? null, null);
  assert.equal(a.onHover, hear, "a still reads back its own");
  b.onPick = null;
  assert.equal(scene.onHover, hear);
  a.onHover = null;
  assert.equal(scene.onHover ?? null, null);
});

test("the body shown (Move's preview draws from it) is the one viewer's, from either pane; a viewer that can't say offers none", () => {
  const { scene } = fakeScene();
  assert.equal(Object.hasOwn(paneViewports(scene)(fakeView("a", [])), "bodyShown"), false);
  const mesh = { positions: [] } as never;
  const pane = paneViewports({ ...scene, bodyShown: () => mesh });
  assert.equal(pane(fakeView("a", [])).bodyShown!(), mesh);
  assert.equal(pane(fakeView("b", [])).bodyShown!(), mesh);
});

test("the printer's plate shown or taken away by a pane reaches the one viewer as it is; a viewer that draws none is left alone", () => {
  const { scene } = fakeScene();
  // A Bambu Lab P1S's plate by its printed size: 256 × 256, 256 high.
  const plate = { lo: [0, 0, 0], hi: [256, 256, 256], kept: [] } as never;
  const got: unknown[] = [];
  const pane = paneViewports({ ...scene, showPlate: (p) => void got.push(p) })(fakeView("a", []));
  pane.showPlate!(plate);
  pane.showPlate!(null);
  assert.equal(got.length, 2);
  assert.equal(got[0], plate);
  assert.equal(got[1], null);
  assert.doesNotThrow(() => paneViewports(scene)(fakeView("b", [])).showPlate!(plate));
});
