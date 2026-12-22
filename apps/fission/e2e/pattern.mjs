// Browser check of the hidden Pattern tool (step 61c, pattern-panel.ts,
// pattern-tool.ts, pattern-flag.ts): without `?pattern` Create ▾ has only the
// greyed coming-soon line; with it, Create ▾ Pattern opens its panel, a click
// (or tap) on the cube picks it, the copies are previewed before OK, a count
// that makes no pattern is refused in words before the kernel, and OK records
// one undo step; Edit feature on it changes the spacing. The design: Box 1,
// a 10 mm cube at the origin, opened from a file. Worked by hand: the start
// spacing is the cube's 10 mm along X plus 5 = 15, so a row of 3 is the cube
// and copies at x 15..25 and 30..40: 3,000 mm³, x 0..40; spaced 20, x 0..50;
// a row of 4 at 15, x 0..55 and 4,000 mm³. 1280 px with a mouse and 375 px
// with taps (the phone bar's Finish Pattern). Screenshots go to E2E_SHOTS when
// set. Run with `npm run e2e` (after `npm run build`). Port 4967.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bounds, launch } from "./browser.mjs";
import { preview } from "vite";
import { closePanels, openPanel } from "./start.mjs";

const server = await preview({ preview: { port: 4967, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4967/";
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

const features = [
  {
    dependsOn: [],
    id: "feature-1",
    intent: { parameters: { width: 10, depth: 10, height: 10 }, summary: "Box: 10 × 10 × 10 mm", type: "box" },
    provenance: { from: [], self: { id: "feature-1", label: "Box 1", workspace: "design" } },
    suppressed: false,
  },
];
const project = { formatVersion: 2, links: [], materials: [], name: "Pattern check", units: { length: "mm" }, workspaces: { design: { nextId: 2, profiles: [], sketches: [], version: 4, timeline: { features } } } };
/** The drilled plate of bug-reports #45, as version 25, the first with Patterns, held it. */
function drilled() {
  const from = (...ids) => ids.map((id) => ({ workspace: "design", id, label: { "feature-1": "Box 1", "feature-2": "Box 2", "feature-4": "Pattern 1" }[id] }));
  const item = (id, type, parameters, summary, label, ...ids) => ({ dependsOn: ids, id, intent: { parameters, summary, type }, provenance: { from: from(...ids), self: { id, label, workspace: "design" } }, suppressed: false });
  const copies = [1, 2, 3, 4, 5].map((k) => `body:feature-4/piece:${k}`);
  const list = [
    item("feature-1", "box", { width: 100, depth: 40, height: 5 }, "Box: 100 × 40 × 5 mm", "Box 1"),
    item("feature-2", "box", { width: 4, depth: 4, height: 9 }, "Box: 4 × 4 × 9 mm", "Box 2"),
    item("feature-3", "move", { x: 2, y: 2, z: -2, turnX: 0, turnY: 0, turnZ: 0, pivotX: 0, pivotY: 0, pivotZ: 0, bodies: ["body:feature-2"] }, "Move Box 2 by (2, 2, -2) mm", "Move 1", "feature-2"),
    item("feature-4", "pattern", { bodies: ["body:feature-2"], kind: "linear", direction: "X", spacing: 10, count: 6, join: false }, "Pattern Box 2", "Pattern 1", "feature-2"),
    item("feature-5", "combine", { target: "body:feature-1", tools: ["body:feature-2", ...copies], operation: "cut", keepTools: false }, "Cut Box 2 and its copies from Box 1", "Combine 1", "feature-1", "feature-2", "feature-4"),
  ];
  const bodies = ["body:feature-1", "body:feature-2", ...copies].map((id, k) => ({ id, number: k + 1 }));
  return { ...project, name: "Drilled plate", workspaces: { design: { nextId: 6, profiles: [], sketches: [], version: 25, timeline: { features: list }, bodies, nextBody: 8 } } };
}
const CUBE = [[0, 10], [0, 10], [0, 10]];
const row = (n, s) => [[0, (n - 1) * s + 10], [0, 10], [0, 10]];
const TOP = [5, 5, 10];

async function fresh(width, height, tap, query, file = project) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: tap, isMobile: tap, acceptDownloads: true });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`${url}?test-hooks${query}#design`);
  await page.locator("#start-hint").waitFor();
  await page.setInputFiles("#open-file", { name: "pattern.spindle", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file)) });
  await until(page, (n) => document.querySelectorAll("#timeline li[data-item]").length === n, file.workspaces.design.timeline.features.length, "the file open", 15000);
  await rebuilt(page);
  await settle(page);
  return page;
}

/** Create ▾'s items' ids, the menu opened and shut again. */
async function createItems(page, tap) {
  await closePanels(page, tap);
  await press(page, "#create-menu", tap);
  await until(page, () => !document.getElementById("create-menu-menu").hidden, null, "Create ▾ opens");
  const ids = await page.$$eval("#create-menu-menu [id]", (els) => els.map((e) => e.id).filter((id) => id.startsWith("create-menu-") || id.startsWith("coming-")));
  await page.keyboard.press("Escape");
  return ids;
}
async function openPattern(page, tap) {
  await closePanels(page, tap);
  await press(page, "#create-menu", tap);
  await press(page, "#create-menu-pattern", tap);
  await opened(page);
}
const opened = (page) => until(page, () => document.getElementById("pattern-panel")?.hidden === false, null, "the Pattern panel open");
const closed = (page) => until(page, () => document.getElementById("pattern-panel")?.hidden === true, null, "the Pattern panel closed");
const copiesDrawn = (page, n) => until(page, (w) => (document.getElementById("pattern-panel")?.dataset.previewCopies ?? "") === w, n === null ? "" : String(n), `${n ?? "no"} copies drawn`);
const items = (page, n) => until(page, (k) => document.querySelectorAll("#timeline li[data-item]").length === k, n, `${n} timeline items`);
const bodiesSay = (page, start) => until(page, (w) => document.getElementById("pattern-bodies")?.textContent.startsWith(w), start, `the panel says ${start}…`);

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
  await check("without ?pattern there is no Pattern: Create ▾ shows it greyed as coming soon, and the panel never opens", async () => {
    const page = await fresh(1280, 800, false, "");
    try {
      const ids = await createItems(page, false);
      assert.ok(!ids.includes("create-menu-pattern"), JSON.stringify(ids));
      assert.ok(ids.includes("coming-pattern"), JSON.stringify(ids));
      assert.equal(await page.$eval("#pattern-panel", (p) => p.hidden), true);
    } finally {
      await page.context().close();
    }
  });

  await check("1280 px: Pattern picks the cube by a click, starts 15 apart, previews 2 copies, refuses a count of 1 in words, OK makes 3,000 mm³ at x 0..40 as one undo step; Edit feature spaces them 20 (x 0..50)", async () => {
    const page = await fresh(1280, 800, false, "&pattern");
    try {
      near(await stl(page, false), 1000, CUBE, "as made");
      const ids = await createItems(page, false);
      assert.ok(ids.includes("create-menu-pattern") && !ids.includes("coming-pattern"), JSON.stringify(ids));
      await openPattern(page, false);
      assert.equal(await page.$eval("#pattern-ok", (b) => b.disabled), true, "OK off with no body");
      assert.equal(await page.$eval("#pattern-hint", (h) => [h.hidden, h.textContent].join()), "false,Pattern: click the bodies to repeat");
      await copiesDrawn(page, null);
      if (shots) await page.screenshot({ path: `${shots}/pattern-1280-empty.png` });
      await at(page, TOP);
      await bodiesSay(page, "Repeating ");
      assert.equal(await page.$eval("#pattern-hint", (h) => h.hidden), true, "the hint goes with a body picked");
      // The cube 10 long along X and 5 between: 15.
      assert.equal(await page.$eval("#pattern-spacing", (b) => b.value), "15");
      await copiesDrawn(page, 2);
      if (shots) await page.screenshot({ path: `${shots}/pattern-1280-preview.png` });
      // A count of 1 makes no pattern: said before the kernel, nothing drawn.
      await page.locator("#pattern-count").fill("1");
      await until(page, () => document.getElementById("pattern-preview-why")?.textContent === "A pattern needs at least 2, the body and one copy.", null, "the count refused in words");
      await copiesDrawn(page, null);
      await page.locator("#pattern-count").fill("3");
      await copiesDrawn(page, 2);
      await page.click("#pattern-ok");
      await closed(page);
      await rebuilt(page);
      await items(page, 2);
      assert.equal(await page.$eval('#timeline [data-item="feature-2"]', (li) => li.dataset.icon), "pattern");
      if (shots) await page.screenshot({ path: `${shots}/pattern-1280-done.png` });
      near(await stl(page, false), 3000, row(3, 15), "a row of 3, 15 apart");
      await press(page, "#undo", false);
      await rebuilt(page);
      near(await stl(page, false), 1000, CUBE, "undone in one step");
      await press(page, "#redo", false);
      await rebuilt(page);
      near(await stl(page, false), 3000, row(3, 15), "redone");
      // Edit feature from its bar item's menu.
      await closePanels(page, false);
      await page.click('#timeline [data-item="feature-2"]', { button: "right" });
      await until(page, () => document.getElementById("row-menu")?.open, null, "Pattern 1's menu");
      assert.equal(await page.$eval("#row-menu-edit", (b) => b.disabled), false, "Edit feature is on");
      await page.click("#row-menu-edit");
      await opened(page);
      assert.equal(await page.textContent("#pattern-title"), "Edit Pattern 1");
      assert.equal(await page.$eval("#pattern-edit-note", (n) => n.hidden), false);
      assert.equal(await page.$eval("#pattern-spacing", (b) => b.value), "15");
      await copiesDrawn(page, 2);
      await page.locator("#pattern-spacing").fill("20");
      await copiesDrawn(page, 2);
      if (shots) await page.screenshot({ path: `${shots}/pattern-1280-edit.png` });
      await page.locator("#pattern-spacing").press("Enter");
      await closed(page);
      await rebuilt(page);
      await items(page, 2);
      near(await stl(page, false), 3000, row(3, 20), "spaced 20");
      await press(page, "#undo", false);
      await rebuilt(page);
      near(await stl(page, false), 3000, row(3, 15), "the edit undone in one step");
    } finally {
      await page.context().close();
    }
  });

  await check("1280 px: a joined Pattern previews its copies unjoined and says so; Edit feature on it draws the cube as it was before the Join (x 0..10, not the joined 0..20) with the copies see-through", async () => {
    const page = await fresh(1280, 800, false, "&pattern");
    const JOINED_NOTE = "The copies are drawn see-through and not joined yet: OK joins them.";
    const why = () => page.textContent("#pattern-preview-why");
    const drawnX = () => page.evaluate(() => (document.getElementById("viewport")?.dataset.drawnBox ?? "").split(" ").map(Number));
    try {
      await openPattern(page, false);
      await at(page, TOP);
      await bodiesSay(page, "Repeating ");
      await copiesDrawn(page, 2);
      assert.equal(await page.$eval("#pattern-preview-why", (w) => w.hidden), true, "no note with Join off");
      await page.locator("#pattern-spacing").fill("5");
      await page.check("#pattern-join");
      await until(page, (w) => document.getElementById("pattern-preview-why")?.textContent === w, JOINED_NOTE, "the join note");
      await copiesDrawn(page, 2);
      await page.click("#pattern-ok");
      await closed(page);
      await rebuilt(page);
      // The cube and copies at 5 and 10 joined: x 0..20, 2,000 mm³.
      near(await stl(page, false), 2000, row(3, 5), "joined into one block");
      const joined = await drawnX();
      assert.ok(Math.abs(joined[3] - 20) < 1e-3, `drawn joined to x 20: ${joined}`);
      await closePanels(page, false);
      await page.click('#timeline [data-item="feature-2"]', { button: "right" });
      await until(page, () => document.getElementById("row-menu")?.open, null, "Pattern 1's menu");
      await page.click("#row-menu-edit");
      await opened(page);
      await copiesDrawn(page, 2);
      assert.equal(await why(), JOINED_NOTE);
      // The block is drawn as the cube the Pattern copies, so the see-through copies aren't hidden inside a block.
      await until(page, () => Number((document.getElementById("viewport")?.dataset.drawnBox ?? "").split(" ")[3]) < 10.001, null, "the cube drawn as it was before the Join");
      if (shots) await page.screenshot({ path: `${shots}/pattern-1280-edit-joined.png` });
      await page.locator("#pattern-count").fill("4");
      await copiesDrawn(page, 3);
      await page.click("#pattern-cancel");
      await closed(page);
      // Cancel: drawn joined again, nothing recorded.
      await until(page, () => Math.abs(Number((document.getElementById("viewport")?.dataset.drawnBox ?? "").split(" ")[3]) - 20) < 1e-3, null, "drawn joined again after Cancel");
      near(await stl(page, false), 2000, row(3, 5), "nothing changed");
    } finally {
      await page.context().close();
    }
  });

  await check("1280 px: copies that touch are warned about calmly before OK, with a spacing or count that clears them; apart says nothing; Join on makes it a quiet note; OK still records", async () => {
    const page = await fresh(1280, 800, false, "&pattern");
    const overlap = (state) => until(page, (w) => document.getElementById("pattern-panel")?.dataset.overlap === w, state, `overlap ${state}`, 20000);
    const words = () => page.$eval("#pattern-overlap", (p) => (p.hidden ? "" : p.textContent));
    try {
      await openPattern(page, false);
      await at(page, TOP);
      await bodiesSay(page, "Repeating ");
      await copiesDrawn(page, 2);
      // 15 apart (the start): 5 mm gaps, nothing said.
      await overlap("clear");
      assert.equal(await words(), "");
      // 10 apart: the 10 mm cubes meet face to face.
      await page.locator("#pattern-spacing").fill("10");
      await overlap("touch");
      assert.equal(await words(), "Each copy touches or overlaps the next one along X. A spacing of 10.1 mm or more keeps them apart.");
      assert.equal(await page.$eval("#pattern-overlap", (p) => p.classList.contains("bad") || p.classList.contains("pattern-overlap-joined")), false, "a calm warning, not a refusal");
      if (shots) await page.screenshot({ path: `${shots}/pattern-1280-overlap-row.png` });
      await page.locator("#pattern-spacing").fill("10.1");
      await overlap("clear");
      // Round Z through (−20, 5, 0): the cube 20..30 out spans 28.07°; 13 round touch, 12 don't (worked in pattern-overlap.test.ts).
      await page.selectOption("#pattern-kind", "circular");
      await page.locator("#pattern-centre-x").fill("-20");
      await page.locator("#pattern-centre-y").fill("5");
      await page.locator("#pattern-count3").fill("13");
      await copiesDrawn(page, 12);
      await overlap("touch");
      assert.equal(await words(), "Each copy touches or overlaps the next one round the axis. A count of 12 or fewer keeps them apart.");
      if (shots) await page.screenshot({ path: `${shots}/pattern-1280-overlap-round.png` });
      await page.check("#pattern-join");
      await until(page, () => document.getElementById("pattern-overlap")?.textContent.endsWith("With Join on, the copies that meet are joined into one body."), null, "the Join note");
      assert.equal(await page.$eval("#pattern-overlap", (p) => p.classList.contains("pattern-overlap-joined")), true, "a quiet note with Join on");
      await page.uncheck("#pattern-join");
      await page.locator("#pattern-count3").fill("12");
      await copiesDrawn(page, 11);
      await overlap("clear");
      assert.equal(await words(), "");
      // A warning never stops OK: 13 round, recorded.
      await page.locator("#pattern-count3").fill("13");
      await copiesDrawn(page, 12);
      await overlap("touch");
      assert.equal(await page.$eval("#pattern-ok", (b) => b.disabled), false);
      await page.click("#pattern-ok");
      await closed(page);
      await rebuilt(page);
      await items(page, 2);
    } finally {
      await page.context().close();
    }
  });

  // Bug-reports #45: a plate 100 × 40 × 5 cut with a peg 4 × 4 × 9 through it and its five copies, 10 apart: 20,000 − 6 × 80.
  for (const [width, height, tap] of [[1280, 800, false], [375, 667, true]])
    await check(`${width} px${tap ? ", taps" : ""}: a plate cut with a peg and all its copies has 6 holes, 8 once Pattern 1's count is 8, with no peg left over`, async () => {
      const page = await fresh(width, height, tap, "&pattern&combine", drilled());
      const plate = [[0, 100], [0, 40], [0, 5]];
      try {
        near(await stl(page, tap), 20_000 - 6 * 80, plate, "6 holes");
        await closePanels(page, tap);
        if (tap) {
          if (!(await page.isVisible('#timeline [data-more="feature-4"]'))) await page.tap('#timeline [data-item="feature-4"]');
          await page.tap('#timeline [data-more="feature-4"]');
        } else await page.click('#timeline [data-item="feature-4"]', { button: "right" });
        await until(page, () => document.getElementById("row-menu")?.open, null, "Pattern 1's menu");
        await press(page, "#row-menu-edit", tap);
        await opened(page);
        await page.locator("#pattern-count").fill("8");
        await until(page, () => !document.getElementById("pattern-ok").disabled, null, "OK on");
        await press(page, tap ? "#float-finish" : "#pattern-ok", tap);
        await closed(page);
        await rebuilt(page);
        if (shots) await page.screenshot({ path: `${shots}/pattern-${width}-holes.png` });
        near(await stl(page, tap), 20_000 - 8 * 80, plate, "8 holes, nothing left over");
      } finally {
        await page.context().close();
      }
    });

  await check("375 px, taps: the cube tapped opens the sheet on the boxes, 4 typed, the bar's Finish Pattern records it: 4,000 mm³ at x 0..55; Cancel from the bar records nothing", async () => {
    const page = await fresh(375, 667, true, "&pattern");
    try {
      await openPattern(page, true);
      const bar = () => page.evaluate(() => {
        const b = document.getElementById("phone-float");
        return b && !b.hidden ? { kind: b.dataset.kind, finish: document.getElementById("float-finish")?.textContent, off: document.getElementById("float-finish")?.disabled, cancel: !!document.getElementById("float-cancel") } : null;
      });
      assert.deepEqual(await bar(), { kind: "pattern", finish: "Finish Pattern", off: true, cancel: true }, "the bar, Finish off with no body");
      assert.equal(await page.$eval("#pattern-hint", (h) => [h.hidden, h.textContent].join()), "false,Pattern: tap the bodies to repeat");
      if (shots) await page.screenshot({ path: `${shots}/pattern-375-empty.png` });
      await at(page, TOP, true);
      await bodiesSay(page, "Repeating ");
      await copiesDrawn(page, 2);
      await page.waitForTimeout(300);
      assert.equal(await page.getAttribute("#properties-toggle", "aria-expanded"), "true", "the sheet opened on the boxes");
      // Alone in the sheet: nothing else of the properties shows under it.
      assert.equal(await page.evaluate(() => [...document.querySelectorAll("#pattern-panel ~ *")].every((e) => getComputedStyle(e).display === "none")), true);
      await page.locator("#pattern-count").tap();
      await page.locator("#pattern-count").fill("4");
      await copiesDrawn(page, 3);
      if (shots) await page.screenshot({ path: `${shots}/pattern-375-picked.png` });
      assert.deepEqual(await bar(), { kind: "pattern", finish: "Finish Pattern", off: false, cancel: true }, "Finish on");
      await page.tap("#float-finish");
      await closed(page);
      await rebuilt(page);
      await items(page, 2);
      assert.equal(await bar(), null, "the bar goes with the tool");
      near(await stl(page, true), 4000, row(4, 15), "a row of 4, 15 apart");
      if (shots) await page.screenshot({ path: `${shots}/pattern-375-done.png` });
      // Again, cancelled from the bar: nothing recorded.
      await openPattern(page, true);
      await page.tap("#float-cancel");
      await closed(page);
      await items(page, 2);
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
