// Lighter frames while a slow computer moves the view (packages/viewport light-moves.ts), in a real browser: once its frames
// prove slow a turning view is drawn with fewer pixels, and once it stops the picture is the very one it was before, to the
// pixel. A computer that keeps up never changes. How long frames take is pretended, from the canvas's own pixels, so
// the check says the same on any machine.
import assert from "node:assert/strict";
import { preview } from "vite";
import { launch, listenErrors } from "./browser.mjs";
import { chooseFile, startWithBox } from "./start.mjs";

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
/** The app on a pretend computer whose page frames take `fixed` ms, and `pixels` more when the canvas is whole. */
async function open(fixed, pixels) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.addInitScript(([fixed, pixels]) => {
    indexedDB.deleteDatabase("fission");
    const ask = window.requestAnimationFrame.bind(window);
    let [real, pretend, whole] = [-1, 0, 0];
    window.requestAnimationFrame = (f) => ask((t) => {
      if (t !== real) { // one time for everything in a page frame, as the browser gives it
        const c = document.querySelector("#viewport canvas");
        const px = c ? c.width * c.height : 0;
        whole = Math.max(whole, px);
        [real, pretend] = [t, pretend + fixed + (whole ? (pixels * px) / whole : 0)];
      }
      f(pretend);
    });
  }, [fixed, pixels]);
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
    const page = await open(5, 35); // 40 ms a whole frame, 17.6 a light one
    const whole = await canvas(page);
    const seen = await move(page, 40);
    assert.ok(seen.includes(whole[0]) && seen.some((w) => w < whole[0]), `widths while moving: ${seen}`);
    assert.ok(Math.min(...seen) === Math.floor(0.6 * whole[0]), `0.6 of ${whole[0]}: ${seen}`);
    await page.waitForFunction((w) => document.querySelector("#viewport canvas").width === w, whole[0]);
    await page.waitForTimeout(500);
    assert.deepEqual(await canvas(page), whole);
    assert.equal(await page.getAttribute("[data-pixels]", "data-pixels"), "1.00");
    const before = await picture(page);
    assert.ok((await move(page, 10)).some((w) => w < whole[0]), "fewer from the next move on");
    await page.waitForFunction((w) => document.querySelector("#viewport canvas").width === w, whole[0]);
    await page.waitForTimeout(500);
    assert.equal(await picture(page), before, "the same picture, to the pixel");
    await page.close();
  });
  await check("a computer that keeps up: every frame whole", async () => {
    const page = await open(2, 10);
    const whole = await canvas(page);
    assert.deepEqual(await move(page, 60), [whole[0]]);
    assert.equal(await page.locator("[data-pixels]").count(), 0);
    await page.close();
  });
  // A still view isn't drawn again (same-picture.ts), so whatever empties or redraws its canvas must ask for a frame: these
  // two came back only with the next odd redraw, up to 4 s later on a slow computer.
  await check("saving a picture leaves the view as it was, its cube too, two frames later", async () => {
    const page = await open(2, 10);
    await page.evaluate(() => {
      const c = document.querySelector("#viewport canvas");
      window.before = c.toDataURL();
      const blob = c.toBlob.bind(c);
      c.toBlob = (...args) => {
        const during = c.toDataURL();
        window.after = new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r({ during: during === window.before, after: c.toDataURL() === window.before }))));
        blob(...args);
      };
    });
    await chooseFile(page, "file-save-picture");
    await page.waitForFunction(() => window.after);
    assert.deepEqual(await page.evaluate(() => window.after), { during: false, after: true }, "the picture has no cube, the view has");
    await page.close();
  });
  await check("the browser takes 3D drawing away and gives it back: the view is whole two frames later", async () => {
    const page = await open(2, 10);
    const same = await page.evaluate(async () => {
      const c = document.querySelector("#viewport canvas");
      const before = c.toDataURL();
      const lose = c.getContext("webgl2").getExtension("WEBGL_lose_context");
      const back = new Promise((r) => c.addEventListener("webglcontextrestored", r, { once: true }));
      lose.loseContext();
      await new Promise((r) => setTimeout(r, 300));
      lose.restoreContext();
      await back;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return c.toDataURL() === before;
    });
    assert.ok(same);
    await page.close();
  });
  await check("no page errors", async () => assert.deepEqual(errors, []));
} finally {
  await browser.close();
  await server.close();
}
process.exitCode = failed ? 1 : 0;
