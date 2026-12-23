// Browser check that the gingerbread house's parts follow each other (Ben 2026-12-22: he made its cake board taller and
// it swallowed the house; a changed door left its arch behind). Insert ▾ > Example models > Gingerbread house, then, as
// a person would: the board typed 40 mm tall in its panel, the wall's eave 100 typed as 130 and the door's half width 17
// typed as 21 in their sketches. After each, every item is built with no warning and the arch's sketch has gone where it
// should by hand: its outer sides 4 mm outside the door, 17 + 4 = 21 and then 21 + 4 = 25 mm from the middle. Then a
// corner of the snow is dragged: both its lines come along, and no other point moves.
// 1280 px with a mouse. Screenshots go to E2E_SHOTS when set. Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { launch } from "./browser.mjs";
import { preview } from "vite";

const server = await preview({ preview: { port: 5000, strictPort: true }, logLevel: "error" });
const browser = await launch();
const errors = [];
// Drawn without a graphics card each frame of 234 bodies is slow, and the kernel's answers wait between frames.
const LONG = 90000;
const shots = process.env.E2E_SHOTS;

const design = (page) => page.evaluate(() => JSON.parse(window.fissionTest.projectText()).workspaces.design);
const itemOf = async (page, name) => (await design(page)).timeline.features.find((f) => f.provenance.self.label === name).id;
const sketchOf = async (page, name) => {
  const d = await design(page);
  const id = d.timeline.features.find((f) => f.provenance.self.label === name).id;
  return d.sketches.find((s) => s.id === id);
};
async function rebuilt(page) {
  await page.waitForTimeout(100);
  await page.waitForFunction(() => !window.fissionTest.historyBusy() && document.querySelector("#viewport")?.dataset.rebuilding === "false", null, { timeout: LONG });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}
/** Nothing failed or warned, and every body still there. */
async function whole(page, what) {
  await rebuilt(page);
  const bad = await page.$$eval("#timeline li[data-failed], #timeline li[data-warned]", (l) => l.map((x) => x.dataset.item));
  assert.deepEqual(bad, [], `${what}: failed or warned`);
  assert.equal(await page.$$eval('#browser .tree-row[data-node^="body-"]', (l) => l.length), 234, `${what}: bodies`);
}
async function shot(page, name) {
  if (!shots) return;
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${shots}/linked-house-${name}.png` });
}
/** The arch's outer side's distance from the house's middle, as its sketch has it. */
const archHalf = async (page) => Math.max(...(await sketchOf(page, "Door arch sketch")).points.map((p) => p.x));
const openSketch = async (page, name) => {
  await page.locator(`#timeline li[data-item="${await itemOf(page, name)}"]`).dblclick();
  await page.waitForFunction(() => document.querySelector("#viewport").dataset.sketching === "true");
};
const finish = async (page) => {
  await page.click("#finish-sketch");
  await page.waitForFunction(() => document.querySelector("#viewport").dataset.sketching === "false");
};
/** The one distance of `from` mm in sketch `name` double-clicked and typed as `to`. */
async function retype(page, name, from, to) {
  const c = (await sketchOf(page, name)).constraints.filter((x) => x.kind === "distance" && x.value === from);
  assert.equal(c.length, 1, `one ${from} in ${name}`);
  await openSketch(page, name);
  // Sizes can lie over each other: the press goes to this one's own label.
  await page.locator(`[data-dimension="${c[0].id}"]`).dispatchEvent("dblclick");
  await page.waitForFunction(() => document.activeElement?.tagName === "INPUT");
  await page.keyboard.press("Control+A");
  await page.keyboard.type(String(to));
  await page.keyboard.press("Enter");
  await page.waitForFunction(([id, t]) => document.querySelector(`[data-dimension="${id}"]`)?.textContent?.includes(t), [c[0].id, String(to)], { timeout: LONG });
  await finish(page);
}

const sub = (a, b) => a.map((x, i) => x - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => a.map((x) => x / Math.sqrt(dot(a, a)));
/** Where the world point `p` is on the page. */
async function onScreen(page, p) {
  const cam = await page.evaluate(() => window.fissionTest.camera());
  const box = await page.locator("#viewport canvas").boundingBox();
  const forward = unit(sub(cam.target, cam.position));
  const right = unit(cross(forward, cam.up));
  const v = sub(p, cam.position);
  const t = dot(v, forward) * Math.tan(Math.PI / 8);
  return [box.x + ((dot(v, right) / (t * (box.width / box.height)) + 1) / 2) * box.width, box.y + ((1 - dot(v, cross(right, forward)) / t) / 2) * box.height];
}

let failed = 0;
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto("http://localhost:5000/?test-hooks#design");
  await page.locator("#start-hint").waitFor();
  await page.click("#insert");
  await page.click("#insert-example-gingerbread-house");
  await page.waitForFunction(() => document.querySelectorAll("#timeline li[data-item]").length === 247, null, { timeout: 60000 });
  await whole(page, "as inserted");
  assert.ok(Math.abs((await archHalf(page)) - 21) < 1e-6);
  await shot(page, "1-inserted");

  await page.locator(`#timeline li[data-item="${await itemOf(page, "Cake board")}"]`).click({ button: "right" });
  await page.click("#row-menu-edit");
  await page.fill("#edit-height", "40");
  await page.keyboard.press("Enter");
  await whole(page, "the board 40 mm tall");
  await shot(page, "2-board-40");

  await retype(page, "Front wall sketch", 100, 130);
  await whole(page, "the eave at 130");
  await shot(page, "3-eave-130");

  await retype(page, "Door sketch", 17, 21);
  await whole(page, "the door 42 wide");
  const half = await archHalf(page);
  assert.ok(Math.abs(half - 25) < 1e-6, `the arch reaches ${half}, not 25`);
  await shot(page, "4-door-42");

  // The snow's corner nearest the front, 40 mm up now: dragged 40 px down the page.
  const before = await sketchOf(page, "Snow blanket sketch");
  const corner = before.points.reduce((a, b) => (b.y < a.y ? b : a));
  await openSketch(page, "Snow blanket sketch");
  await page.click("#sketch-tool-select");
  await page.waitForTimeout(1200);
  const [x, y] = await onScreen(page, [corner.x, corner.y, 40]);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 40, { steps: 8 });
  await page.waitForTimeout(200);
  await shot(page, "5-corner-dragged");
  await page.mouse.up();
  await page.waitForFunction(([id, y]) => JSON.parse(window.fissionTest.projectText()).workspaces.design.sketches.some((s) => s.points.some((p) => p.id === id && p.y < y - 1)), [corner.id, corner.y], { timeout: LONG });
  const after = await sketchOf(page, "Snow blanket sketch");
  assert.equal(after.points.length, before.points.length);
  assert.deepEqual(after.curves, before.curves, "the same lines between the same points");
  const went = after.points.filter((p, i) => Math.hypot(p.x - before.points[i].x, p.y - before.points[i].y) > 1e-6).map((p) => p.id);
  assert.deepEqual(went, [corner.id], "only the corner moved");
  assert.equal(after.curves.filter((c) => c.start === corner.id || c.end === corner.id).length, 2, "two lines meet there");
  console.log("ok - the gingerbread house follows its board, walls and door, and a dragged corner keeps both its lines");
} catch (e) {
  failed++;
  console.log(`not ok - ${e.message}`);
} finally {
  await browser.close();
  await server.close();
}
const own = errors.filter((e) => !/favicon/.test(e));
if (own.length > 0) {
  failed++;
  console.log(`not ok - page errors\n  ${own.join("\n  ")}`);
}
if (failed > 0) process.exit(1);
