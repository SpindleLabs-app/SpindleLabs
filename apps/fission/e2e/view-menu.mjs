// Browser check of the menu on a body in the 3D view (missing basics, Ben
// 2026-11-04), on the 40 × 30 × 20 box a fresh design starts with. 1280 px
// with a mouse: a right-click on the box (the view's centre, where Insert
// framed it) selects its face and opens the menu of what can be done there, kept on
// screen; Hide hides Body 1 as one step ("Undo Hide Body 1"), Ctrl+Z shows
// it again; a right-click on empty space opens none. 375 px with a finger:
// a quick tap only selects, one moved first only turns the view; a finger
// held still 0.7 s opens the menu (CDP touch events, as a phone sends them),
// which stays open as it lifts, and its Delete takes the box out. The
// Delete and Backspace keys outside a sketch (round 2 hunt E5) delete the
// selected body's item, or the focused bar item's, the menu's way.
// Screenshots go to E2E_SHOTS when set. Run with `npm run e2e` (after
// `npm run build`).
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { launch } from "./browser.mjs";
import { preview } from "vite";
import { pinProperties } from "./properties.mjs";
import { closePanels, insertPreset, openPanel, sheetsClearFor, startWithBox } from "./start.mjs";

const server = await preview({ preview: { port: 4272, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4272/";
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

async function fresh(width = 1280, touch = false) {
  const context = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: touch });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto(url + "#design");
  await pinProperties(page);
  await startWithBox(page, touch);
  return sheetsClearFor(page);
}

const until = (page, fn, arg, what) => page.waitForFunction(fn, arg, { timeout: 8000 }).catch(async () => assert.fail(`${what}: timed out`));
const menuOpen = (page) => page.evaluate(() => document.getElementById("row-menu").open);
const highlight = (page) => page.evaluate(() => document.querySelector("#viewport").dataset.highlight ?? "");
const shot = async (page, name) => shots && page.screenshot({ path: `${shots}/${name}.png` });

/** A point of the canvas (fx, fy across and down it), checked to be the canvas on screen and not a panel over it. */
async function spot(page, fx, fy, tap = false) {
  await closePanels(page, tap);
  const box = await page.locator("#viewport canvas").boundingBox();
  const s = { x: box.x + fx * box.width, y: box.y + fy * box.height };
  const on = await page.evaluate(([x, y]) => {
    const e = document.elementFromPoint(x, y);
    return e?.tagName === "CANVAS" && e.closest("#viewport") ? "canvas" : e ? e.id || e.className || e.tagName : "nothing";
  }, [s.x, s.y]);
  if (on !== "canvas") throw new Error(`(${fx}, ${fy}) of the view is under ${on} on screen, not the canvas`);
  return s;
}

/** The open menu's box, checked to be on the screen whole. */
async function menuOnScreen(page, width) {
  const r = await page.locator("#row-menu").boundingBox();
  assert.ok(r && r.x >= 0 && r.y >= 0 && r.x + r.width <= width && r.y + r.height <= 800, `the menu is off screen at ${JSON.stringify(r)}`);
}

/** A right-click at the view's centre, where the box is after a sketch turned the view or not. */
async function rightClickBox(page) {
  await page.click('[data-view="home"]');
  await page.waitForTimeout(500);
  const at = await spot(page, 0.44, 0.5); // the front face, clear of its edges
  await page.mouse.click(at.x, at.y, { button: "right" });
  await until(page, () => document.getElementById("row-menu").open, null, "the menu");
}

/** Colour in the open menu: Properties opens at the swatches, whole on the screen, the keyboard on Grey, which the box wears. */
async function colourShown(page, tap = false) {
  await (tap ? page.tap("#row-menu-colour") : page.click("#row-menu-colour"));
  await until(page, () => {
    const on = document.activeElement;
    const r = on?.closest(".colour-swatches")?.getBoundingClientRect();
    return on?.title === "Grey (no colour)" && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth && document.elementFromPoint(r.left + r.width / 2, r.top + 6)?.closest("#properties") !== null;
  }, null, "the colours on screen");
  await page.waitForTimeout(300);
  await shot(page, `view-menu-colour-${tap ? 375 : 1280}`);
}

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

try {
  await check("1280 px: a right-click on the box selects its face and opens its menu of body jobs; Hide is one step, Ctrl+Z shows it again; none on empty space", async () => {
    const page = await fresh();
    const centre = await spot(page, 0.44, 0.5); // the front face, clear of its edges
    await page.mouse.click(centre.x, centre.y, { button: "right" });
    await until(page, () => document.getElementById("row-menu").open, null, "the menu");
    assert.equal(await page.getAttribute("#row-menu", "aria-label"), "Box 1");
    const entries = await page.$$eval("#row-menu button", (bs) => bs.map((b) => b.id));
    // The only body, so nothing to show only; what belongs to the timeline is not here.
    assert.deepEqual(entries, ["sketch-face", "extrude-face", "move", "duplicate", "colour", "hide", "edit", "rename", "delete"].map((a) => `row-menu-${a}`));
    assert.deepEqual(await page.$$eval("#row-menu button", (bs) => bs.filter((b) => b.disabled).map((b) => b.id)), [], "nothing greyed");
    assert.match(await highlight(page), /^faces \d+ edges $/, "one face of the box selected");
    await menuOnScreen(page, 1280);
    await shot(page, "view-menu-1280");
    // Sketch on this face: the sketch is open, one step, and Undo takes it away.
    await page.click("#row-menu-sketch-face");
    await until(page, () => document.querySelector("#viewport").dataset.sketching === "true", null, "the sketch on the face");
    assert.equal(await page.$$eval("#timeline li[data-item]", (l) => l.length), 2, "the box and the sketch");
    await page.click("#finish-sketch");
    await until(page, () => document.querySelector("#viewport").dataset.sketching !== "true", null, "the sketch closed");
    await page.keyboard.press("Control+z");
    await until(page, () => document.querySelectorAll("#timeline li[data-item]").length === 1, null, "the sketch undone");
    // Extrude this face: the tool is open on it.
    await page.locator("#viewport canvas").waitFor();
    await rightClickBox(page);
    await page.click("#row-menu-extrude-face");
    await until(page, () => /^Face of Box 1/.test(document.querySelector("#extrude-profile")?.textContent ?? ""), null, "Extrude on the face");
    await page.click("#extrude-cancel");
    await rightClickBox(page);
    await colourShown(page);
    await rightClickBox(page);
    await page.click("#row-menu-hide");
    await until(page, () => document.getElementById("undo").title === "Undo Hide Body 1 (Ctrl+Z)", null, "Hide recorded");
    assert.equal(await menuOpen(page), false);
    await until(page, () => document.querySelector("#viewport").dataset.highlight === "faces  edges ", null, "nothing selected once hidden").catch(async (e) => assert.fail(`${e.message} (shows "${await highlight(page)}")`));
    // Hidden, the box is not there to right-click: the centre opens nothing.
    await page.mouse.click(centre.x, centre.y, { button: "right" });
    await page.waitForTimeout(300);
    assert.equal(await menuOpen(page), false, "a menu opened on a hidden body's place");
    await page.keyboard.press("Control+z");
    await until(page, () => document.getElementById("undo").title !== "Undo Hide Body 1 (Ctrl+Z)", null, "Hide undone");
    // Empty space: the floor left of the framed box.
    const corner = await spot(page, 0.15, 0.65);
    await page.mouse.click(corner.x, corner.y, { button: "right" });
    await page.waitForTimeout(300);
    assert.equal(await menuOpen(page), false, "a menu opened on empty space");
    await page.context().close();
  });

  await check("375 px with a finger: a quick tap only selects; a finger held still opens the menu on screen, and its Delete takes the box out", async () => {
    const page = await fresh(375, true);
    const centre = await spot(page, 0.5, 0.5, true);
    const cdp = await page.context().newCDPSession(page);
    const touch = async (ms) => {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: centre.x, y: centre.y }] });
      await page.waitForTimeout(ms);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    await touch(80);
    await until(page, () => /faces \d/.test(document.querySelector("#viewport").dataset.highlight ?? "") || /edges \d/.test(document.querySelector("#viewport").dataset.highlight ?? ""), null, "the tap's pick");
    assert.equal(await menuOpen(page), false, "a quick tap opened the menu");
    // A finger held as long but moved 30 px first is turning the view, not asking for the menu.
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: centre.x, y: centre.y }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: centre.x + 30, y: centre.y }] });
    await page.waitForTimeout(700);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(200);
    assert.equal(await menuOpen(page), false, "a moved finger opened the menu");
    // Held still (the view may have turned: the centre is still on the box), the menu opens and stays open once lifted.
    await touch(700);
    await until(page, () => document.getElementById("row-menu").open, null, "the held finger's menu");
    await page.waitForTimeout(300);
    assert.equal(await menuOpen(page), true, "the menu shut as the finger lifted");
    assert.equal(await page.getAttribute("#row-menu", "aria-label"), "Box 1");
    await menuOnScreen(page, 375);
    await shot(page, "view-menu-375");
    await colourShown(page, true);
    await closePanels(page, true);
    await touch(700);
    await until(page, () => document.getElementById("row-menu").open, null, "the menu again");
    await page.tap("#row-menu-delete");
    await until(page, () => document.getElementById("undo").title === "Undo Delete Box 1 (Ctrl+Z)", null, "Delete recorded");
    // The selection leaves once the rebuild after the delete has run, which can be after Undo's title changes (merge queue, #306).
    await until(page, () => document.querySelector("#viewport").dataset.highlight === "faces  edges ", null, "nothing selected once deleted").catch(async (e) => assert.fail(`${e.message} (shows "${await highlight(page)}")`));
    await page.context().close();
  });
  await check("1280 px, round 2 hunt E5: Delete with the box selected in the view deletes Box 1 as one step, Ctrl+Z brings it back; Backspace on its focused bar item too; with nothing selected the key does nothing", async () => {
    const page = await fresh();
    const items = () => page.$$eval("#timeline [data-item]", (lis) => lis.length);
    const undoTitle = () => page.evaluate(() => document.getElementById("undo").title);
    // Nothing selected, focus on the page: nothing happens.
    await page.evaluate(() => document.activeElement?.blur());
    const before = await undoTitle();
    await page.keyboard.press("Delete");
    await page.waitForTimeout(400);
    assert.equal(await items(page), 1, "nothing selected: nothing deleted");
    assert.equal(await undoTitle(), before, "and nothing recorded");
    // The box's face clicked in the view (a click selects it), then Delete: nothing is built from Box 1, so it goes at once.
    const centre = await spot(page, 0.5, 0.5);
    await page.mouse.click(centre.x, centre.y);
    await until(page, () => /faces \d|edges \d/.test(document.querySelector("#viewport").dataset.highlight ?? ""), null, "the face selected");
    await page.keyboard.press("Delete");
    await until(page, () => document.getElementById("undo").title === "Undo Delete Box 1 (Ctrl+Z)", null, "Delete recorded as one step");
    await until(page, () => document.querySelectorAll("#timeline [data-item]").length === 0, null, "Box 1 gone");
    await page.keyboard.press("Control+z");
    await until(page, () => document.querySelectorAll("#timeline [data-item]").length === 1, null, "Ctrl+Z brings it back");
    // Backspace with Box 1's bar item focused (the keyboard's way to a timeline item).
    await page.focus("#timeline [data-item] .timeline-bar-press");
    await page.keyboard.press("Backspace");
    await until(page, () => document.querySelectorAll("#timeline [data-item]").length === 0, null, "Backspace on the bar item deletes it");
    await shot(page, "delete-key-1280");
    await page.context().close();
  });
  for (const [width, touch] of [[1280, false], [375, true]]) {
    await check(`${width} px: Show only this body hides the other body as one step, Show all brings it back; from the view's menu and a Body row's (quick wins)`, async () => {
      const page = await fresh(width, touch);
      await insertPreset(page, "cylinder", touch);
      await until(page, () => document.querySelectorAll("#browser [data-node^=body-]").length === 2, null, "two bodies");
      const hidden = () => page.$$eval("#browser [data-node^=body-]", (rows) => rows.filter((r) => r.closest(".browser-row-hidden")).map((r) => r.dataset.node));
      const undoTitle = () => page.evaluate(() => document.getElementById("undo").title);
      // Body 1's row menu (its ⋯ button, for touch too): Show only this body.
      await openPanel(page, "browser", touch);
      if (touch) await page.tap("[data-more=body-1]");
      else await page.click("[data-more=body-1]");
      await until(page, () => document.getElementById("row-menu").open, null, "the row menu");
      assert.equal(await page.isDisabled("#row-menu-show-all"), true, "Show all is off with every body shown");
      if (touch) await page.tap("#row-menu-show-only");
      else await page.click("#row-menu-show-only");
      await until(page, () => document.getElementById("undo").title === "Undo Show only Body 1 (Ctrl+Z)", null, "one step");
      assert.deepEqual(await hidden(), ["body-2"]);
      await shot(page, `show-only-${width}`);
      // Show all from the same menu: both shown again, one step.
      await openPanel(page, "browser", touch);
      if (touch) await page.tap("[data-more=body-1]");
      else await page.click("[data-more=body-1]");
      await until(page, () => document.getElementById("row-menu").open, null, "the row menu again");
      if (touch) await page.tap("#row-menu-show-all");
      else await page.click("#row-menu-show-all");
      await until(page, () => document.getElementById("undo").title === "Undo Show all bodies (Ctrl+Z)", null, "Show all, one step");
      assert.deepEqual(await hidden(), []);
      // Undo puts the one-body view back.
      if (touch) await page.tap("#undo");
      else await page.click("#undo");
      await until(page, () => document.getElementById("undo").title === "Undo Show only Body 1 (Ctrl+Z)", null, "undone");
      assert.deepEqual(await hidden(), ["body-2"]);
      await page.context().close();
    });
  }
} finally {
  await browser.close();
  server.httpServer.close();
}
assert.deepEqual(errors, [], "no page errors");
if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
