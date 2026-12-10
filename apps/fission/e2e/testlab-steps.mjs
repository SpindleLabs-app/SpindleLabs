// Browser check of the phone set-up as numbered steps (TestLab H5g3, behind ?testlab), in a real Chromium on the real
// kernel, with taps on two phones: 375 × 667 and 393 × 852.
// - A 40 × 20 × 10 mm block. The Properties sheet shows the stress set-up as 1 Made of, 2 What holds it, 3 What pushes,
//   4 Mesh, 5 Run, one open at a time: Made of first (nothing chosen yet), the others one line each.
// - PLA chosen: step 1 stays open and gets its tick. Next opens step 2; Pick faces to hold puts the sheet away, a tap
//   holds the front face; the sheet again: step 2 still open, "1 face held" once closed.
// - Step 3: Add load, a tap pushes the top; step 5: Run on the real kernel, the result card under the steps (in sight
//   whichever step is open, as the status is).
// - Every heading tapped shut: the whole set-up one line a step.
// - The sheet never covers the bottom bar (undo, redo, the view's buttons, the timeline), and nothing runs off the side.
// Screenshots: E2E_SHOTS=<dir> saves testlab-steps-{first,held,result,closed}-{375,393}.png.
import assert from "node:assert/strict";
import { preview } from "vite";
import { launch, listenErrors } from "./browser.mjs";
import { openPanel } from "./start.mjs";
import { openStep } from "./testlab-step.mjs";

const PORT = 4658;
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: "error" });
const browser = await launch();
const shots = process.env.E2E_SHOTS;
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
const until = (page, fn, arg, what, timeout = 15000) => page.waitForFunction(fn, arg, { timeout }).catch(async () => assert.fail(`${what}: timed out (steps: ${JSON.stringify(await steps(page))})`));
/** The steps as drawn: number, title, a tick when done, and OPEN or the closed step's line. */
const steps = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(".testlab-steps > li")].map((li) => `${li.querySelector(".testlab-step-number").textContent} ${li.querySelector(".testlab-step-title").textContent}${li.dataset.done === "true" ? " ✓" : ""}: ${li.dataset.open === "true" ? "OPEN" : li.querySelector(".testlab-step-summary").textContent}`),
  );

/** Whether the open step's heading is wholly inside the Properties sheet's box (not scrolled out of it). */
const headInSight = (page) =>
  page.evaluate(() => {
    const head = document.querySelector(".testlab-steps > li[data-open=true] .testlab-step-head").getBoundingClientRect();
    const sheet = document.querySelector("#properties").getBoundingClientRect();
    return head.top >= sheet.top - 0.5 && head.bottom <= sheet.bottom + 0.5;
  });

const block = { formatVersion: 2, links: [], materials: [], name: "Block", units: { length: "mm" }, workspaces: { design: { nextId: 2, profiles: [], sketches: [], version: 4, timeline: { features: [{ dependsOn: [], id: "feature-1", intent: { parameters: { width: 40, depth: 20, height: 10 }, summary: "Box: 40 × 20 × 10 mm", type: "box" }, provenance: { from: [], self: { id: "feature-1", label: "Box 1", workspace: "design" } }, suppressed: false }] } } } };

const sub = (a, b) => a.map((x, i) => x - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => a.map((x) => x / Math.hypot(...a));
const T = Math.tan(Math.PI / 8); // the 45° field of view

/** Where world point `p` is on screen for the app's camera (thin-faces.mjs's pinhole sums). */
async function screenOf(page, p) {
  const cam = await page.evaluate(() => window.fissionTest.camera());
  const r = await page.locator("#viewport canvas").boundingBox();
  const forward = unit(sub(cam.target, cam.position));
  const right = unit(cross(forward, cam.up));
  const up = cross(right, forward);
  const v = sub(p, cam.position);
  const ahead = dot(v, forward);
  return { x: r.x + ((dot(v, right) / (ahead * T * (r.width / r.height)) + 1) / 2) * r.width, y: r.y + ((1 - dot(v, up) / (ahead * T)) / 2) * r.height };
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

/** Taps world point `p`, failing when anything but the view's canvas is on top there. */
async function tapOn(page, p) {
  await page.waitForTimeout(300); // the sheet sliding away
  const s = await screenOf(page, p);
  const on = await page.evaluate(([x, y]) => {
    const e = document.elementFromPoint(x, y);
    return e?.tagName === "CANVAS" && e.closest("#viewport") ? "canvas" : e ? e.id || e.className || e.tagName : "nothing";
  }, [s.x, s.y]);
  assert.equal(on, "canvas", `(${s.x}, ${s.y}) is under ${on}, not the canvas`);
  await page.touchscreen.tap(s.x, s.y);
}

/** The bottom bar's controls are on screen and nothing covers their middles; the sheet ends above the bar; no sideways scroll. */
async function barClear(page, what) {
  const bars = await page.evaluate(() =>
    ["#undo", "#redo", "#timeline", "#viewport .view-controls"].map((sel) => {
      const bar = document.querySelector(sel);
      if (bar === null) return { sel, shown: false };
      const b = bar.getBoundingClientRect();
      const shown = b.width > 0 && b.height > 0 && getComputedStyle(bar).visibility !== "hidden";
      const mid = shown ? document.elementFromPoint((b.left + b.right) / 2, Math.min(b.bottom - 2, (b.top + b.bottom) / 2)) : null;
      return { sel, shown, top: b.top, bottom: b.bottom, height: innerHeight, onTop: shown && (mid === bar || bar.contains(mid)) };
    }),
  );
  assert.ok(bars.some((b) => b.shown), `${what}: no bottom bar shown: ${JSON.stringify(bars)}`);
  for (const b of bars.filter((b) => b.shown)) assert.ok(b.bottom <= b.height + 0.5 && b.onTop, `${what}: ${b.sel} on screen and uncovered: ${JSON.stringify(b)}`);
  const sheet = await page.evaluate(() => {
    const p = document.querySelector("#properties");
    const r = p.getBoundingClientRect();
    const open = document.querySelector("#properties-toggle")?.getAttribute("aria-expanded") === "true";
    const tops = ["#timeline", "#viewport .view-controls"].map((sel) => document.querySelector(sel)?.getBoundingClientRect()).filter((b) => b !== undefined && b.height > 0).map((b) => b.top);
    return { open, bottom: r.bottom, barTop: Math.min(...tops), wide: document.documentElement.scrollWidth, width: innerWidth };
  });
  if (sheet.open) assert.ok(sheet.bottom <= sheet.barTop + 0.5, `${what}: the sheet ends above the bottom bar: ${JSON.stringify(sheet)}`);
  assert.ok(sheet.wide <= sheet.width, `${what}: nothing runs off the side: ${JSON.stringify(sheet)}`);
}
const shot = async (page, name, width, what) => {
  await page.waitForTimeout(400); // a sheet sliding in or out, and a step brought into sight
  if (shots) await page.screenshot({ path: `${shots}/testlab-steps-${name}-${width}.png` });
  await barClear(page, what);
};

async function stepsOnPhone(width, height) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  // While window.__e2eKernelHeld is a list, messages to the kernel's worker wait in it (as on a slow runner).
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (...args) {
      if (Array.isArray(window.__e2eKernelHeld)) window.__e2eKernelHeld.push([{ postMessage: (...a) => send.apply(this, a) }, args]);
      else send.apply(this, args);
    };
  });
  listenErrors(page, errors);
  await page.goto(`http://localhost:${PORT}/?testlab&test-hooks#design`);
  await page.locator("#start-hint").waitFor();
  await page.setInputFiles("#open-file", { name: "block.spindle", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(block)) });
  await page.waitForFunction(() => document.querySelector("#volume")?.textContent === "8,000 mm³");
  await page.evaluate(() => (location.hash = "#simulate"));
  await until(page, () => document.querySelector("[data-testlab=situation-skip]") !== null, null, "What is it for? offered");
  await openPanel(page, "properties", true);
  await page.tap("[data-testlab=situation-skip]");
  await until(page, () => document.querySelector(".testlab-steps") !== null, null, "the steps");
  assert.deepEqual(await steps(page), ["1 Made of: OPEN", "2 What holds it: No face held yet", "3 What pushes: No load yet", "4 Mesh ✓: Normal", "5 Run: 3 things to set up first"]);
  // The headings are big enough for a finger.
  const small = await page.evaluate(() => [...document.querySelectorAll(".testlab-step-head")].filter((b) => b.getBoundingClientRect().height < 44).length);
  assert.equal(small, 0, "every step heading at least 44 px tall");
  await page.waitForTimeout(300);
  assert.ok(await headInSight(page), "step 1's heading in the sheet's sight once What is it for? is closed");
  await shot(page, "first", width, "step 1 open");

  await page.selectOption(".testlab-steps select[name=material]", "pla");
  await until(page, () => document.querySelector(".testlab-steps > li[data-step=made]")?.dataset.done === "true", null, "PLA chosen, step 1 ticked");
  assert.equal((await steps(page))[0], "1 Made of ✓: OPEN", "step 1 stays open once chosen");
  await page.tap("[data-testlab=step-next]");
  await until(page, () => document.querySelector(".testlab-steps > li[data-open=true]")?.dataset.step === "held", null, "Next opens step 2");
  await page.waitForTimeout(300);
  assert.ok(await headInSight(page), "the step opened by Next is brought into the sheet's sight");

  // Pick faces to hold: the sheet goes, a tap on the front face holds it.
  await page.tap('#viewport [data-view="home"]');
  await still(page);
  await openPanel(page, "properties", true);
  await page.tap("[data-testlab=pick-held]");
  await tapOn(page, [20, 0, 5]);
  await openPanel(page, "properties", true);
  await until(page, () => [...document.querySelectorAll(".testlab-page-held .testlab-page-faces li:not(.testlab-page-none)")].map((li) => li.querySelector("span")?.textContent).join() === "Front face", null, "the front face held");
  assert.equal((await steps(page))[1], "2 What holds it ✓: OPEN", "step 2 still open while picking");
  await shot(page, "held", width, "step 2 open with the front face held");
  await page.tap("[data-testlab=pick-held]"); // Done picking

  // Step 3: Add load picks its faces at once; a tap pushes the top.
  // A heading draws its step at once, then TestLab looks the study up on the design again and draws the panel afresh, so
  // a box taken in between leaves the page (testlab-heat.mjs's phone check lost its mesh box so on a slow runner).
  // openStep is back only once that look-up has drawn (the panel's data-looking-up gone): the kernel's messages held
  // here, as a slow runner holds them, openStep is still waiting with the step drawn open, and is back once let go.
  const panelLooking = () => page.evaluate(() => document.querySelector("section[aria-label='TestLab study']").dataset.lookingUp ?? null);
  await page.evaluate(() => (window.__e2eKernelHeld = []));
  let back = false;
  const opening = openStep(page, "pushed").then(() => (back = true));
  try {
    await until(page, () => document.querySelector(".testlab-steps > li[data-open=true]")?.dataset.step === "pushed", null, "step 3 drawn open");
    assert.equal(await panelLooking(), "true", "the look-up under way, held");
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    assert.equal(back, false, "openStep waits for the look-up");
  } finally {
    await page.evaluate(() => {
      const held = window.__e2eKernelHeld;
      window.__e2eKernelHeld = null;
      for (const [worker, args] of held) worker.postMessage(...args);
    });
  }
  await opening;
  assert.equal(await panelLooking(), null, "no look-up under way once openStep is back");
  assert.equal((await steps(page))[1], "2 What holds it ✓: 1 face held");
  await page.tap("[data-testlab=add-load]");
  await tapOn(page, [20, 10, 10]);
  await openPanel(page, "properties", true);
  await until(page, () => [...document.querySelectorAll(".testlab-page-load .testlab-page-faces li:not(.testlab-page-none)")].map((li) => li.querySelector("span")?.textContent).join() === "Top face", null, "the top pushed");
  await page.tap("[data-testlab=pick-load]"); // Done picking

  // Step 5: Run on the real kernel; the card in the Run step.
  await openStep(page, "run");
  assert.deepEqual((await steps(page)).slice(0, 4), ["1 Made of ✓: PLA", "2 What holds it ✓: 1 face held", "3 What pushes ✓: 1 load on 1 face", "4 Mesh ✓: Normal"]);
  await page.tap("[data-testlab=run]");
  await until(page, () => document.querySelector(".testlab-steps ~ .testlab-results .testlab-results-card") !== null, null, "the result under the steps", 120000);
  await openPanel(page, "properties", true);
  await page.locator(".testlab-results-card").scrollIntoViewIfNeeded();
  await shot(page, "result", width, "the result under the steps");

  // Every step shut: the set-up one line a step.
  await page.tap("[data-testlab=step-run]");
  await until(page, () => document.querySelector(".testlab-steps > li[data-open=true]") === null, null, "all shut");
  assert.deepEqual(await steps(page), ["1 Made of ✓: PLA", "2 What holds it ✓: 1 face held", "3 What pushes ✓: 1 load on 1 face", "4 Mesh ✓: Normal", "5 Run ✓: Up to date"]);
  await shot(page, "closed", width, "all steps shut");
  await context.close();
}

try {
  await check("375 × 667 taps: the set-up as five numbered steps, one open, Run on the real kernel, the bottom bar clear", () => stepsOnPhone(375, 667));
  await check("393 × 852 taps: the same", () => stepsOnPhone(393, 852));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
if (failed > 0) process.exit(1);
