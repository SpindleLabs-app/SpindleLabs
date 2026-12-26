// Browser check that an edited Move previews the items built on the moved bodies (app hunt A2-6; Ben, 16 Dec 2026:
// every change shows its end result before it is committed). combine-move.mjs's design: Box 1 (40 × 30 × 20 at the
// origin), Box 2 (the same, moved (20, 15, 10) by Move 1), Combine 1 joining Box 2 to Box 1, and Box 3 (1,000 mm³,
// moved 100 along x). Worked by hand: 24,000 + 24,000 − 20 · 15 · 10 + 1,000 = 46,000 mm³; Move 1 edited to x 30, the
// boxes share 10 · 15 · 10, so 47,500 mm³, reaching y 45 as before. The panel says so before OK and the STL after OK
// holds the same. Then the X arrow dragged: the preview follows the drag's own number once it rests (each millimetre
// from x 30 to 39 adds 150 mm³), and Cancel leaves the design as it was. 1280 px with a mouse and 375 px with taps
// (typing only). Screenshots go to E2E_SHOTS when set. Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { launch } from "./browser.mjs";
import { preview } from "vite";
import { closePanels, sheetsClearFor } from "./start.mjs";

const server = await preview({ preview: { port: 5013, strictPort: true }, logLevel: "error" });
const url = "http://localhost:5013/?test-hooks";
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;

const feature = (id, type, parameters, summary, label, from = [], dependsOn = []) => ({ id, intent: { type, parameters, summary }, provenance: { self: { workspace: "design", id, label }, from }, dependsOn, suppressed: false });
const MOVE = { turnX: 0, turnY: 0, turnZ: 0, pivotX: 0, pivotY: 0, pivotZ: 0 };
const BOX2 = { workspace: "design", id: "feature-2", label: "Box 2" };
const BOX3 = { workspace: "design", id: "feature-5", label: "Box 3" };
// Made as Design's own functions make it (version 13).
const features = [
  feature("feature-1", "box", { width: 40, depth: 30, height: 20 }, "Box: 40 × 30 × 20 mm", "Box 1"),
  feature("feature-2", "box", { width: 40, depth: 30, height: 20 }, "Box: 40 × 30 × 20 mm", "Box 2"),
  feature("feature-3", "move", { x: 20, y: 15, z: 10, ...MOVE, bodies: ["body:feature-2"] }, "Move Box 2 by (20, 15, 10) mm", "Move 1", [BOX2], ["feature-2"]),
  feature("feature-4", "combine", { target: "body:feature-1", tools: ["body:feature-2"], operation: "join", keepTools: false }, "Join Box 2 to Box 1", "Combine 1", [{ workspace: "design", id: "feature-1", label: "Box 1" }, BOX2], ["feature-1", "feature-2"]),
  feature("feature-5", "box", { width: 10, depth: 10, height: 10 }, "Box: 10 × 10 × 10 mm", "Box 3"),
  feature("feature-6", "move", { x: 100, y: 0, z: 0, ...MOVE, bodies: ["body:feature-5"] }, "Move Box 3 by (100, 0, 0) mm", "Move 2", [BOX3], ["feature-5"]),
];
const DESIGN = { version: 13, nextId: 7, profiles: [], sketches: [], timeline: { features }, bodies: [{ id: "body:feature-1", number: 1 }, { id: "body:feature-2", number: 2 }, { id: "body:feature-5", number: 3 }], nextBody: 4 };
const project = { formatVersion: 2, links: [], materials: [], name: "Move result check", units: { length: "mm" }, workspaces: { design: DESIGN } };
const ITEMS = features.map((f) => f.id);

const until = (page, fn, arg, what) => page.waitForFunction(fn, arg, { timeout: 8000 }).catch(async () => assert.fail(`${what}: timed out`));
const press = (page, sel, tap) => (tap ? page.tap(sel.replace(/^#move-ok$/, "#float-finish")) : page.click(sel));
const nextFrame = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
async function rebuilt(page) {
  await until(page, () => document.querySelector("#viewport")?.dataset.rebuilding !== "true", null, "the rebuild landed");
  await nextFrame(page);
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

const opened = (page) => until(page, () => document.getElementById("move-panel")?.hidden === false, null, "the Move panel open");
const closed = (page) => until(page, () => document.getElementById("move-panel")?.hidden === true, null, "the Move panel closed");

async function fresh(width, height, touch) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, acceptDownloads: true });
  const page = await context.newPage();
  // Storage wiped on the first load only, so the reload below finds the design stored.
  await page.addInitScript(() => {
    if (sessionStorage.getItem("wiped")) return;
    indexedDB.deleteDatabase("fission");
    sessionStorage.setItem("wiped", "1");
  });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(url + "&combine#design");
  await page.locator("#start-hint").waitFor();
  await page.setInputFiles("#open-file", { name: "move-result.spindle", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(project)) });
  await until(page, (all) => [...document.querySelectorAll("#timeline li[data-item]")].map((li) => li.dataset.item).join() === all.join(), ITEMS, "the file open");
  await rebuilt(page);
  return sheetsClearFor(page);
}


/** The toolbar's STL's enclosed volume (mm³): the sum over its triangles of the signed tetrahedra to the origin. */
async function stlVolume(page, tap) {
  await closePanels(page, tap);
  const [dl] = await Promise.all([page.waitForEvent("download"), press(page, "#toolbar [data-op=export_stl]", tap)]);
  const bytes = readFileSync(await dl.path());
  let v = 0;
  for (let t = 0; t < bytes.readUInt32LE(80); t++) {
    const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((i) => bytes.readFloatLE(84 + 50 * t + 12 + 12 * k + 4 * i)));
    v += dot(a, cross(b, c)) / 6;
  }
  return v;
}
const near = (got, want, what) => assert.ok(Math.abs(got - want) <= 0.05, `${what}: ${got} mm³, want ${want}`);
/** Waits until the Move panel says the whole result is drawn, and gives its volume (mm³). */
async function result(page) {
  await until(page, () => document.getElementById("move-panel")?.dataset.previewState === "exact", null, "the result drawn");
  assert.equal(await page.textContent("#move-later"), "Preview: the bodies as OK leaves them.");
  return Number(await page.evaluate(() => document.getElementById("move-panel").dataset.previewVolume));
}
async function editMove1(page, tap) {
  await closePanels(page, tap);
  if (tap) await page.locator('#timeline [data-item="feature-3"]').dispatchEvent("contextmenu");
  else await page.click('#timeline [data-item="feature-3"]', { button: "right" });
  await until(page, () => document.getElementById("row-menu")?.open, null, "the item's menu");
  await press(page, "#row-menu-edit", tap);
  await opened(page);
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
  for (const [width, height, tap] of [[1280, 800, false], [375, 667, true]]) {
    await check(`${width} px${tap ? ", taps" : ""}: Move 1 edited previews Combine 1 as OK makes it`, async () => {
      const page = await fresh(width, height, tap);
      try {
        near(await stlVolume(page, tap), 46000, "as made");
        await editMove1(page, tap);
        assert.equal(await page.isHidden("#move-later"), true, "nothing changed yet: no words");
        const before = tap ? null : await page.locator("#move-ok").boundingBox();
        await page.fill("#move-x", "30");
        near(await result(page), 47500, "previewed at x 30");
        // Its words are in the panel, not drawn over the app's name at the top (as they were), straight above OK, which stays put.
        const [panel, words, ok] = await Promise.all(["#move-panel", "#move-later", "#move-ok"].map((id) => page.locator(id).boundingBox()));
        assert.ok(words.x >= panel.x && words.x + words.width <= panel.x + panel.width + 1 && words.y >= panel.y && words.y + words.height <= panel.y + panel.height + 1, `the words at ${JSON.stringify(words)}`);
        if (tap) assert.equal(ok, null, "a phone's one Finish is the bar's");
        else {
          assert.ok(words.y + words.height <= ok.y, `the words above OK: ${JSON.stringify([words, ok])}`);
          assert.deepEqual(ok, before, "OK stays put as they come");
        }
        if (shots) await page.screenshot({ path: `${shots}/move-result-${width}.png` });
        await press(page, "#move-ok", tap);
        await closed(page);
        await rebuilt(page);
        near(await stlVolume(page, tap), 47500, "after OK");
      } finally {
        await page.context().close();
      }
    });
  }
  await check("1280 px: the X arrow dragged, the result follows once the drag rests, and Cancel leaves the design alone", async () => {
    const page = await fresh(1280, 800, false);
    try {
      await editMove1(page, false);
      await until(page, () => !!document.getElementById("viewport").dataset.moveHandles, null, "the handles drawn");
      const said = (await page.evaluate(() => document.getElementById("viewport").dataset.moveHandles)).split(" ");
      const [x, y] = said[said.indexOf("x") + 1].split(",").map(Number);
      await page.mouse.move(x, y);
      await page.mouse.down();
      // Along the arrow's own way on screen, a pixel or two at a time, until its box says 30 or more.
      const [cx, cy] = said[said.indexOf("y") + 1].split(",").map(Number);
      assert.ok(Math.hypot(cx - x, cy - y) > 5, "the arrows stand apart on screen");
      let to = 20;
      for (let k = 1; k <= 120 && to < 30; k++) {
        await page.mouse.move(x + 2 * k, y + k);
        to = Number(await page.inputValue("#move-x"));
      }
      assert.ok(to >= 30 && to < 40, `dragged to x ${to}`);
      const shared = (40 - to) * 15 * 10; // the boxes' overlap at x `to`
      near(await result(page), 49000 - shared, `held at x ${to}`);
      await page.mouse.up();
      near(await result(page), 49000 - shared, `let go at x ${to}`);
      await press(page, "#move-cancel", false);
      await closed(page);
      near(await stlVolume(page, false), 46000, "cancelled");
    } finally {
      await page.context().close();
    }
  });
} finally {
  await browser.close();
  server.httpServer.close();
}

if (errors.length) {
  console.log(`not ok - page errors\n  ${errors.join("\n  ")}`);
  failed++;
}
if (failed) process.exit(1);
