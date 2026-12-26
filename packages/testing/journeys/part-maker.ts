// A part made in the Design app the way a person makes one: sketches on faces and planes, extrudes with their Operation row,
// the timeline dragged, a dimension typed again. Shared by the golden models' make (tests/golden/make.ts) and the Fusion
// checks (combine-fusion.journey.ts), so what is saved as a golden model and what the journey does are the same presses.
import { type DisplayMesh } from "@fission/core";
import { designWorkspace, partDocument } from "@fission/design";
import { app } from "./design-app.ts";

export const near = (a: number, b: number) => Math.abs(a - b) < 1e-4;

/**
 * The joined face whose every drawn triangle corner passes `on` and which
 * has a corner at each of `reach` (one face: the make stops if none or two
 * do; a block's start cap lies on the base's top, so it takes both
 * corners of the top to tell them apart).
 */
export function faceWhere(mesh: DisplayMesh, on: (p: number[]) => boolean, reach: number[][] = []): number {
  const all = new Map<number, boolean>();
  const reached = new Map<number, Set<number>>();
  mesh.triangle_faces.forEach((f, t) => {
    const corners = [0, 1, 2].map((k) => {
      const i = mesh.indices[3 * t + k];
      return [mesh.positions[3 * i], mesh.positions[3 * i + 1], mesh.positions[3 * i + 2]];
    });
    all.set(f, (all.get(f) ?? true) && corners.every(on));
    for (const p of corners) reach.forEach((q, j) => q.every((c, n) => near(c, p[n])) && reached.set(f, (reached.get(f) ?? new Set()).add(j)));
  });
  const found = [...all].filter(([f, ok]) => ok && (reached.get(f)?.size ?? 0) === reach.length).map(([f]) => f);
  if (found.length !== 1) throw new Error(`${found.length} faces match`);
  return found[0];
}

/** What tells a face apart: every corner `on` it, a corner at each of `reach`; or `on` alone. */
export type Where = ((p: number[]) => boolean) | { on: (p: number[]) => boolean; reach: number[][] };
export const faceAt = (mesh: DisplayMesh, w: Where) => (typeof w === "function" ? faceWhere(mesh, w) : faceWhere(mesh, w.on, w.reach));

export type App = Awaited<ReturnType<typeof app>>;

export async function sketchOnFace(a: App, on: (p: number[]) => boolean, reach: number[][] = []) {
  a.$("#create-sketch")!.click();
  await a.settle();
  await a.pick({ face: faceWhere(a.mesh()!, on, reach) });
}

/** Extrude the open or picked sketch; its Operation row is pressed for what the recipe says, whatever the panel chose by itself. */
export async function extrude(a: App, distance: number, flip = false, operation: "new" | "join" | "cut" = "new") {
  a.$("#sketch-extrude")!.click();
  await a.settle();
  const typed = a.$("#extrude-distance") as HTMLInputElement;
  typed.value = String(distance);
  typed.dispatchEvent(new a.window.Event("input") as never);
  await a.settle();
  // Flip turns the typed distance the other way from the sketch's plane.
  if (flip) {
    a.$("#extrude-flip")!.click();
    await a.settle();
  }
  a.$(`#extrude-operation input[value="${operation}"]`)!.click();
  await a.settle();
  (a.$("#extrude-ok") as HTMLButtonElement).click();
  await a.settle();
  if (a.sketching()) await a.finish();
  const made = a.doc().timeline.features.at(-1)!.intent.parameters as { operation?: string };
  if ((made.operation ?? "new") !== operation) throw new Error(`the extrude was made as ${made.operation ?? "new"}, not ${operation}: ${a.error()}`);
}

export async function circle(a: App, centre: [number, number], radius: number) {
  await a.key("sketch-circle");
  await a.click(...centre);
  await a.click(centre[0] + radius, centre[1]);
}

export async function rectangle(a: App, from: [number, number], to: [number, number], pixel = 0.1) {
  await a.key("sketch-rectangle");
  await a.click(...from, {}, false, false, pixel);
  await a.click(...to, {}, false, false, pixel);
}

/** A new part with its ready-made box deleted from the timeline, as a user starting from nothing would (the counter goes on from 2). */
export async function emptyPart(): Promise<App> {
  const a = await app(partDocument("box", 40, 30, 20), designWorkspace);
  const [box] = a.doc().timeline.features.map((f) => f.id);
  await a.menu(box, "delete");
  a.$("#delete-ask-confirm")?.click();
  await a.settle();
  return a;
}

export type Plane = "XY" | "XZ" | "YZ";

/** Create Sketch on an origin plane, then a circle (sketch coordinates). */
export async function planeCircle(a: App, plane: Plane, centre: [number, number], radius: number) {
  a.$("#create-sketch")!.click();
  await a.settle();
  await a.pick({ plane });
  await circle(a, centre, radius);
  await a.key("clear-selection");
}

/** Create Sketch on an origin plane, then a rectangle from `from` to `to` (sketch coordinates). */
export async function planeRectangle(a: App, plane: Plane, from: [number, number], to: [number, number], pixel = 0.1) {
  a.$("#create-sketch")!.click();
  await a.settle();
  await a.pick({ plane });
  await rectangle(a, from, to, pixel);
  await a.key("clear-selection");
}

/** Fusion gave no error and no warning here, so neither may this. */
export function quiet(a: App) {
  if (a.error() || a.warning() !== null) throw new Error(`the app says: ${a.error()} ${a.warning()}`);
}

/** Bar item `id` dragged past the last one with the mouse (happy-dom lays nothing out: 40 px an item from x = 100). */
export async function dragToEnd(a: App, id: string) {
  const items = [...a.window.document.querySelectorAll<HTMLElement>(".timeline-bar-item")];
  const before = a.window.HTMLElement.prototype.getBoundingClientRect;
  a.window.HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const [left, width] = this.classList.contains("timeline-bar-item") ? [100 + 40 * items.indexOf(this), 30] : [0, 800];
    return { left, top: 760, width, height: 32, right: left + width, bottom: 792, x: left, y: 760, toJSON() {} };
  } as never;
  try {
    const li = items.find((i) => i.dataset.item === id)!;
    const send = (type: string, clientX: number) => li.dispatchEvent(new a.window.PointerEvent(type, { bubbles: true, button: 0, pointerId: 7, pointerType: "mouse", clientX, clientY: 776 }) as never);
    send("pointerdown", 100 + 40 * items.indexOf(li) + 15);
    send("pointermove", 100 + 40 * items.length - 5);
    send("pointerup", 100 + 40 * items.length - 5);
    await a.settle();
  } finally {
    a.window.HTMLElement.prototype.getBoundingClientRect = before;
  }
  if (a.doc().timeline.features.at(-1)!.id !== id) throw new Error(`${id} was not moved to the end: ${a.doc().timeline.features.map((f) => f.id)}`);
}

/** The dimension box that is open: `size` typed, Enter. */
export async function typeDiameter(a: App, size: number) {
  const box = a.$("#typed-diameter") as HTMLInputElement;
  box.value = String(size);
  box.dispatchEvent(new a.window.Event("input", { bubbles: true }) as never);
  box.dispatchEvent(new a.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }) as never);
  await a.settle();
}

/** A dimension's number tapped: its label is the viewport's own element, which this stand-in view doesn't draw, so it is made here with its class and id. */
export async function tapDimension(a: App, id: string) {
  const { Element } = globalThis;
  globalThis.Element = a.window.Element as never; // the page's own, as in a browser: the click reads what was clicked
  try {
    const label = a.window.document.createElement("div");
    label.className = "sketch-label";
    label.dataset.dimension = id;
    a.$("#typed-entry")!.parentElement!.append(label as never);
    label.dispatchEvent(new a.window.MouseEvent("click", { bubbles: true }));
    await a.settle();
    label.remove();
  } finally {
    globalThis.Element = Element;
  }
}

/** Fusion check F1 (35f4): a 100 × 20 × 10 bar cut through at x 30–40 by an Extrude cut. */
export async function fusionF1(): Promise<App> {
  const a = await emptyPart();
  await planeRectangle(a, "XY", [0, 0], [100, 20]);
  await extrude(a, 10);
  await planeRectangle(a, "XY", [30, -5], [40, 25]);
  await extrude(a, 10, false, "cut");
  return a;
}

/** Fusion check F4 (35f4): a notch cut into the bar, a second block made in the notch's path, then the cut dragged after it and edited, 10 to 6 deep. */
export async function fusionF4(): Promise<App> {
  const a = await emptyPart();
  await planeRectangle(a, "XY", [0, 0], [100, 20]);
  await extrude(a, 10);
  await planeRectangle(a, "XY", [30, 5], [40, 30]);
  await extrude(a, 10, false, "cut");
  const cut = a.doc().timeline.features.at(-1)!.id;
  await planeRectangle(a, "XY", [25, 22], [45, 40]);
  await extrude(a, 10);
  await dragToEnd(a, cut);
  const off = await a.menu(cut, "edit");
  if (off !== null) throw new Error(`Edit feature is off: ${off}`);
  const distance = a.$("#edit-height") as HTMLInputElement;
  distance.value = "6";
  distance.dispatchEvent(new a.window.Event("input") as never);
  await a.settle();
  a.$("#feature-edit-ok")!.click();
  await a.settle();
  quiet(a);
  return a;
}

/** Fusion check F5 (35f4): a post on a round pocket's floor, then the pocket made wider by its dimension, 20 to 26. */
export async function fusionF5(): Promise<App> {
  const a = await app(partDocument("box", 60, 60, 20), designWorkspace);
  await sketchOnFace(a, (p) => near(p[2], 20));
  const pocket = a.doc().sketches.at(-1)!.id;
  await circle(a, [30, 30], 10);
  a.$("#sketch-tool-dimension")!.click();
  await a.settle();
  await a.click(40, 30);
  await typeDiameter(a, 20);
  await extrude(a, 5, true, "cut");
  await sketchOnFace(a, (p) => near(p[2], 15));
  await circle(a, [30, 30], 4);
  await extrude(a, 8);
  await a.doubleClick(pocket);
  a.$("#sketch-tool-dimension")!.click();
  await a.settle();
  await tapDimension(a, a.doc().sketches.find((s) => s.id === pocket)!.constraints.find((c) => c.kind === "diameter")!.id);
  await typeDiameter(a, 26);
  await a.finish();
  quiet(a);
  return a;
}
