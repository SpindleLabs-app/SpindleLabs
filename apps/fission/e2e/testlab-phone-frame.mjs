// Browser check of the view framed above TestLab's phone sheet (UI review R2b), behind ?testlab, in a real Chromium on
// the real kernel, with taps at 375 × 667.
// - TestLab opens its sheet by itself and frames the part above it: the view says how many px the sheet covers
//   (`data-view-cover`, the canvas's bottom less the sheet's top), and every corner of the 40 × 20 × 10 box is on screen
//   in the strip above the sheet, worked out from the camera with the strip's own pinhole sums (the strip as tall as the
//   canvas less the cover, its middle the camera's target), and on top there is the canvas, not the sheet. The same
//   camera with the old whole-canvas sums puts a corner under the sheet, so the check can tell the two apart.
// - A pixel at the box's middle is the part's, not the backdrop's.
// - Turning the part with the sheet open keeps it above the sheet.
// - Shutting the sheet with its pill: no cover, and the part keeps its size on screen (10 mm across the target, square to
//   the line of sight, is as many px as before, to half a px).
// - Picking with the sheet open (R2c): the box still whole above the sheet, the front and top tapped in that strip.
// - After a Run on the real kernel, the results card's Top face tapped: the sheet stays open and the view turns to the
//   top, framed above the sheet (its middle in the strip, the part's pixel there).
// - At 1280 px no cover is ever set.
// Deliberate breaks (each must turn a check red): BREAK=stay takes the stay mark off the sheet (no framing),
// BREAK=look puts the sheet away when a face name is tapped (as before R2b).
// Screenshots: E2E_SHOTS=<dir> saves testlab-phone-frame-{open,turned,shut,picking,face}-375.png and -1280.png.
import assert from "node:assert/strict";
import { preview } from "vite";
import { launch, listenErrors } from "./browser.mjs";
import { pressUntil } from "./start.mjs";
import { openFold, openStep } from "./testlab-step.mjs";

const PORT = 4675;
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: "error" });
const browser = await launch();
const shots = process.env.E2E_SHOTS;
const BREAK = process.env.BREAK ?? "";
const errors = [];
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`ok - ${name}`);
  } catch (e) {
    failed++;
    console.log(`not ok - ${name}\n  ${(e.stack ?? String(e)).split("\n").join("\n  ")}`);
  }
}
const until = (page, fn, arg, what, timeout = 15000) => page.waitForFunction(fn, arg, { timeout }).catch(() => assert.fail(`${what}: timed out`));
const sheetOpen = (page) => page.evaluate(() => document.querySelector("#properties-toggle")?.getAttribute("aria-expanded") === "true");
const settledOpen = async (page) => {
  await page.waitForTimeout(500);
  return sheetOpen(page);
};

const block = { formatVersion: 2, links: [], materials: [], name: "Block", units: { length: "mm" }, workspaces: { design: { nextId: 2, profiles: [], sketches: [], version: 4, timeline: { features: [{ dependsOn: [], id: "feature-1", intent: { parameters: { width: 40, depth: 20, height: 10 }, summary: "Box: 40 × 20 × 10 mm", type: "box" }, provenance: { from: [], self: { id: "feature-1", label: "Box 1", workspace: "design" } }, suppressed: false }] } } } };
const CORNERS = [0, 40].flatMap((x) => [0, 20].flatMap((y) => [0, 10].map((z) => [x, y, z])));

const sub = (a, b) => a.map((x, i) => x - b[i]);
const add = (a, b) => a.map((x, i) => x + b[i]);
const scale = (a, k) => a.map((x) => x * k);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => a.map((x) => x / Math.hypot(...a));
const T = Math.tan(Math.PI / 8); // the 45° field of view

/** The camera, the canvas's box, the px under the sheet and the sheet's top, read together. */
async function viewNow(page) {
  return page.evaluate(() => {
    const canvas = document.querySelector("#viewport canvas").getBoundingClientRect();
    const sheet = document.querySelector("#properties");
    const open = document.querySelector("#properties-toggle")?.getAttribute("aria-expanded") === "true";
    return {
      cam: window.fissionTest.camera(),
      canvas: { x: canvas.left, y: canvas.top, width: canvas.width, height: canvas.height },
      cover: Number(document.querySelector("#viewport").dataset.viewCover ?? 0),
      sheetTop: open && sheet ? sheet.getBoundingClientRect().top : null,
    };
  });
}

/**
 * World point `p` on screen. The picture is framed in the strip `shown` px tall at the canvas's top: a pinhole camera
 * whose image is that strip (vertical field 45° over `shown`, so aspect width / shown), the target at its middle.
 * `shown` = the canvas's height gives the old whole-canvas framing.
 */
function onScreen(view, p, shown) {
  const { cam, canvas } = view;
  const forward = unit(sub(cam.target, cam.position));
  const right = unit(cross(forward, cam.up));
  const up = cross(right, forward);
  const v = sub(p, cam.position);
  const ahead = dot(v, forward);
  return { x: canvas.x + ((dot(v, right) / (ahead * T * (canvas.width / shown)) + 1) / 2) * canvas.width, y: canvas.y + ((1 - dot(v, up) / (ahead * T)) / 2) * shown };
}

async function still(page) {
  let last = null;
  for (let i = 0; i < 60; i++) {
    await page.waitForTimeout(100);
    const now = await page.evaluate(() => window.fissionTest.camera());
    if (last !== null && ["position", "target"].every((k) => now[k].every((x, j) => Math.abs(x - last[k][j]) < 1e-6))) return now;
    last = now;
  }
  assert.fail("the camera never came to rest");
}

/** The view's pixel at a screen point against the backdrop's at the canvas's left edge on the same row: whether it differs. */
const partPixel = (page, x, y) =>
  page.evaluate(([x, y]) => {
    const canvas = document.querySelector("#viewport canvas");
    const r = canvas.getBoundingClientRect();
    const k = canvas.width / r.width;
    const c = document.createElement("canvas");
    c.width = canvas.width;
    c.height = canvas.height;
    const g = c.getContext("2d");
    g.drawImage(canvas, 0, 0);
    const at = (px, py) => [...g.getImageData(Math.round(px * k), Math.round(py * k), 1, 1).data.slice(0, 3)];
    const here = at(x - r.left, y - r.top);
    const back = at(2, y - r.top);
    return { here, back, differs: here.some((v, i) => Math.abs(v - back[i]) > 30) };
  }, [x, y]);

const onTopAt = (page, x, y) =>
  page.evaluate(([x, y]) => {
    const e = document.elementFromPoint(x, y);
    return e?.tagName === "CANVAS" && e.closest("#viewport") ? "canvas" : e ? e.id || String(e.className) || e.tagName : "nothing";
  }, [x, y]);

/** Every corner of the box in the strip above the sheet, the canvas on top at each. */
async function framedAbove(page, what) {
  const view = await viewNow(page);
  assert.ok(view.sheetTop !== null, `${what}: the sheet is open`);
  const bottom = view.canvas.y + view.canvas.height;
  // The cover is what the sheet hides of the canvas: its bottom less the sheet's top (to a px, as the view rounds it).
  assert.ok(Math.abs(view.cover - (bottom - view.sheetTop)) <= 1, `${what}: the view's cover ${view.cover} is the sheet's ${bottom - view.sheetTop}`);
  const shown = view.canvas.height - view.cover;
  for (const c of CORNERS) {
    const s = onScreen(view, c, shown);
    assert.ok(s.y > view.canvas.y && s.y < view.sheetTop, `${what}: corner ${c} at y ${s.y.toFixed(1)} is above the sheet (${view.sheetTop.toFixed(1)})`);
    assert.ok(s.x > view.canvas.x && s.x < view.canvas.x + view.canvas.width, `${what}: corner ${c} at x ${s.x.toFixed(1)} is on the view`);
    const under = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("#properties") !== null, [s.x, s.y]);
    assert.ok(!under, `${what}: corner ${c} is not under the sheet`);
  }
  return view;
}

async function newPage(width, height) {
  const phone = width <= 640;
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  await page.addInitScript((b) => {
    if (b === "stay") new MutationObserver(() => document.querySelector("#properties[data-sheet-stays]")?.removeAttribute("data-sheet-stays")).observe(document, { subtree: true, attributes: true, attributeFilter: ["data-sheet-stays"] });
    if (b === "look") addEventListener("click", (e) => e.target instanceof Element && e.target.closest("button[data-testlab-face]") && document.querySelector("#properties-toggle")?.dispatchEvent(new CustomEvent("sheet-close")), true);
  }, BREAK);
  listenErrors(page, errors);
  await page.goto(`http://localhost:${PORT}/?testlab&test-hooks#design`);
  await page.locator("#start-hint").waitFor();
  await page.setInputFiles("#open-file", { name: "block.spindle", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(block)) });
  await page.waitForFunction(() => document.querySelector("#volume")?.textContent === "8,000 mm³");
  return { context, page };
}

/**
 * Taps world point `p` while picking: the sheet stays open (UI review R2c), so the strip's sums above it, failing when
 * anything but the canvas is on top (the sheet included).
 */
async function tapOn(page, p) {
  await until(page, () => Number(document.querySelector("#viewport").dataset.viewCover ?? 0) > 0, null, "the cover kept while picking");
  await still(page);
  const view = await viewNow(page);
  const s = onScreen(view, p, view.canvas.height - view.cover);
  assert.equal(await onTopAt(page, s.x, s.y), "canvas", `(${s.x}, ${s.y}) is the canvas`);
  await page.touchscreen.tap(s.x, s.y);
}

try {
  await check("375 × 667 taps: the part framed above TestLab's open sheet, turned and shut keeping its size, and a face shown with the sheet open", async () => {
    const { context, page } = await newPage(375, 667);
    assert.equal(await page.evaluate(() => document.querySelector("#viewport").dataset.viewCover), undefined, "Design's view has no cover");
    await page.evaluate(() => (location.hash = "#simulate"));
    await until(page, () => document.querySelector("[data-testlab=situation-skip]") !== null, null, "What is it for? offered");
    assert.ok(await settledOpen(page), "TestLab opened its sheet by itself");
    await page.tap("[data-testlab=situation-skip]");
    await until(page, () => document.querySelector(".testlab-steps") !== null, null, "the steps");
    await page.selectOption(".testlab-steps select[name=material]", "pla");
    await until(page, () => document.querySelector(".testlab-steps > li[data-step=made]")?.dataset.done === "true", null, "PLA chosen");
    await until(page, () => Number(document.querySelector("#viewport").dataset.viewCover ?? 0) > 0, null, "the view framed above the sheet");
    await still(page);

    // Framed above the sheet; the old whole-canvas framing of the same camera would put a corner under it.
    const open = await framedAbove(page, "TestLab opened");
    const lowest = Math.max(...CORNERS.map((c) => onScreen(open, c, open.canvas.height).y));
    assert.ok(lowest > open.sheetTop, `the whole-canvas sums put the lowest corner at ${lowest.toFixed(1)}, under the sheet at ${open.sheetTop.toFixed(1)}`);
    const middle = onScreen(open, [20, 10, 10], open.canvas.height - open.cover);
    assert.ok((await partPixel(page, middle.x, middle.y)).differs, "the box's top middle is drawn where the strip's sums put it");
    if (shots) await page.screenshot({ path: `${shots}/testlab-phone-frame-open-375.png` });

    // Turned by a finger-sized drag with the sheet open: still above it.
    const r = open.canvas;
    const y0 = r.y + 40;
    await page.mouse.move(r.x + 60, y0);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(r.x + 60 + 10 * i, y0 + 2 * i);
    await page.mouse.up();
    await still(page);
    assert.ok(await sheetOpen(page), "turning leaves the sheet open");
    await framedAbove(page, "turned");
    if (shots) await page.screenshot({ path: `${shots}/testlab-phone-frame-turned-375.png` });

    // The pill shuts the sheet: no cover, and 10 mm across the target, square to the line of sight, keeps its px.
    const across = (view, shown) => {
      const right = unit(cross(unit(sub(view.cam.target, view.cam.position)), view.cam.up));
      const a = onScreen(view, add(view.cam.target, scale(right, -5)), shown), b = onScreen(view, add(view.cam.target, scale(right, 5)), shown);
      return Math.hypot(b.x - a.x, b.y - a.y);
    };
    const before = await viewNow(page);
    const wide = across(before, before.canvas.height - before.cover);
    await pressUntil(page, "#properties-toggle", "false", true);
    await until(page, () => document.querySelector("#viewport").dataset.viewCover === undefined, null, "no cover once the sheet shut");
    await still(page);
    const shut = await viewNow(page);
    const wideShut = across(shut, shut.canvas.height);
    assert.ok(Math.abs(wideShut - wide) <= 0.5, `the part keeps its size: 10 mm was ${wide.toFixed(2)} px, now ${wideShut.toFixed(2)} px`);
    assert.ok(Math.hypot(...sub(shut.cam.target, before.cam.target)) < 1e-9, "the camera still looks at the same spot");
    if (shots) await page.screenshot({ path: `${shots}/testlab-phone-frame-shut-375.png` });

    // A study set up by taps with the sheet open (R2c: the part is picked in the strip above it, still whole there), then
    // Run on the real kernel.
    await pressUntil(page, "#properties-toggle", "true", true);
    await openStep(page, "held");
    await page.tap("[data-testlab=pick-held]");
    await until(page, () => document.querySelector("#testlab-view-hint")?.hidden === false, null, "picking");
    assert.ok(await settledOpen(page), "picking leaves the sheet open");
    await still(page);
    await framedAbove(page, "picking");
    await tapOn(page, [20, 0, 5]);
    await until(page, () => document.querySelector(".testlab-page-held li")?.textContent?.startsWith("Front face"), null, "the front held");
    if (shots) await page.screenshot({ path: `${shots}/testlab-phone-frame-picking-375.png` });
    await page.tap(".testlab-steps [data-testlab=pick-held]"); // the step's own Done picking
    await openStep(page, "pushed");
    await page.tap("[data-testlab=add-load]");
    await tapOn(page, [20, 10, 10]);
    await until(page, () => document.querySelector(".testlab-page-load li")?.textContent?.startsWith("Top face"), null, "the top pushed");
    await page.tap(".testlab-steps [data-testlab=pick-load]");
    assert.ok(await sheetOpen(page), "the sheet open all through picking");
    await openStep(page, "run");
    await page.tap("[data-testlab=run]");
    await until(page, () => document.querySelector(".testlab-results button[data-testlab-face]") !== null, null, "Run's result", 120000);

    // The card's Top face: the sheet stays open and the view turns to the top, framed above the sheet.
    await openFold(page, true); // the card's Details, where its faces are named
    const face = page.locator(".testlab-results button[data-testlab-face]", { hasText: "Top face" }).first();
    await face.scrollIntoViewIfNeeded();
    await face.tap();
    await page.waitForTimeout(100);
    await still(page);
    assert.ok(await settledOpen(page), "the sheet stays open when a face's name is tapped");
    const looked = await framedAbove(page, "the top looked at");
    const top = onScreen(looked, [20, 10, 10], looked.canvas.height - looked.cover);
    assert.ok(Math.abs(top.y - (looked.canvas.y + (looked.canvas.height - looked.cover) / 2)) < 0.25 * (looked.canvas.height - looked.cover), `the top's middle near the strip's middle: ${top.y.toFixed(1)}`);
    assert.ok((await partPixel(page, top.x, top.y)).differs, "the top's middle is drawn there, above the sheet");
    if (shots) await page.screenshot({ path: `${shots}/testlab-phone-frame-face-375.png` });
    await context.close();
  });

  await check("1280 px: the panel beside the view, never a cover", async () => {
    const { context, page } = await newPage(1280, 800);
    await page.evaluate(() => (location.hash = "#simulate"));
    await until(page, () => document.querySelector("[data-testlab=situation-skip]") !== null, null, "What is it for? offered");
    await page.click("[data-testlab=situation-skip]");
    await until(page, () => document.querySelector("[data-testlab=pick-held]") !== null, null, "the set-up");
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => document.querySelector("#viewport").dataset.viewCover), undefined, "no cover at 1280 px");
    if (shots) await page.screenshot({ path: `${shots}/testlab-phone-frame-1280.png` });
    await context.close();
  });
} finally {
  await browser.close();
  await new Promise((done) => server.httpServer.close(done));
}
assert.deepEqual(errors, [], "no page errors");
if (failed > 0) process.exit(1);
