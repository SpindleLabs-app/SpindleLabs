// Extrude chooses New body or Cut by itself (with Combine shown), in the real Design app on the real kernel: a circle
// drawn on a body and pushed in is a hole, and what only touches the body stays a piece of its own, by typing, Flip and
// the arrow alike, with a pick by hand always winning. Volumes by hand beside each, read from the design built afresh.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addFaceSketch, addSketch, drawCircle, drawnFrame, drawRectangle, facePlane, insertMove, insertPreset, NO_MOVE, partDocument, setCombineShown, setExtrudeDistance, type DesignDocument } from "@fission/design";
import { extrudeSketch } from "../../../workspaces/design/src/extrude.ts";
import { fresh, offerAt, reopen, type, type App } from "./several-hunt-a-lib.ts";
import { app } from "./design-app.ts";
setCombineShown(true);

const TOP = { plane: facePlane("feature-1", "top"), feature: "feature-1" };
/** A 60 × 40 × 30 box, 72,000 mm³, with a sketch on its top holding the circles given ([x, y, radius]). */
function drilled(circles: [number, number, number][] = [[30, 20, 5]], from: DesignDocument = partDocument("box", 60, 40, 30)): DesignDocument {
  const s = addFaceSketch(from, TOP, drawnFrame([0, 0, 1], [30, 20, 30]));
  return circles.reduce((d, [x, y, r]) => drawCircle(d, s.id, [x, y], r).doc, s.doc);
}
const BOX = 72_000;
const HOLE = Math.PI * 25; // radius 5

const op = (a: App) => (a.$("#extrude-operation input:checked") as HTMLInputElement).value;
const note = (a: App) => a.$("#extrude-what")!.textContent!;
const ticks = (a: App) => [...a.$("#extrude-bodies")!.querySelectorAll("input")].map((i) => [i.parentElement!.textContent!.trim(), i.checked]);
async function press(a: App, sel: string) {
  (a.$(sel) as HTMLElement).click();
  await a.settle();
}
async function pick(a: App, operation: string) {
  (a.$(`#extrude-operation input[value="${operation}"]`) as HTMLElement).click();
  await a.settle();
}
const volumes = async (doc: DesignDocument) => Object.values((await fresh(doc)).bodies).map((b) => b.vol).sort((p, q) => p - q);
async function are(a: App, want: number[]) {
  const got = await volumes(a.doc());
  assert.ok(got.length === want.length && got.every((v, i) => Math.abs(v - want[i]) <= 2e-6 * Math.max(1, want[i])), `bodies of ${got}, want ${want}`);
}
const saved = (a: App) => a.doc().timeline.features.at(-1)!.intent.parameters as { operation?: string; bodies?: string[] };

test("a circle on the top typed −10 is a hole: Cut shown before OK, one body left, and the same after reopening", async () => {
  const a = await app(drilled());
  await press(a, "#extrude");
  assert.equal(op(a), "new", "nothing is chosen at 0 mm");
  await type(a, "-10");
  assert.equal(op(a), "cut");
  assert.match(note(a), /^The extrude is cut from Body 1\. The extrude is drawn red/);
  assert.deepEqual(ticks(a), [["Body 1", true]]);
  assert.equal((a.extrudeShown() as { cut?: boolean }).cut, true, "the preview is red");
  await press(a, "#extrude-ok");
  assert.deepEqual([saved(a).operation, saved(a).bodies], ["cut", ["body:feature-1"]]);
  await are(a, [BOX - 10 * HOLE]);
  assert.deepEqual(reopen(a.doc()), a.doc());
  await a.undo();
  await a.settle();
  await are(a, [BOX]);
  await a.close();
});

test("out of the face it stays a separate piece, and Flip and the arrow choose again each way", async () => {
  const a = await app(drilled());
  await press(a, "#extrude");
  await type(a, "8");
  assert.equal(op(a), "new");
  assert.equal(note(a), "This adds a separate piece. Pick Cut away to make a hole.");
  await press(a, "#extrude-flip");
  assert.equal(op(a), "cut");
  await press(a, "#extrude-flip");
  assert.equal(op(a), "new");
  await a.extrudePointer({ kind: "drag", distance: -4, done: false } as never);
  await a.extrudePointer({ kind: "drag", distance: -6, done: true } as never);
  await a.settle();
  assert.equal(op(a), "cut");
  await a.extrudePointer({ kind: "drag", distance: 7, done: true } as never);
  await a.settle();
  assert.equal(op(a), "new");
  await press(a, "#extrude-ok");
  assert.equal(saved(a).operation, undefined);
  await are(a, [7 * HOLE, BOX]);
  await a.close();
});

test("OK pressed the moment −10 is typed, before any preview, is still a hole", async () => {
  const a = await app(drilled());
  await press(a, "#extrude");
  const box = a.$("#extrude-distance") as HTMLInputElement;
  box.value = "-10";
  box.dispatchEvent(new a.window.Event("input", { bubbles: true }) as unknown as Event);
  (a.$("#extrude-ok") as HTMLElement).click(); // nothing awaited since the typing
  await a.settle();
  await a.settle();
  assert.equal(a.extrudeShown(), null, a.$("#extrude-error")?.textContent ?? "");
  await are(a, [BOX - 10 * HOLE]);
  await a.close();
});

test("a pick by hand wins for that sketch: New body stays through typing and Flip, and OK makes the plug asked for", async () => {
  const a = await app(drilled());
  await press(a, "#extrude");
  await type(a, "-10");
  await pick(a, "new");
  await type(a, "-12");
  assert.equal(op(a), "new");
  await press(a, "#extrude-flip");
  await press(a, "#extrude-flip");
  assert.equal(op(a), "new");
  await press(a, "#extrude-ok");
  await are(a, [12 * HOLE, BOX]);
  await a.close();
});

test("a Join picked by hand is never turned into a Cut, nor a Cut into a new body", async () => {
  const a = await app(drilled());
  await press(a, "#extrude");
  await pick(a, "join");
  await type(a, "10");
  assert.equal(op(a), "join");
  await type(a, "-10");
  assert.equal(op(a), "join");
  await pick(a, "cut");
  await type(a, "10");
  assert.equal(op(a), "cut");
  await a.close();
});

test("a round lid down a round opening it fits, and one with room round it, stay pieces; one that bites the wall cuts it", async () => {
  // The box with a round pocket, radius 10, 28 deep.
  const s = drilled([[30, 20, 10]]);
  const pocket = extrudeSketch(s, s.sketches[0].id, 28, true, undefined, { operation: "cut", bodies: ["body:feature-1"] }).doc;
  const left = BOX - Math.PI * 100 * 28;
  for (const [r, chosen] of [[10, "new"], [9.5, "new"], [10.5, "cut"]] as const) {
    const a = await app(drilled([[30, 20, r]], pocket));
    await press(a, "#extrude");
    await type(a, "-3");
    assert.equal(op(a), chosen, `radius ${r}`);
    await press(a, "#extrude-ok");
    // The ring from 10 to 10.5 is all that goes: π(10.5² − 10²) · 3.
    await are(a, chosen === "new" ? [Math.PI * r * r * 3, left] : [left - Math.PI * (r * r - 100) * 3]);
    await a.close();
  }
});

test("a second body in the way is never cut by itself: it is named, and one tick adds it", async () => {
  // A second 60 × 40 × 30 box right under the first (z −30 to 0): 40 down goes 30 through Body 1, then 10 into Body 2.
  const b = insertPreset(partDocument("box", 60, 40, 30), "box", 60, 40, 30);
  const two = insertMove(b.doc, [`body:${b.id}`], { ...NO_MOVE, z: -30 }).doc;
  const a = await app(drilled([[30, 20, 5]], two));
  await press(a, "#extrude");
  await type(a, "-30");
  assert.deepEqual(ticks(a), [["Body 1", true], ["Body 2", false]], "touched at the bottom: listed, not ticked");
  assert.doesNotMatch(note(a), /also/);
  await type(a, "-40");
  assert.match(note(a), /It also goes into Body 2: tick it to cut it too\.$/);
  await press(a, "#extrude-ok");
  await are(a, [BOX - 30 * HOLE, BOX]);
  await a.undo();
  await a.settle();
  await press(a, "#extrude");
  await type(a, "-40");
  (a.$('#extrude-bodies input[data-body="' + `body:${b.id}` + '"]') as HTMLElement).click();
  await a.settle();
  assert.doesNotMatch(note(a), /also/);
  // The tick stays as the depth changes.
  await type(a, "-45");
  assert.deepEqual(ticks(a), [["Body 1", true], ["Body 2", true]]);
  await press(a, "#extrude-ok");
  await are(a, [BOX - 30 * HOLE, BOX - 15 * HOLE].sort((p, q) => p - q));
  await a.close();
});

test("the top cut in two after the sketch was drawn: a hole in either half is a hole, never a plug", async () => {
  // A slot 10 wide right across at x 25 to 35 leaves 25 × 40 × 30 on each side: 30,000 mm³ a half.
  for (const x of [12, 48]) {
    const s = drilled([[x, 20, 5]]);
    const t = addFaceSketch(s, TOP, drawnFrame([0, 0, 1], [30, 20, 30]));
    const slot = extrudeSketch(drawRectangle(t.doc, t.id, [25, -5], [35, 45]).doc, t.id, 30, true, undefined, { operation: "cut", bodies: ["body:feature-1"] }).doc;
    const a = await app(slot);
    await press(a, "#extrude");
    await a.extrudePointer({ kind: "pick", profile: offerAt(a, [x, 20]).id } as never);
    await a.settle();
    await type(a, "-10");
    assert.equal(op(a), "cut", `x = ${x}`);
    await press(a, "#extrude-ok");
    await are(a, [30_000 - 10 * HOLE, 30_000]);
    await a.close();
  }
});

test("a sketch on a plane stays a new body, and picking it after a hole's sketch takes the Cut away at once", async () => {
  const doc = drilled();
  const flat = addSketch(doc);
  const a = await app(drawRectangle(flat.doc, flat.id, [5, 5], [15, 15]).doc);
  await press(a, "#extrude");
  await type(a, "5"); // up from the box's own bottom plane, right into it
  assert.equal(op(a), "new");
  await a.extrudePointer({ kind: "pick", profile: offerAt(a, [30, 20]).id } as never);
  await a.settle();
  await type(a, "-5");
  assert.equal(op(a), "cut");
  const picked = a.extrudePointer({ kind: "pick", profile: offerAt(a, [10, 10]).id } as never);
  assert.equal(op(a), "new");
  await picked;
  await a.settle();
  assert.equal(op(a), "new");
  await a.close();
});

test("four holes picked together are one Cut chosen by itself", async () => {
  const at: [number, number, number][] = [[10, 10, 5], [50, 10, 5], [50, 30, 5], [10, 30, 5]];
  const a = await app(drilled(at));
  await press(a, "#extrude");
  for (const [k, [x, y]] of at.entries()) await a.extrudePointer({ kind: "pick", profile: offerAt(a, [x, y]).id, ...(k > 0 && { add: true }) } as never);
  await type(a, "-10");
  assert.equal(op(a), "cut");
  await press(a, "#extrude-ok");
  await are(a, [BOX - 4 * 10 * HOLE]);
  await a.close();
});

test("a rod down a round opening, touching its wall along a line, stays a piece: it shares no room with the box", async () => {
  // Radius 4 at x = 36 in a radius 10 pocket at x = 30: tangent to its wall inside (30 + 10 = 36 + 4), all of it in the opening.
  const s = drilled([[30, 20, 10]]);
  const pocket = extrudeSketch(s, s.sketches[0].id, 28, true, undefined, { operation: "cut", bodies: ["body:feature-1"] }).doc;
  const a = await app(drilled([[36, 20, 4]], pocket));
  await press(a, "#extrude");
  await type(a, "-3");
  assert.equal(op(a), "new");
  await press(a, "#extrude-ok");
  // The rod π·4²·3 beside the box less its pocket, π·10²·28.
  await are(a, [Math.PI * 16 * 3, BOX - Math.PI * 100 * 28]);
  await a.close();
});

test("a Cut the kernel refuses stays a Cut and says why; it never becomes a plug", async () => {
  // Radius 4 at x = 56: tangent to the box's side x = 60 from inside (56 + 4), so the hole's wall would have no thickness
  // along a line there, z 27..30, which is no solid.
  const a = await app(drilled([[56, 20, 4]]));
  await press(a, "#extrude");
  await type(a, "-3");
  assert.equal(op(a), "cut");
  const before = a.doc();
  await press(a, "#extrude-ok");
  assert.equal(a.doc(), before, "nothing recorded");
  assert.match(a.$("#extrude-error")!.textContent!, /^Extrude \d+ can't be made: .*only touch along a line, from \[60, 20, (27|30)\] to \[60, 20, (27|30)\]/);
  assert.equal(op(a), "cut");
  await a.close();
});

test("the choice is kept for ever after: made longer than the body, or turned out of it, it stays the Cut it was", async () => {
  const a = await app(drilled());
  await press(a, "#extrude");
  await type(a, "-10");
  await press(a, "#extrude-ok");
  const id = a.doc().timeline.features.at(-1)!.id;
  await a.close();
  const longer = setExtrudeDistance(a.doc(), 50, id);
  assert.equal((longer.timeline.features.at(-1)!.intent.parameters as { operation?: string }).operation, "cut");
  const got = await volumes(longer);
  assert.ok(got.length === 1 && Math.abs(got[0] - (BOX - 30 * HOLE)) < 0.1, `${got}`);
});

test("with a face selected, E takes the circle drawn on it, not the face; with none drawn, the face", async () => {
  const top = { kind: "face", id: TOP.plane } as never;
  const a = await app(drilled());
  a.selection.set([top]);
  await a.settle();
  await press(a, "#extrude");
  assert.equal(a.$("#extrude-panel")!.dataset.chosen, a.doc().sketches[0].id);
  await type(a, "-10");
  assert.equal(op(a), "cut");
  // Used, its eye is out: the next E on the face takes the face.
  await press(a, "#extrude-ok");
  a.selection.set([top]);
  await a.settle();
  await press(a, "#extrude");
  assert.match(a.$("#extrude-panel")!.dataset.chosen!, /^face:/);
  await a.close();
});

test("a kernel call failing anywhere between typing and OK never makes a plug: a hole, or nothing with why", async () => {
  let failures = 0;
  for (let n = 1; ; n++) {
    const a = await app(drilled());
    await press(a, "#extrude");
    a.failCall(n);
    await type(a, "-10");
    await press(a, "#extrude-ok");
    const hit = a.calls().failed;
    a.failCall(0);
    if (a.doc().timeline.features.length === 2) assert.notEqual(a.$("#extrude-error")!.textContent, "", `call ${n}: nothing made, and why`);
    else assert.equal(saved(a).operation, "cut", `call ${n} failed`);
    await a.close();
    if (hit === null) break;
    failures++;
  }
  assert.ok(failures >= 5, `${failures} calls failed in turn`);
});

test("with Combine hidden nothing is chosen: an extrude is a new body, as ever", async () => {
  setCombineShown(false);
  try {
    const a = await app(drilled());
    await press(a, "#extrude");
    await type(a, "-10");
    assert.equal(a.$("#extrude-operation"), null);
    await press(a, "#extrude-ok");
    await are(a, [10 * HOLE, BOX]);
    await a.close();
  } finally {
    setCombineShown(true);
  }
});
