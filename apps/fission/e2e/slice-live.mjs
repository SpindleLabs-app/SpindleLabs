// Browser check of SliceLab's live result (Ben's rule, 16 Dec 2026: every change previews its end result), in a real
// Chromium on the real kernel, at 1280 px with the mouse and 375 px with taps:
// - With the box on the plate, picking Detailed (0.16 mm) clears the old words at once, says it is working them out, and
//   then shows 125 layers (20 mm / 0.16 mm) with the cost line, without Slice being pressed: one slice sent to the engine.
// - Pressing Slice then says exactly the same words and cost.
// - Stepping Infill through three values quickly sends one slice, for the last.
// - Preview opens on the live result with no second slice sent, and its heading says the same 125 layers.
// - Nothing runs off the side at 375 px; screenshots (SHOTS=<dir>) of the working words and the live result at both widths.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { preview } from "vite";
import { chosen, launch, listenErrors } from "./browser.mjs";
import { openSlice, pick } from "./slice-page-lib.mjs";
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
const WORKING = "Working out the layers, plastic and time for these settings…";
const status = (page) => page.textContent("#slice-page-status");
const until = (page, fn, arg, what, timeout = 60000) => page.waitForFunction(fn, arg, { timeout }).catch(async () => assert.fail(`${what}: timed out; the words say "${await status(page)}"`));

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
  await check(`${width} px${tap ? ", taps" : ""}: a changed setting shows its real result by itself, the same as Slice's; quick changes slice once; Preview reuses it`, async () => {
    const { context, page } = await newPage(width, tap);
    try {
      await startWithBox(page);
      await openSlice(page, tap);
      assert.equal(await status(page), "", "nothing before a change");
      assert.deepEqual(await slices(page), [], "and nothing sliced on opening");
      await pick(page, "quality", "0.16");
      assert.equal(await status(page), WORKING, "the working words at once");
      // The line at the top of the panel says so too, in sight beside the setting just changed (the words are under the buttons).
      assert.equal(await page.textContent("#slice-page-live"), "Working out the result…");
      const inSight = () => page.$eval("#slice-page-live", (e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth; });
      if (!tap) assert.ok(await inSight(), "the live line is on screen with the settings");
      if (shots) await page.screenshot({ path: `${shots}/slice-live-working-${width}.png` });
      await until(page, () => /^125 layers, /.test(document.getElementById("slice-page-status")?.textContent ?? ""), null, "the live result saying 125 layers (20 / 0.16)");
      assert.equal(await page.isVisible("#slice-page-cost"), true, "the cost line with it");
      const live = { words: await status(page), cost: await page.textContent("#slice-page-cost-words") };
      assert.equal(await page.textContent("#slice-page-live"), live.cost, "the line at the top is the result's plastic, money and time");
      const sent = await slices(page);
      assert.equal(sent.length, 1, `one slice: ${JSON.stringify(sent)}`);
      assert.equal(sent[0].op, "print_file_stl", "the P1S's file's own slice, as Slice does");
      assert.equal(sent[0].layerHeight, 0.16);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(over <= 0, `${over} px runs off the side`);
      if (shots) {
        await page.locator("#slice-page-status").scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${shots}/slice-live-result-${width}.png` });
      }
      // Slice says exactly the same.
      await (tap ? page.tap("#slice-page-slice") : page.click("#slice-page-slice"));
      await until(page, () => !document.getElementById("slice-page-slice").disabled && /layers/.test(document.getElementById("slice-page-status").textContent), null, "Slice done");
      assert.deepEqual({ words: await status(page), cost: await page.textContent("#slice-page-cost-words") }, live, "Slice's own result is the live one");
      // Stepping Infill through three values quickly: one slice, for the last.
      const before = (await slices(page)).length;
      for (const v of ["20", "25", "40"]) await pick(page, "infill", v);
      await until(page, () => /^\d+ layers, /.test(document.getElementById("slice-page-status")?.textContent ?? ""), null, "the infill's live result");
      const after = (await slices(page)).slice(before);
      assert.equal(after.length, 1, `one slice for three quick changes: ${JSON.stringify(after)}`);
      assert.equal(after[0].infill, 40);
      // Preview opens on the live result: no second slice, and its heading says the same layers.
      const words = await status(page);
      const n = (await slices(page)).length;
      await (tap ? page.tap("#slice-page-preview") : page.click("#slice-page-preview"));
      await page.waitForSelector("#print-preview[open] #print-preview-view canvas", { timeout: 30000 });
      assert.equal((await slices(page)).length, n, "Preview sent no slice");
      const heading = await page.textContent("#print-preview .print-preview-head");
      assert.ok(heading.includes(words.match(/^\d+ layers/)[0]), `the preview says ${words.match(/^\d+ layers/)[0]}: ${heading}`);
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
