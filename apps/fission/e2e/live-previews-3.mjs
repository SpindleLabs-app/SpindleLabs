// Browser check of live previews batch 3 (Ben's rule, 16 Dec 2026: every change shows its end result before it is
// made; preview-tint.ts, mirror-preview.ts, delete-ask.ts `goes`). The design, as combine.mjs's (opened from a file):
// Box 1 40 × 30 × 20 at the origin, Box 2 the same moved (20, 15, 10), Box 3 10 × 10 × 10 moved 100 along x.
// Worked by hand:
// - Combine, Box 1 the target and Box 2 a tool: Box 2 drawn see-through in the operation's colour (Join blue, Cut red,
//   Intersect amber), and the result itself drawn in place as OK makes it (batch 3b, worked out on a helper kernel):
//   Join 45,000 + Box 3's 1,000, Cut 21,000 + 1,000, Intersect 3,000 + 1,000 (Keep tools: Box 2's 24,000 more). A
//   click on the Cut's notch floor (Box 2's bottom) takes Box 2 out. On a phone the line is said over the view. OK
//   (Cut) makes 22,000 mm³, what the preview drew. Edited (1280): Join drawn exactly, Escape changes nothing.
// - Mirror with Box 1 picked: pointing at its panel's Ground (XY) draws the mirror image, x 0..40, y 0..30,
//   z −20..0, and the panel says so; leaving it puts it away, nothing recorded; chosen, then OK, makes the copy,
//   whose STL box is the preview's joined with the boxes (z −20..30), 24,000 more mm³.
// - Delete Box 2 from the timeline: Move 1 is built from it, so the box asks; while it asks Box 2's body is drawn red
//   (what goes); Cancel puts the red away and keeps everything.
// 1280 px with a mouse and 375 px with taps (a finger resting on the Mirror row stands in for pointing). Screenshots go
// to E2E_SHOTS when set. Run with `npm run e2e` (after `npm run build`). Port 4963.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bounds, chosen, launch } from "./browser.mjs";
import { preview } from "vite";
import { closePanels, mirrorAcross, openPanel } from "./start.mjs";

const server = await preview({ preview: { port: 4963, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4963/";
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;

const until = (page, fn, arg, what, timeout = 10000) => page.waitForFunction(fn, arg, { timeout }).catch(async () => assert.fail(`${what}: timed out`));
const press = (page, sel, tap) => (tap ? page.tap(sel) : page.click(sel));
const camera = (page) => page.evaluate(() => window.fissionTest.camera());
const canvasBox = (page) => page.locator("#viewport canvas").boundingBox();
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
  const on = await page.evaluate(([x, y]) => (document.elementFromPoint(x, y)?.closest("#viewport canvas") ? "canvas" : document.elementFromPoint(x, y)?.id || "other"), [s.x, s.y]);
  if (on !== "canvas") throw new Error(`[${p}] is under ${on} on screen, not the canvas`);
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

const box = (n, [w, d, h]) => ({
  dependsOn: [],
  id: `feature-${n}`,
  intent: { parameters: { width: w, depth: d, height: h }, summary: `Box: ${w} × ${d} × ${h} mm`, type: "box" },
  provenance: { from: [], self: { id: `feature-${n}`, label: `Box ${n === 1 ? 1 : n === 2 ? 2 : 3}`, workspace: "design" } },
  suppressed: false,
});
const move = (n, of, label, [x, y, z]) => ({
  dependsOn: [of],
  id: `feature-${n}`,
  intent: { parameters: { pivotX: 0, pivotY: 0, pivotZ: 0, turnX: 0, turnY: 0, turnZ: 0, x, y, z }, summary: `Move ${label} by (${x}, ${y}, ${z}) mm`, type: "move" },
  provenance: { from: [{ id: of, label, workspace: "design" }], self: { id: `feature-${n}`, label: `Move ${n === 3 ? 1 : 2}`, workspace: "design" } },
  suppressed: false,
});
// Box 1 (feature-1), Box 2 (feature-2), Move 1 (feature-3: Box 2 by (20, 15, 10)), Box 3 (feature-4), Move 2 (feature-5: Box 3 by (100, 0, 0)).
const features = [box(1, [40, 30, 20]), box(2, [40, 30, 20]), move(3, "feature-2", "Box 2", [20, 15, 10]), box(4, [10, 10, 10]), move(5, "feature-4", "Box 3", [100, 0, 0])];
features[3].provenance.self.label = "Box 3";
const project = { formatVersion: 2, links: [], materials: [], name: "Live previews 3 check", units: { length: "mm" }, workspaces: { design: { nextId: 6, profiles: [], sketches: [], version: 4, timeline: { features } } } };
const ITEMS = features.map((f) => f.id);
// Worked by hand: Box 1 x 0..40, y 0..30, z 0..20; Box 2 x 20..60, y 15..45, z 10..30; Box 3 x 100..110, y 0..10, z 0..10.
const AS_MADE = { volume: 24000 + 24000 + 1000, bounds: [[0, 110], [0, 45], [0, 30]] };
const CUT = { volume: 21000 + 1000, bounds: [[0, 110], [0, 30], [0, 20]] }; // Box 2 used up
const INTERSECTED = { volume: 3000 + 1000, bounds: [[20, 110], [0, 30], [0, 20]] }; // Box 1 now x 20..40, y 15..30, z 10..20
// Where each box's top shows in the top view, clear of the others.
const TOP1 = [5, 5, 20];
const TOP2 = [50, 40, 30];
const TOP3 = [105, 5, 10];
// The floor of the notch the Cut leaves in Box 1 (x 20..40, y 15..30, down to z 10, Box 2's bottom), seen from the top.
const NOTCH_FLOOR = [30, 22, 10];
const JOINED = 24000 + 24000 - 3000 + 1000; // Box 1 and Box 2 overlap 20 × 15 × 10; Box 3 apart

async function fresh(width, height, tap, query, before = null) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: tap, isMobile: tap, acceptDownloads: true });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  if (before !== null) await page.addInitScript(before);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`${url}?test-hooks${query}#design`);
  await page.locator("#start-hint").waitFor();
  await page.setInputFiles("#open-file", { name: "live-previews-3.spindle", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(project)) });
  await until(page, (all) => [...document.querySelectorAll("#timeline li[data-item]")].map((li) => li.dataset.item).join() === all.join(), ITEMS, "the file open", 15000);
  await rebuilt(page);
  return page;
}

/** Modify ▾'s items' ids, the menu opened and shut again. */
const opened = (page) => until(page, () => document.getElementById("combine-panel")?.hidden === false, null, "the Combine panel open");
const closed = (page) => until(page, () => document.getElementById("combine-panel")?.hidden === true, null, "the Combine panel closed");
const fields = (page, want, what) =>
  until(page, (w) => [document.getElementById("combine-target-names")?.textContent, document.getElementById("combine-tools-names")?.textContent].join(" | ") === w, want, what);

let failed = 0;
async function check(name, fn) {
  if (!chosen(name)) return;
  try {
    await fn();
    console.log(`ok - ${name}`);
  } catch (e) {
    failed++;
    console.log(`not ok - ${name}\n  ${e.message.split("\n").join("\n  ")}`);
  }
}
const viewData = (page, key) => page.evaluate((k) => document.getElementById("viewport").dataset[k] ?? "", key);
const box6 = (s) => s.split(" ").map(Number);
const nearBox = (got, want, what, tol = 1e-3) => assert.ok(got.length === 6 && got.every((v, k) => Math.abs(v - want[k]) <= tol), `${what}: ${got.join(" ")}, want ${want.join(" ")}`);
const previewLine = (page) => page.$eval("#combine-preview", (p) => (p.hidden ? "" : p.textContent));
/** The line over the view, as seen ("" hidden or not drawn). */
const phoneLine = (page) => page.$eval("#combine-line", (p) => (p.hidden || getComputedStyle(p).display === "none" ? "" : p.textContent));
/** Combine's preview worked out exactly: every body drawn as OK makes them, `volume` mm³ in all (the kernel's own sum). */
async function exact(page, volume, what) {
  await until(page, () => document.getElementById("combine-panel").dataset.previewState === "exact", null, `${what}: the exact result`, 20000);
  const got = Number(await page.$eval("#combine-panel", (p) => p.dataset.previewVolume));
  assert.ok(Math.abs(got - volume) <= 1e-6 * volume, `${what}: the preview's volume ${got}, want ${volume}`);
}

async function combineJourney(width, height, tap) {
  const page = await fresh(width, height, tap, "&combine");
  const tag = `${width}`;
  try {
    await press(page, '[data-view="top"]', tap);
    await settle(page);
    await page.evaluate(() => document.activeElement?.blur());
    await press(page, "#modify-menu", tap);
    await press(page, "#modify-menu-combine", tap);
    await opened(page);
    assert.equal(await previewLine(page), "", "no preview with nothing picked");
    await at(page, TOP1, tap);
    assert.equal(await previewLine(page), "", "no preview with only the target");
    assert.equal(await viewData(page, "extrudePreview"), "", "nothing drawn with only the target");
    await at(page, TOP2, tap);
    await fields(page, "Body 1 | Body 2", "Box 2 a tool");
    // Join (the default): the tool blue; then the result itself, worked out on the helper kernel, exactly as OK makes it.
    await until(page, () => document.getElementById("combine-panel").dataset.previewTint === "blue", null, "Join drawn blue");
    assert.equal(await viewData(page, "extrudePreview"), "true", "the tool drawn see-through");
    await exact(page, JOINED, "Join");
    assert.equal(await previewLine(page), "Preview: the result as OK makes it, the joined tools drawn see-through in blue.");
    nearBox(box6(await viewData(page, "drawnBox")), [0, 0, 0, 110, 45, 30], "the joined result drawn");
    if (tap) assert.equal(await phoneLine(page), await previewLine(page), "on a phone the line is said over the view");
    else assert.equal(await phoneLine(page), "", "wider, the panel says it alone");
    await openPanel(page, "properties", tap);
    for (const [op, colour, volume, words] of [
      ["cut", "red", CUT.volume, "Preview: the result as OK makes it, what is cut away drawn see-through in red."],
      ["intersect", "amber", INTERSECTED.volume, "Preview: the result as OK makes it, the tools drawn see-through in amber."],
    ]) {
      await page.selectOption("#combine-operation", op);
      await until(page, (c) => document.getElementById("combine-panel").dataset.previewTint === c, colour, `${op} drawn ${colour}`);
      await exact(page, volume, op);
      assert.equal(await previewLine(page), words);
      if (shots) await page.screenshot({ path: `${shots}/live3-combine-${op}-${tag}.png` });
    }
    nearBox(box6(await viewData(page, "drawnBox")), [20, 0, 0, 110, 30, 20], "the Intersect's result drawn: Box 1 x 20..40, y 15..30, z 10..20 and Box 3");
    await press(page, "#combine-keep", tap);
    await until(page, () => /The tools stay as bodies\.$/.test(document.getElementById("combine-preview").textContent), null, "Keep tools said");
    await exact(page, 3000 + 24000 + 1000, "Intersect keeping Box 2");
    await press(page, "#combine-keep", tap);
    await page.selectOption("#combine-operation", "cut");
    await exact(page, CUT.volume, "Cut again");
    // Box 2 taken out of the tools with a click on the notch it cuts (its floor lies on Box 2's bottom): nothing drawn, no words.
    await closePanels(page, tap);
    await at(page, NOTCH_FLOOR, tap);
    await fields(page, `Body 1 | ${tap ? "Tap" : "Click"} the bodies to use on it`, "Box 2 taken out");
    await until(page, () => document.getElementById("viewport").dataset.extrudePreview === undefined || document.getElementById("viewport").dataset.extrudePreview === "", null, "the ghost put away");
    assert.equal(await previewLine(page), "");
    nearBox(box6(await viewData(page, "drawnBox")), [0, 0, 0, 110, 45, 30], "the bodies as they are again");
    await at(page, TOP2, tap);
    await until(page, () => document.getElementById("combine-panel").dataset.previewTint === "red", null, "Cut red again");
    await exact(page, CUT.volume, "Cut once more");
    await openPanel(page, "properties", tap);
    await press(page, "#combine-ok", tap);
    await closed(page);
    await rebuilt(page);
    assert.equal(await viewData(page, "extrudePreview"), "", "the preview gone after OK");
    near(await stl(page, tap), CUT.volume, CUT.bounds, "OK cut Box 2 from Box 1: what the preview drew");
    if (!tap) {
      // Edited from its timeline item: the result shown is already the Cut's; Join chosen, the new result drawn exactly; Escape changes nothing.
      await page.click('#timeline [data-item="feature-6"]', { button: "right" });
      await until(page, () => document.getElementById("row-menu").open, null, "Combine 1's menu");
      await page.click("#row-menu-edit");
      await opened(page);
      await exact(page, CUT.volume, "the edit as it is");
      await page.selectOption("#combine-operation", "join");
      await exact(page, JOINED, "the edit made a Join");
      assert.equal(await previewLine(page), "Preview: the new result as OK makes it.");
      nearBox(box6(await viewData(page, "drawnBox")), [0, 0, 0, 110, 45, 30], "the edited Join drawn");
      if (shots) await page.screenshot({ path: `${shots}/live3-combine-edit-${tag}.png` });
      await page.keyboard.press("Escape");
      await closed(page);
      await rebuilt(page);
      nearBox(box6(await viewData(page, "drawnBox")), [0, 0, 0, 110, 30, 20], "Escape: the Cut drawn again");
      near(await stl(page, tap), CUT.volume, CUT.bounds, "Escape changed nothing");
    }
  } finally {
    await page.context().close();
  }
}

/**
 * Too slow, and no helper (1280): with the helper's first call held 6.5 s (?helper-delay), the ghost stays past the 5 s
 * limit with words that say the result shows after OK, then the answer still comes in for the picks shown and is drawn
 * exactly. On a computer with one core (no helper), the ghost alone with its words; OK still makes the Cut.
 */
async function slowJourney() {
  let page = await fresh(1280, 800, false, "&combine&helper-delay=6500");
  try {
    await press(page, '[data-view="top"]', false);
    await settle(page);
    await at(page, TOP1);
    await press(page, "#modify-menu", false);
    await press(page, "#modify-menu-combine", false);
    await opened(page);
    await at(page, TOP2);
    await until(page, () => document.getElementById("combine-panel").dataset.previewState === "working", null, "working it out");
    assert.equal(await previewLine(page), "Preview: the blue tools are joined into the target at OK. Working out the result…");
    await until(page, () => document.getElementById("combine-panel").dataset.previewState === "slow", null, "past the limit", 8000);
    assert.equal(await previewLine(page), "Preview: the blue tools are joined into the target at OK. Too big to work out before OK: the result shows after OK.");
    assert.equal(await viewData(page, "extrudePreview"), "true", "the ghost stays");
    nearBox(box6(await viewData(page, "drawnBox")), [0, 0, 0, 110, 45, 30], "the bodies as they are");
    if (shots) await page.screenshot({ path: `${shots}/live3-combine-slow-1280.png` });
    await exact(page, JOINED, "the late answer, still for the picks shown");
  } finally {
    await page.context().close();
  }
  page = await fresh(1280, 800, false, "&combine", () => Object.defineProperty(navigator, "hardwareConcurrency", { get: () => 1 }));
  try {
    await press(page, '[data-view="top"]', false);
    await settle(page);
    await at(page, TOP1);
    await press(page, "#modify-menu", false);
    await press(page, "#modify-menu-combine", false);
    await opened(page);
    await at(page, TOP2);
    await until(page, () => document.getElementById("combine-panel").dataset.previewTint === "blue", null, "Join drawn blue");
    await page.waitForTimeout(500);
    assert.equal(await page.$eval("#combine-panel", (p) => p.dataset.previewState), "ghost", "no helper: the ghost alone");
    assert.equal(await previewLine(page), "Preview: the blue tools are joined into the target at OK. The result shows after OK.");
    await page.selectOption("#combine-operation", "cut");
    await press(page, "#combine-ok", false);
    await closed(page);
    await rebuilt(page);
    near(await stl(page, false), CUT.volume, CUT.bounds, "OK still cuts");
  } finally {
    await page.context().close();
  }
}

async function mirrorJourney(width, height, tap) {
  const page = await fresh(width, height, tap, "");
  const tag = `${width}`;
  try {
    await press(page, '[data-view="top"]', tap);
    await settle(page);
    await at(page, TOP1, tap); // Box 1 picked
    // Seen from the front corner, so the copy under Box 1 shows.
    await press(page, '[data-view="home"]', tap);
    await settle(page);
    await closePanels(page, tap);
    await press(page, "#modify-menu", tap);
    await press(page, "#modify-menu-mirror", tap);
    await page.waitForSelector("#mirror-plane-xy", { state: "visible" });
    assert.equal(await viewData(page, "mirrorPreview"), "", "nothing drawn before there is a plane");
    // Pointed at with a mouse, or tapped: the mirror image drawn, x 0..40, y 0..30, z −20..0. Tapped, so chosen, it is said in the
    // panel too; only pointed at, the panel keeps its size, so no button moves from under the pointer (it once jumped at every frame).
    const panelBox = () => page.$eval("#copy-panel", (p) => [p.getBoundingClientRect().top, p.getBoundingClientRect().height]);
    const before = await panelBox();
    if (tap) await page.tap("#mirror-plane-xy");
    else await page.hover("#mirror-plane-xy");
    await until(page, () => document.getElementById("viewport").dataset.mirrorPreview === "XY", null, "the XY mirror previewed");
    nearBox(box6(await viewData(page, "mirrorPreviewBox")), [0, 0, -20, 40, 30, 0], "the preview's box");
    assert.equal(await page.$eval("#copy-preview", (h) => (h.checkVisibility() ? h.textContent : "")), tap ? "The see-through body is the mirror image OK makes." : "");
    if (!tap) assert.deepEqual(await panelBox(), before, "pointing at a plane moves nothing");
    if (shots) await page.screenshot({ path: `${shots}/live3-mirror-${tag}.png` });
    // The pointer gone with nothing chosen, or the tool cancelled: put away, nothing recorded.
    if (tap) await page.tap("#float-cancel");
    else await page.hover("#copy-title");
    await until(page, () => document.getElementById("viewport").dataset.mirrorPreview === "", null, "the preview put away");
    if (!tap) assert.equal(await page.isDisabled("#copy-ok"), true, "pointing at a plane chooses nothing");
    if (!tap) await page.click("#copy-cancel");
    assert.equal(await page.locator("#timeline li[data-item]").count(), ITEMS.length, "nothing recorded");
    // Chosen, then OK: the copy is what the preview drew (z −20..0 under Box 1), 24,000 mm³ more.
    await mirrorAcross(page, "xy", tap);
    await until(page, (n) => document.querySelectorAll("#timeline li[data-item]").length === n, ITEMS.length + 1, "Mirror 1 in the timeline");
    await rebuilt(page);
    assert.equal(await viewData(page, "mirrorPreview"), "", "no preview after it is made");
    near(await stl(page, tap), AS_MADE.volume + 24000, [[0, 110], [0, 45], [-20, 30]], "the mirror made where the preview was");
  } finally {
    await page.context().close();
  }
}

async function deleteJourney(width, height, tap) {
  const page = await fresh(width, height, tap, "");
  const tag = `${width}`;
  try {
    await closePanels(page, tap);
    if (tap) await openPanel(page, "browser", tap);
    const row = page.locator('#timeline [data-item="feature-2"]');
    if (tap) await row.dispatchEvent("contextmenu");
    else await row.click({ button: "right" });
    await until(page, () => document.getElementById("row-menu")?.open, null, "Box 2's menu");
    await press(page, "#row-menu-delete", tap);
    await until(page, () => document.getElementById("delete-ask")?.open, null, "the box asks");
    // While it asks: Box 2's body drawn red, nothing else.
    await until(page, () => document.getElementById("viewport").dataset.deleteGoes === "body:feature-2", null, "Box 2 drawn as going");
    assert.equal(await viewData(page, "extrudePreview"), "true");
    if (shots) await page.screenshot({ path: `${shots}/live3-delete-${tag}.png` });
    await press(page, "#delete-ask-cancel", tap);
    await until(page, () => document.getElementById("viewport").dataset.deleteGoes === "", null, "the red put away on Cancel");
    assert.equal(await viewData(page, "extrudePreview"), "");
    assert.equal(await page.locator("#timeline li[data-item]").count(), ITEMS.length, "nothing deleted");
    near(await stl(page, tap), AS_MADE.volume, AS_MADE.bounds, "everything kept");
  } finally {
    await page.context().close();
  }
}

try {
  for (const [width, height, tap] of [[1280, 800, false], [375, 667, true]]) {
    const how = `${width} px${tap ? ", taps" : ""}`;
    await check(`${how}: Combine draws its tools in the operation's colour and its exact result; OK makes what it drew`, () => combineJourney(width, height, tap));
    if (!tap) await check(`${how}: Combine too slow says so and draws the result once it comes; with no helper, the ghost alone`, () => slowJourney());
    await check(`${how}: Mirror previews the mirror image where OK puts it; leaving it records nothing`, () => mirrorJourney(width, height, tap));
    await check(`${how}: Delete's box draws what goes red while it asks; Cancel puts it away`, () => deleteJourney(width, height, tap));
  }
} finally {
  await browser.close();
  server.httpServer.close();
}

if (errors.length) {
  console.log(`not ok - page errors\n  ${errors.join("\n  ")}`);
  failed++;
}
if (failed) process.exit(1);
