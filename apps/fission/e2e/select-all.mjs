// Browser check of Select all bodies and the browser rows' clicks (Ben, 2026-12-10: the robot arm example has 91
// bodies and no way to pick them all): Ctrl+A outside a sketch and the Bodies folder's Select all button select every body shown;
// Ctrl+A in a text box and in a sketch leave the bodies alone; a hidden body is left out; Shift-click on a Bodies row
// adds it and every row between it and the last one clicked; Ctrl-click adds or takes one out. 1280 px with a mouse
// and 375 px with taps (the button is a full touch target, nothing scrolls sideways, the bottom bar stays clear). The rule
// itself is unit-tested in workspaces/design/test/select-all.test.ts. Run with `npm run e2e` (after `npm run build`).
// SHOTS=dir saves screenshots.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { launch } from "./browser.mjs";
import { preview } from "vite";
import { pinProperties } from "./properties.mjs";
import { insertPreset, openPanel, pickPlane, sheetsClearFor, startWithBox } from "./start.mjs";

const server = await preview({ preview: { port: 4377, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4377/?test-hooks";
const browser = await launch();
const errors = [];
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
let failed = false;

const until = (page, fn, arg, what) => page.waitForFunction(fn, arg, { timeout: 10000 }).catch(() => assert.fail(`${what}: timed out`));
const selection = (page) => page.evaluate(() => document.body.dataset.selection ?? "");
const picked = (page) => selection(page).then((s) => (s === "" ? [] : s.split(" ")));
/** Waits for the selection to be these body ids (any order), else fails saying what it was. */
async function selected(page, want, what) {
  const sorted = [...want].sort().join(" ");
  await until(page, (w) => (document.body.dataset.selection ?? "").split(" ").filter(Boolean).sort().join(" ") === w, sorted, what).catch(async (e) => assert.fail(`${e.message}: "${await selection(page)}"`));
}
/** Each Bodies row's body, top to bottom, by clicking none: read from the rows' own selection, one plain click each. */
async function bodyIds(page, tap) {
  const out = [];
  for (const node of await page.$$eval('#browser details[data-node="bodies"] .tree-row', (rows) => rows.map((r) => r.dataset.node))) {
    await (tap ? page.tap(`#browser .tree-row[data-node="${node}"]`) : page.click(`#browser .tree-row[data-node="${node}"]`));
    await until(page, () => (document.body.dataset.selection ?? "").split(" ").filter(Boolean).length === 1, null, `${node} alone`);
    out.push(await selection(page));
  }
  return out;
}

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
/** Four boxes: Body 1 to Body 4. */
async function fourBodies(page, tap = false) {
  await startWithBox(page, tap);
  for (let i = 0; i < 3; i++) await insertPreset(page, "box", tap);
  await until(page, () => document.querySelectorAll('#browser details[data-node="bodies"] .tree-row').length === 4, null, "four Bodies rows");
}
/** The view, clicked where no body is (its top left corner), so the keys go to Design and nothing is picked. */
async function onView(page) {
  const box = await page.locator("#viewport canvas").boundingBox();
  await page.mouse.click(box.x + 4, box.y + 4);
}

try {
  await check("1280 px: Ctrl+A selects every body; Escape clears; Select all does the same and keeps the folder open", async () => {
    const page = await fresh();
    await fourBodies(page);
    await openFolders(page);
    const all = await bodyIds(page);
    assert.equal(new Set(all).size, 4, `four bodies (${all})`);
    await page.keyboard.press("Escape");
    await selected(page, [], "Escape clears");
    await onView(page);
    await page.keyboard.press("Control+a");
    await selected(page, all, "Ctrl+A selects all four");
    // Every Bodies row lit, and the page's words were not highlighted instead (the key was taken).
    assert.equal(await page.locator('#browser details[data-node="bodies"] .tree-row[aria-current="true"]').count(), 4);
    assert.equal(await page.evaluate(() => String(getSelection())), "", "no page text selected");
    if (shots) await page.screenshot({ path: `${shots}/select-all-ctrl-a-1280.png` });
    await page.keyboard.press("Escape");
    await selected(page, [], "Escape clears again");
    const button = page.locator('#browser .browser-folder:has(> details[data-node="bodies"]) > .select-all-bodies');
    assert.equal(await button.textContent(), "Select all");
    assert.match((await button.getAttribute("title")) ?? "", /^Select all bodies \(Ctrl\+A\)$/);
    await button.click();
    await selected(page, all, "Select all selects all four");
    assert.equal(await page.evaluate(() => document.querySelector('#browser details[data-node="bodies"]').open), true, "the press did not fold the folder");
    // Multi-body verbs take them: Duplicate is on (Modify ▾) with all four picked.
    await page.click("#modify-menu");
    assert.equal(await page.locator("#modify-menu-duplicate").getAttribute("aria-disabled"), null, "Duplicate is on");
    await page.keyboard.press("Escape");
    if (shots) await page.screenshot({ path: `${shots}/select-all-button-1280.png` });
    await page.context().close();
  });

  await check("1280 px: a hidden body is left out; Ctrl+A in a text box and in a sketch leaves the bodies alone", async () => {
    const page = await fresh();
    await fourBodies(page);
    await openFolders(page);
    const all = await bodyIds(page);
    await page.click('#browser [data-eye][aria-label="Hide Body 2"]');
    await until(page, () => document.querySelector('#browser [data-eye][aria-label="Show Body 2"]') !== null, null, "Body 2 hidden");
    await onView(page);
    await page.keyboard.press("Control+a");
    await selected(page, [all[0], all[2], all[3]], "Ctrl+A leaves the hidden Body 2 out");
    await page.keyboard.press("Escape");
    // In a size box, Ctrl+A selects the box's words, as in any text box.
    const box = page.locator("#properties input[type=number]:visible, #properties input[inputmode]:visible").first();
    await box.click();
    await page.keyboard.press("Control+a");
    await page.waitForTimeout(300);
    assert.deepEqual(await picked(page), [], "no body selected from a text box");
    assert.equal(await box.evaluate((i) => i.selectionStart === 0 && i.selectionEnd === i.value.length && i.value.length > 0), true, "the box's words selected");
    // In a sketch the key is not Select all bodies.
    await page.click("#create-sketch");
    await pickPlane(page, "XY", false);
    await until(page, () => document.querySelector("#viewport").dataset.sketching === "true", null, "sketching");
    await onView(page);
    await page.keyboard.press("Control+a");
    await page.waitForTimeout(300);
    assert.equal((await picked(page)).filter((s) => s.startsWith("body:")).length, 0, "no body selected in a sketch");
    await page.context().close();
  });

  await check("1280 px: Shift-click adds the rows between; Ctrl-click adds or takes one out", async () => {
    const page = await fresh();
    await fourBodies(page);
    await openFolders(page);
    const all = await bodyIds(page);
    const row = (n) => `#browser .tree-row[data-node="body-${n}"]`;
    await page.click(row(1));
    await page.click(row(3), { modifiers: ["Shift"] });
    await selected(page, all.slice(0, 3), "Body 1, then Shift on Body 3: Bodies 1 to 3");
    await page.click(row(2), { modifiers: ["Control"] });
    await selected(page, [all[0], all[2]], "Ctrl on Body 2 takes it out");
    await page.click(row(4), { modifiers: ["Shift"] });
    await selected(page, all, "Shift on Body 4 ranges from Body 2 (Ctrl-clicked out, a file list's way), adding 2 and 4");
    if (shots) await page.screenshot({ path: `${shots}/select-all-shift-1280.png` });
    await page.click(row(4), { modifiers: ["Control"] });
    await selected(page, all.slice(0, 3), "Ctrl on Body 4 takes it out");
    await page.click(row(2));
    await selected(page, [all[1]], "a plain click selects only Body 2");
    // After Escape a Shift-click has no row to range from: it adds only its own.
    await page.keyboard.press("Escape");
    await selected(page, [], "Escape clears");
    await page.click(row(4), { modifiers: ["Shift"] });
    await selected(page, [all[3]], "Shift on Body 4 after Escape adds only it");
    await page.context().close();
  });

  await check("375 px: the Browser's Select all, a finger-sized button, selects every body; nothing scrolls sideways", async () => {
    const page = await fresh(375, true);
    await fourBodies(page, true);
    await openPanel(page, "browser", true);
    await openFolders(page);
    const button = page.locator('#browser .browser-folder:has(> details[data-node="bodies"]) > .select-all-bodies');
    const r = await button.boundingBox();
    assert.ok(r && r.width >= 44 && r.height >= 44, `Select all is ${r?.width} × ${r?.height} px`);
    await button.tap();
    await until(page, () => (document.body.dataset.selection ?? "").split(" ").filter((s) => s.startsWith("body:")).length === 4, null, "Select all selects all four").catch(async (e) => assert.fail(`${e.message}: "${await selection(page)}"`));
    assert.equal(await page.evaluate(() => document.querySelector('#browser details[data-node="bodies"]').open), true, "the tap did not fold the folder");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 375), "no sideways scrolling");
    if (shots) await page.screenshot({ path: `${shots}/select-all-button-375.png` });
    await page.context().close();
  });

  await check("no page errors", async () => assert.deepEqual(errors, []));
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
