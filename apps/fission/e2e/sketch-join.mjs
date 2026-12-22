// Browser check of sketch corners that stay together (Ben, 2026-12-22: a
// dragged corner came apart and its ends would not go back together), in
// the engine E2E_BROWSER names, with the real kernel. The loose sketch is a
// file like the sample houses: a square (0, 0)-(20, 20) of four lines with
// two points each that only touch, and a line (40, 0)-(40, 20) by itself.
// - Its corner dragged: both lines follow, in one undo step; opening the
//   file changed nothing.
// - The lone line's end held near a corner shows the join before it is let
//   go (label and points), and let go there it is joined: the corner then
//   moves all three lines. With Ctrl held, or snapping off, it isn't.
// - Separate, then a drag, takes one line off; let go back on its corner,
//   nothing is recorded; Escape turns it off.
// - Coincident (the way that was there before): click the point to keep,
//   then the one to move.
// - A point pinned to a box's corner can't be dragged until the box is
//   gone, and then can.
// - 375 px, a finger: joining and separating.
// Screenshots go to E2E_SHOTS when set. Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { browserName, launch } from "./browser.mjs";
import { preview } from "vite";
import { pinProperties } from "./properties.mjs";
import { closePanels, insertPreset, openPanel, pickPlane, sheetsClearFor } from "./start.mjs";

const server = await preview({ preview: { port: 4299, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4299/?test-hooks";
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

/** Each line's two ends, each a point of its own: bottom, right, top, left, and the lone line. */
const LINES = [[[0, 0], [20, 0]], [[20, 0], [20, 20]], [[20, 20], [0, 20]], [[0, 20], [0, 0]], [[40, 0], [40, 20]]];
const LOOSE = {
  formatVersion: 2, links: [], materials: [], name: "Loose", units: { length: "mm" },
  workspaces: { design: {
    version: 31, nextId: 100, profiles: [], bodies: [], nextBody: 1,
    sketches: [{ id: "sketch-2", points: LINES.flat().map(([x, y], k) => ({ id: `point-${k + 10}`, x, y })), curves: LINES.map((_, k) => ({ id: `line-${k + 50}`, kind: "line", start: `point-${2 * k + 10}`, end: `point-${2 * k + 11}` })), constraints: [] }],
    timeline: { features: [{ id: "sketch-2", intent: { type: "sketch", parameters: { plane: "XY" }, summary: "Sketch 1 on the XY plane" }, provenance: { self: { workspace: "design", id: "sketch-2", label: "Sketch 1" }, from: [] }, dependsOn: [], suppressed: false }] },
  } },
};
const AS_SAVED = LINES.flat().map((p) => p.join()).join(" ");

async function fresh(width = 1280, touch = false) {
  const context = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: touch, deviceScaleFactor: shots ? 2 : 1 });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(url + "#design");
  await page.locator("#start-hint").waitFor();
  await pinProperties(page);
  return sheetsClearFor(page);
}

const data = (page, key) => page.evaluate((k) => document.querySelector("#viewport").dataset[k] ?? "", key);
const until = (page, fn, arg, what) => page.waitForFunction(fn, arg, { timeout: 8000 }).catch(async () => assert.fail(`${what}: timed out`));
const shown = (page, key, want) => until(page, ([k, w]) => document.querySelector("#viewport").dataset[k] === w, [key, want], `${key} "${want}"`).catch(async (e) => assert.fail(`${e.message} (shown: "${await data(page, key)}")`));
const camera = (page) => page.evaluate(() => window.fissionTest.camera());
const canvasBox = (page) => page.locator("#viewport canvas").boundingBox();

// The pinhole camera: forward = unit(target − position), right = unit(forward × up), up = right × forward; 45° field.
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
/** The point of XY (z = 0) under screen point (sx, sy): toScreen the other way, along the ray through it. */
function fromScreen(cam, box, sx, sy) {
  const forward = unit(sub(cam.target, cam.position));
  const right = unit(cross(forward, cam.up));
  const up = cross(right, forward);
  const nx = (2 * (sx - box.x)) / box.width - 1;
  const ny = 1 - (2 * (sy - box.y)) / box.height;
  const aspect = box.width / box.height;
  const ray = [0, 1, 2].map((i) => forward[i] + right[i] * nx * T * aspect + up[i] * ny * T);
  const t = -cam.position[2] / ray[2];
  return [cam.position[0] + t * ray[0], cam.position[1] + t * ray[1]];
}
/** Millimetres per screen pixel on the plane the camera looks straight down at. */
async function mmPerPixel(page) {
  const cam = await camera(page);
  const d = sub(cam.position, cam.target);
  return (2 * Math.sqrt(dot(d, d)) * T) / (await canvasBox(page)).height;
}
/** Where sketch point (x, y) on XY is on screen; fails if something is over the canvas there. */
async function screenAt(page, [x, y], tap = false) {
  const s = toScreen(await camera(page), await canvasBox(page), [x, y, 0]);
  await closePanels(page, tap);
  const on = await page.evaluate(([sx, sy]) => {
    const e = document.elementFromPoint(sx, sy);
    return e?.tagName === "CANVAS" && e.closest("#viewport") ? "canvas" : e ? e.id || e.className || e.tagName : "nothing";
  }, [s.x, s.y]);
  if (on !== "canvas") throw new Error(`[${x}, ${y}] is under ${on} on screen, not the canvas`);
  return s;
}
/** Clicks (or taps) sketch point (x, y) on XY. */
async function at(page, p, tap = false) {
  const s = await screenAt(page, p, tap);
  if (tap) return page.touchscreen.tap(s.x, s.y);
  await page.mouse.click(s.x, s.y);
}
async function settle(page) {
  let last = null;
  for (let i = 0; i < 100; i++) {
    await page.waitForTimeout(100);
    const now = await camera(page);
    if (last && [...now.position, ...now.target].every((v, k) => Math.abs(v - [...last.position, ...last.target][k]) < 1e-6)) return now;
    last = now;
  }
  throw new Error("the camera never settled");
}
const press = (page, sel, tap) => (tap ? page.tap(sel) : page.click(sel));

/**
 * Grid snap on a 0.5 mm grid, so a click lands exactly on the point it aims at in every engine: Firefox and WebKit
 * send the pointer on whole pixels, and the nearest round number within half a pixel of that can be 0.1 mm off (19.9 for 20).
 * Every point these checks draw is on the 0.5 mm grid. Drags are not snapped (they follow the pointer).
 */
async function halfMillimetreGrid(page, tap) {
  await openPanel(page, "properties", tap);
  await page.fill("#sketch-grid", "0.5");
  await page.press("#sketch-grid", "Enter");
  await page.check("#sketch-grid-snap");
  await closePanels(page, tap);
}

const error = (page) => page.evaluate(() => document.querySelector("#sketch-grid-error")?.textContent ?? "");
const rebuilt = (page) => until(page, () => document.querySelector("#viewport").dataset.rebuilding === "false", null, "rebuilt");
const pointsOf = (text) => (text === "" ? [] : text.split(" ").map((p) => p.split(",").map(Number)));
const points = async (page) => pointsOf(await data(page, "sketchPoints"));
const has = (ps, [x, y]) => ps.filter((p) => p[0] === x && p[1] === y).length;

/** The sketch opened for editing from its timeline row, with Select on, seen from above. */
async function reopen(page, id, tap = false) {
  await rebuilt(page);
  await closePanels(page, tap);
  const item = page.locator(`#timeline [data-item="${id}"]`);
  await item.scrollIntoViewIfNeeded();
  if (tap) {
    if (!(await page.isVisible(`#timeline [data-more="${id}"]`))) await item.tap();
    await page.tap(`#timeline [data-more="${id}"]`);
    await page.tap("#row-menu-edit-sketch");
  } else await item.dblclick();
  await until(page, () => document.querySelector("#viewport").dataset.sketching === "true", null, "the sketch open");
  await settle(page);
  if (tap) await page.evaluate(() => (window.scrollTo(0, 0), (document.getElementById("workspace").scrollTop = 0)));
  await press(page, "#sketch-tool-select", tap);
}
async function openLoose(page, tap = false) {
  await page.setInputFiles("#open-file", { name: "loose.spindle", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(LOOSE)) });
  await until(page, () => document.querySelectorAll("#timeline li[data-item]").length === 1, null, "the file open");
  await reopen(page, "sketch-2", tap);
  await shown(page, "sketchPoints", AS_SAVED); // opening and editing it joins nothing by itself
}

/** Drags from sketch point `from` to `to` (plus `off` px on screen), `held` run just before it is let go. */
async function drag(page, from, to, { off = [0, 0], finger = false, held = async () => {} } = {}) {
  const a = await screenAt(page, from, finger);
  const t = await screenAt(page, to, finger);
  const b = { x: t.x + off[0], y: t.y + off[1] };
  const ended = Number((await data(page, "pointDrags")) || 0) + 1;
  const path = Array.from({ length: 6 }, (_, k) => [a.x + ((b.x - a.x) * (k + 1)) / 6, a.y + ((b.y - a.y) * (k + 1)) / 6]);
  if (finger && browserName === "chromium") {
    const cdp = await page.context().newCDPSession(page);
    const touchAt = (type, [x, y]) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    await touchAt("touchStart", [a.x, a.y]);
    for (const p of path) await touchAt("touchMove", p);
    await held();
    await touchAt("touchEnd", path.at(-1));
  } else {
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    for (const p of path) await page.mouse.move(p[0], p[1]);
    await held();
    await page.mouse.up();
  }
  await until(page, (n) => Number(document.querySelector("#viewport").dataset.pointDrags ?? 0) >= n, ended, "the drag's end");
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
const shot = async (page, name) => shots && page.screenshot({ path: `${shots}/sketch-join-${name}.png` });
const undo = (page) => page.keyboard.press("Control+z");

try {
  await check(`${browserName} 1280 px: a corner whose lines only touch is dragged as one, in one undo step`, async () => {
    const page = await fresh();
    await openLoose(page);
    await drag(page, [20, 20], [28, 26]);
    const ps = await points(page);
    // Four corners shared now, and the lone line's two ends: 4 + 2.
    assert.equal(ps.length, 6, JSON.stringify(ps));
    assert.equal(has(ps, [20, 20]), 0, "nothing was left behind at (20, 20)");
    for (const p of [[0, 0], [20, 0], [0, 20], [40, 0], [40, 20]]) assert.equal(has(ps, p), 1, `${p} stayed`);
    await shot(page, "corner-dragged");
    await undo(page);
    await shown(page, "sketchPoints", AS_SAVED);
    await page.context().close();
  });

  await check(`${browserName} 1280 px: an end let go near a corner joins it, shown before it is let go; Ctrl or snapping off doesn't`, async () => {
    const page = await fresh();
    await openLoose(page);
    const joined = "0,0 20,0 20,20 0,20 40,0";
    await drag(page, [40, 20], [20, 20], { off: [6, 4], held: async () => {
      await until(page, () => /^join to/.test(document.querySelector("#viewport").dataset.sketchSnap), null, "the join named while held");
      await shown(page, "sketchPoints", joined);
      assert.equal(await page.textContent("#sketch-hint"), "Let go to join them");
      await shot(page, "join-preview");
    } });
    await shown(page, "sketchPoints", joined);
    assert.equal(await data(page, "sketchSnap"), "", "the mark goes when it is let go");
    // Joined for good: the corner takes all three lines along.
    await drag(page, [20, 20], [28, 30]);
    const ps = await points(page);
    assert.ok(ps.length === 5 && has(ps, [20, 20]) === 0, JSON.stringify(ps));
    await undo(page);
    await shown(page, "sketchPoints", joined);
    await undo(page);
    await shown(page, "sketchPoints", AS_SAVED);
    // Ctrl held: it lands beside the corner, joined to nothing.
    await page.keyboard.down("Control");
    await drag(page, [40, 20], [20, 20], { off: [6, 4] });
    await page.keyboard.up("Control");
    let now = await points(page);
    assert.ok(now.length === 6 && has(now, [20, 20]) === 1, `with Ctrl: ${JSON.stringify(now)}`);
    await undo(page);
    await shown(page, "sketchPoints", AS_SAVED);
    await page.context().close();
  });

  await check(`${browserName} 1280 px: Separate takes one line off its corner, once`, async () => {
    const page = await fresh();
    await openLoose(page);
    const on = () => page.getAttribute("#sketch-separate", "aria-pressed");
    await page.click("#sketch-separate");
    assert.equal(await on(), "true");
    await shot(page, "separate-on");
    await page.keyboard.press("Escape");
    assert.equal(await on(), "false", "Escape turns it off");
    // Let go where it was: nothing separated, nothing to undo.
    await page.click("#sketch-separate");
    await drag(page, [20, 20], [20, 20], { off: [5, 0] });
    await page.click("#sketch-separate");
    await drag(page, [20, 20], [28, 28]);
    const ps = await points(page);
    // The four corners, the lone line's two ends, and the end taken off.
    assert.ok(ps.length === 7 && has(ps, [20, 20]) === 1, JSON.stringify(ps));
    assert.equal(await on(), "false", "one press parts one corner");
    await shot(page, "separated");
    await undo(page);
    await shown(page, "sketchPoints", AS_SAVED);
    await page.context().close();
  });

  await check(`${browserName} 1280 px: Coincident brings the second point clicked onto the first`, async () => {
    const page = await fresh();
    await openLoose(page);
    await page.click("#sketch-tool-coincident");
    await at(page, [20, 20]);
    await at(page, [40, 20]);
    await shown(page, "sketchConstraints", "1");
    const ps = await points(page);
    assert.ok(has(ps, [40, 20]) === 0 && has(ps, [20, 20]) === 2, JSON.stringify(ps));
    await page.context().close();
  });

  await check(`${browserName} 1280 px: a point pinned to a box is freed when the box goes`, async () => {
    const page = await fresh();
    await insertPreset(page, "box", false);
    await rebuilt(page);
    await press(page, "#create-sketch");
    await pickPlane(page, "XY", false);
    await until(page, () => document.querySelector("#viewport").dataset.sketching === "true", null, "sketching on XY");
    await settle(page);
    await page.click("#sketch-tool-line");
    await at(page, [0, 0]);
    await at(page, [15, 10]);
    await shown(page, "sketchLines", "1");
    await page.keyboard.press("Escape");
    await page.click("#sketch-tool-select");
    const was = await data(page, "sketchPoints");
    await drag(page, [0, 0], [5, 14]);
    assert.match(await error(page), /pinned to a body's edge/);
    assert.equal(await data(page, "sketchPoints"), was);
    await page.click("#finish-sketch");
    await rebuilt(page);
    const [box, sketch] = await page.$$eval("#timeline li[data-item]", (ls) => ls.map((l) => l.dataset.item));
    await page.locator(`#timeline li[data-item="${box}"]`).click({ button: "right" });
    await page.click("#row-menu-delete");
    const go = page.locator("dialog[open] button", { hasText: /delete/i }).last();
    if (await go.count()) await go.click();
    await until(page, () => document.querySelectorAll("#timeline li[data-item]").length === 1, null, "the box gone");
    await reopen(page, sketch);
    await shot(page, "lost-pin");
    await drag(page, [0, 0], [5, 14]);
    const ps = await points(page);
    assert.ok(has(ps, [0, 0]) === 0 && ps.length === 2, `${JSON.stringify(ps)} ${await error(page)}`);
    await page.context().close();
  });

  await check(`${browserName} 375 px: a finger joins an end to a corner, and separates it`, async () => {
    const page = await fresh(375, true);
    await openLoose(page, true);
    await shot(page, "375");
    const mm = await mmPerPixel(page);
    await drag(page, [40, 20], [20, 20], { off: [16, -8], finger: true });
    // A finger reaches 24 px (√(16² + 8²) ≈ 17.9 px off); a mouse's 10 px would not. Playwright's mouse stands in where fingers can't be sent.
    if (browserName === "chromium") await shown(page, "sketchPoints", "0,0 20,0 20,20 0,20 40,0");
    await page.tap("#sketch-separate");
    await drag(page, [20, 0], [20 + 60 * mm, -40 * mm], { finger: true });
    assert.equal(has(await points(page), [20, 0]), 1, "the other line's end stayed on the corner");
    await shot(page, "375-separated");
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
