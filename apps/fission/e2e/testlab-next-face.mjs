// Browser check of "Next face here" (TestLab H5g2, behind ?testlab), in a real Chromium on the real kernel, with taps on
// two phones: 375 × 667 and 393 × 852.
// - A 200 × 150 × 4 mm plate (x 0..200, y 0..150), seen from Home, holds being picked. The hint over the view says a
//   tap on the same spot reaches the face behind.
// - A tap on the middle of the top holds the top. The same spot again: the bottom (the ray's next face, hidden from
//   view) in place of the top, as ONE undo step, and the hint says "Bottom face (2 of 2 under your finger)". Undo once:
//   the top is held again (Undo ends picking). Picking again, the same spot is a plain tap: it lets the top go.
// - A tap 8 px back on the top from the front edge takes the 4 mm front face (the thin-face fan); the same spot again
//   moves on to the top, then the bottom, then lets go, then starts again from the front.
// - In every shot the bottom bar (undo, redo, the view's buttons, the timeline) is on screen and uncovered.
// Screenshots: E2E_SHOTS=<dir> saves testlab-next-face-{first,next,thin}-{375,393}.png.
import assert from "node:assert/strict";
import { preview } from "vite";
import { launch, listenErrors } from "./browser.mjs";
import { openPanel } from "./start.mjs";
import { stepsFollow } from "./testlab-step.mjs";

const PORT = 4654;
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
const until = (page, fn, arg, what, timeout = 15000) => page.waitForFunction(fn, arg, { timeout }).catch(async () => assert.fail(`${what}: timed out (held: ${JSON.stringify(await held(page))}, hint: "${await hint(page)}")`));
const held = (page) => page.evaluate(() => [...document.querySelectorAll(".testlab-page-held .testlab-page-faces li:not(.testlab-page-none)")].map((li) => li.querySelector("span")?.textContent ?? li.textContent));
const hint = (page) => page.evaluate(() => document.querySelector("#testlab-view-hint")?.textContent ?? "");
const holding = (page, want, what) => until(page, (w) => JSON.stringify([...document.querySelectorAll(".testlab-page-held .testlab-page-faces li:not(.testlab-page-none)")].map((li) => li.querySelector("span")?.textContent ?? li.textContent)) === JSON.stringify(w), want, what);

const plate = { formatVersion: 2, links: [], materials: [], name: "Plate", units: { length: "mm" }, workspaces: { design: { nextId: 2, profiles: [], sketches: [], version: 4, timeline: { features: [{ dependsOn: [], id: "feature-1", intent: { parameters: { width: 200, depth: 150, height: 4 }, summary: "Box: 200 × 150 × 4 mm", type: "box" }, provenance: { from: [], self: { id: "feature-1", label: "Box 1", workspace: "design" } }, suppressed: false }] } } } };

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

/** Taps screen point `s`, failing when anything but the view's canvas is on top there. */
async function tapAt(page, s) {
  const on = await page.evaluate(([x, y]) => {
    const e = document.elementFromPoint(x, y);
    return e?.tagName === "CANVAS" && e.closest("#viewport") ? "canvas" : e ? e.id || e.className || e.tagName : "nothing";
  }, [s.x, s.y]);
  assert.equal(on, "canvas", `(${s.x}, ${s.y}) is under ${on}, not the canvas`);
  await page.touchscreen.tap(s.x, s.y);
}

/** The bottom bar's controls are on screen and nothing covers their middles. */
async function barClear(page, what) {
  const bars = await page.evaluate(() =>
    ["#undo", "#redo", "#timeline", "#viewport .view-controls"].map((sel) => {
      const bar = document.querySelector(sel);
      if (bar === null) return { sel, shown: false };
      const b = bar.getBoundingClientRect();
      const shown = b.width > 0 && b.height > 0 && getComputedStyle(bar).visibility !== "hidden";
      const mid = shown ? document.elementFromPoint((b.left + b.right) / 2, Math.min(b.bottom - 2, (b.top + b.bottom) / 2)) : null;
      return { sel, shown, bottom: b.bottom, height: innerHeight, onTop: shown && (mid === bar || bar.contains(mid)) };
    }),
  );
  assert.ok(bars.some((b) => b.shown), `${what}: no bottom bar shown: ${JSON.stringify(bars)}`);
  for (const b of bars.filter((b) => b.shown)) assert.ok(b.bottom <= b.height + 0.5 && b.onTop, `${what}: ${b.sel} on screen and uncovered: ${JSON.stringify(b)}`);
}
const shot = async (page, name, width, what) => {
  await barClear(page, what);
  if (shots) await page.screenshot({ path: `${shots}/testlab-next-face-${name}-${width}.png` });
};

async function phone(width, height) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  stepsFollow(page); // H5g3: a press on a set-up control opens its step first on a phone
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  listenErrors(page, errors);
  await page.goto(`http://localhost:${PORT}/?testlab&test-hooks#design`);
  await page.locator("#start-hint").waitFor();
  await page.setInputFiles("#open-file", { name: "plate.spindle", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(plate)) });
  await page.waitForFunction(() => document.querySelector("#volume")?.textContent === "120,000 mm³");
  await page.evaluate(() => (location.hash = "#simulate"));
  await until(page, () => document.querySelector("[data-testlab=situation-skip]") !== null, null, "What is it for? offered");
  await openPanel(page, "properties", true);
  await page.tap("[data-testlab=situation-skip]");
  await openPanel(page, "properties", true);
  await page.tap("[data-testlab=pick-held]");
  await page.waitForTimeout(300); // the sheet sliding away
  await until(page, () => { const h = document.querySelector("#testlab-view-hint"); return h !== null && !h.hidden; }, null, "picking the holds");
  await page.tap('#viewport [data-view="home"]');
  await still(page);
  return { context, page };
}

async function nextFace(width, height) {
  const { context, page } = await phone(width, height);
  assert.match(await hint(page), /Tap the same spot again for the face behind it\.$/, "the hint says how to reach a face behind");
  // The middle of the top: the ray meets the top, then the bottom 4 mm below.
  let top = await screenOf(page, [100, 75, 4]);
  await tapAt(page, top);
  await holding(page, ["Top face"], "the top held");
  await shot(page, "first", width, "the top held");
  await tapAt(page, { x: top.x + 3, y: top.y - 2 }); // a fingertip lands a little off
  await holding(page, ["Bottom face"], "the bottom in place of the top");
  assert.equal(await hint(page), "Next face here: Bottom face (2 of 2 under your finger). Tap the same spot again to let it go.");
  await shot(page, "next", width, "the bottom held, from the top's spot");
  const cam = await page.evaluate(() => window.fissionTest.camera());
  // One undo step: the top is back.
  await page.tap("#undo");
  await holding(page, ["Top face"], "Undo once: the top held again");
  // Undo ends picking (TestLab mounts again); picking again, the same spot is a plain tap, letting the top go.
  await openPanel(page, "properties", true);
  await page.tap("[data-testlab=pick-held]");
  await page.waitForTimeout(300); // the sheet sliding away
  await until(page, () => { const h = document.querySelector("#testlab-view-hint"); return h !== null && !h.hidden; }, null, "picking the holds again");
  const after = await page.evaluate(() => window.fissionTest.camera());
  // Undo mounts TestLab again, which frames the part with its sheet open, so above the sheet (UI review R2b): the camera
  // looks from the same way at the same spot, nearer or farther; then the sheet goes to pick and the part keeps that size.
  const along = (c) => unit(sub(c.position, c.target));
  for (const k of ["target", "up"]) assert.ok(after[k].every((x, j) => Math.abs(x - cam[k][j]) <= 1e-9 * Math.max(1, Math.abs(x))), `the view unchanged by Undo (${k})`);
  assert.ok(along(after).every((x, j) => Math.abs(x - along(cam)[j]) <= 1e-9), "the view unchanged by Undo (the way it looks)");
  top = await screenOf(page, [100, 75, 4]);
  await tapAt(page, top);
  await holding(page, [], "a plain tap after Undo lets the top go");
  // The thin front face: 8 px back on the top from the front edge, the fan takes it; then on through top and bottom.
  const edge = await screenOf(page, [100, 0, 4]);
  const back = await screenOf(page, [100, 20, 4]);
  const u = unit([back.x - edge.x, back.y - edge.y, 0]);
  const spot = { x: edge.x + 8 * u[0], y: edge.y + 8 * u[1] };
  await tapAt(page, spot);
  await holding(page, ["Front face"], "the thin front face held");
  await tapAt(page, spot);
  await holding(page, ["Top face"], "then the top");
  assert.match(await hint(page), /^Next face here: Top face \(2 of 3 under your finger\)\. Tap the same spot again for the next\.$/);
  await shot(page, "thin", width, "the top, from the front face's spot");
  await tapAt(page, spot);
  await holding(page, ["Bottom face"], "then the bottom");
  await tapAt(page, spot);
  await holding(page, [], "then none");
  assert.match(await hint(page), /nothing picked here now/);
  await tapAt(page, spot);
  await holding(page, ["Front face"], "and round again to the front");
  await barClear(page, "at the end");
  await context.close();
}

try {
  await check("375 × 667 taps: the same spot again moves to the face behind, one undo step a tap; a thin face, then on and round", () => nextFace(375, 667));
  await check("393 × 852 taps: the same", () => nextFace(393, 852));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
if (failed > 0) process.exit(1);
