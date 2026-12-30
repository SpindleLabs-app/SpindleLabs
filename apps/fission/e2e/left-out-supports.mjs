// Browser check of the supports the slicer leaves out for want of anything to stand on: a slot 1.2 mm wide under a lid,
// with a 2 mm step along one side of it, sliced in SliceLab with Normal supports. The result card warns of one support,
// Preview outlines the place in white and its button goes to the layer its support would have ended at (4.8 mm, layer 24
// of 30) close up, and saving is not held up. With supports off nothing is said. At a desktop width with clicks, and on a phone upright and
// sideways with taps and a wall too thin to print beside it (both warnings at once): everything on screen, and the
// outline lands clear of the cards. The place itself against the engine: packages/testing/journeys/left-out-supports.journey.ts.
// Run with `npm run e2e` (after `npm run build`); SHOTS=dir saves screenshots.
import assert from "node:assert/strict";
import { preview } from "vite";
import { launch, listenErrors } from "./browser.mjs";
import { landed, openSlice, pick } from "./slice-page-lib.mjs";

const PORT = 4688;
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: "error" });
const browser = await launch();
const shots = process.env.SHOTS;
const errors = [];
let failed = 0;

/** A design of boxes, each [x, y, z, width, depth, height] from its lowest corner: a preset (its lowest corner on the origin), then a move. */
function boxesFile(boxes) {
  const features = [];
  const item = (label, intent, from) => {
    const id = `feature-${features.length + 1}`;
    features.push({ dependsOn: from.map((f) => f.id), id, intent, provenance: { from, self: { id, label, workspace: "design" } }, suppressed: false });
    return { id, label, workspace: "design" };
  };
  boxes.forEach(([x, y, z, width, depth, height], i) => {
    const box = item(`Box ${i + 1}`, { parameters: { depth, height, width }, summary: `Box: ${width} × ${depth} × ${height} mm`, type: "box" }, []);
    item(`Move ${i + 1}`, { parameters: { pivotX: 0, pivotY: 0, pivotZ: 0, turnX: 0, turnY: 0, turnZ: 0, x, y, z }, summary: `Move Box ${i + 1}`, type: "move" }, [box]);
  });
  const design = { nextId: features.length + 1, profiles: [], sketches: [], timeline: { features } };
  return Buffer.from(JSON.stringify({ formatVersion: 2, links: [], materials: [], name: "Slot", units: { length: "mm" }, workspaces: { design: { ...design, version: 4 } } }));
}
const SLOT = [[-3, 0, 0, 3, 10, 5], [1.2, 0, 0, 3, 10, 5], [-3, -3, 0, 7.2, 3, 5], [-3, 10, 0, 7.2, 3, 5], [-3, -3, 4.9, 7.2, 16, 1.1], [-1, -1, 0, 1.2, 12, 2]];
/** A wall 0.5 mm thick beside it, which the slicer leaves out. */
const THIN = [10, 0, 0, 0.5, 10, 6];

/** The pixels of the 3D view that are nearly pure white, only the outline's (the nozzle's shine is a few): how many, and their middle 90 % both ways, in px of the page. */
const white = (page) =>
  page.$eval("#print-preview-view canvas", async (canvas) => {
    const bitmap = await createImageBitmap(canvas);
    const c = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
    c.drawImage(bitmap, 0, 0);
    const d = c.getImageData(0, 0, bitmap.width, bitmap.height).data;
    const xs = [], ys = [];
    for (let i = 0; i < d.length; i += 4) if (Math.min(d[i], d[i + 1], d[i + 2]) >= 200) (xs.push((i / 4) % bitmap.width), ys.push(Math.floor(i / 4 / bitmap.width)));
    const at = canvas.getBoundingClientRect();
    const span = (v, scale, from) => (v.sort((a, b) => a - b), [0.05, 0.95].map((q) => from + v[Math.floor(q * (v.length - 1))] * scale));
    return { n: xs.length, x: span(xs, at.width / bitmap.width, at.left), y: span(ys, at.height / bitmap.height, at.top) };
  });
const drawn = (page, more) => page.waitForFunction((n) => Number(document.querySelector("#print-preview-view canvas")?.dataset.frames ?? 0) > n, more, { timeout: 60000 });

for (const [width, height, tap] of [[1280, 800, false], [375, 667, true], [667, 375, true]]) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: tap, isMobile: tap });
  const page = await context.newPage();
  listenErrors(page, errors);
  const press = (sel) => (tap ? page.tap(sel) : page.click(sel));
  const boxes = tap ? [...SLOT, THIN] : SLOT;
  const at = `${width} px${tap ? ", taps" : ""}`;
  try {
    await page.goto(`http://localhost:${PORT}/`);
    await page.setInputFiles("#open-file", { name: "slot.spindle", mimeType: "application/octet-stream", buffer: boxesFile(boxes) });
    await page.waitForFunction((n) => document.querySelectorAll("#timeline li[data-item]").length === n, 2 * boxes.length, { timeout: 30000 });
    await page.waitForFunction(() => document.querySelector("#viewport")?.dataset.rebuilding === "false", null, { timeout: 30000 });
    await openSlice(page, tap);
    await landed(page);
    assert.equal(await page.isVisible("#slice-page-left-out"), false, "supports are off: none to leave out");
    await pick(page, "supports", "Normal");
    await landed(page);
    assert.equal(await page.textContent("#slice-page-left-out"), "One support was left out because there was nothing for it to stand on. The overhang above it, about 4.8 mm up, may sag. Try turning the part over, or leave more room under it. Preview shows where.");
    await page.locator("#slice-page-left-out").scrollIntoViewIfNeeded();
    // Not only there: its first line is where the eye and a finger reach it, not under the panel's foot.
    assert.ok(await page.$eval("#slice-page-left-out", (e) => {
      const r = e.getBoundingClientRect();
      return document.elementFromPoint(r.left + r.width / 2, r.top + 8) === e;
    }), "the warning can be seen");
    assert.ok(await page.isEnabled("#slice-page-download"), "saving is not held up");
    if (shots) await page.screenshot({ path: `${shots}/left-out-card-${width}.png` });

    await press("#slice-page-preview");
    await page.waitForSelector("#print-preview[open] #print-preview-view canvas", { timeout: 60000 });
    await drawn(page, 0);
    // 6 mm / 0.2 mm = 30 layers.
    assert.equal(await page.textContent("#print-preview-layer-words"), "Layer 30 of 30 · 6.00 mm");
    const far = await white(page);
    assert.ok(far.n > 100, `the place is outlined in white on the whole print: ${far.n} white pixels`);
    if (shots) await page.screenshot({ path: `${shots}/left-out-preview-${width}.png` });
    const frames = await page.$eval("#print-preview-view canvas", (c) => Number(c.dataset.frames));
    await press("#print-preview-left-out-show");
    await drawn(page, frames);
    assert.equal(await page.textContent("#print-preview-layer-words"), "Layer 24 of 30 · 4.80 mm");
    const near = await white(page);
    assert.ok(near.n > 100, `and still is close up: ${near.n}`);
    if (shots) await page.screenshot({ path: `${shots}/left-out-shown-${width}.png` });

    // Everything on screen, nothing over anything else.
    const rects = await page.evaluate(() => ["#print-preview .print-preview-head", "#print-preview-show", "#print-preview .print-preview-bar", "#print-preview-left-out-words", "#print-preview-left-out-show"].map((s) => document.querySelector(s).getBoundingClientRect().toJSON()));
    for (const b of rects) assert.ok(b.left >= 0 && b.top >= 0 && b.right <= width && b.bottom <= height, `on screen: ${JSON.stringify(b)}`);
    const [head, show, bar, words, button] = rects;
    assert.ok(head.bottom <= show.top && show.bottom <= bar.top, "the cards clear one another");
    const column = show.height > show.width;
    assert.ok(near.x[0] >= (column ? show.right : 0) && near.x[1] <= width && near.y[0] >= (column ? head.bottom : show.bottom) && near.y[1] <= bar.top, `the outline is clear of the cards: ${JSON.stringify([near, show, bar])}`);
    assert.equal((await page.$("#print-preview-warning")) !== null, tap, "the thin wall's warning, with the wall");
    assert.ok(words.right <= button.left && button.height >= (tap ? 44 : 40), "the button beside its words, big enough to press");
    console.log(`ok - ${at}: a support left out is warned of, outlined and shown on its layer`);
  } catch (e) {
    failed++;
    console.log(`not ok - ${at}: a support left out is warned of, outlined and shown on its layer\n  ${e.stack ?? e}`);
    if (shots) await page.screenshot({ path: `${shots}/left-out-failed-${width}.png` });
  } finally {
    await context.close();
  }
}
if (errors.length > 0) {
  failed++;
  console.log(`not ok - no errors in the page\n  ${errors.join("\n  ")}`);
}
await browser.close();
await server.close();
process.exit(failed ? 1 : 0);
