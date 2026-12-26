// Browser check of the hidden Combine tool (step 35f1c, combine-panel.ts,
// combine-flag.ts): without `?combine` Modify ▾ has no Combine, only the
// greyed coming-soon line; with it, Combine opens its panel, a click (or
// tap) on a body fills the target, then the tools, OK records one undo step
// "Combine bodies", and the STL is what the kernel made, worked by hand.
// The design (opened from a file): Box 1 40 × 30 × 20 at the origin, Box 2
// the same moved (20, 15, 10), so they share x 20..40, y 15..30, z 10..20
// = 20 · 15 · 10 = 3,000 mm³, and Box 3 10 × 10 × 10 moved 100 along x,
// touching nothing. Cut Box 2 from Box 1: Box 1 keeps 24,000 − 3,000 =
// 21,000 mm³, Box 2 is used up, Box 3's 1,000 stays, so the STL holds
// 22,000 mm³. Combine 1 edited to Intersect: 3,000 + 1,000 = 4,000 mm³. An
// Intersect of Box 1 with Box 3 is refused with the kernel's words and
// records nothing. The flag stays on for the tab across a reload and goes
// with `?combine=off`. 1280 px with a mouse and 375 px with taps.
// Screenshots go to E2E_SHOTS when set. Run with `npm run e2e` (after
// `npm run build`).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bounds, chosen, launch } from "./browser.mjs";
import { preview } from "vite";
import { closePanels, openPanel } from "./start.mjs";

const server = await preview({ preview: { port: 4271, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4271/";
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
const project = { formatVersion: 2, links: [], materials: [], name: "Combine check", units: { length: "mm" }, workspaces: { design: { nextId: 6, profiles: [], sketches: [], version: 4, timeline: { features } } } };
const ITEMS = features.map((f) => f.id);
// Worked by hand: Box 1 x 0..40, y 0..30, z 0..20; Box 2 x 20..60, y 15..45, z 10..30; Box 3 x 100..110, y 0..10, z 0..10.
const AS_MADE = { volume: 24000 + 24000 + 1000, bounds: [[0, 110], [0, 45], [0, 30]] };
const CUT = { volume: 21000 + 1000, bounds: [[0, 110], [0, 30], [0, 20]] }; // Box 2 used up
const INTERSECTED = { volume: 3000 + 1000, bounds: [[20, 110], [0, 30], [0, 20]] }; // Box 1 now x 20..40, y 15..30, z 10..20
// Where each box's top shows in the top view, clear of the others.
const TOP1 = [5, 5, 20];
const TOP2 = [50, 40, 30];
const TOP3 = [105, 5, 10];

async function fresh(width, height, tap, query) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: tap, isMobile: tap, acceptDownloads: true });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`${url}?test-hooks${query}#design`);
  await page.locator("#start-hint").waitFor();
  await page.setInputFiles("#open-file", { name: "combine.spindle", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(project)) });
  await until(page, (all) => [...document.querySelectorAll("#timeline li[data-item]")].map((li) => li.dataset.item).join() === all.join(), ITEMS, "the file open", 15000);
  await rebuilt(page);
  return page;
}

/** Modify ▾'s items' ids, the menu opened and shut again. */
async function modifyItems(page, tap) {
  await closePanels(page, tap);
  await press(page, "#modify-menu", tap);
  await until(page, () => !document.getElementById("modify-menu-menu").hidden, null, "Modify ▾ opens");
  const ids = await page.$$eval("#modify-menu-menu [id]", (els) => els.map((e) => e.id).filter((id) => id.startsWith("modify-menu-") || id.startsWith("coming-")));
  await page.keyboard.press("Escape");
  return ids;
}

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

try {
  await check("without ?combine there is no Combine: Modify ▾ shows it greyed with its expected window, and the panel never opens", async () => {
    const page = await fresh(1280, 800, false, "");
    try {
      const ids = await modifyItems(page, false);
      assert.ok(!ids.includes("modify-menu-combine"), JSON.stringify(ids));
      assert.ok(ids.includes("coming-combine"), JSON.stringify(ids));
      assert.equal(await page.$eval("#coming-combine", (b) => b.disabled || b.getAttribute("aria-disabled") === "true"), true, "greyed");
      assert.equal(await page.$eval("#combine-panel", (p) => p.hidden), true);
    } finally {
      await page.context().close();
    }
  });

  // #583 item 4: at 375 px the Bodies list rows were 27 px tall, under the app's 44 px touch size (--look-target-touch in theme.css).
  await check("375 px, taps: the Bodies list rows are at least 44 px tall and the Combine tools field says Tap", async () => {
    const page = await fresh(375, 667, true, "&combine");
    try {
      await openPanel(page, "browser", true);
      const rows = await page.$$eval("#browser .tree-row", (rs) => rs.filter((r) => /^Body/.test(r.textContent.trim()) && r.getBoundingClientRect().height > 0).map((r) => ({ text: r.textContent.trim(), h: r.getBoundingClientRect().height })));
      assert.ok(rows.length >= 3, JSON.stringify(rows));
      for (const r of rows) assert.ok(r.h >= 44, `row ${r.text} is ${r.h} px tall, want at least 44`);
      await page.waitForTimeout(800);
      if (shots) await page.screenshot({ path: `${shots}/combine-375-bodies.png` });
      await closePanels(page, true);
      await press(page, "#modify-menu", true);
      await press(page, "#modify-menu-combine", true);
      await opened(page);
      await fields(page, "Tap the body to change | Tap the bodies to use on it", "touch words");
    } finally {
      await page.context().close();
    }
  });

  for (const [width, height, tap] of [[1280, 800, false], [375, 667, true]]) {
    await check(`${width} px${tap ? ", taps" : ""}: Combine cuts Box 2 from Box 1, picked target then tool, as one undo step`, async () => {
      const page = await fresh(width, height, tap, "&combine");
      try {
        near(await stl(page, tap), AS_MADE.volume, AS_MADE.bounds, "as made");
        const ids = await modifyItems(page, tap);
        assert.ok(ids.includes("modify-menu-combine") && !ids.includes("coming-combine"), JSON.stringify(ids));
        await press(page, '[data-view="top"]', tap);
        await settle(page);
        await page.evaluate(() => document.activeElement?.blur());
        await press(page, "#modify-menu", tap);
        await press(page, "#modify-menu-combine", tap);
        await opened(page);
        // Nothing picked: the target field picks, the hint over the view says what to do, OK is off.
        // On a touch screen the words say Tap, as the app's other touch words do (#583 item 4).
        const verb = tap ? "Tap" : "Click";
        await fields(page, `${verb} the body to change | ${verb} the bodies to use on it`, "both fields empty");
        assert.equal(await page.$eval("#combine-target", (b) => b.getAttribute("aria-pressed")), "true");
        assert.equal(await page.$eval("#combine-ok", (b) => b.disabled), true);
        assert.equal(await page.$eval("#combine-hint", (h) => [h.hidden, h.textContent].join()), "false,Combine: click or tap the body to change");
        // #504 (a11y): a screen reader hears the hint change, as it is a live region.
        assert.equal(await page.$eval("#combine-hint", (h) => h.getAttribute("role")), "status", "the hint is a live region");
        if (shots) await page.screenshot({ path: `${shots}/combine-${width}-empty.png` });
        await at(page, TOP1, tap);
        await fields(page, `Body 1 | ${verb} the bodies to use on it`, "Box 1 the target");
        const sheetOpen = () => page.evaluate(() => [document.getElementById("properties-toggle")?.getAttribute("aria-expanded") === "true", (document.getElementById("combine-operation")?.getBoundingClientRect().height ?? 0) > 0]);
        // At phone width the view stays clear while the bodies are picked: the sheet is still shut with only the target.
        if (tap) assert.deepEqual(await sheetOpen(), [false, false], "the sheet waits for a tool");
        assert.equal(await page.$eval("#combine-tools", (b) => b.getAttribute("aria-pressed")), "true", "the tools field picks next");
        await at(page, TOP2, tap);
        await fields(page, "Body 1 | Body 2", "Box 2 a tool");
        // Then it opens by itself on the operation and OK (35f1d: the monkey found them out of reach in the shut sheet).
        if (tap) {
          await page.waitForTimeout(300);
          assert.deepEqual(await sheetOpen(), [true, true], "the sheet opens once a tool is picked");
        }
        assert.equal(await page.$eval("#combine-hint", (h) => h.hidden), true, "the hint goes once both are picked");
        // A third body clicked in and out again: in the tools, then gone.
        await at(page, TOP3, tap);
        await fields(page, "Body 1 | Body 2, Body 3", "Box 3 a second tool");
        await at(page, TOP3, tap);
        await fields(page, "Body 1 | Body 2", "Box 3 taken out");
        await openPanel(page, "properties", tap);
        await page.selectOption("#combine-operation", "cut");
        if (shots) await page.screenshot({ path: `${shots}/combine-${width}-picked.png` });
        if (tap) {
          // One tap never covers most of the view (Ben's phone rule): the open sheet with the panel at most 40% of it.
          const covered = () =>
            Promise.all([page.locator("#properties").boundingBox(), page.locator("#viewport").boundingBox()]).then(([sheet, view]) => Math.max(0, Math.min(sheet.y + sheet.height, view.y + view.height) - Math.max(sheet.y, view.y)) / view.height);
          await page.waitForTimeout(300);
          const c = await covered();
          assert.ok(c <= 0.4, `the sheet covers ${(c * 100).toFixed(0)}% of the view`);
          for (const id of ["combine-target", "combine-tools", "combine-operation", "float-finish", "float-cancel"]) assert.ok(await page.isVisible(`#${id}`), `${id} in reach`);
          // The check can fail: with the panel's phone rule off (the rest of the properties under it), the sheet grows past 40%.
          await page.evaluate(() => document.getElementById("combine-panel").classList.remove("combine-panel"));
          await page.evaluate(() => document.getElementById("properties").style.setProperty("max-height", "60%", "important"));
          await page.waitForTimeout(300);
          const grown = await covered();
          assert.ok(grown > 0.4, `without the rule the sheet covers ${(grown * 100).toFixed(0)}%: the check can fail`);
          await page.evaluate(() => document.getElementById("combine-panel").classList.add("combine-panel"));
          await page.evaluate(() => document.getElementById("properties").style.removeProperty("max-height"));
        }
        await press(page, "#combine-ok", tap);
        await closed(page);
        await rebuilt(page);
        await until(page, () => [...document.querySelectorAll("#timeline li[data-item]")].length === 6, null, "Combine 1 in the timeline");
        near(await stl(page, tap), CUT.volume, CUT.bounds, "Box 2 cut from Box 1");
        // Undo takes the whole Combine back in one step; Redo puts it back.
        await closePanels(page, tap);
        await press(page, "#undo", tap);
        await rebuilt(page);
        near(await stl(page, tap), AS_MADE.volume, AS_MADE.bounds, "undone");
        await press(page, "#redo", tap);
        await rebuilt(page);
        near(await stl(page, tap), CUT.volume, CUT.bounds, "redone");
      } finally {
        await page.context().close();
      }
    });
  }

  // #504: on a phone the sheet shuts by a tap on the view, a drag or a finger orbiting, and then nothing said Combine was open.
  // The bar over the view (phone-float.ts) now holds Finish Combine and Cancel, whatever the sheet does.
  for (const finish of [true, false]) {
    await check(`375 px, taps: with the Combine sheet shut the bar over the view has Finish Combine and Cancel, and ${finish ? "Finish records the Combine" : "Cancel records nothing"}`, async () => {
      const page = await fresh(375, 667, true, "&combine");
      try {
        await press(page, '[data-view="top"]', true);
        await settle(page);
        await press(page, "#modify-menu", true);
        await press(page, "#modify-menu-combine", true);
        await opened(page);
        const bar = () => page.evaluate(() => {
          const b = document.getElementById("phone-float");
          return b && !b.hidden ? { kind: b.dataset.kind, finish: document.getElementById("float-finish")?.textContent, off: document.getElementById("float-finish")?.disabled, cancel: !!document.getElementById("float-cancel") } : null;
        });
        await at(page, TOP1, true);
        await at(page, TOP2, true);
        await fields(page, "Body 1 | Body 2", "Box 2 a tool");
        await page.waitForTimeout(300);
        // The sheet opened by itself on the operation and OK; a tap on the view puts it away (a tap on empty space).
        await closePanels(page, true);
        assert.equal(await page.getAttribute("#properties-toggle", "aria-expanded"), "false", "the sheet is shut");
        assert.deepEqual(await bar(), { kind: "combine", finish: "Finish Combine", off: false, cancel: true }, "the bar says Combine is open and what ends it");
        // It never covers most of the view: one row along the top.
        const [barBox, view] = await Promise.all([page.locator("#phone-float").boundingBox(), page.locator("#viewport").boundingBox()]);
        assert.ok(barBox.height / view.height < 0.2, `the bar covers ${((barBox.height / view.height) * 100).toFixed(0)}% of the view`);
        if (shots) await page.screenshot({ path: `${shots}/combine-375-bar.png` });
        await page.tap(finish ? "#float-finish" : "#float-cancel");
        await closed(page);
        await rebuilt(page);
        assert.equal(await bar(), null, "the bar goes with the tool");
        await until(page, (n) => document.querySelectorAll("#timeline li[data-item]").length === n, finish ? 6 : 5, finish ? "Combine 1 in the timeline" : "no Combine recorded");
      } finally {
        await page.context().close();
      }
    });
  }

  // #586: Combine started again while one is open with its bodies picked (no hint to wait for) and its sheet shut by a tap on the view:
  // the sheet with the operation and OK only opened when the picked state changed, and never did here, so Combine looked closed.
  await check("375 px, taps: Combine pressed again with its bodies already picked and the sheet shut opens the sheet with the operation and OK", async () => {
    const page = await fresh(375, 667, true, "&combine");
    try {
      await press(page, '[data-view="top"]', true);
      await settle(page);
      const start = async () => {
        await press(page, "#modify-menu", true);
        await press(page, "#modify-menu-combine", true);
        await opened(page);
      };
      await start();
      await at(page, TOP1, true);
      await at(page, TOP2, true);
      await fields(page, "Body 1 | Body 2", "Box 2 a tool");
      await page.waitForTimeout(300);
      await closePanels(page, true); // the sheet shut by a tap on the view
      assert.equal(await page.getAttribute("#properties-toggle", "aria-expanded"), "false", "the sheet is shut");
      await start();
      await page.waitForTimeout(600);
      assert.equal(await page.getAttribute("#properties-toggle", "aria-expanded"), "true", "the sheet with the operation and OK is open");
      assert.deepEqual([await page.locator("#float-finish").isVisible(), await page.locator("#combine-ok").isVisible()], [true, false], "one Finish can be reached, the bar's");
    } finally {
      await page.context().close();
    }
  });

  // SL #677 item 5 (the coordinator's calls, 2026-11-12): the Bodies rows say Target and Tool while Combine is open, and
  // after OK one line over the view says what the Combine did and that Undo puts it back, then goes after 8 s.
  for (const [width, height, tap] of [[1280, 800, false], [375, 667, true]]) {
    await check(`${width} px${tap ? ", taps" : ""}: the Bodies rows say Target and Tool, and after OK one line says what the Combine did`, async () => {
      const page = await fresh(width, height, tap, "&combine");
      try {
        await press(page, '[data-view="top"]', tap);
        await settle(page);
        await press(page, "#modify-menu", tap);
        await press(page, "#modify-menu-combine", tap);
        await opened(page);
        await at(page, TOP1, tap);
        await at(page, TOP2, tap);
        await fields(page, "Body 1 | Body 2", "Box 1 the target, Box 2 a tool");
        const tags = () => page.$$eval(".combine-tag", (ts) => ts.map((t) => `${t.previousElementSibling?.dataset.node}:${t.textContent}`));
        assert.deepEqual(await tags(), ["body-1:Target", "body-2:Tool"]);
        if (!tap) {
          // On a wide screen the browser is up: the tag is on screen, on the row's line, past its words.
          const [row, tag] = await Promise.all(['.tree-row[data-node="body-1"]', ".combine-tag-target"].map((sel) => page.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, mid: (r.top + r.bottom) / 2, h: r.height }; })));
          assert.ok(tag.h > 0 && Math.abs(tag.mid - row.mid) < 4 && tag.left >= row.left, `tag beside its row: ${JSON.stringify({ row, tag })}`);
          if (shots) await page.screenshot({ path: `${shots}/combine-${width}-tags.png` });
        }
        await openPanel(page, "properties", tap);
        await press(page, "#combine-ok", tap);
        await closed(page);
        await until(page, () => document.getElementById("combine-done")?.hidden === false, null, "the line after OK");
        assert.equal(await page.textContent("#combine-done"), "Combine 1: Body 2 joined to Body 1 and used up. Undo puts it back as it was.");
        assert.deepEqual(await tags(), [], "the tags go with the panel");
        const done = await page.$eval("#combine-done", (e) => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height, right: r.right }; });
        assert.ok(done.h > 0 && done.right <= width, `the line is on screen: ${JSON.stringify(done)}`);
        if (shots) await page.screenshot({ path: `${shots}/combine-${width}-done.png` });
        await until(page, () => document.getElementById("combine-done")?.hidden === true, null, "the line gone after 8 s", 12000);
      } finally {
        await page.context().close();
      }
    });
  }

  // SL #677 item 5: at 320 px Keep tools wrapped down beside Target body, and Tool bodies beside OK. The sheet keeps its
  // rows at 320, 375 and 393 px: the title, operation and Keep tools first; the two fields side by side; then OK and Cancel.
  for (const width of [320, 375, 393]) {
    await check(`${width} px, taps: the Combine sheet's rows stay in order (title, the two fields, the choices), Finish and Cancel on the bar`, async () => {
      const page = await fresh(width, 667, true, "&combine");
      try {
        await press(page, '[data-view="top"]', true);
        await settle(page);
        await press(page, "#modify-menu", true);
        await press(page, "#modify-menu-combine", true);
        await opened(page);
        await at(page, TOP1, true);
        await at(page, TOP2, true);
        await fields(page, "Body 1 | Body 2", "Box 2 a tool");
        await page.waitForTimeout(400);
        const box = (sel) => page.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right) }; });
        const [keep, target, tools, ok, cancel] = [await box(".combine-panel-keep"), await box("#combine-target"), await box("#combine-tools"), await box("#combine-ok"), await box("#combine-cancel")];
        if (shots) await page.screenshot({ path: `${shots}/combine-${width}-sheet-rows.png` });
        const all = JSON.stringify({ keep, target, tools, ok, cancel });
        assert.ok(keep.top >= Math.max(target.bottom, tools.bottom), `Keep the bodies used under the fields: ${all}`);
        assert.equal(target.top, tools.top, `the two fields side by side: ${all}`);
        assert.ok(target.left < tools.left, `Body to change left of Bodies to use: ${all}`);
        // SL #764 item 8, at every phone width now: the sheet has no OK and Cancel of its own; the bar over the view's
        // Finish and Cancel press them, in sight over the open sheet.
        assert.ok(ok.bottom === ok.top && cancel.bottom === cancel.top, `the sheet's OK and Cancel not drawn: ${all}`);
        for (const id of ["float-finish", "float-cancel"]) {
          const b = await box(`#${id}`);
          const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("button")?.id, [(b.left + b.right) / 2, (b.top + b.bottom) / 2]);
          assert.equal(hit, id, `${id} on top over the open sheet: ${all}`);
        }
        assert.ok(Math.max(cancel.right, tools.right) <= width, `nothing past the right edge: ${all}`);
      } finally {
        await page.context().close();
      }
    });
  }

  // SL #764 item 8 (app-wide hunt 2026-11-14, L1 and the #504 leftover): at 320 × 568 the bar over the view wrapped to
  // two rows, its second (Cancel) under the tool's hint, and the sheet that opens by itself on the second pick covered
  // 51% of the view (37% at 375 px). Ben's phone rule: one tap never covers more than 40% of it.
  for (const [width, height] of [[320, 568], [375, 667], [393, 852]]) {
    await check(`${width} × ${height}, taps: the bar over the view is one row clear of the hint and the view cube, and the sheet that opens by itself covers at most 40% of the view`, async () => {
      const page = await fresh(width, height, true, "&combine");
      try {
        await press(page, '[data-view="top"]', true);
        await settle(page);
        await press(page, "#modify-menu", true);
        await press(page, "#modify-menu-combine", true);
        await opened(page);
        await at(page, TOP1, true);
        await page.waitForTimeout(300);
        const rect = (sel) => page.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, height: r.height }; });
        const [bar, hint, view] = [await rect("#phone-float"), await rect("#combine-hint"), await rect("#viewport")];
        const all = JSON.stringify({ bar, hint, view });
        // One row: the card's 6 px padding and edges round one 44 px button (58 px), never two (108).
        assert.ok(bar.height <= 60, `the bar is one row: ${all}`);
        assert.ok(hint.top >= bar.bottom, `the hint is under the bar, not over its Cancel: ${all}`);
        // The view cube stands in the view's top right corner, 8 px in and 96 px wide (phone-start.mjs): the bar stays left of it.
        assert.ok(bar.right <= view.right - 8 - 96, `the bar left of the view cube: ${all}`);
        for (const id of ["float-finish", "float-cancel"]) {
          const b = await rect(`#${id}`);
          const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("button")?.id, [(b.left + b.right) / 2, (b.top + b.bottom) / 2]);
          assert.equal(hit, id, `${id} takes a tap at its middle: ${all}`);
        }
        // Its accessible name stays whole where the tool's word is hidden.
        assert.equal(await page.$eval("#float-finish", (b) => b.textContent), "Finish Combine");
        await at(page, TOP2, true);
        await fields(page, "Body 1 | Body 2", "Box 2 a tool");
        await page.waitForTimeout(400);
        const covered = () =>
          Promise.all([rect("#properties"), rect("#viewport")]).then(([sheet, v]) => Math.max(0, Math.min(sheet.bottom, v.bottom) - Math.max(sheet.top, v.top)) / v.height);
        assert.equal(await page.getAttribute("#properties-toggle", "aria-expanded"), "true", "the sheet opened by itself");
        const c = await covered();
        if (shots) await page.screenshot({ path: `${shots}/combine-${width}-auto-sheet.png` });
        assert.ok(c <= 0.4, `the sheet covers ${(c * 100).toFixed(0)}% of the view`);
        for (const id of ["combine-target", "combine-tools", "combine-operation"]) assert.ok(await page.isVisible(`#${id}`), `${id} in the sheet`);
        // Finish on the bar ends it as OK does: the Combine is recorded.
        await page.tap("#float-finish");
        await closed(page);
        await rebuilt(page);
        await until(page, () => document.querySelectorAll("#timeline li[data-item]").length === 6, null, "Combine 1 in the timeline");
      } finally {
        await page.context().close();
      }
    });
  }

  // #504: the shell's `#workspace button:hover` outranked the panel's OK, so on hover (and on a phone after a tap, where hover sticks) OK turned dark grey and looked switched off.
  await check("1280 px: OK keeps its colour under the pointer", async () => {
    const page = await fresh(1280, 800, false, "&combine");
    try {
      await page.click('[data-view="top"]');
      await settle(page);
      await at(page, TOP1);
      await page.click("#modify-menu");
      await page.click("#modify-menu-combine");
      await opened(page);
      await at(page, TOP2);
      await fields(page, "Body 1 | Body 2", "Box 2 a tool");
      await page.mouse.move(5, 5);
      const colour = () => page.$eval("#combine-ok", (b) => getComputedStyle(b).backgroundColor);
      const rest = await colour();
      await page.hover("#combine-ok");
      await page.waitForTimeout(250);
      assert.equal(await colour(), rest, "OK's fill under the pointer is its fill at rest");
      await page.keyboard.press("Escape");
    } finally {
      await page.context().close();
    }
  });

  // #504: any touch screen (a 768 × 1024 tablet too) gets finger-sized controls, not only widths up to 700 px.
  await check("768 px touch tablet: the Combine panel's controls are finger-sized", async () => {
    const page = await fresh(768, 1024, true, "&combine");
    try {
      await press(page, "#modify-menu", true);
      await press(page, "#modify-menu-combine", true);
      await opened(page);
      const sizes = await page.evaluate(() => Object.fromEntries(["combine-ok", "combine-cancel", "combine-operation", "combine-keep"].map((id) => { const r = document.getElementById(id).getBoundingClientRect(); return [id, [Math.round(r.width), Math.round(r.height)]]; })));
      for (const id of ["combine-ok", "combine-cancel", "combine-operation"]) assert.ok(sizes[id][1] >= 44, `${id} is ${sizes[id][1]} px tall: ${JSON.stringify(sizes)}`);
      assert.ok(sizes["combine-keep"][0] >= 22 && sizes["combine-keep"][1] >= 22, `Keep tools box ${sizes["combine-keep"]}`);
    } finally {
      await page.context().close();
    }
  });

  await check("1280 px: Combine 1 edited to Intersect, Escape leaves without a change, an Intersect of bodies apart is refused, and the flag stays for the tab", async () => {
    const page = await fresh(1280, 800, false, "&combine");
    try {
      await page.click('[data-view="top"]');
      await settle(page);
      await page.evaluate(() => document.activeElement?.blur());
      // Box 1 selected first: Combine opens with it as the target.
      await at(page, TOP1);
      await page.click("#modify-menu");
      await page.click("#modify-menu-combine");
      await opened(page);
      await fields(page, "Body 1 | Click the bodies to use on it", "the selection the target");
      await at(page, TOP2);
      await page.selectOption("#combine-operation", "cut");
      await page.click("#combine-ok");
      await closed(page);
      await rebuilt(page);
      // Edited from its timeline item: its bodies shown and off, Intersect chosen, OK.
      await page.click('#timeline [data-item="feature-6"]', { button: "right" });
      await until(page, () => document.getElementById("row-menu").open, null, "Combine 1's menu");
      await page.click("#row-menu-edit");
      await opened(page);
      assert.equal(await page.textContent("#combine-title"), "Edit Combine 1");
      // The Cut used Box 2 up, so the Bodies list has no Body 2: the tool is named by its item (SL #677 item 5).
      await fields(page, "Body 1 | Box 2", "the edit shows its bodies");
      assert.equal(await page.$eval("#combine-tools", (b) => b.disabled), true);
      assert.equal(await page.$eval("#combine-operation", (s) => s.value), "cut");
      // Escape: nothing changes.
      await page.keyboard.press("Escape");
      await closed(page);
      near(await stl(page, false), CUT.volume, CUT.bounds, "Escape changed nothing");
      await page.click('#timeline [data-item="feature-6"]', { button: "right" });
      await until(page, () => document.getElementById("row-menu").open, null, "Combine 1's menu again");
      await page.click("#row-menu-edit");
      await opened(page);
      await page.selectOption("#combine-operation", "intersect");
      if (shots) await page.screenshot({ path: `${shots}/combine-1280-edit.png` });
      await page.click("#combine-ok");
      await closed(page);
      await rebuilt(page);
      near(await stl(page, false), INTERSECTED.volume, INTERSECTED.bounds, "edited to Intersect");
      // Undo the edit and the Combine: back as made. Then Box 1 intersected with Box 3, 60 mm away: refused, nothing recorded.
      await page.click("#undo");
      await rebuilt(page);
      await page.click("#undo");
      await rebuilt(page);
      near(await stl(page, false), AS_MADE.volume, AS_MADE.bounds, "both undone");
      await page.click('[data-view="top"]');
      await settle(page);
      await page.evaluate(() => document.activeElement?.blur());
      await page.click("#modify-menu");
      await page.click("#modify-menu-combine");
      await opened(page);
      await at(page, TOP1);
      await at(page, TOP3);
      await fields(page, "Body 1 | Body 3", "Box 1 and Box 3");
      await page.selectOption("#combine-operation", "intersect");
      await page.click("#combine-ok");
      await until(page, () => !document.getElementById("combine-error").hidden, null, "the refusal");
      const said = await page.textContent("#combine-error");
      // A new Combine is said as "This Intersect" (no item yet to name: robot arm join, 2026-12-11).
      assert.match(said, /^This Intersect can't be made: /, said);
      assert.equal(await page.$eval("#combine-panel", (p) => p.hidden), false, "the panel stays open");
      assert.equal(await page.$$eval("#timeline li[data-item]", (l) => l.length), 5, "nothing recorded");
      if (shots) await page.screenshot({ path: `${shots}/combine-1280-refused.png` });
      await page.click("#combine-cancel");
      await closed(page);
      // Reloaded without ?combine: still on in this tab. With ?combine=off: gone, and still gone on the next load.
      // Stored first: a load while a change still waits puts it back from the unsaved-change journal and the start
      // card stays hidden (start.mjs reloadEmpty; merge queue run 41990536637).
      await page.waitForFunction(() => document.querySelector("#save-status")?.dataset.state === "saved");
      await page.goto(`${url}?test-hooks#design`);
      await page.locator("#start-hint").waitFor();
      assert.ok((await modifyItems(page, false)).includes("modify-menu-combine"), "kept for the tab");
      await page.goto(`${url}?test-hooks&combine=off#design`);
      await page.locator("#start-hint").waitFor();
      assert.ok(!(await modifyItems(page, false)).includes("modify-menu-combine"), "off");
      await page.goto(`${url}?test-hooks#design`);
      await page.locator("#start-hint").waitFor();
      assert.ok(!(await modifyItems(page, false)).includes("modify-menu-combine"), "still off");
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
