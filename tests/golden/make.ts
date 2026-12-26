// Makes the golden models that today's SpindleLabs can build (step 28a),
// each through the Design app itself on the real WASM kernel (the app
// journeys' design-app.ts: Design mounted in happy-dom, picks and clicks
// handed to it as the viewport would), or for the gear, whose 96 sides
// no one would click, through the same document functions the sketch
// tools call. Each is saved as the app saves a project. The answers in
// each `<name>.expect.json` are worked out by hand, never by this script.
// Run from the repository root after the WASM build:
//   node --experimental-strip-types --no-warnings tests/golden/make.ts [name …]
import { writeFileSync } from "node:fs";
import { emptyProject, projectToJson } from "@fission/core";
import { addSketch, designWorkspace, drawArc, drawLine, extrudeSketch, insertMove, insertPreset, NO_MOVE, partDocument, setCombineShown, type DesignDocument } from "@fission/design";
import { app } from "../../packages/testing/journeys/design-app.ts";
import { circle, emptyPart, extrude, faceAt, fusionF1, fusionF4, fusionF5, near, planeCircle, planeRectangle, rectangle, sketchOnFace, type App, type Where } from "../../packages/testing/journeys/part-maker.ts";

const DIR = new URL("./", import.meta.url);

function save(file: string, title: string, doc: DesignDocument) {
  const p = emptyProject(title);
  p.workspaces.design = doc as never;
  writeFileSync(new URL(`${file}.panosolid.json`, DIR), projectToJson(p));
  console.log("saved", file);
}

// Combine is behind ?combine until it goes public (35f5): on here, as a tester's tab has it.
setCombineShown(true);

/** Modify ▾ Combine: the body with a face wholly where `target` holds as the target, the ones with a face where `tool` (each of them) holds as the tools, `op`, Keep tools off, OK. */
async function combine(a: App, target: Where, tool: Where | Where[], op: "join" | "cut" | "intersect") {
  a.$("#modify-menu")!.click();
  await a.settle();
  a.$("#modify-menu-combine")!.click();
  await a.settle();
  await a.pick({ face: faceAt(a.mesh()!, target) });
  const tools = [tool].flat();
  for (const t of tools) await a.pick({ face: faceAt(a.mesh()!, t) });
  const picked = `${a.$("#combine-target-names")!.textContent} | ${a.$("#combine-tools-names")!.textContent}`;
  if (!/^Body \d+ \| Body \d+(, Body \d+)*$/.test(picked) || picked.split("Body").length !== tools.length + 2) throw new Error(`Combine picked ${picked}; items ${a.doc().timeline.features.map((f) => f.id)}; error ${a.error()}`);
  const select = a.$("#combine-operation") as HTMLSelectElement;
  select.value = op;
  select.dispatchEvent(new a.window.Event("change") as never);
  if ((a.$("#combine-keep") as HTMLInputElement).checked) throw new Error("Keep tools is on");
  (a.$("#combine-ok") as HTMLButtonElement).click();
  await a.settle();
  const refused = a.$("#combine-error");
  if (refused && !refused.hidden) throw new Error(`Combine refused: ${refused.textContent}`);
}

/** The six step-35 models: a block, a second body sketched and extruded, then Combine (their recipes in each .expect.json). */
async function blockAndTool(file: string, title: string, block: { plane: "XY" | "XZ"; from: [number, number]; to: [number, number]; d: number; flip?: boolean }, tool: { plane: "XY" | "XZ"; from: [number, number]; to: [number, number]; d: number; flip?: boolean }, pick: [(p: number[]) => boolean, (p: number[]) => boolean], pixel = 0.1, then?: (a: App) => Promise<void>) {
  const a = await emptyPart();
  for (const b of [block, tool]) {
    await planeRectangle(a, b.plane, b.from, b.to, pixel);
    await extrude(a, b.d, b.flip);
  }
  await combine(a, ...pick, "cut");
  if (then) await then(a);
  save(file, title, a.doc());
  await a.close();
}

/** The wall of the cylinder of radius `r` along axis `k` through `at`, from `lo` to `hi`: its seam's ends tell it from its caps, whose corners lie on it too. */
function wall(k: 0 | 2, at: number[], r: number, lo: number, hi: number): Where {
  // The circles start along the sketch's x axis: y for a sketch on YZ, x for one on XY or the box's top.
  const [u, v] = k === 0 ? [1, 2] : [0, 1];
  const end = (h: number) => Object.assign([...at], { [k]: h, [u]: at[u] + r });
  return { on: (p) => near(Math.hypot(p[u] - at[u], p[v] - at[v]), r), reach: [end(lo), end(hi)] };
}

/** 38's ball cuts: the ready-made box, a ready-made ball ⌀`d` moved by `by`, cut away. */
async function ballCut(file: string, title: string, box: [number, number, number], d: number, by: [number, number, number]) {
  const made = insertPreset(partDocument("box", ...box), "sphere", d, d, d);
  const a = await app(insertMove(made.doc, [`body:${made.id}`], { ...NO_MOVE, x: by[0], y: by[1], z: by[2] }).doc, designWorkspace);
  const centre = [by[0], by[1], by[2] + d / 2];
  // A ready-made ball is two half faces: the lower one is picked.
  await combine(a, (p) => near(p[0], 0), (p) => near(Math.hypot(p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]), d / 2) && p[2] < centre[2] + 1e-4, "cut");
  save(file, title, a.doc());
  await a.close();
}

async function saved(file: string, title: string, a: App) {
  save(file, title, a.doc());
  await a.close();
}

const MODELS: Record<string, () => Promise<void>> = {
  // Step 36's: the ready-made box 40 × 30 × 10, a 40 × 12 × 10 block on its top flush with its front and sides, joined.
  async "flush-blocks"() {
    const a = await app(partDocument("box", 40, 30, 10), designWorkspace);
    await sketchOnFace(a, (p) => near(p[2], 10), [[0, 0, 10], [40, 30, 10]]);
    await rectangle(a, [0, 0], [40, 12]);
    await extrude(a, 10);
    await combine(a, (p) => near(p[2], 0), (p) => near(p[2], 20), "join");
    save("flush-blocks", "Flush blocks", a.doc());
    await a.close();
  },
  // Fusion check F2 (35f4): two 10 mm cubes 10 mm apart (Box 2 moved 20 along x), joined: Body 1 and a new Body 3.
  async "f2-gap-join"() {
    const made = insertPreset(partDocument("box", 10, 10, 10), "box", 10, 10, 10);
    const a = await app(insertMove(made.doc, [`body:${made.id}`], { ...NO_MOVE, x: 20 }).doc, designWorkspace);
    await combine(a, (p) => near(p[0], 0), (p) => near(p[0], 30), "join");
    save("f2-gap-join", "Fusion F2: a gap joined", a.doc());
    await a.close();
  },
  // Step 35's models (35f1f): each a Cut of Body 2 from Body 1, Keep tools off.
  "box-minus-box": () =>
    blockAndTool("box-minus-box", "Box minus box", { plane: "XY", from: [-20, -15], to: [20, 15], d: 20 }, { plane: "XZ", from: [10, 10], to: [30, 30], d: 25 }, [(p) => near(p[2], 0), (p) => near(p[1], -25)]),
  "far-wall-outside": () =>
    blockAndTool("far-wall-outside", "Far wall outside", { plane: "XY", from: [0, 10], to: [40, 40], d: 20 }, { plane: "XZ", from: [10, 5], to: [30, 30], d: 40.0005, flip: true }, [(p) => near(p[2], 0), (p) => near(p[1], 0)]),
  "hollow-box": () =>
    blockAndTool("hollow-box", "Hollow box", { plane: "XY", from: [-20, -15], to: [20, 15], d: 20 }, { plane: "XZ", from: [-10, 5], to: [10, 15], d: 5 }, [(p) => near(p[2], 0), (p) => near(p[1], -5) && Math.abs(p[0]) <= 10 + 1e-9]),
  "km-plate": () =>
    blockAndTool("km-plate", "Plate a kilometre out", { plane: "XZ", from: [1000000, 5], to: [1000100, 15], d: 60, flip: true }, { plane: "XY", from: [1000020, 20], to: [1000050, 40], d: 10 }, [(p) => near(p[1], 60), (p) => near(p[2], 0)]),
  // A click lands on the 1 µm grid, so the thin part comes from a typed extrude distance: the block 1.5 µm (refused) or 2.1 µm (builds) tall, its lower 1 µm cut.
  // A Combine that can't be made is refused in its box and never added (as Fusion's), so the refused Combine on the
  // timeline comes as a user's would: made at 2.1 µm, then the block edited down to 1.5 µm under it.
  "micron-cube-halved": () =>
    blockAndTool("micron-cube-halved", "Micron block halved", { plane: "XY", from: [0, 0.001], to: [0.001, 0.002], d: 0.0021 }, { plane: "XY", from: [-0.001, 0], to: [0.002, 0.003], d: 0.001 }, [(p) => Math.abs(p[2] - 0.0021) < 1e-9, (p) => Math.abs(p[0] + 0.001) < 1e-9], 1e-5, async (a) => {
      const off = await a.menu("feature-15", "edit");
      if (off !== null) throw new Error(`Edit feature is off: ${off}`);
      (a.$("#edit-height") as HTMLInputElement).value = "0.0015";
      a.$("#feature-edit-ok")!.click();
      await a.settle();
      if (a.$('.timeline-bar-item[data-item="feature-30"]')?.dataset.failed !== "true") throw new Error("the Combine still builds");
    }),
  "small-cube-halved": () =>
    blockAndTool("small-cube-halved", "Small block halved", { plane: "XY", from: [0, 0.001], to: [0.001, 0.002], d: 0.0021 }, { plane: "XY", from: [-0.001, 0], to: [0.002, 0.003], d: 0.001 }, [(p) => Math.abs(p[2] - 0.0021) < 1e-9, (p) => Math.abs(p[0] + 0.001) < 1e-9], 1e-5),
  // Step 37's: drills sketched on the box's top, extruded down as bodies of their own, cut away.
  async "drilled-block"() {
    const a = await app(partDocument("box", 40, 30, 20), designWorkspace);
    await sketchOnFace(a, (p) => near(p[2], 20));
    await circle(a, [20, 15], 5);
    await extrude(a, 20, true);
    await combine(a, (p) => near(p[0], 0), wall(2, [20, 15, 0], 5, 0, 20), "cut");
    save("drilled-block", "Drilled block", a.doc());
    await a.close();
  },
  async "drilled-plate"() {
    const a = await app(partDocument("box", 60, 40, 6), designWorkspace);
    for (const [centre, r, depth] of [[[15, 20], 4, 6], [[45, 20], 3, 4]] as const) {
      await sketchOnFace(a, (p) => near(p[2], 6));
      await circle(a, [centre[0], centre[1]], r);
      await extrude(a, depth, true);
      await combine(a, (p) => near(p[0], 0), wall(2, [centre[0], centre[1], 0], r, 6 - depth, 6), "cut");
    }
    save("drilled-plate", "Drilled plate", a.doc());
    await a.close();
  },
  async counterbore() {
    const a = await app(partDocument("box", 40, 30, 15), designWorkspace);
    await sketchOnFace(a, (p) => near(p[2], 15));
    await circle(a, [20, 15], 5);
    await extrude(a, 4, true);
    await sketchOnFace(a, (p) => near(p[2], 11));
    await circle(a, [20, 15], 3);
    await extrude(a, 11);
    for (const [r, lo, hi] of [[5, 11, 15], [3, 0, 11]]) await combine(a, (p) => near(p[0], 0), wall(2, [20, 15, 0], r, lo, hi), "cut");
    save("counterbore", "Counterbored block", a.doc());
    await a.close();
  },
  // Step 38's: a ready-made ball cut from the ready-made box.
  "ball-pocket": () => ballCut("ball-pocket", "Ball pocket", [40, 40, 20], 20, [20, 20, 16]),
  "ball-notch": () => ballCut("ball-notch", "Ball notch", [40, 30, 20], 16, [40, 15, 12]),
  // Step 39's: Extrude cuts.
  async "bracket-extrude-cuts"() {
    const a = await app(partDocument("box", 80, 40, 6), designWorkspace);
    for (const x of [20, 60]) {
      await sketchOnFace(a, (p) => near(p[2], 6));
      await circle(a, [x, 20], 6);
      await extrude(a, 6, true, "cut");
    }
    save("bracket-extrude-cuts", "Bracket with Extrude cuts", a.doc());
    await a.close();
  },
  // Ben's Fusion checks (35f4), the same presses combine-fusion.journey.ts makes: a bar cut in two, a cut dragged after a body in its path, a pocket made wider under a sketch.
  async "f1-bar-slot"() {
    await saved("f1-bar-slot", "Fusion F1: a bar cut by a slot", await fusionF1());
  },
  async "f4-cut-after-body"() {
    await saved("f4-cut-after-body", "Fusion F4: a cut dragged after a body", await fusionF4());
  },
  async "f5-pocket-widened"() {
    await saved("f5-pocket-widened", "Fusion F5: a pocket made wider", await fusionF5());
  },
  // Step 41b's: two pipes' outsides joined, then both bores cut in one Combine.
  async "pipe-tee"() {
    const a = await emptyPart();
    for (const [run, branch] of [[10, 6], [8, 4]]) {
      await planeCircle(a, "YZ", [0, 0], run);
      await extrude(a, 60);
      await planeCircle(a, "XY", [30, 0], branch);
      await extrude(a, 25);
    }
    await combine(a, wall(0, [0, 0, 0], 10, 0, 60), wall(2, [30, 0, 0], 6, 0, 25), "join");
    await combine(a, wall(0, [0, 0, 0], 10, 0, 60), [wall(0, [0, 0, 0], 8, 0, 60), wall(2, [30, 0, 0], 4, 0, 25)], "cut");
    save("pipe-tee", "Pipe tee", a.doc());
    await a.close();
  },
};

const wanted = process.argv.slice(2);
for (const [name, make] of Object.entries(MODELS)) if (wanted.length === 0 || wanted.includes(name)) await make();
