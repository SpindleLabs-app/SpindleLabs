// SliceLab as it opens: a small plate's time and plastic worked out by themselves, a big one's behind a button, an empty
// plate's one way on, the printer's plate under bodies too big for it, and the bodies picked out in the view. The real app
// in Chromium: apps/fission/e2e/slice-opens.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { createHistory, RepresentationRegistry, type LeftOut, type WorkspaceContext } from "@fission/core";
import { mountSlicePage } from "../src/index.ts";
import { PLATE_OVERLAY, plateEdges } from "../src/page.ts";
import { DESIGN_CHANGED_WORDS, EMPTY_NEXT, EMPTY_WORDS } from "../src/print-panel.ts";
import { BIG_WORDS, REFUSED_WORDS, SLICE_WORDS, WORKING_WORDS } from "../src/result-card.ts";
import { plateSize, SMALL_BOX_MM3, SMALL_TRIANGLES, SMALL_WORK, smallPlate } from "../src/small-plate.ts";
import { cardOf } from "./card.ts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Waits for something to come true, however loaded the machine is; 5 s at most. */
async function until(is: () => boolean, what: string) {
  for (let ms = 0; !is(); ms += 5) {
    assert.ok(ms < 5000, `never came: ${what}`);
    await wait(5);
  }
}
type Point = [number, number, number];

/** A binary STL of these triangles. */
function stl(tris: Point[][]): Uint8Array {
  const bytes = new Uint8Array(84 + 50 * tris.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(80, tris.length, true);
  tris.forEach((t, n) => t.forEach((c, i) => c.forEach((v, k) => view.setFloat32(84 + n * 50 + 12 + i * 12 + k * 4, v, true))));
  return bytes;
}

/** `n` triangles filling the box from `lo` to `hi`. */
const filling = (n: number, lo: Point, hi: Point): Point[][] => Array.from({ length: n }, () => [lo, [hi[0], lo[1], lo[2]], hi]);

test("small-plate by hand: the size read from the files, and each of the three limits at its edge", () => {
  // Two files: 3 triangles over (0,0,0)..(10,20,5) and 1 over (30,0,1)..(40,5,8): together 40 x 20 x 8 = 6400 mm³.
  assert.deepEqual(plateSize([stl(filling(3, [0, 0, 0], [10, 20, 5])), stl(filling(1, [30, 0, 1], [40, 5, 8]))]), { triangles: 4, height: 8, box: 6400 });
  assert.deepEqual(plateSize([]), { triangles: 0, height: 0, box: 0 });
  // A file cut short: its header says 3 triangles, and one is there.
  assert.equal(plateSize([stl(filling(3, [0, 0, 0], [1, 1, 1])).slice(0, 84 + 50)]).triangles, 1);
  const usual = { layerHeight: 0.2, infill: 15 };
  // Triangles alone: one layer.
  assert.equal(smallPlate({ triangles: SMALL_TRIANGLES, height: 0.2, box: 1 }, usual), true);
  assert.equal(smallPlate({ triangles: SMALL_TRIANGLES + 1, height: 0.2, box: 1 }, usual), false);
  // Triangles times layers: 450 triangles x 100 layers (20 mm at 0.2) is 45,000, the most; 0.12 mm layers make it 167.
  assert.equal(SMALL_WORK, 450 * 100);
  assert.equal(smallPlate({ triangles: 450, height: 20, box: 1 }, usual), true);
  assert.equal(smallPlate({ triangles: 451, height: 20, box: 1 }, usual), false);
  assert.equal(smallPlate({ triangles: 450, height: 20, box: 1 }, { layerHeight: 0.12, infill: 15 }), false, "finer layers are more work");
  // The room it takes: a litre as SliceLab starts; half the layer height or twice the infill halves it; less infill than
  // the usual gives no more (the walls and the solid layers are still there).
  const room = (box: number, layerHeight: number, infill: number) => smallPlate({ triangles: 12, height: 100, box }, { layerHeight, infill });
  assert.deepEqual([room(SMALL_BOX_MM3, 0.2, 15), room(SMALL_BOX_MM3 * 1.001, 0.2, 15)], [true, false]);
  assert.deepEqual([room(SMALL_BOX_MM3 / 2, 0.1, 15), room(SMALL_BOX_MM3 * 0.501, 0.1, 15)], [true, false]);
  assert.deepEqual([room(SMALL_BOX_MM3 / 2, 0.2, 30), room(SMALL_BOX_MM3 * 0.501, 0.2, 30)], [true, false]);
  assert.deepEqual([room(SMALL_BOX_MM3, 0.2, 0), room(SMALL_BOX_MM3 * 1.001, 0.2, 0)], [true, false]);
  for (const bad of [Number.NaN, Infinity]) assert.equal(smallPlate({ triangles: 12, height: bad, box: 1 }, usual), false, `a height of ${bad}`);
});

test("plateEdges by hand: four edges round the plate, and twelve of the whole box for bodies too tall", () => {
  const flat = plateEdges([0, 0, 0], [256, 251, 250], false);
  assert.deepEqual(flat.map((e) => [e.from, e.to]), [[[0, 0, 0], [256, 0, 0]], [[256, 0, 0], [256, 251, 0]], [[256, 251, 0], [0, 251, 0]], [[0, 251, 0], [0, 0, 0]]]);
  assert.ok(flat.every((e) => e.severity === "error"));
  const tall = plateEdges([0, 0, 0], [256, 251, 250], true);
  assert.equal(tall.length, 12);
  // 4 x 256 + 4 x 251 + 4 x 250 mm of edges.
  const long = tall.reduce((sum, e) => sum + Math.hypot(...e.from.map((v, k) => v - (e.to as Point)[k])), 0);
  assert.equal(long, 4 * (256 + 251 + 250));
});

interface Body { label: string; lo: Point; hi: Point; triangles?: number }

/** The page over stand-in bodies; the engine answers after `engine.ms`, or refuses with `engine.refuse`. */
function open(bodies: Body[], leftOut: LeftOut = { failed: [], hidden: [] }) {
  const window = new Window();
  const doc = window.document as unknown as Document;
  const slot = (id = "") => Object.assign(doc.body.appendChild(doc.createElement("div")), { id });
  const registry = new RepresentationRegistry();
  const list = { now: bodies };
  const design = { step: 0 };
  const project = { name: "Part", workspaces: { design } as { design: object } };
  const history = createHistory({ capture: () => JSON.stringify(project), restore: () => {} });
  const body = (o: unknown) => list.now[Number((o as { id: string }).id)];
  registry.registerLister("design", () => list.now.map((b, i) => ({ type: "fake.body", id: String(i), label: b.label })));
  registry.registerLeftOut("design", () => leftOut);
  registry.registerProducer("fake.body", "mesh", (o) => ({ kind: "mesh", positions: [...body(o).lo, body(o).hi[0], ...body(o).lo.slice(1), ...body(o).hi], indices: [0, 1, 2] }));
  registry.registerProducer("fake.body", "data", (o) => ({ kind: "data", values: { format: "stl", bytes: stl(filling(body(o).triangles ?? 12, body(o).lo, body(o).hi)) } }));
  const engine = { ms: 0, refuse: "", calls: [] as unknown[][], stops: 0, waiting: new Set<(e: Error) => void>() };
  const kernel = {
    call: (...a: unknown[]) => {
      engine.calls.push(a);
      return new Promise((resolve, reject) => {
        const fail = (e: Error) => (engine.waiting.delete(fail), reject(e));
        engine.waiting.add(fail);
        setTimeout(() => {
          if (!engine.waiting.delete(fail)) return;
          if (engine.refuse) reject(new Error(engine.refuse));
          else resolve({ layers: 100, filamentMm: 2730, filamentG: 8.1, printTimeS: 840, unprintedVolume: 0, package: new Uint8Array(0), gcode: "G1 X1" });
        }, engine.ms);
      });
    },
    stopSlicing: () => (engine.stops++, [...engine.waiting].forEach((f) => f(new Error("Slicing stopped."))), true),
  };
  const overlays = new Map<string, { label: string; places: unknown[] }>();
  const lit: unknown[] = [];
  const viewport = {
    element: slot("viewport"), onPick: null as null | ((p: { face: number | null }) => void), showBody: () => null, fit: () => null,
    showSelection: (h: unknown) => void lit.push(h), setOverlay: (o: { id: string; label: string; places: unknown[] }) => void overlays.set(o.id, o), clearOverlay: (id: string) => void overlays.delete(id),
  };
  const ctx = { project, history, toolbar: slot(), browser: slot("browser"), properties: slot("properties"), representations: registry, kernel, viewport } as unknown as WorkspaceContext;
  const page = mountSlicePage(ctx);
  const landed = () => until(() => cardOf(ctx.properties).state !== "working", "the slice's end");
  const $ = <T extends HTMLElement = HTMLElement>(sel: string) => doc.querySelector(sel) as unknown as T;
  return {
    page, engine, overlays, lit, viewport, $, doc, window, list, landed,
    card: () => cardOf(ctx.properties),
    edit: () => {
      project.workspaces.design = { step: ++design.step };
      history.record("Edit");
    },
    pick: (id: string, index: number) => {
      const s = $<HTMLSelectElement>(`#slice-page-${id}`);
      s.value = String(index);
      s.dispatchEvent(new window.Event("change") as unknown as Event);
    },
  };
}
const SMALL: Body = { label: "Body 1", lo: [0, 0, 0], hi: [40, 30, 20] };
/** 300 mm³ of box and few layers, but more triangles than are sliced unasked. */
const FINE: Body = { label: "Ball", lo: [0, 0, 0], hi: [10, 10, 3], triangles: SMALL_TRIANGLES + 1 };

test("a small plate is sliced once by itself as the page opens; a design with nothing changed is not sliced again on coming back", async () => {
  const t = open([SMALL]);
  assert.deepEqual([t.card().state, t.card().main, t.card().offers], ["working", WORKING_WORDS, null], "never a button to press for something that is coming by itself");
  await t.page.ready;
  await t.landed();
  assert.equal(t.engine.calls.length, 1);
  assert.deepEqual([t.card().main, t.card().layers, t.card().offers], ["14 min 8.1 g of PLA", 100, null]);
  t.page.sleep!();
  t.page.wake!();
  await wait(20);
  assert.equal(t.engine.calls.length, 1);
  assert.equal(t.card().layers, 100);
  t.page.unmount();
});

test("a plate over the limit waits for the button, whatever settings are changed; once pressed, a change is followed, until the design changes", async () => {
  const t = open([FINE]);
  await t.page.ready;
  await t.landed();
  assert.deepEqual([t.card().state, t.card().main, t.card().said, t.card().offers], ["none", null, BIG_WORDS, SLICE_WORDS]);
  t.pick("walls", 3);
  await wait(500); // past the pause after a change (400 ms)
  assert.equal(t.engine.calls.length, 0, "the engine was never asked");
  assert.equal(t.card().offers, SLICE_WORDS);
  t.$("#slice-page-slice").focus();
  t.$("#slice-page-slice").click();
  await t.landed();
  assert.equal(t.engine.calls.length, 1);
  assert.equal(t.doc.activeElement?.id, "slice-page-live", "the keyboard is on the numbers the button brought, not lost with it");
  assert.deepEqual([t.card().layers, t.card().offers], [100, null]);
  t.pick("walls", 2);
  await t.landed();
  assert.equal(t.engine.calls.length, 2, "asked for once: the person wants its numbers");
  t.edit();
  t.list.now = [{ ...FINE, hi: [10, 10, 4] }];
  await until(() => t.card().offers !== null, "the button");
  await wait(20);
  assert.equal(t.engine.calls.length, 2, "another design: it waits for a press again");
  assert.deepEqual([t.card().state, t.card().offers], ["none", SLICE_WORDS]);
  t.page.unmount();
});

test("going to DesignLab drops the slice that began by itself at once: the engine is let go in the same breath, and nothing is shown for it afterwards", async () => {
  const t = open([SMALL]);
  t.engine.ms = 60;
  await t.page.ready;
  await wait(10);
  assert.deepEqual([t.engine.calls.length, t.engine.waiting.size, t.engine.stops], [1, 1, 0], "with the engine");
  t.page.sleep!();
  assert.deepEqual([t.engine.waiting.size, t.engine.stops], [0, 1], "let go before sleep returned");
  assert.deepEqual([t.card().state, t.card().offers], ["none", SLICE_WORDS]);
  await wait(600);
  assert.deepEqual([t.engine.calls.length, t.card().layers, t.card().said], [1, null, ""]);
  // A page left before its plate was read never asks at all, and works it out on coming back.
  t.page.wake!();
  t.page.sleep!();
  await wait(100);
  assert.equal(t.engine.calls.length, 1);
  t.page.wake!();
  await until(() => t.card().state === "result", "the result on coming back");
  assert.equal(t.engine.calls.length, 2);
  t.page.unmount();
});

test("Preview pressed while the slice of the opening is under way waits for that one, and does not ask the engine for the same file twice", async () => {
  const t = open([SMALL]);
  t.engine.ms = 40;
  await t.page.ready;
  await wait(5);
  t.$("#slice-page-preview").click();
  await wait(60);
  assert.equal(t.engine.calls.filter((c) => c[0] === "print_file_stl").length, 1);
  t.page.sleep!();
  t.page.unmount();
});

test("a refusal is on the card in the engine's words; one that supports would mend has the button that turns them on", async () => {
  const t = open([SMALL]);
  t.engine.refuse = "the part starts in mid-air at z = 12 mm, around (50, 10), with nothing under it";
  await t.page.ready;
  await t.landed();
  const said = t.card().said;
  assert.deepEqual([t.card().state, t.card().main], ["refused", REFUSED_WORDS]);
  assert.doesNotMatch(said, /below/, "the reason itself, not where to look for it");
  assert.equal(t.$("#slice-page-download").classList.contains("lab-panel-main"), false, "Save isn't lit up for a part that can't be printed");
  assert.match(said, /^Part of the model hangs in the air 12 mm above the plate, .*Turn Supports on/);
  const flip = t.$("#slice-page-supports-flip");
  assert.deepEqual([flip.textContent, flip.hidden], ["Turn supports on", false]);
  t.engine.refuse = "";
  flip.click();
  await t.landed();
  assert.equal(t.engine.calls.at(-1)![5], "normal");
  assert.equal(t.card().state, "result");
  assert.equal(t.$("#slice-page-download").classList.contains("lab-panel-main"), true, "and is again once it can");
  // A refusal that supports would not mend has no such button.
  t.engine.refuse = "the part is too tall";
  t.pick("supports", 0);
  await t.landed();
  assert.equal(t.card().state, "refused");
  assert.equal(t.$("#slice-page-supports-hint").hidden, true);
  t.page.unmount();
});

test("an empty plate: one state everywhere, its reason with it, no list, no settings and no buttons; its button goes to DesignLab", async () => {
  const t = open([], { failed: [], hidden: ["Body 1"] });
  await t.page.ready;
  assert.equal(t.$("#browser").children.length, 0, "no card with nothing in it");
  const shown = [...t.$(".slice-page-print").children].filter((e) => !(e as HTMLElement).hidden && !(e as HTMLElement).classList.contains("slice-page-words"));
  const why = "Body 1 is hidden in Design, so it is not on the plate.";
  assert.deepEqual(shown.map((e) => e.textContent), ["Print", `${EMPTY_WORDS}${why}Go to DesignLab`]);
  // Over the view, for a phone, whose panel is out of sight.
  assert.equal(t.$("#viewport .slice-empty").hidden, false);
  assert.equal(t.$("#viewport .slice-empty").textContent, `${EMPTY_WORDS}${why}Go to DesignLab`);
  assert.equal(t.engine.calls.length, 0);
  for (const id of ["#slice-page-to-design", "#slice-empty-to-design"]) {
    t.window.location.hash = "#slice";
    t.$(id).click();
    assert.equal(t.window.location.hash, "#design", id);
  }
  // A body made: the page as it always is, sliced by itself.
  t.list.now = [SMALL];
  t.edit();
  await until(() => t.card().state === "result", "the body's result");
  assert.equal(t.$("#viewport .slice-empty").hidden, true);
  assert.equal(t.$("#slice-page-empty").hidden, true);
  assert.equal(t.$("#browser li").textContent, "Body 1");
  assert.equal(t.card().layers, 100);
  // And taken away again.
  t.list.now = [];
  t.edit();
  await until(() => !t.$("#slice-page-empty").hidden, "the empty plate");
  assert.equal(t.$("#browser").children.length, 0);
  t.page.unmount();
  assert.equal(t.$("#viewport").children.length, 0);
});

test("nothing to print with no reason to give says what to do instead", async () => {
  const t = open([]);
  await t.page.ready;
  assert.equal(t.$("#slice-page-empty p").textContent, EMPTY_NEXT);
  t.page.unmount();
});

test("bodies too big for the P1S: its plate drawn in the view, the engine asked for the reason however fine they are; gone for another printer, and while the page is away", async () => {
  const t = open([{ ...FINE, hi: [300, 100, 3] }]);
  t.engine.refuse = "the part is too big for the plate";
  await t.page.ready;
  await t.landed();
  assert.equal(t.engine.calls.length, 1, "the engine refuses it at once, so it is asked whatever its size");
  assert.equal(t.card().state, "refused");
  assert.equal(t.overlays.get(PLATE_OVERLAY)?.places.length, 4, "the plate alone: nothing is too tall");
  assert.equal(t.overlays.get(PLATE_OVERLAY)?.label, "What the P1S can print");
  t.pick("format", 1); // another printer
  assert.equal(t.overlays.size, 0);
  t.pick("format", 0);
  assert.equal(t.overlays.size, 1);
  t.page.sleep!();
  assert.equal(t.overlays.size, 0, "never over DesignLab");
  t.page.wake!();
  await wait(20);
  assert.equal(t.overlays.size, 1);
  t.page.unmount();
  assert.equal(t.overlays.size, 0);
  const tall = open([{ label: "Post", lo: [0, 0, 0], hi: [60, 60, 300] }]);
  await tall.page.ready;
  assert.equal(tall.overlays.get(PLATE_OVERLAY)?.places.length, 12, "taller than the printer reaches: the whole box");
  tall.page.unmount();
});

test("several bodies are rows to press: one lights its body, a pick in the view lights its row, and nothing stays lit in another workspace; one body is no button", async () => {
  const t = open([SMALL, { ...SMALL, label: "Body 2", lo: [50, 0, 0], hi: [60, 10, 10] }]);
  await t.page.ready;
  const rows = () => [...t.doc.querySelectorAll(".slice-page-bodies button")] as unknown as HTMLButtonElement[];
  const on = () => rows().map((r) => r.getAttribute("aria-pressed"));
  assert.deepEqual(rows().map((r) => r.textContent), ["Body 1", "Body 2"]);
  assert.deepEqual(on(), ["false", "false"]);
  rows()[1].click();
  assert.deepEqual(on(), ["false", "true"]);
  assert.deepEqual((t.lit.at(-1) as { faces: number[] }).faces, [1]);
  t.viewport.onPick!({ face: 0 });
  assert.deepEqual(on(), ["true", "false"]);
  t.viewport.onPick!({ face: null }); // a press beside the bodies
  assert.deepEqual(on(), ["false", "false"]);
  assert.deepEqual((t.lit.at(-1) as { faces: number[] }).faces, []);
  rows()[0].click();
  t.page.sleep!();
  assert.equal(t.viewport.onPick, null, "DesignLab's own picking is not taken");
  assert.deepEqual((t.lit.at(-1) as { faces: number[] }).faces, []);
  t.page.wake!();
  await wait(20);
  assert.deepEqual(on(), ["false", "false"]);
  t.list.now = [SMALL];
  t.edit();
  await until(() => rows().length === 0, "one body's list");
  assert.equal(t.$(".slice-page-bodies li").textContent, "Body 1");
  assert.equal(t.viewport.onPick, null);
  t.page.unmount();
});

test("while a design that may have changed is read, the last result is off the card, and its words say why once it is known to have", async () => {
  const t = open([SMALL]);
  await t.page.ready;
  await t.landed();
  assert.equal(t.card().layers, 100);
  t.engine.ms = 200;
  t.list.now = [{ ...SMALL, hi: [40, 30, 25] }];
  t.edit();
  await wait(1);
  assert.deepEqual([t.card().main, t.card().layers, t.card().cost], [WORKING_WORDS, null, null], "at the edit");
  await until(() => t.engine.calls.length === 2, "the new design's slice");
  assert.deepEqual([t.card().state, t.card().said], ["working", DESIGN_CHANGED_WORDS]);
  // An edit that leaves the plate as it was (a sketch, a name) gives the result straight back.
  await t.landed();
  const calls = t.engine.calls.length;
  t.edit();
  await wait(1);
  assert.equal(t.card().layers, null);
  await t.landed();
  assert.equal(t.card().layers, 100);
  assert.equal(t.engine.calls.length, calls);
  t.page.unmount();
});
