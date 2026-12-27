// Browser check of the print preview and its time-lapse (H2b, H2c): with
// the 40 × 30 × 20 mm box built, the Slice page's Preview opens the
// print in 3D over the page: 100 layers of 0.2 mm, the legend naming the
// walls, solid layers and infill, the finished part drawn (the middle of the view is not
// the background). The Show card's switches hide kinds of line (the walls
// alone draw less than the whole box, every kind off draws next to
// nothing, Moves without plastic adds lines), and with no supports in the
// slice it says so in one line in place of the supports choices. The layer slider at layer 1 shows far less plastic than
// at 100; Play lays the print down from the first move, the scrubber moving
// on; a drag orbits the view. Escape closes it. At a desktop width with
// clicks and a phone's with taps, everything on screen. Then a plate on a
// column (plate-on-column.spindle) sliced with Supports ticked: the
// supports drawn green under it, No supports takes them away and Only
// supports leaves them alone.
// Run with `npm run e2e` (after `npm run build`); SHOTS=dir saves screenshots.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { preview } from "vite";
import { launch } from "./browser.mjs";
import { openSlice, pick, picked } from "./slice-page-lib.mjs";
import { startWithBox } from "./start.mjs";

const server = await preview({ preview: { port: 4197, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4197/";
const browser = await launch();
const shots = process.env.SHOTS;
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

async function fresh(width, tap) {
  const context = await browser.newContext({ viewport: { width, height: tap ? 667 : 800 }, hasTouch: tap, isMobile: tap });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto(url);
  await startWithBox(page, tap);
  return page;
}

/**
 * The 3D view's own picture, read from its canvas: not a screenshot of the screen there, which would also
 * catch the Show card and the dock floating over it (their look changes as switches are pressed or the
 * phone's strip scrolls, which once moved the count by 2 %).
 */
const canvasPicture = (page) => page.$eval("#print-preview-view canvas", (c) => c.toDataURL("image/png"));

/** 3D drawing taken away and given back, as when a laptop wakes: the same picture, shadows too, with nothing touched. */
async function comesBack(page) {
  const before = await canvasPicture(page);
  const f = await frames(page);
  await page.$eval("#print-preview-view canvas", (c) => {
    const lose = c.getContext("webgl2").getExtension("WEBGL_lose_context");
    c.addEventListener("webglcontextlost", () => setTimeout(() => lose.restoreContext(), 50), { once: true });
    lose.loseContext();
  });
  await page.waitForFunction((n) => Number(document.querySelector("#print-preview-view canvas").dataset.frames) > n, f, { timeout: 15000 }).catch(() => assert.fail("never drawn again"));
  assert.equal((await canvasPicture(page)) === before, true, "the picture it had");
}

/** Frames the view has drawn (print-view.ts counts them on its canvas). */
const frames = (page) => page.$eval("#print-preview-view canvas", (c) => Number(c.dataset.frames ?? 0));
/**
 * Does `act`, then waits until the view has drawn a frame after it, so the pixels read next are the changed picture (test
 * audit 2026-11-18 E-8: fixed 150 and 200 ms sleeps, while a frame drawn without a graphics card takes up to 2 s on CI).
 * A change that draws nothing fails here, by name.
 */
async function drawnAfter(page, act, what) {
  const f = await frames(page);
  await act();
  await page
    .waitForFunction((f) => Number(document.querySelector("#print-preview-view canvas")?.dataset.frames ?? 0) > f, f, { timeout: 30000 })
    .catch(() => assert.fail(`${what}: no frame drawn after it within 30 s`));
}
/** Presses each of `selectors` in turn, waiting for a drawn frame after every press: a wait after only the first of several presses (a frame drawn by the first) read the picture before the last had changed it ("Everything": 147 vs 260243 on CI). */
async function drawnAfterEach(page, selectors, press, what) {
  for (const sel of selectors) await drawnAfter(page, () => press(sel), `${what} (${sel})`);
}
/** The switches of the kinds of line shown now. */
const switchesOn = (page) => page.$$eval("#print-preview-legend button[aria-pressed='true']", (bs) => bs.map((b) => `#${b.id}`));
/** Waits for the view's first frame. */
const firstFrame = (page) => page.waitForFunction(() => Number(document.querySelector("#print-preview-view canvas")?.dataset.frames ?? 0) > 0, null, { timeout: 30000 });

/** How many of the view's pixels are not its background (#1b1e23) or the plate's greys: the plastic and the nozzle. */
async function coloured(page) {
  const png = await canvasPicture(page);
  return page.evaluate(async (url) => {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = new OffscreenCanvas(img.width, img.height);
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    let n = 0;
    // Saturated pixels only: the background and plate are greys (r, g, b within 40 of each other).
    for (let i = 0; i < d.length; i += 4) if (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) > 40) n++;
    return n;
  }, png);
}

/** How many of the view's saturated pixels have a hue (degrees) from `lo` to `hi`: solid infill's pink-red is about 345. */
async function hued(page, lo, hi) {
  const png = await canvasPicture(page);
  return page.evaluate(async ([url, lo, hi]) => {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = new OffscreenCanvas(img.width, img.height);
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      const [r, gg, b] = [d[i], d[i + 1], d[i + 2]];
      const max = Math.max(r, gg, b), min = Math.min(r, gg, b);
      if (max - min <= 40) continue;
      let h = max === r ? ((gg - b) / (max - min)) * 60 : max === gg ? (2 + (b - r) / (max - min)) * 60 : (4 + (r - gg) / (max - min)) * 60;
      if (h < 0) h += 360;
      if (h >= lo && h <= hi) n++;
    }
    return n;
  }, [png, lo, hi]);
}

const setRange = (page, sel, value) => page.$eval(sel, (el, v) => {
  el.value = String(v);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}, value);

for (const [width, tap] of [[1280, false], [375, true]]) {
  const at = `${width} px${tap ? ", taps" : ""}`;
  await check(`${at}: Preview shows the box's print in 3D, layer by layer, and plays its time-lapse`, async () => {
    const page = await fresh(width, tap);
    const press = (sel, timeout) => (tap ? page.tap(sel, { timeout }) : page.click(sel, { timeout }));
    try {
      await openSlice(page, tap);
      await press("#slice-page-preview");
      await page.waitForSelector("#print-preview[open] #print-preview-view canvas", { timeout: 60000 });
      assert.equal(await page.getAttribute("#print-preview-layers", "max"), "100", "20 mm / 0.2 mm");
      assert.equal(await page.textContent("#print-preview-layer-words"), "Layer 100 of 100 · 20.00 mm");
      const legend = await page.$$eval("#print-preview-legend li", (ls) => ls.map((l) => l.textContent));
      for (const k of ["Outer wall", "Inner wall", "Solid layers", "Infill"]) assert.ok(legend.includes(k), `legend has ${k}: ${legend}`);
      // Everything on screen at this width.
      for (const sel of ["#print-preview-play", "#print-preview-speed", "#print-preview-scrub", "#print-preview-layers", "#print-preview-close"]) {
        const r = await page.$eval(sel, (e) => e.getBoundingClientRect().toJSON());
        assert.ok(r.left >= 0 && r.right <= width + 0.5 && r.width > 0, `${sel} on screen: ${JSON.stringify(r)}`);
      }
      await firstFrame(page);
      const whole = await coloured(page);
      assert.ok(whole > 2000, `the finished box is drawn: ${whole} coloured pixels`);
      if (shots) await page.screenshot({ path: `${shots}/print-preview-${width}-done.png` });
      if (width === 1280) await comesBack(page);

      // The Show card: no supports in this print, so it says so and has nothing to press about them.
      assert.equal(await page.textContent("#print-preview-no-supports"), "No supports in this print.");
      assert.equal(await page.$("#print-preview-preset-only-supports, #print-preview-preset-all, #print-preview-show-support"), null);
      // Words to read and things to press are big enough: 13 px, and 40 px (44 to tap); each slider says what it moves.
      const small = await page.$$eval("#print-preview *", (es) => es.filter((e) => e.checkVisibility() && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 13 && getComputedStyle(e).fontSize !== "0px").map((e) => `${e.id || e.className}: ${getComputedStyle(e).fontSize}`));
      assert.deepEqual(small, [], "no words under 13 px (0 is the play button, drawn as a triangle)");
      const low = await page.$$eval("#print-preview button, #print-preview select", (es, least) => es.filter((e) => e.checkVisibility() && e.getBoundingClientRect().height < least - 0.5).map((e) => `${e.id}: ${e.getBoundingClientRect().height}`), tap ? 44 : 40);
      assert.deepEqual(low, [], "nothing to press under 40 px (44 to tap)");
      for (const [id, name] of [["scrub", "Time"], ["layers", "Layer"]]) assert.ok(await page.getByText(name, { exact: true }).first().isVisible(), `#print-preview-${id} says ${name}`);
      // A phone's heading: the time and the plastic whole, and the whole sentence a tap away.
      if (tap) {
        assert.match(await page.textContent("#print-preview-short"), /^\d+ min, \d+(\.\d)? g$/);
        assert.equal(await page.isVisible("#print-preview-words"), false);
        await press("#print-preview-short");
        assert.equal(await page.isVisible("#print-preview-words"), true);
        await press("#print-preview-short");
      } else assert.equal(await page.isVisible("#print-preview-words"), true);
      const on = await switchesOn(page);
      // Infill off: the top's pink solid infill goes (the walls stay, so plenty is still drawn).
      const pink = await hued(page, 330, 359);
      assert.ok(pink > 2000, `the top's solid infill is in view: ${pink}`);
      await drawnAfterEach(page, ["solid-infill", "sparse-infill"].map((k) => `#print-preview-show-${k}`), press, "infill off");
      const walls = await coloured(page);
      const pinkLeft = await hued(page, 330, 359);
      assert.ok(pinkLeft < pink * 0.05 && walls > 2000, `walls alone: ${pinkLeft} pink of ${pink}, ${walls} coloured`);
      if (shots) await page.screenshot({ path: `${shots}/print-preview-${width}-walls.png` });
      // Every kind off: next to nothing left (the nozzle).
      await drawnAfterEach(page, await switchesOn(page), press, "every kind off");
      const none = await coloured(page);
      assert.ok(none < whole * 0.1, `everything off: ${none} vs ${whole}`);
      // Travel on: its lines appear.
      await drawnAfter(page, () => press("#print-preview-show-travel"), "travel on");
      const travel = await coloured(page);
      assert.ok(travel > none, `travel lines drawn: ${travel} vs ${none}`);
      if (shots) await page.screenshot({ path: `${shots}/print-preview-${width}-travel.png` });
      await drawnAfterEach(page, ["#print-preview-show-travel", ...on], press, "everything back on");
      const back = await coloured(page);
      assert.ok(Math.abs(back - whole) < whole * 0.02, `every switch on brings it all back: ${back} vs ${whole}`);
      // The Show card on a phone is one strip, never most of the view.
      const card = await page.$eval("#print-preview-show", (e) => e.getBoundingClientRect().toJSON());
      if (tap) assert.ok(card.height <= 60, `the Show strip is one row: ${card.height}px`);

      // Layer 1 alone: far less plastic in view than the whole box.
      await drawnAfter(page, () => setRange(page, "#print-preview-layers", 1), "layer 1 alone");
      assert.equal(await page.textContent("#print-preview-layer-words"), "Layer 1 of 100 · 0.20 mm");
      const first = await coloured(page);
      assert.ok(first < whole * 0.8, `layer 1 shows less than the whole box: ${first} vs ${whole}`);
      if (shots) await page.screenshot({ path: `${shots}/print-preview-${width}-layer1.png` });

      // Halfway up by the slider, then play: the time-lapse runs on from there and the scrubber moves on.
      await setRange(page, "#print-preview-layers", 50);
      const before = Number(await page.inputValue("#print-preview-scrub"));
      await page.selectOption("#print-preview-speed", "10");
      await press("#print-preview-play");
      assert.equal(await page.textContent("#print-preview-play"), "Pause");
      // Waits for the clock to move rather than a fixed time: a browser drawing without a graphics card (as here) takes
      // up to a second a frame, and the clock moves on from the second frame.
      await page.waitForFunction((b) => Number(document.getElementById("print-preview-scrub").value) > b, before, { timeout: 15000 }).catch(() => assert.fail(`the time-lapse never moved on from ${before} in 15 s`));
      const after = Number(await page.inputValue("#print-preview-scrub"));
      assert.ok(after > before, `the time-lapse moved on: ${before} -> ${after}`);
      // While it plays, a browser drawing without a graphics card takes about a second a frame (twice that on a busy
      // runner) and a click waits on about ten of them: measured 9 s at 1 s a frame, 20 s at 2.2 s, so the 30 s default
      // ran out on a slow run (1 run in 3 on main). The button itself is steady; only the wait gets room.
      await press("#print-preview-play", 120000);
      assert.equal(await page.textContent("#print-preview-play"), "Play");
      if (shots) await page.screenshot({ path: `${shots}/print-preview-${width}-playing.png` });

      // A drag orbits the view: the picture changes, the clock does not.
      const box = await page.locator("#print-preview-view canvas").boundingBox();
      const stillAt = await page.inputValue("#print-preview-scrub");
      const shot = await page.locator("#print-preview-view canvas").screenshot();
      await drawnAfter(page, async () => {
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 30, { steps: 8 });
        await page.mouse.up();
      }, "the drag");
      assert.ok(!shot.equals(await page.locator("#print-preview-view canvas").screenshot()), "the view turned");
      assert.equal(await page.inputValue("#print-preview-scrub"), stillAt);
      if (shots) await page.screenshot({ path: `${shots}/print-preview-${width}-orbited.png` });

      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !document.getElementById("print-preview"));
    } finally {
      await page.context().close();
    }
  });
}

/** A 30 × 30 × 2 mm plate moved up onto a 10 × 10 × 10 mm column: its rim hangs in the air, so it needs supports. */
const plateOnColumn = readFileSync(new URL("./plate-on-column.spindle", import.meta.url));
const PLATE_ITEMS = ["feature-1", "feature-2", "feature-3"];

for (const [width, tap] of [[1280, false], [375, true]]) {
  const at = `${width} px${tap ? ", taps" : ""}`;
  await check(`${at}: a plate on a column sliced with supports shows them in green, and No supports and Only supports work`, async () => {
    const context = await browser.newContext({ viewport: { width, height: tap ? 667 : 800 }, hasTouch: tap, isMobile: tap });
    const page = await context.newPage();
    await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    const press = (sel) => (tap ? page.tap(sel) : page.click(sel));
    try {
      await page.goto(url);
      await page.setInputFiles("#open-file", { name: "plate.spindle", mimeType: "application/octet-stream", buffer: plateOnColumn });
      await page.waitForFunction((all) => [...document.querySelectorAll("#timeline li[data-item]")].map((li) => li.dataset.item).join() === all.join(), PLATE_ITEMS, { timeout: 15000 });
      await page.waitForFunction(() => document.querySelector("#viewport")?.dataset.rebuilding === "false", null, { timeout: 15000 });
      await openSlice(page, tap);
      assert.equal(await picked(page, "supports"), "Off", "supports start off");
      await pick(page, "supports", "Normal");
      assert.match(await picked(page, "supports"), /^Normal/);
      if (shots) await page.screenshot({ path: `${shots}/print-preview-${width}-supports-normal.png` });
      await press("#slice-page-preview");
      await page.waitForSelector("#print-preview[open] #print-preview-view canvas", { timeout: 60000 });
      // 12 mm / 0.2 mm = 60 layers.
      assert.equal(await page.getAttribute("#print-preview-layers", "max"), "60");
      const legend = await page.$$eval("#print-preview-legend li", (ls) => ls.map((l) => l.textContent));
      assert.ok(legend.includes("Support"), `legend has Support: ${legend}`);
      assert.equal(await page.$eval("#print-preview-show-support", (b) => b.disabled), false);
      assert.equal(await page.$("#print-preview-no-supports"), null, "no 'no supports' note");
      await firstFrame(page);
      // Supports are drawn green (0x3fbf7f: hue (2 + (127 − 63) / 128) × 60 = 150°); the plate over them hides some, so count from the side it's seen from.
      const green = await hued(page, 140, 160);
      assert.ok(green > 500, `supports drawn: ${green} green pixels`);
      if (shots) await page.screenshot({ path: `${shots}/print-preview-${width}-supports.png` });
      // No supports: the green goes, the part stays.
      await drawnAfter(page, () => press("#print-preview-preset-no-supports"), "No supports");
      const greenGone = await hued(page, 140, 160);
      const part = await coloured(page);
      assert.ok(greenGone < green * 0.05 && part > 2000, `no supports: ${greenGone} green of ${green}, ${part} coloured`);
      if (shots) await page.screenshot({ path: `${shots}/print-preview-${width}-no-supports.png` });
      // Only supports: the green alone (nothing but it and the nozzle).
      await drawnAfter(page, () => press("#print-preview-preset-only-supports"), "Only supports");
      const only = await coloured(page);
      const onlyGreen = await hued(page, 140, 160);
      assert.ok(onlyGreen >= green && onlyGreen > only * 0.8, `only supports: ${onlyGreen} green of ${only} coloured (was ${green} under the plate)`);
      if (shots) await page.screenshot({ path: `${shots}/print-preview-${width}-only-supports.png` });
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !document.getElementById("print-preview"));
      // Tree supports (P5d3): the same plate, branches instead of columns, still green, still 60 layers.
      await pick(page, "supports", "Tree");
      if (shots) await page.screenshot({ path: `${shots}/print-preview-${width}-supports-tree-picked.png` });
      await press("#slice-page-preview");
      await page.waitForSelector("#print-preview[open] #print-preview-view canvas", { timeout: 60000 });
      assert.equal(await page.getAttribute("#print-preview-layers", "max"), "60");
      assert.ok((await page.$$eval("#print-preview-legend li", (ls) => ls.map((l) => l.textContent))).includes("Support"), "tree legend has Support");
      await firstFrame(page);
      const treeGreen = await hued(page, 140, 160);
      assert.ok(treeGreen > 200, `tree supports drawn: ${treeGreen} green pixels`);
      if (shots) await page.screenshot({ path: `${shots}/print-preview-${width}-tree.png` });
      await drawnAfter(page, () => press("#print-preview-preset-only-supports"), "Only supports");
      const treeOnly = await hued(page, 140, 160);
      // Branches, not a block: less green seen alone than the columns showed alone.
      assert.ok(treeOnly > 200 && treeOnly < onlyGreen, `only tree supports: ${treeOnly} green, columns ${onlyGreen}`);
      if (shots) await page.screenshot({ path: `${shots}/print-preview-${width}-tree-only.png` });
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => !document.getElementById("print-preview"));
    } finally {
      await context.close();
    }
  });
}

await browser.close();
await server.close();
if (errors.length) {
  failed++;
  console.log(`not ok - page errors:\n  ${errors.join("\n  ")}`);
}
if (failed) process.exit(1);
