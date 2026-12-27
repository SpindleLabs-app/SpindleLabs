// The files LaserLab saves, byte for byte: a sheet with arcs, holes, a circle, all three layers, a turn, a flip and a part
// past the bed's edge, saved from the page as it stood before its panel was redesigned (fixtures/sheet.svg, sheet.dxf).
// How the page looks may change; what a laser program is given may not, without these being changed on purpose.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Window } from "happy-dom";
import { createHistory, createSelection, RepresentationRegistry, type Outline, type WorkspaceContext } from "@fission/core";
import { mountLaserPage, OUTLINES_LISTER } from "../src/index.ts";

const SHAPES: Record<string, Outline> = {
  plate: { outer: { path: { corners: [0, 0, 80, 0, 80, 50, 0, 50], bulges: [] } }, holes: [{ circle: { center: [20, 25], radius: 4.25 } }, { path: { corners: [40, 20, 60, 20, 60, 30, 40, 30], bulges: [0, 1, 0, 1] } }] },
  slot: { outer: { path: { corners: [0, 0, 20, 0, 20, 10, 0, 10], bulges: [0, 1, 0, 1] } }, holes: [] },
  ell: { outer: { path: { corners: [0, 0, 20, 0, 20, 10, 10, 10, 10, 30, 0, 30], bulges: [] } }, holes: [] },
  disc: { outer: { circle: { center: [0, 0], radius: 12.5 } }, holes: [] },
};
const LASER = {
  version: 4, bed: { width: 300, height: 200.5 }, gap: 3, thickness: 3, off: [],
  placed: { plate: { x: 10, y: 12, angle: 0 }, slot: { x: 25, y: 60, angle: 30 }, ell: { x: 285, y: 100, angle: 90, flip: true } },
  ops: { slot: "engrave", disc: "score" },
};
const fixture = (name: string) => readFileSync(join(import.meta.dirname, "fixtures", name), "utf8");

/** What the page saves as `type`, by the presses a person makes. */
async function saved(type: "svg" | "dxf"): Promise<string> {
  const doc = new Window().document as unknown as Document;
  const slot = () => doc.body.appendChild(doc.createElement("div"));
  const registry = new RepresentationRegistry();
  registry.registerLister(OUTLINES_LISTER, () => Object.keys(SHAPES).map((id) => ({ type: "fake.sketch", id, label: `The ${id} & <co>` }) as never));
  registry.registerProducer("fake.sketch", "outline", (o) => ({ kind: "outline", plane: { origin: [0, 0, 0], xAxis: [1, 0, 0], normal: [0, 0, 1] }, outline: SHAPES[o.id] }));
  const element = slot();
  element.innerHTML = `<canvas></canvas>`;
  const texts: string[] = [];
  const ctx = {
    project: { name: "Sample sheet", workspaces: { laser: LASER } }, projectChanged: () => {}, history: createHistory({ capture: () => "", restore: () => {} }), kernel: {},
    toolbar: slot(), browser: slot(), properties: slot(), representations: registry, selection: createSelection(), viewport: { element, showImage: () => {}, clearImage: () => {} },
  } as unknown as WorkspaceContext;
  const page = mountLaserPage(ctx, async (text) => (texts.push(text), "x"), async () => ({ relation: "apart" }));
  await page.ready;
  const choice = ctx.properties.querySelector<HTMLInputElement>(`input[name=file][value="${type}"]`)!;
  choice.checked = true;
  choice.dispatchEvent(new doc.defaultView!.Event("change", { bubbles: true }));
  ctx.properties.querySelector<HTMLButtonElement>(`button[data-save="${type}"]`)!.click();
  await new Promise((r) => setTimeout(r, 5));
  page.unmount();
  assert.equal(texts.length, 1);
  return texts[0];
}

for (const type of ["svg", "dxf"] as const)
  test(`the saved ${type.toUpperCase()} is the same, byte for byte, as it always was`, async () => {
    assert.equal(await saved(type), fixture(`sheet.${type}`));
  });
