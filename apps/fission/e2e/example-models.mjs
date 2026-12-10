// Browser checks of Insert ▾ > Example models (samples.ts, Ben 2026-12-10): the robot arm added into a design that
// already holds a box comes in as its 272 timeline items and 91 new bodies, every item built (none red or warned),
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
  for (const [width, tap] of [[1280, false], [375, true]]) {
    await check(`${width} px${tap ? ", taps" : ""}: Insert ▾ > Robot arm beside a box: 272 items and 91 bodies, all built, one undo step`, async () => {
      const page = await fresh(width, tap);
      try {
        await insertPreset(page, "box", tap);
        await page.waitForFunction(() => document.querySelector("#volume")?.textContent === "24,000 mm³", null, { timeout: 30000 });
        assert.equal(await items(page), 1);
        await press(page, "#insert", tap);
        assert.equal(await page.textContent("#insert-example-robot-arm"), "Robot arm");
        await press(page, "#insert-example-robot-arm", tap);
        // 1 (the box) + 272 (the arm's items).
        await page.waitForFunction(() => document.querySelectorAll("#timeline li[data-item]").length === 273, null, { timeout: 60000 });
        await rebuilt(page);
        assert.deepEqual(await red(page), [], "no item red or warned");
        // 1 (the box) + 91 (the arm's bodies).
        assert.equal(await bodyRows(page), 92);
        assert.equal(await page.getAttribute("#undo", "title").then((t) => t?.startsWith("Undo Insert Robot arm")), true, "one undo step named for it");
        // The deliberate break: a row marked red is seen by the same check.
        await page.evaluate(() => [...document.querySelectorAll("#timeline li[data-item]")].at(-1)?.setAttribute("data-failed", "true"));
        assert.equal((await red(page)).length, 1, "a red row is caught");
        await page.evaluate(() => [...document.querySelectorAll("#timeline li[data-item]")].at(-1)?.removeAttribute("data-failed"));
        // Undo takes the whole arm back: the box alone again.
        await press(page, "#undo", tap);
        await page.waitForFunction(() => document.querySelectorAll("#timeline li[data-item]").length === 1, null, { timeout: 60000 });
        await rebuilt(page);
        assert.equal(await bodyRows(page), 1);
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
