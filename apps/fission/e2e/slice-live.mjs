// Browser check of SliceLab's live result (Ben's rule, 16 Dec 2026: every change previews its end result), in a real
// Chromium on the real kernel, at 1280 px with the mouse and 375 px with taps:
// - With the box on the plate, opening the page slices it once by itself (100 layers); picking Detailed (0.16 mm) clears
//   the old numbers at once, says it is working them out, and then shows 125 layers (20 mm / 0.16 mm) with the cost line:
//   one slice more sent to the engine.
// - Saving the file then leaves exactly the same numbers on the card.
// - Stepping Infill through three values quickly sends one slice, for the last.
// - Preview opens on the live result with no second slice sent, and its heading says the same 125 layers.
// - Nothing runs off the side at 375 px; screenshots (SHOTS=<dir>) of the working words and the live result at both widths.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { preview } from "vite";
import { chosen, launch, listenErrors } from "./browser.mjs";
import { cardOf, landed, openSlice, pick } from "./slice-page-lib.mjs";
import { startWithBox } from "./start.mjs";

const DIST = process.env.E2E_DIST ? process.env.E2E_DIST.replace(/\/?$/, "/") : fileURLToPath(new URL("../dist/", import.meta.url));
if (!existsSync(DIST + "index.html")) throw new Error("build the app first (npm run build)");
const PORT = 4631;
const server = await preview({ build: { outDir: DIST }, preview: { port: PORT, strictPort: true }, logLevel: "error" });
const url = `http://localhost:${PORT}/`;
const browser = await launch();
const shots = process.env.SHOTS;
const errors = [];
let failed = 0;
async function check(name, fn) {
  if (!chosen(name)) return;
  try {
    await fn();
    console.log(`ok - ${name}`);
  } catch (e) {
    failed++;
    console.log(`not ok - ${name}\n  ${(e.stack ?? String(e)).split("\n").join("\n  ")}`);
  }
}
const WORKING = "Working out time and plastic…";

async function newPage(width, tap) {
  const context = await browser.newContext({ viewport: { width, height: tap ? 667 : 800 }, hasTouch: tap, isMobile: tap });
  const page = await context.newPage();
  listenErrors(page, errors);
  await page.addInitScript(() => {
    localStorage.setItem("spindlelabs.slice.settings-open", "open"); // the printer settings start closed; this check uses them
    // Counts the slices sent to the kernel's worker, to tell a live result reused from a second slice.
    window.__slices = [];
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (m, ...rest) {
      if (m && (m.op === "print_file_stl" || m.op === "slice_stl")) window.__slices.push({ op: m.op, layerHeight: m.args?.[1], infill: m.args?.[3] });
      return send.call(this, m, ...rest);
    };
  });
  await page.goto(url + "#design");
  return { context, page };
}
const slices = (page) => page.evaluate(() => window.__slices);

for (const [width, tap] of [[1280, false], [375, true]]) {
  await check(`${width} px${tap ? ", taps" : ""}: opening and a changed setting each show their real result by itself, the saved file's own; quick changes slice once; Preview reuses it`, async () => {
    const { context, page } = await newPage(width, tap);
    try {
      await startWithBox(page);
      await openSlice(page, tap);
      assert.equal((await landed(page)).layers, 100, "sliced by itself on opening (20 / 0.2)");
      assert.equal((await slices(page)).length, 1, "once");
      await pick(page, "quality", "0.16");
      const at = await cardOf(page);
      assert.deepEqual([at.state, at.main, at.layers, at.cost, at.offers], ["working", WORKING, null, null, null], "the old numbers gone and the working words there, at once");
      if (shots) await page.screenshot({ path: `${shots}/slice-live-working-${width}.png` });
      const live = await landed(page);
      assert.equal(live.layers, 125, "20 / 0.16");
      assert.match(live.main, /^\d+ min \d+(\.\d)? g of PLA$/);
      assert.match(live.cost, /^A\$\d+\.\d\d$/, "the cost with it");
      const sent = (await slices(page)).slice(1);
      assert.equal(sent.length, 1, `one slice: ${JSON.stringify(sent)}`);
      assert.equal(sent[0].op, "print_file_stl", "the P1S's file's own slice");
      assert.equal(sent[0].layerHeight, 0.16);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(over <= 0, `${over} px runs off the side`);
      if (shots) await page.screenshot({ path: `${shots}/slice-live-result-${width}.png` });
      // The file saved is the one the card is about.
      await Promise.all([page.waitForEvent("download"), tap ? page.tap("#slice-page-download") : page.click("#slice-page-download")]);
      const saved = await landed(page);
      assert.match(saved.said, /^Saved /);
      assert.deepEqual({ ...saved, said: "" }, live, "the saved file's own numbers are the live ones");
      // Stepping Infill through three values quickly: one slice, for the last.
      const before = (await slices(page)).length;
      for (const v of ["20", "25", "40"]) await pick(page, "infill", v);
      const filled = await landed(page);
      const after = (await slices(page)).slice(before);
      assert.equal(after.length, 1, `one slice for three quick changes: ${JSON.stringify(after)}`);
      assert.equal(after[0].infill, 40);
      // Preview opens on the live result: no second slice, and its heading says the same layers, plastic and time.
      const n = (await slices(page)).length;
      await (tap ? page.tap("#slice-page-preview") : page.click("#slice-page-preview"));
      await page.waitForSelector("#print-preview[open] #print-preview-view canvas", { timeout: 30000 });
      assert.equal((await slices(page)).length, n, "Preview sent no slice");
      const [time, plastic] = /^(\d+ min) (.* g of PLA)$/.exec(filled.main).slice(1);
      const heading = await page.textContent("#print-preview-words");
      assert.ok(heading.startsWith(`${filled.layers} layers, ${plastic} `) && heading.includes(`about ${time} of printing`), `the preview says ${JSON.stringify(filled)}: ${heading}`);
      if (shots) await page.screenshot({ path: `${shots}/slice-live-preview-${width}.png` });
    } finally {
      await context.close();
    }
  });
}

assert.deepEqual(errors, [], "no page errors");
await browser.close();
await server.close();
if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
