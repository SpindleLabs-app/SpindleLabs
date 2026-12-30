// Browser checks of the app bar's left and right ends (U0f2a, the owner's
// Fusion-like top bar): File ▾ first after the name, then DESIGN ▾ in
// place of the ten workspace tabs (U0f2b), naming the page on screen and
// listing the ten, by mouse, keyboard and taps; listing New, Open…,
// Save and Export STL with their icons, each off and saying why when it
// would do nothing (an empty design, a workspace with nothing to clear or
// export, a sketch being edited); New asks and clears as one undo step;
// Open… opens the file picker; Save and Export STL download the same files
// as the Save icon and the toolbar's STL; Save, Undo and Redo are icons,
// drawn on the 24 grid, their words their names; AI, Guide and Settings
// small at the right. At 1280 px with the mouse and the keyboard, one 44 px
// row; at 375 px with taps, File ▾ on the bar with 44 px items, Save in
// File ▾, Undo and Redo docked, the right end behind Menu, nothing wider
// than the screen. Deliberate breaks fail. Run with `npm run e2e` (after
// `npm run build`). `E2E_SHOTS=<dir>` saves screenshots.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { projectText } from "./saved-project.mjs";
import { launch } from "./browser.mjs";
import { checkFrame } from "./dialog-frame.mjs";
import { preview } from "vite";
import { chooseFile, closePanels, fileItem, insertPreset, openPanel, switchTo, pickPlane } from "./start.mjs";

const server = await preview({ preview: { port: 4241, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4241/";
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;

const until = (page, fn, arg, what) => page.waitForFunction(fn, arg, { timeout: 10000 }).catch(async () => assert.fail(`${what}: timed out`));
const press = (page, sel, tap) => (tap ? page.tap(sel) : page.click(sel));
const rect = (page, sel) => page.$eval(sel, (el) => el.getBoundingClientRect().toJSON());

async function fresh(width, touch, query = "") {
  const context = await browser.newContext({ viewport: { width, height: width > 640 ? 800 : 667 }, hasTouch: touch, isMobile: touch, acceptDownloads: true });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  await page.addInitScript(() => localStorage.removeItem("fission.properties-pinned"));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto(url + query + "#design");
  await page.waitForSelector("#start-hint", { state: "visible" });
  await page.waitForFunction(() => document.querySelector("#save-status")?.dataset.state === "saved");
  return page;
}

// The words File ▾'s entries say when off (start-fresh.ts, actions.ts, @fission/ui file-menu.ts).
const ALREADY = "New: nothing to clear, the design is already empty.";
const SKETCHING = "New: finish or cancel the sketch first.";
const NO_BODY = "There is no body to download: nothing in the timeline builds.";
const NEW_ON = "New: clear the whole design and start again from an empty one. It asks first, and Undo brings it back until the page is reloaded or closed.";

/**
 * What is wrong with the bar's icon buttons (Save, Undo, Redo, and File ▾'s
 * items while it is open), in words, read in the page: each shown one has
 * an icon that is drawn (a path inside the 2-22 part of the 24 grid, at
 * least 16 px on screen), a name (its words, or its aria-label), and, for
 * Save, its words out of sight. Empty when all is well.
 */
// Measured once the menu's opening slide has finished: mid-slide a 16 px icon reads 15.999996 px.
const barProblems = async (page) => {
  // A press sinks its button a little until the browser lets go of it, some time after a tap: judged at rest.
  await page.waitForFunction(() => document.querySelector("#topbar button:active") === null, null, { timeout: 5000 });
  return page.evaluate(async () => {
    await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})));
    const out = [];
    const sels = ["#save", "#undo", "#redo", "#file-menu-menu [role=menuitem]", "#assistant-toggle", "#guide-open", "#settings-open"];
    for (const b of document.querySelectorAll(sels.join(","))) {
      if (!b.checkVisibility()) continue;
      const who = b.id;
      const svg = b.querySelector("svg.icon");
      if (!svg) {
        out.push(`${who}: no icon`);
        continue;
      }
      const boxes = [...svg.querySelectorAll("path")].map((p) => p.getBBox());
      // In the wide side bar an entry is its words alone: then the words must be there to read.
      if (!svg.checkVisibility() && b.closest("#topbar-actions")) {
        const w = b.querySelector(".tool-word").getBoundingClientRect();
        if (w.width < 10 || parseFloat(getComputedStyle(b).fontSize) < 13) out.push(`${who}: neither an icon nor words to read`);
        continue;
      }
      if (boxes.length === 0) out.push(`${who}: an icon with nothing drawn`);
      const [x0, y0] = [Math.min(...boxes.map((r) => r.x)), Math.min(...boxes.map((r) => r.y))];
      const [x1, y1] = [Math.max(...boxes.map((r) => r.x + r.width)), Math.max(...boxes.map((r) => r.y + r.height))];
      if (!(x0 >= 2 - 1e-6 && y0 >= 2 - 1e-6 && x1 <= 22 + 1e-6 && y1 <= 22 + 1e-6)) out.push(`${who}: icon marks at ${x0},${y0} to ${x1},${y1}, off the 2-22 grid`);
      const r = svg.getBoundingClientRect();
      if (r.width < 16 || r.height < 16) out.push(`${who}: icon ${r.width} × ${r.height} px`);
      const name = (b.getAttribute("aria-label") ?? b.textContent).trim();
      if (!name) out.push(`${who}: no name`);
      if (who === "save") {
        const w = b.querySelector(".tool-word").getBoundingClientRect();
        if (b.textContent.trim() !== "Save") out.push(`save: named "${b.textContent.trim()}"`);
        if (w.width > 1) out.push(`save: its words show (${w.width} px wide)`);
      }
    }
    return out;
  });
};

/** The bar's things left to right, as ids, those on screen only. */
const barOrder = (page) =>
  page.evaluate(() =>
    ["#topbar h1", "#file-menu", "#save", "#undo", "#redo", "#workspace-menu", "#save-status", "#assistant-toggle", "#guide-open", "#settings-open"]
      .map((s) => [s, document.querySelector(s)])
      .filter(([, el]) => el.closest("#topbar") && el.checkVisibility() && el.getBoundingClientRect().width > 0)
      .sort((a, b) => a[1].getBoundingClientRect().left - b[1].getBoundingClientRect().left)
      .map(([s]) => s),
  );

/** File ▾'s rows as [id, icon, off] while it is open. */
const menuRows = (page) => page.$$eval("#file-menu-menu [role=menuitem]", (bs) => bs.map((b) => [b.id, b.querySelector("svg.icon")?.dataset.icon ?? null, b.getAttribute("aria-disabled") === "true"]));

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
  await check("1280 px: one 54 px row: the app's mark, File ▾, Save, Undo, Redo, then the status at the right; the labs, Assistant, Guide and Settings down the left; icons on the grid", async () => {
    const page = await fresh(1280, false);
    try {
      assert.deepEqual(await barOrder(page), ["#topbar h1", "#file-menu", "#save", "#undo", "#redo", "#save-status"]);
      assert.equal((await rect(page, "#topbar")).height, 54, "one row");
      // The rest runs down the left side, top to bottom, inside the window and none over another.
      const RAIL = ["#workspace-menu", "#assistant-toggle", "#guide-open", "#feedback-open", "#account-open", "#settings-open"];
      const rail = async (sels = RAIL) => {
        const out = [];
        let below = 0;
        for (const sel of sels) {
          const b = await rect(page, sel);
          if (!(b.left >= 8 && b.right <= 88 && b.width >= 60 && b.height >= 34)) out.push(`${sel}: not in the side bar`);
          if (b.top < below || b.bottom > 792) out.push(`${sel}: over another or off the foot`);
          below = b.bottom;
        }
        return out;
      };
      assert.deepEqual(await rail(), []);
      assert.equal((await rect(page, "#menu-toggle")).width, 0, "no Menu");
      assert.deepEqual(await barProblems(page), []);
      assert.equal(await page.textContent("#file-menu"), "File ▾");
      // Hand-worked, from icons.ts: Save's line runs M4 15 V20 H20 V15 and M12 3 V14 (the arrow head inside), so x 4 to 20,
      // y 3 to 20: a 16 × 17 box at (4, 3). Undo's arrow head M9 5 L4 10 L9 15 and its bar from (4, 10) to (14.5, 10), then a
      // half circle of radius 5.5 clockwise down to (14.5, 21), its far point at x 14.5 + 5.5 = 20, and on to (11, 21):
      // x 4 to 20, y 5 to 21, a 16 × 16 box at (4, 5). Redo is Undo mirrored about x = 12: the same box.
      const bbox = (sel) =>
        page.$eval(`${sel} svg.icon path:last-child`, (p) => {
          const r = p.getBBox();
          return [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 1000) / 1000);
        });
      assert.deepEqual(await bbox("#save"), [4, 3, 16, 17]);
      assert.deepEqual(await bbox("#undo"), [4, 5, 16, 16]);
      assert.deepEqual(await bbox("#redo"), [4, 5, 16, 16]);
      // Save, Undo and Redo at 20 px; the right end's icons 16 px before 13 px words.
      for (const id of ["save", "undo", "redo"]) assert.deepEqual(await page.$eval(`#${id} svg.icon`, (s) => [s.getBoundingClientRect().width, s.getBoundingClientRect().height]), [20, 20], id);
      // Each with its picture over its words; a window under 750 px tall keeps the words.
      for (const id of ["assistant-toggle", "guide-open", "settings-open"]) {
        const m = await page.$eval(`#${id}`, (b) => [b.querySelector("svg.icon").getBoundingClientRect().width, getComputedStyle(b).fontSize, b.querySelector(".tool-word").getBoundingClientRect().width > 10]);
        assert.deepEqual(m, [20, "13px", true], id);
      }
      assert.equal((await page.textContent("#assistant-toggle")).trim(), "Assistant", "said by name, with nothing after it while it is off");
      assert.equal(await page.textContent("#ai-status"), "");
      assert.equal(await page.getAttribute("#save", "title"), "Save the whole project as a .spindle file (Ctrl+S)");
      // Again in DejaVu Sans, the wide font CI's Linux uses for system-ui.
      await page.addStyleTag({ content: "html, body { font-family: 'DejaVu Sans' !important; }" });
      assert.equal((await rect(page, "#topbar")).height, 54, "one row in DejaVu Sans");
      assert.deepEqual(await rail(), [], "nor the side bar");
      if (shots) await page.screenshot({ path: `${shots}/app-bar-1280.png`, clip: { x: 0, y: 0, width: 1280, height: 54 } });
      // Deliberate breaks: each is caught, by name.
      await page.evaluate(() => document.querySelector("#undo svg.icon").remove());
      assert.deepEqual(await barProblems(page), ["undo: no icon"]);
      await page.evaluate(() => (document.querySelector("#save .tool-word").style.cssText = "position: static; width: auto; height: auto; clip-path: none"));
      assert.ok((await barProblems(page)).some((p) => p.startsWith("save: its words show")), "Save's words shown are caught");
      await page.evaluate(() => document.querySelector("#redo svg.icon path").setAttribute("d", "M1 12H20"));
      assert.ok((await barProblems(page)).some((p) => p.startsWith("redo: icon marks at 1,")), "a mark off the grid is caught");
      await page.evaluate(() => document.getElementById("file-bar").append(Object.assign(document.createElement("span"), { textContent: "x".repeat(200) })));
      assert.notEqual((await rect(page, "#topbar")).height, 44, "a bar too full for one row is caught");
    } finally {
      await page.context().close();
    }
  });

  for (const [width, tap] of [[1280, false], [375, true]]) {
    const at = `${width} px${tap ? ", taps" : ""}`;

    await check(`${at}: File ▾ lists its groups in order, each entry with its own icon and the rare ones closed away under More; on an empty design New, Export STL and Slice for printing are off, saying why; Open… opens the picker; Save downloads the project`, async () => {
      const page = await fresh(width, tap);
      try {
        await press(page, "#file-menu", tap);
        const project = [
          ["start-fresh", "new", true],
          ["open", "open", false],
          ["file-projects", "folder", false],
          ["file-my-designs", "cloud", false],
          ["file-versions", "versions", false],
        ];
        const save = [
          ["file-save", "save", false],
          ["file-save-as", "save-as", false],
        ];
        const more = [
          ["file-more", "more", false],
          ["file-print-log", "log", false],
          ["file-save-plain", "code", false],
        ];
        const exports = [
          ["file-export-stl", "mesh", true],
          ["file-export-mesh", "package", true],
          ["file-save-picture", "picture", false],
          ["file-slice-print", "layers", true],
        ];
        // On a phone the exports come first, above the sheet's fold (SL #648, phone-file-exports.mjs).
        assert.deepEqual(await menuRows(page), tap ? [...exports, ...project.slice(0, 2), ...save, ...project.slice(2), ...more] : [...project, ...save, ...exports, ...more]);
        assert.deepEqual(await page.$$eval("#file-menu-menu > [role=group]", (gs) => gs.map((g) => g.getAttribute("aria-label") ?? g.querySelector(".menu-button-fold").textContent)), tap ? ["Export", "Open and save", "Your projects", "More"] : ["Open", "Save", "Export", "More"], "the groups");
        const rare = () => page.$$eval("#file-print-log, #file-save-plain", (bs) => bs.map((b) => b.getClientRects().length > 0));
        assert.deepEqual(await rare(), [false, false], "More starts closed");
        await press(page, "#file-more", tap);
        assert.deepEqual(await rare(), [true, true], "and opens in place");
        assert.equal(await page.getAttribute("#file-menu", "aria-expanded"), "true", "the menu stays open");
        const projectWords = ["New", "Open…Ctrl+O", "Projects in this browser…", "My designs in my account…", "Earlier versions…"];
        const saveWords = ["SaveCtrl+S", "Save As…Ctrl+Shift+S"];
        const moreWords = ["More", "Print log…", "Save as plain JSON…"];
        const exportWords = ["Export STL", "Export 3MF or OBJ…", "Save picture (PNG)", "Slice for printing"];
        assert.deepEqual(await page.$$eval("#file-menu-menu [role=menuitem]", (bs) => bs.map((b) => b.textContent)), tap ? [...exportWords, ...projectWords.slice(0, 2), ...saveWords, ...projectWords.slice(2), ...moreWords] : [...projectWords, ...saveWords, ...exportWords, ...moreWords]);
        assert.equal(await page.getAttribute("#start-fresh", "title"), ALREADY);
        assert.equal(await page.getAttribute("#file-export-stl", "title"), NO_BODY);
        assert.equal(await page.getAttribute("#file-slice-print", "title"), NO_BODY);
        assert.deepEqual(await barProblems(page), [], "every item's icon drawn");
        // On the screen, and 44 px to tap at phone width.
        // At phone width the list is a bottom sheet of at most 40% of the view that scrolls inside itself (Ben's OK 2026-11-11,
        // phone-menus.mjs): each item is scrolled into view, as a person would, before it is read.
        for (const r of await page.$$eval("#file-menu-menu [role=menuitem]", (bs) => bs.map((b) => { b.scrollIntoView({ block: "center" }); return b.getBoundingClientRect().toJSON(); }))) {
          assert.ok(r.left >= 0 && r.right <= width && r.bottom <= (width > 640 ? 800 : 667), `on screen: ${JSON.stringify(r)}`);
          if (tap) assert.ok(r.height >= 44, `44 px to tap: ${r.height}`);
        }
        // File ▾ fills the bar's row top to bottom: 43 px, the 44 px bar under its 1 px line.
        if (tap) assert.equal((await rect(page, "#file-menu")).height, await page.$eval("#topbar", (b) => b.clientHeight), "File ▾ as tall as the bar");
        if (shots) await page.screenshot({ path: `${shots}/file-menu-${width}-empty.png` });
        // An off item does nothing and leaves the menu open.
        await page.click("#start-fresh", { force: true });
        assert.equal(await page.getAttribute("#file-menu", "aria-expanded"), "true");
        assert.equal(await page.evaluate(() => document.getElementById("start-fresh-dialog").open), false);
        // Open… asks for a file.
        const [chooser] = await Promise.all([page.waitForEvent("filechooser"), press(page, "#open", tap)]);
        assert.equal(chooser.isMultiple(), false);
        assert.equal(await page.getAttribute("#file-menu", "aria-expanded"), "false", "a choice closes the menu");
        // Save downloads the project, the same file as the Save icon's (two ways agreeing; at phone width the icon is File ▾'s).
        const [download] = await Promise.all([page.waitForEvent("download"), chooseFile(page, "file-save", tap)]);
        assert.equal(download.suggestedFilename(), "Untitled.spindle");
        const fromMenu = JSON.parse(projectText(readFileSync(await download.path())));
        assert.equal(fromMenu.workspaces.design.timeline.features.length, 0, "the empty design");
        if (!tap) {
          const [icon] = await Promise.all([page.waitForEvent("download"), page.click("#save")]);
          assert.deepEqual(JSON.parse(projectText(readFileSync(await icon.path()))), fromMenu);
        } else assert.equal(await page.isVisible("#save"), false, "the Save icon is File ▾'s at phone width");
      } finally {
        await page.context().close();
      }
    });

    await check(`${at}: with a box built, Export STL downloads the toolbar STL's file (12 triangles, 684 bytes); New asks, clears as one undo step, and Undo brings it back`, async () => {
      const page = await fresh(width, tap);
      try {
        await insertPreset(page, "box", tap);
        await until(page, () => document.querySelector("#volume")?.textContent === "24,000 mm³", null, "the box");
        assert.deepEqual(await fileItem(page, "start-fresh"), [false, NEW_ON]);
        assert.equal((await fileItem(page, "file-export-stl"))[0], false, "Export STL on");
        // Binary STL, worked by hand: an 80-byte header, a 4-byte count, then 50 bytes a triangle; a box's six faces are
        // two triangles each, 12 in all: 80 + 4 + 12 · 50 = 684 bytes.
        const [stl] = await Promise.all([page.waitForEvent("download"), chooseFile(page, "file-export-stl", tap)]);
        const bytes = readFileSync(await stl.path());
        assert.equal(bytes.length, 684);
        assert.equal(bytes.readUInt32LE(80), 12);
        assert.match(stl.suggestedFilename(), /\.stl$/);
        // The toolbar's STL gives the same triangles (the 80-byte header may carry other words).
        await page.locator("[data-op=export_stl]").scrollIntoViewIfNeeded();
        const [tool] = await Promise.all([page.waitForEvent("download"), press(page, "[data-op=export_stl]", tap)]);
        assert.deepEqual(readFileSync(await tool.path()).subarray(80), bytes.subarray(80));
        // New: the dialog asks, naming what goes; confirmed, the design is empty (the hint back), New off again.
        await chooseFile(page, "start-fresh", tap);
        await until(page, () => document.getElementById("start-fresh-dialog").open, null, "the dialog");
        assert.match(await page.textContent("#start-fresh-words"), /\(1 feature\)/);
        // The shared frame, not the browser's white box (Ben's screenshot, 0.32.x: unstyled): the near-black blue panel
        // #161d2a = rgb(22, 29, 42) (UX2) and the confirm edged in the warning red #ff6b6b = rgb(255, 107, 107), hex to
        // decimal by hand.
        await checkFrame(page, "start-fresh-dialog");
        const look = await page.evaluate(() => [getComputedStyle(document.getElementById("start-fresh-dialog")).backgroundColor, getComputedStyle(document.getElementById("start-fresh-confirm")).borderTopColor]);
        assert.deepEqual(look, ["rgb(22, 29, 42)", "rgb(255, 107, 107)"]);
        if (shots) await page.screenshot({ path: `${shots}/file-menu-${width}-new-ask.png` });
        await press(page, "#start-fresh-confirm", tap);
        await until(page, () => document.getElementById("start-hint")?.hidden === false, null, "the empty design's hint");
        assert.deepEqual(await fileItem(page, "start-fresh"), [true, ALREADY]);
        assert.equal(await page.getAttribute("#undo", "title"), "Undo Start fresh (Ctrl+Z)");
        await closePanels(page, tap); // Undo is docked in the view; a sheet (Properties, shown by the insert) would cover it
        await press(page, "#undo", tap);
        await until(page, () => document.querySelector("#volume")?.textContent === "24,000 mm³", null, "undone");
        // Escape from the keyboard closes the menu, and from a press outside it.
        await press(page, "#file-menu", tap);
        // Outside: low in the window on a wide screen, high in the view on a phone (the menu is a sheet along the bottom there).
        await page.mouse.click(width / 2, width > 640 ? 800 - 120 : 200);
        assert.equal(await page.getAttribute("#file-menu", "aria-expanded"), "false", "a press outside closes it");
      } finally {
        await page.context().close();
      }
    });

    await check(`${at}: while a sketch is edited New is off saying why; in Slice New and Export STL are off naming where`, async () => {
      const page = await fresh(width, tap);
      try {
        await insertPreset(page, "box", tap);
        await until(page, () => document.querySelector("#volume")?.textContent === "24,000 mm³", null, "the box");
        await press(page, "#create-sketch", tap);
        assert.deepEqual(await fileItem(page, "start-fresh"), [true, SKETCHING], "the plane prompt");
        await openPanel(page, "properties", tap); // phone: the plane choice is in the Properties sheet, closed until its toggle (U5)
        await pickPlane(page, "XY", tap);
        await until(page, () => document.querySelector("#viewport").dataset.sketching === "true", null, "sketching");
        assert.deepEqual(await fileItem(page, "start-fresh"), [true, SKETCHING], "in the sketch");
        assert.equal((await fileItem(page, "file-export-stl"))[0], false, "the box still exports while sketching");
        await page.keyboard.press("Escape");
        await page.goto(url + "#slice");
        await until(page, () => document.body.dataset.activeWorkspace === "slice", null, "Slice");
        assert.deepEqual(await fileItem(page, "start-fresh"), [true, "New: SliceLab has nothing to clear yet. New clears the design in DesignLab."]);
        assert.deepEqual(await fileItem(page, "file-export-stl"), [true, "Export STL: SliceLab has nothing to export yet. DesignLab exports its bodies as STL."]);
        assert.equal((await fileItem(page, "file-save"))[0], false, "Save works everywhere");
      } finally {
        await page.context().close();
      }
    });
  }

  for (const [width, tap] of [[1280, false], [375, true]]) {
    // With every workspace listed (?all-workspaces, src/listed-workspaces.ts): the ones that work first, one under the other (two to a row on a wide window), the rest behind Coming later: eleven in all, as the menu must still hold; the public app's two are in e2e/workspace-list.mjs.
    await check(`${width} px${tap ? ", taps" : ""}: DESIGN ▾ names the page on screen; choosing an item shows that workspace, marks it and renames the button; Escape and a press outside close it`, async () => {
      const page = await fresh(width, tap, "?all-workspaces");
      try {
        const label = () => page.textContent("#workspace-menu");
        assert.equal(await label(), "DesignLab ▾");
        await press(page, "#workspace-menu", tap);
        // The ones that work, then the closed row; every one says what it is for.
        const listed = await page.$$eval("#workspace-menu-menu [role=menuitem]", (bs) => bs.filter((b) => b.checkVisibility()).map((b) => ["soon" in b.dataset, b.id === "workspace-later", b.querySelector(".menu-button-detail") !== null]));
        assert.ok(listed.length >= 3 && listed.length < 11, JSON.stringify(listed));
        assert.deepEqual(listed.at(-1), [false, true, false], "Coming later is last");
        for (const row of listed.slice(0, -1)) assert.deepEqual(row, [false, false, true]);
        await press(page, "#workspace-later", tap);
        // At phone width the list is a bottom sheet that scrolls inside itself (U5): a person scrolls an item into view before reading or tapping it.
        const items = await page.$$eval("#workspace-menu-menu [data-workspace]", (bs) => bs.map((b) => { b.scrollIntoView({ block: "center" }); return b.getBoundingClientRect().toJSON(); }));
        assert.equal(items.length, 11);
        for (const r of items) {
          assert.ok(r.left >= 0 && r.right <= width && r.bottom <= (width > 640 ? 800 : 667), `on screen: ${JSON.stringify(r)}`);
          assert.ok(r.height >= (tap ? 48 : 40), `tall enough to press: ${r.height}`);
        }
        // Lined up: one column on a phone, two on a wide window; and none over another.
        assert.equal(new Set(items.map((r) => Math.round(r.left))).size, tap ? 1 : 2, "the columns");
        if (!tap) for (const [i, a] of items.entries()) for (const b of items.slice(i + 1)) assert.ok(a.right <= b.left + 0.5 || b.right <= a.left + 0.5 || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5, `${JSON.stringify(a)} over ${JSON.stringify(b)}`);
        assert.equal(await page.$eval("#workspace-menu-menu", (m) => m.scrollWidth > m.clientWidth), false, "no sideways scroll");
        if (shots) await page.screenshot({ path: `${shots}/workspace-menu-${width}.png` });
        await press(page, '#workspace-menu-menu [data-workspace="image"]', tap);
        await until(page, () => document.body.dataset.activeWorkspace === "image", null, "Image");
        assert.equal(await label(), "ImageLab ▾");
        assert.equal(new URL(page.url()).hash, "#image");
        await press(page, "#workspace-menu", tap);
        assert.deepEqual(await page.$$eval("#workspace-menu-menu [aria-current=true]", (bs) => bs.map((b) => b.dataset.workspace)), ["image"], "the one on screen marked");
        await page.mouse.click(width / 2, width > 640 ? 800 - 60 : 200); // high in the view on a phone, above the menu's sheet
        assert.equal(await page.getAttribute("#workspace-menu", "aria-expanded"), "false", "a press outside closes it");
        // A placeholder is chosen as before: its page says when it is expected.
        await switchTo(page, "laser", tap);
        assert.match(await page.textContent(".placeholder .coming-soon"), /^Expected (early |mid |late )?20\d\d$/);
        assert.equal(await label(), "LaserLab ▾");
        await switchTo(page, "design", tap);
        await until(page, () => document.body.dataset.activeWorkspace === "design", null, "Design again");
        assert.equal(await label(), "DesignLab ▾");
        if (!tap) {
          // The keyboard: ArrowDown opens it on the first item, arrows move, Enter chooses, Escape gives the focus back.
          await page.focus("#workspace-menu");
          await page.keyboard.press("ArrowDown");
          assert.equal(await page.evaluate(() => document.activeElement?.dataset.workspace), "design");
          await page.keyboard.press("End");
          assert.equal(await page.evaluate(() => document.activeElement?.id), "workspace-later");
          await page.keyboard.press("ArrowRight");
          assert.equal(await page.evaluate(() => "soon" in document.activeElement.dataset), true, "opened, on its first");
          await page.keyboard.press("End");
          assert.equal(await page.evaluate(() => document.activeElement?.dataset.workspace), "video");
          await page.keyboard.press("ArrowLeft");
          assert.equal(await page.evaluate(() => document.activeElement?.id), "workspace-later", "closed again, on its row");
          await page.keyboard.press("ArrowUp");
          await page.keyboard.press("Enter");
          await until(page, () => document.body.dataset.activeWorkspace === "image", null, "Image by keys");
          await page.focus("#workspace-menu");
          await page.keyboard.press("ArrowDown");
          await page.keyboard.press("Escape");
          assert.equal(await page.getAttribute("#workspace-menu", "aria-expanded"), "false");
          assert.equal(await page.evaluate(() => document.activeElement?.id), "workspace-menu");
        }
      } finally {
        await page.context().close();
      }
    });
  }

  await check("1280 px, keyboard: ArrowDown on File ▾ opens it on the first item that is on, arrows move, Enter saves, Escape gives the focus back", async () => {
    const page = await fresh(1280, false);
    try {
      await page.focus("#file-menu");
      await page.keyboard.press("ArrowDown");
      assert.equal(await page.evaluate(() => document.activeElement?.id), "open", "New is off on the empty design: Open… first");
      await page.keyboard.press("ArrowDown");
      assert.equal(await page.evaluate(() => document.activeElement?.id), "file-projects", "Projects in this browser… next (U6a)");
      await page.keyboard.press("ArrowDown");
      assert.equal(await page.evaluate(() => document.activeElement?.id), "file-my-designs", "then My designs in my account… (account features 1)");
      await page.keyboard.press("ArrowDown");
      assert.equal(await page.evaluate(() => document.activeElement?.id), "file-versions", "then Earlier versions… (3b)");
      await page.keyboard.press("ArrowDown");
      assert.equal(await page.evaluate(() => document.activeElement?.id), "file-save");
      const [download] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Enter")]);
      assert.equal(download.suggestedFilename(), "Untitled.spindle");
      await page.focus("#file-menu");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Escape");
      assert.equal(await page.getAttribute("#file-menu", "aria-expanded"), "false");
      assert.equal(await page.evaluate(() => document.activeElement?.id), "file-menu");
      // More by keys alone: End is its row, Enter opens it, ArrowDown goes in, ArrowLeft comes back out and closes it.
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("End");
      assert.equal(await page.evaluate(() => document.activeElement?.id), "file-more");
      await page.keyboard.press("Enter");
      assert.equal(await page.getAttribute("#file-more", "aria-expanded"), "true");
      await page.keyboard.press("ArrowDown");
      assert.equal(await page.evaluate(() => document.activeElement?.id), "file-print-log");
      await page.keyboard.press("ArrowLeft");
      assert.deepEqual(await page.evaluate(() => [document.activeElement?.id, document.getElementById("file-more").getAttribute("aria-expanded")]), ["file-more", "false"]);
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("Enter");
      await page.waitForSelector("#print-log[open]");
      await page.keyboard.press("Escape");
    } finally {
      await page.context().close();
    }
  });

  await check("375 px, taps: File ▾ on the bar and nothing wider than the screen; Undo and Redo docked as round 48 px icons; AI, Guide and Settings behind Menu", async () => {
    const page = await fresh(375, true);
    try {
      assert.deepEqual(await barOrder(page), ["#topbar h1", "#file-menu", "#workspace-menu"]);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375, "no sideways scroll");
      assert.equal(await page.evaluate(() => document.getElementById("undo-redo").classList.contains("docked")), true);
      for (const id of ["undo", "redo"]) {
        const b = await rect(page, `#${id}`);
        assert.deepEqual([b.width, b.height], [48, 48], id); // round 48 px floating buttons (UX2b)
        assert.equal(await page.$eval(`#${id} svg.icon`, (s) => s.dataset.icon), id);
      }
      // The name is the app's mark here, the save tick beside it (e2e/smoke.mjs measures it).
      assert.equal((await rect(page, "#topbar h1")).width, 22);
      assert.match(await page.textContent("#topbar h1"), /^SpindleLabs/, "the name, for a screen reader");
      await page.tap("#menu-toggle");
      /** The open sheet `sel`: along the foot of the window, edge to edge, no taller than a menu's sheet may be. */
      const sheet = async (sel) => {
        const s = await rect(page, sel);
        assert.deepEqual([s.left, s.right, s.bottom], [0, 375, 667], `${sel} ${JSON.stringify(s)}`);
        assert.ok(s.height <= 667 * 0.34 - 8 + 0.5, `${sel} is ${s.height} px tall`);
        return page.$eval(sel, (e) => { const c = getComputedStyle(e); return [c.borderTopLeftRadius, c.backgroundColor, c.boxShadow, c.zIndex]; });
      };
      const menuLook = await sheet("#topbar-actions");
      for (const id of ["assistant-toggle", "guide-open", "feedback-open", "settings-open"]) {
        const b = await rect(page, `#${id}`);
        assert.ok(b.width > 100 && b.left >= 0 && b.right <= 375 && b.height >= 48, `${id} ${JSON.stringify(b)}`);
      }
      assert.deepEqual(await barProblems(page), []);
      if (shots) await page.screenshot({ path: `${shots}/app-bar-375-menu.png` });
      await page.tap("#menu-toggle");
      assert.equal((await rect(page, "#topbar-actions")).height, 0, "Menu pressed again closes it");
      await page.tap("#file-menu");
      assert.deepEqual(await sheet("#file-menu-menu"), menuLook, "Menu's sheet is the same one as File ▾'s");
      assert.equal(await page.textContent("#file-menu-menu .menu-button-title"), "Untitled", "the project's name, which the bar has no room for");
      assert.equal(await page.isVisible("#file-menu-menu .menu-button-title"), true);
      if (shots) await page.screenshot({ path: `${shots}/file-menu-375.png` });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375, "no sideways scroll with File ▾ open");
    } finally {
      await page.context().close();
    }
  });
  // Pressing AI or Guide again closes it (Ben's quick win 1): the AI panel hides, the guide closes.
  // At 375 px they are behind Menu.
  for (const [width, tap] of [[1280, false], [375, true]]) {
    await check(`${width} px${tap ? ", taps" : ""}: AI and Guide close when pressed again`, async () => {
      const page = await fresh(width, tap);
      try {
        const bar = async (id) => {
          if (tap) await page.tap("#menu-toggle");
          await press(page, `#${id}`, tap);
        };
        await bar("assistant-toggle");
        assert.equal(await page.isVisible("#assistant"), true, "AI opens");
        await bar("assistant-toggle");
        assert.equal(await page.isVisible("#assistant"), false, "AI pressed again closes");
        assert.equal(await page.getAttribute("#assistant-toggle", "aria-pressed"), "false");
        // Escape puts it away too (SL #522 item 5: on a phone the sheet stayed).
        await bar("assistant-toggle");
        assert.equal(await page.isVisible("#assistant"), true, "AI opens again");
        await page.keyboard.press("Escape");
        await until(page, () => document.getElementById("assistant").hidden, null, "Escape put the AI panel away");
        await bar("guide-open");
        await page.waitForSelector("dialog.guide[open]");
        assert.equal(await page.getAttribute("#guide-open", "aria-pressed"), "true");
        // The guide covers the whole screen, so the bar's button is pressed by its keyboard activation (or a screen reader).
        await page.evaluate(() => document.getElementById("guide-open").click());
        await until(page, () => !document.querySelector("dialog.guide"), null, "Guide pressed again closes");
        assert.equal(await page.getAttribute("#guide-open", "aria-pressed"), "false");
        // Closed by its own Close button: the next press opens it again, once.
        await bar("guide-open");
        await page.waitForSelector("dialog.guide[open]");
        await page.click("dialog.guide .guide-close");
        await until(page, () => !document.querySelector("dialog.guide"), null, "Close closes");
        await bar("guide-open");
        await page.waitForSelector("dialog.guide[open]");
        assert.equal(await page.$$eval("dialog.guide", (d) => d.length), 1, "one guide");
      } finally {
        await page.context().close();
      }
    });
  }
} finally {
  if (errors.length) {
    failed++;
    console.log(`not ok - no page errors\n  ${errors.join("\n  ")}`);
  }
  await browser.close();
  await server.close();
}
if (failed) {
  console.log(`${failed} check(s) failed`);
  process.exit(1);
}
