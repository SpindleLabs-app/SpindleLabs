// Browser check of Colour, hide and Delete on every selected body (2026-12-10, after Select all; many-bodies.ts):
// with four boxes selected, a colour swatch colours all four as one undo step, and the row says "Mixed" when they
// differ; a selected body's eye hides all four as one undo step; Delete asks once ("Delete 4 bodies?"), Cancel keeps
// them, Delete takes all four as one undo step, also with the row last clicked focused. 1280 px with a mouse and keys,
// 375 px with taps (the row's ⋯ menu Delete). Rules unit-tested in workspaces/design/test/many-bodies.test.ts.
// Run with `npm run e2e` (after `npm run build`). SHOTS=dir saves screenshots.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { launch } from "./browser.mjs";
import { preview } from "vite";
import { pinProperties } from "./properties.mjs";
import { closePanels, insertPreset, openPanel, sheetsClearFor, startWithBox } from "./start.mjs";

const server = await preview({ preview: { port: 4378, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4378/?test-hooks";
const browser = await launch();
const errors = [];
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
let failed = false;

const until = (page, fn, arg, what) => page.waitForFunction(fn, arg, { timeout: 15000 }).catch(() => assert.fail(`${what}: timed out`));
const selection = (page) => page.evaluate(() => document.body.dataset.selection ?? "");
const bodiesPicked = () => (document.body.dataset.selection ?? "").split(" ").filter((s) => s.startsWith("body:")).length;
const facesColoured = () => document.querySelector("#viewport [data-face-colours], #viewport[data-face-colours]")?.dataset.faceColours ?? "0";
const rowCount = () => document.querySelectorAll('#browser details[data-node="bodies"] .tree-row').length;
const hiddenCount = () => document.querySelectorAll('#browser [data-eye][aria-label^="Show Body"]').length;
const swatch = (name) => `#body-colour .colour-swatch[title="${name}"]`;

async function fresh(width = 1280, touch = false) {
  const context = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: touch });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(url + "#design");
  await page.locator("#start-hint").waitFor();
  await pinProperties(page);
  return sheetsClearFor(page);
}
async function check(name, fn) {
  try {
    await fn();
    console.log(`PASS ${name}`);
  } catch (e) {
    failed = true;
    console.log(`FAIL ${name}\n  ${e.message.split("\n").join("\n  ")}`);
  }
}
const openFolders = (page) => page.evaluate(() => document.querySelectorAll("#browser details").forEach((d) => d.setAttribute("open", "")));
async function fourBodies(page, tap = false) {
  await startWithBox(page, tap);
  for (let i = 0; i < 3; i++) await insertPreset(page, "box", tap);
  await until(page, rowCount, null, "rows");
  await until(page, () => document.querySelectorAll('#browser details[data-node="bodies"] .tree-row').length === 4, null, "four Bodies rows");
}
async function onView(page) {
  const box = await page.locator("#viewport canvas").boundingBox();
  await page.mouse.click(box.x + 4, box.y + 4);
}
async function selectAll(page) {
  await onView(page);
  await page.keyboard.press("Control+a");
  await until(page, () => (document.body.dataset.selection ?? "").split(" ").filter((s) => s.startsWith("body:")).length === 4, null, "all four selected").catch(async (e) => assert.fail(`${e.message}: "${await selection(page)}"`));
}

try {
  await check("1280 px: a swatch colours all four selected bodies as one undo step; differing colours say Mixed", async () => {
    const page = await fresh();
    await fourBodies(page);
    await openFolders(page);
    await selectAll(page);
    await page.locator("#body-colour").scrollIntoViewIfNeeded();
    assert.equal(await page.textContent("#body-colour-words"), "Grey");
    await page.click(swatch("Red"));
    // A box has 6 faces: 4 × 6 = 24 coloured.
    await until(page, () => (document.querySelector("#viewport [data-face-colours], #viewport[data-face-colours]")?.dataset.faceColours ?? "0") === "24", null, "24 faces coloured").catch(async (e) => assert.fail(`${e.message}: ${await page.evaluate(facesColoured)}`));
    assert.equal(await page.textContent("#body-colour-words"), "Red");
    if (shots) await page.screenshot({ path: `${shots}/many-colour-1280.png` });
    await page.click("#undo");
    await until(page, () => !document.querySelector("#viewport [data-face-colours], #viewport[data-face-colours]"), null, "one Undo takes all four colours off");
    await page.click("#redo");
    await until(page, () => (document.querySelector("#viewport [data-face-colours], #viewport[data-face-colours]")?.dataset.faceColours ?? "0") === "24", null, "Redo puts all four back");
    // Body 1 alone made Orange; then all four selected: Mixed, no swatch pressed.
    await page.click('#browser .tree-row[data-node="body-1"]');
    await page.locator("#body-colour").scrollIntoViewIfNeeded();
    await page.click(swatch("Orange"));
    await until(page, () => document.querySelector("#body-colour-words")?.textContent === "Orange", null, "Body 1 Orange");
    await selectAll(page);
    await until(page, () => document.querySelector("#body-colour-words")?.textContent === "Mixed", null, "the row says Mixed");
    assert.equal(await page.locator('#body-colour .colour-swatch[aria-pressed="true"]').count(), 0);
    await page.context().close();
  });

  await check("1280 px: a selected body's eye hides all selected bodies as one undo step", async () => {
    const page = await fresh();
    await fourBodies(page);
    await openFolders(page);
    await page.click('#browser .tree-row[data-node="body-1"]');
    await page.click('#browser .tree-row[data-node="body-3"]', { modifiers: ["Shift"] });
    await until(page, () => (document.body.dataset.selection ?? "").split(" ").length === 3, null, "Bodies 1 to 3");
    await page.click('#browser [data-eye][aria-label="Hide Body 2"]');
    await until(page, () => document.querySelectorAll('#browser [data-eye][aria-label^="Show Body"]').length === 3, null, "three hidden").catch(async (e) => assert.fail(`${e.message}: ${await page.evaluate(hiddenCount)}`));
    assert.equal(await page.isVisible('#browser [data-eye][aria-label="Hide Body 4"]'), true, "Body 4 not selected, still shown");
    if (shots) await page.screenshot({ path: `${shots}/many-hide-1280.png` });
    await page.click("#undo");
    await until(page, () => document.querySelectorAll('#browser [data-eye][aria-label^="Show Body"]').length === 0, null, "one Undo shows all three");
    // One body selected: its eye hides only it, as before.
    await page.click('#browser .tree-row[data-node="body-2"]');
    await page.click('#browser [data-eye][aria-label="Hide Body 2"]');
    await until(page, () => document.querySelectorAll('#browser [data-eye][aria-label^="Show Body"]').length === 1, null, "only Body 2 hidden");
    await page.context().close();
  });

  await check("1280 px: Delete asks once with the count; Cancel keeps them; Delete takes all four as one undo step", async () => {
    const page = await fresh();
    await fourBodies(page);
    await openFolders(page);
    await selectAll(page);
    await page.keyboard.press("Delete");
    await until(page, () => document.getElementById("delete-ask")?.open === true, null, "the question opens");
    assert.equal(await page.textContent("#delete-ask-heading"), "Delete 4 bodies?");
    assert.equal(await page.$$eval("#delete-ask p, #delete-ask li", (es) => es.map((e) => e.textContent).join("|")), "4 items go: Box 1, Box 2, Box 3 and Box 4.|Undo brings it all back.");
    if (shots) await page.screenshot({ path: `${shots}/many-delete-ask-1280.png` });
    await page.click("#delete-ask-cancel");
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(rowCount), 4, "Cancel keeps all four");
    // The row last clicked has the focus: still all of them.
    await page.click('#browser .tree-row[data-node="body-2"]');
    await page.click('#browser .tree-row[data-node="body-4"]', { modifiers: ["Shift"] });
    await until(page, () => (document.body.dataset.selection ?? "").split(" ").length === 3, null, "Bodies 2 to 4");
    await page.keyboard.press("Delete");
    await until(page, () => document.getElementById("delete-ask")?.open === true, null, "the question opens");
    assert.equal(await page.textContent("#delete-ask-heading"), "Delete 3 bodies?");
    await page.click("#delete-ask-confirm");
    await until(page, () => document.querySelectorAll('#browser details[data-node="bodies"] .tree-row').length === 1, null, "one body left");
    await page.click("#undo");
    await until(page, () => document.querySelectorAll('#browser details[data-node="bodies"] .tree-row').length === 4, null, "one Undo brings all three back");
    await page.context().close();
  });

  await check("375 px: Select all, a swatch tap colours all four, and the row menu's Delete asks once", async () => {
    const page = await fresh(375, true);
    await fourBodies(page, true);
    await openPanel(page, "browser", true);
    await openFolders(page);
    await page.tap('#browser .browser-folder:has(> details[data-node="bodies"]) > .select-all-bodies');
    await until(page, () => (document.body.dataset.selection ?? "").split(" ").filter((s) => s.startsWith("body:")).length === 4, null, "all four selected");
    await openPanel(page, "properties", true);
    await page.locator("#body-colour").scrollIntoViewIfNeeded();
    await page.tap(swatch("Blue"));
    await until(page, () => (document.querySelector("#viewport [data-face-colours], #viewport[data-face-colours]")?.dataset.faceColours ?? "0") === "24", null, "24 faces coloured");
    await openPanel(page, "browser", true);
    await page.tap('#browser [data-more="body-1"]');
    await until(page, () => document.getElementById("row-menu")?.open === true, null, "the row menu");
    await page.tap("#row-menu-delete");
    await until(page, () => document.getElementById("delete-ask")?.open === true, null, "the question opens");
    assert.equal(await page.textContent("#delete-ask-heading"), "Delete 4 bodies?");
    await page.tap("#delete-ask-confirm");
    await until(page, () => document.querySelectorAll('#browser details[data-node="bodies"] .tree-row').length === 0, null, "all four gone");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 375), "no sideways scrolling");
    if (shots) await page.screenshot({ path: `${shots}/many-deleted-375.png` });
    await closePanels(page, true);
    await page.context().close();
  });

  await check("no page errors", async () => assert.deepEqual(errors, []));
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
