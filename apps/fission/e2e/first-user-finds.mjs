// Browser check of small things first-time users met (beginner runs, 22 Dec 2026), at 1366 × 700 with a mouse:
// 1. Fit in a sketch zooms and never turns it: with nothing drawn, and with a rectangle, which then fills more of the
//    view and stands whole inside it. It tipped the flat sketch into 3D, tiny.
// 2. Edit feature's Operation box shows its word (it was 18 px wide, only its arrow).
// 3. D in the sketch presses Dimension.
// Screenshots go to E2E_SHOTS when set. Port 4901. Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { launch, listenErrors } from "./browser.mjs";
import { preview } from "vite";
import { pickPlane } from "./start.mjs";

const server = await preview({ preview: { port: 4901, strictPort: true }, logLevel: "error" });
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;
const until = (page, fn, arg, what, timeout = 30000) => page.waitForFunction(fn, arg, { timeout }).catch(() => assert.fail(`${what}: timed out`));
async function fresh(query = "") {
  const context = await browser.newContext({ viewport: { width: 1366, height: 700 } });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  listenErrors(page, errors);
  await page.goto(`http://localhost:4901/?test-hooks${query}#design`);
  await page.locator("#start-hint").waitFor();
  return page;
}
/** The camera once two readings 150 ms apart agree to a micrometre (each frame jitters in the last bits). */
async function settled(page) {
  const read = () => page.evaluate(() => JSON.stringify(window.fissionTest.camera(), (_, v) => (typeof v === "number" ? Number(v.toFixed(3)) : v)));
  for (let was = await read(), i = 0; i < 40; i++) {
    await page.waitForTimeout(150);
    const now = await read();
    if (now === was) return JSON.parse(now);
    was = now;
  }
  assert.fail("the camera never settled");
}
/** Looking straight down on the XY plane: the camera right over its target. */
const topDown = (cam, what) => {
  const [x, y, z] = [0, 1, 2].map((i) => cam.position[i] - cam.target[i]);
  assert.ok(z > 0 && Math.hypot(x, y) < 1e-3 * z, `${what}: ${JSON.stringify(cam)}`);
  return z;
};

try {
  let page = await fresh();
  await page.click("#create-sketch");
  await pickPlane(page, "XY");
  await until(page, () => document.querySelector("#viewport").dataset.sketching === "true", null, "sketching");
  topDown(await settled(page), "the sketch is looked at square on");
  await page.click("[data-view=fit]");
  topDown(await settled(page), "Fit with nothing drawn");
  await page.keyboard.press("r");
  const box = await page.locator("#viewport canvas").boundingBox();
  await page.mouse.click(box.x + 600, box.y + 200);
  await page.mouse.move(box.x + 640, box.y + 230);
  await page.mouse.click(box.x + 650, box.y + 240);
  await until(page, () => /4 lines/.test(document.querySelector("#sketch-panel").textContent), null, "a rectangle");
  const far = topDown(await settled(page), "drawn");
  await page.click("[data-view=fit]");
  const near = topDown(await settled(page), "Fit with a rectangle");
  assert.ok(near < far / 2, `a small rectangle is zoomed to: ${far} mm away, then ${near}`);
  if (shots) await page.screenshot({ path: `${shots}/first-user-fit.png` });
  await page.keyboard.press("d");
  await until(page, () => document.getElementById("sketch-tool-dimension").getAttribute("aria-pressed") === "true", null, "D is Dimension");
  await page.context().close();
  console.log("ok - Fit never tips a sketch, and D is Dimension");

  page = await fresh("&combine");
  await page.setInputFiles("#open-file", { name: "a.spindle", mimeType: "application/json", buffer: readFileSync(new URL("./cut-names-bodies.spindle", import.meta.url)) });
  await until(page, () => document.querySelectorAll("#timeline li[data-item]").length === 4, null, "the file opened");
  await until(page, () => document.querySelector("#viewport").dataset.rebuilding === "false", null, "built");
  await page.click("#extrude");
  await until(page, () => /closed outline/.test(document.getElementById("extrude-status").textContent), null, "Sketch 1 chosen");
  await page.click('#extrude-operation input[value="cut"]');
  await page.fill("#extrude-distance", "-5");
  await until(page, () => !document.getElementById("extrude-ok").disabled, null, "OK on");
  await page.click("#extrude-ok");
  await until(page, () => document.querySelectorAll("#timeline li[data-item]").length === 5, null, "recorded");
  await page.locator("#timeline li[data-item]").last().dblclick();
  const operation = page.locator("#edit-operation");
  await operation.waitFor();
  const { width } = await operation.boundingBox();
  assert.ok(width >= 90, `the Operation box is ${width} px wide`);
  if (shots) await page.screenshot({ path: `${shots}/first-user-operation.png` });
  console.log("ok - Edit Extrude's Operation can be read");
  assert.deepEqual(errors, []);
  console.log("first-user-finds: ok");
} finally {
  await browser.close();
  await server.close();
}
