// H5g2 "Next face here": the step on from the face the last tap picked to the next face under the finger
// (next-face.ts) by hand, then on the page over a stand-in Design: for holds, loads, heat groups and the situation
// guide, a tap on the same spot (ViewportPick.under) swaps the last tap's face for the next one under the finger in ONE
// undo step, passes faces the group can't take, lets the last one go after the deepest, and a tap anywhere else is a
// plain tap. Seeded: 400 random taps (plain and again) against a small model of the group. Browser: apps/fission
// e2e/testlab-next-face.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ChangeNotes, DependencyGraph, emptyProject, RepresentationRegistry, type BodyReference, type DisplayMesh, type FaceFound, type FaceReference, type StableId, type ViewportPick, type WorkspaceContext } from "@fission/core";
import { mountTestLabPage, readTestLab, setHeatShown } from "../src/index.ts";
import { nextFaceHere, nextFaceWords, NEXT_FACE_HINT } from "../src/next-face.ts";
import type { HeatStudy } from "../src/heat-study.ts";
import type { TestStudy } from "../src/study.ts";
import { quietHistory } from "./quiet-history.ts";

const { Window } = await import("happy-dom");

test("the next face under the finger, by hand", () => {
  // A 1 mm side face (3) in front of the wide top (0), the bottom (4) behind: under = [3, 0, 4].
  const any = () => true;
  assert.equal(nextFaceHere(3, [3, 0, 4], any), 0); // thin -> wide
  assert.equal(nextFaceHere(0, [3, 0, 4], any), 4); // wide -> the back
  assert.equal(nextFaceHere(4, [3, 0, 4], any), null); // past the deepest: none (the last is let go)
  assert.equal(nextFaceHere(7, [3, 0, 4], any), undefined); // the last tap's face isn't under the finger: no step, a plain tap
  assert.equal(nextFaceHere(3, [3], any), null); // one face only: a second tap lets it go, as a plain tap always did
  // Faces the group can't take (already in it, or no name of its own) are passed over.
  assert.equal(nextFaceHere(3, [3, 0, 4], (f) => f !== 0), 4);
  assert.equal(nextFaceHere(3, [3, 0, 4], (f) => f === 3), null);
});

test("the words: which face, how deep, and how to go on", () => {
  assert.equal(nextFaceWords("Bottom face", 3, 3, false), "Next face here: Bottom face (3 of 3 under your finger). Tap the same spot again to let it go.");
  assert.equal(nextFaceWords("Top face", 2, 3, true), "Next face here: Top face (2 of 3 under your finger). Tap the same spot again for the next.");
  assert.equal(nextFaceWords(null, 0, 3, false), "Next face here: nothing picked here now. Tap the same spot again to start from the front.");
  // The last face under the finger the group can take need not be the deepest: "let it go" follows `more`, not k = n.
  assert.equal(nextFaceWords("Top face", 2, 3, false), "Next face here: Top face (2 of 3 under your finger). Tap the same spot again to let it go.");
  assert.match(NEXT_FACE_HINT, /same spot again/);
});

// The stand-in body: six flat faces; face 5 has no name of its own.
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
  const viewport = {
    element: el(),
    showSelection: () => {},
    onPick: null as ((p: ViewportPick) => void) | null,
    showBody: () => {},
    showColourMap: () => {},
    showPins: () => {},
    showAimArrows: () => {},
    fit: () => null,
    fitSelection: () => null,
    lookAtFace: () => null,
    setOverlay: () => {},
    clearOverlay: () => {},
  };
  const registry = new RepresentationRegistry();
  registry.registerLister("design", () => [{ type: "design.feature", id: "feature-1", label: "Body 1", ref: { kind: "body", id: "body:feature-1" as StableId } as BodyReference }]);
  registry.registerFaceFinder("design", async (_project, body, refs) => {
    const faces = IDS.map((n) => (n === null ? null : ({ kind: "face", id: `${body.id}/${n}` as StableId } as FaceReference)));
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
  const ctx = { project, projectChanged: (label?: string) => void steps.push(label ?? "Edit"), graph, history: quietHistory(), changeNotes: new ChangeNotes(), toolbar: el(), browser: el(), properties: el(), viewport, representations: registry, kernel: {} } as unknown as WorkspaceContext;
  const q = <T extends Element = HTMLElement>(sel: string) => ctx.properties.querySelector(sel) as unknown as T | null;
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
  /** A tap on face `face`; `under` set: on the same spot as the tap before, these faces under the finger. */
  const tap = async (face: number | null, under?: number[], double = false) => {
    viewport.onPick!({ face, shift: false, ...(under ? { under } : {}), ...(double ? { double: true as const } : {}) });
    await settle();
  };
  const hint = () => (viewport.element.querySelector("#testlab-view-hint") as unknown as HTMLElement).textContent;
  const study = () => readTestLab(project.workspaces.simulate).studies[0] as TestStudy;
  return { ctx, q, click, tap, set, hint, settle, steps, study };
}

async function mounted(kind: "static" | "heat") {
  const c = context();
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  await c.settle();
  if (kind === "heat") await c.click("[data-testlab=kind-heat]");
  if (c.q("[data-testlab=situation-skip]")) await c.click("[data-testlab=situation-skip]");
  return { c, page };
}

const held = (s: TestStudy) => (s.kind === "static" ? s.fixtures[0].faces.map((f) => f.label + ":" + f.ref.id.split("/")[1]) : []);

test("holds: a tap on the same spot swaps the face for the next under the finger in one undo step, then lets go", async () => {
  const { c, page } = await mounted("static");
  await c.click("[data-testlab=pick-held]");
  const before = c.steps.length;
  await c.tap(1); // the thin side face, first tap: a plain hold
  assert.deepEqual(held(c.study()), ["Side face:side1"]);
  await c.tap(1, [1, 0, 4]); // same spot: the top face instead, ONE step
  assert.deepEqual(held(c.study()), ["Top face:top"]);
  assert.equal(c.steps.length - before, 2);
  assert.equal(c.steps.at(-1), "Hold Top face in place of Side face");
  assert.equal(c.hint(), "Next face here: Top face (2 of 3 under your finger). Tap the same spot again for the next.");
  await c.tap(1, [1, 0, 4]); // the bottom
  assert.deepEqual(held(c.study()), ["Bottom face:bottom"]);
  assert.match(c.hint(), /3 of 3 .*let it go/);
  await c.tap(1, [1, 0, 4]); // past the deepest: let go
  assert.deepEqual(held(c.study()), []);
  assert.equal(c.steps.at(-1), "Let go of Bottom face");
  assert.match(c.hint(), /nothing picked here now/);
  await c.tap(1, [1, 0, 4]); // and round again: the last tap picked nothing, so a plain tap on the front face
  assert.deepEqual(held(c.study()), ["Side face:side1"]);
  assert.equal(c.hint(), "Tap the faces to hold. Tap a held face to let it go.");
  assert.equal(c.steps.length - before, 5); // one step a tap
  page.unmount();
});

test("holds: faces the group already has or that have no name are passed over; a tap elsewhere is a plain tap", async () => {
  const { c, page } = await mounted("static");
  await c.click("[data-testlab=pick-held]");
  await c.tap(0); // hold the top
  await c.tap(2); // hold side 2 (a different spot: no under)
  await c.tap(2, [2, 0, 5, 4]); // same spot: the top is held already, 5 has no name: the bottom
  assert.deepEqual(held(c.study()), ["Top face:top", "Bottom face:bottom"]);
  // A tap on the same spot whose faces don't include the last tap's face: a plain tap on the face it gives.
  await c.tap(3, [3, 1]);
  assert.deepEqual(held(c.study()), ["Top face:top", "Bottom face:bottom", "Side face:side3"]);
  // The last tap let a face go (a plain tap on a held face): the next on the same spot is a plain tap again.
  await c.tap(3);
  await c.tap(3, [3, 1]);
  assert.deepEqual(held(c.study()), ["Top face:top", "Bottom face:bottom", "Side face:side3"]);
  page.unmount();
});

test("loads and heat groups step on the same way, each its own group", async () => {
  {
    const { c, page } = await mounted("static");
    await c.click("[data-testlab=add-load]"); // adding a load starts picking its faces
    if (c.q("[data-testlab=pick-load]")?.textContent !== "Done picking") await c.click("[data-testlab=pick-load]");
    await c.tap(1);
    await c.tap(1, [1, 4]);
    const s = c.study();
    assert.ok(s.kind === "static");
    assert.deepEqual(s.loads[0].faces.map((f) => f.label), ["Bottom face"]);
    assert.equal(c.steps.at(-1), "Push Bottom face with Load 1 in place of Side face");
    // Done picking, then Pick faces again: a new picking, so a same-spot tap is a plain one (it lets the bottom go).
    await c.click("[data-testlab=pick-load]");
    await c.click("[data-testlab=pick-load]");
    await c.tap(4, [4, 1]);
    const s2 = c.study();
    assert.ok(s2.kind === "static");
    assert.deepEqual(s2.loads[0].faces.map((f) => f.label), []);
    // Holding next: the last tap was for Load 1, so a same-spot tap while holding is a plain tap.
    await c.click("[data-testlab=pick-held]");
    await c.tap(1, [1, 4]);
    assert.deepEqual(held(c.study()), ["Side face:side1"]);
    page.unmount();
  }
  setHeatShown(true);
  try {
    const { c, page } = await mounted("heat");
    await c.click("[data-testlab=add-held]"); // a hold
    if (c.q("[data-testlab=pick-heat]")?.textContent !== "Done picking") await c.click("[data-testlab=pick-heat]");
    await c.tap(1);
    await c.tap(1, [1, 4]);
    const s = readTestLab(c.ctx.project.workspaces.simulate).studies.find((x) => x.kind === "heat") as HeatStudy;
    const picked = [...s.held, ...s.heated, ...s.cooled].filter((x) => x.faces.length > 0);
    assert.deepEqual(picked.map((g) => g.faces.map((f) => f.label)), [["Bottom face"]]);
    assert.match(c.steps.at(-1)!, /^Pick Bottom face for .* in place of Side face$/);
    page.unmount();
  } finally {
    setHeatShown(false);
  }
});

test("seeded: 400 taps, plain and on the same spot, against a model of the held faces", async () => {
  const { c, page } = await mounted("static");
  await c.click("[data-testlab=pick-held]");
  let s = 20261209 >>> 0;
  const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const named = (f: number) => IDS[f] !== null;
  let model = new Set<number>();
  let last: number | null = null; // the face the last tap left picked by the model's rule, null when it let go / picked nothing
  let steps = c.steps.length;
  for (let k = 0; k < 400; k++) {
    const face = Math.floor(rnd() * 6);
    const again = rnd() < 0.6;
    // Under the finger: the tapped face then 0 to 3 others in a random order.
    const under = [face, ...[0, 1, 2, 3, 4, 5].filter((f) => f !== face).sort(() => rnd() - 0.5).slice(0, Math.floor(rnd() * 4))];
    const before = new Set(model);
    if (again && last !== null && model.has(last) && under.includes(last)) {
      const after = under.slice(under.indexOf(last) + 1).find((f) => named(f) && !model.has(f));
      model.delete(last);
      if (after !== undefined) model.add(after);
      last = after ?? null;
    } else if (named(face)) {
      if (model.has(face)) model.delete(face);
      else model.add(face);
      last = face;
    } else last = face; // refused in words: nothing changes
    await c.tap(face, again ? under : undefined);
    const got = held(c.study()).map((x) => IDS.indexOf(x.split(":")[1] as never)).sort();
    assert.deepEqual(got, [...model].sort(), `tap ${k}`);
    const changed = before.size !== model.size || [...before].some((f) => !model.has(f));
    assert.equal(c.steps.length - steps, changed ? 1 : 0, `tap ${k}: one undo step for a change, none without`);
    steps = c.steps.length;
    if (k % 50 === 0) await new Promise((r) => setImmediate(r));
  }
  page.unmount();
});

test("the guide: a same-spot tap swaps the role's face; a double-tap is still ignored", async () => {
  const c = context();
  const page = mountTestLabPage(c.ctx);
  await page.ready;
  await c.settle();
  await c.click("[data-testlab=situation-shelf-bracket]");
  await c.set("select[name=guide-material]", "pla"); // step 1, the material (R3g)
  await c.click("[data-testlab=guide-next]"); // step 2 picks the held faces
  const chips = () => [...c.ctx.properties.querySelectorAll(".testlab-situations-guide .testlab-page-faces li")].map((x) => x.textContent ?? "");
  await c.tap(1);
  assert.equal(chips().filter((x) => x.includes("Side face")).length, 1);
  await c.tap(1, [1, 4], true); // the second of a double-tap: ignored, as before
  assert.equal(chips().filter((x) => x.includes("Bottom face")).length, 0);
  await c.tap(1, [1, 4]);
  assert.equal(chips().filter((x) => x.includes("Side face")).length, 0);
  assert.equal(chips().filter((x) => x.includes("Bottom face")).length, 1);
  page.unmount();
});
