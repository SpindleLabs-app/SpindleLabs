// H5g1: "Choose from a list" (face-choice.ts and its wiring in page.ts, heat-panel.ts and situation-panel.ts), the
// fallback for a face too small or hidden to tap. The list's rows by hand (names numbered where the part repeats one,
// the group's faces pressed, a face with no name of its own refused in the tap's words); on the page over a stand-in
// Design, a row does exactly what a tap does (seeded: the same random picks made by taps on one page and by the list
// on another give deep-equal data and the same undo steps), for holds, loads, heat groups and the situation guide;
// Show turns the view to the face. The browser: apps/fission/e2e/testlab-face-list.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ChangeNotes, DependencyGraph, emptyProject, RepresentationRegistry, type BodyReference, type DisplayMesh, type FaceFound, type FaceReference, type StableId, type ViewportPick, type WorkspaceContext } from "@fission/core";
import { mountTestLabPage, readTestLab, setHeatShown } from "../src/index.ts";
import { FACE_LIST_WORDS, faceChoices } from "../src/face-choice.ts";
import type { HeldFace } from "../src/picks.ts";
import { quietHistory } from "./quiet-history.ts";

const { Window } = await import("happy-dom");

const ref = (id: string): FaceReference => ({ kind: "face", id: id as StableId });
const held = (id: string, label: string): HeldFace => ({ ref: ref(id), label });

test("the list's rows by hand: repeated names numbered in order, the group's faces pressed, a nameless face refused", () => {
  // Five faces: Top, three called "Side face" (the 2nd, 3rd and 5th), and the 4th with no stable name. The group has
  // the 3rd face (id c). Numbering counts each name's faces in the part's order: b is 1 of 3, c 2 of 3, d 3 of 3.
  const faces = { faces: [ref("a"), ref("b"), ref("c"), null, ref("d")], labels: ["Top face", "Side face", "Side face", "Face 4 (no name of its own)", "Side face"] };
  const why = (i: number) => (faces.faces[i] === null ? "no name" : null);
  assert.deepEqual(faceChoices(faces, [held("c", "Side face")], why), [
    { index: 0, words: "Top face", chosen: false, refused: null },
    { index: 1, words: "Side face, 1 of 3", chosen: false, refused: null },
    { index: 2, words: "Side face, 2 of 3", chosen: true, refused: null },
    { index: 3, words: "Face 4 (no name of its own)", chosen: false, refused: "no name" },
    { index: 4, words: "Side face, 3 of 3", chosen: false, refused: null },
  ]);
  // Pressed is by stable id, never by the words kept: a kept face labelled "Top face" but with b's id presses b.
  assert.deepEqual(faceChoices(faces, [held("b", "Top face")], why).map((c) => c.chosen), [false, true, false, false, false]);
  // A face the group has that the part no longer shows presses nothing.
  assert.deepEqual(faceChoices(faces, [held("gone", "Top face")], why).map((c) => c.chosen), [false, false, false, false, false]);
  assert.deepEqual(faceChoices({ faces: [], labels: [] }, [], why), []);
});

// The stand-in body: six flat faces side by side; three share the name "Side face"; the last has no name of its own.
const IDS = ["top", "side1", "side2", "side3", "bottom", null] as const;
const LABELS = ["Top face", "Side face", "Side face", "Side face", "Bottom face", "Face 6 (no name of its own)"];

function bodyMesh(n: number): DisplayMesh {
  const positions: number[] = [];
  const indices: number[] = [];
  const faces: number[] = [];
  for (let i = 0; i < n; i++) {
    positions.push(i, 0, 0, i + 1, 0, 0, i, 1, 0);
    indices.push(3 * i, 3 * i + 1, 3 * i + 2);
    faces.push(i);
  }
  return { positions, normals: positions.map((_, k) => (k % 3 === 2 ? 1 : 0)), indices, triangle_faces: faces, edge_lines: [], edge_line_edges: [] };
}

function context() {
  const win = new Window();
  const doc = win.document as unknown as Document;
  const el = () => doc.createElement("div") as unknown as HTMLElement;
  const looked: number[] = [];
  const lit: number[][] = [];
  const viewport = {
    element: el(),
    showSelection: (h: { faces: number[] }) => void lit.push([...h.faces]),
    onPick: null as ((p: ViewportPick) => void) | null,
    showBody: () => {},
    showColourMap: () => {},
    showPins: () => {},
    showAimArrows: () => {},
    fit: () => null,
    fitSelection: () => null,
    lookAtFace: (f: number) => (looked.push(f), null),
    setOverlay: () => {},
    clearOverlay: () => {},
  };
  const registry = new RepresentationRegistry();
  registry.registerLister("design", () => [{ type: "design.feature", id: "feature-1", label: "Body 1", ref: { kind: "body", id: "body:feature-1" as StableId } as BodyReference }]);
  registry.registerFaceFinder("design", async (_project, body, refs) => {
    const faces = IDS.map((n) => (n === null ? null : ref(`${body.id}/${n}`)));
    const found = refs.map((r): FaceFound => {
      const i = faces.findIndex((f) => f?.id === r.id);
      return i >= 0 ? { status: "found", face: i } : { status: "gone", why: "the last edit took it off the body" };
    });
    return { mesh: bodyMesh(IDS.length), faces, labels: LABELS, found, inputs: ["feature-1"] };
  });
  const graph = new DependencyGraph();
  graph.set({ id: "feature-1", label: "Box 1", workspace: "design", cost: "cheap" });
  const steps: string[] = [];
  const project = emptyProject();
  const concealed: number[] = [];
  const ctx = { project, projectChanged: (label?: string) => void steps.push(label ?? "Edit"), graph, history: quietHistory(), changeNotes: new ChangeNotes(), toolbar: el(), browser: el(), properties: el(), viewport, representations: registry, kernel: {} } as unknown as WorkspaceContext;
  ctx.properties.addEventListener("properties-conceal", () => concealed.push(1));
  const q = <T extends Element = HTMLElement>(sel: string) => ctx.properties.querySelector(sel) as unknown as T | null;
  const all = <T extends Element = HTMLElement>(sel: string) => [...ctx.properties.querySelectorAll(sel)] as unknown as T[];
  const settle = async () => {
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
  };
  const click = async (sel: string) => {
    const b = q<HTMLButtonElement>(sel);
    if (b === null) throw new Error(`no ${sel} on the page: ${ctx.properties.textContent}`);
    b.click();
    await settle();
  };
  /** Chooses `value` in the last box `sel` on the panel, as a person's change does. */
  const set = async (sel: string, value: string) => {
    const box = [...ctx.properties.querySelectorAll(sel)].at(-1) as unknown as HTMLSelectElement | undefined;
    if (!box) throw new Error(`no ${sel} on the page`);
    box.value = value;
    box.dispatchEvent(new (win as unknown as typeof globalThis).Event("change"));
    await settle();
  };
  const tap = async (face: number) => {
    viewport.onPick!({ face, shift: false });
    await settle();
  };
  /** Opens the list (as a person taps its summary) when it is closed. */
  const openList = async () => {
    const d = q<HTMLDetailsElement>(".testlab-face-list");
    if (d === null) throw new Error(`no face list: ${ctx.properties.textContent}`);
    if (!d.open) {
      d.open = true;
      d.dispatchEvent(new (win as unknown as typeof globalThis).Event("toggle"));
    }
  };
  /** Chooses face `face` from the list, opening it first. */
  const choose = async (face: number) => {
    await openList();
    const b = q<HTMLButtonElement>(`.testlab-face-list li[data-face="${face}"] .testlab-face-list-pick`);
    if (b === null) throw new Error(`no row for face ${face}`);
    b.click();
    await settle();
  };
  const rows = () => all<HTMLButtonElement>(".testlab-face-list-pick").map((b) => `${b.getAttribute("aria-pressed") === "true" ? "✓ " : ""}${b.textContent}${b.disabled ? " (off)" : ""}`);
  return { ctx, q, all, click, tap, set, choose, openList, rows, settle, steps, concealed, looked, lit, data: () => readTestLab(project.workspaces.simulate) };
}

type Page = ReturnType<typeof context>;

async function mounted(kind: "static" | "heat") {
  const c = context();
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  await c.settle();
  if (kind === "heat") await c.click("[data-testlab=kind-heat]");
  if (c.q("[data-testlab=situation-skip]")) await c.click("[data-testlab=situation-skip]");
  return { c, page };
}

test("holds: the list shows only while picking, a row holds and lets go as a tap does, and stays open across redraws", async () => {
  const { c, page } = await mounted("static");
  assert.equal(c.q(".testlab-face-list"), null, "no list while nothing is picked");
  await c.click("[data-testlab=pick-held]");
  const list = c.q<HTMLDetailsElement>(".testlab-face-list")!;
  assert.ok(list, "the list under Done picking");
  assert.equal(list.open, false, "closed to its summary at first");
  assert.equal(list.querySelector("summary")!.textContent, FACE_LIST_WORDS);
  assert.deepEqual(c.rows(), ["Top face", "Side face, 1 of 3", "Side face, 2 of 3", "Side face, 3 of 3", "Bottom face", "Face 6 (no name of its own) (off)"]);
  const before = c.steps.length;
  await c.choose(2);
  assert.deepEqual(c.steps.slice(before), ["Hold Side face"], "one undo step in a tap's words");
  assert.deepEqual(c.data().studies[0].kind === "static" && c.data().studies[0].fixtures[0].faces.map((f) => f.ref.id), ["body:feature-1/side2"]);
  assert.equal(c.q<HTMLDetailsElement>(".testlab-face-list")!.open, true, "still open after the redraw");
  assert.deepEqual(c.rows(), ["Top face", "Side face, 1 of 3", "✓ Side face, 2 of 3", "Side face, 3 of 3", "Bottom face", "Face 6 (no name of its own) (off)"]);
  await c.choose(2);
  assert.deepEqual(c.steps.slice(before), ["Hold Side face", "Let go of Side face"]);
  assert.deepEqual(c.data().studies[0].kind === "static" && c.data().studies[0].fixtures[0].faces, []);
  // The nameless face's row is off and says why in the tap's own words.
  const off = c.q<HTMLButtonElement>('.testlab-face-list li[data-face="5"] .testlab-face-list-pick')!;
  assert.equal(off.disabled, true);
  assert.match(off.title, /no name of its own after the last edit/);
  // Done picking: the list goes.
  await c.click("[data-testlab=pick-held]");
  assert.equal(c.q(".testlab-face-list"), null);
  page.unmount();
});

test("loads: the list sits under the load being picked only, and a row pushes with that load", async () => {
  const { c, page } = await mounted("static");
  await c.click("[data-testlab=add-load]");
  await c.click("[data-testlab=add-load]"); // Load 2 is picked now
  const lists = c.all(".testlab-face-list");
  assert.equal(lists.length, 1, "one list");
  assert.equal((lists[0].closest("fieldset") as HTMLElement).dataset.load, c.data().studies[0].kind === "static" ? c.data().studies[0].loads[1].id : "");
  const before = c.steps.length;
  await c.choose(0);
  assert.deepEqual(c.steps.slice(before), ["Push Top face with Load 2"]);
  page.unmount();
});

test("Show turns the view to the face and lights it, without picking it", async () => {
  const { c, page } = await mounted("static");
  await c.click("[data-testlab=pick-held]");
  await c.openList();
  const before = c.steps.length;
  const hidden = c.concealed.length;
  (c.q<HTMLButtonElement>('.testlab-face-list li[data-face="3"] .testlab-face-list-show')!).click();
  await c.settle();
  assert.deepEqual(c.looked, [3]);
  assert.deepEqual(c.lit.at(-1), [3]);
  assert.equal(c.steps.length, before, "nothing stored");
  assert.equal(c.concealed.length, hidden, "a phone's sheet stays: the view frames the face in the room above it (UI review R2b)");
  assert.equal(c.q('.testlab-face-list li[data-face="3"] .testlab-face-list-show')!.getAttribute("aria-label"), "Show Side face, 3 of 3");
  page.unmount();
});

/** A tiny seeded generator (mulberry32), so a failing seed replays. */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One random action: start picking holds or a load (added if none), or pick a face (the nameless one included). */
type Action = { kind: "held" } | { kind: "add-load" } | { kind: "load"; n: number } | { kind: "face"; face: number };
function actions(seed: number, count: number): Action[] {
  const r = random(seed);
  const out: Action[] = [{ kind: "held" }];
  let loads = 0;
  for (let i = 0; i < count; i++) {
    const x = r();
    if (x < 0.1) out.push({ kind: "held" });
    else if (x < 0.18) (out.push({ kind: "add-load" }), loads++);
    else if (x < 0.25 && loads > 0) out.push({ kind: "load", n: Math.floor(r() * loads) });
    else out.push({ kind: "face", face: Math.floor(r() * IDS.length) });
  }
  return out;
}

async function play(c: Page, list: readonly Action[], byList: boolean) {
  for (const a of list) {
    if (a.kind === "held") {
      if (c.q("[data-testlab=pick-held]")?.getAttribute("aria-pressed") !== "true") await c.click("[data-testlab=pick-held]");
    } else if (a.kind === "add-load") await c.click("[data-testlab=add-load]");
    else if (a.kind === "load") {
      const b = c.all<HTMLButtonElement>("[data-testlab=pick-load]")[a.n];
      if (b.getAttribute("aria-pressed") !== "true") (b.click(), await c.settle());
    } else if (byList) {
      const row = c.q<HTMLButtonElement>(`.testlab-face-list li[data-face="${a.face}"] .testlab-face-list-pick`);
      if (row === null) throw new Error("no list while picking");
      if (row.disabled) await c.tap(a.face); // the tap is refused in words; the list's row is off: both store nothing
      else await c.choose(a.face);
    } else await c.tap(a.face);
  }
}

test("seeded: the same picks by taps and by the list give deep-equal studies and the same undo steps (60 seeds)", async () => {
  for (let seed = 1; seed <= 60; seed++) {
    const list = actions(seed, 25);
    const a = await mounted("static");
    await play(a.c, list, false);
    const b = await mounted("static");
    await play(b.c, list, true);
    assert.deepEqual(b.c.data(), a.c.data(), `seed ${seed}`);
    assert.deepEqual(b.c.steps, a.c.steps, `seed ${seed}`);
    a.page.unmount();
    b.page.unmount();
    await new Promise((r) => setImmediate(r)); // let happy-dom's cached nodes go (packages/CLAUDE.md)
  }
});

test("heat: the list sits under the group being picked; a row puts the face on it as a tap does", async () => {
  setHeatShown(true);
  try {
    const tapped = await mounted("heat");
    const listed = await mounted("heat");
    for (const { c } of [tapped, listed]) await c.click("[data-testlab=add-held]");
    assert.equal(listed.c.all(".testlab-face-list").length, 1);
    assert.equal((listed.c.q(".testlab-face-list")!.closest("fieldset") as HTMLElement).dataset.kind, "held");
    await tapped.c.tap(4);
    await listed.c.choose(4);
    for (const { c } of [tapped, listed]) await c.click("[data-testlab=add-heater]");
    await tapped.c.tap(4); // a held face can't be heated: the tap moves it, said in words
    await listed.c.choose(4);
    await tapped.c.tap(0);
    await listed.c.choose(0);
    assert.deepEqual(listed.c.data(), tapped.c.data());
    assert.deepEqual(listed.c.steps, tapped.c.steps);
    assert.equal(listed.c.q(".testlab-page-status")?.textContent, tapped.c.q(".testlab-page-status")?.textContent);
    tapped.page.unmount();
    listed.page.unmount();
  } finally {
    setHeatShown(false);
  }
});

test("the situation guide: a pick step has the list, and choosing from it answers as tapping does", async () => {
  const tapped = context();
  const listed = context();
  const pages = [mountTestLabPage(tapped.ctx), mountTestLabPage(listed.ctx)];
  for (const p of pages) await p.ready;
  for (const c of [tapped, listed]) {
    await c.settle();
    await c.click("[data-testlab=situation-shelf-bracket]");
    // Step 1 is the material (R3g); step 2 picks the held faces.
    await c.set("select[name=guide-material]", "pla");
    await c.click("[data-testlab=guide-next]");
  }
  assert.ok(listed.q(".testlab-situations-guide .testlab-face-list"), "the pick step has the list");
  const before = listed.steps.length;
  for (const f of [1, 3]) {
    await tapped.tap(f);
    await listed.choose(f);
  }
  assert.deepEqual(listed.rows(), ["Top face", "✓ Side face, 1 of 3", "Side face, 2 of 3", "✓ Side face, 3 of 3", "Bottom face", "Face 6 (no name of its own) (off)"]);
  assert.equal(listed.q(".testlab-situations-guide-answer ul")!.textContent, tapped.q(".testlab-situations-guide-answer ul")!.textContent);
  assert.equal(listed.steps.length, before, "nothing stored mid-guide");
  assert.deepEqual(listed.steps, tapped.steps);
  for (const p of pages) p.unmount();
});
