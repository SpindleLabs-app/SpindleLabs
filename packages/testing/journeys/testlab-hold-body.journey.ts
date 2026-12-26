// TestLab: a hold stays on the body it was picked on, on the real kernel: TestLab's page (happy-dom) on Design's own
// lister, face finder and rebuild, all bodies joined for the test. A Combine carries face names from one body to
// another; taking it away carries them back. Every size below is worked by hand from the boxes beside it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { ChangeNotes, DependencyGraph, emptyProject, RepresentationRegistry, type AnalysisOverlay, type DisplayMesh, type ViewportPick, type WorkspaceContext } from "@fission/core";
import { deleteItem, insertCombine, insertMove, insertPreset, moveMarker, partDocument, registerDesign, suppressItem, syncGraph, type DesignDocument } from "@fission/design";
import { BodyCache, rebuildTimeline, takenInDoc } from "../../../workspaces/design/src/rebuild.ts";
import { mountTestLabPage, readTestLab } from "@fission/simulate";
import { nodeKernel } from "../src/node-kernel.ts";
import { quietHistory } from "../../../workspaces/simulate/test/quiet-history.ts";
import { byHand } from "../../../workspaces/simulate/test/by-hand.ts";

const { Window } = await import("happy-dom");
const kernel = nodeKernel();
const settle = async () => {
  for (let i = 0; i < 400; i++) await new Promise((r) => setTimeout(r, 1));
};
const NO = { x: 0, y: 0, z: 0, turnX: 0, turnY: 0, turnZ: 0, pivotX: 0, pivotY: 0, pivotZ: 0 };

/** The design with what its rebuild settles (names a Combine gives) taken in, as the app keeps it. */
async function built(d: DesignDocument): Promise<DesignDocument> {
  const cache = BodyCache.ofItsOwn(kernel);
  try {
    return takenInDoc(d, await rebuildTimeline(d, cache, kernel));
  } finally {
    await cache.close();
  }
}

/** Face `f`'s box, "x0..x1 y0..y1 z0..z1". */
function boxOf(m: DisplayMesh, f: number): string {
  const p = m.triangle_faces.flatMap((x, t) => (x === f ? [0, 1, 2].map((k) => m.positions.slice(3 * m.indices[3 * t + k], 3 * m.indices[3 * t + k] + 3)) : []));
  return [0, 1, 2].map((a) => `${Math.min(...p.map((q) => q[a]))}..${Math.max(...p.map((q) => q[a]))}`).join(" ");
}

function setUp(start: DesignDocument, simulate?: unknown) {
  const win = new Window();
  const doc = win.document as unknown as Document;
  const el = () => doc.createElement("div") as unknown as HTMLElement;
  const registry = new RepresentationRegistry();
  registerDesign(registry, kernel);
  const graph = new DependencyGraph();
  const notes = new ChangeNotes();
  const project = emptyProject();
  project.workspaces.design = start;
  if (simulate !== undefined) project.workspaces.simulate = simulate as never;
  syncGraph(graph, start, null, notes);
  const overlays = new Map<string, AnalysisOverlay>();
  let mesh: DisplayMesh | null = null;
  const viewport = {
    element: el(),
    onPick: null as ((p: ViewportPick) => void) | null,
    showBody: (m: DisplayMesh) => void (mesh = m),
    showColourMap: () => {},
    fit: () => null,
    setOverlay: (o: AnalysisOverlay) => void overlays.set(o.id, o),
    clearOverlay: (id: string) => void overlays.delete(id),
  };
  const ctx = { project, projectChanged: () => {}, graph, changeNotes: notes, history: quietHistory(), toolbar: el(), browser: el(), properties: el(), viewport, representations: registry, kernel } as unknown as WorkspaceContext;
  const last = (sel: string) => [...ctx.properties.querySelectorAll<HTMLElement>(sel)].at(-1) ?? null;
  const inList = (sel: string) => [...ctx.browser.querySelectorAll<HTMLElement>(sel)].at(-1) ?? null;
  const Ev = (win as unknown as typeof globalThis).Event;
  const page = mountTestLabPage(ctx);
  const tick = (input: HTMLInputElement) => {
    input.checked = true;
    input.dispatchEvent(new Ev("change"));
  };
  return {
    page,
    project,
    last,
    status: () => last(".testlab-page-status")?.textContent ?? "",
    data: () => readTestLab(project.workspaces.simulate).studies[0],
    /** Where the page marks the hold: each held face's box. */
    holds: () => [...overlays.values()].filter((o) => o.label === "Held here").flatMap((o) => o.marks.map((k) => boxOf(mesh!, (k.target as { face: number }).face))),
    /** Body 1 chosen, every body joined for the test. */
    async joinAll() {
      tick(ctx.browser.querySelectorAll<HTMLInputElement>("input[name=testlab-body]")[0]);
      await settle();
      inList("[data-testlab=join]")!.click();
      tick(ctx.browser.querySelector<HTMLInputElement>("input[name=join-all][value=all]")!);
      inList("[data-testlab=join-ok]")!.click();
      await settle();
      byHand(ctx.properties);
    },
    /** The face with this box tapped while holds are picked. */
    async hold(box: string) {
      const faces = [...new Set(mesh!.triangle_faces)].filter((f) => boxOf(mesh!, f) === box);
      assert.equal(faces.length, 1, `one face at ${box}`);
      last("[data-testlab=pick-held]")!.click();
      viewport.onPick!({ face: faces[0], shift: false });
      await settle();
      last("[data-testlab=pick-held]")!.click();
      await settle();
    },
    /** The design changed in Design, then TestLab shown again. */
    async edit(next: DesignDocument) {
      const before = project.workspaces.design as DesignDocument;
      project.workspaces.design = await built(next);
      page.sleep!();
      syncGraph(graph, project.workspaces.design as DesignDocument, before, notes);
      page.wake!();
      await settle();
    },
  };
}

/**
 * Body 1, 60 × 40 × 20 at the origin, cut by Body 2, 20 × 20 × 30 at the origin, with Body 3 lying along Body 1's back
 * (y 40..50). The Cut leaves a wall at x = 20, y 0..20, z 0..20 on Body 1, named from Body 2's right side, which is
 * z 0..30 when Body 2 is whole: another, bigger face.
 */
async function pocket() {
  const two = insertPreset(partDocument("box", 60, 40, 20), "box", 20, 20, 30);
  const three = insertPreset(two.doc, "box", 60, 10, 20);
  const cut = insertCombine(insertMove(three.doc, [`body:${three.id}`], { ...NO, y: 40 }).doc, "body:feature-1", [`body:${two.id}`], "cut", false);
  return { doc: await built(cut.doc), cut: cut.id };
}
const WALL = "20..20 0..20 0..20";
const SIDE = "20..20 0..20 0..30";

test("a hold on the wall a Cut left is asked for again when the Cut is suppressed, deleted or rolled back, and is back with the Cut", async () => {
  const before = await kernel.call("body_count");
  const { doc, cut } = await pocket();
  const t = setUp(doc);
  await t.page.ready;
  await t.joinAll();
  await t.hold(WALL);
  assert.deepEqual(t.holds(), [WALL]);
  assert.equal(t.data().kind === "static" && t.data().body?.ref.id, "body:feature-1");
  const marker = doc.timeline.features.at(-2)!.id;
  for (const [how, next] of [["suppressed", suppressItem(doc, cut, true)], ["deleted", deleteItem(doc, cut)], ["rolled back", moveMarker(doc, marker)]] as const) {
    await t.edit(next);
    assert.deepEqual(t.holds(), [], `${how}: nothing is held on Body 2's side`);
    assert.match(t.status(), /Held here lost its face .+ of Body 1: it is on Body 2 now, not on the body it was picked on\. Pick a face again/, how);
    assert.equal(t.status().split("lost its face").length, 2, `${how}: said once`);
    await t.edit(doc);
    assert.deepEqual(t.holds(), [WALL], `${how}, then back: the hold is where it was`);
    assert.doesNotMatch(t.status(), /lost its face/);
  }
  // Picked again on Body 2, the new pick takes the lost one's place and nothing is said any more.
  await t.edit(suppressItem(doc, cut, true));
  await t.hold(SIDE);
  assert.deepEqual(t.holds(), [SIDE]);
  assert.doesNotMatch(t.status(), /lost its face/);
  t.page.unmount();
  assert.equal(await kernel.call("body_count"), before, "every body built is freed");
});

test("a design saved by the version before opens with its hold in place, and is asked for again the same way", async () => {
  const { doc, cut } = await pocket();
  const first = setUp(doc);
  await first.page.ready;
  await first.joinAll();
  await first.hold(WALL);
  first.page.unmount();
  // The file as data version 8 wrote it: no pick keeps its body.
  const old = JSON.parse(JSON.stringify(first.project.workspaces.simulate));
  old.version = 8;
  for (const f of old.studies[0].fixtures[0].faces) delete f.body;
  assert.match(old.studies[0].fixtures[0].faces[0].label, / of Body 1$/);
  const t = setUp(doc, old);
  await t.page.ready;
  await settle();
  assert.deepEqual(t.holds(), [WALL]);
  assert.doesNotMatch(t.status(), /lost its face/);
  await t.edit(suppressItem(doc, cut, true));
  assert.deepEqual(t.holds(), []);
  assert.match(t.status(), /it is on Body 2 now, not on the body it was picked on/);
  t.page.unmount();
});

test("a hold on Body 2 is asked for again once a Combine joins Body 2 into Body 1; a hold on Body 1 stays", async () => {
  // Two bars 20 × 10 × 10 end to end: Body 1's end at x = 0, Body 2's at x = 40.
  const two = insertPreset(partDocument("box", 20, 10, 10), "box", 20, 10, 10);
  const doc = await built(insertMove(two.doc, [`body:${two.id}`], { ...NO, x: 20 }).doc);
  const joined = insertCombine(doc, "body:feature-1", [`body:${two.id}`], "join", false).doc;
  const near = "0..0 0..10 0..10", far = "40..40 0..10 0..10";
  for (const [face, stays] of [[near, true], [far, false]] as const) {
    const t = setUp(doc);
    await t.page.ready;
    await t.joinAll();
    await t.hold(face);
    assert.deepEqual(t.holds(), [face]);
    await t.edit(joined);
    assert.deepEqual(t.holds(), stays ? [face] : []);
    if (stays) assert.doesNotMatch(t.status(), /lost its face/);
    else assert.match(t.status(), /it is on Body 1 now, not on the body it was picked on/);
    t.page.unmount();
  }
});
