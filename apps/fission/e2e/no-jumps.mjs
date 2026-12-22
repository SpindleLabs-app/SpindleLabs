// Browser check that nothing jumps after an edit before it in the timeline (bug-reports #61), on five designs saved
// before the fix (Design data version 31), worked by hand:
// - no-jumps-wall.spindle: a wall drawn on YZ, a peg drawn on its top. Sketch 1, the wall's, deleted from the timeline:
//   the wall keeps its last shape and the peg stays on it, still so after a reload (it used to drop onto the origin).
// - no-jumps-crescent.spindle: circles r 20 at (0, 0) and r 15 at (25, 0), the left crescent (x -20..16) extruded 10.
//   A circle of 5 drawn at (-20, 0) cuts that crescent: the extrude keeps it and says so (it used to turn into the
//   right crescent, x 16..40).
// And three more (bug-reports #75), a mouse at 1280 px:
// - no-jumps-plate.spindle: a plate 60 x 40 x 10 with a 10 mm hole in its middle. A circle of 25 drawn about its middle
//   cuts it up: it keeps its shape and says so (it used to become its own middle, x 5..55).
// - no-jumps-tab.spindle: a plate 40 x 30 x 10, and a tab 5 thick, x 32..40, drawn from the right end of the plate's
//   projected front edge. The plate's right side deleted and drawn again: the tab stays (it used to be x 0..40).
// - no-jumps-rounded.spindle: a plate 40 x 30 x 5 with its right corners rounded by 5. That radius sized 5 and the bottom, 30
//   long from x 5, typed 60: the plate is 70 long with its corners as they were (one used to turn inside out).
// 1280 px with a mouse and 375 px with taps. Screenshots go to E2E_SHOTS when set.
// Port 4988. Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { launch, listenErrors } from "./browser.mjs";
import { preview } from "vite";
import { closePanels } from "./start.mjs";

const server = await preview({ preview: { port: 4988, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4988/";
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;

const until = (page, fn, arg, what, timeout = 15000) => page.waitForFunction(fn, arg, { timeout }).catch(async () => assert.fail(`${what}: timed out`));
const press = (page, sel, tap) => (tap ? page.tap(sel) : page.click(sel));
const camera = (page) => page.evaluate(() => window.fissionTest.camera());
async function rebuilt(page) {
  await until(page, () => document.querySelector("#viewport")?.dataset.rebuilding === "false", null, "the rebuild landed");
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}
async function settle(page) {
  let last = null;
  for (let i = 0; i < 100; i++) {
    await page.waitForTimeout(100);
    const now = await camera(page);
    if (last && [...now.position, ...now.target].every((x, k) => Math.abs(x - [...last.position, ...last.target][k]) < 1e-6)) return;
    last = now;
  }
  throw new Error("the camera never settled");
}
const sub = (a, b) => a.map((x, i) => x - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => a.map((x) => x / Math.sqrt(dot(a, a)));
/** Clicks (or taps) the world point `p` as the camera sees it now. */
async function at(page, p, tap) {
  const [cam, box] = [await camera(page), await page.locator("#viewport canvas").boundingBox()];
  const forward = unit(sub(cam.target, cam.position));
  const right = unit(cross(forward, cam.up));
  const v = sub(p, cam.position);
  const half = dot(v, forward) * Math.tan(Math.PI / 8);
  const x = box.x + ((dot(v, right) / ((half * box.width) / box.height) + 1) / 2) * box.width;
  const y = box.y + ((1 - dot(v, cross(right, forward)) / half) / 2) * box.height;
  if (tap) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

/** The project file `name` opened in Design in a fresh window. */
async function open(name, items, tap) {
  const context = await browser.newContext({ viewport: tap ? { width: 375, height: 740 } : { width: 1280, height: 800 }, hasTouch: tap, isMobile: tap });
  const page = await context.newPage();
  listenErrors(page, errors);
  await page.goto(`${url}?test-hooks#design`);
  await page.locator("#start-hint").waitFor({ timeout: 60000 });
  await page.setInputFiles("#open-file", { name, mimeType: "application/json", buffer: readFileSync(new URL(`./${name}`, import.meta.url)) });
  await until(page, (n) => document.querySelectorAll("#timeline li[data-item]").length === n, items, "the file open", 60000);
  await rebuilt(page);
  await settle(page);
  return page;
}
/** What the view draws: its bounds, "x0,y0,z0 x1,y1,z1" as numbers to 0.01 mm. */
const drawn = (page) => page.$eval("#viewport", (v) => (v.dataset.drawnBox.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map((x) => Math.round(Number(x) * 100) / 100 + 0));
const warning = (page) => page.$eval("#kept-warning", (e) => (e.hidden ? "" : e.textContent));

/** Item `id`'s menu from the bar (a right-click, or a tap on it and then its ⋯), and `action` chosen in it. */
async function menu(page, id, action, tap) {
  await closePanels(page, tap);
  const item = page.locator(`#timeline [data-item="${id}"]`);
  if (tap) {
    await item.tap();
    await page.tap(`#timeline [data-more="${id}"]`);
  } else await item.click({ button: "right" });
  await press(page, `#row-menu-${action}`, tap);
}
/** The bounds drawn are `want` (to 0.05 mm: a round edge is drawn by its facets). */
const isAt = async (page, want, what) => {
  const got = await drawn(page);
  assert.ok(got.length === 6 && got.every((x, k) => Math.abs(x - want[k]) <= 0.05), `${what}: drawn at ${got}, not ${want}`);
};

/** Sketch `id` opened by a double-click on the bar, looked at straight. */
async function sketchOpen(page, id) {
  await closePanels(page, false);
  await page.locator(`#timeline [data-item="${id}"]`).dblclick();
  await until(page, () => document.querySelector("#viewport").dataset.sketching === "true", null, "the sketch open");
  await settle(page);
}
async function finish(page) {
  await page.click("#finish-sketch");
  await until(page, () => document.querySelector("#viewport").dataset.sketching !== "true", null, "the sketch closed");
  await rebuilt(page);
}
/** The least and most x (to 0.001 mm) of the exported STL's corners at height `z`. */
async function topAt(page, z) {
  await closePanels(page, false);
  const [file] = await Promise.all([page.waitForEvent("download"), page.click("#toolbar [data-op=export_stl]")]);
  const b = readFileSync(await file.path());
  const x = [];
  for (let c = 0; c < 3 * b.readUInt32LE(80); c++) {
    const from = 84 + 50 * Math.floor(c / 3) + 12 + 12 * (c % 3);
    if (Math.abs(b.readFloatLE(from + 8) - z) < 1e-4) x.push(b.readFloatLE(from));
  }
  return [Math.min(...x), Math.max(...x)].map((v) => Math.round(v * 1000) / 1000);
}

try {
  for (const tap of [false, true]) {
    const width = tap ? 375 : 1280;
    {
      // Box 1 is 0..5 each way; the wall x 0..10, y 20..60, z 0..30; the peg on its top x 3..7, y 36..44, z 30..36.
      const page = await open("no-jumps-wall.spindle", 5, tap);
      const all = [0, 0, 0, 10, 60, 36];
      await isAt(page, all, "the wall and its peg as saved");
      await menu(page, "sketch-2", "delete", tap);
      await page.locator("#delete-ask-confirm").waitFor();
      await press(page, "#delete-ask-confirm", tap);
      await until(page, () => document.querySelectorAll("#timeline li[data-item]").length === 4, null, "Sketch 1 gone");
      await rebuilt(page);
      await isAt(page, all, "Sketch 1 deleted, the peg still on the wall");
      assert.match(await warning(page), /Extrude 1/, "the wall says it keeps its last shape");
      if (shots) await page.screenshot({ path: `${shots}/no-jumps-wall-${width}.png` });
      // The browser keeps the design a moment after an edit (see leave-save.mjs); then it opens as it was on screen.
      await page.waitForTimeout(1500);
      await page.reload();
      await until(page, () => document.querySelectorAll("#timeline li[data-item]").length === 4, null, "the design back after a reload", 60000);
      await rebuilt(page);
      await isAt(page, all, "opened again");
      await page.context().close();
      console.log(`ok - a wall's sketch deleted: the peg on it stays, opened again too (${width} px${tap ? ", taps" : ""})`);
    }
    {
      const page = await open("no-jumps-crescent.spindle", 3, tap);
      const left = [-20, -20, 0, 16, 20, 10];
      await isAt(page, left, "the left crescent as saved (Box 1, 0..10 each way, inside its bounds)");
      await menu(page, "sketch-2", "edit-sketch", tap);
      await until(page, () => document.querySelector("#viewport").dataset.sketching === "true", null, "the sketch open");
      await settle(page);
      await press(page, "#sketch-tool-circle", tap);
      await closePanels(page, tap);
      await settle(page);
      for (const p of [[-20, 0, 0], [-15, 0, 0]]) {
        await at(page, p, tap);
        await page.waitForTimeout(400);
      }
      assert.match(await page.$eval("#undo", (b) => b.title), /circle/i, "the circle is drawn");
      await press(page, "#finish-sketch", tap);
      await until(page, () => document.querySelector("#viewport").dataset.sketching !== "true", null, "the sketch closed");
      await rebuilt(page);
      await isAt(page, left, "a circle drawn across the crescent: the extrude keeps it, not the right one (x 16..40)");
      assert.match(await warning(page), /no longer has the region/, "and says so");
      if (shots) await page.screenshot({ path: `${shots}/no-jumps-crescent-${width}.png` });
      await page.context().close();
      console.log(`ok - a circle drawn across the crescent extruded: it stays that crescent and says so (${width} px${tap ? ", taps" : ""})`);
    }
  }
  {
    const page = await open("no-jumps-plate.spindle", 2, false);
    const all = [0, 0, 0, 60, 40, 10];
    await isAt(page, all, "the plate as saved");
    await sketchOpen(page, "sketch-2");
    await page.click("#sketch-tool-circle");
    for (const p of [[30, 20, 0], [55, 20, 0]]) {
      await at(page, p, false);
      await page.waitForTimeout(400);
    }
    assert.match(await page.$eval("#undo", (b) => b.title), /circle/i, "the circle is drawn");
    await finish(page);
    await isAt(page, all, "a circle drawn about the plate's middle: the plate keeps its shape");
    assert.match(await warning(page), /no longer has the region/, "and says so");
    if (shots) await page.screenshot({ path: `${shots}/no-jumps-plate.png` });
    await page.context().close();
    console.log("ok - a circle drawn evenly about a plate's middle: the plate stays and says so");
  }
  {
    const page = await open("no-jumps-tab.spindle", 4, false);
    assert.deepEqual(await topAt(page, 5), [32, 40], "the tab as saved");
    await sketchOpen(page, "sketch-5");
    await page.click("#sketch-tool-select");
    await at(page, [40, 15, 0], false);
    await page.waitForTimeout(300);
    await page.keyboard.press("Delete");
    await until(page, () => /delete/i.test(document.querySelector("#undo").title), null, "the plate's right side deleted");
    await page.keyboard.press("l");
    for (const p of [[40, 0, 0], [40, 30, 0]]) {
      await at(page, p, false);
      await page.waitForTimeout(400);
    }
    await until(page, () => /line/i.test(document.querySelector("#undo").title), null, "and drawn again");
    await finish(page);
    assert.equal(await warning(page), "", "the plate is whole again");
    assert.deepEqual(await topAt(page, 5), [32, 40], "the tab where it was");
    await page.waitForTimeout(1500);
    await page.reload();
    await until(page, () => document.querySelectorAll("#timeline li[data-item]").length === 4, null, "the design back after a reload", 60000);
    await rebuilt(page);
    assert.deepEqual(await topAt(page, 5), [32, 40], "opened again");
    if (shots) await page.screenshot({ path: `${shots}/no-jumps-tab.png` });
    await page.context().close();
    console.log("ok - a side beside a projected edge drawn again: the tab drawn from its end stays there, opened again too");
  }
  {
    const page = await open("no-jumps-rounded.spindle", 2, false);
    await isAt(page, [0, 0, 0, 40, 30, 5], "the rounded plate as saved");
    await sketchOpen(page, "sketch-1");
    await page.click("#sketch-tool-dimension");
    for (const [p, size] of [[[35 + 5 * Math.SQRT1_2, 5 - 5 * Math.SQRT1_2, 0], "5"], [[20, 0, 0], "60"]]) {
      await at(page, p, false);
      await until(page, () => document.querySelector("#typed-entry")?.hidden === false, null, `the box for ${size}`);
      await page.keyboard.type(size);
      await page.keyboard.press("Enter");
      await until(page, () => document.querySelector("#typed-entry")?.hidden !== false, null, `${size} taken`);
    }
    if (shots) await page.screenshot({ path: `${shots}/no-jumps-rounded.png` });
    await finish(page);
    await isAt(page, [0, 0, 0, 70, 30, 5], "the bottom typed 60: 5 + 60 + 5 long, still 30 wide");
    await page.context().close();
    console.log("ok - a rounded plate's bottom typed 60: it is 70 long, its corners as they were");
  }
  assert.deepEqual(errors, [], "no page or console errors");
} finally {
  await browser.close();
  await server.close();
}
