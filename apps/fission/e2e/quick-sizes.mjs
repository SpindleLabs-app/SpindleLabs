// Browser check of sizes typed quickly after other presses (bug-reports #100, #102; the whole table of presses is
// packages/testing/journeys/press-pairs.ts). The design (regressions/undo-snapped-corner.spindle): Box 1 40 × 30 × 20,
// Sketch 1 with a corner snapped to Box 1, so every edit of Box 1 is settled on the kernel, and Extrude 1 by 5. Every
// kernel request is held back 400 ms, and nothing is waited for between the presses:
//   - Box 1's Height 23, Undo, Box 1's Width 44: Box 1 is 44 · 30 · 20 = 26,400 mm³ (the Width was lost, or went to Extrude 1);
//   - Box 1 made an L-bracket, then Height 23, then Width 44: two steps, so one Undo leaves 40 wide and 23 high (both
//     sizes were in the Height's step, so Undo took them back together);
//   - Height 23, a file opened, Insert ▾ and, once the file has come, Box: the box is added (bug-reports #106: the menu
//     shut as the file came); the same with Rename in place of Insert, its name half typed.
// Run with `npm run e2e` (after `npm run build`); E2E_DIST names another build.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { preview } from "vite";
import { launch, listenErrors } from "./browser.mjs";
import { pinProperties } from "./properties.mjs";

const PORT = 4629;
const FILE = readFileSync(new URL("./regressions/undo-snapped-corner.spindle", import.meta.url));
const server = await preview({ ...(process.env.E2E_DIST ? { build: { outDir: process.env.E2E_DIST } } : {}), preview: { port: PORT, strictPort: true }, logLevel: "error" });
const browser = await launch();
let failed = 0;

async function check(name, fn) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  try {
    const page = await context.newPage();
    await page.addInitScript(() => {
      const send = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...rest) {
        const wait = window.kernelDelay ?? 0;
        if (wait > 0 && message?.op !== undefined) return void setTimeout(() => send.call(this, message, ...rest), wait);
        return send.call(this, message, ...rest);
      };
    });
    listenErrors(page, errors);
    await page.goto(`http://localhost:${PORT}/#design`);
    await page.locator("#start-hint").waitFor();
    await page.setInputFiles("#open-file", { name: "snapped.spindle", mimeType: "application/json", buffer: FILE });
    await page.waitForFunction(() => document.querySelector("#volume")?.textContent === "10,500 mm³");
    await pinProperties(page);
    await page.click('.tree-row[data-node="body-1"]');
    await shows(page, { width: "40", height: "20" });
    await page.evaluate(() => (window.kernelDelay = 400));
    await fn(page);
    assert.deepEqual(errors, []);
    console.log(`PASS ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}\n  ${e.stack ?? e}`);
  } finally {
    await context.close();
  }
}
const sizes = (page) => page.evaluate(() => ({ width: document.querySelector("#width")?.value, height: document.querySelector("#height")?.value }));
/** Waits until the size boxes read `want`, and says what they read when they never do. */
async function shows(page, want) {
  await page.waitForFunction((w) => document.querySelector("#width")?.value === w.width && document.querySelector("#height")?.value === w.height, want, { timeout: 10000 }).catch(() => {});
  assert.deepEqual(await sizes(page), want);
}
/** Every press carried out and drawn: the view has stopped rebuilding and Undo waits for nothing, for a second on end. */
async function quiet(page) {
  for (let still = 0, i = 0; still < 10; i++) {
    assert.ok(i < 400, "never quiet");
    const busy = await page.evaluate(() => document.querySelector('[data-rebuilding="true"]') !== null || document.querySelector("#undo").title.startsWith("Undo waits"));
    still = busy ? 0 : still + 1;
    await page.waitForTimeout(100);
  }
}
const box1 = (page) => page.click('.tree-row[data-node="body-1"]');

await check("Height 23, Undo, Width 44 pressed at once: the Width is Box 1's", async (page) => {
  await page.fill("#height", "23");
  await page.click("#undo");
  await box1(page);
  await page.fill("#width", "44");
  await quiet(page);
  await box1(page);
  await shows(page, { width: "44", height: "20" });
  await page.waitForFunction(() => document.querySelector("#volume")?.textContent === "26,400 mm³", null, { timeout: 10000 });
  assert.match(await page.getAttribute("#undo", "title"), /Change width/);
});

await check("L-bracket, Height 23, Width 44 pressed at once: a step each, so Undo takes back only the Width", async (page) => {
  await page.selectOption("#shape", "l-bracket");
  await box1(page);
  await page.fill("#height", "23");
  await box1(page);
  await page.fill("#width", "44");
  await quiet(page);
  assert.match(await page.getAttribute("#undo", "title"), /Change width/);
  await page.click("#undo");
  await quiet(page);
  await box1(page);
  await shows(page, { width: "40", height: "23" });
});

/** A Height still being settled, then a file opened over it, `meanwhile` pressed while the file waits its turn, and back once the file's Design stands in place of the last. */
async function openBehind(page, meanwhile) {
  await page.evaluate(() => (document.querySelector("#insert").dataset.before = "yes"));
  await page.fill("#height", "23");
  await page.setInputFiles("#open-file", { name: "snapped.spindle", mimeType: "application/json", buffer: FILE });
  await meanwhile();
  assert.equal(await page.evaluate(() => document.querySelector("#insert").dataset.before), "yes", "pressed before the file came");
  await page.waitForFunction(() => document.querySelector("#insert") !== null && document.querySelector("#insert").dataset.before === undefined, null, { timeout: 15000 });
}
await check("Insert pressed while a file opens: its menu is still there for Box once the file has come", async (page) => {
  await openBehind(page, () => page.click("#insert"));
  await page.click("#insert-box", { timeout: 3000 });
  await quiet(page);
  assert.equal(await page.locator('.tree-row[data-node^="body-"]').count(), 3);
});
await check("Rename opened while a file opens keeps the name being typed, and saves it", async (page) => {
  await openBehind(page, async () => {
    await page.click('.timeline-bar-item[data-item="feature-1"]', { button: "right" });
    await page.click("#row-menu-rename");
    await page.fill("#rename-input", "Lid");
  });
  assert.equal(await page.inputValue("#rename-input"), "Lid");
  await page.click("#rename-save", { timeout: 3000 });
  await quiet(page);
  assert.match(await page.textContent(".timeline-bar"), /Lid/);
});

await browser.close();
await server.close();
if (failed) process.exit(1);
