// Browser check: a projected edge deleted beside a Point of the sketch's own (lost work hunt 2026-12-22, bug-reports #60).
// By hand: a box, a sketch on the ground plane, a Point on the box's corner (40, 30), the box's edges projected,
// the left one deleted, Finish Sketch, wait for Saved, reload. The point went with the edge unsaid, and after the reload an
// empty new project was there ("Couldn't open the last project"). Rules:
// L1: the point stays when the edge goes, and after a reload the box and the sketch are there with the point.
// L2: a file already saved by the fault (the pin left, its point gone) opens, box and sketch, with nothing red.
// Run with `npm run e2e` (after `npm run build`). Screenshots go to E2E_SHOTS when set.
import assert from "node:assert/strict";
import { preview } from "vite";
import { chosen, launch, listenErrors } from "./browser.mjs";
import { closePanels, startWithBox } from "./start.mjs";

const PORT = 4974;
const server = await preview({ ...(process.env.E2E_DIST ? { build: { outDir: process.env.E2E_DIST } } : {}), preview: { port: PORT, strictPort: true }, logLevel: "error" });
const url = `http://localhost:${PORT}/?test-hooks#design`;
const browser = await launch();
const shots = process.env.E2E_SHOTS;

const until = (page, fn, arg, what, timeout = 20000) => page.waitForFunction(fn, arg, { timeout }).catch(() => assert.fail(`${what}: timed out`));
const items = (page) => page.$$eval("#timeline li[data-item]", (l) => l.map((li) => li.dataset.item));
const calm = (page) => until(page, () => document.querySelector("#viewport")?.dataset.rebuilding === "false" && !window.fissionTest.historyBusy() && document.querySelector("#save-status")?.dataset.state === "saved", null, "rebuilt and saved");
/** The sketch's points on screen, "x,y" each, as the view says them (a corner two projected edges share is there twice). */
const points = (page) => page.evaluate(() => (document.querySelector("#viewport").dataset.sketchPoints || "").split(" ").filter(Boolean));
const untilPoints = (page, n, what) => until(page, (k) => (document.querySelector("#viewport").dataset.sketchPoints || "").split(" ").filter(Boolean).length === k, n, what);

const T = Math.tan(Math.PI / 8); // the camera sees 45 degrees top to bottom
const sub = (a, b) => a.map((x, i) => x - b[i]);
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => a.map((x) => x / Math.sqrt(dot(a, a)));
/** The camera once it stands still. */
async function settle(page) {
  let last = null;
  for (let i = 0; i < 100; i++) {
    await page.waitForTimeout(100);
    const now = await page.evaluate(() => window.fissionTest.camera());
    if (last && [...now.position, ...now.target].every((x, k) => Math.abs(x - [...last.position, ...last.target][k]) < 1e-6)) return now;
    last = now;
  }
  assert.fail("the camera never settled");
}
/** Clicks the world point `p`. */
async function at(page, p) {
  await closePanels(page, false);
  const cam = await settle(page);
  const box = await page.locator("#viewport canvas").boundingBox();
  const forward = unit(sub(cam.target, cam.position));
  const right = unit(cross(forward, cam.up));
  const up = cross(right, forward);
  const v = sub(p, cam.position);
  await page.mouse.click(box.x + ((dot(v, right) / (dot(v, forward) * T * (box.width / box.height)) + 1) / 2) * box.width, box.y + ((1 - dot(v, up) / (dot(v, forward) * T)) / 2) * box.height);
}

async function check(name, fn) {
  if (!chosen(name, (only, n) => n.startsWith(only))) return;
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const errors = [];
  listenErrors(page, errors);
  await page.goto(url);
  await fn(page);
  if (shots) await page.screenshot({ path: `${shots}/${name.slice(0, 2)}.png` });
  assert.deepEqual(errors, [], name);
  await context.close();
  console.log(`ok ${name}`);
}

await check("L1: the point stays, and the project is there after a reload", async (page) => {
  await startWithBox(page);
  await page.click("#create-sketch");
  await settle(page);
  await page.click("#sketch-plane-XY");
  await until(page, () => document.querySelectorAll("#timeline li[data-item]").length === 2, null, "the sketch");
  await page.click("#sketch-create");
  await page.click("#sketch-menu-point");
  await at(page, [40, 30, 0]);
  await untilPoints(page, 1, "the point drawn");
  await page.keyboard.press("p");
  await at(page, [0, 15, 0]);
  // The click takes the box's bottom face: its four edges, two ends each.
  await untilPoints(page, 1 + 4 * 2, "the four edges projected");
  await page.click("#sketch-tool-select");
  await at(page, [0, 15, 0]);
  await page.waitForTimeout(300);
  await page.keyboard.press("Delete");
  await untilPoints(page, 1 + 3 * 2, "the point and three edges left once one edge is deleted");
  assert.equal((await points(page))[0], "40,30", "the point drawn is where it was");
  await page.click("#finish-sketch");
  await calm(page);
  const before = await items(page);
  assert.equal(before.length, 2);
  await page.reload();
  await until(page, () => document.querySelectorAll("#timeline li[data-item]").length === 2, null, "the project after the reload");
  await calm(page);
  assert.deepEqual(await items(page), before);
  assert.equal(await page.textContent("#volume"), "24,000 mm³");
});

const box = { dependsOn: [], id: "feature-1", intent: { parameters: { width: 40, depth: 30, height: 20 }, summary: "Box: 40 × 30 × 20 mm", type: "box" }, provenance: { from: [], self: { id: "feature-1", label: "Box 1", workspace: "design" } }, suppressed: false };
const sketch = { dependsOn: ["feature-1"], id: "sketch-2", intent: { parameters: { plane: "XY" }, summary: "Sketch 1 on XY", type: "sketch" }, provenance: { from: [], self: { id: "sketch-2", label: "Sketch 1", workspace: "design" } }, suppressed: false };
/** What the fault stored: the point-3 the pin names is gone, its pin and the box it was on are not. */
const design = { nextId: 8, profiles: [], sketches: [{ id: "sketch-2", points: [], curves: [], constraints: [], pins: [{ point: "point-3", kind: "endpoint", name: "back+bottom&back+right&bottom+right", feature: "feature-1" }] }], version: 31, timeline: { features: [box, sketch] } };
const spoiled = { formatVersion: 2, links: [], materials: [], name: "Spoiled", units: { length: "mm" }, workspaces: { design } };

await check("L2: a file already saved by the fault opens", async (page) => {
  await page.locator("#start-hint").waitFor();
  await page.setInputFiles("#open-file", { name: "spoiled.spindle", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(spoiled)) });
  await until(page, () => document.querySelectorAll("#timeline li[data-item]").length === 2, null, "the file open");
  await calm(page);
  assert.deepEqual(await items(page), ["feature-1", "sketch-2"]);
  assert.equal(await page.textContent("#volume"), "24,000 mm³");
  assert.equal(await page.locator("#timeline li[data-item].failed, #timeline li[data-item][data-state=failed]").count(), 0, "nothing red");
});

await browser.close();
await server.close();
