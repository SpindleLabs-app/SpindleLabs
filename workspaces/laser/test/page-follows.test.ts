// LaserLab and the design under it (bug-reports #41 and #46): Save waits for an OK Design still has with the kernel and
// for a read under way, an edit made while the page is on screen is read, a refused bed keeps Save off, and a bed with
// more overlapping pairs than answers kept asks about each pair once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { createHistory, createSelection, RepresentationRegistry, type Outline, type WorkspaceContext } from "@fission/core";
import { mountLaserPage, OUTLINES_LISTER, type Relate } from "../src/index.ts";
import { WAITING_WORDS } from "../src/page.ts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rect = (w: number, h: number): Outline => ({ outer: { path: { corners: [0, 0, w, 0, w, h, 0, h], bulges: [] } }, holes: [] });

/** The page on a stand-in design: `sizes`, a rectangle that wide and 40 mm deep for each sketch. */
function setUp(sizes: number[], relate?: Relate, laser?: unknown) {
  const window = new Window();
  const doc = window.document as unknown as Document;
  const slot = () => doc.body.appendChild(doc.createElement("div"));
  const project = { name: "Plate", workspaces: { design: { sizes }, ...(laser !== undefined && { laser }) } as Record<string, unknown> };
  const history = createHistory({ capture: () => JSON.stringify(project), restore: () => {} });
  const registry = new RepresentationRegistry();
  registry.registerLister(OUTLINES_LISTER, (p) => (p.workspaces.design as { sizes: number[] }).sizes.map((w, i) => ({ type: "fake.sketch", id: `s${i}`, label: `Sketch ${i + 1}`, w }) as never));
  let reads = 0;
  registry.registerProducer("fake.sketch", "outline", async (o) => {
    reads++;
    await wait(5);
    return { kind: "outline", plane: { origin: [0, 0, 0], xAxis: [1, 0, 0], normal: [0, 0, 1] }, outline: rect((o as unknown as { w: number }).w, 40) };
  });
  const element = slot();
  element.innerHTML = `<canvas></canvas><div class="view-controls"></div>`;
  const saved: string[] = [];
  const ctx = {
    project, history, projectChanged: (label: string) => void history.record(label), kernel: { call: async () => ({}) }, toolbar: slot(), browser: slot(), properties: slot(),
    representations: registry, selection: createSelection(), viewport: { element, showImage: () => {}, clearImage: () => {} },
  } as unknown as WorkspaceContext;
  const mounted = mountLaserPage(ctx, async (text) => (saved.push(text), "sheet.svg"), relate ?? (async () => ({ relation: "apart" })));
  const button = ctx.properties.querySelector<HTMLButtonElement>('button[data-save="svg"]')!;
  return {
    history, mounted, saved, button, reads: () => reads,
    /** The widths the saved files hold: each part's "L<right> …" less its left, read from its path. */
    widths: () => saved.map((t) => [...t.matchAll(/ d="M([\d.]+) -[\d.]+L([\d.]+)/g)].map((m) => Math.round(Number(m[2]) - Number(m[1])))),
    words: () => ctx.properties.querySelector(".laser-page-words")!.textContent!,
    type: (name: string, value: string) => {
      const box = ctx.properties.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
      box.value = value;
      box.dispatchEvent(new (window as unknown as { Event: typeof Event }).Event("change"));
    },
    box: (name: string) => ctx.properties.querySelector<HTMLInputElement>(`input[name="${name}"]`)!.value,
    edit: (now: number[]) => {
      project.workspaces.design = { sizes: now };
      history.record("Width");
    },
  };
}

test("Save pressed while an OK is still being checked saves the sheet with that step; the page says it waits", async () => {
  const t = setUp([40]);
  await t.mounted.ready;
  let land!: () => void;
  void t.history.hold(new Promise<void>((r) => (land = r)).then(() => t.edit([65])), true);
  t.button.click();
  await wait(30);
  assert.deepEqual(t.saved, []);
  assert.equal(t.words(), WAITING_WORDS);
  land();
  await wait(40);
  assert.deepEqual(t.widths(), [[65]]);
  t.mounted.unmount();
});

test("an edit beside the page (split view) is on the bed by itself, what is typed stays, and Save at once saves the edited size", async () => {
  const t = setUp([40]);
  await t.mounted.ready;
  t.edit([65]);
  t.button.click();
  await wait(40);
  assert.deepEqual(t.widths(), [[65]]);
  t.type("height", "0"); // refused, still in its box
  const seen = t.reads();
  t.edit([70, 30]);
  await wait(40);
  assert.equal(t.reads() - seen, 2, "both sketches read, with nothing pressed");
  assert.equal(t.box("height"), "0");
  t.type("height", "300");
  assert.match(t.words(), /^2 parts on the bed/);
  t.button.click();
  await wait(40);
  assert.deepEqual(t.widths()[1], [70, 30]);
  const before = t.reads();
  t.mounted.unmount();
  t.edit([1]);
  await wait(20);
  assert.equal(t.reads(), before, "unmounted, it reads nothing");
});

test("Save pressed as the page comes back waits for the parts to be read", async () => {
  const t = setUp([40]);
  await t.mounted.ready;
  t.mounted.sleep!();
  t.edit([65]);
  t.mounted.wake!();
  t.button.click();
  await wait(40);
  assert.deepEqual(t.widths(), [[65]]);
  t.mounted.unmount();
});

test("a refused bed size keeps Save off and its words up, whatever draws the page again; a good one brings Save back", async () => {
  const t = setUp([40]);
  await t.mounted.ready;
  t.type("width", "-5");
  const why = t.words();
  assert.match(why, /width/);
  t.edit([50]); // draws the page again
  await wait(30);
  assert.equal(t.words(), why);
  assert.equal(t.button.disabled, true);
  t.type("width", "300");
  assert.equal(t.button.disabled, false);
  assert.equal(t.words(), "1 part on the bed.");
  t.mounted.unmount();
});

test("30 parts on one spot: 435 pairs, more than the 400 answers kept, are each asked once and all said", async () => {
  // By hand: 30 parts all overlapping make 30·29/2 = 435 pairs. Kept oldest-out, each answer pushed out one the bed
  // needed, which was asked again for ever.
  const n = 30;
  let asked = 0;
  const placed = Object.fromEntries(Array.from({ length: n }, (_, i) => [`s${i}`, { x: 10 + i, y: 10, angle: 0 }]));
  const t = setUp(Array.from({ length: n }, () => 40), async () => (asked++, { relation: "overlap" }), { version: 4, placed });
  await t.mounted.ready;
  await wait(1500);
  assert.equal(asked, (n * (n - 1)) / 2);
  t.mounted.unmount();
});

test("Save is off until the bed is first read, so a press at once never saves an empty file (private bug-reports #73)", async () => {
  const t = setUp([40]);
  assert.equal(t.button.disabled, true);
  await t.mounted.ready;
  assert.equal(t.button.disabled, false);
  t.mounted.unmount();
});
