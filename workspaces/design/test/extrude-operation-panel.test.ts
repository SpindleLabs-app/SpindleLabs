// Extrude's Operation row (Fusion's New body, Join, Cut, Intersect) and its
// list of bodies: the boxes' meeting rule (extrude-operation.ts) and the
// panel in a real DOM (happy-dom). Every expected answer is worked out by
// hand from the boxes and the list given, beside each assertion.
import { test } from "node:test";
import assert from "node:assert/strict";
import { bodyChoices, boxesMeet, operationNote, REACH, tickedBodies, touchingOnly, type Bounds } from "../src/extrude-operation.ts";
import { extrudePanel, FACE_NEW_BODY_NOTE, FACE_ONLY_NEW_BODY_NOTE } from "../src/extrude-panel.ts";

const { Window } = await import("happy-dom");

const box = (lo: [number, number, number], hi: [number, number, number]): Bounds => [lo, hi];
const CUBE = box([0, 0, -5], [10, 10, 5]);

test("hand-worked: two boxes meet when they overlap or touch on every axis, within REACH (10 nm), and not past it", () => {
  // The square x 2..6, y 2..6 extruded z 0..20 overlaps the cube x 0..10, y 0..10, z −5..5 on all three axes.
  assert.equal(boxesMeet(box([2, 2, 0], [6, 6, 20]), CUBE), true);
  // A sketch on the cube's top (z = 5) extruded up runs z 5..25: it touches the top, which counts (a Join onto its own face).
  assert.equal(boxesMeet(box([2, 2, 5], [6, 6, 25]), CUBE), true);
  // Apart along x: x 20..30 starts 10 mm past the cube's 10.
  assert.equal(boxesMeet(box([20, 2, 0], [30, 6, 20]), CUBE), false);
  // Apart along y only (x and z overlap): y 11..12 is past 10, so they do not meet; one axis apart is enough.
  assert.equal(boxesMeet(box([2, 11, 0], [6, 12, 20]), CUBE), false);
  // The boundary: a gap of 0.9 × REACH above the top counts as touching, 1.1 × REACH does not. Either order.
  for (const [k, meets] of [[0.9, true], [1.1, false]] as const) {
    const above = box([2, 2, 5 + k * REACH], [6, 6, 25]);
    assert.equal(boxesMeet(above, CUBE), meets, `${k} × REACH`);
    assert.equal(boxesMeet(CUBE, above), meets, `${k} × REACH, other order`);
  }
  // And below the bottom (z = −5), on the low side.
  for (const [k, meets] of [[0.9, true], [1.1, false]] as const) assert.equal(boxesMeet(box([2, 2, -20], [6, 6, -5 - k * REACH]), CUBE), meets, `${k} × REACH below`);
});

test("hand-worked: the list holds the bodies reached, in the scene's order, ticked unless unticked; the words follow it", () => {
  const bodies = [
    { body: "body:feature-1", label: "Body 1", bounds: CUBE },
    { body: "body:feature-4", label: "Body 2", bounds: box([20, 0, -5], [30, 10, 5]) },
    { body: "body:feature-6", label: "Body 3", bounds: box([100, 0, 0], [110, 10, 10]) },
  ];
  // The bridge x 5..25, y 2..6, z 0..20 reaches Body 1 (x 0..10) and Body 2 (x 20..30), not Body 3 (x 100..110).
  const bridge = box([5, 2, 0], [25, 6, 20]);
  const list = bodyChoices([bridge], bodies, new Set());
  assert.deepEqual(list, [
    { body: "body:feature-1", label: "Body 1", ticked: true },
    { body: "body:feature-4", label: "Body 2", ticked: true },
  ]);
  assert.deepEqual(tickedBodies(list), ["body:feature-1", "body:feature-4"]);
  assert.deepEqual(operationNote("join", list), { text: "The extrude is joined to Body 1 and Body 2, all into the first.", ready: true });
  assert.deepEqual(operationNote("cut", list), { text: "The extrude is cut from Body 1 and Body 2.", ready: true });
  assert.deepEqual(operationNote("intersect", list), { text: "Only what Body 1 and Body 2 each share with the extrude is kept.", ready: true });
  // Body 1 unticked: only Body 2 is used.
  const one = bodyChoices([bridge], bodies, new Set(["body:feature-1"]));
  assert.deepEqual(tickedBodies(one), ["body:feature-4"]);
  assert.deepEqual(operationNote("cut", one), { text: "The extrude is cut from Body 2.", ready: true });
  assert.deepEqual(operationNote("intersect", one), { text: "Only what Body 2 shares with the extrude is kept.", ready: true });
  // Both unticked: OK off, and the words say what to do.
  const none = bodyChoices([bridge], bodies, new Set(["body:feature-1", "body:feature-4"]));
  assert.deepEqual(tickedBodies(none), []);
  assert.deepEqual(operationNote("join", none), { text: "Tick a body to join to.", ready: false });
  assert.deepEqual(operationNote("cut", none), { text: "Tick a body to cut.", ready: false });
  // Reaching nothing: an empty list, OK off.
  const far = bodyChoices([box([50, 50, 50], [60, 60, 60])], bodies, new Set());
  assert.deepEqual(far, []);
  assert.equal(operationNote("cut", far).ready, false);
  assert.match(operationNote("cut", far).text, /^The extrude reaches no body yet/);
});

function setup() {
  const window = new Window({ width: 1280, height: 800 });
  const doc = window.document as unknown as Document;
  const slot = doc.createElement("div");
  doc.body.append(slot);
  const heard: string[] = [];
  const panel = extrudePanel(slot, {
    distance: () => heard.push("distance"),
    flip: () => heard.push("flip"),
    clear: () => heard.push("clear"),
    ok: () => heard.push("ok"),
    cancel: () => heard.push("cancel"),
    operation: (op) => heard.push(`operation ${op}`),
    tick: (body, on) => heard.push(`tick ${body} ${on}`),
  });
  const $ = <T extends HTMLElement>(id: string) => doc.getElementById(id) as T;
  /** A press on an operation's picture, and the one shown as picked. */
  const choose = (op: string) => doc.querySelector<HTMLInputElement>(`#extrude-operation input[value="${op}"]`)!.click();
  const shown = () => doc.querySelector<HTMLInputElement>("#extrude-operation input:checked")!.value;
  return { window, doc, panel, heard, $, choose, shown };
}

test("without operations (Combine hidden) the panel has no Operation row, and a plain new body says nothing", () => {
  const { panel, $ } = setup();
  panel.show("Sketch 1", "20");
  assert.equal($("extrude-operation"), null);
  assert.deepEqual([$("extrude-what").textContent, $("extrude-what").hidden], ["", true]);
  assert.equal(panel.operation, "new");
  panel.showStatus("Sketch 1 makes a closed outline.", true);
  assert.equal(panel.ready, true);
});

test("hand-worked: the Operation row starts at New body; Cut shows the list, and OK needs both a closed outline and a body ticked", () => {
  const { panel, heard, $, choose, shown } = setup();
  panel.show("Sketch 1", "20", true);
  assert.deepEqual([...$("extrude-operation").querySelectorAll("label")].map((l) => [l.querySelector("input")!.value, l.textContent]), [["new", "Separate piece"], ["join", "Add to it"], ["cut", "Cut away"], ["intersect", "Intersect"]]);
  assert.equal(shown(), "new");
  assert.equal($("extrude-bodies").hidden, true);
  // New body with a closed outline: OK on.
  panel.showStatus("Sketch 1 makes a closed outline.", true);
  assert.equal(panel.ready, true);
  // Cut: the list shows; with nothing listed yet OK is off.
  choose("cut");
  assert.deepEqual(heard, ["operation cut"]);
  assert.equal(panel.operation, "cut");
  assert.equal($("extrude-bodies").hidden, false);
  panel.showBodies([], "The extrude reaches no body yet.", false);
  assert.equal(panel.ready, false);
  // Body 1 listed and ticked: OK on, the words shown.
  panel.showBodies([{ body: "body:feature-1", label: "Body 1", ticked: true }], "The extrude is cut from Body 1.", true);
  assert.equal(panel.ready, true);
  assert.equal($("extrude-what").textContent, "The extrude is cut from Body 1.");
  const tick = $("extrude-bodies").querySelector<HTMLInputElement>("input[type=checkbox]")!;
  assert.equal(tick.checked, true);
  assert.equal(tick.dataset.body, "body:feature-1");
  assert.equal(tick.parentElement!.textContent!.trim(), "Body 1");
  // Unticked by the person: the workspace hears it.
  tick.checked = false;
  tick.dispatchEvent(new (tick.ownerDocument.defaultView as unknown as { Event: typeof Event }).Event("change"));
  assert.deepEqual(heard, ["operation cut", "tick body:feature-1 false"]);
  // The outline no longer closes: OK off even with a body ticked.
  panel.showStatus("Sketch 1 can't be extruded.", false);
  assert.equal(panel.ready, false);
  // Back to New body: the list hides, the note is a new body's, OK follows the outline alone.
  panel.showStatus("Sketch 1 makes a closed outline.", true);
  panel.showBodies([], "Tick a body to cut.", false);
  assert.equal(panel.ready, false);
  choose("new");
  assert.equal($("extrude-bodies").hidden, true);
  assert.deepEqual([$("extrude-what").textContent, $("extrude-what").hidden], ["", true]);
  assert.equal(panel.ready, true);
});

test("the list's words never show under New body, and opening the panel again starts at New body", () => {
  const { panel, $, choose, shown } = setup();
  panel.show("Sketch 1", "20", true);
  panel.showBodies([{ body: "body:feature-1", label: "Body 1", ticked: true }], "The extrude is cut from Body 1.", true);
  assert.deepEqual([$("extrude-what").textContent, $("extrude-what").hidden], ["", true]);
  choose("join");
  panel.hide();
  panel.show("Sketch 2", "5", true);
  assert.equal(shown(), "new");
  assert.equal(panel.operation, "new");
});

test("hand-worked: a Cut whose extrude only touches the bodies ticked says it points away, before OK asks (SL #677 item 5)", () => {
  const one = [{ body: "body:feature-1", label: "Body 1", ticked: true }];
  const bodies = [{ body: "body:feature-1", label: "Body 1", bounds: CUBE }];
  // A rectangle on the cube's top (z = 5) extruded +20 runs z 5..25: the boxes share only the plane z = 5, no thickness, so it cuts nothing.
  const up = box([2, 2, 5], [6, 6, 25]);
  assert.deepEqual([...touchingOnly([up], bodies)], ["body:feature-1"]);
  assert.deepEqual(operationNote("cut", one, touchingOnly([up], bodies)), { text: "The extrude only touches Body 1, so it cuts nothing: it may point the wrong way (Flip turns it round).", ready: true });
  // Extruded −5 instead it runs z 0..5: inside the cube's z −5..5, 5 mm deep, so it cuts, and the words say so as before.
  const down = box([2, 2, 0], [6, 6, 5]);
  assert.deepEqual([...touchingOnly([down], bodies)], []);
  assert.deepEqual(operationNote("cut", one, touchingOnly([down], bodies)), { text: "The extrude is cut from Body 1.", ready: true });
  // Join onto a face is what a sketch on a face is for: touching only is right there, so Join's words don't change.
  assert.deepEqual(operationNote("join", one, touchingOnly([up], bodies)), { text: "The extrude is joined to Body 1.", ready: true });
  // Two ticked, one reached properly: the Cut does something, so no warning, but only the body it goes into is "cut
  // from" (it said "cut from Body 1 and Body 2" with Body 1 left whole: beginner run 22 Dec 2026).
  const two = [...one, { body: "body:feature-4", label: "Body 2", ticked: true }];
  assert.deepEqual(operationNote("cut", two, new Set(["body:feature-1"])).text, "The extrude is cut from Body 2. It only touches Body 1, which it doesn't cut.");
  assert.deepEqual(operationNote("cut", two).text, "The extrude is cut from Body 1 and Body 2.");
  // The boundary: sinking into the top by 0.9 × REACH still counts as touching only, 1.1 × REACH counts as reaching in.
  for (const [k, only] of [[0.9, true], [1.1, false]] as const) {
    assert.equal(touchingOnly([box([2, 2, 5 - k * REACH], [6, 6, 25])], bodies).size === 1, only, `${k} × REACH into the top`);
    assert.equal(touchingOnly([box([2, 2, -25], [6, 6, -5 + k * REACH])], bodies).size === 1, only, `${k} × REACH into the bottom`);
  }
});

test("a new body from a profile on a body's face says it cuts no hole, whatever was chosen in between", () => {
  const { panel, $, choose } = setup();
  panel.show("Sketch 1", "20", true, true);
  assert.equal($("extrude-what").textContent, "This adds a separate piece. Pick Cut away to make a hole.");
  // Cut has its own words; back to New body, the face's come back.
  choose("cut");
  panel.showBodies([{ body: "body:feature-1", label: "Body 1", ticked: true }], "The extrude is cut from Body 1.", true);
  assert.equal($("extrude-what").textContent, "The extrude is cut from Body 1.");
  // A profile picked while Cut is chosen leaves the Cut's words.
  panel.showProfile("Sketch 1", true);
  assert.equal($("extrude-what").textContent, "The extrude is cut from Body 1.");
  choose("new");
  assert.equal($("extrude-what").textContent, FACE_NEW_BODY_NOTE);
  // A sketch on a plane picked instead: the ordinary note, and again the face's.
  panel.showProfile("Sketch 2", false);
  assert.deepEqual([$("extrude-what").textContent, $("extrude-what").hidden], ["", true]);
  panel.showProfile("Sketch 1", true);
  assert.equal($("extrude-what").textContent, FACE_NEW_BODY_NOTE);
  // Opened again with no Operation row (Combine hidden): there is no Cut away to name on a face, and nothing to say on a plane.
  panel.hide();
  panel.show("Face of Box 1", "20", false, true);
  assert.equal($("extrude-what").textContent, FACE_ONLY_NEW_BODY_NOTE);
  assert.doesNotMatch(FACE_ONLY_NEW_BODY_NOTE, /Cut away/);
  panel.hide();
  panel.show("Sketch 2", "20");
  assert.deepEqual([$("extrude-what").textContent, $("extrude-what").hidden], ["", true]);
});

test("hand-worked: of an extrude's several boxes, one is enough to reach a body, and all that meet it must only touch for it to be only touched", () => {
  const bodies = [{ body: "body:feature-1", label: "Body 1", bounds: box([0, 0, 0], [10, 10, 10]) }];
  // On the top at z = 10, into it, and far away.
  const [on, into, far] = [box([1, 1, 10], [2, 2, 15]), box([4, 4, 5], [6, 6, 15]), box([50, 0, 0], [60, 10, 10])];
  assert.equal(bodyChoices([far, into], bodies, new Set()).length, 1);
  assert.equal(bodyChoices([far, far], bodies, new Set()).length, 0);
  assert.equal(touchingOnly([on, far], bodies).size, 1);
  assert.equal(touchingOnly([on, into], bodies).size, 0);
  assert.equal(touchingOnly([into, on], bodies).size, 0);
  assert.equal(touchingOnly([far], bodies).size, 0);
});

test("the three letters pick their pictures from the Distance box and typed sizes keep theirs; the picture shown pressed again is still a pick", () => {
  const { window, panel, heard, $, shown } = setup();
  panel.show("Sketch 1", "20", true);
  const key = (k: string, held = {}) => {
    const e = new (window as unknown as { KeyboardEvent: typeof KeyboardEvent }).KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...held });
    $("extrude-distance").dispatchEvent(e);
    return [shown(), e.defaultPrevented];
  };
  assert.deepEqual(key("x"), ["cut", true]);
  assert.deepEqual(key("A"), ["join", true]);
  assert.deepEqual(key("p"), ["new", true]);
  assert.deepEqual(key("x", { ctrlKey: true }), ["new", false], "Ctrl+X still cuts text");
  // Every letter a size can hold (mm, cm, in, ft) goes in the box.
  for (const k of [..."mcinft0123456789.-"]) assert.deepEqual(key(k), ["new", false], k);
  assert.deepEqual(heard, ["operation cut", "operation join", "operation new"]);
  $("extrude-operation").querySelector<HTMLInputElement>('input[value="new"]')!.click();
  assert.deepEqual(heard.at(-1), "operation new");
  assert.equal(heard.length, 4);
  // What Extrude chose by itself is shown and not reported; from the view the letters do the same; hidden, they do nothing.
  panel.showOperation("cut");
  assert.deepEqual([shown(), heard.length], ["cut", 4]);
  assert.deepEqual([panel.pickKey("a"), shown(), panel.pickKey("z")], [true, "join", false]);
  panel.show("Sketch 1", "20");
  assert.equal(panel.pickKey("x"), false);
});

test("OK is off at 0 mm or an empty box and says why beside it, with a mouse and with Flip; a distance turns it on (regression: OK at 0 closed nothing and said so only when pressed)", () => {
  const { window, panel, heard, $ } = setup();
  const type = (text: string) => {
    const input = $<HTMLInputElement>("extrude-distance");
    input.value = text;
    input.dispatchEvent(new window.Event("input", { bubbles: true }) as unknown as Event);
  };
  const enter = () => $("extrude-distance").dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }) as unknown as Event);
  const state = () => [panel.ready, $("extrude-wait").hidden ? "" : $("extrude-wait").textContent];
  panel.show("Sketch 1", "0", true);
  // Nothing usable picked yet: the status says that, not the distance.
  assert.deepEqual(state(), [false, ""]);
  panel.showStatus("", true);
  for (const nothing of ["0", "", " ", "0.0", "-0"]) {
    type(nothing);
    assert.deepEqual(state(), [false, "Drag the arrow or type a distance."], JSON.stringify(nothing));
    enter();
  }
  assert.ok(!heard.includes("ok"), "Enter does what the button does: nothing while it is off");
  for (const some of ["5", "-5", "0.001"]) {
    type(some);
    assert.deepEqual(state(), [true, ""], some);
  }
  // The arrow dragged back to 0 and out again, which types nothing.
  panel.showDistance("0");
  assert.deepEqual(state(), [false, "Drag the arrow or type a distance."]);
  panel.showDistance("12");
  assert.deepEqual(state(), [true, ""]);
  enter();
  assert.equal(heard.at(-1), "ok");
});

test("the panel's order: what to do now, what it is made from, what it does, how far, how it ends, then the message and OK, the same for Edit feature", async () => {
  const { doc, panel, $ } = setup();
  panel.show("Sketch 1", "5", true);
  const place = (ids: string[], within: string) => {
    const all = [...$(within).querySelectorAll("*")];
    const at = ids.map((id) => all.indexOf($(id)));
    assert.ok(at.every((i) => i >= 0), `${ids} ${at}`);
    assert.deepEqual(at, [...at].sort((a, b) => a - b), ids.join(" "));
  };
  place(["extrude-wait", "extrude-profile", "extrude-operation", "extrude-bodies", "extrude-distance", "extrude-flip", "extrude-ends", "extrude-error", "extrude-ok", "extrude-cancel"], "extrude-panel");
  const { featureEditPanel } = await import("../src/feature-edit-panel.ts");
  const slot = doc.createElement("div");
  doc.body.append(slot);
  const edit = featureEditPanel(slot, { ok: () => {}, cancel: () => {} });
  edit.show({ id: "feature-3", name: "Extrude 1", shape: "sketch-extrude", sizes: { height: 5 }, keys: ["height"], flip: false, symmetric: false });
  edit.showOperation("cut");
  place(["edit-operation", "edit-bodies", "edit-height", "edit-flip", "edit-ends", "feature-edit-error", "feature-edit-ok", "feature-edit-cancel"], "feature-edit");
  // The same ends, by the same words, in both.
  panel.pickKey("x");
  const words = (id: string) => [...$<HTMLSelectElement>(id).options].map((o) => o.textContent);
  assert.deepEqual(words("extrude-ends"), ["At a distance", "Half each way", "At a face", "Through everything", "Through this wall"]);
  assert.deepEqual(words("edit-ends"), words("extrude-ends"));
});
