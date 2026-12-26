// Extrude's ends At a face and Through this wall, in the real Design app on the real kernel: chosen, a face clicked,
// the preview's volume before OK, what OK saves, and the design built afresh after the face or the wall has moved. Every
// volume is by hand beside it; the seeded one at the end checks stacks of plates against plain arithmetic on heights.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addFaceSketch, addSketch, changePreset, drawCircle, drawnFrame, drawRectangle, facePlane, insertMove, insertPreset, NO_MOVE, partDocument, setCombineShown, type DesignDocument } from "@fission/design";
import { EDIT_TYPING_MS } from "../../../workspaces/design/src/edit-preview.ts";
import { extrudeSketch, setExtrudeEnd } from "../../../workspaces/design/src/extrude.ts";
import { fresh, offers, reopen, type, type App } from "./several-hunt-a-lib.ts";
import { app, pickEnd } from "./design-app.ts";
setCombineShown(true);

const ROD = Math.PI * 25; // radius 5
const op = (a: App) => (a.$("#extrude-operation input:checked") as HTMLInputElement).value;
const text = (a: App, sel: string) => (a.$(sel) as HTMLElement).textContent!;
const hidden = (a: App, sel: string) => (a.$(sel) as HTMLElement).hidden;
const press = async (a: App, sel: string) => {
  (a.$(sel) as HTMLElement).click();
  await a.settle();
};
const pickOp = (a: App, o: string) => press(a, `#extrude-operation input[value="${o}"]`);
const face = async (a: App, name: string) => {
  assert.ok(offers(a).some((o) => o.id === name), `${name} is offered among ${offers(a).map((o) => o.id)}`);
  await a.extrudePointer({ kind: "pick", profile: name } as never);
  await a.settle();
};
/** An end chosen in an Ends list, which must offer it. */
const end = async (a: App, list: string, how: string) => {
  assert.ok(pickEnd(a, list, how), `${how} is offered in ${list}`);
  await a.settle();
};
const ends = (a: App, list: string) => a.$(list) as HTMLSelectElement;
const near = (got: number, want: number, what: string) => assert.ok(Math.abs(got - want) <= 2e-6 * Math.max(1, want), `${what}: ${got}, expected ${want}`);
const preview = (a: App, panel = "#extrude-panel") => Number(a.$(panel)!.dataset.previewVolume || NaN);
/** Edit feature's preview, once its wait after a change is over (edit-preview.ts EDIT_TYPING_MS). */
const edited = async (a: App) => {
  await new Promise((r) => setTimeout(r, EDIT_TYPING_MS + 30));
  await a.settle();
  return preview(a, "#feature-edit");
};
const last = (doc: DesignDocument) => doc.timeline.features.at(-1)!;

/** Box 1 60 × 40 × 30 at the origin with a circle of radius 5 at (30, 20) on its top; Box 2 `size` with its low corner at `at`, made before the sketch. */
function pair(size: [number, number, number], at: [number, number, number]): { doc: DesignDocument; other: string } {
  const two = insertPreset(partDocument("box", 60, 40, 30), "box", ...size);
  const moved = insertMove(two.doc, [`body:${two.id}`], { ...NO_MOVE, x: at[0], y: at[1], z: at[2] }).doc;
  const s = addFaceSketch(moved, { plane: facePlane("feature-1", "top"), feature: "feature-1" }, drawnFrame([0, 0, 1], [30, 20, 30]));
  return { doc: drawCircle(s.doc, s.id, [30, 20], 5).doc, other: two.id };
}

test("a post up to a shelf: only faces level with it are offered, the preview reaches it, and it follows the box made taller", async () => {
  // The shelf's underside is at z 50, Box 1's top at 30: the rod is 20 long. Box 1 made 35 tall, 15.
  const { doc, other } = pair([60, 40, 10], [0, 0, 50]);
  const a = await app(doc);
  await press(a, "#extrude");
  await end(a, "#extrude-ends", "to");
  assert.equal(text(a, "#extrude-to-face"), "Now pick the flat face to stop at.");
  assert.equal((a.$("#extrude-ok") as HTMLButtonElement).disabled, true, "OK waits for the face");
  assert.deepEqual([hidden(a, "#extrude-distance"), hidden(a, "#extrude-to-face")], [true, false]);
  // Of the 12 faces, level with the sketch and not in its own plane: Box 1's bottom, Box 2's bottom and top.
  assert.deepEqual(offers(a).map((o) => o.id).sort(), ["face:feature-1/bottom", `face:${other}/bottom`, `face:${other}/top`].sort());
  await face(a, `face:${other}/bottom`);
  assert.equal(text(a, "#extrude-to-face"), "Face of Box 2");
  assert.equal(op(a), "new", "out of its box it is a piece of its own");
  near(preview(a), 20 * ROD, "the preview");
  assert.equal((a.extrudeShown() as { arrow: unknown }).arrow, null, "nothing to drag");
  await press(a, "#extrude-ok");
  const p = last(a.doc()).intent.parameters;
  assert.deepEqual([p.to, p.distance, p.flip], [`face:${other}/bottom`, 20, undefined]);
  assert.match(last(a.doc()).intent.summary, /up to a face of Box 2/);
  assert.deepEqual(reopen(a.doc()), a.doc());
  assert.equal((a.$("#height-row") as HTMLElement).hidden, true, "no distance to type in the Parameters section");
  const rod = `body:${last(a.doc()).id}`;
  near((await fresh(changePreset(a.doc(), "feature-1", "box", 60, 40, 35))).bodies[rod].vol, 15 * ROD, "Box 1 made 35 tall");
  // The same edit made in the app, which rebuilds only what the edit reaches: the post on screen is 15 long too.
  await a.menu("feature-1", "edit");
  await type(a, "35", "#edit-height");
  await press(a, "#feature-edit-ok");
  // The mesh drawn holds the two boxes, 84,000 and 24,000 mm³, and the post, less what its polygon leaves of the circle.
  const drawn = (a.volume() - 108_000) / (15 * ROD);
  assert.ok(drawn > 0.95 && drawn < 1.0001, `made 35 tall in the app: ${drawn} of the post`);
  assert.equal((await fresh(a.doc())).bodies[rod].hi[2], 50);
  await a.close();
});

test("down to a face it goes into its box, so it is a hole by itself, as deep as the face lies", async () => {
  // Box 2 beside Box 1 with its top at z 12: from z 30 down to 12 is 18 deep.
  const { doc, other } = pair([10, 10, 12], [80, 0, 0]);
  const a = await app(doc);
  await press(a, "#extrude");
  await end(a, "#extrude-ends", "to");
  await face(a, `face:${other}/top`);
  assert.equal(op(a), "cut");
  near(preview(a), 18 * ROD, "the preview");
  await press(a, "#extrude-ok");
  const p = last(a.doc()).intent.parameters;
  assert.deepEqual([p.to, p.distance, p.flip, p.operation], [`face:${other}/top`, 18, true, "cut"]);
  near((await fresh(a.doc())).bodies["body:feature-1"].vol, 72_000 - 18 * ROD, "the hole");
  // Undo takes it back whole.
  await a.undo();
  await a.settle();
  near((await fresh(a.doc())).bodies["body:feature-1"].vol, 72_000, "undone");
  await a.close();
});

test("let go it keeps the distance it went; a tilted or curved face is refused and the pick goes on; the face can be picked again", async () => {
  const { doc, other } = pair([60, 40, 10], [0, 0, 50]);
  const a = await app(doc);
  await press(a, "#extrude");
  await end(a, "#extrude-ends", "to");
  // A side of Box 1 is not offered: clicked as a bare face, it is refused in words.
  let refused = 0;
  for (let f = 0; f < 6; f++) {
    await a.extrudePointer({ kind: "pick", profile: null, face: f } as never);
    await a.settle();
    if (/tilted/.test(text(a, "#extrude-error"))) refused++;
    if (text(a, "#extrude-to-face") !== "Now pick the flat face to stop at.") await press(a, "#extrude-to-face");
  }
  assert.equal(refused, 4, "the four sides");
  await face(a, `face:${other}/top`);
  near(preview(a), 30 * ROD, "up to the shelf's top");
  assert.equal(hidden(a, "#extrude-error"), true, "the refusal has gone");
  await press(a, "#extrude-to-face");
  await face(a, `face:${other}/bottom`);
  near(preview(a), 20 * ROD, "picked again");
  await end(a, "#extrude-ends", "distance");
  assert.equal(hidden(a, "#extrude-distance"), false);
  assert.equal((a.$("#extrude-distance") as HTMLInputElement).value, "20");
  near(preview(a), 20 * ROD, "the same distance, typed now");
  await type(a, "7");
  await press(a, "#extrude-ok");
  assert.deepEqual([last(a.doc()).intent.parameters.to, last(a.doc()).intent.parameters.distance], [undefined, 7]);
  await a.close();
});

test("without the Operation row it is there too, and Through this wall isn't", async () => {
  setCombineShown(false);
  try {
    const { doc, other } = pair([60, 40, 10], [0, 0, 50]);
    const a = await app(doc);
    await press(a, "#extrude");
    assert.deepEqual([...ends(a, "#extrude-ends").options].map((o) => o.value), ["distance", "symmetric", "to"]);
    await end(a, "#extrude-ends", "to");
    await face(a, `face:${other}/bottom`);
    await press(a, "#extrude-ok");
    near((await fresh(a.doc())).bodies[`body:${last(a.doc()).id}`].vol, 20 * ROD, "the rod");
    await a.close();
  } finally {
    setCombineShown(true);
  }
});

/** Box 1 60 × 40 × 30 hollowed along x, walls `wall` thick at top and bottom and 5 at the sides, with a circle of radius 5 on its top. */
function duct(wall: number): DesignDocument {
  const s = addSketch(partDocument("box", 60, 40, 30), "YZ");
  const e = extrudeSketch(drawRectangle(s.doc, s.id, [5, wall], [35, 30 - wall]).doc, s.id, 60, false, undefined, { operation: "cut", bodies: ["body:feature-1"] });
  const t = addFaceSketch(setExtrudeEnd(e.doc, "through", e.id), { plane: facePlane("feature-1", "top"), feature: "feature-1" }, drawnFrame([0, 0, 1], [30, 20, 30]));
  return drawCircle(t.doc, t.id, [30, 20], 5).doc;
}
const DUCT = 72_000 - 60 * 30 * 24; // walls 3: the hole is 30 × 24

test("a hole through one wall of a duct leaves the wall behind; a distance chosen lets it go; Edit feature swaps it for Through everything", async () => {
  const a = await app(duct(3));
  await press(a, "#extrude");
  assert.equal(pickEnd(a, "#extrude-ends", "wall"), false, "not for a separate piece");
  await pickOp(a, "cut");
  await end(a, "#extrude-ends", "wall");
  assert.deepEqual([ends(a, "#extrude-ends").selectedOptions[0].textContent, hidden(a, "#extrude-distance")], ["Through this wall", true]);
  // It starts into the box by itself; the wall is z 27..30, so the red preview is 3 + 1 past it: 4 long.
  near(preview(a), 4 * ROD, "the preview");
  await pickOp(a, "intersect");
  assert.deepEqual([pickEnd(a, "#extrude-ends", "wall"), ends(a, "#extrude-ends").value, hidden(a, "#extrude-distance")], [false, "distance", false], "an Intersect lets it go");
  await pickOp(a, "cut");
  await end(a, "#extrude-ends", "wall");
  await press(a, "#extrude-ok");
  const id = last(a.doc()).id;
  assert.equal(last(a.doc()).intent.parameters.wall, true);
  near((await fresh(a.doc())).bodies["body:feature-1"].vol, DUCT - 3 * ROD, "one wall");
  await a.menu(id, "edit");
  assert.equal(ends(a, "#edit-ends").value, "wall");
  await end(a, "#edit-ends", "through");
  near(await edited(a), 31 * ROD, "through all: 30 and 1 past it");
  await press(a, "#feature-edit-ok");
  near((await fresh(a.doc())).bodies["body:feature-1"].vol, DUCT - 6 * ROD, "both walls");
  assert.deepEqual([last(a.doc()).intent.parameters.wall, last(a.doc()).intent.parameters.through], [undefined, true]);
  await a.close();
});

test("Edit feature gives an old extrude a face to go up to, turning it round when the face is behind; and lets it go", async () => {
  const { doc: base, other } = pair([60, 40, 10], [0, 0, 50]);
  const s = base.timeline.features.at(-1)!.id;
  // Drawn 5 down, out of sight inside Box 1: a separate piece. The shelf's underside is the other way, 20 up.
  const e = extrudeSketch(base, s, 5, true);
  const a = await app(e.doc);
  await a.menu(e.id, "edit");
  await end(a, "#edit-ends", "to");
  assert.equal(text(a, "#edit-to-face"), "Now pick the flat face to stop at.");
  assert.equal((a.$("#feature-edit-ok") as HTMLButtonElement).disabled, true);
  await face(a, `face:${other}/bottom`);
  assert.equal(text(a, "#edit-to-face"), "Face of Box 2");
  assert.equal((a.$("#edit-flip") as HTMLInputElement).checked, false, "turned to the side the face is on");
  near(await edited(a), 20 * ROD, "the preview");
  await press(a, "#feature-edit-ok");
  near((await fresh(a.doc())).bodies[`body:${e.id}`].vol, 20 * ROD, "saved");
  assert.equal(last(a.doc()).intent.parameters.to, `face:${other}/bottom`);
  // Let go: the distance it had, 5, now upwards.
  await a.menu(e.id, "edit");
  assert.equal(ends(a, "#edit-ends").value, "to");
  await end(a, "#edit-ends", "distance");
  near(await edited(a), 5 * ROD, "let go");
  await press(a, "#feature-edit-ok");
  assert.equal(last(a.doc()).intent.parameters.to, undefined);
  near((await fresh(a.doc())).bodies[`body:${e.id}`].vol, 5 * ROD, "5 again");
  await a.close();
});

test("Cancel in Edit feature while a face is being picked changes nothing and gives the view back", async () => {
  const { doc: base, other } = pair([60, 40, 10], [0, 0, 50]);
  const e = extrudeSketch(base, base.timeline.features.at(-1)!.id, 5, false);
  const a = await app(e.doc);
  await a.menu(e.id, "edit");
  await end(a, "#edit-ends", "to");
  assert.ok(offers(a).some((o) => o.id === `face:${other}/top`));
  assert.ok(!offers(a).some((o) => o.id.startsWith(`face:${e.id}/`)), "not its own faces");
  await press(a, "#feature-edit-cancel");
  assert.deepEqual(a.doc(), e.doc);
  assert.equal(a.extrudeShown(), null);
  await a.close();
});

test("seeded: 60 stacks of plates, a post up to a plate and a cut through one wall match plain arithmetic, before and after an edit", async () => {
  const seed = Number(process.env.FISSION_SEED ?? 20261224);
  let state = seed;
  const r = () => ((state = (state * 48271) % 2147483647) - 1) / 2147483646;
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  for (let n = 0; n < 60; n++) {
    // Plates 40 × 40 one above another from z 2, some touching the last; a 5 × 5 square on XY goes up into them.
    type Plate = { id: string; lo: number; h: number };
    const plates: Plate[] = [];
    let doc: DesignDocument | null = null;
    let z = 2;
    for (let k = int(2, 4); k > 0; k--) {
      const h = int(1, 8);
      const made: { doc: DesignDocument; id: string } = doc === null ? { doc: partDocument("box", 40, 40, h), id: "feature-1" } : insertPreset(doc, "box", 40, 40, h);
      doc = insertMove(made.doc, [`body:${made.id}`], { ...NO_MOVE, z }).doc;
      plates.push({ id: made.id, lo: z, h });
      z += h + (r() < 0.4 ? 0 : int(1, 6));
    }
    const s = addSketch(doc!);
    const drawn = drawRectangle(s.doc, s.id, [10, 10], [15, 15]).doc;
    const to = plates[int(0, plates.length - 1)];
    const top = r() < 0.5;
    const cutting = r() < 0.5;
    const wall = extrudeSketch(drawn, s.id, 1, false, undefined, { operation: "cut", bodies: plates.map((p) => `body:${p.id}`) });
    const post = extrudeSketch(drawn, s.id, 1, false, undefined, cutting ? { operation: "cut", bodies: plates.map((p) => `body:${p.id}`) } : null);
    const cases = [
      { what: "wall", doc: setExtrudeEnd(wall.doc, "wall", wall.id), id: wall.id },
      { what: "to", doc: setExtrudeEnd(post.doc, { to: `face:${to.id}/${top ? "top" : "bottom"}` }, post.id), id: post.id },
    ];
    // Then one plate is made another height, which moves nothing else.
    const k = int(0, plates.length - 1);
    const room = k + 1 < plates.length ? plates[k + 1].lo - plates[k].lo : 12;
    const grown = int(1, room);
    for (const c of cases)
      for (const after of [false, true]) {
        const now = plates.map((p, i) => (after && i === k ? { ...p, h: grown } : p));
        const d = after ? changePreset(c.doc, plates[k].id, "box", 40, 40, grown) : c.doc;
        const t = now.find((p) => p.id === to.id)!;
        // The model: how high the square reaches, then what each plate loses to it.
        let end = top ? t.lo + t.h : t.lo;
        if (c.what === "wall") {
          end = now[0].lo + now[0].h;
          for (const p of now.slice(1)) if (p.lo === end) end = p.lo + p.h;
        }
        const got = await fresh(d);
        const say = `seed ${seed} stack ${n} ${c.what}${after ? " after" : ""}`;
        const cut = c.what === "wall" || cutting;
        // A cut up to the first plate's underside touches it and takes nothing: built, every plate whole.
        for (const p of now) near(got.bodies[`body:${p.id}`].vol, 1600 * p.h - (cut ? 25 * Math.max(0, Math.min(end, p.lo + p.h) - p.lo) : 0), `${say}: ${p.id} (${got.status[c.id]})`);
        if (!cut) near(got.bodies[`body:${c.id}`].vol, 25 * end, `${say}: the post (${got.status[c.id]})`);
      }
  }
});
