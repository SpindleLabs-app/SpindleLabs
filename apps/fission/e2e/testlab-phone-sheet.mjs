// Browser check of TestLab's set-up sheet staying with the person on a phone (UI review R2 and R3a, Ben 10 Dec: "the
// Properties sheet keeps closing"), behind ?testlab, in a real Chromium on the real kernel, with taps at 375 × 667.
// - TestLab opened on a phone opens its Properties sheet by itself (the set-up is that sheet), and again on coming back.
// - A tap on the view beside the part, or a drag turning the part, leaves the sheet open (in Design a tap there still
//   puts the sheet away, as before).
// - UI review R2c (Ben, 12 Dec): Pick faces to hold leaves the sheet open; the part is framed in the room above it (R2b),
//   a face is tapped there and listed in the open sheet at once, and the step's own Done picking is on screen, a
//   finger's size, nothing over it, clear of the bottom bar, so no Done is drawn over the view. The same for Add load.
// - The sheet shut by hand (the Properties pill) while picking: Done under the picking hint, a finger's size, on top and
//   clear of the bottom bar; Done brings the sheet back by itself on the same step, picking over, the faces listed.
// - The Properties pill still shuts it (the person's own choice wins), and it stays shut.
// - At 320 × 568, the smallest phone: picking with the sheet open, the step's Done picking in sight, a face tapped above.
// - At 1280 px: no Done over the view and no mark on the panel.
// Deliberate breaks (each must turn a check red): BREAK=stay takes the stay mark off the sheet, BREAK=open swallows the
// page's asks to show the sheet, BREAK=back only those once picking has begun, BREAK=done hides Done over the view,
// BREAK=conceal puts the sheet away when a pick button is pressed (as before R2c).
// Screenshots: E2E_SHOTS=<dir> saves testlab-phone-sheet-{open,turned,picking,load,shut,back}-375.png and -picking-320.png.
import assert from "node:assert/strict";
import { preview } from "vite";
import { launch, listenErrors } from "./browser.mjs";
import { openPanel, pressUntil } from "./start.mjs";
import { openStep } from "./testlab-step.mjs";
import { screenOf } from "./view-point.mjs";

const PORT = 4673;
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
/** Waits a moment (a sheet sliding, a stray close landing late), then reads whether the sheet is open. */
const settledOpen = async (page) => {
  await page.waitForTimeout(500);
  return sheetOpen(page);
};

const block = { formatVersion: 2, links: [], materials: [], name: "Block", units: { length: "mm" }, workspaces: { design: { nextId: 2, profiles: [], sketches: [], version: 4, timeline: { features: [{ dependsOn: [], id: "feature-1", intent: { parameters: { width: 40, depth: 20, height: 10 }, summary: "Box: 40 × 20 × 10 mm", type: "box" }, provenance: { from: [], self: { id: "feature-1", label: "Box 1", workspace: "design" } }, suppressed: false }] } } } };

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

/** What is on top at a screen point: "canvas" for the view's own canvas, else the element's id or class. */
const onTopAt = (page, x, y) =>
  page.evaluate(([x, y]) => {
    const e = document.elementFromPoint(x, y);
    return e?.tagName === "CANVAS" && e.closest("#viewport") ? "canvas" : e ? e.id || String(e.className) || e.tagName : "nothing";
  }, [x, y]);

/** Taps world point `p`, failing when anything but the view's canvas is on top there (the open sheet included). */
async function tapOn(page, p) {
  await still(page); // the view framed above the sheet
  const s = await screenOf(page, p);
  assert.equal(await onTopAt(page, s.x, s.y), "canvas", `(${s.x}, ${s.y}) is the canvas`);
  await page.touchscreen.tap(s.x, s.y);
}

/** A spot on the view above the sheet, beside the part: the canvas, left of the middle, just under the pills. */
async function besideThePart(page) {
  const r = await page.locator("#viewport canvas").boundingBox();
  const sheet = await page.locator("#properties").boundingBox();
  const p = { x: r.x + 24, y: Math.min(r.y + 120, (sheet?.y ?? r.y + 200) - 20) };
  assert.equal(await onTopAt(page, p.x, p.y), "canvas", "the spot beside the part is the canvas");
  return p;
}

/** Done over the view: shown, a finger's size, on top, under the hint and above the bottom bar. */
async function doneShown(page) {
  const d = await page.evaluate(() => {
    const b = document.querySelector("[data-testlab=view-done]");
    const hint = document.querySelector("#testlab-view-hint");
    if (b === null || b.hidden || hint === null || hint.hidden) return null;
    const r = b.getBoundingClientRect();
    const h = hint.getBoundingClientRect();
    const bar = document.querySelector("#viewport .view-controls").getBoundingClientRect();
    const mid = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
    return { height: r.height, top: r.top, bottom: r.bottom, hintBottom: h.bottom, barTop: bar.top, onTop: mid === b || b.contains(mid), text: b.textContent };
  });
  assert.ok(d !== null, "Done over the view while picking on a phone");
  assert.equal(d.text, "Done");
  assert.ok(d.height >= 44, `Done is a finger's size: ${JSON.stringify(d)}`);
  assert.ok(d.onTop, `nothing covers Done: ${JSON.stringify(d)}`);
  assert.ok(d.top >= d.hintBottom && d.bottom <= d.barTop, `Done under the hint, above the bottom bar: ${JSON.stringify(d)}`);
}
/** The open step's own Done picking (`data`: pick-held, pick-load): on screen, a finger's size, nothing over it, above the bar. */
async function stepDoneInSight(page, data) {
  const d = await page.evaluate((data) => {
    const b = document.querySelector(`.testlab-steps [data-testlab=${data}]`);
    if (b === null) return null;
    const r = b.getBoundingClientRect();
    const bar = document.querySelector("#viewport .view-controls").getBoundingClientRect();
    const mid = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
    return { text: b.textContent, height: r.height, top: r.top, bottom: r.bottom, left: r.left, right: r.right, barTop: bar.top, width: innerWidth, onTop: mid === b || b.contains(mid) };
  }, data);
  assert.ok(d !== null, `the step's ${data} button is in the open sheet`);
  assert.equal(d.text, "Done picking");
  assert.ok(d.height >= 44, `a finger's size: ${JSON.stringify(d)}`);
  assert.ok(d.top >= 0 && d.bottom <= d.barTop && d.left >= 0 && d.right <= d.width, `on screen, above the bottom bar: ${JSON.stringify(d)}`);
  assert.ok(d.onTop, `nothing covers it: ${JSON.stringify(d)}`);
}
/** The view framed above the open sheet: the stay mark on and a cover of more than nothing. */
const framedAbove = (page) => page.evaluate(() => Number(document.querySelector("#viewport").dataset.viewCover ?? 0) > 0);
const doneHidden = (page) => page.evaluate(() => document.querySelector("[data-testlab=view-done]")?.hidden !== false);

async function newPage(width, height) {
  const phone = width <= 640;
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  await page.addInitScript((b) => {
    if (b === "stay") new MutationObserver(() => document.querySelector("#properties[data-sheet-stays]")?.removeAttribute("data-sheet-stays")).observe(document, { subtree: true, attributes: true, attributeFilter: ["data-sheet-stays"] });
    // "open": every ask to show the sheet swallowed; "back": only those after picking has once begun (Done shown).
    const picked = () => document.querySelector("[data-testlab=view-done]:not([hidden])") !== null && (window.__e2ePicked = true);
    if (b === "open" || b === "back") addEventListener("DOMContentLoaded", () => new MutationObserver(picked).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["hidden"] }));
    if (b === "open" || b === "back") addEventListener("properties-reveal", (e) => e.target instanceof Element && e.target.closest(".testlab-page") && (b === "open" || window.__e2ePicked) && e.stopImmediatePropagation(), true);
    // "conceal": a pick button pressed puts the sheet away, as TestLab did before R2c.
    if (b === "conceal") addEventListener("click", (e) => e.target instanceof Element && e.target.closest("[data-testlab=pick-held], [data-testlab=add-load]") && e.target.dispatchEvent(new Event("properties-conceal", { bubbles: true })), true);
    if (b === "done") addEventListener("DOMContentLoaded", () => document.head.append(Object.assign(document.createElement("style"), { textContent: ".testlab-view-done:not(#none):not(#no) { display: none !important; }" })));
  }, BREAK);
  listenErrors(page, errors);
  await page.goto(`http://localhost:${PORT}/?testlab&test-hooks#design`);
  await page.locator("#start-hint").waitFor();
  await page.setInputFiles("#open-file", { name: "block.spindle", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(block)) });
  await page.waitForFunction(() => document.querySelector("#volume")?.textContent === "8,000 mm³");
  return { context, page };
}

try {
  await check("375 × 667 taps: TestLab's sheet opens by itself, stays open while the view is tapped or turned, and comes back after picking", async () => {
    const { context, page } = await newPage(375, 667);
    assert.equal(await sheetOpen(page), false, "Design starts with the sheet shut");
    await page.evaluate(() => (location.hash = "#simulate"));
    await until(page, () => document.querySelector("[data-testlab=situation-skip]") !== null, null, "What is it for? offered");
    assert.ok(await settledOpen(page), "TestLab opened its sheet by itself");
    await page.tap("[data-testlab=situation-skip]");
    await until(page, () => document.querySelector(".testlab-steps") !== null, null, "the steps");
    await page.selectOption(".testlab-steps select[name=material]", "pla");
    await until(page, () => document.querySelector(".testlab-steps > li[data-step=made]")?.dataset.done === "true", null, "PLA chosen");
    await page.tap("[data-testlab=step-next]");
    await until(page, () => document.querySelector(".testlab-steps > li[data-open=true]")?.dataset.step === "held", null, "Next opens step 2");
    if (shots) await page.screenshot({ path: `${shots}/testlab-phone-sheet-open-375.png` });

    // A tap on the view beside the part: the sheet stays.
    const spot = await besideThePart(page);
    await page.touchscreen.tap(spot.x, spot.y);
    assert.ok(await settledOpen(page), "a tap beside the part leaves the sheet open");
    // A drag on the view turns the part: the sheet stays, the camera moved.
    const before = await page.evaluate(() => window.fissionTest.camera());
    await page.mouse.move(spot.x + 40, spot.y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(spot.x + 40 + 12 * i, spot.y + 2 * i);
    await page.mouse.up();
    const after = await still(page);
    assert.ok(after.position.some((x, i) => Math.abs(x - before.position[i]) > 1e-3), "the drag turned the part");
    assert.ok(await settledOpen(page), "turning the part leaves the sheet open");
    if (shots) await page.screenshot({ path: `${shots}/testlab-phone-sheet-turned-375.png` });

    // Pick faces to hold (R2c): the sheet stays open, the part framed above it; the step's Done picking in sight, no
    // Done over the view; the front face tapped above the sheet and listed in it at once.
    await page.tap('#viewport [data-view="home"]');
    await still(page);
    await page.tap("[data-testlab=pick-held]");
    await until(page, () => document.querySelector("#testlab-view-hint")?.hidden === false, null, "picking");
    assert.ok(await settledOpen(page), "the sheet stays open while picking");
    assert.ok(await framedAbove(page), "the view framed above the open sheet");
    await stepDoneInSight(page, "pick-held");
    assert.ok(await doneHidden(page), "no Done over the view: the step's own is in sight");
    await tapOn(page, [20, 0, 5]);
    await until(page, () => [...document.querySelectorAll(".testlab-page-held .testlab-page-faces li:not(.testlab-page-none)")].map((li) => li.querySelector("span")?.textContent).join() === "Front face", null, "the front face held");
    assert.ok(await settledOpen(page), "a face tapped: the sheet still open");
    if (shots) await page.screenshot({ path: `${shots}/testlab-phone-sheet-picking-375.png` });
    await page.tap(".testlab-steps [data-testlab=pick-held]");
    await until(page, () => document.querySelector("[data-testlab=pick-held]")?.textContent === "Pick faces to hold", null, "the step's Done picking ends picking");
    assert.ok(await settledOpen(page), "and the sheet is still open");
    assert.equal(await page.evaluate(() => document.querySelector(".testlab-steps > li[data-open=true]")?.dataset.step), "held", "on the same step");

    // Add load: the same for a load's faces; then the sheet shut by hand while picking brings Done over the view, which
    // ends picking and brings the sheet back on the same step.
    await openStep(page, "pushed");
    await page.tap("[data-testlab=add-load]");
    await until(page, () => document.querySelector("#testlab-view-hint")?.hidden === false, null, "picking the load's faces");
    assert.ok(await settledOpen(page), "the sheet stays open for Add load");
    await stepDoneInSight(page, "pick-load");
    await tapOn(page, [20, 10, 10]);
    await until(page, () => [...document.querySelectorAll(".testlab-page-load .testlab-page-faces li:not(.testlab-page-none)")].map((li) => li.querySelector("span")?.textContent).join() === "Top face", null, "the top pushed");
    if (shots) await page.screenshot({ path: `${shots}/testlab-phone-sheet-load-375.png` });
    await pressUntil(page, "#properties-toggle", "false", true);
    assert.equal(await settledOpen(page), false, "the pill shuts the sheet while picking");
    await doneShown(page);
    if (shots) await page.screenshot({ path: `${shots}/testlab-phone-sheet-shut-375.png` });
    await page.tap("[data-testlab=view-done]");
    assert.ok(await settledOpen(page), "Done brought the sheet back by itself");
    assert.equal(await page.evaluate(() => document.querySelector(".testlab-steps > li[data-open=true]")?.dataset.step), "pushed", "on the same step");
    assert.ok(await doneHidden(page), "Done over the view gone once picking ended");
    assert.equal(await page.evaluate(() => document.querySelector("#testlab-view-hint")?.hidden), true, "picking ended");
    if (shots) await page.screenshot({ path: `${shots}/testlab-phone-sheet-back-375.png` });

    // The pill still shuts it, and it stays shut (nothing reopens it by itself).
    await pressUntil(page, "#properties-toggle", "false", true);
    assert.equal(await settledOpen(page), false, "the Properties pill shuts it");

    // Design: a tap on the view puts its sheet away as before, and the stay mark is TestLab's alone.
    await page.evaluate(() => (location.hash = "#design"));
    await until(page, () => document.querySelector("#properties[data-sheet-stays]") === null, null, "no stay mark in Design");
    await openPanel(page, "properties", true);
    const there = await besideThePart(page);
    await page.touchscreen.tap(there.x, there.y);
    assert.equal(await settledOpen(page), false, "in Design a tap on the view still puts the sheet away");
    // Back to TestLab: its sheet opens again by itself.
    await page.evaluate(() => (location.hash = "#simulate"));
    await until(page, () => document.querySelector(".testlab-steps") !== null, null, "TestLab again");
    assert.ok(await settledOpen(page), "coming back to TestLab opens its sheet");
    await context.close();
  });

  await check("320 × 568 taps: picking with the sheet open, the step's Done picking in sight, a face tapped above the sheet", async () => {
    const { context, page } = await newPage(320, 568);
    await page.evaluate(() => (location.hash = "#simulate"));
    await until(page, () => document.querySelector("[data-testlab=situation-skip]") !== null, null, "What is it for? offered");
    await page.tap("[data-testlab=situation-skip]");
    await until(page, () => document.querySelector(".testlab-steps") !== null, null, "the steps");
    await openStep(page, "held");
    await page.tap('#viewport [data-view="home"]');
    await still(page);
    await page.tap("[data-testlab=pick-held]");
    await until(page, () => document.querySelector("#testlab-view-hint")?.hidden === false, null, "picking");
    assert.ok(await settledOpen(page), "the sheet stays open while picking");
    await stepDoneInSight(page, "pick-held");
    assert.ok(await doneHidden(page));
    await tapOn(page, [20, 0, 5]);
    await until(page, () => [...document.querySelectorAll(".testlab-page-held .testlab-page-faces li:not(.testlab-page-none)")].map((li) => li.querySelector("span")?.textContent).join() === "Front face", null, "the front face held");
    if (shots) await page.screenshot({ path: `${shots}/testlab-phone-sheet-picking-320.png` });
    await context.close();
  });

  await check("1280 px: no Done over the view and no stay mark (the panel is always there)", async () => {
    const { context, page } = await newPage(1280, 800);
    await page.evaluate(() => (location.hash = "#simulate"));
    await until(page, () => document.querySelector("[data-testlab=situation-skip]") !== null, null, "What is it for? offered");
    await page.click("[data-testlab=situation-skip]");
    await until(page, () => document.querySelector("[data-testlab=pick-held]") !== null, null, "the set-up");
    await page.click("[data-testlab=pick-held]");
    await until(page, () => document.querySelector("#testlab-view-hint")?.hidden === false, null, "the picking hint");
    assert.ok(await doneHidden(page), "no Done over the view on a wide screen");
    assert.equal(await page.evaluate(() => document.querySelector("#properties").hasAttribute("data-sheet-stays")), false);
    await context.close();
  });
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
if (failed > 0) process.exit(1);
