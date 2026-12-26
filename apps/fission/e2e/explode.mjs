// Browser check of Exploded view (Ben, 2026-11-04): Inspect ▾ Exploded view
// draws the bodies pulled apart, view only. 1280 px with a mouse: off with
// one body; with a box and a cylinder it turns on (pressed, its bar shown,
// the view drawn differently), the Spread slider moves them further, Done
// draws them where they were, and nothing goes on Undo; a tool opening
// (Move) turns it off. 375 px with taps: from Inspect ▾, the bar fits the
// screen, takes little of the view, and its Done is finger-sized. At both
// widths the Spread knob reaches both ends of its slider (issue #470).
// Screenshots go to E2E_SHOTS when set. Run with `npm run e2e` (after
// `npm run build`).
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { launch } from "./browser.mjs";
import { preview } from "vite";
import { pinProperties } from "./properties.mjs";
import { insertPreset, sheetsClearFor, startWithBox } from "./start.mjs";

const server = await preview({ preview: { port: 4302, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4302/";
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
const shot = async (page, name) => shots && page.screenshot({ path: `${shots}/${name}.png` });
const exploded = (page) => page.evaluate(() => document.querySelector("#viewport").dataset.exploded ?? "");
/**
 * The box around the bodies as the view draws them, "lo x y z hi x y z" in mm (the workspace notes it each time it
 * draws them). Not the view's pixels: they never hold still (two pictures of an idle view a second apart differ), so
 * comparing them could not fail when the bodies stay put, and assert.deepEqual on two that differ builds a diff of
 * every byte, which took over 8 GB and got CI's runner shut down (2026-11-05).
 */
const drawnBox = (page) => page.evaluate(() => document.querySelector("#viewport").dataset.drawnBox ?? "");
/** The drawn box's size summed over x, y and z. */
const spanOf = (box) => {
  const v = box.split(" ").map(Number);
  return v[3] - v[0] + (v[4] - v[1]) + (v[5] - v[2]);
};

/** The radius of the ball Exploded view framed when it opened, and the half diagonal of a drawn box, in mm. */
const framedRadius = (page) => page.evaluate(() => Number(document.querySelector("#viewport").dataset.explodeFramed));
const reachOf = (box) => {
  const v = box.split(" ").map(Number);
  return Math.hypot(v[3] - v[0], v[4] - v[1], v[5] - v[2]) / 2;
};

/** Adds a cylinder by Insert ▾ and waits for its Body 2 row. */
async function addCylinder(page, tap = false) {
  await insertPreset(page, "cylinder", tap);
  await until(page, () => document.getElementById("undo").title.startsWith("Undo Insert"), null, "the cylinder inserted");
  await until(page, () => [...document.querySelectorAll("#browser *")].some((e) => e.textContent?.trim() === "Body 2"), null, "Body 2's row");
}

/**
 * Where the Spread slider's knob reaches at `value`, in screen pixels from the slider's own left and right edges
 * (issue #470: a style for text boxes padded the slider, so its bar ran on past where the knob can go and at 100
 * the knob stopped about 10 px short of the end). Read from a picture of the slider alone, which holds still (it is
 * not the 3D view): the knob and the filled bar are the accent colour, so the first and last accent-coloured pixel
 * on its middle row give the gaps at either end. At 0 the knob's own left edge must touch the left end (gap within
 * 2 px, for anti-aliasing), at 100 its right edge the right end.
 */
async function knobGaps(page, value) {
  await page.locator("#explode-spread").fill(value);
  const png = await page.locator("#explode-spread").screenshot();
  return page.evaluate(async (bytes) => {
    const img = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: "image/png" }));
    const c = new OffscreenCanvas(img.width, img.height);
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    const row = g.getImageData(0, Math.floor(img.height / 2), img.width, 1).data;
    // The accent: blue well over red, as the slider's fill and knob are (and its unfilled bar and background are not).
    const accent = (x) => row[4 * x + 2] > 180 && row[4 * x + 2] - row[4 * x] > 100;
    const xs = [...Array(img.width).keys()].filter(accent);
    return xs.length === 0 ? null : { left: xs[0], right: img.width - 1 - xs[xs.length - 1] };
  }, [...png]);
}

/** Asserts the knob reaches both ends: issue #470. */
async function knobReachesEnds(page) {
  const atMax = await knobGaps(page, "100");
  assert.ok(atMax && atMax.right <= 2, `at 100 the knob stops ${atMax?.right} px short of the slider's right end`);
  const atMin = await knobGaps(page, "0");
  assert.ok(atMin && atMin.left <= 2, `at 0 the knob stops ${atMin?.left} px short of the slider's left end`);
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
  await check("1280 px: off with one body; with two it pulls them apart, the slider spreads them further, Done puts the view back, nothing recorded, and Move turns it off", async () => {
    const page = await fresh();
    assert.equal(await page.isDisabled("#inspect-explode"), true, "Exploded view is on with one body");
    await page.click("#inspect-menu");
    assert.match((await page.getAttribute("#inspect-menu-explode", "title")) ?? "", /Exploded view/);
    await page.keyboard.press("Escape");
    await addCylinder(page);
    await until(page, () => !document.getElementById("inspect-explode").hasAttribute("aria-disabled"), null, "Exploded view on with two bodies");
    const undoBefore = await page.getAttribute("#undo", "title");
    const together = await drawnBox(page);
    assert.notEqual(together, "", "the drawn box is noted");
    await page.click("#inspect-explode");
    await until(page, () => document.querySelector("#viewport").dataset.exploded === "0.5", null, "exploded at half");
    assert.equal(await page.getAttribute("#inspect-explode", "aria-pressed"), "true");
    assert.equal(await page.isVisible("#explode-bar"), true, "the bar shows");
    assert.equal(await page.inputValue("#explode-spread"), "50");
    const apart = await drawnBox(page);
    assert.ok(spanOf(apart) > spanOf(together), `exploded, the bodies are drawn no further apart: ${apart} against ${together}`);
    const framed = await framedRadius(page);
    await shot(page, "explode-1280");
    // The slider to 100: further apart still.
    await page.locator("#explode-spread").fill("100");
    await until(page, () => document.querySelector("#viewport").dataset.exploded === "1", null, "spread 1");
    const further = await drawnBox(page);
    assert.ok(spanOf(further) > spanOf(apart), `Spread 100 draws them no further apart than 50: ${further} against ${apart}`);
    // Framed once, as it opened, with room for the whole slider: the ball framed holds the box drawn at 100 (its half diagonal, to 1 %).
    assert.ok(framed > 0.99 * reachOf(further), `framed ${framed} mm for bodies reaching ${reachOf(further)} mm at 100`);
    assert.ok(framed > 1.2 * reachOf(together), `framed ${framed} mm, no more than the bodies together need (${reachOf(together)} mm)`);
    assert.equal(await framedRadius(page), framed, "the slider moved the camera");
    assert.equal(await page.getAttribute("#undo", "title"), undoBefore, "Exploded view went on Undo");
    // Issue #470: the knob reaches both ends of the slider.
    await knobReachesEnds(page);
    // Done: the bodies drawn where they are again.
    await page.click("#explode-done");
    await until(page, () => document.querySelector("#viewport").dataset.exploded === "", null, "off");
    assert.equal(await page.isVisible("#explode-bar"), false);
    assert.equal(await page.getAttribute("#inspect-explode", "aria-pressed"), "false");
    assert.equal(await drawnBox(page), together, "Done did not draw the bodies where they were");
    // On again, then Move: the tool works on the bodies where they are, so the view goes back.
    await page.click("#inspect-explode");
    await until(page, () => document.querySelector("#viewport").dataset.exploded === "0.5", null, "on again");
    await page.click("#modify-menu");
    await page.click("#modify-menu-move");
    await until(page, () => document.querySelector("#viewport").dataset.exploded === "", null, "Move turned it off");
    assert.equal(await page.isVisible("#explode-bar"), false);
    await page.context().close();
  });

  await check("print check: its marks are drawn where the bodies really are, so while exploded they go away and come back after Done", async () => {
    const page = await fresh();
    await addCylinder(page);
    await until(page, () => !document.getElementById("inspect-explode").hasAttribute("aria-disabled"), null, "Exploded view on with two bodies");
    await page.click("#inspect-print-check");
    await until(page, () => !!document.querySelector("#viewport").dataset.printCheck, null, "the print check's summary");
    const before = await page.evaluate(() => document.querySelector("#viewport").dataset.printCheck);
    await page.click("#inspect-explode");
    await until(page, () => document.querySelector("#viewport").dataset.exploded === "0.5", null, "exploded");
    await until(page, () => document.querySelector("#viewport").dataset.printCheck === undefined, null, "the print check's marks gone while exploded");
    assert.equal(await page.getAttribute("#inspect-print-check", "aria-pressed"), "true", "exploding turned the print check off");
    await page.click("#explode-done");
    await until(page, () => document.querySelector("#viewport").dataset.printCheck !== undefined, null, "the print check back after Done");
    assert.equal(await page.evaluate(() => document.querySelector("#viewport").dataset.printCheck), before);
    await page.context().close();
  });

  await check("375 px with taps: from Inspect ▾, its bar fits the screen and takes little of the view, Done finger-sized", async () => {
    const page = await fresh(375, true);
    await addCylinder(page, true);
    await page.tap("#inspect-menu");
    await until(page, () => !document.getElementById("inspect-menu-explode")?.hasAttribute("aria-disabled") && !document.getElementById("inspect-menu-explode")?.disabled, null, "the menu's entry on");
    await page.tap("#inspect-menu-explode");
    await until(page, () => document.querySelector("#viewport").dataset.exploded === "0.5", null, "exploded");
    const bar = await page.locator("#explode-bar").boundingBox();
    const v = await page.locator("#viewport").boundingBox();
    assert.ok(bar.x >= 0 && bar.x + bar.width <= 375, `the bar is off screen at ${JSON.stringify(bar)}`);
    assert.ok(bar.width * bar.height < 0.15 * v.width * v.height, `the bar covers ${Math.round((100 * bar.width * bar.height) / (v.width * v.height))}% of the view`);
    const done = await page.locator("#explode-done").boundingBox();
    assert.ok(done.height >= 44, `Done is ${done.height} px tall`);
    await knobReachesEnds(page); // issue #470
    await page.locator("#explode-spread").fill("100");
    await shot(page, "explode-375");
    await page.tap("#explode-done");
    await until(page, () => document.querySelector("#viewport").dataset.exploded === "", null, "off");
    await page.context().close();
  });
} finally {
  await browser.close();
  server.httpServer.close();
}
assert.deepEqual(errors, [], "no page errors");
if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
