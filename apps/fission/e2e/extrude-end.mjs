// Browser check of Extrude's Up to a face, for everyone, and Through this wall only (`?combine`, extrude-end.ts). Box 1 is
// 60 × 40 × 30 with a circle of radius 5 on its top; Box 2 stands beside it at x 80, its top at z 50. Pressed, Box 2's top
// clicked in the view, a post 20 high: 500π mm³. Box 1 then made 40 high: 10, 250π. With ?combine and Box 2 only 12 high the
// same click is a hole 18 deep. A duct with walls 3 thick: a hole through one wall takes 75π. An STL's polygon leaves a little
// of each circle (under 2%). 1280 px with a mouse and 375 px with taps, page errors watched. Screenshots go to E2E_SHOTS when
// set. Port 4881.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { preview } from "vite";
import { emptyProject, projectToJson } from "../../../packages/core/src/index.ts";
import { addFaceSketch, addSketch, drawCircle, drawnFrame, drawRectangle, facePlane, insertMove, insertPreset, NO_MOVE, partDocument } from "../../../workspaces/design/src/index.ts";
import { extrudeSketch, setExtrudeEnd } from "../../../workspaces/design/src/extrude.ts";
import { launch, listenErrors } from "./browser.mjs";
import { closePanels, openPanel, PROFILE_READY, pickEnd } from "./start.mjs";
import { screenOf } from "./view-point.mjs";

const server = await preview({ preview: { port: 4881, strictPort: true }, logLevel: "error" });
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

const save = (design) => projectToJson({ ...emptyProject("Up to a face"), workspaces: { design } });
/** `doc` with a sketch on Box 1's top and a circle of radius 5 at its middle. */
function circleOnTop(doc) {
  const s = addFaceSketch(doc, { plane: facePlane("feature-1", "top"), feature: "feature-1" }, drawnFrame([0, 0, 1], [30, 20, 30]));
  return drawCircle(s.doc, s.id, [30, 20], 5).doc;
}
function beside(height) {
  const two = insertPreset(partDocument("box", 60, 40, 30), "box", 30, 40, height);
  return save(circleOnTop(insertMove(two.doc, [`body:${two.id}`], { ...NO_MOVE, x: 80 }).doc));
}
function duct() {
  const s = addSketch(partDocument("box", 60, 40, 30), "YZ");
  const e = extrudeSketch(drawRectangle(s.doc, s.id, [5, 3], [35, 27]).doc, s.id, 60, false, undefined, { operation: "cut", bodies: ["body:feature-1"] });
  return save(circleOnTop(setExtrudeEnd(e.doc, "through", e.id)));
}

const until = (page, fn, arg, what) => page.waitForFunction(fn, arg, { timeout: 15000 }).catch(() => assert.fail(`${what}: timed out`));
const rebuilt = (page) => until(page, () => document.querySelector("#viewport")?.dataset.rebuilding === "false", null, "the rebuild landed");
const previewIs = (page, panel, want) => until(page, ([id, v]) => Math.abs(Number(document.getElementById(id).dataset.previewVolume || NaN) - v) < 1e-3, [panel, want], `a preview of ${want} mm³`);

/** The volume the STL holds: the signed tetrahedra from the origin. */
async function volume(page, tap) {
  await closePanels(page, tap);
  const button = "#toolbar [data-op=export_stl]";
  const [dl] = await Promise.all([page.waitForEvent("download"), tap ? page.tap(button) : page.click(button)]);
  const b = readFileSync(await dl.path());
  let v = 0;
  for (let t = 0; t < b.readUInt32LE(80); t++) {
    const [p, q, r] = [0, 1, 2].map((k) => [0, 1, 2].map((i) => b.readFloatLE(84 + 50 * t + 12 + 12 * k + 4 * i)));
    v += (p[0] * (q[1] * r[2] - q[2] * r[1]) + p[1] * (q[2] * r[0] - q[0] * r[2]) + p[2] * (q[0] * r[1] - q[1] * r[0])) / 6;
  }
  return v;
}
/** The STL is `solid` mm³ with a round piece of `round` mm³ added (or taken away, below 0), short of it by under 2%. */
async function stlIs(page, tap, solid, round, what) {
  const got = ((await volume(page, tap)) - solid) / round;
  assert.ok(got > 0.98 && got < 1.00001, `${what}: ${got} of the round piece`);
}

let failed = 0;
async function check(name, [width, height, tap], file, query, items, fn) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: tap, isMobile: tap, acceptDownloads: true, ...(shots && { deviceScaleFactor: 2 }) });
  try {
    const page = await context.newPage();
    listenErrors(page, errors);
    const press = (sel) => (tap ? page.tap(sel) : page.click(sel));
    const shot = (n) => shots && page.screenshot({ path: `${shots}/extrude-end-${n}-${width}.png` });
    await page.goto(`http://localhost:4881/?test-hooks${query}#design`);
    await page.locator("#start-hint").waitFor();
    await page.setInputFiles("#open-file", { name: "end.spindle", mimeType: "application/json", buffer: Buffer.from(file) });
    await until(page, (n) => document.querySelectorAll("#timeline li[data-item]").length === n, items, "the file open");
    await rebuilt(page);
    await closePanels(page, tap);
    await press("#extrude");
    await until(page, PROFILE_READY, null, "the circle closed");
    if (tap) await openPanel(page, "properties", true);
    const at = async (p) => {
      await closePanels(page, tap);
      const s = await screenOf(page, p);
      await (tap ? page.touchscreen.tap(s.x, s.y) : page.mouse.click(s.x, s.y));
    };
    const ok = async (sel, panel) => {
      if (tap) await openPanel(page, "properties", true);
      await press(sel);
      await until(page, (id) => document.getElementById(id)?.hidden !== false, panel, "the panel closes");
      await rebuilt(page);
    };
    await fn({ page, press, shot, at, ok, tap });
    console.log(`ok - ${width} px: ${name}`);
  } catch (e) {
    failed++;
    if (shots) await context.pages()[0]?.screenshot({ path: `${shots}/extrude-end-failed-${width}.png` });
    console.log(`not ok - ${width} px: ${name}\n  ${e.message}`);
  } finally {
    await context.close();
  }
}

const post = async ({ page, press, shot, at, ok, tap }) => {
  assert.equal(await page.$$eval("#extrude-ends option", (all) => all.map((o) => o.value).join()), "distance,symmetric,to", "Through this wall waits with the Operation row");
  await pickEnd(page, "extrude-ends", "to");
  assert.equal(await page.isDisabled("#extrude-ok"), true, "OK waits for the face");
  await shot("pick");
  // With the sheet shut the phone's floating bar says what to do next.
  if (tap) assert.match(await page.textContent("#phone-float"), /Now pick the flat face to stop at\./);
  await at([95, 20, 50]);
  await previewIs(page, "extrude-panel", 500 * Math.PI);
  assert.equal(await page.textContent("#extrude-to-face"), "Face of Box 2");
  if (tap) await openPanel(page, "properties", true);
  await shot("picked");
  await ok("#extrude-ok", "extrude-panel");
  await stlIs(page, tap, 72000 + 60000, 500 * Math.PI, "the post 20 high");
  // Box 1 made 40 high: the post still ends level with Box 2's top.
  await page.click('#timeline [data-item="feature-1"]', { button: "right" });
  await until(page, () => document.getElementById("row-menu").open, null, "the item's menu");
  await page.click("#row-menu-edit");
  await until(page, () => document.getElementById("feature-edit")?.hidden === false, null, "Edit feature open");
  await page.fill("#edit-height", "40");
  await ok("#feature-edit-ok", "feature-edit");
  await stlIs(page, tap, 96000 + 60000, 250 * Math.PI, "Box 1 made 40 high");
};
const hole = async ({ page, press, shot, at, ok, tap }) => {
  await pickEnd(page, "extrude-ends", "to");
  await at([95, 20, 12]);
  await previewIs(page, "extrude-panel", 450 * Math.PI);
  await until(page, () => document.querySelector("#viewport").dataset.previewTint === "red", null, "the preview red");
  await shot("hole");
  await ok("#extrude-ok", "extrude-panel");
  await stlIs(page, tap, 72000 + 14400, -450 * Math.PI, "the hole 18 deep");
};
const wall = async ({ page, press, shot, at, ok, tap }) => {
  void at;
  await page.click('#extrude-operation input[value="cut"]');
  await pickEnd(page, "extrude-ends", "wall");
  await previewIs(page, "extrude-panel", 100 * Math.PI);
  await shot("wall");
  await ok("#extrude-ok", "extrude-panel");
  await stlIs(page, tap, 72000 - 43200, -75 * Math.PI, "one wall");
};
try {
  const files = [beside(50), beside(12), duct()];
  await Promise.all(
    [[1280, 800, false], [375, 667, true]].map(async (size) => {
      await check("a post up to a face, and after Box 1 grows", size, files[0], "", 4, post);
      await check("down to a face, a hole", size, files[1], "&combine", 4, hole);
      await check("through this wall only", size, files[2], "&combine", 4, wall);
    }),
  );
} finally {
  await browser.close();
  await server.close();
}
if (errors.length > 0) console.log(`not ok - page errors: ${errors.join("; ")}`), failed++;
process.exit(failed > 0 ? 1 : 0);
