// The Slice page (page.ts): the plate's mesh worked out by hand, the words, reading bodies through a registry, and the page
// in a DOM (happy-dom). The real app in Chromium: apps/fission/e2e/slice-page.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHistory, RepresentationRegistry, type WorkspaceContext } from "@fission/core";
import { leftOutWords, mountSlicePage, plateFiles, plateMesh, plateWords, previewWords, printPanel, readPlate, slicePageWorkspace } from "../src/index.ts";
import { PRINT_DEFAULTS, SUPPORT_OPTIONS } from "@fission/print";
import { DESIGN_CHANGED_WORDS, EMPTY_NEXT, EMPTY_WORDS, SAVE_WORDS, UNTESTED_WORDS } from "../src/print-panel.ts";
import { PRINT_LOGGED_WORDS, REFUSED_WORDS, SLICE_WORDS, WORKING_WORDS } from "../src/result-card.ts";
import { cardOf } from "./card.ts";

const { Window } = await import("happy-dom");

/** A history nothing is held in or recorded to. */
const quietHistory = () => createHistory({ capture: () => "", restore: () => {} });

test("hand-worked: one triangle (0,0,0), (1,0,0), (0,1,0) lies flat, so its normal is +z, at all three corners", () => {
  // u = (1,0,0), v = (0,1,0), u × v = (0·0−0·1, 0·0−1·0, 1·1−0·0) = (0,0,1).
  const m = plateMesh([{ label: "Body 1", positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2] }]);
  assert.deepEqual(m.positions, [0, 0, 0, 1, 0, 0, 0, 1, 0]);
  assert.deepEqual(m.normals, [0, 0, 1, 0, 0, 1, 0, 0, 1]);
  assert.deepEqual(m.indices, [0, 1, 2]);
  assert.deepEqual(m.triangle_faces, [0]);
});

test("the winding sets the normal's side (the same triangle reversed faces −z), a degenerate triangle falls back to +z, and a NaN corner is left out", () => {
  const rev = plateMesh([{ label: "b", positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 2, 1] }]);
  assert.deepEqual(rev.normals.slice(0, 3), [0, 0, -1]);
  const flat = plateMesh([{ label: "b", positions: [0, 0, 0, 1, 0, 0, 2, 0, 0], indices: [0, 1, 2] }]); // all on a line: no area
  assert.deepEqual(flat.normals.slice(0, 3), [0, 0, 1]);
  const bad = plateMesh([{ label: "b", positions: [0, 0, 0, 1, 0, 0, Number.NaN, 1, 0], indices: [0, 1, 2] }]);
  assert.deepEqual(bad.positions, []);
});

test("two bodies are one mesh with their own triangles, indices counting on; each body is a face of its own, so a pick says which", () => {
  const tri = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2] };
  const m = plateMesh([{ label: "a", ...tri }, { label: "b", ...tri }]);
  assert.equal(m.positions.length, 18);
  assert.deepEqual(m.indices, [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(m.triangle_faces, [0, 1]);
  // A body of two triangles is one face, and a triangle left out for a NaN corner takes no place.
  const two = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0, Number.NaN, 0, 0], indices: [0, 1, 2, 0, 1, 3, 0, 2, 1] };
  assert.deepEqual(plateMesh([{ label: "a", ...two }, { label: "b", ...tri }]).triangle_faces, [0, 0, 1]);
});

test("the words: none, one, several, and bodies that could not be read", () => {
  assert.equal(plateWords(0, 0), "Nothing to print yet: the design has no body shown.");
  assert.equal(plateWords(1, 0), "1 body on the plate.");
  assert.equal(plateWords(3, 0), "3 bodies on the plate.");
  assert.equal(plateWords(2, 1), "2 bodies on the plate. 1 body could not be read.");
  assert.equal(plateWords(0, 2), "Nothing to print yet: the design has no body shown. 2 bodies could not be read.");
});

function fakeRegistry(fail: string[] = []) {
  const r = new RepresentationRegistry();
  r.registerProducer("fake.body", "mesh", (o) => {
    if (fail.includes(o.id)) throw new Error("kernel said no");
    return { kind: "mesh", positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2] };
  });
  return r;
}
const objects = ["a", "b", "c"].map((id) => ({ type: "fake.body", id, label: `Body ${id}` }));

test("readPlate reads every body as a mesh, and counts one that can't be read instead of throwing", async () => {
  const all = await readPlate(fakeRegistry(), objects);
  assert.deepEqual(all.bodies.map((b) => b.label), ["Body a", "Body b", "Body c"]);
  assert.equal(all.failed, 0);
  const some = await readPlate(fakeRegistry(["b"]), objects);
  assert.deepEqual(some.bodies.map((b) => b.label), ["Body a", "Body c"]);
  assert.equal(some.failed, 1);
});

test("the page is a working workspace that takes meshes, and lists the plate in the browser and draws it in the view", async () => {
  assert.equal(slicePageWorkspace.status, "working");
  assert.deepEqual(slicePageWorkspace.representations.accepts, ["mesh", "data"]);
  const window = new Window();
  const doc = window.document as unknown as Document;
  const slot = () => doc.body.appendChild(doc.createElement("div"));
  const shown: number[] = [];
  const registry = fakeRegistry();
  registry.registerLister("design", () => objects);
  const ctx = {
    project: { workspaces: {} },
    history: quietHistory(),
    toolbar: slot(),
    browser: slot(),
    properties: slot(),
    representations: registry,
    kernel: { call: async () => ({}) },
    viewport: { showBody: (m: { indices: number[] }) => shown.push(m.indices.length / 3), fit: () => null },
  } as unknown as WorkspaceContext;
  const mounted = mountSlicePage(ctx);
  await mounted.ready;
  assert.deepEqual([...ctx.browser.querySelectorAll("li")].map((l) => l.textContent), ["Body a", "Body b", "Body c"]);
  assert.equal(ctx.browser.querySelector(".slice-page-words")!.textContent, "3 bodies on the plate.");
  assert.deepEqual(shown, [3]); // three triangles drawn
  // Asleep it draws nothing; waking reads and draws again.
  mounted.sleep!();
  mounted.wake!();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(shown.length, 2);
  mounted.unmount();
  assert.equal(ctx.browser.children.length, 0);
});

// ---- The print panel (print-panel.ts) ----

/** A binary STL of one triangle (80-byte header, count 1, 50 bytes), its corners at height z, so each body's file is told apart. */
function triangle(z: number): Uint8Array {
  const bytes = new Uint8Array(134);
  const view = new DataView(bytes.buffer);
  view.setUint32(80, 1, true);
  [[0, 0, z], [10, 0, z], [0, 10, z]].forEach((c, i) => c.forEach((v, k) => view.setFloat32(96 + i * 12 + k * 4, v, true)));
  return bytes;
}
const stlRegistry = (fail: string[] = []) => {
  const r = new RepresentationRegistry();
  r.registerProducer("fake.body", "data", (o) => {
    if (fail.includes(o.id)) return { kind: "data", values: { format: "obj" } };
    return { kind: "data", values: { format: "stl", bytes: triangle(o.id.charCodeAt(0)) } };
  });
  return r;
};

test("plateFiles reads each body's STL in order, and a body that gives no STL stops the slice in words naming it", async () => {
  const files = await plateFiles(stlRegistry(), objects);
  assert.equal(files.length, 3);
  assert.equal(new DataView(files[0].buffer).getFloat32(96 + 8, true), 97); // "a" is char code 97: its file's first corner is at z 97
  await assert.rejects(plateFiles(stlRegistry(["b"]), objects), /Body b could not be turned into a print file/);
});

test("the preview's words: the slice for the heading, the thin-walls warning apart for its own line (website bug hunt 2026-12-11)", () => {
  const thin = { layers: 155, filamentMm: 11160, filamentG: 33, printTimeS: 3420, unprintedVolume: 1.234, levelNote: "Body 2 floats." };
  const said = previewWords(thin);
  assert.match(said.words, /^155 layers, /);
  assert.match(said.words, /Body 2 floats\.$/);
  assert.doesNotMatch(said.words, /thinner/);
  assert.equal(said.warning, "Some walls can't be printed full yet, so about 1.23 mm³ of the part won't print: walls under about 0.7 mm are left out, and some thicker ones (1 mm, say) keep a narrow gap down the middle. Walls 0.7 mm or 3 mm thick print full, and 1.3 mm all but a hair.");
  // A phone's heading: 3420 s is 57 min, and 33 g.
  assert.equal(said.short, "57 min, 33 g");
  // No warning under 0.005 mm³ (unprintedWords' own line): no key at all.
  assert.deepEqual(Object.keys(previewWords({ ...thin, unprintedVolume: 0.004 })), ["words", "short"]);
  assert.equal(previewWords({ ...thin, unprintedVolume: 0.005 }).warning?.startsWith("Some walls"), true);
});

/** The panel's choice boxes (quality … nozzle), not the presets list that sits above them. */
const choiceSelect = (doc: Document, id: string) => doc.getElementById(`slice-page-${id}`) as unknown as HTMLSelectElement;
const choiceSelects = (doc: Document) => [...doc.querySelectorAll("select")].filter((x) => (x as unknown as HTMLElement).id !== "slice-presets-list") as unknown as HTMLSelectElement[];

function panelIn(kernelCall: (name: string, ...a: unknown[]) => Promise<unknown>, list = objects, extra: Partial<Parameters<typeof printPanel>[1]> = {}) {
  const window = new Window();
  const doc = window.document as unknown as Document;
  const panel = printPanel(doc, { kernel: { call: kernelCall, stopSlicing: () => undefined } as never, registry: stlRegistry(), objects: () => list, storage: null, ...extra });
  doc.body.append(panel.element);
  return { doc, panel };
}

/** The empty plate, all the panel shows: what is missing, what to do, and the way there; no settings, no card, no buttons. */
function saysEmpty(doc: Document) {
  const seen = [...doc.querySelector(".slice-page-print")!.children].filter((e) => !(e as unknown as HTMLElement).hidden);
  assert.deepEqual(seen.map((e) => e.textContent), ["Print", `${EMPTY_WORDS}${EMPTY_NEXT}Go to DesignLab`]);
}

/** Lets the live slice's pause pass and the fake engine answer (a few turns of the page's timers and promises). */
async function settle(doc: Document, ms = 0) {
  const win = doc.defaultView as unknown as { setTimeout: typeof setTimeout };
  for (let i = 0; i < 6; i++) await new Promise((r) => win.setTimeout(r, i === 0 ? ms : 0));
}

test("the panel starts on the beginner's defaults, and picking a choice changes only that choice", () => {
  const { doc, panel } = panelIn(async () => ({}));
  assert.deepEqual(panel.choices(), PRINT_DEFAULTS);
  const selects = choiceSelects(doc);
  assert.equal(selects.length, 8, "quality, walls, infill, supports, filament, file, build plate, nozzle");
  choiceSelect(doc, "walls").value = "3"; // Walls: the options are 1..6, index 3 is 4 walls
  choiceSelect(doc, "walls").dispatchEvent(new (doc.defaultView as unknown as { Event: typeof Event }).Event("change"));
  assert.deepEqual(panel.choices(), { ...PRINT_DEFAULTS, walls: 4 });
});

test("Slice asks the engine for the stacked files with the choices and says what it came to; an empty plate says why and never asks", async () => {
  const calls: unknown[][] = [];
  const { doc, panel } = panelIn(async (...a) => (calls.push(a), { layers: 12, filamentMm: 1000, filamentG: 3, printTimeS: 600, unprintedVolume: 0 }));
  assert.deepEqual([cardOf(doc).state, cardOf(doc).offers], ["none", SLICE_WORDS], "nothing worked out yet: the button that does it");
  await panel.slice();
  // The P1S's file is the default, so Slice slices as that file does (A2-3); plain G-code's slice_stl is tested below.
  assert.equal(calls[0][0], "print_file_stl");
  assert.equal(calls[0][2], PRINT_DEFAULTS.layerHeight);
  assert.equal((calls[0][1] as Uint8Array).length, 3 * 134, "three bodies' files back to back");
  // 600 s is 10 min, 1000 mm is 1.00 m, and 3 g at the default A$25 per kg is 3 / 1000 × 25 = A$0.075, to the cent A$0.08.
  assert.deepEqual(cardOf(doc), { state: "result", main: "10 min 3.0 g of PLA", said: "", layers: 12, metres: "1.00 m", filament: "Bambu PLA Basic", cost: "A$0.08", unprinted: null, leftOut: null, level: "Body 2 starts 1 mm above the lowest body. The lowest point goes on the plate, so it hangs in the air and only prints with supports on: set the bodies on one level to print them together.", supports: "Supports not needed: nothing hangs out more than 45°.", offers: null });
  const empty = panelIn(async (...a) => (calls.push(a), {}), []);
  await empty.panel.slice();
  assert.equal(calls.length, 1, "no body, no engine call");
  saysEmpty(empty.doc);
});

test("supports left out: warned of on the card beside the rest, handed to the preview, and saving is not held up", async () => {
  const leftOutSupports = [{ min: [127.75, 123.35, 2.2], max: [128.25, 132.65, 4.8] }];
  const slice = { layers: 12, filamentMm: 1000, filamentG: 3, printTimeS: 600, unprintedVolume: 0, leftOutSupports, gcode: "G1 X1", package: new Uint8Array(0) };
  const shown: unknown[] = [];
  const saved: unknown[] = [];
  const { doc, panel } = panelIn(async () => slice, objects, { openPreview: (_g, _w, warning, _s, leftOut) => void shown.push([warning, leftOut]), save: async (r) => (saved.push(r), { status: "saved", name: "x.gcode.3mf" }) });
  await panel.slice();
  assert.equal(cardOf(doc).state, "result");
  assert.equal(cardOf(doc).leftOut, "One support was left out because there was nothing for it to stand on. The overhang above it, about 4.8 mm up, may sag. Try turning the part over, or leave more room under it. Preview shows where.");
  await panel.preview();
  assert.deepEqual(shown, [[undefined, leftOutSupports]], "its own line in the preview, not the thin walls' warning");
  await panel.download();
  assert.equal(saved.length, 1);
  assert.notEqual(cardOf(doc).leftOut, null, "still said once the file is saved");
});

test("with a support left out the supports line is quiet: it would say not needed, or recommend what is on", async () => {
  const slice = (more: object) => async () => ({ layers: 12, filamentMm: 1000, filamentG: 3, printTimeS: 600, unprintedVolume: 0, package: new Uint8Array(0), ...more });
  const out = panelIn(slice({ leftOutSupports: [{ min: [1, 1, 1], max: [2, 2, 2] }] }));
  await out.panel.slice();
  assert.equal(cardOf(out.doc).supports, null);
  const none = panelIn(slice({ leftOutSupports: [] }));
  await none.panel.slice();
  assert.match(cardOf(none.doc).supports!, /^Supports not needed/);
});

test("a refusal from the engine is said on the card in its own words, and the buttons work again afterwards", async () => {
  const { doc, panel } = panelIn(async () => {
    throw new Error("the part is too tall");
  });
  await panel.slice();
  const card = cardOf(doc);
  assert.equal(card.state, "refused");
  assert.equal(card.main, REFUSED_WORDS);
  assert.match(card.said, /too tall/, "the reason itself, on the card");
  assert.ok(doc.getElementById("slice-page-status")!.classList.contains("lab-panel-bad"), "in the colour of a thing that can't be done");
  assert.deepEqual([card.layers, card.cost, card.supports, card.offers], [null, null, null, null], "no numbers beside it, and no button that would only be refused again");
  for (const id of ["download", "preview"]) assert.equal((doc.querySelector(`#slice-page-${id}`) as unknown as HTMLButtonElement).disabled, false, id);
});

test("Save print file makes the P1S's file for the plate and nozzle chosen, saves it under the file's name and says so on the card beside what it came to; a cancelled save says it is not saved and keeps the result", async () => {
  const calls: unknown[][] = [];
  const saved: { suggestedName: string; kind: { extension: string }; bytes: Uint8Array }[] = [];
  const pkg = new Uint8Array([1, 2, 3]);
  const { doc, panel } = panelIn(
    async (...a) => (calls.push(a), { layers: 12, filamentMm: 1000, filamentG: 3, printTimeS: 600, unprintedVolume: 0, package: pkg }),
    objects,
    { save: async (r) => (saved.push(r), { status: "saved", name: "chosen.gcode.3mf" }), projectName: () => "Bracket" },
  );
  const selects = choiceSelects(doc);
  choiceSelect(doc, "plate").value = "2"; // Cool Plate
  choiceSelect(doc, "plate").dispatchEvent(new (doc.defaultView as unknown as { Event: typeof Event }).Event("change"));
  assert.deepEqual(panel.file(), { format: "p1s", plate: "cool_plate", nozzle: "standard" });
  await panel.download();
  assert.equal(calls[0][0], "print_file_stl");
  assert.equal(calls[0][6], "cool_plate");
  assert.equal(calls[0][7], "standard");
  assert.equal(saved.length, 1);
  assert.equal(saved[0].kind.extension, ".gcode.3mf");
  assert.deepEqual([...saved[0].bytes], [1, 2, 3]);
  assert.match(saved[0].suggestedName, /^bracket/i);
  assert.equal(cardOf(doc).said, "Saved chosen.gcode.3mf");
  assert.equal(doc.getElementById("slice-page-saved-name")!.textContent, "chosen.gcode.3mf", "the name on its own");
  assert.equal(cardOf(doc).layers, 12);
  const cancelled = panelIn(async () => ({ layers: 5, filamentMm: 1, filamentG: 1, printTimeS: 60, unprintedVolume: 0, package: pkg }), objects, { save: async () => ({ status: "cancelled" }) });
  await cancelled.panel.download();
  assert.equal(cardOf(cancelled.doc).said, "Not saved.");
  assert.equal(cardOf(cancelled.doc).layers, 5);
  assert.equal(cancelled.doc.getElementById("slice-page-status")!.classList.contains("lab-panel-bad"), false, "closing the save box is no failure");
});

test("a second press of Save print file within a burst of the first saves nothing more; a changed choice lets the next press through (clumsy-user hunt)", async () => {
  const saved: unknown[] = [];
  const { doc, panel } = panelIn(
    async () => ({ layers: 5, filamentMm: 1, filamentG: 1, printTimeS: 60, unprintedVolume: 0, package: new Uint8Array([1]) }),
    objects,
    { save: async (r) => (saved.push(r), { status: "saved", name: "x.gcode.3mf" }) },
  );
  await panel.download();
  await panel.download(); // the impatient second press, straight after the first finished
  assert.equal(saved.length, 1, "the repeat does nothing");
  choiceSelect(doc, "walls").value = "1";
  choiceSelect(doc, "walls").dispatchEvent(new (doc.defaultView as unknown as { Event: typeof Event }).Event("change"));
  await panel.download();
  assert.equal(saved.length, 2, "a changed choice asks for something new");
});

test("Save print file: an empty plate never asks the engine or saves, a failed save is said, and a refusal leaves the buttons working", async () => {
  let asked = 0;
  let saves = 0;
  const empty = panelIn(async () => (asked++, {}), [], { save: async () => (saves++, { status: "saved", name: "x" }) });
  await empty.panel.download();
  assert.equal(asked + saves, 0);
  saysEmpty(empty.doc);
  const failing = panelIn(async () => ({ layers: 5, filamentMm: 1, filamentG: 1, printTimeS: 60, unprintedVolume: 0, package: new Uint8Array(1) }), objects, { save: async () => ({ status: "failed", message: "disk full" }) });
  await failing.panel.download();
  assert.match(failing.doc.querySelector(".slice-page-slice-words")!.textContent!, /^Not saved: disk full$/);
  assert.ok(failing.doc.getElementById("slice-page-status")!.classList.contains("lab-panel-bad"));
  const refused = panelIn(async () => {
    throw new Error("the part is too tall");
  }, objects, { save: async () => ({ status: "saved", name: "x" }) });
  await refused.panel.download();
  assert.equal((refused.doc.querySelector("#slice-page-download") as unknown as HTMLButtonElement).disabled, false);
  assert.equal((refused.doc.querySelector("#slice-page-preview") as unknown as HTMLButtonElement).disabled, false);
  assert.equal(refused.doc.querySelector("#slice-page-download")!.textContent, SAVE_WORDS);
  assert.match(cardOf(refused.doc).said, /too tall/);
});

test("Preview slices as the download would and hands the preview its G-code and the slice's words; an empty plate never asks, a refusal is said and the buttons work again", async () => {
  const calls: unknown[][] = [];
  const shown: { gcode: string; words: string; warning?: string }[] = [];
  const result = { layers: 12, filamentMm: 1000, filamentG: 3, printTimeS: 600, unprintedVolume: 0, package: new Uint8Array(0), gcode: "G1 X1 ; plain slice" };
  const { doc, panel } = panelIn(async (...a) => (calls.push(a), result), objects, { openPreview: (gcode, words, warning) => shown.push({ gcode, words, warning }) });
  await panel.preview();
  // The P1S file is asked first (its own G-code is what plays); this stand-in package holds none, so the plain slice's G-code is used.
  assert.deepEqual(calls.map((c) => c[0]), ["print_file_stl", "slice_stl"]);
  assert.equal(shown.length, 1);
  assert.equal(shown[0].gcode, "G1 X1 ; plain slice");
  assert.match(shown[0].words, /^12 layers, /);
  assert.equal(shown[0].warning, undefined, "walls all printable: no warning line");
  // Thin walls: the warning goes to the preview apart from the heading's words.
  const thinShown: { words: string; warning?: string }[] = [];
  const thin = panelIn(async () => ({ ...result, unprintedVolume: 2.5 }), objects, { openPreview: (_g, words, warning) => thinShown.push({ words, warning }) });
  await thin.panel.preview();
  assert.equal(thinShown.length, 1);
  assert.doesNotMatch(thinShown[0].words, /thinner/);
  assert.match(thinShown[0].warning ?? "", /^Some walls can't be printed full yet, so about 2\.50 mm³ of the part won't print/);
  assert.equal((doc.querySelector("#slice-page-preview") as unknown as HTMLButtonElement).disabled, false);
  const empty = panelIn(async () => (calls.push(["never"]), {}), [], { openPreview: () => shown.push({ gcode: "never", words: "" }) });
  const before = calls.length;
  await empty.panel.preview();
  assert.equal(calls.length, before);
  assert.equal(shown.length, 1, "no body, no preview");
  saysEmpty(empty.doc);
  const refused = panelIn(async () => {
    throw new Error("the part is too tall");
  }, objects, { openPreview: () => shown.push({ gcode: "never", words: "" }) });
  await refused.panel.preview();
  assert.equal(shown.length, 1);
  assert.equal((refused.doc.querySelector("#slice-page-preview") as unknown as HTMLButtonElement).disabled, false);
  assert.match(cardOf(refused.doc).said, /too tall/);
});

test("the warm-up loop and Better grip ticks change the choices and are remembered; the defaults are warm-up on, grip off", () => {
  const stored = new Map<string, string>();
  const storage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) };
  const { doc, panel } = panelIn(async () => ({}), objects, { storage });
  assert.equal(panel.choices().warmUp, true);
  assert.equal(panel.choices().betterGrip, false);
  const warm = doc.querySelector("#slice-page-warm-up") as unknown as HTMLInputElement;
  const grip = doc.querySelector("#slice-page-grip") as unknown as HTMLInputElement;
  const Ev = (doc.defaultView as unknown as { Event: typeof Event }).Event;
  warm.checked = false;
  warm.dispatchEvent(new Ev("change"));
  grip.checked = true;
  grip.dispatchEvent(new Ev("change"));
  assert.equal(panel.choices().warmUp, false);
  assert.equal(panel.choices().betterGrip, true);
  assert.equal(stored.get("spindlelabs.slice.warm-up"), "off");
  assert.equal(stored.get("spindlelabs.slice.better-grip"), "on");
  // A page opened again starts from what was remembered.
  const again = panelIn(async () => ({}), objects, { storage });
  assert.equal(again.panel.choices().warmUp, false);
  assert.equal(again.panel.choices().betterGrip, true);
});

test("after a slice the cost line says plastic, money and time, follows the price typed, and keeps the last price that reads; a saved file goes into the print log", async () => {
  const logged: { name: string; settings: string; grams: number; seconds: number }[] = [];
  const result = { layers: 12, filamentMm: 1000, filamentG: 40, printTimeS: 4800, unprintedVolume: 0, package: new Uint8Array(1) };
  const { doc, panel } = panelIn(async () => result, objects, {
    save: async () => ({ status: "saved", name: "x.gcode.3mf" }),
    log: (m) => (logged.push(m), true),
    projectName: () => "Bracket",
  });
  const cost = doc.querySelector(".slice-page-cost") as unknown as HTMLElement;
  assert.equal(cost.hidden, true, "no line before a slice");
  await panel.download();
  assert.equal(cost.hidden, false);
  // 40 g at the default A$25 per kg is 40 / 1000 × 25 = A$1.00; 4800 s is 1 h 20 min.
  assert.equal(cardOf(doc).main, "1 h 20 min 40 g of PLA");
  assert.equal(cost.textContent, "A$1.00 at A$per kg", "the price itself is the box in the line");
  assert.equal((doc.querySelector("#slice-page-price") as unknown as HTMLInputElement).value, "25");
  const price = doc.querySelector("#slice-page-price") as unknown as HTMLInputElement;
  const Ev = (doc.defaultView as unknown as { Event: typeof Event }).Event;
  price.value = "50"; // 40 g at A$50 per kg: A$2.00
  price.dispatchEvent(new Ev("input"));
  assert.match(cost.textContent!, /A\$2\.00/);
  price.value = "abc"; // unreadable: the line keeps the last price
  price.dispatchEvent(new Ev("input"));
  assert.match(cost.textContent!, /A\$2\.00/);
  assert.equal(price.getAttribute("aria-invalid"), "true");
  assert.equal(logged.length, 1);
  assert.equal(logged[0].name, "Bracket");
  assert.equal(logged[0].grams, 40);
  assert.equal(logged[0].seconds, 4800);
  assert.match(doc.querySelector(".slice-page-slice-words")!.textContent!, /Added to your print log\.$/);
  assert.ok(cardOf(doc).said.startsWith("Saved x.gcode.3mf "));
  assert.ok(cardOf(doc).said.endsWith(PRINT_LOGGED_WORDS));
  // A cancelled save is not logged.
  const cancelled = panelIn(async () => result, objects, { save: async () => ({ status: "cancelled" }), log: (m) => (logged.push(m), true) });
  await cancelled.panel.download();
  assert.equal(logged.length, 1);
});

test("File: plain G-code slices without the P1S's file, saves the G-code as text under the .gcode name, and turns the plate and nozzle off; the P1S file turns them on again", async () => {
  const calls: string[] = [];
  const saved: { suggestedName: string; kind: { extension: string }; bytes: Uint8Array }[] = [];
  const { doc, panel } = panelIn(
    async (name) => (calls.push(String(name)), { layers: 12, filamentMm: 1000, filamentG: 3, printTimeS: 600, unprintedVolume: 0, gcode: "G1 X1\n" }),
    objects,
    { save: async (r) => (saved.push(r), { status: "saved", name: "plain.gcode" }), projectName: () => "Bracket" },
  );
  const selects = choiceSelects(doc);
  const Ev = (doc.defaultView as unknown as { Event: typeof Event }).Event;
  const [file, plate, nozzle] = [choiceSelect(doc, "format"), choiceSelect(doc, "plate"), choiceSelect(doc, "nozzle")];
  assert.equal(plate.disabled, false);
  file.value = "1"; // Plain G-code
  file.dispatchEvent(new Ev("change"));
  assert.equal(panel.file().format, "gcode");
  assert.equal(plate.disabled && nozzle.disabled, true, "they matter to the P1S's file only");
  await panel.download();
  assert.deepEqual(calls, ["slice_stl"], "the plain slice, never the P1S file");
  assert.equal(saved[0].kind.extension, ".gcode");
  assert.match(saved[0].suggestedName, /^bracket.*\.gcode$/i);
  assert.equal(new TextDecoder().decode(saved[0].bytes), "G1 X1\n");
  assert.equal(plate.disabled, true, "still off after the slice");
  file.value = "0";
  file.dispatchEvent(new Ev("change"));
  assert.equal(plate.disabled || nozzle.disabled, false);
});

test("the bar shows while it slices, follows the engine's reports forward only, and goes when it is done, even when it fails", async () => {
  let report: ((p: { fraction: number; stage: string; done: number; total: number }) => void) | null = null;
  let stopped = 0;
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  const { doc, panel } = panelIn(
    async () => {
      await held;
      return { layers: 3, filamentMm: 1, filamentG: 1, printTimeS: 60, unprintedVolume: 0 };
    },
    objects,
    { onProgress: (l) => ((report = l as typeof report), () => void stopped++) },
  );
  const bar = doc.querySelector(".slice-page-progress") as unknown as HTMLElement;
  const meter = doc.querySelector(".slice-page-meter") as unknown as HTMLProgressElement;
  const stage = doc.querySelector(".slice-page-stage") as unknown as HTMLElement;
  assert.equal(bar.hidden, true);
  const running = panel.slice();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(bar.hidden, false);
  report!({ fraction: 0.5, stage: "walls", done: 5, total: 10 });
  assert.equal(meter.value, 0.5);
  assert.equal(stage.textContent, "Walls: layer 5 of 10");
  report!({ fraction: 0.2, stage: "walls", done: 2, total: 10 }); // a report that goes back is ignored
  assert.equal(meter.value, 0.5);
  release();
  await running;
  assert.equal(bar.hidden, true);
  assert.equal(stopped, 1, "stopped listening");
  const failing = panelIn(async () => {
    throw new Error("the part is too tall");
  }, objects, { onProgress: () => () => void stopped++ });
  await failing.panel.slice();
  assert.equal((failing.doc.querySelector(".slice-page-progress") as unknown as HTMLElement).hidden, true);
  assert.equal(stopped, 2);
});

test("bug-reports #52: each stage of a slice is said once, never its counts; those change on screen only", async () => {
  let report: ((p: { fraction: number; stage: string; done: number; total: number }) => void) | null = null;
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  const { doc, panel } = panelIn(async () => (await held, { layers: 3, filamentMm: 1, filamentG: 1, printTimeS: 60, unprintedVolume: 0 }), objects, { onProgress: (l) => ((report = l as typeof report), () => {}) });
  const stage = doc.querySelector(".slice-page-stage") as unknown as HTMLElement;
  const said = () => [...doc.querySelectorAll("#said p")].map((p) => p.textContent);
  assert.equal(stage.hasAttribute("role") || stage.hasAttribute("aria-live"), false);
  const running = panel.slice();
  await new Promise((r) => setTimeout(r, 0));
  for (let i = 1; i <= 10; i++) report!({ fraction: i / 20, stage: "walls", done: i, total: 10 });
  assert.equal(stage.textContent, "Walls: layer 10 of 10");
  assert.deepEqual(said(), ["Walls…"]);
  report!({ fraction: 0.6, stage: "infill", done: 1, total: 1 });
  report!({ fraction: 0.7, stage: "paths", done: 3, total: 10 });
  report!({ fraction: 0.8, stage: "paths", done: 4, total: 10 });
  assert.deepEqual(said(), ["Walls…", "Infill and solid layers…", "Putting the paths in order…"]);
  release();
  await running;
});

test("a printer preset picked puts every setting in (the selects, ticks, file, plate and nozzle), and a change afterwards marks it changed", () => {
  const stored = new Map<string, string>();
  const settings = { layerHeight: 0.12, walls: 4, infill: 40, supports: "tree", warmUp: false, betterGrip: true, format: "p1s", plate: "smooth", nozzle: "high-flow" };
  stored.set("spindlelabs.slice.presets", JSON.stringify({ version: 1, presets: [{ id: "p-1", name: "Strong", printer: "bambu-p1s", settings, updatedAt: 1 }] }));
  const storage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) };
  const { doc, panel } = panelIn(async () => ({}), objects, { storage });
  const Ev = (doc.defaultView as unknown as { Event: typeof Event }).Event;
  const list = doc.querySelector("#slice-presets-list") as unknown as HTMLSelectElement;
  assert.ok(list, "the presets bar is on the page");
  list.value = "p-1";
  list.dispatchEvent(new Ev("change"));
  // Supports, the warm-up loop and Better grip are per print (Ben, 2026-11-16): the preset's old three are not put in.
  assert.deepEqual(panel.choices(), { ...PRINT_DEFAULTS, layerHeight: 0.12, walls: 4, infill: 40 });
  assert.deepEqual(panel.file(), { format: "p1s", plate: "smooth", nozzle: "high-flow" });
  const selects = choiceSelects(doc);
  assert.equal(choiceSelect(doc, "walls").selectedOptions[0].textContent, "4", "the Walls box shows 4");
  assert.equal((doc.querySelector("#slice-page-grip") as unknown as HTMLInputElement).checked, false);
  assert.equal((doc.querySelector("#slice-page-warm-up") as unknown as HTMLInputElement).checked, true);
  assert.equal(stored.get("spindlelabs.slice.nozzle"), "high-flow", "remembered as if picked");
  assert.match(doc.querySelector(".slice-page-fits-words")?.textContent ?? "", /High Flow/, "the fits line follows the nozzle");
});

test("a printer preset picked straight after a download lets the next press through: it asks for different settings (found by the merge queue's slice-presets check)", async () => {
  const stored = new Map<string, string>();
  const settings = { layerHeight: 0.12, walls: 4, infill: 40, supports: "off", warmUp: true, betterGrip: false, format: "p1s", plate: "smooth", nozzle: "standard" };
  stored.set("spindlelabs.slice.presets", JSON.stringify({ version: 1, presets: [{ id: "p-1", name: "Strong", printer: "bambu-p1s", settings, updatedAt: 1 }] }));
  const storage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) };
  const saved: unknown[] = [];
  const { doc, panel } = panelIn(
    async () => ({ layers: 5, filamentMm: 1, filamentG: 1, printTimeS: 60, unprintedVolume: 0, package: new Uint8Array([1]) }),
    objects,
    { storage, save: async (r) => (saved.push(r), { status: "saved", name: "x.gcode.3mf" }) },
  );
  await panel.download();
  const list = doc.querySelector("#slice-presets-list") as unknown as HTMLSelectElement;
  list.value = "p-1";
  list.dispatchEvent(new (doc.defaultView as unknown as { Event: typeof Event }).Event("change"));
  await panel.download();
  assert.equal(saved.length, 2);
});

test("Printer fits: the row shows only where the page can save a test piece, says typical sizes until measured, and its button opens the calibration", () => {
  const without = panelIn(async () => ({}));
  assert.equal((without.doc.querySelector(".slice-page-fits") as unknown as HTMLElement).hidden, true);
  const withIt = panelIn(async () => ({}), objects, { testPiece: async () => ({ saved: true, name: "x" }) });
  const row = withIt.doc.querySelector(".slice-page-fits") as unknown as HTMLElement;
  assert.equal(row.hidden, false);
  assert.match(row.textContent!, /typical sizes for the Standard nozzle \(not measured yet\)/);
  (withIt.doc.querySelector("#slice-page-fits-open") as unknown as HTMLButtonElement).click();
  assert.ok(withIt.doc.querySelector("dialog[open], dialog"), "the calibration dialog exists once asked");
});

// SL #761 follow-up: the page says what a failed Design item or a hidden body leaves off the plate, in Slice's own words.
test("leftOutWords names the failed items and the hidden bodies, and says nothing when nothing is left out", () => {
  assert.equal(leftOutWords({ failed: [], hidden: [], unfitted: ["Sketch 1", "Sketch 3"] }), "The holes and pegs tagged with + Fit in Sketch 1 and Sketch 3 print at the size drawn: fitting them to your printer is coming next, so draw them at the size you want printed.");
  assert.equal(leftOutWords({ failed: [], hidden: [], unfitted: [] }), "");
  assert.equal(leftOutWords({ failed: [], hidden: [] }), "");
  assert.equal(leftOutWords({ failed: ["Extrude 2"], hidden: [] }), "Extrude 2 failed in Design, so the print is without what it makes. Fix it in the Design timeline (red, marked failed) to include it.");
  assert.equal(leftOutWords({ failed: ["Extrude 2", "Combine 1"], hidden: [] }), "Extrude 2 and Combine 1 failed in Design, so the print is without what they make. Fix them in the Design timeline (red, marked failed) to include them.");
  assert.equal(leftOutWords({ failed: ["A", "B", "C", "D"], hidden: [] }).slice(0, 25), "A, B and 2 more failed in");
  assert.equal(leftOutWords({ failed: [], hidden: [], old: ["Extrude 2"] }), "Extrude 2 still has its old shape in Design, and so does the print. Fix it in the Design timeline (red, marked failed) to print your latest changes.");
  assert.equal(leftOutWords({ failed: [], hidden: [], old: ["Extrude 2", "Extrude 3"] }), "Extrude 2 and Extrude 3 still have their old shapes in Design, and so does the print. Fix them in the Design timeline (red, marked failed) to print your latest changes.");
  assert.equal(leftOutWords({ failed: [], hidden: [], old: [] }), "");
  assert.equal(leftOutWords({ failed: [], hidden: ["Body 2"] }), "Body 2 is hidden in Design, so it is not on the plate.");
  assert.equal(leftOutWords({ failed: [], hidden: ["Body 1", "Body 3"] }), "Body 1 and Body 3 are hidden in Design, so they are not on the plate.");
  assert.equal(leftOutWords({ failed: ["Extrude 2"], hidden: ["Body 1"] }).endsWith("Body 1 is hidden in Design, so it is not on the plate."), true);
});

// The supports hint after a slice (the dialog's, brought to the page, SP5): recommended or not by the overhang area, with one
// button that flips the Supports choice when it disagrees. Hand working: a floor triangle at z 0 and a triangle at z 20 with
// corners (0,0), (0,10), (10,0): u = (0,10,0), v = (10,0,0), u × v z = 0·0 − 10·10 = −100, so it faces straight down and its
// area is 100 / 2 = 50 mm², over the 5 mm² limit: supports recommended.
function overhangStl(): Uint8Array {
  const bytes = new Uint8Array(84 + 100);
  const view = new DataView(bytes.buffer);
  view.setUint32(80, 2, true);
  const tris = [[[0, 0, 0], [10, 0, 0], [0, 10, 0]], [[0, 0, 20], [0, 10, 20], [10, 0, 20]]];
  tris.forEach((t, n) => t.forEach((c, i) => c.forEach((v, k) => view.setFloat32(84 + n * 50 + 12 + i * 12 + k * 4, v, true))));
  return bytes;
}
const hangingRegistry = () => {
  const r = new RepresentationRegistry();
  r.registerProducer("fake.body", "data", () => ({ kind: "data", values: { format: "stl", bytes: overhangStl() } }));
  return r;
};

test("after a slice the supports hint says whether supports are recommended and its button flips the choice; the old hint goes and the result comes back by itself", async () => {
  const result = { layers: 12, filamentMm: 1000, filamentG: 40, printTimeS: 4800, unprintedVolume: 0 };
  const supportsAsked: unknown[] = [];
  const { doc, panel } = panelIn(async (_n, _stl, _lh, _w, _i, supports) => (supportsAsked.push(supports), result), objects.slice(0, 1), { registry: hangingRegistry(), liveDelayMs: 0 });
  const hint = doc.querySelector(".slice-page-supports-hint") as unknown as HTMLElement;
  const flip = doc.querySelector(".slice-page-supports-flip") as unknown as HTMLButtonElement;
  assert.equal(hint.hidden, true, "no hint before a slice");
  await panel.slice();
  assert.equal(hint.hidden, false);
  assert.match(hint.textContent!, /Supports recommended: part of it hangs out more than 45° with nothing under it\./);
  assert.equal(flip.textContent, "Turn supports on");
  flip.click();
  assert.equal(panel.choices().supports, "normal", "the button turns supports on");
  assert.equal(doc.querySelector(".slice-page-slice-words")!.textContent!, "Supports turned on (Normal).");
  assert.equal(cardOf(doc).main, WORKING_WORDS);
  assert.equal(hint.hidden, true, "the old result's hint goes until the new result");
  assert.equal(choiceSelect(doc, "supports").value, String(SUPPORT_OPTIONS.findIndex((o) => o.value === "normal")), "and the Supports box shows it");
  await settle(doc);
  assert.deepEqual(supportsAsked, ["off", "normal"], "sliced again by itself, with supports on");
  assert.equal(cardOf(doc).layers, 12);
  assert.equal(cardOf(doc).said, "", "the words about the change go with the result it brought");
  assert.equal(hint.hidden, false, "the new result's hint");
  assert.equal(flip.hidden, true, "with supports on the recommendation already agrees, so no button");
});

test("a part with nothing hanging says supports are not needed, and offers to turn them off only when they are on", async () => {
  const result = { layers: 12, filamentMm: 1000, filamentG: 40, printTimeS: 4800, unprintedVolume: 0 };
  const { doc, panel } = panelIn(async () => result, objects.slice(0, 1), { liveDelayMs: 0 });
  const hint = doc.querySelector(".slice-page-supports-hint") as unknown as HTMLElement;
  const flip = doc.querySelector(".slice-page-supports-flip") as unknown as HTMLButtonElement;
  await panel.slice();
  assert.match(hint.textContent!, /Supports not needed: nothing hangs out more than 45°\./);
  assert.equal(flip.hidden, true, "supports are off, so they already agree");
  const select = choiceSelect(doc, "supports");
  select.value = String(SUPPORT_OPTIONS.findIndex((o) => o.value === "normal"));
  select.dispatchEvent(new (doc.defaultView as unknown as { Event: typeof Event }).Event("change"));
  await settle(doc);
  assert.match(hint.textContent!, /Supports not needed/, "the result sliced by itself with supports on");
  assert.equal(flip.hidden, false, "turning them on makes the hint offer to turn them off");
  assert.equal(flip.textContent, "Turn supports off");
});

test("the page says its files are not test-printed yet beside the button that saves one, and keeps the printer's settings in a fold that starts closed (SP5b2a)", () => {
  const { doc } = panelIn(async () => ({}));
  const note = doc.getElementById("slice-page-untested")!;
  assert.equal(note.textContent, UNTESTED_WORDS);
  for (const part of [/^Not test-printed yet/, /your printer's slicer or a G-code viewer/, /check it before printing/]) assert.match(UNTESTED_WORDS, part);
  // Straight above the two buttons, which stay in sight at the foot of the panel; the note is no part of a fold.
  assert.ok(note.nextElementSibling!.contains(doc.getElementById("slice-page-download")));
  assert.ok(note.nextElementSibling!.contains(doc.getElementById("slice-page-preview")));
  assert.ok(note.parentElement!.classList.contains("lab-panel-actions") && note.closest("details") === null);
  assert.equal(doc.querySelectorAll(".slice-page-print .lab-panel-main:not([hidden])").length, 2, "one main button, and the empty plate's in its place");
  const fold = doc.getElementById("slice-page-settings") as unknown as HTMLDetailsElement;
  assert.equal(fold.open, false, "closed unless left open");
  // File, build plate, nozzle, quality, walls and infill are inside the fold; supports, the ticks are per print, outside it.
  const inside = (id: string) => fold.contains(doc.getElementById(id));
  for (const id of ["slice-page-format", "slice-page-plate", "slice-page-nozzle", "slice-page-quality", "slice-page-walls", "slice-page-infill"]) assert.equal(inside(id), true, id);
  for (const id of ["slice-page-supports", "slice-page-warm-up", "slice-page-grip"]) assert.equal(inside(id), false, id);
  // The closed line says the settings in words (hand-worked from the defaults: P1S, textured plate, standard nozzle, 0.2 mm, 2 walls, 15 %).
  assert.equal(doc.querySelector(".slice-page-settings-words")!.textContent, "Bambu Lab P1S · Textured PEI plate · 0.4 mm Standard · 0.2 mm layers · 2 walls · 15 % infill");
});

test("picking walls changes the closed line, and a fold left open is remembered (SP5b2a)", () => {
  const kept = new Map<string, string>();
  const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
  const { doc } = panelIn(async () => ({}), objects, { storage: storage as never });
  const select = choiceSelect(doc, "walls");
  select.value = "3"; // 4 walls
  select.dispatchEvent(new (doc.defaultView as unknown as { Event: typeof Event }).Event("change"));
  assert.match(doc.querySelector(".slice-page-settings-words")!.textContent ?? "", /· 4 walls ·/);
  const fold = doc.getElementById("slice-page-settings") as unknown as HTMLDetailsElement;
  fold.open = true;
  fold.dispatchEvent(new (doc.defaultView as unknown as { Event: typeof Event }).Event("toggle"));
  assert.equal(kept.get("spindlelabs.slice.settings-open"), "open");
  const again = panelIn(async () => ({}), objects, { storage: storage as never });
  assert.equal((again.doc.getElementById("slice-page-settings") as unknown as HTMLDetailsElement).open, true, "a new page opens as left");
});

test("a changed choice or tick clears the last result's words, cost line and hint at once (saying the new result is being worked out), so a result never sits beside choices it no longer matches", async () => {
  const result = { layers: 12, filamentMm: 1000, filamentG: 40, printTimeS: 4800, unprintedVolume: 0 };
  const { doc, panel } = panelIn(async () => result);
  const cost = doc.getElementById("slice-page-cost") as unknown as HTMLElement;
  const change = (el: HTMLElement) => el.dispatchEvent(new (doc.defaultView as unknown as { Event: typeof Event }).Event("change"));
  for (const how of ["walls", "grip"]) {
    await panel.slice();
    assert.equal(cardOf(doc).layers, 12, "a result to clear");
    assert.equal(cost.hidden, false);
    if (how === "walls") {
      const walls = choiceSelect(doc, "walls");
      walls.value = "0";
      change(walls as unknown as HTMLElement);
    } else {
      const grip = doc.getElementById("slice-page-grip") as unknown as HTMLInputElement;
      grip.checked = !grip.checked;
      change(grip as unknown as HTMLElement);
    }
    assert.deepEqual(cardOf(doc), { state: "working", main: WORKING_WORDS, said: "", layers: null, metres: null, filament: null, cost: null, unprinted: null, leftOut: null, level: null, supports: null, offers: null }, `${how}: the old numbers go`);
    assert.equal(cost.hidden, true, `${how}: the cost line goes`);
  }
});

test("a preset picked last time is put back when the page opens, with its settings shown (it once crashed the page: the preset was applied before the rest of the panel existed)", () => {
  const kept = new Map<string, string>([
    ["spindlelabs.slice.presets", JSON.stringify({ version: 1, presets: [{ id: "p1", name: "home P1S", printer: "bambu-p1s", updatedAt: 1, settings: { layerHeight: 0.16, walls: 3, infill: 25, format: "p1s", plate: "smooth", nozzle: "high-flow" } }] })],
    ["spindlelabs.slice.preset", "p1"],
  ]);
  const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) } as unknown as Storage;
  const { doc, panel } = panelIn(async () => ({}), objects, { storage });
  assert.deepEqual(panel.choices(), { ...PRINT_DEFAULTS, layerHeight: 0.16, walls: 3, infill: 25 });
  assert.deepEqual(panel.file(), { format: "p1s", plate: "smooth", nozzle: "high-flow" });
  assert.match(doc.querySelector(".slice-page-settings-words")!.textContent!, /0\.16 mm layers · 3 walls · 25 % infill$/);
});

test("stop() drops a slice under way: nothing is saved, no words appear, and the panel is ready again (the page calls it when another workspace is shown)", async () => {
  let release: (v: unknown) => void = () => undefined;
  const saves: unknown[] = [];
  const { doc, panel } = panelIn(() => new Promise((resolve) => (release = resolve)), objects, { save: async (r) => (saves.push(r), { status: "saved", name: "x.gcode.3mf" }) });
  const button = doc.getElementById("slice-page-download") as unknown as HTMLButtonElement;
  const running = panel.download();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(button.disabled, true, "slicing");
  panel.stop();
  release({ layers: 5, filamentMm: 1, filamentG: 1, printTimeS: 60, unprintedVolume: 0, package: new Uint8Array(1) });
  await running;
  assert.deepEqual(saves, [], "nothing saved");
  assert.equal(doc.getElementById("slice-page-status")!.textContent, "", "no words");
  assert.equal(button.disabled, false, "ready again");
});

test("the filament: Bambu PLA Basic for the P1S's file and Generic PLA for plain G-code until one is picked; a pick holds, is remembered, is sent to the engine and said beside the time", async () => {
  const stored = new Map<string, string>();
  const storage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) };
  const calls: unknown[][] = [];
  const saved: { suggestedName: string }[] = [];
  const answer = { layers: 12, filamentMm: 1000, filamentG: 3, printTimeS: 600, unprintedVolume: 0, package: new Uint8Array([1]), gcode: "G1 X1\n" };
  const { doc, panel } = panelIn(async (...a) => (calls.push(a), answer), objects, { storage, save: async (r) => (saved.push(r), { status: "saved", name: r.suggestedName }) });
  const Ev = (doc.defaultView as unknown as { Event: typeof Event }).Event;
  const set = (id: string, v: string) => {
    choiceSelect(doc, id).value = v;
    choiceSelect(doc, id).dispatchEvent(new Ev("change"));
  };
  // Options: 0 Bambu PLA Basic, 1 Generic PLA. The P1S's file is the default, so the box shows Bambu PLA Basic, and nothing is picked yet.
  assert.equal(choiceSelect(doc, "filament").selectedOptions[0].textContent, "Bambu PLA Basic");
  assert.equal(panel.choices().filament, "auto");
  await panel.download();
  assert.equal(calls[0][0], "print_file_stl");
  assert.equal(calls[0][10], "bambu-pla-basic", "the P1S's file goes with Bambu PLA Basic");
  assert.equal(cardOf(doc).main, "10 min 3.0 g of PLA");
  assert.equal(cardOf(doc).filament, "Bambu PLA Basic");
  assert.doesNotMatch(saved[0].suggestedName, /pla/, "the file's own default is not in its name");
  // The Slice button slices as the P1S file does (A2-3), so it agrees with it: Bambu PLA Basic, not the plain file's Generic PLA.
  await panel.slice();
  assert.equal(calls[1][0], "print_file_stl");
  assert.equal(calls[1][10], "bambu-pla-basic");
  calls.length = 0;
  // Plain G-code follows with Generic PLA: the box moves with the file while none is picked.
  set("format", "1");
  assert.equal(choiceSelect(doc, "filament").selectedOptions[0].textContent, "Generic PLA");
  await panel.download();
  assert.equal(calls[0][0], "slice_stl");
  assert.equal(calls[0][8], "generic-pla");
  assert.equal(cardOf(doc).filament, "Generic PLA");
  await panel.slice();
  assert.equal(calls[1][8], "generic-pla");
  // Picking Bambu PLA Basic for the plain file holds, is remembered, goes to the engine and is in the name.
  set("filament", "0");
  assert.equal(stored.get("spindlelabs.slice.filament"), "bambu-pla-basic");
  await panel.download();
  assert.equal(calls[2][8], "bambu-pla-basic");
  assert.match(saved[2].suggestedName, /-bambu-pla-basic\.gcode$/);
  // A pick holds when the file changes: Generic PLA picked, then the P1S's file, is sent as Generic PLA and named so.
  set("filament", "1");
  set("format", "0");
  assert.equal(choiceSelect(doc, "filament").selectedOptions[0].textContent, "Generic PLA");
  await panel.download();
  assert.equal(calls[3][10], "generic-pla");
  assert.match(saved[3].suggestedName, /-generic-pla-textured\.gcode\.3mf$/);
  // A page opened later starts on what was picked.
  const again = panelIn(async () => answer, objects, { storage });
  assert.equal(again.panel.choices().filament, "generic-pla");
  // A kept value that is not a filament is ignored.
  const junk = panelIn(async () => answer, objects, { storage: { getItem: () => "abs", setItem: () => undefined } });
  assert.equal(junk.panel.choices().filament, "auto");
});

// ---- Bug sweep 2026-11-28 (A2-1, A2-2, A2-3) ----

test("a design change while another workspace was shown takes the last result off the card on waking and works out the new one; an unchanged design keeps it (A2-1)", async () => {
  const window = new Window();
  const doc = window.document as unknown as Document;
  const slot = () => doc.body.appendChild(doc.createElement("div"));
  // The box's top: z 20 at first, then the person types Height 30 in Design. By hand 20 / 0.2 = 100 layers, 30 / 0.2 = 150:
  // after the change the "100 layers" result is not the plate's any more.
  let top = 20;
  const registry = new RepresentationRegistry();
  registry.registerProducer("fake.body", "mesh", () => ({ kind: "mesh", positions: [0, 0, 0, 1, 0, 0, 0, 1, top], indices: [0, 1, 2] }));
  registry.registerProducer("fake.body", "data", () => ({ kind: "data", values: { format: "stl", bytes: triangle(top) } }));
  const one = [{ type: "fake.body", id: "a", label: "Body a" }];
  registry.registerLister("design", () => one);
  const result = { layers: 100, filamentMm: 2730, filamentG: 8.1, printTimeS: 720, unprintedVolume: 0, package: new Uint8Array(0) };
  let asked = 0;
  let hold: Promise<void> | null = null;
  const ctx = { project: { workspaces: {} }, history: quietHistory(), toolbar: slot(), browser: slot(), properties: slot(), representations: registry, kernel: { call: async () => (asked++, await hold, result), stopSlicing: () => undefined }, viewport: { showBody: () => null, fit: () => null } } as unknown as WorkspaceContext;
  const page = mountSlicePage(ctx);
  await page.ready;
  const card = () => cardOf(ctx.properties);
  await new Promise((r) => setTimeout(r, 20)); // opening it slices a plate this small by itself
  assert.equal(card().layers, 100);
  assert.notEqual(card().cost, null);
  // To Design and back with nothing changed: the result still matches the plate, so it stays.
  page.sleep!();
  page.wake!();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(card().layers, 100, "an unchanged design keeps its result");
  assert.equal(asked, 1, "with no second slice");
  // To Design, Height 30, back.
  page.sleep!();
  top = 30;
  hold = new Promise(() => {}); // the engine is still at the new one
  page.wake!();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(asked, 2, "worked out again by itself");
  assert.deepEqual([card().state, card().layers, card().cost], ["working", null, null], "the old numbers go");
  assert.equal(card().said, DESIGN_CHANGED_WORDS, "and the words say why");
  page.unmount();
});

test("Preview leaves on the card the very result it opened on: one engine's answer, never the last slice's numbers for other settings (A2-1)", async () => {
  // The fake engine answers 20 mm / layer height layers: by hand 20 / 0.2 = 100, 20 / 0.16 = 125.
  const { doc, panel } = panelIn(async (_n, _stl, lh) => ({ layers: Math.round(20 / (lh as number)), filamentMm: 1000, filamentG: 40, printTimeS: 4800, unprintedVolume: 0, package: new Uint8Array(0), gcode: "G1 X1" }), objects, { liveDelayMs: 60_000, openPreview: (_g, words) => void opened.push(words) });
  const opened: string[] = [];
  await panel.slice();
  assert.equal(cardOf(doc).layers, 100);
  choiceSelect(doc, "quality").value = "1"; // Detailed, 0.16 mm
  choiceSelect(doc, "quality").dispatchEvent(new (doc.defaultView as unknown as { Event: typeof Event }).Event("change"));
  assert.equal(cardOf(doc).layers, null);
  await panel.preview();
  assert.match(opened[0], /^125 layers, /);
  assert.equal(cardOf(doc).layers, 125, "the card and the preview say the same");
});

test("a preset picked after a slice clears the slice's words as well as its cost line (A2-2)", async () => {
  const stored = new Map<string, string>();
  const settings = { layerHeight: 0.2, walls: 2, infill: 15, supports: "off", warmUp: true, betterGrip: false, format: "p1s", plate: "textured", nozzle: "standard" };
  stored.set("spindlelabs.slice.presets", JSON.stringify({ version: 1, presets: [{ id: "p-1", name: "Standard", printer: "bambu-p1s", settings, updatedAt: 1 }] }));
  const storage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) };
  // A 20 mm box: the fake engine answers 20 / layer height layers (by hand 20 / 0.16 = 125, 20 / 0.2 = 100).
  const { doc, panel } = panelIn(async (_n, _stl, lh) => ({ layers: Math.round(20 / (lh as number)), filamentMm: 1000, filamentG: 8, printTimeS: 780, unprintedVolume: 0, package: new Uint8Array(0) }), objects, { storage });
  const Ev = (doc.defaultView as unknown as { Event: typeof Event }).Event;
  const quality = choiceSelect(doc, "quality");
  quality.value = "1"; // Detailed, 0.16 mm
  quality.dispatchEvent(new Ev("change"));
  await panel.slice();
  assert.equal(cardOf(doc).layers, 125);
  const list = doc.querySelector("#slice-presets-list") as unknown as HTMLSelectElement;
  list.value = "p-1";
  list.dispatchEvent(new Ev("change"));
  assert.equal(panel.choices().layerHeight, 0.2);
  assert.deepEqual([cardOf(doc).state, cardOf(doc).layers], ["working", null], "the 0.16 mm slice's 125 layers never sit beside 0.2 mm");
  await settle(doc, 450);
  assert.equal(cardOf(doc).layers, 100, "the preset's own result comes by itself: 20 / 0.2 = 100");
});

test("with the P1S's file chosen, Slice slices as the file does, so it refuses what the file refuses and says the file's numbers; plain G-code keeps the plain slice (A2-3)", async () => {
  // A 20 x 20 x 253 mm box: by hand 253 > the P1S file's 250 mm, so the file refuses it; the plain slice (for any
  // printer) does not. Slice must not report a print the file the person would send cannot make.
  const calls: string[] = [];
  const tall = async (name: string) => {
    calls.push(name);
    if (name === "print_file_stl") throw new Error("the part is taller than the P1S's 250 mm: layer 1250 cuts it at z = 250.1 mm");
    return { layers: 1265, filamentMm: 11000, filamentG: 35, printTimeS: 5880, unprintedVolume: 0 };
  };
  const { doc, panel } = panelIn(tall);
  assert.equal(panel.file().format, "p1s", "the P1S's file is the default");
  await panel.slice();
  assert.deepEqual(calls, ["print_file_stl"]);
  assert.match(cardOf(doc).said, /the P1S prints up to 250 mm/);
  assert.deepEqual([cardOf(doc).state, cardOf(doc).layers], ["refused", null]);
  assert.equal((doc.getElementById("slice-page-cost") as unknown as HTMLElement).hidden, true, "no cost for a print that can't be made");
  // The same numbers as Slice and download: the file's 14 min and 8.2 g, not the plain slice's 12 min and 8.1 g.
  const both = async (name: string) => (name === "print_file_stl" ? { layers: 100, filamentMm: 2730, filamentG: 8.2, printTimeS: 840, unprintedVolume: 0, package: new Uint8Array(0) } : { layers: 100, filamentMm: 2730, filamentG: 8.1, printTimeS: 720, unprintedVolume: 0 });
  const p1s = panelIn(both);
  await p1s.panel.slice();
  assert.equal(cardOf(p1s.doc).main, "14 min 8.2 g of PLA");
  // Plain G-code: the plain slice, as its download.
  const plainCalls: string[] = [];
  const plain = panelIn(async (name) => (plainCalls.push(name), { layers: 100, filamentMm: 2730, filamentG: 8.1, printTimeS: 720, unprintedVolume: 0 }));
  const format = choiceSelect(plain.doc, "format");
  format.value = [...format.options].findIndex((o) => /G-code/i.test(o.textContent ?? "")).toString();
  format.dispatchEvent(new (plain.doc.defaultView as unknown as { Event: typeof Event }).Event("change"));
  assert.equal(plain.panel.file().format, "gcode");
  await plain.panel.slice();
  assert.deepEqual(plainCalls, ["slice_stl"]);
});

// ---- Test audit 2026-12-04 (AU-4): the "design changed" parts of A2-1 that no test reached ----

test("samePlate by hand: the same bodies, names and triangles only; a renamed body, reordered corners, a grown mesh or one body more is a change (AU-4)", async () => {
  const { samePlate } = await import("../src/page.ts");
  // One triangle, body "Body a": corners 0, 1, 2 at (0,0,0), (1,0,0), (0,1,20).
  const body = (over: Partial<{ label: string; positions: number[]; indices: number[] }> = {}) => ({ label: "Body a", positions: [0, 0, 0, 1, 0, 0, 0, 1, 20], indices: [0, 1, 2], ...over });
  assert.equal(samePlate([body()], [body()]), true, "a fresh read of the same plate");
  assert.equal(samePlate([], []), true, "two empty plates");
  // Renamed in Design: the files and the list show a new name, so the last slice's words are out of date.
  assert.equal(samePlate([body()], [body({ label: "Bracket" })]), false, "a body renamed");
  // The same corners joined the other way round (0, 2, 1): the triangle faces down instead of up, a different solid.
  assert.equal(samePlate([body()], [body({ indices: [0, 2, 1] })]), false, "indices in another order");
  // The old positions with a fourth corner added after them (and a triangle using it): every old number still matches
  // its place, but the mesh grew, so it is a change.
  const grown = body({ positions: [0, 0, 0, 1, 0, 0, 0, 1, 20, 1, 1, 20], indices: [0, 1, 2, 1, 3, 2] });
  assert.equal(samePlate([body()], [grown]), false, "positions with three numbers more");
  assert.equal(samePlate([grown], [body()]), false, "and with three fewer");
  assert.equal(samePlate([body()], [body(), body({ label: "Body b" })]), false, "one body more");
  assert.equal(samePlate([body()], [body({ positions: [0, 0, 0, 1, 0, 0, 0, 1, 30] })]), false, "the top moved from z 20 to 30");
});

test("a design change with nothing sliced yet leaves the panel's words empty; after a slice it clears them and says to slice again (AU-4)", async () => {
  const result = { layers: 12, filamentMm: 1000, filamentG: 3, printTimeS: 600, unprintedVolume: 0, package: new Uint8Array(0) };
  const { doc, panel } = panelIn(async () => result);
  panel.designChanged();
  assert.deepEqual([cardOf(doc).said, cardOf(doc).cost], ["", null], "nothing was sliced, so there is nothing out of date to mark");
  await panel.slice();
  assert.equal(cardOf(doc).layers, 12);
  panel.designChanged();
  assert.deepEqual([cardOf(doc).said, cardOf(doc).layers, cardOf(doc).cost], [DESIGN_CHANGED_WORDS, null, null]);
});

test("Save print file, and Preview, pressed again right after a design change go through: the change resets their repeat guards (AU-4)", async () => {
  const saved: unknown[] = [];
  const opened: unknown[] = [];
  const result = { layers: 5, filamentMm: 1, filamentG: 1, printTimeS: 60, unprintedVolume: 0, package: new Uint8Array([1]), gcode: "G1 X1" };
  const { panel } = panelIn(async () => result, objects, { save: async (r) => (saved.push(r), { status: "saved", name: "x.gcode.3mf" }), openPreview: (p: unknown) => void opened.push(p) });
  // Preview first (it clears the panel's words), then Save print file (which leaves "Saved ..." on screen, so a design
  // change has a result to mark out of date). All within the 500 ms repeat window, with the same choices.
  await panel.preview();
  assert.equal(opened.length, 1, "the preview opened");
  await panel.download();
  assert.equal(saved.length, 1);
  await panel.download();
  assert.equal(saved.length, 1, "control: a repeated press does nothing");
  await panel.preview();
  assert.equal(opened.length, 1, "control: a repeated preview does nothing");
  // The design changed: the next press asks for the new design, so both go through.
  panel.designChanged();
  await panel.download();
  assert.equal(saved.length, 2, "the press after a design change saves the new design");
  panel.designChanged();
  await panel.preview();
  assert.equal(opened.length, 2, "the preview after a design change opens again");
});

test("Preview and Save print file pressed the moment the page is back wait for the changed design: never the old result (bug-reports #37, A5-9)", async () => {
  const window = new Window();
  const doc = window.document as unknown as Document;
  const slot = () => doc.body.appendChild(doc.createElement("div"));
  let top = 20;
  const registry = new RepresentationRegistry();
  registry.registerProducer("fake.body", "mesh", () => ({ kind: "mesh", positions: [0, 0, 0, 1, 0, 0, 0, 1, top], indices: [0, 1, 2] }));
  registry.registerProducer("fake.body", "data", () => ({ kind: "data", values: { format: "stl", bytes: triangle(top) } }));
  registry.registerLister("design", () => [{ type: "fake.body", id: "a", label: "Body a" }]);
  // Design takes 30 ms to rebuild after a change, as it does for real.
  registry.registerSettler("design", () => new Promise((r) => setTimeout(r, 30)));
  // The engine says a layer per 0.2 mm of the file it is given: by hand 20 / 0.2 = 100, 30 / 0.2 = 150.
  const asked: number[] = [];
  const call = async (_op: string, stl: Uint8Array) => {
    const layers = Math.round(new DataView(stl.buffer, stl.byteOffset).getFloat32(96 + 8 * 4, true) / 0.2);
    asked.push(layers);
    return { layers, filamentMm: 2730, filamentG: 8.1, printTimeS: 720, unprintedVolume: 0, package: new Uint8Array(0) };
  };
  const ctx = { project: { workspaces: {} }, history: quietHistory(), toolbar: slot(), browser: slot(), properties: slot(), representations: registry, kernel: { call, stopSlicing: () => undefined }, viewport: { showBody: () => null, fit: () => null } } as unknown as WorkspaceContext;
  const page = mountSlicePage(ctx);
  await page.ready;
  const card = () => cardOf(ctx.properties);
  const press = (id: string) => (ctx.properties.querySelector(id) as unknown as HTMLButtonElement).click();
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  await wait(20); // opening it slices it by itself
  assert.equal(card().layers, 100);
  // Away, Height 30, back, and Preview at once: the only file sliced is the new one.
  page.sleep!();
  top = 30;
  page.wake!();
  press("#slice-page-preview");
  assert.equal((ctx.properties.querySelector("#slice-page-preview") as unknown as HTMLButtonElement).disabled, true, "busy while the design is read");
  await wait(80);
  // (This engine's file holds no G-code, so the preview asks for the plain slice too.)
  assert.deepEqual(asked, [100, 150, 150], "the preview sliced the design as it is now, not the kept result");
  assert.equal(card().layers, 150);
  // Save print file, the same way.
  page.sleep!();
  top = 40;
  page.wake!();
  press("#slice-page-download");
  await wait(80);
  assert.deepEqual(asked.slice(3), [200], "the file saved is the new design's");
  assert.equal(card().layers, 200);
  // Left again while a press waits: the press is dropped, nothing is sliced for a page that was left, and it works on return.
  page.sleep!();
  top = 50;
  page.wake!();
  press("#slice-page-download");
  page.sleep!();
  await wait(600);
  assert.equal(asked.length, 4, "nothing sliced for a page that was left, however long it stays away");
  page.wake!();
  await wait(80);
  assert.deepEqual(asked.slice(4), [250], "worked out by itself on return");
  assert.equal(card().layers, 250);
  page.unmount();
});

test("bug-reports #66 (D2-1): the file's name, words and print log are the settings at the press, whatever is picked while it slices, and the presets are off until it ends", async () => {
  const window = new Window();
  const doc = window.document as unknown as Document;
  const storage = window.localStorage as unknown as Storage;
  // Strong: 4 walls at 100 %; the press is made with 2 walls at 15 % (the defaults).
  const strong = { id: "s", name: "Strong", printer: "bambu-p1s", updatedAt: 1, settings: { layerHeight: 0.28, walls: 4, infill: 100, format: "p1s", plate: "cool_plate", nozzle: "standard" } };
  storage.setItem("spindlelabs.slice.presets", JSON.stringify({ version: 1, presets: [strong] }));
  const asked: unknown[][] = [];
  let finish = () => {};
  const names: string[] = [];
  const logged: { name: string; settings: string }[] = [];
  let project = "Bracket";
  const panel = printPanel(doc, {
    kernel: { call: (...a: unknown[]) => (asked.push(a), new Promise((r) => (finish = () => r({ layers: 12, filamentMm: 1000, filamentG: 3, printTimeS: 600, unprintedVolume: 0, package: new Uint8Array([1]) })))), stopSlicing: () => undefined } as never,
    registry: stlRegistry(),
    objects: () => objects,
    storage,
    liveDelayMs: 60_000,
    save: async (r) => (names.push(r.suggestedName), { status: "saved", name: r.suggestedName }),
    log: (made) => (logged.push(made), true),
    projectName: () => project,
  });
  doc.body.append(panel.element);
  const list = doc.getElementById("slice-presets-list") as unknown as HTMLSelectElement;
  assert.equal(list.disabled, false);
  const { walls, infill, layerHeight } = panel.choices();
  assert.deepEqual([walls, infill, layerHeight], [2, 15, 0.2], "the press's settings");
  const done = panel.download();
  await settle(doc);
  assert.equal(asked.length, 1, "slicing");
  for (const id of ["list", "save-as", "edit"]) assert.equal((doc.getElementById(`slice-presets-${id}`) as unknown as HTMLButtonElement).disabled, true, `${id} is off while it slices`);
  // Even a pick that got through (a list already open when the slice began) is not the file's.
  list.value = "s";
  list.dispatchEvent(new (window as unknown as { Event: typeof Event }).Event("change"));
  assert.equal(panel.choices().walls, 4, "the pick got through");
  assert.equal((doc.getElementById("slice-presets-edit") as unknown as HTMLButtonElement).disabled, true, "a pick redraws the bar, still off");
  project = "Next project";
  finish();
  await done;
  assert.equal(names.length, 1);
  assert.match(names[0], /^bracket-0\.2mm-2w-15pc-/i, "the name says what is in the file");
  assert.equal(logged[0].name, "Bracket");
  assert.match(logged[0].settings, /0\.2 mm layers, 2 walls, 15\s?% infill/);
  assert.equal(list.disabled, false, "the presets are back");
  assert.equal((doc.getElementById("slice-presets-edit") as unknown as HTMLButtonElement).disabled, false);
  panel.destroy();
});
