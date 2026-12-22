// Browser check that nothing jumps after an edit before it in the timeline (bug-reports #61), on two designs saved
// before the fix (Design data version 31), worked by hand:
// - no-jumps-wall.spindle: a wall drawn on YZ, a peg drawn on its top. Sketch 1, the wall's, deleted from the timeline:
//   the wall keeps its last shape and the peg stays on it, still so after a reload (it used to drop onto the origin).
// - no-jumps-crescent.spindle: circles r 20 at (0, 0) and r 15 at (25, 0), the left crescent (x -20..16) extruded 10.
//   A circle of 5 drawn at (-20, 0) cuts that crescent: the extrude keeps it and says so (it used to turn into the
//   right crescent, x 16..40). 1280 px with a mouse and 375 px with taps. Screenshots go to E2E_SHOTS when set.
// Port 4988. Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { launch } from "./browser.mjs";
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
  page.on("pageerror", (e) => errors.push(e.message));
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
  assert.deepEqual(errors, [], "no page errors");
} finally {
  await browser.close();
  await server.close();
}
