// Browser check of an outline left open by a small gap (Ben 2026-12-22). The design, `sketch-gap.spindle`: a 40 × 30
// plate 5 thick from Sketch 1, whose corner at (40, 30) has come apart: one side ends there, the next starts at
// (39.87654321987654, 30.15), so by hand the gap is √(0.12345678² + 0.15²) = 0.194 mm. The plate keeps its last shape
// and the warning offers "Show the 0.194 mm gap in Sketch 1": pressed, the sketch opens with the Select tool, zoomed in
// until the gap is over 100 px wide, and the sketch panel offers the same. With nothing selected the panel names the
// body its numbers are for. No message has a number of more than three decimals. 1280 px with a mouse and 375 px with
// taps. Screenshots go to E2E_SHOTS when set. Run with `npm run e2e` (after `npm run build`).
import { closePanels, openPanel } from "./start.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { launch } from "./browser.mjs";
import { preview } from "vite";

const server = await preview({ preview: { port: 5001, strictPort: true }, logLevel: "error" });
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;
const project = readFileSync(new URL("./sketch-gap.spindle", import.meta.url));
const LABEL = "Show the 0.194 mm gap";
const PLAIN = /\d\.\d{4,}/;

/** Pixels a millimetre covers at the point the camera looks at. */
const pixelsPerMm = (page) =>
  page.evaluate(() => {
    const { position, target } = window.fissionTest.camera();
    const far = Math.hypot(...position.map((x, i) => x - target[i]));
    return document.querySelector("#viewport canvas").getBoundingClientRect().height / (2 * far * Math.tan(Math.PI / 8));
  });

let failed = 0;
for (const [width, height, tap] of [[1280, 800, false], [375, 667, true]]) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: tap, isMobile: tap, reducedMotion: "reduce" });
  const page = await context.newPage();
  const press = (sel) => page.locator(sel).evaluate((b) => b.click());
  try {
    await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await page.goto("http://localhost:5001/?test-hooks#design");
    await page.locator("#start-hint").waitFor();
    await page.setInputFiles("#open-file", { name: "sketch-gap.spindle", mimeType: "application/json", buffer: project });
    await page.waitForFunction(() => !document.querySelector("#kept-gap")?.hidden, null, { timeout: 15000 });
    assert.equal(await page.textContent("#kept-gap"), `${LABEL} in Sketch 1`);
    const warning = await page.textContent("#kept-warning");
    assert.match(warning, /Sketch 1 has no closed outline/);
    assert.doesNotMatch(warning, PLAIN);
    assert.equal(await page.textContent("#panel-title"), "Extrude 1");
    assert.match(await page.textContent("#selection-empty"), /^The last shape you made\. Pick a face, edge or body/);
    if (shots) await page.screenshot({ path: `${shots}/sketch-gap-${width}-1-warning.png` });
    // On a phone the panel is in its sheet, on a wide screen folded to its tab until opened.
    if (!tap && (await page.locator("#properties[data-folded]").count()) > 0) await page.click("#properties-handle");
    if (tap) await press("#kept-gap");
    else await page.click("#kept-gap");
    await page.waitForFunction(() => document.querySelector("#viewport").dataset.sketching === "true");
    await page.waitForFunction((l) => document.querySelector("#sketch-gap")?.textContent === l && !document.querySelector("#sketch-gap").hidden, LABEL);
    assert.doesNotMatch(await page.textContent("#sketch-status"), PLAIN);
    const wide = 0.194 * (await pixelsPerMm(page));
    assert.ok(wide > (tap ? 50 : 100), `the gap is ${wide} px wide`);
    const { target } = await page.evaluate(() => window.fissionTest.camera());
    assert.ok(Math.hypot(target[0] - 39.938, target[1] - 30.075) < 0.01, `looking at ${target}`);
    await page.waitForTimeout(300);
    if (shots) await page.screenshot({ path: `${shots}/sketch-gap-${width}-2-gap.png` });
    // Look at goes back to the whole sketch; the panel's own button zooms in again.
    await closePanels(page, tap);
    await press('[data-view="look-at"]');
    await page.waitForFunction(() => { const c = window.fissionTest.camera(); return Math.hypot(...c.position.map((x, i) => x - c.target[i])) > 20; });
    await openPanel(page, "properties", tap);
    await press("#sketch-gap");
    await page.waitForFunction(() => { const c = window.fissionTest.camera(); return Math.hypot(...c.position.map((x, i) => x - c.target[i])) < 5; });
    console.log(`ok - ${width} px: a warning about an open outline goes to its gap`);
  } catch (e) {
    failed++;
    console.log(`not ok - ${width} px: ${e.message}`);
    if (shots) await page.screenshot({ path: `${shots}/sketch-gap-${width}-failed.png` });
  } finally {
    await context.close();
  }
}
await browser.close();
await server.close();
const own = errors.filter((e) => !/favicon/.test(e));
if (own.length > 0) {
  failed++;
  console.log(`not ok - page errors\n  ${own.join("\n  ")}`);
}
if (failed > 0) process.exit(1);
