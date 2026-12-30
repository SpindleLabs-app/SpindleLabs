// Lighter frames while a slow computer moves the view (packages/viewport light-moves.ts), in a real browser drawing
// without a graphics chip: once its frames prove slow a turning view is drawn with fewer pixels, and once it stops the picture
// is the very one it was before, to the pixel. A computer that keeps up (the page's clock slowed to a tenth, so a frame seems
// to take a tenth of its time) never changes.
import assert from "node:assert/strict";
import { preview } from "vite";
import { launch, listenErrors } from "./browser.mjs";
import { startWithBox } from "./start.mjs";

const PORT = 4771;
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: "error" });
const browser = await launch();
const errors = [];
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`ok - ${name}`);
  } catch (e) {
    failed++;
    console.log(`not ok - ${name}\n  ${e.stack ?? e}`);
  }
}
async function open(clock) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.addInitScript((k) => {
    indexedDB.deleteDatabase("fission");
    const now = performance.now.bind(performance);
    performance.now = () => now() * k;
  }, clock);
  listenErrors(page, errors);
  await page.goto(`http://localhost:${PORT}/`);
  await startWithBox(page);
  await page.waitForTimeout(800);
  return page;
}
const canvas = (page) => page.$eval("#viewport canvas", (c) => [c.width, c.height]);
const picture = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(document.querySelector("#viewport canvas").toDataURL()))));
/** Zooms in and out `n` times, a frame each, ending where it began; the canvas's widths seen. */
const move = (page, n) =>
  page.evaluate(async (n) => {
    const c = document.querySelector("#viewport canvas");
    const box = c.getBoundingClientRect();
    const seen = new Set();
    for (let i = 0; i < n; i++) {
      c.dispatchEvent(new WheelEvent("wheel", { deltaY: i % 2 ? 40 : -40, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2, bubbles: true, cancelable: true }));
      await new Promise((r) => requestAnimationFrame(r));
      seen.add(c.width);
    }
    return [...seen];
  }, n);

try {
  await check("a slow computer: fewer pixels while the view moves, the whole picture back once it stops", async () => {
    const page = await open(3); // every frame seems three times as long: slow on any machine this runs on
    const whole = await canvas(page);
    const seen = await move(page, 40);
    assert.ok(seen.includes(whole[0]) && seen.some((w) => w < whole[0]), `widths while moving: ${seen}`);
    assert.ok(Math.min(...seen) >= Math.floor(0.6 * whole[0]), `never under 0.6 of ${whole[0]}: ${seen}`);
    await page.waitForFunction((w) => document.querySelector("#viewport canvas").width === w, whole[0]);
    await page.waitForTimeout(500);
    assert.deepEqual(await canvas(page), whole);
    assert.equal(await page.getAttribute("#viewport [data-pixels], #viewport[data-pixels]", "data-pixels"), "1.00");
    const before = await picture(page);
    assert.ok((await move(page, 10)).some((w) => w < whole[0]), "fewer from the next move on");
    await page.waitForFunction((w) => document.querySelector("#viewport canvas").width === w, whole[0]);
    await page.waitForTimeout(500);
    assert.equal(await picture(page), before, "the same picture, to the pixel");
    await page.close();
  });
  await check("a computer that keeps up: every frame whole", async () => {
    const page = await open(0.1);
    const whole = await canvas(page);
    assert.deepEqual(await move(page, 60), [whole[0]]);
    await page.close();
  });
  await check("no page errors", async () => assert.deepEqual(errors, []));
} finally {
  await browser.close();
  await server.close();
}
process.exitCode = failed ? 1 : 0;
