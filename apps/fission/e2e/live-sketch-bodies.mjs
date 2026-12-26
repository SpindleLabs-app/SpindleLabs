// Browser check of live previews batch 4b (Ben's rule, 16 Dec 2026: every change shows its end result before it is
// made; live-bodies.ts, workspace.ts noteSketchLive): while a sketch is edited, the bodies built from it follow it, not
// only on Finish Sketch. The design (opened from a file): Box 1 40 × 30 × 20 at the origin, Sketch 1 on XY with a circle
// of radius 5 round (20, 15), Extrude 1 cutting it 20 mm up through Box 1. Worked by hand:
// - As opened: 24000 − π·5²·20 = 22,429.2 mm³ (shown 22,429.20… mm³).
// - Sketch 1 opened again, the circle's Diameter typed 16 and not yet Entered (batch 3's live dimension): the box drawn
//   with a 16 mm hole, 24000 − π·8²·20 = 19,978.76 mm³, worked out on the helper kernel, nothing recorded (the panel's
//   volume still 22,429.20 mm³), no line over the view (nothing fails). Escape: the bodies as built again.
// - 16 typed and Entered: still 19,978.76 drawn, live; Finish Sketch: the rebuild says 19,978.76… mm³, and the bodies
//   drawn never go back to the 10 mm hole on the way (the drawn volume sampled every frame until the rebuild lands).
// - The helper held 6 s (?helper-delay): past 5 s the line says Finish Sketch shows the bodies, and the old bodies stay.
// 375 px with a finger: the same live 16 mm hole from a tap on the circle, and the slow line clear of the bottom bar.
// Screenshots go to E2E_SHOTS when set. Run with `npm run e2e` (after `npm run build`). Port 4966.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { launch } from "./browser.mjs";
import { preview } from "vite";
import { closePanels } from "./start.mjs";

const server = await preview({ preview: { port: 4966, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4966/";
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

// Made by Design's own functions (partDocument, addSketch, drawCircle, extrudeSketch with a cut), as the app saves it.
const DESIGN = {"version":32,"nextId":6,"profiles":[],"sketches":[{"id":"sketch-2","points":[{"id":"point-3","x":20,"y":15}],"curves":[{"id":"circle-4","kind":"circle","centre":"point-3","radius":5}],"constraints":[]}],"timeline":{"features":[{"id":"feature-1","intent":{"type":"box","parameters":{"width":40,"depth":30,"height":20},"summary":"Box: 40 × 30 × 20 mm"},"provenance":{"self":{"workspace":"design","id":"feature-1","label":"Box 1"},"from":[]},"dependsOn":[],"suppressed":false},{"id":"sketch-2","intent":{"type":"sketch","parameters":{"plane":"XY"},"summary":"Sketch 1 on the XY plane"},"provenance":{"self":{"workspace":"design","id":"sketch-2","label":"Sketch 1"},"from":[]},"dependsOn":[],"suppressed":false},{"id":"feature-5","intent":{"type":"extrude","parameters":{"sketch":"sketch-2","distance":20,"operation":"cut","bodies":["body:feature-1"]},"summary":"Extrude Sketch 1 by 20 mm, cut from Box 1"},"provenance":{"self":{"workspace":"design","id":"feature-5","label":"Extrude 1"},"from":[{"workspace":"design","id":"sketch-2","label":"Sketch 1"},{"workspace":"design","id":"feature-1","label":"Box 1"}]},"dependsOn":["sketch-2","feature-1"],"suppressed":false}]},"bodies":[{"id":"body:feature-1","number":1}],"nextBody":2};
const PROJECT = { formatVersion: 2, links: [], materials: [], name: "Live sketch bodies check", units: { length: "mm" }, workspaces: { design: DESIGN } };
const HOLE_5 = 24000 - 500 * Math.PI;
const HOLE_8 = 24000 - 1280 * Math.PI;

const until = (page, fn, arg, what, timeout = 10000) => page.waitForFunction(fn, arg, { timeout }).catch(async () => assert.fail(`${what}: timed out`));
const data = (page, key) => page.evaluate((k) => document.querySelector("#viewport").dataset[k] ?? "", key);
const nextFrame = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const press = (page, sel, tap) => (tap ? page.tap(sel) : page.click(sel));
const shot = async (page, name) => shots && page.screenshot({ path: `${shots}/${name}.png` });

async function rebuilt(page) {
  await until(page, () => document.querySelector("#viewport")?.dataset.rebuilding === "false", null, "the rebuild landed", 15000);
  await nextFrame(page);
}

async function fresh(width, tap, query = "") {
  const context = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: tap, isMobile: tap });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`${url}?test-hooks${query}#design`);
  await page.locator("#start-hint").waitFor();
  await page.setInputFiles("#open-file", { name: "live-sketch.spindle", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(PROJECT)) });
  await until(page, () => [...document.querySelectorAll("#timeline li[data-item]")].length === 3, null, "the file open", 15000);
  await rebuilt(page);
  await until(page, () => /^22,429\.20\d* mm³$/.test(document.querySelector("#volume-full")?.textContent ?? ""), null, "22,429.20 mm³ as opened");
  return page;
}

// The pinhole camera (as sketch-dimensions.mjs): forward = unit(target − position), right = unit(forward × up), 45° field.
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
  return { x: box.x + ((dot(v, right) / (dot(v, forward) * T * aspect) + 1) / 2) * box.width, y: box.y + ((1 - dot(v, up) / (dot(v, forward) * T)) / 2) * box.height };
}
async function settle(page) {
  let last = null;
  for (let i = 0; i < 100; i++) {
    await page.waitForTimeout(100);
    const now = await page.evaluate(() => window.fissionTest.camera());
    if (last && [...now.position, ...now.target].every((v, k) => Math.abs(v - [...last.position, ...last.target][k]) < 1e-6)) return;
    last = now;
  }
  throw new Error("the camera never settled");
}
/** Clicks (or taps) sketch point (x, y) on XY; fails if something is over the canvas there. */
async function at(page, [x, y], tap) {
  const s = toScreen(await page.evaluate(() => window.fissionTest.camera()), await page.locator("#viewport canvas").boundingBox(), [x, y, 0]);
  const on = await page.evaluate(([sx, sy]) => {
    const e = document.elementFromPoint(sx, sy);
    return e?.tagName === "CANVAS" && e.closest("#viewport") ? "canvas" : e ? e.id || e.className || e.tagName : "nothing";
  }, [s.x, s.y]);
  if (on !== "canvas") throw new Error(`[${x}, ${y}] is under ${on} on screen, not the canvas`);
  return tap ? page.touchscreen.tap(s.x, s.y) : page.mouse.click(s.x, s.y);
}

/** Sketch 1 opened again from its timeline item (a double click, or Edit Sketch in its menu on a phone), seen from above. */
async function reopen(page, tap) {
  await closePanels(page, tap);
  const item = page.locator('#timeline [data-item="sketch-2"]');
  await item.scrollIntoViewIfNeeded();
  if (tap) {
    if (!(await page.isVisible('#timeline [data-more="sketch-2"]'))) await item.tap();
    await page.tap('#timeline [data-more="sketch-2"]');
    await until(page, () => document.getElementById("row-menu").open, null, "the sketch's menu");
    await page.tap("#row-menu-edit-sketch");
  } else await item.dblclick();
  await until(page, () => document.querySelector("#viewport").dataset.sketching === "true", null, "Sketch 1 open again");
  await settle(page);
}
/** The circle picked with Dimension, its Diameter box waiting with the keys in it. */
async function dimensionCircle(page, tap) {
  await page.evaluate(() => (window.scrollTo(0, 0), (document.getElementById("workspace").scrollTop = 0)));
  const button = page.locator("#sketch-tool-dimension");
  await button.scrollIntoViewIfNeeded();
  await press(page, "#sketch-tool-dimension", tap);
  await until(page, () => document.querySelector("#sketch-tool-dimension")?.getAttribute("aria-pressed") === "true", null, "Dimension pressed");
  await at(page, [20, 20], tap); // the top of the circle
  await until(page, () => document.activeElement?.id === "typed-diameter", null, "the Diameter box has the keys");
}
/** The live bodies worked out, with volume `want` (to 0.01 mm³). */
async function liveAt(page, want, what) {
  await until(page, () => document.querySelector("#viewport").dataset.sketchLive === "exact", null, `${what}: the live bodies worked out`, 15000);
  const got = Number(await data(page, "sketchLiveVolume"));
  assert.ok(Math.abs(got - want) < 0.01, `${what}: live volume ${got}, want ${want}`);
}
const lineOf = (page) => page.$eval("#sketch-live-line", (l) => (l.hidden ? null : l.textContent));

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
  await check("1280 px: a diameter typed in the sketch cuts the box live before Enter; Escape puts it back; Enter and Finish Sketch never flash the old hole", async () => {
    const page = await fresh(1280, false);
    await reopen(page, false);
    assert.equal(await data(page, "sketchLive"), "", "nothing changed: nothing worked out");
    await dimensionCircle(page, false);
    await page.keyboard.type("16");
    await until(page, () => document.querySelector("#viewport").dataset.dimensionLive === "16", null, "the circle solved live at 16");
    await liveAt(page, HOLE_8, "16 typed");
    assert.equal(await lineOf(page), null, "nothing fails: the bodies are the preview, no line");
    assert.match(await page.textContent("#volume-full"), /^22,429\.20\d* mm³$/, "nothing recorded yet");
    assert.equal(await data(page, "drawnBox"), "0.000 0.000 0.000 40.000 30.000 20.000", "the box, where it is");
    assert.ok(Math.abs(Number(await data(page, "drawnVolume")) - HOLE_8) < 0.01, "drawn with the 16 mm hole");
    await shot(page, "live-sketch-16-1280");
    // Escape: the sketch as it is, and so the bodies as built.
    await page.keyboard.press("Escape");
    await until(page, () => document.querySelector("#viewport").dataset.sketchLive === "", null, "the live bodies put away");
    await until(page, (want) => Math.abs(Number(document.querySelector("#viewport").dataset.drawnVolume) - want) < 0.01, HOLE_5, "the 10 mm hole drawn again");
    // 16 again, Entered: recorded, still drawn live.
    await dimensionCircle(page, false);
    await page.keyboard.type("16");
    await page.keyboard.press("Enter");
    await until(page, () => /⌀ 16/.test(document.querySelector("#viewport").dataset.sketchLabels ?? ""), null, "the diameter recorded");
    await liveAt(page, HOLE_8, "16 Entered");
    // Finish Sketch: every frame until the rebuild lands draws the 16 mm hole (its volume read from what is drawn).
    await page.evaluate(() => {
      window.drawnVolumes = [];
      const v = document.querySelector("#viewport");
      const watch = () => {
        window.drawnVolumes.push(Number(v.dataset.drawnVolume));
        if (window.drawnVolumes.length < 400) requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);
    });
    await page.evaluate(() => (window.scrollTo(0, 0), (document.getElementById("workspace").scrollTop = 0)));
    await page.click("#finish-sketch");
    await until(page, () => document.querySelector("#viewport").dataset.sketching !== "true", null, "the sketch finished");
    await rebuilt(page);
    await until(page, () => /^19,978\.76\d* mm³$/.test(document.querySelector("#volume-full")?.textContent ?? ""), null, "the rebuild's 19,978.76 mm³");
    const seen = await page.evaluate(() => window.drawnVolumes);
    const flashed = seen.filter((v) => Math.abs(v - 19978.7627) > 0.01);
    assert.ok(seen.length > 3, `only ${seen.length} frames seen`);
    assert.deepEqual(flashed, [], "only the 16 mm hole drawn live on the way");
    assert.equal(await data(page, "sketchLive"), "", "the rebuild has the bodies now");
    await shot(page, "live-sketch-finished-1280");
    await page.context().close();
  });

  await check("1280 px: the helper held past 5 s: the line says Finish Sketch shows the bodies, the bodies as built stay", async () => {
    const page = await fresh(1280, false, "&helper-delay=6500");
    await reopen(page, false);
    await dimensionCircle(page, false);
    await page.keyboard.type("16");
    await until(page, () => document.querySelector("#viewport").dataset.sketchLive === "slow", null, "past the limit", 12000);
    assert.equal(await lineOf(page), "Too big to work out while sketching: Finish Sketch shows the bodies.");
    assert.equal(await data(page, "sketchLiveVolume"), "");
    assert.ok(Math.abs(Number(await data(page, "drawnVolume")) - HOLE_5) < 0.01, "the bodies as built stay drawn");
    await shot(page, "live-sketch-slow-1280");
    await page.context().close();
  });

  await check("375 px with a finger: the hole live from a tap on the circle, and the slow line clear of the bottom bar", async () => {
    const page = await fresh(375, true, "&helper-delay=6500");
    await reopen(page, true);
    await dimensionCircle(page, true);
    await page.keyboard.type("16");
    await until(page, () => document.querySelector("#viewport").dataset.sketchLive === "slow", null, "past the limit", 12000);
    const line = await page.locator("#sketch-live-line").boundingBox();
    const bar = await page.locator("#timeline").boundingBox();
    assert.ok(line && line.x >= 0 && line.x + line.width <= 375, `the line off screen: ${JSON.stringify(line)}`);
    if (bar) assert.ok(line.y + line.height <= bar.y || line.y >= bar.y + bar.height, `the line ${JSON.stringify(line)} over the bar ${JSON.stringify(bar)}`);
    await shot(page, "live-sketch-slow-375");
    // Then the helper answers (its hold is only on the first call): the 16 mm hole drawn live.
    await liveAt(page, HOLE_8, "375 px, once the helper answers");
    assert.equal(await lineOf(page), null);
    await shot(page, "live-sketch-16-375");
    assert.ok(Math.abs(HOLE_5 - 22429.2) < 0.01); // the worked figure in the header
    await page.context().close();
  });
} finally {
  await browser.close();
  await server.close();
}
if (errors.length) {
  failed++;
  console.log(`not ok - page errors:\n  ${errors.join("\n  ")}`);
}
process.exit(failed ? 1 : 0);
