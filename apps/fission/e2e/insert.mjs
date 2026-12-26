// Browser checks of the empty start and Insert ▾ (U0c, U0d, the owner's
// ask): a new project opens empty with the hint, whose buttons do what
// they say and whose ✕ closes it for the page; Insert ▾ adds each preset
// as a whole new body (never changing one already there), one undo step
// each, its sizes shown in the panel; Community is off and says why; the
// menu works by keyboard, closes on Escape and a press outside, and stays
// on the screen at 375 px; the part's shape changes with the properties'
// Shape choice. Each at 1280 px with the mouse and 375 px with taps, with
// deliberate breaks that fail. Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bounds, launch } from "./browser.mjs";
import { preview } from "vite";
import { closePanels, insertPreset, openPanel, switchTo } from "./start.mjs";
import { pinProperties } from "./properties.mjs";

const server = await preview({ preview: { port: 4236, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4236/";
const browser = await launch();
const errors = [];

const until = (page, fn, arg, what) => page.waitForFunction(fn, arg, { timeout: 10000 }).catch(async () => assert.fail(`${what}: timed out`));
const press = (page, sel, tap) => (tap ? page.tap(sel) : page.click(sel));
const undoTitle = (page) => page.getAttribute("#undo", "title");
const bodies = (page) => page.$$eval('#browser .tree-row[data-node^="body-"]', (rows) => rows.map((r) => r.textContent));
/** Whether a box is whole on a screen `width` wide. */
const fits = (box, width) => box.x >= 0 && box.x + box.width <= width;
const items = (page) => page.$$eval("#timeline [data-item]", (els) => els.map((e) => e.dataset.item));

async function fresh(width, touch) {
  const context = await browser.newContext({ viewport: { width, height: width > 640 ? 800 : 667 }, hasTouch: touch, isMobile: touch });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto(url + "#design");
  await page.waitForSelector("#start-hint", { state: "visible" });
  return page;
}

const shots = process.env.E2E_SHOTS;
/** The toolbar's STL: its triangles' corners, in mm. */
async function stlCorners(page, tap) {
  const [dl] = await Promise.all([page.waitForEvent("download"), tap ? page.tap("#toolbar [data-op=export_stl]") : page.click("#toolbar [data-op=export_stl]")]);
  const bytes = readFileSync(await dl.path());
  const out = [];
  for (let t = 0; t < bytes.readUInt32LE(80); t++) for (let k = 0; k < 3; k++) out.push([0, 1, 2].map((i) => bytes.readFloatLE(84 + 50 * t + 12 + 12 * k + 4 * i)));
  return out;
}
const near = (got, want, what) => got.flat().forEach((x, i) => assert.ok(Math.abs(x - want.flat()[i]) <= 1e-4, `${what}: ${JSON.stringify(got)}, want ${JSON.stringify(want)}`));

/** An inserted preset starts in Move (Ben, 2026-11-04): Cancel leaves it, as a person does before changing its sizes (a phone's sheet shows Move alone). */
async function cancelMove(page, tap) {
  await until(page, () => document.getElementById("move-panel")?.hidden === false, null, "Move open on the new body");
  await openPanel(page, "properties", tap);
  await press(page, "#move-cancel", tap);
  await until(page, () => document.getElementById("move-panel")?.hidden === true, null, "Move cancelled");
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
  for (const [width, tap] of [[1280, false], [375, true]]) {
    const at = `${width} px${tap ? ", taps" : ""}`;

    await check(`${at}: a new project opens empty with the hint; Insert a preset opens Insert ▾; ✕ closes the hint for the page`, async () => {
      const page = await fresh(width, tap);
      try {
        // Empty: no body, nothing in the timeline, Undo has nothing.
        assert.deepEqual(await items(page), []);
        assert.deepEqual(await bodies(page), []);
        assert.equal(await page.$eval("#viewport", (el) => el.dataset.shape), "none");
        assert.equal(await undoTitle(page), "Nothing to undo");
        assert.equal(await page.textContent("#start-hint-words"), "Start your design");
        assert.deepEqual(await page.$$eval("#start-hint .start-hint-actions button", (bs) => bs.map((b) => b.textContent)), ["Create sketch", "Insert a preset", "Open a project"]);
        // The card is on the screen, whole.
        const card = await page.locator("#start-hint").boundingBox();
        assert.ok(fits(card, width), `the hint fits: ${JSON.stringify(card)}`);
        // Insert a preset opens the menu, its first item focused (keyboard-ready).
        await press(page, "#start-hint-insert", tap);
        await until(page, () => !document.getElementById("insert-menu").hidden, null, "the menu open");
        assert.equal(await page.evaluate(() => document.activeElement?.id), "insert-box");
        const menu = await page.locator("#insert-menu").boundingBox();
        assert.ok(fits(menu, width), `the menu fits the screen: ${JSON.stringify(menu)}`);
        await page.keyboard.press("Escape");
        await until(page, () => document.getElementById("insert-menu").hidden, null, "Escape closes it");
        // Create sketch from the hint starts a sketch, and the hint gets out of the way; Escape out of it brings it back.
        await press(page, "#start-hint-sketch", tap);
        await until(page, () => document.getElementById("start-hint").hidden, null, "the hint hidden while a sketch is started");
        await openPanel(page, "properties", tap); // phone: the plane choice is in the Properties sheet, closed until its toggle (U5)
        assert.equal(await page.isVisible("#sketch-plane-XY"), true, "the plane choice is showing");
        await page.keyboard.press("Escape");
        await until(page, () => !document.getElementById("start-hint").hidden, null, "the hint back once the sketch is left");
        // ✕ closes it; it stays closed through Undo, Start fresh and switching, until the page loads again.
        await press(page, "#start-hint-close", tap);
        assert.equal(await page.isVisible("#start-hint"), false);
        await switchTo(page, "image", tap);
        await switchTo(page, "design", tap);
        await until(page, () => document.querySelector("#start-hint") !== null, null, "Design back");
        assert.equal(await page.isVisible("#start-hint"), false, "still closed after switching");
        await page.reload();
        await page.waitForSelector("#start-hint", { state: "visible" });
      } finally {
        await page.context().close();
      }
    });

    await check(`${at}: Insert ▾ adds each preset as a new body, never changing one there, one undo step each; the panel shows its sizes; Community is off`, async () => {
      const page = await fresh(width, tap);
      try {
        await press(page, "#insert", tap);
        // Presets in the command's order, then Community, off and saying why.
        assert.deepEqual(await page.$$eval("#insert-menu .menu-button-heading", (hs) => hs.map((h) => h.textContent)), ["Presets", "Example models", "From Community"]);
        assert.deepEqual(await page.$$eval("#insert-menu [role=menuitem]", (bs) => bs.map((b) => b.textContent)), ["Box", "Cylinder", "Sphere", "L-bracket", "Plate", "Slot", "Star", "Robot arm", "Gingerbread house", "Starship", "Racing drone frame", "Community models"]);
        assert.equal(await page.getAttribute("#insert-community", "aria-disabled"), "true");
        assert.match(await page.getAttribute("#insert-community", "title"), /Community isn't built yet/);
        // Forced: Playwright waits for an aria-disabled item to be enabled; a person can still press it.
        await (tap ? page.tap("#insert-community", { force: true }) : page.click("#insert-community", { force: true }));
        assert.equal(await page.isVisible("#insert-menu"), true, "an off item does nothing and leaves the menu open");
        await press(page, "#insert-box", tap);
        // 40 × 30 × 20 = 24,000 mm³.
        await until(page, () => document.querySelector("#volume")?.textContent === "24,000 mm³", null, "the box");
        assert.equal(await page.isVisible("#insert-menu"), false, "a choice closes the menu");
        assert.equal(await page.isVisible("#start-hint"), false, "no hint once there is a body");
        assert.equal(await undoTitle(page), "Undo Insert Box (Ctrl+Z)");
        await cancelMove(page, tap);
        // The panel shows the new body's sizes (opened for them on a wide screen; on a phone its sheet opens with its toggle, U5).
        await openPanel(page, "properties", tap);
        assert.equal(await page.isVisible("#width"), true);
        assert.deepEqual([await page.inputValue("#width"), await page.inputValue("#depth"), await page.inputValue("#height")], ["40", "30", "20"]);
        assert.equal(await page.inputValue("#shape"), "box");
        // A cylinder: a second body (⌀40 × 20: π · 20² · 20 ≈ 25,133 mm³), the box untouched.
        await insertPreset(page, "cylinder", tap, true);
        await until(page, () => document.querySelectorAll("#timeline [data-item]").length === 2, null, "two items");
        assert.deepEqual(await items(page), ["feature-1", "feature-2"]);
        // Each named for its shape (U0e), its name over its description the row's tooltip: the box as it was.
        const named = (id) => page.$eval(`#browser .tree-row[data-node=${id}]`, (r) => [r.textContent, r.title]);
        assert.deepEqual(await named("feature-1"), ["Box 1", "Box 1\nBox: 40 × 30 × 20 mm"], "the box is as it was");
        assert.deepEqual(await named("feature-2"), ["Cylinder 1", "Cylinder 1\nCylinder: ⌀40 × 20 mm"]);
        assert.equal(await undoTitle(page), "Undo Insert Cylinder (Ctrl+Z)");
        await cancelMove(page, tap);
        assert.equal(await page.inputValue("#shape"), "cylinder", "the panel edits the new body");
        // One Undo takes only the cylinder away (a phone's Properties sheet is closed first: it would cover Undo, docked in the view).
        await closePanels(page, tap);
        await press(page, "#undo", tap);
        await until(page, () => document.querySelectorAll("#timeline [data-item]").length === 1, null, "the cylinder undone");
        assert.equal(await undoTitle(page), "Undo Insert Box (Ctrl+Z)");
        await closePanels(page, tap);
        await press(page, "#undo", tap);
        await until(page, () => document.querySelectorAll("#timeline [data-item]").length === 0, null, "empty again");
        await until(page, () => !document.getElementById("start-hint").hidden, null, "the hint back for the empty design");
      } finally {
        await page.context().close();
      }
    });

    await check(`${at}: a sphere inserted rests on the floor; made bigger, it grows about its centre and goes below (Ben, 2026-10-28)`, async () => {
      const page = await fresh(width, tap);
      try {
        await insertPreset(page, "sphere", tap, true);
        // ⌀40: radius 20, lifted by it, so z 0..40 (its poles are mesh corners; the STL rounds to float: 1e-4 mm),
        // still centred over the origin in x and y (the mesh's sides fall a chord short of ±20, the same each way).
        await until(page, () => document.querySelectorAll("#timeline [data-item]").length === 1, null, "the sphere");
        const floor = (b, z, what) => {
          near([b[2]], [z], what);
          for (const i of [0, 1]) assert.ok(Math.abs(b[i][0] + b[i][1]) <= 1e-4, `${what}: centred in ${"xy"[i]}: ${JSON.stringify(b)}`);
        };
        floor(bounds(await stlCorners(page, tap)), [0, 40], "the sphere on the floor");
        if (shots) await page.screenshot({ path: `${shots}/sphere-on-floor-${width}.png` });
        // ⌀60 typed: the centre stays 20 up, radius 30, so z −10..50, never snapped back up.
        await cancelMove(page, tap);
        await openPanel(page, "properties", tap);
        await page.fill("#width", "60");
        await until(page, () => document.querySelector("#undo").title.startsWith("Undo Change"), null, "the size changed");
        await closePanels(page, tap);
        floor(bounds(await stlCorners(page, tap)), [-10, 50], "the bigger sphere, 10 below the floor");
      } finally {
        await page.context().close();
      }
    });

    await check(`${at}: a preset inserted starts in Move with only it picked (Ben, 2026-11-04): typed 100 in X and OK, only it moves; Cancel leaves it where it was`, async () => {
      const page = await fresh(width, tap);
      try {
        const moveOpen = (what) => until(page, () => document.getElementById("move-panel")?.hidden === false, null, what);
        const moveShut = (what) => until(page, () => document.getElementById("move-panel")?.hidden === true, null, what);
        await insertPreset(page, "box", tap, true);
        await until(page, () => document.querySelector("#volume")?.textContent === "24,000 mm³", null, "the box");
        await moveOpen("Move opens on the box");
        assert.equal(await page.textContent("#move-bodies"), "Body: Box 1");
        assert.equal(await page.evaluate(() => document.body.dataset.selection), "body:feature-1", "only the box picked");
        if (shots) await page.screenshot({ path: `${shots}/insert-starts-move-${width}.png` });
        // Cancel: nothing recorded, the box where Insert put it.
        await page.evaluate(() => document.activeElement?.blur());
        await openPanel(page, "properties", tap);
        await press(page, "#move-cancel", tap);
        await moveShut("Cancel closes Move");
        assert.equal(await page.evaluate(() => document.body.dataset.selection ?? ""), "", "the box let go again, as Insert left it before");
        // A phone's toolbar, swiped along to press Insert, is back at its start, with Create sketch in sight.
        assert.equal(await page.evaluate(() => document.getElementById("toolbar").scrollLeft), 0, "the toolbar back at its start");
        const sketch = await page.locator("#create-sketch").boundingBox();
        assert.ok(sketch.x >= 0 && sketch.x + sketch.width <= width, `Create sketch in sight: ${JSON.stringify(sketch)}`);
        assert.deepEqual(await items(page), ["feature-1"]);
        assert.equal(await undoTitle(page), "Undo Insert Box (Ctrl+Z)");
        await closePanels(page, tap);
        const box = bounds(await stlCorners(page, tap));
        // A cylinder: Move opens again on it alone, never the box.
        await insertPreset(page, "cylinder", tap, true);
        await until(page, () => document.querySelectorAll("#timeline [data-item]").length === 2, null, "the cylinder");
        await moveOpen("Move opens on the cylinder");
        assert.equal(await page.textContent("#move-bodies"), "Body: Cylinder 1");
        assert.equal(await page.evaluate(() => document.body.dataset.selection), "body:feature-2", "only the cylinder picked");
        await openPanel(page, "properties", tap);
        await page.fill("#move-x", "100");
        await press(page, "#move-ok", tap);
        await moveShut("OK closes Move");
        await until(page, () => document.querySelectorAll("#timeline [data-item]").length === 3, null, "Move 1 recorded");
        assert.equal(await page.getAttribute('#timeline [data-item="feature-3"]', "title"), "3. Move 1\nMove Cylinder 1 by (100, 0, 0) mm");
        await closePanels(page, tap);
        // Worked by hand: the box sits at x 0..40 (Insert puts its corner on the origin); the cylinder, ⌀40 centred on the
        // origin, spans x −20..20, so moved 100 in x it spans 80..120. The box untouched, the part runs x 0..120; with the
        // cylinder still where Insert put it the part would run −20..40, and with the box moved too 100..140.
        near([box[0]], [[0, 40]], "the box where Insert put it");
        near([bounds(await stlCorners(page, tap))[0]], [[0, 120]], "only the cylinder moved 100 in x");
      } finally {
        await page.context().close();
      }
    });

    await check(`${at}: a second shape starts beside the first with 10 mm between; a third inserted at once leaves it there`, async () => {
      const page = await fresh(width, tap);
      try {
        const starts = (item, x) => until(page, ([name, want]) => document.getElementById("move-panel")?.hidden === false && document.getElementById("move-bodies").textContent === `Body: ${name}` && document.getElementById("move-x").value === want, [item, x], `${item} starts at X ${x}`);
        await insertPreset(page, "box", tap, true);
        await starts("Box 1", "0"); // the first stays at the origin, x 0..40
        // By hand: the cylinder is ⌀40 round the origin, so 40 + 10 + 20 = 70 puts its near side at 50: x 50..90.
        await insertPreset(page, "cylinder", tap, true);
        await starts("Cylinder 1", "70");
        if (shots) await page.screenshot({ path: `${shots}/insert-beside-${width}.png` });
        // The sphere, ⌀40 too: 90 + 10 + 20 = 120, so x 100..140; the cylinder kept where it was shown, as its own step.
        await insertPreset(page, "sphere", tap, true);
        await starts("Sphere 1", "120");
        assert.deepEqual(await page.$$eval("#timeline [data-item]", (l) => l.map((e) => e.title.split("\n")[0])), ["1. Box 1", "2. Cylinder 1", "3. Move 1", "4. Sphere 1"]);
        await openPanel(page, "properties", tap);
        await press(page, tap ? "#float-finish" : "#move-ok", tap);
        await until(page, () => document.querySelectorAll("#timeline [data-item]").length === 5, null, "Move 2 recorded");
        await closePanels(page, tap);
        near([bounds(await stlCorners(page, tap))[0]], [[0, 140]], "all three side by side");
      } finally {
        await page.context().close();
      }
    });

    await check(`${at}: the Shape choice changes the part in place (the toolbar's shape buttons until U0d)`, async () => {
      const page = await fresh(width, tap);
      try {
        await insertPreset(page, "box", tap, true);
        await until(page, () => document.querySelector("#volume")?.textContent === "24,000 mm³", null, "the box");
        await cancelMove(page, tap);
        await pinProperties(page);
        await openPanel(page, "properties", tap); // phone: the sheet opens with its toggle (U5)
        await page.selectOption("#shape", "sphere");
        // A sphere of diameter 40: 4/3 · π · 20³ ≈ 33,510 mm³; still one item, feature-1.
        await until(page, () => document.querySelector("#viewport").dataset.shape === "sphere", null, "a sphere");
        assert.deepEqual(await items(page), ["feature-1"], "changed in place, not added");
        assert.equal(await undoTitle(page), "Undo Change shape to Sphere (Ctrl+Z)");
        assert.equal(await page.isVisible("#depth"), false, "a sphere has no depth");
      } finally {
        await page.context().close();
      }
    });
  }

  await check("the menu by keyboard: ArrowDown opens it on Box, End goes to the last example past the off Community item, Enter on Star inserts it; a press outside closes it", async () => {
    const page = await fresh(1280, false);
    try {
      await page.focus("#insert");
      await page.keyboard.press("ArrowDown");
      assert.equal(await page.evaluate(() => document.activeElement?.id), "insert-box");
      await page.keyboard.press("End");
      assert.equal(await page.evaluate(() => document.activeElement?.id), "insert-example-drone", "the off item is skipped");
      await page.keyboard.press("ArrowDown");
      assert.equal(await page.evaluate(() => document.activeElement?.id), "insert-box", "and the list wraps");
      await page.keyboard.press("ArrowUp");
      assert.equal(await page.evaluate(() => document.activeElement?.id), "insert-example-drone", "and wraps back up");
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("ArrowUp");
      assert.equal(await page.evaluate(() => document.activeElement?.id), "insert-star", "up past the four examples to Star");
      await page.keyboard.press("Enter");
      await until(page, () => document.querySelector("#viewport").dataset.shape === "star", null, "a star inserted");
      assert.equal(await undoTitle(page), "Undo Insert Star (Ctrl+Z)");
      await page.click("#insert");
      assert.equal(await page.isVisible("#insert-menu"), true);
      // A press in the view below the menu: worked out from where the menu is, since its place moves as the toolbar grows.
      const menu = await page.locator("#insert-menu").boundingBox();
      const outside = { x: menu.x + menu.width / 2, y: menu.y + menu.height + 120 };
      assert.equal(await page.evaluate(({ x, y }) => document.getElementById("insert-menu").contains(document.elementFromPoint(x, y)), outside), false, "the press is outside the menu");
      await page.mouse.click(outside.x, outside.y);
      assert.equal(await page.isVisible("#insert-menu"), false, "a press outside closes it");
      // Escape in the menu never also clears the selection (its keys are its own): Move on the new star left first.
      await cancelMove(page, false);
      await page.click('#browser .tree-row[data-node^="body-"]');
      await until(page, () => document.querySelector("#selection-list li") !== null, null, "the body selected");
      await page.focus("#insert");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Escape");
      assert.equal(await page.evaluate(() => document.activeElement?.id), "insert", "the focus is back on the button");
      assert.ok(await page.$("#selection-list li"), "the selection is still there");
    } finally {
      await page.context().close();
    }
  });

  await check("deliberate breaks fail: a hint shown on a design with a body, and a menu pushed off a phone's screen", async () => {
    const page = await fresh(375, true);
    try {
      await insertPreset(page, "box", true);
      await until(page, () => document.querySelector("#volume")?.textContent === "24,000 mm³", null, "the box");
      assert.equal(await page.isVisible("#start-hint"), false);
      // The hint forced on: the check that it is hidden with a body sees it.
      await page.evaluate(() => (document.getElementById("start-hint").hidden = false));
      assert.equal(await page.isVisible("#start-hint"), true, "a hint on a design with a body is caught");
      // The menu moved 300 px right on a 375 px screen: the fit check fails on it.
      await page.tap("#insert");
      // (The phone's sheet rules pin left and right with !important, U5: the break overrides them the same way, and keeps the sheet's width.)
      await page.evaluate(() => { const m = document.getElementById("insert-menu"); m.style.setProperty("left", "300px", "important"); m.style.setProperty("width", "375px", "important"); });
      assert.equal(fits(await page.locator("#insert-menu").boundingBox(), 375), false, "a menu off the screen is caught");
    } finally {
      await page.context().close();
    }
  });

  await check("no errors in the console", () => assert.deepEqual(errors, []));
} finally {
  await browser.close();
  server.httpServer.close();
}
if (failed) {
  console.log(`${failed} insert check(s) failed`);
  process.exit(1);
}
