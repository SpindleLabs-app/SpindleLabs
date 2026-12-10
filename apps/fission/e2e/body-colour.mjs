// Browser check of body colours (step 66b): the default 40 × 30 × 20 box starts grey; Orange in Properties' Colour row
// paints all 6 of its faces orange in the view (the top face's pixel turns red-heavy: Orange is #f28c28, red well above
// blue, where the grey #9aa7b8 has blue above red), the row says "Orange" with that swatch pressed, and it is one undo
// step: Undo brings the grey back, Redo the orange. A custom colour typed into the picker is the same. At 1280 × 800 with
// the mouse and at 375 × 667 with taps, where every swatch must sit inside the window. Screenshots go to E2E_SHOTS when
// set. Run with `npm run e2e`.
import assert from "node:assert/strict";
import { launch } from "./browser.mjs";
import { decodePng } from "./png.mjs";
import { preview } from "vite";
import { pinProperties } from "./properties.mjs";
import { closePanels, openPanel, startWithBox } from "./start.mjs";

const server = await preview({ preview: { port: 4271, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4271/?test-hooks";
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;

const until = (page, fn, arg, what, timeout = 10000) => page.waitForFunction(fn, arg, { timeout }).catch(() => assert.fail(`${what}: timed out`));
const camera = (page) => page.evaluate(() => window.fissionTest.camera());
const canvasBox = (page) => page.locator("#viewport canvas").boundingBox();
const nextFrame = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const sub = (a, b) => a.map((x, i) => x - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => a.map((x) => x / Math.sqrt(dot(a, a)));
const T = Math.tan(Math.PI / 8);
function toScreen(cam, box, p) {
  const forward = unit(sub(cam.target, cam.position));
  const right = unit(cross(forward, cam.up));
  const up = cross(right, forward);
  const v = sub(p, cam.position);
  const aspect = box.width / box.height;
  const nx = dot(v, right) / (dot(v, forward) * T * aspect);
  const ny = dot(v, up) / (dot(v, forward) * T);
  return { x: box.x + ((nx + 1) / 2) * box.width, y: box.y + ((1 - ny) / 2) * box.height };
}
/** The canvas pixel under the middle of the box's top face (20, 15, 20), [r, g, b]: the canvas keeps its drawing buffer. */
async function topPixel(page) {
  await nextFrame(page);
  const box = await canvasBox(page);
  const s = toScreen(await camera(page), box, [20, 15, 20]);
  const u = await page.evaluate(() => document.querySelector("#viewport canvas").toDataURL("image/png"));
  const img = decodePng(Buffer.from(u.slice(u.indexOf(",") + 1), "base64"));
  const [x, y] = [Math.round(s.x - box.x), Math.round(s.y - box.y)];
  const i = 4 * (y * img.width + x);
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
}
const isOrange = ([r, g, b]) => r - b > 80 && r > g && g > b;
const isGrey = ([r, , b]) => b > r;

async function open(width, height, tap) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: tap });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(url);
  await startWithBox(page, tap);
  return { page, context };
}

/** The element's box, checked inside the window. */
async function onScreen(page, sel, width, height) {
  const r = await page.$eval(sel, (e) => e.getBoundingClientRect().toJSON());
  assert.ok(r.width > 0 && r.left >= 0 && r.right <= width && r.top >= 0 && r.bottom <= height, `${sel} on screen at ${width} × ${height}: ${JSON.stringify(r)}`);
}

const swatch = (name) => `#body-colour .colour-swatch[title="${name}"]`;
const coloured = (page) => page.evaluate(() => document.querySelector("#viewport [data-face-colours], #viewport[data-face-colours]")?.dataset.faceColours ?? null);

try {
  for (const [width, height, tap] of [[1280, 800, false], [375, 667, true]]) {
    const { page, context } = await open(width, height, tap);
    const press = (sel) => (tap ? page.tap(sel) : page.click(sel));
    try {
      await closePanels(page, tap);
      assert.ok(isGrey(await topPixel(page)), `the box starts grey: ${await topPixel(page)}`);
      assert.equal(await coloured(page), null, "no face has a colour of its own");
      await pinProperties(page); // the panel shows for a while, then folds; pinned it stays (a no-op on a phone)
      await openPanel(page, "properties", tap);
      await page.locator("#body-colour").scrollIntoViewIfNeeded();
      assert.equal(await page.isVisible("#body-colour"), true, "the Colour row shows for the box");
      assert.equal(await page.textContent("#body-colour-words"), "Grey");
      for (const name of ["Grey (no colour)", "Red", "Orange", "Brown"]) await onScreen(page, swatch(name), width, height);
      await onScreen(page, "#body-colour .colour-custom", width, height);
      if (shots) await page.screenshot({ path: `${shots}/colour-row-${width}.png` });
      await press(swatch("Orange"));
      await until(page, () => document.querySelector("#body-colour-words")?.textContent === "Orange", null, "the row says Orange");
      assert.equal(await page.getAttribute(swatch("Orange"), "aria-pressed"), "true");
      assert.equal(await page.getAttribute(swatch("Grey (no colour)"), "aria-pressed"), "false");
      // A box has 6 faces, all of one body: all 6 coloured.
      await until(page, () => document.querySelector("#viewport [data-face-colours], #viewport[data-face-colours]")?.dataset.faceColours === "6", null, "6 faces coloured");
      await closePanels(page, tap);
      const lit = await topPixel(page);
      assert.ok(isOrange(lit), `the top face is orange: ${lit}`);
      if (shots) await page.screenshot({ path: `${shots}/colour-orange-${width}.png` });
      // One undo step: Undo is grey again, Redo orange again.
      await press("#undo");
      await until(page, () => !document.querySelector("#viewport [data-face-colours], #viewport[data-face-colours]"), null, "undo takes the colour off");
      assert.ok(isGrey(await topPixel(page)), "grey after Undo");
      await press("#redo");
      await until(page, () => document.querySelector("#viewport [data-face-colours], #viewport[data-face-colours]")?.dataset.faceColours === "6", null, "redo puts it back");
      assert.ok(isOrange(await topPixel(page)), "orange after Redo");
      // A custom colour, as the browser's picker hands it over: a pure blue #0000ff reads blue in the view.
      await openPanel(page, "properties", tap);
      await page.locator("#body-colour").scrollIntoViewIfNeeded();
      await page.$eval("#body-colour-custom", (el) => {
        el.value = "#0000ff";
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await until(page, () => document.querySelector("#body-colour-words")?.textContent === "#0000ff", null, "the row says #0000ff");
      assert.equal(await page.$eval("#body-colour .colour-custom", (e) => e.hasAttribute("data-picked")), true);
      await closePanels(page, tap);
      const blue = await topPixel(page);
      assert.ok(blue[2] > blue[0] + 80 && blue[2] > blue[1] + 80, `the top face is blue: ${blue}`);
      if (shots) await page.screenshot({ path: `${shots}/colour-custom-${width}.png` });
    } finally {
      await context.close();
    }
  }
  assert.deepEqual(errors, [], "no page errors");
  console.log("body-colour: ok");
} finally {
  await browser.close();
  await server.close();
}
