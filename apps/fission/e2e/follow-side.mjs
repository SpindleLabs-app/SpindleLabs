// Browser check that a part dimensioned from a body's corner stays on its side of it (bug-reports #42). The design,
// `follow-side.spindle`: a 100 × 40 × 5 plate and a peg on its top, its centre dimensioned 10 mm in from the plate's
// right corner. The plate's 100 double-clicked and typed as 80: by hand the peg's centre goes from x 90 to 80 − 10 = 70.
// (It used to land at 90, 10 mm outside the plate, with no warning.) Undone, it is back at 90; typed as 200, at 190.
// 1280 px with a mouse. Screenshots go to E2E_SHOTS when set. Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { launch } from "./browser.mjs";
import { preview } from "vite";

const server = await preview({ preview: { port: 4999, strictPort: true }, logLevel: "error" });
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;
const project = readFileSync(new URL("./follow-side.spindle", import.meta.url));
const PLATE = { sketch: "sketch-1", width: "constraint-15" };
const PEG = "sketch-18";

/** The rebuild after whatever was just done has landed. */
async function rebuilt(page) {
  await page.waitForFunction(() => !window.fissionTest.historyBusy() && document.querySelector("#viewport")?.dataset.rebuilding === "false", null, { timeout: 15000 });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}
/** Where the project has the peg's centre across the plate, and every item failed or warned on the bar. */
const peg = (page) => page.evaluate((id) => {
  const s = JSON.parse(window.fissionTest.projectText()).workspaces.design.sketches.find((x) => x.id === id);
  const centre = s.curves.find((c) => c.kind === "circle").centre;
  return { x: s.points.find((p) => p.id === centre).x, bad: document.querySelectorAll("#timeline li[data-failed], #timeline li[data-warned]").length };
}, PEG);
/** Waits until the peg's centre is at `x` with nothing failed or warned. */
async function pegAt(page, x, what) {
  let now;
  for (let i = 0; i < 100; i++) {
    now = await peg(page);
    if (Math.abs(now.x - x) < 1e-6 && now.bad === 0) return;
    await page.waitForTimeout(50);
  }
  assert.fail(`${what}: the peg is at ${now.x}, not ${x}, ${now.bad} items failed or warned`);
}
/** The plate's width typed as `mm` the way a person does it. */
async function widthTo(page, mm) {
  await page.locator(`#timeline li[data-item="${PLATE.sketch}"]`).dblclick();
  const size = page.locator(`[data-dimension="${PLATE.width}"]`);
  await size.waitFor();
  await size.dblclick({ force: true }); // the open Line tool lets presses through a number to the sketch, and hears a double-click on it all the same
  await page.waitForFunction(() => document.activeElement?.tagName === "INPUT");
  await page.keyboard.press("Control+A");
  await page.keyboard.type(String(mm));
  await page.keyboard.press("Enter");
  await page.waitForFunction(([id, t]) => document.querySelector(`[data-dimension="${id}"]`)?.textContent?.includes(t), [PLATE.width, String(mm)]);
  await page.click("#finish-sketch");
  await page.waitForFunction(() => document.querySelector("#viewport").dataset.sketching === "false");
  await rebuilt(page);
}

let failed = 0;
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto("http://localhost:4999/?test-hooks#design");
  await page.locator("#start-hint").waitFor();
  await page.setInputFiles("#open-file", { name: "follow-side.spindle", mimeType: "application/json", buffer: project });
  await page.waitForFunction(() => document.querySelectorAll("#timeline li[data-item]").length === 4, null, { timeout: 15000 });
  await rebuilt(page);
  await pegAt(page, 90, "as opened");
  await widthTo(page, 80);
  if (shots) await page.screenshot({ path: `${shots}/follow-side-80.png` });
  await pegAt(page, 70, "the plate 80 wide");
  await page.keyboard.press("Control+Z");
  await rebuilt(page);
  await pegAt(page, 90, "undone");
  await widthTo(page, 200);
  await pegAt(page, 190, "the plate 200 wide");
  console.log("ok - a peg 10 mm in from a plate's corner stays 10 mm in when the plate is typed 80, then 200 wide");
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
