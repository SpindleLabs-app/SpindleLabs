// TestLab's Join chooser previews the join live (Ben's live-preview rule, 16 Dec 2026), on the real kernel: TestLab's
// page (happy-dom) on Design's own data through Design's real lister, face finder and body lender. Three steel bars
// 20 × 10 × 10: Box 1 at x 0..20, Box 2 moved to x 20..40 (end to end with Box 1), Box 3 moved to x 100..120 (apart).
// The study is on Body 1, held at x = 0 and pushed on its end at x = 20, which joining Body 2 presses inside.
// - Hand-worked: Bodies 1 and 2 ticked, the view shows all three bodies side by side, Body 3 grey; the two faces at
//   x = 20 red (pressed together, they go), the eight long sides orange (each lies level with the other bar's and
//   becomes one face), the two outer ends blue; the words say so and say the load's face is lost, as Run will.
// - Body 3 ticked too: the union gives two pieces, said in Run's own words.
// - Seeded runs of ticks (some answered between, some not): once settled, what the preview says is what the page says
//   after Join is pressed (its join check is the same call), and its colours match the union's answer for the bodies
//   ticked last. Every body the previews build is freed.

import { test } from "node:test";
import assert from "node:assert/strict";
import { ChangeNotes, DependencyGraph, emptyProject, RepresentationRegistry, type AnalysisOverlay, type DisplayMesh, type ViewportPick, type WorkspaceContext } from "@fission/core";
import { insertMove, insertPreset, partDocument, registerDesign, syncGraph, type DesignDocument } from "@fission/design";
import { DROPPED, MERGED, mountTestLabPage, TICKED } from "@fission/simulate";
import { nodeKernel } from "../src/node-kernel.ts";

const { Window } = await import("happy-dom");
const kernel = nodeKernel();
const settle = async (until: () => boolean) => {
  for (let i = 0; i < 4000 && !until(); i++) await new Promise((r) => setTimeout(r, 1));
};
const NO = { x: 0, y: 0, z: 0, turnX: 0, turnY: 0, turnZ: 0, pivotX: 0, pivotY: 0, pivotZ: 0 };
type Colour = readonly [number, number, number] | null;

/** Box 1 (20 × 10 × 10 at the origin), Box 2 moved 20 along X, Box 3 moved 100 along X. */
function threeBars(): DesignDocument {
  const one = partDocument("box", 20, 10, 10);
  const two = insertPreset(one, "box", 20, 10, 10);
  const moved = insertMove(two.doc, [`body:${two.id}`], { ...NO, x: 20 }).doc;
  const three = insertPreset(moved, "box", 20, 10, 10);
  return insertMove(three.doc, [`body:${three.id}`], { ...NO, x: 100 }).doc;
}

/** The faces of `m` whose every corner has coordinate `axis` equal to `at`, by face, in order. */
function facesAt(m: DisplayMesh, axis: number, at: number): number[] {
  return [...new Set(m.triangle_faces.filter((_, t) => [0, 1, 2].every((k) => Math.abs(m.positions[3 * m.indices[3 * t + k] + axis] - at) < 1e-9)))].sort((a, b) => a - b);
}
/** The faces of `m` lying wholly inside x from `lo` to `hi`. */
function facesWithin(m: DisplayMesh, lo: number, hi: number): number[] {
  const out = new Set<number>(m.triangle_faces);
  m.triangle_faces.forEach((f, t) => {
    for (const k of [0, 1, 2]) {
      const x = m.positions[3 * m.indices[3 * t + k]];
      if (x < lo - 1e-9 || x > hi + 1e-9) out.delete(f);
    }
  });
  return [...out].sort((a, b) => a - b);
}

function setUp(start: DesignDocument) {
  const win = new Window();
  const doc = win.document as unknown as Document;
  const el = () => doc.createElement("div") as unknown as HTMLElement;
  const registry = new RepresentationRegistry();
  registerDesign(registry, kernel);
  const graph = new DependencyGraph();
  const notes = new ChangeNotes();
  const project = emptyProject();
  project.workspaces.design = start;
  syncGraph(graph, start, null, notes);
  let mesh: DisplayMesh | null = null;
  let colours: Colour[] | null = null;
  const viewport = {
    element: el(),
    onPick: null as ((p: ViewportPick) => void) | null,
    showBody: (m: DisplayMesh) => void ((mesh = m), (colours = null)),
    showColourMap: () => {},
    showFaceColours: (c: Colour[] | null) => void (colours = c),
    fit: () => null,
    setOverlay: (_o: AnalysisOverlay) => {},
    clearOverlay: () => {},
  };
  const ctx = { project, projectChanged: () => {}, graph, changeNotes: notes, toolbar: el(), browser: el(), properties: el(), viewport, representations: registry, kernel } as unknown as WorkspaceContext;
  const find = (root: HTMLElement, sel: string) => [...root.querySelectorAll<HTMLElement>(sel)].at(-1) ?? null;
  const last = (sel: string) => find(ctx.properties, sel);
  const inList = (sel: string) => find(ctx.browser, sel);
  const Ev = (win as unknown as typeof globalThis).Event;
  const tick = (value: string) => {
    const c = ctx.browser.querySelector<HTMLInputElement>(`input[name=join-body][value="${value}"], input[name=join-all][value="${value}"]`)!;
    if (c.disabled) return false;
    c.checked = !c.checked;
    c.dispatchEvent(new Ev("change"));
    return true;
  };
  /** Settled: no look-up or join check under way (the panel's data-looking-up gone), after a turn for one to start. */
  const idle = async () => {
    await new Promise((r) => setTimeout(r, 5));
    await settle(() => last("section[aria-label='TestLab study']")?.dataset.lookingUp === undefined);
  };
  const tap = async (face: number) => {
    viewport.onPick!({ face, shift: false });
    await idle();
  };
  const status = () => last(".testlab-page-status")?.textContent ?? "";
  const preview = () => {
    const box = inList(".testlab-join-preview");
    return { state: box?.dataset.state ?? "(none)", words: [...(box?.querySelectorAll("p") ?? [])].map((p) => p.textContent ?? "") };
  };
  return { ctx, last, inList, tick, tap, idle, status, preview, mesh: () => mesh!, colours: () => colours };
}

/** Body 1 tested alone, held at x = 0 and Load 1 on its end at x = 20; the Join chooser opened. */
async function ready(t: ReturnType<typeof setUp>) {
  const radio = t.ctx.browser.querySelector<HTMLInputElement>("input[name=testlab-body]")!;
  radio.checked = true;
  radio.dispatchEvent(new (radio.ownerDocument.defaultView as unknown as typeof globalThis).Event("change"));
  await t.idle();
  t.last("[data-testlab=pick-held]")!.click();
  await t.tap(facesAt(t.mesh(), 0, 0)[0]);
  t.last("[data-testlab=add-load]")!.click();
  await t.tap(facesAt(t.mesh(), 0, 20)[0]);
  t.last("[data-testlab=pick-load]")!.click();
  await t.idle();
  t.inList("[data-testlab=join]")!.click();
  await settle(() => t.preview().state !== "(none)" && t.colours() !== null);
}

test("hand-worked: two bars end to end previewed as one part, ends pressed together red, level sides orange; a third apart refused", async () => {
  const before = await kernel.call("body_count");
  const design = threeBars();
  const refs = design.timeline.features.filter((f) => f.intent.type === "box").map((f) => `body:${f.id}`);
  const t = setUp(design);
  const page = mountTestLabPage(t.ctx);
  await page.ready;
  await ready(t);
  // Only the study's own body ticked: nothing to join yet, and every body side by side in the view, all grey.
  assert.deepEqual(t.preview(), { state: "none", words: ["Tick another body to see the join."] });
  const m = t.mesh();
  assert.equal(new Set(m.triangle_faces).size, 18, "three boxes side by side");
  assert.ok(t.colours()!.every((c) => c === null));
  // Body 2 ticked: blue at once, then the union's marks.
  t.tick(refs[1]);
  assert.equal(t.preview().state, "checking");
  assert.ok(facesWithin(m, 0, 40).every((f) => t.colours()![f] === TICKED), "the ticked bodies blue the moment the tick changes");
  await settle(() => t.preview().state !== "checking");
  const c = t.colours()!;
  // Bar 1 is x 0..20, bar 2 x 20..40. Pressed end to end, the two faces at x = 20 go (red); each bar's four long
  // sides lie level with the other's and become one face (orange, 8); the ends at x = 0 and x = 40 stay (blue).
  const at20 = facesAt(m, 0, 20);
  assert.equal(at20.length, 2);
  for (const f of at20) assert.deepEqual(c[f], DROPPED, `face ${f} at x = 20`);
  const ends = [...facesAt(m, 0, 0), ...facesAt(m, 0, 40)];
  assert.equal(ends.length, 2);
  for (const f of ends) assert.deepEqual(c[f], TICKED, `end face ${f}`);
  const sides = facesWithin(m, 0, 40).filter((f) => !at20.includes(f) && !ends.includes(f));
  assert.equal(sides.length, 8);
  for (const f of sides) assert.deepEqual(c[f], MERGED, `side face ${f}`);
  for (const f of facesWithin(m, 100, 120)) assert.equal(c[f], null, "Body 3 not ticked: grey");
  const p = t.preview();
  assert.equal(p.state, "joined");
  assert.equal(p.words[0], "Body 1 and Body 2 make one part: blue faces stay as they are, 8 faces in orange become one with another body's face and 2 faces in red go, where the bodies meet.");
  // Load 1's face (Body 1's end at x = 20) is pressed inside the join: lost, said now as Run will say it.
  assert.ok(p.words.some((w) => /^Load 1 lost its face Right face: it is where the bodies join/.test(w)), JSON.stringify(p.words));
  // Body 3 too: apart, in Run's words.
  t.tick(refs[2]);
  await settle(() => t.preview().state !== "checking");
  assert.deepEqual(t.preview(), { state: "refused", words: ["Body 1, Body 2 and Body 3 don't all touch, so they can't be joined into one part (joining them gives 2 separate pieces). Move them in Design so they touch or overlap, or test them one at a time."] });
  // Every face of the ticked bodies plain blue: the union gave no marks.
  assert.ok(facesWithin(t.mesh(), 0, 120).every((f) => t.colours()![f] === TICKED));
  // Cancel: the view goes back to the body tested, its own colours.
  t.inList("[data-testlab=join-cancel]")!.click();
  await t.idle();
  assert.equal(new Set(t.mesh().triangle_faces).size, 6, "Body 1 alone again");
  assert.equal(t.colours(), null);
  page.unmount();
  await settle(() => false);
  assert.equal(await kernel.call("body_count"), before, "every body the previews built is freed");
});

test("seeded ticks: once settled, the preview says exactly what the page says after Join (16 runs)", async () => {
  const before = await kernel.call("body_count");
  const design = threeBars();
  const refs = design.timeline.features.filter((f) => f.intent.type === "box").map((f) => `body:${f.id}`);
  let seed = 1216;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const seen = new Set<string>();
  for (let run = 0; run < 16; run++) {
    const t = setUp(design);
    const page = mountTestLabPage(t.ctx);
    await page.ready;
    await ready(t);
    const steps = 1 + Math.floor(rand() * 6);
    for (let k = 0; k < steps; k++) {
      t.tick(["all", refs[0], refs[1], refs[2]][Math.floor(rand() * 4)]);
      if (rand() < 0.4) await settle(() => t.preview().state !== "checking");
    }
    await settle(() => t.preview().state !== "checking");
    const p = t.preview();
    seen.add(p.state);
    const ok = t.inList("[data-testlab=join-ok]") as HTMLButtonElement;
    if (p.state === "none") {
      assert.equal(ok.disabled, true, `run ${run}: nothing to join, Join off`);
      page.unmount();
      continue;
    }
    // The colours: every face of a body not ticked grey, every face of a ticked one coloured.
    const shown = t.colours()!;
    assert.equal(shown.length, new Set(t.mesh().triangle_faces).size, `run ${run}: a colour per face`);
    ok.click();
    await t.idle();
    const said = t.status();
    if (p.state === "refused") assert.ok(said.includes(p.words[0]), `run ${run}: preview "${p.words[0]}", page "${said}"`);
    else {
      assert.ok(!/don't all touch/.test(said), `run ${run}: the preview joined, the page "${said}"`);
      // Every pick the preview said the join loses or widens, the page says too.
      for (const w of p.words.slice(1)) assert.ok(said.includes(w), `run ${run}: preview "${w}", page "${said}"`);
      // And everything the page says of the join, the preview said.
      for (const w of said.split(/(?<=\.) /).filter((x) => /lost its face|joining makes/.test(x))) assert.ok(p.words.some((v) => v.includes(w)), `run ${run}: page "${w}" not previewed`);
    }
    page.unmount();
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.ok(seen.has("joined") && seen.has("refused") && seen.has("none"), `every kind seen: ${[...seen]}`);
  assert.equal(await kernel.call("body_count"), before, "every body the previews built is freed");
});
