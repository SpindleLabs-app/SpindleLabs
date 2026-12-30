// Browser check of the Laser page (Laser steps L1a and L1a2, behind ?laser), in a real Chromium.
// - Without ?laser, #laser is still the placeholder: no page.
// - With ?laser: a 40 × 30 rectangle sketched in Design is listed as "Sketch 1, 40 × 30 mm", "1 part on the bed.", drawn
//   flat from above; Save SVG downloads the bed (400 × 400 mm) with the rectangle 3 mm in from the lower-left corner, Save DXF
//   the same as an R12 polyline in mm. Turning the part off empties the bed and is kept when the page comes back.
// - The view is flat (L1a2): the bed and the part are outlines at one true scale, named, clear of the parts list; the 3D
//   view's buttons and view cube are away and nothing turns; the wheel zooms about the pointer, a drag slides, Fit
//   brings the bed back; Design gets its 3D view back as it was.
// - A bed too small for the part leaves it off in words; an unusable size is refused in words.
// - Layers (L1c): an engraving on a cut part is not an overlap, is drawn filled with a key, and the files carry it.
// - With nothing to cut the bed says so once, with a button to DesignLab, and no empty card or dead button stands about.
// - The panel lies over the view and is about the part picked; at 1280 and 1920 px the fitted bed is clear of both cards,
//   short or tall, at the same scale, and Save is in sight without scrolling; warnings are rows of their own with Show.
// - The file type (SVG or DXF) is remembered in this browser and is not in the project.
// - At 375 px nothing runs off the side and nothing lies on anything else; with either sheet open the whole bed is above it,
//   and stays there while a part is tapped; Edit on the picked part's bar opens its numbers.
//   Screenshots: e2e/laser-page-1280.png, laser-page-375.png.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { preview } from "vite";
import { launch, listenErrors } from "./browser.mjs";
import { clickPlane, TOP } from "./sketch-screen.mjs";
import { gridSnapOn, pickPlane, startWithBox } from "./start.mjs";

const PORT = 4631;
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: "error" });
const url = `http://localhost:${PORT}/`;
const browser = await launch();
const errors = [];
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`ok - ${name}`);
  } catch (e) {
    failed++;
    console.log(`not ok - ${name}\n  ${(e.stack ?? String(e)).split("\n").join("\n  ")}`);
  }
}
const until = (page, fn, arg, what, timeout = 15000) => page.waitForFunction(fn, arg, { timeout }).catch(() => assert.fail(`${what}: timed out`));
const words = (page, want) => until(page, (w) => document.querySelector(".laser-page-words")?.textContent?.startsWith(w), want, `the bed saying "${want}"`);
/** The warnings over Save, a row each: exactly these. */
const warned = async (page, want) => {
  await page.waitForFunction((w) => JSON.stringify([...document.querySelectorAll(".laser-page-warnings > li > span")].map((x) => x.textContent)) === w, JSON.stringify(want), { timeout: 15000 }).catch(() => {});
  assert.deepEqual(await page.$$eval(".laser-page-warnings > li > span", (n) => n.map((x) => x.textContent)), want);
};
const listed = (page) => page.$$eval(".laser-page-parts li", (n) => n.map((x) => (x.querySelector("label") ?? x).textContent.trim()));

async function newPage(query = "", width = 1280) {
  const context = await browser.newContext({ viewport: { width, height: 800 }, acceptDownloads: true });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  listenErrors(page, errors);
  await page.goto(`${url}${query}#design`);
  return { context, page };
}

/** Sketch 1: a 40 × 30 rectangle from (0, 0) on the XY plane, by the rectangle tool on the grid. */
async function sketchRectangle(page) {
  await startWithBox(page);
  await page.click("#create-sketch");
  await pickPlane(page, "XY", false);
  await until(page, () => document.querySelector("#viewport").dataset.sketching === "true", null, "sketching");
  await gridSnapOn(page);
  await page.click("#sketch-tool-rectangle");
  for (const p of [[0, 0], [40, 30]]) await clickPlane(page, p, TOP);
  await until(page, () => document.querySelector("#sketch-status")?.textContent === "4 lines, a closed outline.", null, "a closed rectangle");
  await page.click("#finish-sketch");
  await until(page, () => document.querySelector("#viewport").dataset.sketching !== "true", null, "the sketch finished");
}

const toLaser = async (page) => {
  await page.evaluate(() => (location.hash = "#laser"));
  await until(page, () => document.body.dataset.activeWorkspace === "laser", null, "Laser shown");
};

/** Where a thing is on screen, px: [left, top, right, bottom], or null when it is not drawn. */
const boxOf = (page, selector) =>
  page.evaluate((sel) => {
    const e = document.querySelector(sel);
    if (!e || getComputedStyle(e).display === "none" || e.hidden) return null;
    const r = e.getBoundingClientRect();
    return r.width === 0 && r.height === 0 ? null : [r.left, r.top, r.right, r.bottom];
  }, selector);
const scaleNow = (page) => page.$eval(".laser-flat", (e) => Number(e.dataset.scale));
const FIT = '.laser-flat-bar button[data-view="fit"]';
/** The whole bed in view: Laser opens on the parts close up, and Fit pressed with them so shows the whole bed. */
async function wholeBed(page) {
  const close = await scaleNow(page);
  await page.click(FIT);
  await until(page, (s) => Number(document.querySelector(".laser-flat").dataset.scale) < s, close, "Fit, pressed on the parts close up, showing the whole bed");
}
const apart = (a, b) => a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1];
const closeTo = (got, want, slack, what) => assert.ok(Math.abs(got - want) <= slack, `${what}: got ${got}, want ${want} (within ${slack})`);

/** The 3D camera once it has stopped moving (two reads 200 ms apart the same), as text. */
async function cameraAtRest(page) {
  let last = "";
  for (let i = 0; i < 50; i++) {
    const now = await page.evaluate(() => JSON.stringify(window.fissionTest.camera()));
    if (now === last) return now;
    last = now;
    await page.waitForTimeout(200);
  }
  assert.fail("the 3D camera never came to rest");
}

const save = async (page, which) => {
  await page.check(`.laser-page input[name=file][value=${which}]`, { force: true }); // the box lies unseen under its own words
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click(`.laser-page button[data-save=${which}]`)]);
  return { name: dl.suggestedFilename(), text: readFileSync(await dl.path(), "utf8") };
};

try {
  await check("without ?laser, Laser is still the placeholder", async () => {
    const { context, page } = await newPage();
    await startWithBox(page);
    await toLaser(page);
    assert.equal(await page.locator(".laser-page").count(), 0);
    await context.close();
  });

  await check("a sketched rectangle is on the bed, drawn from above, and saved as SVG and DXF at true size", async () => {
    const { context, page } = await newPage("?laser");
    await sketchRectangle(page);
    await toLaser(page);
    await words(page, "1 part on the bed.");
    assert.deepEqual(await listed(page), ["Sketch 1, 40 × 30 mm"]);
    // What is on screen is the file's own path: the part's outline as the SVG file writes it.
    assert.deepEqual(await page.$$eval(".laser-flat path.laser-flat-part", (ps) => ps.map((p) => p.getAttribute("d"))), ["M3 -3L43 -3L43 -33L3 -33Z"]);
    const svg = await save(page, "svg");
    assert.match(svg.name, /\.svg$/);
    // The page is the 400 × 400 mm bed; the rectangle sits 3 mm in from the lower-left corner: (3,3) (43,3) (43,33) (3,33),
    // written with y flipped.
    assert.match(svg.text, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="400mm" height="400mm" viewBox="0 -400 400 400">/);
    assert.match(svg.text, /d="M3 -3L43 -3L43 -33L3 -33Z"/);
    const dxf = await save(page, "dxf");
    assert.match(dxf.name, /\.dxf$/);
    assert.match(dxf.text, /\$INSUNITS\n70\n4\n/);
    const corners = [...dxf.text.matchAll(/VERTEX\n8\nCUT\n10\n([^\n]+)\n20\n([^\n]+)\n/g)].map((m) => [Number(m[1]), Number(m[2])]);
    // The sketch's own corner order (the rectangle tool's), each corner once.
    assert.deepEqual([...corners].sort((a, b) => a[0] - b[0] || a[1] - b[1]), [[3, 3], [3, 33], [43, 3], [43, 33]]);
    assert.match(await page.textContent(".laser-page-words"), /^Saved .+\.dxf\.$/);
    assert.match(await page.textContent(".laser-page-type-says"), /set that layer to fill/, "what the laser program has to be told of a DXF");
    // One main button. DXF is still chosen when the page is loaded again (with no project: it is this browser's).
    assert.deepEqual(await page.$$eval(".laser-page .lab-panel-main", (b) => b.map((x) => x.textContent)), ["Save cut file"]);
    await page.reload();
    await page.locator(".laser-page input[name=file]").first().waitFor({ state: "attached" });
    assert.equal(await page.$eval(".laser-page input[name=file]:checked", (i) => i.value), "dxf");
    await context.close();
  });

  await check("the view is flat: the bed and the part as outlines at one true scale, no 3D controls; the wheel zooms about the pointer, a drag slides, Fit brings the bed back; Design's 3D view comes back", async () => {
    const { context, page } = await newPage("?laser&test-hooks");
    await sketchRectangle(page);
    const designCamera = await cameraAtRest(page);
    await toLaser(page);
    await words(page, "1 part on the bed.");
    await page.locator(".laser-flat path.laser-flat-part").waitFor();
    // Nothing of the 3D view is left to confuse: its row of buttons (Orbit, Top, Front, Right…) and the view cube are away,
    // and the viewport is in its empty 2D view (no body, no 3D grid).
    assert.equal(await boxOf(page, "#view-controls"), null);
    assert.equal(await boxOf(page, "#viewport .view-cube"), null);
    assert.equal(await page.getAttribute("#viewport", "data-image"), "none");
    assert.equal(await page.getAttribute("#viewport", "aria-label"), "Laser bed, flat view");
    assert.deepEqual(await page.$$eval(".laser-flat-bar button", (bs) => bs.filter((b) => b.offsetParent !== null).map((b) => b.getAttribute("aria-label"))), ["Zoom out", "Zoom in", "Fit"]);
    assert.deepEqual(await page.$$eval("#viewport button", (bs) => bs.filter((b) => b.offsetParent !== null).map((b) => b.getAttribute("aria-label"))), ["Zoom out", "Zoom in", "Fit"]);
    // It opens on the part close up, whole and clear of both cards, not as a speck on the big sheet; Fit then shows the whole bed.
    const close = await scaleNow(page);
    const [nearView, near] = [await boxOf(page, ".laser-flat"), await boxOf(page, ".laser-flat path.laser-flat-part")];
    assert.ok(near[0] >= nearView[0] && near[1] >= nearView[1] && near[2] <= nearView[2] && near[3] <= nearView[3], `the part ${near} inside the view ${nearView}`);
    for (const card of ["#browser", "#properties .laser-page", ".laser-flat-bar"]) assert.ok(apart(near, await boxOf(page, card)), `the part clear of ${card}`);
    await wholeBed(page);
    // True scale: the bed is 400 mm and the part 40 × 30 mm, drawn by one scale (px per mm), the part 3 mm in from the
    // bed's lower-left corner. Boxes include half of each 1.5 px line, hence the 2 px of slack.
    const scale = await scaleNow(page);
    const bed = await boxOf(page, ".laser-flat-bed");
    const part = await boxOf(page, ".laser-flat path.laser-flat-part");
    closeTo(bed[2] - bed[0], 400 * scale, 2, "the bed's width on screen");
    closeTo(bed[3] - bed[1], 400 * scale, 2, "the bed's height on screen");
    closeTo(part[2] - part[0], 40 * scale, 2, "the part's width on screen");
    closeTo(part[3] - part[1], 30 * scale, 2, "the part's height on screen");
    closeTo(part[0] - bed[0], 3 * scale, 2, "the part, 3 mm in from the bed's left side");
    closeTo(bed[3] - part[3], 3 * scale, 2, "the part, 3 mm up from the bed's bottom side");
    // The whole bed is in the view, clear of the parts list and of the row of buttons, and each is named.
    const view = await boxOf(page, ".laser-flat");
    assert.ok(bed[0] >= view[0] && bed[1] >= view[1] && bed[2] <= view[2] && bed[3] <= view[3], `the bed ${bed} inside the view ${view}`);
    assert.ok(apart(bed, await boxOf(page, "#browser")), "the bed clear of the parts list");
    assert.ok(apart(bed, await boxOf(page, ".laser-flat-bar")), "the bed clear of the row of buttons");
    assert.deepEqual(await page.$$eval(".laser-flat text.laser-flat-bed-name, .laser-flat text.laser-flat-part-name", (t) => t.map((x) => x.textContent)), ["Bed 400 × 400 mm", "Sketch 1"]);
    assert.ok(apart(await boxOf(page, ".laser-flat text.laser-flat-bed-name"), await boxOf(page, "#browser")), "the bed's name clear of the parts list");
    // The view ends a card's gap from the panel (the app's own floor shows between them), and the panel is clear of the bed.
    const panel = await boxOf(page, "#properties .laser-page");
    assert.ok(panel[0] - view[2] >= 8 && panel[0] - view[2] <= 16 && panel[2] <= 1280 - 8, `the view ${view} a gap from the panel ${panel}`);
    assert.ok(apart(bed, panel), "the bed clear of the panel");
    assert.deepEqual(await page.$$eval(".laser-flat text.laser-flat-mark", (t) => t.slice(0, 9).map((x) => x.textContent)), ["0", "50", "100", "150", "200", "250", "300", "350", "400"]);
    await page.screenshot({ path: "e2e/laser-page-1280.png" });

    // The wheel, one notch away over the part's middle: closer by e^0.2, and the part's middle stays under the pointer.
    const mid = [(part[0] + part[2]) / 2, (part[1] + part[3]) / 2];
    await page.mouse.move(mid[0], mid[1]);
    await page.mouse.wheel(0, -100);
    await until(page, (s) => Number(document.querySelector(".laser-flat").dataset.scale) > s, scale, "the wheel zooming in");
    closeTo(await scaleNow(page), scale * Math.exp(0.2), 1e-6, "one notch of the wheel");
    const closer = await boxOf(page, ".laser-flat path.laser-flat-part");
    closeTo((closer[0] + closer[2]) / 2, mid[0], 1, "the part's middle stays under the pointer, across");
    closeTo((closer[1] + closer[3]) / 2, mid[1], 1, "the part's middle stays under the pointer, down");
    // A drag slides the view by the drag, and never turns it: the bed's box moves 120 px left and 80 px up, the same size.
    const before = await boxOf(page, ".laser-flat-bed");
    await page.mouse.move(600, 400);
    await page.mouse.down();
    await page.mouse.move(540, 360, { steps: 4 });
    await page.mouse.move(480, 320, { steps: 4 });
    await page.mouse.up();
    const after = await boxOf(page, ".laser-flat-bed");
    closeTo(after[0] - before[0], -120, 0.5, "slid across");
    closeTo(after[1] - before[1], -80, 0.5, "slid up");
    closeTo(after[2] - after[0], before[2] - before[0], 0.5, "the same size after the drag");
    // The buttons: Zoom in is ×1.25, Fit brings the part back close up, and pressed again the whole bed where it was.
    await page.click('.laser-flat-bar button[data-view="zoom-in"]');
    closeTo(await scaleNow(page), scale * Math.exp(0.2) * 1.25, 1e-6, "Zoom in");
    await page.click(FIT);
    closeTo(await scaleNow(page), close, 1e-9, "Fit");
    await page.click(FIT);
    closeTo(await scaleNow(page), scale, 1e-9, "Fit again");
    const fitted = await boxOf(page, ".laser-flat-bed");
    for (let i = 0; i < 4; i++) closeTo(fitted[i], bed[i], 0.5, `Fit puts the bed back (${i})`);
    // The keyboard: + zooms in, 0 fits.
    await page.focus(".laser-flat-sheet");
    await page.keyboard.press("+");
    closeTo(await scaleNow(page), scale * 1.25, 1e-9, "the + key");
    await page.keyboard.press("0");
    closeTo(await scaleNow(page), close, 1e-9, "the 0 key");

    // Back in Design the 3D view is as it was left: its buttons, the view cube, the body, the camera.
    await page.evaluate(() => (location.hash = "#design"));
    await until(page, () => document.body.dataset.activeWorkspace === "design", null, "Design shown");
    assert.equal(await page.locator(".laser-flat").count(), 0);
    assert.notEqual(await boxOf(page, "#view-controls"), null);
    assert.notEqual(await boxOf(page, "#viewport .view-cube"), null);
    assert.equal(await page.getAttribute("#viewport", "data-image"), null);
    assert.equal(await page.getAttribute("#viewport", "aria-label"), "3D view");
    assert.equal(await cameraAtRest(page), designCamera);
    // And Laser again: flat, the part close up, and the whole bed by Fit.
    await toLaser(page);
    await page.locator(".laser-flat path.laser-flat-part").waitFor();
    closeTo(await scaleNow(page), close, 1e-9, "close up again");
    await wholeBed(page);
    closeTo(await scaleNow(page), scale, 1e-9, "the bed fitted again");

    // The window made phone-sized: the untouched view fits the bed again by itself, under the app's Browser and Properties
    // buttons; the part is still drawn at the bed's scale, its name above it (30 px is too narrow for it).
    await page.setViewportSize({ width: 375, height: 800 });
    await until(page, (s) => Number(document.querySelector(".laser-flat").dataset.scale) < s, scale, "the bed fitted to the phone-sized view");
    const small = await scaleNow(page);
    const phoneBed = await boxOf(page, ".laser-flat-bed");
    const phonePart = await boxOf(page, ".laser-flat path.laser-flat-part");
    assert.ok(phoneBed[0] >= 0 && phoneBed[2] <= 375, `the bed ${phoneBed} inside the screen`);
    assert.ok(apart(phoneBed, await boxOf(page, "#panel-toggles")), "the bed clear of the app's buttons");
    closeTo(phonePart[2] - phonePart[0], 40 * small, 2, "the part's width on the phone-sized view");
    assert.deepEqual(await page.$$eval(".laser-flat text.laser-flat-part-name", (t) => t.map((x) => x.textContent)), ["Sketch 1"]);
    const phoneName = await boxOf(page, ".laser-flat text.laser-flat-part-name");
    assert.ok(phoneName[3] <= phonePart[1] + 2 && phoneName[0] < phonePart[2] && phoneName[2] > phonePart[0], `the name ${phoneName} above its part ${phonePart}`);
    await page.screenshot({ path: "e2e/laser-page-375-part.png" });
    await context.close();
  });

  await check("turning the part off empties the bed and is kept; a bed too small leaves it off in words; a bad size is refused", async () => {
    const { context, page } = await newPage("?laser");
    await sketchRectangle(page);
    await toLaser(page);
    await words(page, "1 part on the bed.");
    await page.click(".laser-page-parts input[type=checkbox]");
    await words(page, "No parts on the bed.");
    assert.equal(await page.isDisabled(".laser-page button[data-save=svg]"), true);
    await page.evaluate(() => (location.hash = "#design"));
    await until(page, () => document.body.dataset.activeWorkspace === "design", null, "Design shown");
    await toLaser(page);
    await words(page, "No parts on the bed.");
    assert.equal(await page.isChecked(".laser-page-parts input[type=checkbox]"), false);
    await page.click(".laser-page-parts input[type=checkbox]");
    await words(page, "1 part on the bed.");
    // 40 wide does not fit a 45 mm bed less two 3 mm gaps (39).
    await page.fill('.laser-page input[name="width"]', "45");
    await page.press('.laser-page input[name="width"]', "Enter");
    await page.locator('.laser-page input[name="width"]').blur();
    await words(page, "No parts on the bed. Sketch 1 is left off: it is 40 × 30 mm, bigger than the bed (45 × 400 mm, 3 mm in from each edge).");
    await page.fill('.laser-page input[name="width"]', "0");
    await page.locator('.laser-page input[name="width"]').blur();
    await words(page, "The bed's width must be a number of mm above 0.");
    await context.close();
  });

  /** A phone with Sketch 1 on the bed: drawn at desktop width (the sketch tools' own phone checks are elsewhere), then the window is a phone's. */
  async function phoneWithPart() {
    const context = await browser.newContext({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
    listenErrors(page, errors);
    await page.goto(`${url}?laser#design`);
    await page.setViewportSize({ width: 1280, height: 800 });
    await sketchRectangle(page);
    await page.setViewportSize({ width: 375, height: 740 });
    await toLaser(page);
    await words(page, "1 part on the bed.");
    await page.locator(".laser-flat path.laser-flat-part").waitFor();
    return { context, page };
  }

  await check("at 375 px with nothing to cut nothing runs off the side, the bed is in view under the app's buttons, and nothing lies on anything else", async () => {
    const { context, page } = await newPage("?laser", 375);
    await page.locator("#start-hint").waitFor();
    await toLaser(page);
    await page.locator(".laser-page-words").waitFor({ state: "attached" });
    await page.locator(".laser-flat .laser-flat-bed").waitFor();
    const wide = await page.evaluate(() => [document.documentElement, document.body].some((e) => e.scrollWidth > e.clientWidth));
    assert.equal(wide, false);
    const view = await boxOf(page, ".laser-flat");
    const bed = await boxOf(page, ".laser-flat-bed");
    const name = await boxOf(page, ".laser-flat text.laser-flat-bed-name");
    const bar = await boxOf(page, ".laser-flat-bar");
    assert.ok(bed[0] >= view[0] && bed[2] <= view[2] && bed[1] >= view[1] && bed[3] <= view[3], `the bed ${bed} inside the view ${view}`);
    closeTo(bed[2] - bed[0], 400 * (await scaleNow(page)), 2, "the bed's width on screen");
    // The app's Browser and Properties buttons lie over the top of the view, Undo and Redo over its bottom-right corner.
    for (const other of ["#panel-toggles", "#undo-redo", ".laser-flat-bar"]) {
      const box = await boxOf(page, other);
      assert.notEqual(box, null, other);
      assert.ok(apart(bed, box), `the bed clear of ${other}`);
      assert.ok(apart(name, box), `the bed's name clear of ${other}`);
    }
    assert.ok(apart(bar, await boxOf(page, "#undo-redo")), "the row of buttons clear of Undo and Redo");
    assert.ok(bar[0] >= 0 && bar[2] <= 375, "the row of buttons inside the screen");
    // Each button is a full finger's target (44 px).
    // (Turn is away while no part is picked; the check of a picked part below measures it.)
    const shown = await page.$$eval(".laser-flat-bar button", (bs) => bs.filter((b) => !b.closest("[hidden]")).map((b) => [b.dataset.view, b.offsetWidth, b.offsetHeight]));
    assert.deepEqual(shown.map((b) => b[0]), ["zoom-out", "zoom-in", "fit"]);
    for (const size of shown) assert.ok(size[1] >= 44 && size[2] >= 44, `a ${size} px button`);
    assert.equal(await boxOf(page, "#view-controls"), null);
    // Said once, with the way on; no parts card, no Save, no line of words in the panel.
    const start = await boxOf(page, ".laser-flat-start");
    assert.equal(await page.evaluate(() => (document.body.innerText.match(/nothing to cut/gi) ?? []).length), 1);
    assert.ok(start[0] >= 0 && start[2] <= 375 && start[1] >= bed[1] && start[3] <= bed[3], `the words ${start} on the bed ${bed}`);
    assert.equal(await boxOf(page, "#browser-toggle"), null, "no Browser button with no parts to list");
    await page.screenshot({ path: "e2e/laser-page-375.png" });
    const fitted = await scaleNow(page);
    await page.click("#properties-toggle");
    await until(page, () => document.querySelector("#properties-toggle").getAttribute("aria-expanded") === "true", null, "the Properties sheet open");
    await until(page, (s) => { const r = document.querySelector(".laser-flat-bed").getBoundingClientRect(); return r.bottom <= document.querySelector("#properties").getBoundingClientRect().top - 12; }, null, "the bed above the sheet");
    assert.deepEqual(await page.$$eval("#properties button", (bs) => bs.filter((b) => b.offsetParent !== null).map((b) => b.textContent)), [], "no button that could do nothing");
    const [lifted, sheet] = [await boxOf(page, ".laser-flat-start"), await boxOf(page, "#properties")];
    assert.ok(apart(lifted, sheet) && apart(lifted, await boxOf(page, "#panel-toggles")) && apart(lifted, await boxOf(page, "#undo-redo")), `the words ${lifted} clear of the sheet ${sheet}, the buttons and Undo`);
    await page.click("#properties-toggle");
    await until(page, (s) => Number(document.querySelector(".laser-flat").dataset.scale) === s, fitted, "the bed back as it was once the sheet is closed");
    // The button goes to DesignLab.
    await page.click(".laser-flat-start button");
    await until(page, () => document.body.dataset.activeWorkspace === "design", null, "DesignLab, by the bed's button");
    await context.close();
  });

  await check("at 375 px with a part: either sheet opened, the whole bed is above it, clear of Undo and the app's buttons, and back exactly once it is shut; Edit opens the picked part's numbers and the sheet stays while the bed is tapped", async () => {
    const { context, page } = await phoneWithPart();
    await wholeBed(page);
    const at = await scaleNow(page);
    const rest = await boxOf(page, ".laser-flat-bed");
    for (const which of ["browser", "properties"]) {
      await page.tap(`#${which}-toggle`);
      await until(page, (w) => document.querySelector(`#${w}-toggle`).getAttribute("aria-expanded") === "true", which, `the ${which} sheet open`);
      await until(page, (top) => Math.abs(document.querySelector(".laser-flat-bed").getBoundingClientRect().top - top) > 1, rest[1], `the bed moved as the ${which} sheet opened`);
      await page.waitForTimeout(400); // the sheet's fade, and the pair of buttons lifted over it
      const [sheet, raised, undo] = [await boxOf(page, `#${which}`), await boxOf(page, ".laser-flat-bed"), await boxOf(page, "#undo-redo")];
      assert.ok(raised[3] <= sheet[1] - 12, `${which}: the bed ${raised} above the sheet ${sheet}`);
      assert.ok(raised[0] >= 0 && raised[2] <= 375 && raised[1] >= 44, `${which}: the bed ${raised} on the screen`);
      assert.ok(apart(raised, undo), `${which}: the bed ${raised} clear of Undo and Redo ${undo}`);
      assert.ok(apart(raised, await boxOf(page, "#panel-toggles")), `${which}: and of the app's buttons`);
      closeTo(raised[2] - raised[0], 400 * (await scaleNow(page)), 2, `${which}: the bed's width on screen, sheet open`);
      await page.tap(`#${which}-toggle`);
      await until(page, (top) => Math.abs(document.querySelector(".laser-flat-bed").getBoundingClientRect().top - top) < 0.5, rest[1], `the bed back where it was once the ${which} sheet is closed`);
      assert.equal(await scaleNow(page), at);
    }
    // A tap on the part: a bar with its name, its size and Edit, clear of the row of buttons and of Undo.
    const tapPart = async () => {
      const b = await boxOf(page, ".laser-flat path.laser-flat-part");
      await page.touchscreen.tap((b[0] + b[2]) / 2, (b[1] + b[3]) / 2);
    };
    await tapPart();
    await page.locator(".laser-flat-picked").waitFor();
    assert.equal(await page.$eval(".laser-flat-picked p", (p) => p.innerText.replace(/\s+/g, " ").trim()), "Sketch 1 40 × 30 mm");
    const bar = await boxOf(page, ".laser-flat-picked");
    for (const other of [".laser-flat-bar", "#undo-redo", ".laser-flat-bed"]) assert.ok(apart(bar, await boxOf(page, other)), `the part's bar ${bar} clear of ${other}`);
    assert.ok((await boxOf(page, ".laser-flat-picked button")).reduce((h, v, i) => (i === 1 ? h - v : i === 3 ? h + v : h), 0) >= 44, "Edit is a finger tall");
    await page.tap(".laser-flat-picked button");
    await until(page, () => document.querySelector("#properties-toggle").getAttribute("aria-expanded") === "true", null, "the Properties sheet, by Edit");
    await until(page, (top) => Math.abs(document.querySelector(".laser-flat-bed").getBoundingClientRect().top - top) > 1, rest[1], "the bed moved as Edit opened the sheet"); // a frame or two later
    assert.equal(await boxOf(page, ".laser-flat-picked"), null, "the bar gone while the numbers show");
    assert.equal(await page.textContent(".laser-page h2 >> visible=true"), "Sketch 1");
    // Save is in sight in the sheet without a scroll, and every target is a finger tall.
    const [sheet, saveBox] = [await boxOf(page, "#properties"), await boxOf(page, ".laser-page button[data-save]")];
    assert.ok(saveBox[1] > sheet[1] && saveBox[3] <= 740, `Save ${saveBox} in sight in the sheet ${sheet}`);
    const targets = await page.$$eval("#properties :is(button, select, input, summary)", (es) => es.filter((e) => e.offsetParent !== null).map((e) => [e.textContent || e.name, e.offsetHeight]));
    assert.ok(targets.length > 6);
    assert.deepEqual(targets.filter(([, h]) => h < 44), [], "each at least 44 px");
    // The bare bed tapped above the sheet lets the part go, and the sheet stays (the bed would jump from under the finger).
    const raised = await boxOf(page, ".laser-flat-bed");
    await page.touchscreen.tap((raised[0] + raised[2]) / 2, (raised[1] + raised[3]) / 2);
    await until(page, () => document.querySelector(".laser-flat").dataset.picked === undefined, null, "the part let go");
    assert.equal(await page.getAttribute("#properties-toggle", "aria-expanded"), "true");
    assert.deepEqual(await boxOf(page, ".laser-flat-bed"), raised);
    await tapPart();
    await until(page, () => document.querySelector("#properties .laser-page h2").textContent === "Sketch 1", null, "the part's numbers again");
    await context.close();
  });

  await check("the bed is clear of both cards at 1280 and 1920 px, with a short panel and a tall one, at one scale; each warning is a row over Save with Show, all in sight", async () => {
    const { context, page } = await newPage("?laser");
    await sketchRectangle(page);
    await toLaser(page);
    await words(page, "1 part on the bed.");
    for (const [width, height] of [[1280, 800], [1920, 1080]]) {
      await page.setViewportSize({ width, height });
      await page.keyboard.press("Escape");
      await page.focus(".laser-flat-sheet");
      await page.keyboard.press("0"); // the part close up, whatever was shown before
      await wholeBed(page);
      const clear = async (what) => {
        const [bed, panel, parts] = [await boxOf(page, ".laser-flat-bed"), await boxOf(page, "#properties .laser-page"), await boxOf(page, "#browser")];
        assert.ok(apart(bed, panel) && apart(bed, parts), `${width}, ${what}: the bed ${bed} clear of ${panel} and ${parts}`);
        return { scale: await scaleNow(page), tall: panel[3] - panel[1] };
      };
      const short = await clear("nothing picked");
      const box = await boxOf(page, ".laser-flat path.laser-flat-part");
      await page.mouse.click((box[0] + box[2]) / 2, (box[1] + box[3]) / 2);
      await until(page, () => document.querySelector("#properties .laser-page h2").textContent === "Sketch 1", null, "the panel about Sketch 1");
      assert.equal(await page.textContent(".laser-page-bed .fold-says"), "400 × 400 mm, 3 mm gap");
      await page.fill('.laser-page input[name="x"]', "390");
      await page.locator('.laser-page input[name="x"]').blur();
      await warned(page, ["Sketch 1 is off the bed: 30 mm past the right side."]);
      const tall = await clear("a part picked and a warning");
      assert.ok(tall.tall > short.tall + 60, `the panel grew: ${short.tall} to ${tall.tall}`);
      assert.equal(tall.scale, short.scale, "and the bed stayed as it was");
      // In sight without a scroll: the warning, its Show, the file's type and Save, in that order.
      const tops = [];
      for (const part of [".laser-page-warnings li", ".laser-page-type", ".laser-page button[data-save]"]) {
        const b = await boxOf(page, part);
        assert.ok(b[1] >= 0 && b[3] <= height, `${part} in sight: ${b}`);
        assert.equal(await page.evaluate(([x, y, sel]) => document.elementFromPoint(x, y)?.closest(sel) !== null, [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2, part]), true, `${part} under nothing`);
        tops.push(b[1]);
      }
      assert.deepEqual([...tops].sort((a, b) => a - b), tops);
      assert.notEqual(await page.$eval(".laser-page-warnings li", (e) => getComputedStyle(e).borderLeftWidth), "0px");
      // Show, with the part let go: picks it, and brings it wholly into sight from under the panel.
      await page.focus(".laser-flat svg");
      await page.keyboard.press("Escape");
      await page.click(".laser-page-warnings button");
      await until(page, () => document.querySelector(".laser-flat").dataset.picked !== undefined, null, "Show picking the part");
      const shown = await boxOf(page, ".laser-flat path.laser-flat-part");
      assert.ok(shown[2] <= width && apart(shown, await boxOf(page, "#properties .laser-page")), `${width}: the part ${shown} in sight`);
      // Tidied up it is back on the bed, the warning gone.
      await page.click(".laser-page button[data-rows]");
      await warned(page, []);
    }
    await context.close();
  });

  await check("a part is dragged on the bed and lands on whole mm, kept in the project; turned, typed off the bed it is warned about, and Tidy up all parts puts it back in the rows", async () => {
    const { context, page } = await newPage("?laser");
    await sketchRectangle(page);
    await toLaser(page);
    await words(page, "1 part on the bed.");
    const part = ".laser-flat path.laser-flat-part";
    const value = (name) => page.$eval(`.laser-page input[name="${name}"]`, (i) => Number(i.value));
    await wholeBed(page);
    const pathOf = (x, y, w, h) => `M${x} ${-y}L${x + w} ${-y}L${x + w} ${-(y + h)}L${x} ${-(y + h)}Z`;
    const scale = await scaleNow(page);
    const before = await boxOf(page, part);
    assert.equal(await boxOf(page, ".laser-page-part"), null, "no part's numbers before one is picked");
    // Dragged 80 px right and 60 px up by its middle: its corner, at (3, 3) mm, lands on the nearest whole mm.
    const from = [(before[0] + before[2]) / 2, (before[1] + before[3]) / 2];
    await page.mouse.move(from[0], from[1]);
    await page.mouse.down();
    await page.mouse.move(from[0] + 30, from[1] - 20, { steps: 3 });
    await page.mouse.move(from[0] + 80, from[1] - 60, { steps: 4 });
    assert.equal(await page.$eval(".laser-flat", (e) => e.dataset.moving), await page.$eval(part, (e) => e.dataset.part), "the part is being moved");
    assert.equal(await scaleNow(page), scale, "the view did not move with the part");
    await page.mouse.up();
    const [x, y] = [Math.round(3 + 80 / scale), Math.round(3 + 60 / scale)];
    await until(page, (d) => document.querySelector(".laser-flat path.laser-flat-part")?.getAttribute("d") === d, pathOf(x, y, 40, 30), `the part drawn at (${x}, ${y})`);
    // The part is picked: its numbers show, under its own name.
    assert.equal(await page.textContent("#properties .laser-page h2"), "Sketch 1");
    assert.deepEqual([await value("x"), await value("y"), await value("angle")], [x, y, 0]);
    const after = await boxOf(page, part);
    closeTo(after[0] - before[0], (x - 3) * scale, 1.5, "moved right on screen");
    closeTo(before[3] - after[3], (y - 3) * scale, 1.5, "moved up on screen");
    assert.match(await page.$eval(part, (e) => e.getAttribute("class")), /laser-flat-part-picked/);
    // The file has it where it was put.
    assert.ok((await save(page, "svg")).text.includes(`d="${pathOf(x, y, 40, 30)}"`), "the saved SVG has the part where it was put");
    // Kept: to Design and back, it is still there.
    await page.evaluate(() => (location.hash = "#design"));
    await until(page, () => document.body.dataset.activeWorkspace === "design", null, "Design shown");
    await toLaser(page);
    await until(page, (d) => document.querySelector(".laser-flat path.laser-flat-part")?.getAttribute("d") === d, pathOf(x, y, 40, 30), "the part where it was left");
    // Picked again by a click, then Turn: a quarter turn about its middle, 30 wide and 40 tall.
    const now = await boxOf(page, part);
    await page.mouse.click((now[0] + now[2]) / 2, (now[1] + now[3]) / 2);
    await page.locator('.laser-flat-bar button[data-view="turn"]').click();
    await until(page, () => document.querySelector('.laser-page input[name="angle"]')?.value === "90", null, "the angle saying 90");
    const turned = await boxOf(page, part);
    closeTo(turned[2] - turned[0], 30 * scale, 1.5, "30 mm wide on screen");
    closeTo(turned[3] - turned[1], 40 * scale, 1.5, "40 mm tall on screen");
    closeTo((turned[0] + turned[2]) / 2, (now[0] + now[2]) / 2, 1.5, "turned on the spot");
    await page.screenshot({ path: "e2e/laser-page-1280-placed.png" });
    // Typed 20 mm past the right side (30 wide from 390 reaches 420 on a 400 bed): said in words and marked, not moved back.
    await page.fill('.laser-page input[name="x"]', "390");
    await page.locator('.laser-page input[name="x"]').blur();
    await warned(page, ["Sketch 1 is off the bed: 20 mm past the right side."]);
    assert.equal(await page.textContent(".laser-page-words"), "1 part on the bed.");
    assert.match(await page.$eval(part, (e) => e.getAttribute("class")), /laser-flat-part-warn/);
    const colours = await page.$eval(part, (e) => [getComputedStyle(e).stroke, getComputedStyle(e).strokeDasharray, getComputedStyle(document.documentElement).getPropertyValue("--warn").trim()]);
    assert.notEqual(colours[1], "none", "the warned part is dashed");
    assert.equal(await page.isDisabled(".laser-page button[data-save=svg]"), false); // the file can still be saved: the warning is the person's to act on
    const off = await save(page, "svg");
    const low = await value("y"); // where the drag and the turn left it
    assert.ok(off.text.includes(`d="M420 ${-low}L420 ${-(low + 40)}L390 ${-(low + 40)}L390 ${-low}Z"`), "saved where it is, past the bed's side");
    assert.equal(await page.textContent(".laser-page-words"), `Saved ${off.name}. Check before cutting: Sketch 1 is off the bed: 20 mm past the right side.`);
    // The arrows move it a mm at a time, back onto the bed side.
    await page.focus(".laser-flat svg");
    await page.keyboard.press("ArrowLeft");
    await until(page, () => document.querySelector('.laser-page input[name="x"]')?.value === "389", null, "one mm left");
    // Tidy up all parts, under Laser bed while a part is picked: back to the lower-left corner, unturned.
    await page.click(".laser-page-bed > summary");
    await page.click(".laser-page button[data-arrange]");
    await until(page, (d) => document.querySelector(".laser-flat path.laser-flat-part")?.getAttribute("d") === d, "M3 -3L43 -3L43 -33L3 -33Z", "the part back in the rows");
    await words(page, "1 part on the bed.");
    await warned(page, []);
    assert.deepEqual(await page.$$eval(".laser-page button:is([data-arrange], [data-rows])", (bs) => bs.map((b) => b.offsetParent !== null)), [false, false], "nothing left to tidy up, so neither button");
    // One Undo brings the hand-made layout back.
    await page.click("#undo");
    await until(page, () => /^M\d+ /.test(document.querySelector(".laser-flat path.laser-flat-part")?.getAttribute("d") ?? "") && document.querySelector(".laser-flat path.laser-flat-part").getAttribute("d") !== "M3 -3L43 -3L43 -33L3 -33Z", null, "Undo bringing the placed part back");
    await context.close();
  });

  await check("a part put over another is warned about in words and on both parts, by the kernel's own answer; sharing an edge is said as a touch; clear of it nothing is said", async () => {
    const { context, page } = await newPage("?laser");
    await sketchRectangle(page);
    // A second sketch: a 20 × 20 square.
    await page.click("#create-sketch");
    await pickPlane(page, "XY", false);
    await until(page, () => document.querySelector("#viewport").dataset.sketching === "true", null, "sketching again");
    await gridSnapOn(page);
    await page.click("#sketch-tool-rectangle");
    for (const p of [[10, -25], [30, -5]]) await clickPlane(page, p, TOP);
    await until(page, () => document.querySelector("#sketch-status")?.textContent === "4 lines, a closed outline.", null, "a closed square");
    await page.click("#finish-sketch");
    await until(page, () => document.querySelector("#viewport").dataset.sketching !== "true", null, "the second sketch finished");
    await toLaser(page);
    await words(page, "2 parts on the bed.");
    assert.deepEqual(await listed(page), ["Sketch 1, 40 × 30 mm", "Sketch 2, 20 × 20 mm"]);
    // In the rows: Sketch 1 from (3, 3), Sketch 2 right of it from (46, 3). Sketch 2 is picked and typed to X = 20:
    // (20, 3) to (40, 23), wholly inside Sketch 1's (3, 3) to (43, 33).
    const second = '.laser-flat path.laser-flat-part[data-part]:nth-of-type(2)';
    const box = await boxOf(page, second);
    await page.mouse.click((box[0] + box[2]) / 2, (box[1] + box[3]) / 2);
    await until(page, () => document.querySelector("#properties .laser-page h2")?.textContent === "Sketch 2", null, "Sketch 2 picked");
    const typeX = async (v) => {
      await page.fill('.laser-page input[name="x"]', v);
      await page.locator('.laser-page input[name="x"]').blur();
    };
    await typeX("20");
    await warned(page, ["Sketch 1 and Sketch 2 overlap."]);
    assert.deepEqual(await page.$$eval(".laser-flat path.laser-flat-part", (ps) => ps.map((p) => p.classList.contains("laser-flat-part-warn"))), [true, true]);
    assert.deepEqual(await page.$$eval(".laser-flat path.laser-flat-part title", (ts) => ts.map((t) => t.textContent)), ["Sketch 1, cut, 40 × 30 mm, overlaps Sketch 2", "Sketch 2, cut, 20 × 20 mm, overlaps Sketch 1"]);
    await page.screenshot({ path: "e2e/laser-page-1280-overlap.png" });
    // Layers (L1c): Sketch 2 engraved on Sketch 1 is what an engraving is for: the warning goes, Sketch 2 is drawn filled,
    // the key names both layers, and the files carry them (engrave first).
    await page.selectOption('.laser-page select[data-op] >> nth=1', "engrave");
    await warned(page, []); // no overlap warning for an engraving on a cut part
    assert.equal(await page.textContent(".laser-page-words"), "2 parts on the bed.");
    assert.deepEqual(await page.$$eval(".laser-flat path.laser-flat-part", (ps) => ps.map((p) => p.getAttribute("class"))), ["laser-flat-part laser-flat-part-cut", "laser-flat-part laser-flat-part-engrave laser-flat-part-picked"]);
    const look = await page.$eval(".laser-flat path.laser-flat-part-engrave", (e) => getComputedStyle(e).fill);
    assert.notEqual(look, "none", "an engraving is drawn filled");
    assert.notEqual(look, await page.$eval(".laser-flat path.laser-flat-part-cut", (e) => getComputedStyle(e).fill), "and not as a cut part is");
    assert.deepEqual(await page.$$eval(".laser-flat text.laser-flat-key", (t) => t.map((x) => x.textContent)), ["Cut", "Engrave"]);
    assert.ok(apart(await boxOf(page, ".laser-flat text.laser-flat-key-engrave"), await boxOf(page, ".laser-flat text.laser-flat-bed-name")), "the key clear of the bed's name");
    // Each part's swatch in the list is painted as the key is.
    const paint = (sel) => page.$$eval(sel, (es) => es.map((e) => { const c = getComputedStyle(e); return e instanceof SVGElement ? [c.fill, c.stroke] : [c.backgroundColor, c.borderTopColor]; }));
    const inKey = { cut: (await paint("rect.laser-flat-part-cut"))[0], engrave: (await paint("rect.laser-flat-part-engrave"))[0] };
    // The key's cut is see-through over the wood; the list's, on the dark panel, is painted with that same mix.
    const numbers = (c) => { const n = c.match(/[\d.]+/g).map(Number); return c.startsWith("color(") ? [...n.slice(0, 3).map((v) => v * 255), n[3] ?? 1] : [...n.slice(0, 3), n[3] ?? 1]; };
    const wood = numbers(await page.$eval(".laser-page", (e) => { e.style.outlineColor = "var(--ply)"; const c = getComputedStyle(e).outlineColor; e.style.outlineColor = ""; return c; }));
    const onWood = (c) => { const [r, g, b, a] = numbers(c); return [r, g, b].map((v, i) => Math.round(v * a + wood[i] * (1 - a))); };
    const inList = await paint(".laser-page-parts .laser-page-swatch");
    for (const [i, op] of ["cut", "engrave"].entries()) {
      const [got, want] = [onWood(inList[i][0]), onWood(inKey[op][0])];
      assert.ok(got.every((v, k) => Math.abs(v - want[k]) <= 1), `${op}: ${got} in the list, ${want} in the key`);
      assert.equal(inList[i][1], inKey[op][1], `${op}'s outline`);
    }
    await page.screenshot({ path: "e2e/laser-page-1280-layers.png" });
    const layered = await save(page, "svg");
    assert.deepEqual([...layered.text.matchAll(/<g id="(\w+)">/g)].map((m) => m[1]), ["engrave", "cut"]);
    assert.match(layered.text, /<g id="engrave"><title>Engrave<\/title>\n<path id="part-[^"]+" d="M20 -3L40 -3L40 -23L20 -23Z" fill-rule="evenodd" fill="#000" stroke="none">/);
    const layeredDxf = await save(page, "dxf");
    assert.deepEqual([...layeredDxf.text.matchAll(/0\nPOLYLINE\n8\n(\w+)\n/g)].map((m) => m[1]), ["ENGRAVE", "CUT"]);
    // Kept in the project: after Design and back, still engraved. Then back to cut for the checks below.
    await page.evaluate(() => (location.hash = "#design"));
    await until(page, () => document.body.dataset.activeWorkspace === "design", null, "Design shown");
    await toLaser(page);
    await until(page, () => document.querySelectorAll(".laser-page select[data-op]")[1]?.value === "engrave", null, "the layer kept");
    await page.selectOption('.laser-page select[data-op] >> nth=1', "cut");
    await warned(page, ["Sketch 1 and Sketch 2 overlap."]);
    // At X = 43 its left side lies on Sketch 1's right side: a shared line and no shared area.
    await typeX("43");
    await warned(page, ["Sketch 1 and Sketch 2 touch: their cuts would meet."]);
    assert.deepEqual(await page.$$eval(".laser-flat path.laser-flat-part", (ps) => ps.map((p) => p.classList.contains("laser-flat-part-warn"))), [false, false]);
    // Half a mm clear: nothing to say.
    await typeX("43.5");
    await warned(page, []);
    assert.equal(await page.textContent(".laser-page-words"), "2 parts on the bed.");
    await context.close();
  });

  await check("at 375 px a tap picks a part and a finger then moves it; Turn joins the row of buttons without leaving the screen or covering Undo", async () => {
    const context = await browser.newContext({ viewport: { width: 375, height: 800 }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
    listenErrors(page, errors);
    // The sketch is drawn at desktop width (the sketch tools' own phone checks are elsewhere), then the window is a phone's.
    await page.goto(`${url}?laser#design`);
    await page.setViewportSize({ width: 1280, height: 800 });
    await sketchRectangle(page);
    await page.setViewportSize({ width: 375, height: 800 });
    await toLaser(page);
    await words(page, "1 part on the bed.");
    const part = ".laser-flat path.laser-flat-part";
    await page.locator(".laser-flat .laser-flat-bed").waitFor();
    // Zoom in on the part so a finger can take it: twice the Zoom in button, then it is found again.
    const scale0 = await scaleNow(page);
    const cdp = await context.newCDPSession(page);
    const touch = (type, at) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: at[0], y: at[1] }] });
    const middle = async () => { const b = await boxOf(page, part); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; };
    // A finger dragged across the part before it is picked slides the view, and the part stays at (3, 3).
    let at = await middle();
    await touch("touchStart", at);
    await touch("touchMove", [at[0] + 20, at[1] - 30]);
    await touch("touchMove", [at[0] + 40, at[1] - 60]);
    await touch("touchEnd", at);
    assert.equal(await page.$eval(part, (e) => e.getAttribute("d")), "M3 -3L43 -3L43 -33L3 -33Z");
    assert.equal(await scaleNow(page), scale0);
    const slid = await middle();
    closeTo(slid[0] - at[0], 40, 2, "the view slid with the finger, across");
    closeTo(slid[1] - at[1], -60, 2, "and up");
    // A tap picks it; Turn appears in the row, inside the screen and clear of Undo and Redo.
    at = slid;
    await touch("touchStart", at);
    await touch("touchEnd", at);
    await until(page, () => document.querySelector(".laser-flat")?.dataset.picked !== undefined, null, "the part picked by a tap");
    const bar = await boxOf(page, ".laser-flat-bar");
    assert.ok(bar[0] >= 0 && bar[2] <= 375, `the row of buttons ${bar} inside the screen`);
    assert.ok(apart(bar, await boxOf(page, "#undo-redo")), "the row clear of Undo and Redo");
    const turn = await page.$eval('.laser-flat-bar button[data-view="turn"]', (b) => [b.offsetWidth, b.offsetHeight]);
    assert.ok(turn[0] >= 44 && turn[1] >= 44, `Turn is a ${turn} px button`);
    assert.equal(await boxOf(page, "#properties"), null, "picking opens no sheet over the view");
    // Now the same finger moves the part: 46 px right and 46 px up is 59.9 mm each way at this zoom, landing on whole mm.
    await touch("touchStart", at);
    await touch("touchMove", [at[0] + 20, at[1] - 20]);
    await touch("touchMove", [at[0] + 46, at[1] - 46]);
    await touch("touchEnd", at);
    const [x, y] = [Math.round(3 + 46 / scale0), Math.round(3 + 46 / scale0)];
    await until(page, (d) => document.querySelector(".laser-flat path.laser-flat-part")?.getAttribute("d") === d, `M${x} ${-y}L${x + 40} ${-y}L${x + 40} ${-(y + 30)}L${x} ${-(y + 30)}Z`, `the part moved to (${x}, ${y}) by a finger`);
    await page.screenshot({ path: "e2e/laser-page-375-placed.png" });
    await context.close();
  });

  await check("in the second pane, where Laser is still shown as not built yet, no bed is drawn over the words", async () => {
    const { context, page } = await newPage("?laser&all-workspaces");
    await page.locator("#start-hint").waitFor();
    await page.click("#split-toggle");
    await page.waitForSelector("#split-choice");
    await page.selectOption("#split-choice", "laser");
    await until(page, () => document.body.dataset.split === "laser", null, "Laser in the second pane");
    await until(page, () => /Expected late 2027/.test(document.querySelector("#split-viewport .split-soon")?.textContent ?? ""), null, "the pane saying Expected late 2027");
    assert.equal(await page.evaluate(() => document.querySelector("#split-viewport").dataset.drawing), "off");
    assert.equal(await boxOf(page, "#split-viewport .laser-flat"), null, "no flat view over the words");
    // The words are what a press in the pane's middle lands on.
    const hit = await page.evaluate(() => { const r = document.querySelector("#split-viewport").getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest(".split-soon, .laser-flat")?.className; });
    assert.equal(hit, "split-soon");
    await context.close();
  });

  await check("no page errors", async () => {
    assert.deepEqual(errors, []);
  });
} finally {
  await browser.close();
  await server.close();
}
if (failed > 0) process.exit(1);
