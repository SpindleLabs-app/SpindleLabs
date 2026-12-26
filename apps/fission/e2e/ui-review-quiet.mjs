// Browser check of the UI review's batch 2 small fixes (10 Dec 2026), in a real Chromium on the built app (`npm run build`
// first; `node e2e/ui-review-quiet.mjs`).
// - DesignLab, 1280 x 800 and 375 x 740: in an empty design the panel's title and its one line on how to make a shape
//   show at rest, go while Create sketch's panel is open (selection-quiet.css), and come back after Escape.
// - The sketch panel: the snapping help is folded under "How points snap" (closed, its words still in the page), and
//   opens with a click; "Snap to grid"'s box sits at the start of its line, beside its words.
//   The Grid box is in the app's own font with equal-width figures, not monospace.
// - LaserLab (?laser): the empty bed has its own words and no "Open a PNG or JPEG to start" over it (image-empty.css).
// - LaserLab at 375 px: with the Properties sheet open the bed's "Nothing to cut yet" words go (the sheet says the same,
//   and on the bed they sat under the lifted Undo row, laser-flat-note.css); with it shut they are back.
// With BREAK=1 the selection-quiet class is taken off first (the deliberate break): the first check fails. With
// BREAK=note the bed's words are kept under an open sheet: the LaserLab phone check fails.
// Screenshots go to E2E_SHOTS when set.
import assert from "node:assert/strict";
import { preview } from "vite";
import { chosen, launch, listenErrors } from "./browser.mjs";
import { openPanel, pressUntil, switchTo } from "./start.mjs";

const PORT = 4672;
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: "error" });
const browser = await launch();
const shots = process.env.E2E_SHOTS;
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
async function open(width, height, flags = "") {
  const phone = width <= 640;
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  listenErrors(page, errors);
  await page.goto(`http://localhost:${PORT}/?${flags}test-hooks#design`);
  await page.locator("#start-hint").waitFor();
  if (process.env.BREAK === "note") await page.addStyleTag({ content: "#workspace .laser-flat .laser-flat-marks .laser-flat-note:not(#none) { display: inline !important; }" });
  else if (process.env.BREAK) await page.evaluate(() => document.querySelectorAll(".selection-quiet").forEach((e) => e.classList.remove("selection-quiet")));
  return { page, context, phone };
}
/** Opens Properties: the sheet on a phone, the folded card on a wide screen (properties-fold.ts starts it folded). */
async function unfold(page, phone) {
  await openPanel(page, "properties", phone);
  if (!phone && (await page.$eval("#properties", (p) => p.hasAttribute("data-folded")))) await page.click("#properties-handle");
}
/** Whether the panel's title and the line on how to make a shape are shown (laid out at all, scrolled into sight or not). */
const selection = (page) => page.evaluate(() => {
  const p = document.querySelector("#no-part");
  const h = document.querySelector("#panel-title");
  return { heading: h.textContent === "No body yet" && h.getClientRects().length > 0, empty: p.getClientRects().length > 0 };
});

for (const [w, h] of [[1280, 800], [375, 740]]) {
  await check(`${w}: the panel's "No body yet" goes while Create sketch is open and comes back after`, async () => {
    const { page, context, phone } = await open(w, h);
    await unfold(page, phone);
    assert.deepEqual(await selection(page), { heading: true, empty: true }, "at rest, nothing selected: both shown");
    await (phone ? page.tap("#create-sketch") : page.click("#create-sketch"));
    await page.waitForFunction(() => document.querySelector("#sketch-panel")?.hidden === false);
    await unfold(page, phone);
    await page.waitForTimeout(200);
    assert.deepEqual(await selection(page), { heading: false, empty: false }, "Create sketch open: both left out");
    if (shots) await page.screenshot({ path: `${shots}/quiet-plane-${w}.png` });
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.querySelector("#sketch-panel")?.hidden === true);
    await unfold(page, phone);
    assert.deepEqual(await selection(page), { heading: true, empty: true }, "after Escape: both back");
    await context.close();
  });
}

await check("1280: the snapping help folds under How points snap; Snap to grid's box is beside its words", async () => {
  const { page, context } = await open(1280, 800);
  await page.click("#create-sketch");
  await page.click("#sketch-plane-XY");
  await page.locator("#sketch-grid-snap").waitFor();
  const before = await page.evaluate(() => ({ open: document.querySelector(".sketch-snap-more").open, shown: document.querySelector("#sketch-snap-help").checkVisibility(), words: /where you click/.test(document.querySelector("#sketch-snap-help").textContent) }));
  assert.deepEqual(before, { open: false, shown: false, words: true }, "folded, its words still in the page");
  const box = await page.evaluate(() => {
    const l = document.querySelector("label:has(#sketch-grid-snap)"), i = l.querySelector("input");
    const lr = l.getBoundingClientRect(), ir = i.getBoundingClientRect();
    return { atStart: ir.left - lr.left <= 5 /* the box's own 3-4 px margin; stretched it sat ~80 px in */, narrow: ir.width <= 30 };
  });
  assert.deepEqual(box, { atStart: true, narrow: true }, "the tick box at its line's start");
  // The number boxes in the app's own font, not monospace (theme.css "label input"), figures of equal width.
  const font = await page.$eval("#sketch-grid", (i) => [getComputedStyle(i).fontFamily, getComputedStyle(i).fontVariantNumeric, getComputedStyle(document.body).fontFamily]);
  assert.deepEqual(font, [font[2], "tabular-nums", font[2]], "the Grid box in the body's font");
  await page.click(".sketch-snap-more > summary");
  assert.equal(await page.isVisible("#sketch-snap-help"), true, "a click opens the snapping help");
  if (shots) await page.screenshot({ path: `${shots}/quiet-sketch-1280.png` });
  await context.close();
});

for (const [w, h] of [[1280, 800], [375, 740]]) {
  await check(`${w}: LaserLab's empty bed has no PNG prompt over it`, async () => {
    const { page, context, phone } = await open(w, h, "laser&");
    await switchTo(page, "laser", phone);
    await page.waitForFunction(() => document.querySelector(".laser-flat") !== null && document.querySelector(".laser-page-words") !== null);
    const seen = await page.evaluate(() => {
      const v = document.querySelector(".image-empty");
      return { view: v !== null, prompt: v === null ? null : getComputedStyle(v, "::after").content, words: document.querySelector(".laser-page-words").textContent.startsWith("Nothing to cut yet") };
    });
    // The view is the 2D one (image-empty on it) but the prompt is gone; the bed's own words stay.
    assert.deepEqual(seen, { view: true, prompt: "none", words: true });
    if (shots) await page.screenshot({ path: `${shots}/quiet-laser-${w}.png` });
    if (phone) {
      // The bed's words: none under the open sheet's lifted Undo row; back once the sheet is shut.
      const notes = () => page.evaluate(() => [...document.querySelectorAll(".laser-flat text.laser-flat-note")].filter((t) => t.getBoundingClientRect().height > 0).map((t) => t.textContent));
      await openPanel(page, "properties", true);
      assert.deepEqual(await notes(), [], "no bed words while the sheet (which says them) is open");
      if (shots) await page.screenshot({ path: `${shots}/quiet-laser-sheet-${w}.png` });
      await pressUntil(page, "#properties-toggle", "false", true);
      assert.deepEqual(await notes(), ["Nothing to cut yet.", "Closed sketches from DesignLab appear here."], "the bed says it with the sheet shut");
    }
    await context.close();
  });
}

assert.deepEqual(errors, [], "no page or console errors");
await browser.close();
await server.close();
if (failed > 0) process.exit(1);
