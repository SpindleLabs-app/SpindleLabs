// Browser checks of Insert ▾ > Example models (samples.ts, Ben 2026-12-10): the robot arm (and the gingerbread house and
// starship, Ben 2026-12-12) added into a design that already holds a box comes in as its 272 timeline items and 91 new
// bodies (the house: 298 and 207; the starship: 465 and 666), every item built (none red or warned),
// the box untouched, one undo step ("Insert Robot arm") that takes it all back. At 1280 px with the mouse and at
// 375 px with taps, with a deliberate break that fails. Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { launch } from "./browser.mjs";
import { preview } from "vite";
import { insertPreset } from "./start.mjs";

const server = await preview({ preview: { port: 4993, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4993/";
const browser = await launch();
const errors = [];
const press = (page, sel, tap) => (tap ? page.tap(sel) : page.click(sel));
const items = (page) => page.$$eval("#timeline li[data-item]", (els) => els.length);
const red = (page) => page.$$eval("#timeline li[data-item][data-failed], #timeline li[data-item][data-warned]", (rows) => rows.map((r) => r.dataset.item));
const bodyRows = (page) => page.$$eval('#browser .tree-row[data-node^="body-"]', (rows) => rows.length);
const rebuilt = (page, timeout = 120000) => page.waitForFunction(() => document.querySelector("#viewport")?.dataset.rebuilding === "false", null, { timeout });

let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`ok - ${name}`);
  } catch (e) {
    failed++;
    console.log(`not ok - ${name}\n  ${e.message.split("\n").join("\n  ")}`);
  }
}

async function fresh(width, touch) {
  const context = await browser.newContext({ viewport: { width, height: width > 640 ? 800 : 667 }, hasTouch: touch, isMobile: touch });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(url + "#design");
  await page.waitForSelector("#start-hint", { state: "visible" });
  return page;
}

try {
  for (const [width, tap, id, label, itemCount, bodyCount] of [[1280, false, "robot-arm", "Robot arm", 272, 91], [375, true, "robot-arm", "Robot arm", 272, 91], [1280, false, "gingerbread-house", "Gingerbread house", 298, 207], [375, true, "gingerbread-house", "Gingerbread house", 298, 207], [1280, false, "starship", "Starship", 465, 666], [375, true, "starship", "Starship", 465, 666]]) {
    await check(`${width} px${tap ? ", taps" : ""}: Insert ▾ > ${label} beside a box: ${itemCount} items and ${bodyCount} bodies, all built, one undo step`, async () => {
      const page = await fresh(width, tap);
      try {
        await insertPreset(page, "box", tap);
        await page.waitForFunction(() => document.querySelector("#volume")?.textContent === "24,000 mm³", null, { timeout: 30000 });
        assert.equal(await items(page), 1);
        await press(page, "#insert", tap);
        assert.equal(await page.textContent(`#insert-example-${id}`), label);
        await press(page, `#insert-example-${id}`, tap);
        // 1 (the box) + the example's items.
        await page.waitForFunction((n) => document.querySelectorAll("#timeline li[data-item]").length === n, itemCount + 1, { timeout: 60000 });
        await rebuilt(page);
        assert.deepEqual(await red(page), [], "no item red or warned");
        // 1 (the box) + the example's bodies.
        assert.equal(await bodyRows(page), bodyCount + 1);
        // Its colours (step 66b) come with it: the view paints faces of their own colour (the box stays grey).
        const painted = () => page.evaluate(() => Number(document.querySelector("#viewport [data-face-colours], #viewport[data-face-colours]")?.dataset.faceColours ?? 0));
        assert.ok((await painted()) > 1000, `the example's faces coloured: ${await painted()}`);
        if (process.env.E2E_SHOTS) {
          await page.evaluate(() => document.querySelector("#view-fit, [data-view='fit']")?.click());
          await page.waitForTimeout(800);
          await page.screenshot({ path: `${process.env.E2E_SHOTS}/${id}-${width}.png` });
        }
        assert.equal(await page.getAttribute("#undo", "title").then((t) => t?.startsWith(`Undo Insert ${label}`)), true, "one undo step named for it");
        // The deliberate break: a row marked red is seen by the same check.
        await page.evaluate(() => [...document.querySelectorAll("#timeline li[data-item]")].at(-1)?.setAttribute("data-failed", "true"));
        assert.equal((await red(page)).length, 1, "a red row is caught");
        await page.evaluate(() => [...document.querySelectorAll("#timeline li[data-item]")].at(-1)?.removeAttribute("data-failed"));
        // Undo takes the whole example back: the box alone again.
        await press(page, "#undo", tap);
        await page.waitForFunction(() => document.querySelectorAll("#timeline li[data-item]").length === 1, null, { timeout: 60000 });
        await rebuilt(page);
        assert.equal(await bodyRows(page), 1);
        assert.equal(await painted(), 0, "undone, no face has a colour");
      } finally {
        await page.context().close();
      }
    });
  }
  await check("no errors in the console", () => assert.deepEqual(errors, []));
} finally {
  await browser.close();
  server.httpServer.close();
}
if (failed) {
  console.log(`${failed} example model check(s) failed`);
  process.exit(1);
}
