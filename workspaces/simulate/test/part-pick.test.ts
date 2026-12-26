// Picking the part to test by clicking it (UI pass 26 Dec 2026; part-pick.ts, page.ts). By hand: which body each face is
// on, matched by reference; what a change would take off. Over the page (happy-dom) with a stand-in Design of three
// bodies (2, 3 and 1 faces side by side, the third not listed: it can't be tested): a click picks the body its face is
// on as one undo step, empty space and the unlisted one do nothing, the hover link both ways, Change part, the question
// before a set-up goes, and faces picked as ever once a part is chosen. Browser: apps/fission/e2e/testlab-part-pick.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ChangeNotes, DependencyGraph, emptyProject, RepresentationRegistry, type BodyReference, type DisplayMesh, type FaceReference, type ListedObject, type PickWants, type StableId, type ViewportHighlight, type ViewportPick, type WorkspaceContext } from "@fission/core";
import { mountTestLabPage, readTestLab, setHeatShown } from "../src/index.ts";
import { lostByChange, partView, pickPartWords } from "../src/part-pick.ts";
import { addLoad, addStudy, toggleHeld, type Study } from "../src/study.ts";
import { byHand } from "./by-hand.ts";
import { quietHistory } from "./quiet-history.ts";
import { SUGGESTS } from "./shape-words.ts";

const { Window } = await import("happy-dom");

const bodyRef = (n: number): BodyReference => ({ kind: "body", id: `body:feature-${n}` as StableId });
/** `n` faces of one triangle each. */
const mesh = (n: number): DisplayMesh => ({
  positions: Array.from({ length: n }, (_, i) => [i, 0, 0, i + 1, 0, 0, i, 1, 0]).flat(),
  normals: Array.from({ length: 9 * n }, () => 0),
  indices: Array.from({ length: 3 * n }, (_, i) => i),
  triangle_faces: Array.from({ length: n }, (_, i) => i),
  edge_lines: [],
  edge_line_edges: [],
});
const FACES = [2, 3, 1];

function context({ drawer = true, bodies = 2 }: { drawer?: boolean; bodies?: number } = {}) {
  const win = new Window();
  const doc = win.document as unknown as Document;
  const el = () => {
    const e = doc.createElement("div") as unknown as HTMLElement;
    doc.body.append(e);
    return e;
  };
  const shown: number[] = [];
  const colours: (readonly (readonly number[] | null)[] | null)[] = [];
  const lit: (readonly number[])[] = [];
  const viewport = {
    element: el(),
    onPick: null as ((p: ViewportPick) => void) | null,
    onHover: null as ((face: number | null) => void) | null,
    pickWants: null as (() => PickWants) | null,
    showSelection: (h: ViewportHighlight) => void lit.push(h.faces),
    showBody: (m: DisplayMesh) => void shown.push(m.triangle_faces.length),
    showFaceColours: (c: readonly (readonly number[] | null)[] | null) => void colours.push(c),
    showColourMap: () => {},
    showPins: () => {},
    fit: () => null,
    setOverlay: () => {},
    clearOverlay: () => {},
  };
  const registry = new RepresentationRegistry();
  const listed: ListedObject[] = [1, 2].slice(0, bodies).map((n) => ({ type: "design.feature", id: `feature-${n}`, label: `Body ${n}`, ref: bodyRef(n), ...(n === 2 && { colour: "#ff0080" }) }));
  registry.registerLister("design", () => listed);
  registry.registerFaceFinder("design", async (_p, body, refs) => {
    const n = FACES[Number(body.id.at(-1)) - 1];
    const faces = Array.from({ length: n }, (_, i): FaceReference => ({ kind: "face", id: `${body.id}/f${i}` as StableId }));
    return { mesh: mesh(n), faces, labels: faces.map((_, i) => `Face ${i + 1}`), found: refs.map((r) => ({ status: "found" as const, face: faces.findIndex((f) => f.id === r.id) })), inputs: ["feature-1"] };
  });
  let drew = 0;
  if (drawer)
    registry.registerBodiesDrawer("design", async () => {
      drew++;
      const all = FACES.slice(0, bodies === 1 ? 1 : 3);
      return { mesh: mesh(all.reduce((a, b) => a + b, 0)), bodies: all.map((faces, i) => ({ ref: bodyRef(i + 1), faces })) };
    });
  const graph = new DependencyGraph();
  graph.set({ id: "feature-1", label: "Box 1", workspace: "design", cost: "cheap" });
  const steps: string[] = [];
  const project = emptyProject();
  const ctx = { project, projectChanged: (label?: string) => void steps.push(label ?? "Edit"), graph, history: quietHistory(), changeNotes: new ChangeNotes(), toolbar: el(), browser: el(), properties: el(), viewport, representations: registry, kernel: { call: async () => null } } as unknown as WorkspaceContext;
  const settle = async () => {
    for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
  };
  const q = <T extends Element = HTMLElement>(sel: string) => ctx.properties.querySelector<T & Element>(sel) as unknown as T | null;
  const press = async (sel: string) => {
    const b = q<HTMLButtonElement>(sel);
    if (b === null) throw new Error(`no ${sel}: ${ctx.properties.textContent}`);
    b.click();
    await settle();
  };
  const tap = async (face: number | null) => {
    viewport.onPick!({ face, shift: false });
    await settle();
  };
  const rows = () => [...ctx.browser.querySelectorAll<HTMLElement>("li[data-body]")];
  const pointer = (row: Element, type: "pointerenter" | "pointerleave") => row.dispatchEvent(new (win as unknown as typeof globalThis).PointerEvent(type, { pointerType: "mouse" }));
  return { ctx, win, viewport, shown, colours, lit, steps, settle, q, press, tap, rows, pointer, drew: () => drew, project, data: () => readTestLab(project.workspaces.simulate), study: () => readTestLab(project.workspaces.simulate).studies[0] as Study | undefined };
}
const mounted = async (c: ReturnType<typeof context>) => {
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  await c.settle();
  return page;
};
/** Body 1 with face 1 held and one load on it: a set-up that another part would lose. */
async function setUp(c: ReturnType<typeof context>) {
  await c.tap(0);
  byHand(c.ctx.properties);
  await c.press("[data-testlab=pick-held]");
  await c.tap(1);
  await c.press("[data-testlab=pick-held]");
  await c.press("[data-testlab=add-load]");
  await c.tap(0);
  await c.press("[data-testlab=pick-load]");
}

test("by hand: each face's body, matched by its reference and never by its place in the list", () => {
  const drawn = { mesh: mesh(6), bodies: FACES.map((faces, i) => ({ ref: bodyRef(i + 1), faces })) };
  // Listed the other way round, and the third not at all.
  const v = partView(drawn, [2, 1].map((n) => ({ type: "design.feature", id: `feature-${n}`, label: `Body ${n}`, ref: bodyRef(n) })));
  assert.deepEqual(v.owner.map((o) => o?.label ?? null), ["Body 1", "Body 1", "Body 2", "Body 2", "Body 2", null]);
  assert.deepEqual([...v.faces], [["body:feature-1", [0, 1]], ["body:feature-2", [2, 3, 4]]]);
});

test("by hand: what another part takes off, in words; nothing for a set-up with no face or load", () => {
  let d = addStudy(readTestLab(emptyProject().workspaces.simulate), { ref: bodyRef(1), label: "Body 1" }).data;
  const id = d.studies[0].id;
  assert.equal(lostByChange(d.studies[0]), null);
  const face = (n: number) => ({ ref: { kind: "face", id: `f${n}` as StableId } as FaceReference, label: `Face ${n}` });
  const fixture = (d.studies[0] as Study).fixtures[0].id;
  d = toggleHeld(d, id, fixture, face(1));
  assert.equal(lostByChange(d.studies[0]), "1 held face");
  d = toggleHeld(d, id, fixture, face(2));
  d = addLoad(d, id).data;
  assert.equal(lostByChange(d.studies[0]), "2 held faces and 1 load");
  assert.equal(pickPartWords(false), "Click the part you want to test");
  assert.equal(pickPartWords(true), "Tap the part you want to test");
});

test("no part yet: every body is in the view in its own colour, the panel asks for a click, and Run and its notes aren't there", async () => {
  const c = context();
  const page = await mounted(c);
  assert.equal(c.shown.at(-1), 6, "all three bodies' faces");
  const pink = [1, 0, 128 / 255];
  assert.deepEqual(c.colours.at(-1), [null, null, pink, pink, pink, null]);
  assert.equal(c.viewport.pickWants!(), "bodies");
  assert.equal(c.q(".testlab-part-ask")!.textContent, "Click the part you want to test");
  assert.equal(c.q("[data-testlab=run]"), null);
  assert.doesNotMatch(c.ctx.properties.textContent!, /Not run yet|A simulation|What is it for/);
  assert.deepEqual(c.rows().map((r) => [r.textContent!.trim(), r.dataset.picked]), [["Body 1", "false"], ["Body 2", "false"]]);
  assert.equal((c.rows()[1].querySelector(".testlab-bodies-swatch") as HTMLElement).style.background, "#ff0080");
  assert.deepEqual(c.steps, []);
  page.unmount();
  assert.equal(c.viewport.onHover ?? null, null, "the hover is let go with the page");
});

test("a click picks the body its face is on, one undo step, as its row does; empty space and a body that can't be tested do nothing", async () => {
  const c = context();
  const page = await mounted(c);
  await c.tap(null);
  await c.tap(5);
  assert.deepEqual(c.steps, []);
  assert.equal(c.data().studies.length, 0);
  await c.tap(4); // Body 2's last face, though Body 1 has no face 4
  assert.deepEqual(c.steps, ["Test Body 2"]);
  assert.equal(c.study()!.body!.ref.id, "body:feature-2");
  assert.equal(c.shown.at(-1), 3, "then the part alone, as before");
  assert.equal(c.q(".testlab-page-body")!.textContent, "Testing Body 2");
  assert.deepEqual(c.rows().map((r) => r.dataset.picked), ["false", "true"]);
  // The row makes the same study.
  const other = context();
  const page2 = await mounted(other);
  const radio = other.rows()[1].querySelector("input")!;
  radio.checked = true;
  radio.dispatchEvent(new (other.win as unknown as typeof globalThis).Event("change"));
  await other.settle();
  assert.deepEqual(other.data(), c.data());
  assert.deepEqual(other.steps, c.steps);
  page.unmount();
  page2.unmount();
});

test("the hover link, both ways: a body under the mouse lights itself whole and its row; a row pointed at or focused lights its body", async () => {
  const c = context();
  const page = await mounted(c);
  const lit = () => c.rows().map((r) => r.dataset.lit === "true");
  c.viewport.onHover!(3);
  assert.deepEqual(c.lit.at(-1), [2, 3, 4], "all of Body 2, not the face alone");
  assert.deepEqual(lit(), [false, true]);
  c.viewport.onHover!(5); // the one that can't be tested
  assert.deepEqual(c.lit.at(-1), []);
  assert.deepEqual(lit(), [false, false]);
  c.pointer(c.rows()[0], "pointerenter");
  assert.deepEqual(c.lit.at(-1), [0, 1]);
  assert.deepEqual(lit(), [true, false]);
  c.pointer(c.rows()[0], "pointerleave");
  assert.deepEqual(c.lit.at(-1), []);
  c.rows()[1].querySelector("input")!.focus();
  assert.deepEqual(c.lit.at(-1), [2, 3, 4], "the keyboard's row too");
  // Once a part is chosen the hover lights nothing of the kind.
  await c.tap(0);
  const n = c.lit.length;
  c.viewport.onHover!(1);
  assert.deepEqual(c.lit.slice(n).filter((f) => f.length > 0), []);
  page.unmount();
});

test("Change part: every body again without a second look-up; the same body, or Keep, changes nothing; another is one undo step", async () => {
  const c = context();
  const page = await mounted(c);
  await c.tap(0);
  assert.equal(c.shown.at(-1), 2);
  await c.press("[data-testlab=change-part]");
  assert.equal(c.shown.at(-1), 6);
  assert.equal(c.drew(), 1, "the bodies in hand are of this very design");
  assert.equal(c.q("[data-testlab=run]"), null);
  assert.equal(c.q("[data-testlab=keep-part]")!.textContent, "Keep Body 1");
  await c.tap(null);
  assert.equal(c.shown.at(-1), 6, "empty space does nothing");
  await c.tap(1); // Body 1 itself
  assert.equal(c.shown.at(-1), 2);
  await c.press("[data-testlab=change-part]");
  await c.press("[data-testlab=keep-part]");
  assert.equal(c.shown.at(-1), 2);
  assert.deepEqual(c.steps, ["Test Body 1"]);
  await c.press("[data-testlab=change-part]");
  await c.tap(2);
  assert.deepEqual(c.steps, ["Test Body 1", "Test Body 2"]);
  page.unmount();
});

test("another body with faces held and a load: asked first, naming what goes; Keep keeps every bit, yes is one undo step", async () => {
  const c = context();
  const page = await mounted(c);
  await setUp(c);
  const before = JSON.stringify(c.data());
  const steps = c.steps.length;
  for (const by of ["view", "row"]) {
    if (by === "view") {
      await c.press("[data-testlab=change-part]");
      await c.tap(3);
    } else {
      const radio = c.rows()[1].querySelector("input")!;
      radio.checked = true;
      radio.dispatchEvent(new (c.win as unknown as typeof globalThis).Event("change"));
      await c.settle();
    }
    assert.equal(JSON.stringify(c.data()), before, `${by}: nothing stored by the click`);
    assert.match(c.ctx.properties.textContent!, /Test Body 2 instead\?This takes 1 held face and 1 load off Body 1\. Undo brings them back\./);
    assert.deepEqual(c.rows().map((r) => r.dataset.picked), ["true", "false"], "the list still marks the part being tested");
    await c.press("[data-testlab=keep-part]");
    assert.equal(JSON.stringify(c.data()), before);
    assert.equal(c.steps.length, steps);
    assert.ok(c.q("[data-testlab=run]"), "back on the form");
  }
  await c.press("[data-testlab=change-part]");
  await c.tap(3);
  await c.press("[data-testlab=change-yes]");
  assert.deepEqual(c.steps.slice(steps), ["Test Body 2"]);
  assert.equal(c.study()!.body!.ref.id, "body:feature-2");
  page.unmount();
});

test("faces are picked as ever once there is a part: the tap holds its own face and never changes the part", async () => {
  const c = context();
  const page = await mounted(c);
  await c.tap(2);
  byHand(c.ctx.properties);
  assert.equal(c.viewport.pickWants!(), "faces");
  await c.tap(0); // not picking: no other body is chosen by it
  await c.press("[data-testlab=pick-held]");
  await c.tap(0);
  assert.equal(c.study()!.body!.ref.id, "body:feature-2");
  assert.deepEqual(c.study()!.fixtures[0].faces.map((f) => f.ref.id), ["body:feature-2/f0"]);
  assert.deepEqual(c.steps, ["Test Body 2", "Hold Face 1"]);
  page.unmount();
});

test("one body is still picked by itself, with no Change part; with no drawer the list is what the panel points at", async () => {
  const one = context({ bodies: 1 });
  const page = await mounted(one);
  assert.deepEqual(one.steps, ["Test Body 1"]);
  assert.equal(one.q("[data-testlab=change-part]"), null);
  assert.equal(one.drew(), 0, "nothing to pick between: no look-up for it");
  page.unmount();
  const bare = context({ drawer: false });
  const page2 = await mounted(bare);
  assert.equal(bare.q(".testlab-part-ask")!.textContent, "Pick the part you want to test from the list");
  await bare.tap(0);
  assert.deepEqual(bare.steps, [], "no body in the view to click");
  page2.unmount();
});

test("Run is off with its reason until the set-up is whole; pressing it spells out each problem; heat too", async () => {
  setHeatShown(true);
  try {
    const c = context();
    const page = await mounted(c);
    await c.tap(0);
    byHand(c.ctx.properties);
    const run = () => c.q<HTMLButtonElement>("[data-testlab=run]")!;
    const why = () => c.ctx.properties.querySelector(`#${run().getAttribute("aria-describedby")}`)?.textContent ?? null;
    assert.equal(run().getAttribute("aria-disabled"), "true");
    assert.equal(c.q(".testlab-page-run-off")!.textContent, "Before you can run: choose a material, pick a face to hold and add a load.");
    assert.match(why()!, /^Choose what the part is made of\. ?Pick at least one face to hold in place.* ?Add a load/);
    // The exact problems are there for a screen reader before an attempt, and for everyone after one.
    const items = () => [...c.ctx.properties.querySelectorAll("#testlab-run-problems li, .testlab-page-status li")].map((li) => li.classList.contains("said"));
    assert.ok(items().length >= 3 && items().every((x) => x), JSON.stringify(items()));
    await c.press("[data-testlab=run]");
    assert.match(c.q(".testlab-page-status")!.textContent!, /^Not run: fix what is said below first\./);
    assert.ok(items().length >= 3 && items().every((x) => !x), JSON.stringify(items()));
    await c.press("[data-testlab=kind-heat]");
    byHand(c.ctx.properties);
    assert.equal(run().getAttribute("aria-disabled"), "true");
    assert.equal(c.q(".testlab-page-run-off")!.textContent, "Before you can run: choose a material and add cooling or a held temperature.");
    page.unmount();
  } finally {
    setHeatShown(null);
  }
});

test("patent rule: none of the words said while a part is picked suggests a change of shape or of the hold", async () => {
  const c = context();
  const page = await mounted(c);
  const words = [c.ctx.properties.textContent!];
  await setUp(c);
  await c.press("[data-testlab=change-part]");
  words.push(c.ctx.properties.textContent!);
  await c.tap(3);
  words.push(c.ctx.properties.textContent!);
  for (const w of words) assert.doesNotMatch(w, SUGGESTS);
  page.unmount();
});
