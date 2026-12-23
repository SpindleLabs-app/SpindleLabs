// Browser check that parts follow a size change, with nothing set up but what a person clicks. A bracket drawn 60 × 40 with both
// sizes typed and extruded 10; a hole drawn on its top; Dimension, a click on the hole's rim and one on the body's right edge, 10
// typed: its centre goes to 60 − 10 = 50, still 12 up. A second hole 45 across and 15 up from the back right corner: 60 − 45 = 15
// across and 40 − 15 = 25 up. Then the bracket's 60 double-clicked and typed 90: the holes go to 80 and 45. Undone, 50 and 15.
// Then snaps that hold: a pocket clicked from the left edge to the right one and a circle clicked in the middle still reach both
// edges and stay in the middle at 90; and a circle placed by eye is said not to follow, in one line over the view.
// 1280 px with a mouse; 375 px with taps does the first hole, a circle on the right edge and the line. Screenshots go to E2E_SHOTS when set. Run with `npm run e2e`
// (after `npm run build`).
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { launch } from "./browser.mjs";
import { preview } from "vite";
import { closePanels, pickPlane, sheetsClearFor } from "./start.mjs";

const server = await preview({ preview: { port: 5003, strictPort: true }, logLevel: "error" });
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const shot = async (page, name) => shots && page.screenshot({ path: `${shots}/parts-follow-${name}.png` });

const until = (page, fn, arg, what) => page.waitForFunction(fn, arg, { timeout: 15000 }).catch(async () => assert.fail(`${what}: timed out (${await page.evaluate(() => document.querySelector("#sketch-error")?.textContent ?? "")})`));
const press = (page, sel, tap) => (tap ? page.tap(sel) : page.click(sel));
const camera = (page) => page.evaluate(() => window.fissionTest.camera());

// The pinhole camera: forward = unit(target − position), right = unit(forward × up), up = right × forward; 45° field.
const sub = (a, b) => a.map((x, i) => x - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => a.map((x) => x / Math.sqrt(dot(a, a)));
const T = Math.tan(Math.PI / 8);
async function screen(page, p) {
  const [cam, box] = [await camera(page), await page.locator("#viewport canvas").boundingBox()];
  const forward = unit(sub(cam.target, cam.position));
  const right = unit(cross(forward, cam.up));
  const v = sub(p, cam.position);
  const nx = dot(v, right) / ((dot(v, forward) * T * box.width) / box.height);
  const ny = dot(v, cross(right, forward)) / (dot(v, forward) * T);
  return { x: box.x + ((nx + 1) / 2) * box.width, y: box.y + ((1 - ny) / 2) * box.height };
}
/** A click (or tap) on the world point `p`; fails if something is over the canvas there. */
async function at(page, p, tap) {
  await closePanels(page, tap);
  const s = await screen(page, p);
  const on = await page.evaluate(([x, y]) => (document.elementFromPoint(x, y)?.closest("#viewport canvas") ? "canvas" : document.elementFromPoint(x, y)?.id || document.elementFromPoint(x, y)?.className || "nothing"), [s.x, s.y]);
  assert.equal(on, "canvas", `[${p}] is under ${on} on screen`);
  return tap ? page.touchscreen.tap(s.x, s.y) : page.mouse.click(s.x, s.y);
}
async function still(page) {
  let last = "";
  for (let i = 0; i < 100; i++) {
    await page.waitForTimeout(100);
    const cam = await camera(page);
    const now = [...cam.position, ...cam.target].map((x) => x.toFixed(5)).join();
    if (now === last) return;
    last = now;
  }
  assert.fail("the camera never settled");
}
async function rebuilt(page) {
  await until(page, () => !window.fissionTest.historyBusy() && document.querySelector("#viewport")?.dataset.rebuilding === "false", null, "the rebuild landed");
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}
const sketches = (page) => page.evaluate(() => JSON.parse(window.fissionTest.projectText()).workspaces.design.sketches);
/** `values` typed into the boxes with those ids, Enter in the last. */
async function type(page, values) {
  const boxes = Object.entries(values);
  for (const [box, text] of boxes) {
    await page.locator(`#typed-${box}`).waitFor();
    await page.fill(`#typed-${box}`, String(text));
  }
  await page.press(`#typed-${boxes.at(-1)[0]}`, "Enter");
}
async function sketching(page, on) {
  await until(page, (w) => document.querySelector("#viewport").dataset.sketching === w, String(on), `sketching ${on}`);
  await still(page);
}
/** The centres of the circles drawn, across, in the order drawn. */
const centres = async (page) => (await sketches(page)).slice(1).flatMap((s) => s.curves.filter((c) => c.kind === "circle").map((c) => s.points.find((p) => p.id === c.centre)));
async function holesAt(page, want, what) {
  let got = [];
  for (let i = 0; i < 100; i++) {
    got = (await centres(page)).map((p) => [p.x, p.y]);
    if (got.length === want.length && got.every((p, k) => Math.hypot(p[0] - want[k][0], p[1] - want[k][1]) < 1e-4)) return;
    await page.waitForTimeout(50);
  }
  assert.fail(`${what}: the holes are at ${JSON.stringify(got)}, not ${JSON.stringify(want)}`);
}

/** The bracket, 60 × 40 typed, extruded 10, and a sketch open on its top. */
async function bracket(page, tap) {
  await press(page, "#create-sketch", tap);
  await pickPlane(page, "XY", tap);
  await sketching(page, true);
  await press(page, "#sketch-tool-rectangle", tap);
  await at(page, [0, 0, 0], tap);
  const second = await screen(page, [20, 15, 0]);
  if (tap) {
    // A finger has no hover: the sizes are typed after the first corner's tap.
    await type(page, { width: 60, height: 40 });
  } else {
    await page.mouse.move(second.x, second.y);
    await type(page, { width: 60, height: 40 });
  }
  await until(page, () => document.querySelector("#viewport").dataset.sketchLines === "4", null, "the rectangle");
  const [s] = await sketches(page);
  assert.deepEqual(s.constraints.filter((c) => c.kind === "distance").map((c) => c.value), [60, 40], "both sizes typed are dimensions");
  await press(page, "#sketch-extrude", tap);
  await page.fill("#extrude-distance", "10");
  await press(page, "#extrude-ok", tap);
  await rebuilt(page);
  if ((await page.evaluate(() => document.querySelector("#viewport").dataset.sketching)) === "true") await press(page, "#finish-sketch", tap);
  await sketching(page, false);
}
async function onTop(page, tap) {
  await press(page, "#create-sketch", tap);
  await at(page, (await sketches(page))[0].points[2].x < 0 ? [-20, 20, 10] : [20, 20, 10], tap);
  await sketching(page, true);
}
/** The outline's far corner: which way the typed rectangle went from (0, 0). */
async function far(page) {
  const xs = (await sketches(page))[0].points;
  return [Math.max(...xs.map((p) => p.x)), Math.max(...xs.map((p) => p.y))];
}

let failed = 0;
async function check(name, width, touch, fn) {
  const context = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: touch });
  const page = await context.newPage();
  try {
    await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await page.goto("http://localhost:5003/?test-hooks#design");
    await page.locator("#start-hint").waitFor();
    await sheetsClearFor(page);
    await fn(page, touch);
    console.log(`ok - ${name}`);
  } catch (e) {
    failed++;
    await shot(page, "failed");
    console.log(`not ok - ${name}\n  ${e.message.split("\n").join("\n  ")}`);
  } finally {
    await context.close();
  }
}

/** The bracket's typed `was` double-clicked in its sketch and typed `now`, the sketch finished. */
async function retype(page, was, now) {
  const [first] = await sketches(page);
  const width = first.constraints.find((c) => c.kind === "distance" && c.value === was);
  await page.locator(`#timeline li[data-item="${first.id}"]`).dblclick();
  const label = page.locator(`[data-dimension="${width.id}"]`);
  await label.waitFor();
  await still(page);
  const b = await label.boundingBox();
  await page.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2);
  await until(page, () => document.activeElement?.tagName === "INPUT", null, `the ${was} open to type`);
  await page.keyboard.press("Control+A");
  await page.keyboard.type(String(now));
  await page.keyboard.press("Enter");
  await until(page, ([id, mm]) => document.querySelector(`[data-dimension="${id}"]`)?.textContent?.includes(mm), [width.id, String(now)], `${now} taken`);
  await page.click("#finish-sketch");
  await sketching(page, false);
  await rebuilt(page);
}
/** The words shown over the view on leaving a sketch, wholly on screen and under nothing; null when there are none. */
const quietLine = (page) => page.evaluate(() => {
  const line = document.querySelector("#wont-follow-line");
  if (!line || line.hidden) return null;
  const b = line.getBoundingClientRect();
  if (b.left < 0 || b.right > innerWidth || b.top < 0 || b.bottom > innerHeight) return `off screen: ${JSON.stringify(b)}`;
  return line.textContent;
});

/** A hole drawn at `c`, its rim and then the body at `on` picked with Dimension, the sizes typed. */
async function hole(page, c, on, sizes, name, tap) {
  await press(page, "#sketch-tool-circle", tap);
  await at(page, [...c, 10], tap);
  if (!tap) await page.mouse.move(...Object.values(await screen(page, [c[0] + 4, c[1], 10])));
  await type(page, { diameter: 8 });
  await press(page, "#sketch-tool-dimension", tap);
  await at(page, [c[0], c[1] - 4, 10], tap);
  // Under a finger the rim is in reach of the centre, which is picked: either is measured from the centre.
  if (!tap) await page.locator("#typed-diameter").waitFor();
  await at(page, [...on, 10], tap);
  await page.locator(`#typed-${Object.keys(sizes)[0]}`).waitFor();
  await shot(page, `${name}-typing`);
  await type(page, sizes);
  await until(page, () => !document.querySelector("#typed-length, #typed-across")?.offsetParent, null, "the dimension taken");
}

await check("a hole 10 from the edge and one 45 across from the corner stay so when the bracket's 60 is typed 90", 1280, false, async (page) => {
  await bracket(page, false);
  assert.deepEqual(await far(page), [60, 40]);
  await onTop(page, false);
  await hole(page, [40, 12], [60, 30], { length: 10 }, "edge", false);
  await holesAt(page, [[50, 12]], "10 from the right edge");
  await hole(page, [20, 20], [60, 40], { across: 45, up: 15 }, "corner", false);
  await holesAt(page, [[50, 12], [15, 25]], "45 across and 15 up from the corner");
  // A number on the drawing takes a click with Dimension, and lets it through to the sketch while Circle draws.
  const under = () => page.locator(".sketch-label").first().evaluate((l) => {
    const b = l.getBoundingClientRect();
    return document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.tagName;
  });
  assert.equal(await under(), "BUTTON", "Dimension presses the number");
  await page.click("#sketch-tool-circle");
  assert.equal(await under(), "CANVAS", "Circle presses the sketch under it");
  await page.keyboard.press("Escape");
  await shot(page, "dimensioned");
  await page.click("#finish-sketch");
  await sketching(page, false);
  const [first] = await sketches(page);
  const width = first.constraints.find((c) => c.kind === "distance" && c.value === 60);
  await page.locator(`#timeline li[data-item="${first.id}"]`).dblclick();
  // The sketch opens with a drawing tool, Line: a double-click on the number changes it all the same, and draws nothing.
  const label = page.locator(`[data-dimension="${width.id}"]`);
  await label.waitFor();
  await still(page);
  assert.equal(await page.getAttribute("#sketch-tool-line", "aria-pressed"), "true", "Line is the tool");
  const b = await label.boundingBox();
  await page.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2);
  await until(page, () => document.activeElement?.tagName === "INPUT", null, "the 60 open to type");
  await page.keyboard.press("Control+A");
  await page.keyboard.type("90");
  await page.keyboard.press("Enter");
  await until(page, (id) => document.querySelector(`[data-dimension="${id}"]`)?.textContent?.includes("90"), width.id, "90 taken");
  await page.click("#finish-sketch");
  await sketching(page, false);
  await rebuilt(page);
  await holesAt(page, [[80, 12], [45, 25]], "the bracket 90 wide");
  assert.equal((await sketches(page))[0].curves.length, 4, "the double-click drew nothing");
  assert.equal(await page.locator("#timeline li[data-failed], #timeline li[data-warned]").count(), 0, "nothing failed or warned");
  await shot(page, "90");
  await page.keyboard.press("Control+Z");
  await rebuilt(page);
  await holesAt(page, [[50, 12], [15, 25]], "undone");
});

await check("a pocket clicked from edge to edge and a circle clicked in the middle follow the 60 to 90; one placed by eye is said not to", 1280, false, async (page) => {
  await bracket(page, false);
  await onTop(page, false);
  await press(page, "#sketch-tool-rectangle");
  await at(page, [0, 6, 10]);
  await at(page, [60, 13, 10]);
  await until(page, () => document.querySelector("#viewport").dataset.sketchLines === "4", null, "the pocket");
  await press(page, "#sketch-tool-circle");
  const mid = await screen(page, [30, 20, 10]);
  await page.mouse.move(mid.x, mid.y);
  await shot(page, "middle-guides");
  await at(page, [30, 20, 10]);
  await page.mouse.move(...Object.values(await screen(page, [34, 20, 10])));
  await type(page, { diameter: 6 });
  await holesAt(page, [[30, 20]], "the middle of 60 × 40");
  await page.keyboard.press("Escape");
  await shot(page, "held");
  await page.click("#finish-sketch");
  await sketching(page, false);
  assert.equal(await quietLine(page), null, "all of it follows");
  await retype(page, 60, 90);
  await holesAt(page, [[45, 20]], "the middle of 90 × 40");
  const pocket = (await sketches(page))[1];
  const xs = pocket.curves.filter((c) => c.kind === "line").flatMap((c) => [c.start, c.end]).map((id) => pocket.points.find((p) => p.id === id).x);
  assert.ok(Math.abs(Math.min(...xs)) < 1e-4 && Math.abs(Math.max(...xs) - 90) < 1e-4, `the pocket from ${Math.min(...xs)} to ${Math.max(...xs)}`);
  assert.equal(await page.locator("#timeline li[data-failed], #timeline li[data-warned]").count(), 0, "nothing failed or warned");
  await shot(page, "held-90");
  // By eye, in line with nothing.
  await onTop(page, false);
  await press(page, "#sketch-tool-circle");
  await at(page, [70, 28, 10]);
  await page.mouse.move(...Object.values(await screen(page, [73, 28, 10])));
  await type(page, { diameter: 5 });
  await page.click("#finish-sketch");
  await sketching(page, false);
  await until(page, () => document.querySelector("#wont-follow-line")?.hidden === false, null, "the line said");
  assert.match(await quietLine(page), /^Sketch 3 won't move if Body 1 changes size\. To make it follow, snap to Body 1's edges or add a Dimension from them\.$/);
  await shot(page, "by-eye");
});

await check("on a phone, with taps, a circle on the body's edge is held there and one placed by eye is said not to follow", 375, true, async (page) => {
  await bracket(page, true);
  await onTop(page, true);
  const [x, y] = await far(page);
  await press(page, "#sketch-tool-circle", true);
  await at(page, [x, y - 27, 10], true);
  await type(page, { diameter: 8 });
  await until(page, () => JSON.parse(window.fissionTest.projectText()).workspaces.design.sketches.at(-1).constraints.some((c) => c.kind === "vertical"), null, "held on the edge");
  const [c] = await centres(page);
  assert.equal(c.x, x);
  await press(page, "#finish-sketch", true);
  await sketching(page, false);
  assert.equal(await quietLine(page), null);
  await onTop(page, true);
  await press(page, "#sketch-tool-circle", true);
  await at(page, [x - 18, y - 30, 10], true);
  await type(page, { diameter: 5 });
  await press(page, "#finish-sketch", true);
  await sketching(page, false);
  await until(page, () => document.querySelector("#wont-follow-line")?.hidden === false, null, "the line said");
  assert.match(await quietLine(page), /^Sketch 3 won't move/);
  await shot(page, "phone-by-eye");
});

await check("on a phone, with taps, a hole is dimensioned from the body's edge", 375, true, async (page) => {
  await bracket(page, true);
  await onTop(page, true);
  const [x, y] = await far(page);
  const cx = x - 20;
  await hole(page, [cx, y - 28], [x, y - 10], { length: 10 }, "phone", true);
  await holesAt(page, [[x - 10, y - 28]], "10 from the right edge");
});

await browser.close();
await server.close();
const own = errors.filter((e) => !/favicon/.test(e));
if (own.length > 0) {
  failed++;
  console.log(`not ok - page errors\n  ${own.join("\n  ")}`);
}
if (failed > 0) process.exit(1);
