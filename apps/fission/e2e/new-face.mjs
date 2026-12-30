// Browser check of Pick a new face (bug-reports #44 item 2, sketch-replane.ts, workspace.ts `stageSketch`): a sketch whose
// face is gone gets another from its timeline menu. The design, `new-face.spindle`: Box 1, 40 × 30 × 20 at the origin,
// and a circle radius 2 at (5, 5) drawn on the top (z = 50) of a second box, since deleted, and extruded 6: the peg stands
// at z 50..56, its sketch's plane lost. Worked by hand: on Box 1's top (z = 20), 40 × 30, (5, 5) is over it, so the peg is
// x and y 3..7, z 20..26; on its front (y = 0), 40 wide and 20 high, so x 3..7, z 3..7 and y -6..0. The view shows that
// before OK and records nothing; Cancel leaves the peg where it was; the peg's own top, made after the sketch, and on a
// phone its round side, are refused in words; OK is one undo step. 1280 px with a mouse, 375 px with taps and the phone bar's Finish Pick. Screenshots go to
// E2E_SHOTS when set. Run with `npm run e2e` (after `npm run build`). Port 4994.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bounds, launch } from "./browser.mjs";
import { preview } from "vite";
import { closePanels, openPanel } from "./start.mjs";

const server = await preview({ preview: { port: 4994, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4994/";
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;

const until = (page, fn, arg, what, timeout = 10000) => page.waitForFunction(fn, arg, { timeout }).catch(async () => assert.fail(`${what}: timed out`));
const press = (page, sel, tap) => (tap ? page.tap(sel) : page.click(sel));
const camera = (page) => page.evaluate(() => window.fissionTest.camera());
const canvasBox = (page) => page.locator("#viewport").boundingBox();
const nextFrame = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
async function rebuilt(page) {
  await until(page, () => document.querySelector("#viewport")?.dataset.rebuilding === "false", null, "the rebuild landed", 15000);
  await nextFrame(page);
}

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
/** Clicks (or taps) the world point `p` as the camera sees it now; fails if something is over the canvas there. */
async function at(page, p, tap = false) {
  await closePanels(page, tap);
  const s = toScreen(await camera(page), await canvasBox(page), p);
  const on = await page.evaluate(([x, y]) => (document.elementFromPoint(x, y)?.closest("#viewport canvas") ? "canvas" : document.elementFromPoint(x, y)?.id || String(document.elementFromPoint(x, y)?.className || "other")), [s.x, s.y]);
  if (on !== "canvas") throw new Error(`[${p}] is under ${on} on screen at ${Math.round(s.x)}, ${Math.round(s.y)}, not the canvas`);
  if (tap) await page.touchscreen.tap(s.x, s.y);
  else await page.mouse.click(s.x, s.y);
}
async function settle(page) {
  let last = null;
  for (let i = 0; i < 100; i++) {
    await page.waitForTimeout(100);
    const now = await camera(page);
    if (last && [...now.position, ...now.target].every((x, k) => Math.abs(x - [...last.position, ...last.target][k]) < 1e-6)) return now;
    last = now;
  }
  throw new Error("the camera never settled");
}

/** The toolbar's STL: its enclosed volume (mm³, the sum over triangles of the signed tetrahedra to the origin) and its bounds. */
async function stl(page, tap) {
  await closePanels(page, tap);
  const [dl] = await Promise.all([page.waitForEvent("download"), press(page, "#toolbar [data-op=export_stl]", tap)]);
  const bytes = readFileSync(await dl.path());
  let volume = 0;
  const pts = [];
  for (let t = 0; t < bytes.readUInt32LE(80); t++) {
    const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((i) => bytes.readFloatLE(84 + 50 * t + 12 + 12 * k + 4 * i)));
    volume += dot(a, cross(b, c)) / 6;
    pts.push(a, b, c);
  }
  return { volume, bounds: bounds(pts) };
}
function near(got, volume, bounds, what) {
  assert.ok(Math.abs(got.volume - volume) <= 0.05, `${what}: volume ${got.volume}, want ${volume}`);
  got.bounds.flat().forEach((x, i) => assert.ok(Math.abs(x - bounds.flat()[i]) <= 1e-3, `${what}: bounds ${JSON.stringify(got.bounds)}, want ${JSON.stringify(bounds)}`));
}

const project = readFileSync(new URL("./new-face.spindle", import.meta.url));
const LOST = [[0, 40], [0, 30], [0, 56]];
const ON_TOP = [[0, 40], [0, 30], [0, 26]];
const ON_FRONT = [[0, 40], [-6, 30], [0, 20]];

async function fresh(width, height, tap) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: tap, isMobile: tap, acceptDownloads: true });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`${url}?test-hooks#design`);
  await page.locator("#start-hint").waitFor();
  await page.setInputFiles("#open-file", { name: "new-face.spindle", mimeType: "application/json", buffer: project });
  await until(page, () => document.querySelectorAll("#timeline li[data-item]").length === 3, null, "the file open", 15000);
  await rebuilt(page);
  await settle(page);
  return page;
}

/** The view slid down by `by` px, as a person would: Pan on the view bar, a finger's drag over the box, Orbit again. */
async function slideDown(page, by) {
  await page.tap("#view-controls [aria-label=Pan]");
  const box = await canvasBox(page);
  const [x, y] = [box.x + box.width / 2, box.y + box.height * 0.55];
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let i = 1; i <= 6; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + (by * i) / 6 }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.tap("#view-controls [aria-label=Orbit]");
  await settle(page);
}

/** The menu of Sketch 1 on the timeline, its Pick a new face pressed, and the faces it can go on found. */
async function pickFace(page, tap) {
  await closePanels(page, tap);
  if (tap) {
    if (!(await page.isVisible('#timeline [data-more="sketch-3"]'))) await page.tap('#timeline [data-item="sketch-3"]');
    await page.tap('#timeline [data-more="sketch-3"]');
  } else await page.click('#timeline [data-item="sketch-3"]', { button: "right" });
  await until(page, () => document.getElementById("row-menu")?.open, null, "Sketch 1's menu");
  assert.equal(await page.textContent("#row-menu-new-face"), "Pick a new face");
  await press(page, "#row-menu-new-face", tap);
  await until(page, () => document.getElementById("new-face-ok") !== null, null, "the panel");
  assert.equal(await page.$eval("#new-face-ok", (b) => b.disabled), true, "OK off with nothing picked");
  await until(page, () => Number(document.querySelector("#viewport").dataset.offeredFaces) > 0, null, "the faces offered");
}
/** The bodies drawn, by the box round them. */
const drawn = (page, box, what) => until(page, (want) => document.querySelector("#viewport").dataset.drawnBox === want, [0, 1].map((k) => box.map((r) => r[k].toFixed(3)).join(" ")).join(" "), what);
const undoOff = (page) => page.$eval("#undo", (b) => b.hasAttribute("aria-disabled"));
const shot = async (page, name) => shots && (await page.screenshot({ path: `${shots}/new-face-${name}.png` }));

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
const boundsAre = async (page, tap, want, what) => (await stl(page, tap)).bounds.flat().forEach((x, i) => assert.ok(Math.abs(x - want.flat()[i]) <= 1e-3, `${what}: ${x}, want ${want.flat()[i]}`));

try {
  for (const [width, height, tap] of [[1280, 800, false], [375, 667, true]])
    await check(`${width} px${tap ? ", taps" : ""}: a sketch whose face is gone goes on Box 1's front, then its top, each shown before OK; Cancel changes nothing; OK is one undo step`, async () => {
      const page = await fresh(width, height, tap);
      try {
        await drawn(page, LOST, "the peg where its face was");
        await pickFace(page, tap);
        await shot(page, `${width}-pick`);
        // The peg's own top comes after the sketch; on a phone the bar is over it, so its round side is tapped.
        const why = tap ? "Sketches go on flat faces or planes" : "This face isn't there yet where Sketch 1 comes in the timeline";
        if (tap) await slideDown(page, 60); // clear of the bar over the view's top
        await at(page, tap ? [5, 3, 50.7] : [5, 5, 56], tap);
        await until(page, (w) => document.getElementById("sketch-pick-error")?.textContent.startsWith(w), why, "refused in words");
        if (tap) await until(page, (w) => document.querySelector("#phone-float")?.textContent.includes(w), why, "said on the phone bar");
        if (tap) assert.equal(await page.isVisible("#sketch-hint"), false, "said once: not at the finger too, where it covers the face");
        if (tap) await slideDown(page, -60); // and back, the box's front clear of the view bar again
        await at(page, [30, 0, 10], tap);
        await drawn(page, ON_FRONT, "the peg on the front, before OK");
        await shot(page, `${width}-front`);
        await at(page, [30, 22, 20], tap);
        await drawn(page, ON_TOP, "the peg on the top, before OK");
        await press(page, tap ? "#float-cancel" : "#sketch-cancel", tap);
        await drawn(page, LOST, "back after Cancel");
        assert.equal(await undoOff(page), true, "nothing recorded by Cancel");
        await pickFace(page, tap);
        await at(page, [30, 22, 20], tap);
        await drawn(page, ON_TOP, "the peg on the top again");
        await press(page, tap ? "#float-finish" : "#new-face-ok", tap);
        await until(page, () => document.getElementById("new-face-ok") === null || document.getElementById("sketch-panel").hidden, null, "the panel closed");
        await rebuilt(page);
        await shot(page, `${width}-done`);
        await boundsAre(page, tap, ON_TOP, "after OK");
        await press(page, "#undo", tap);
        await rebuilt(page);
        await boundsAre(page, tap, LOST, "undone in one step");
        assert.equal(await undoOff(page), true, "one step");
      } finally {
        await page.context().close();
      }
    });
  await check("no page errors", async () => assert.deepEqual(errors, []));
} finally {
  await browser.close();
  await server.httpServer.close();
}
if (failed > 0) process.exit(1);
