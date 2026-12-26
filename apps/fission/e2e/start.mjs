// A new project starts empty (U0c, the owner's ask): checks that need a
// part to work on add one first, as a person would, with Insert ▾ (U0d).

import { pinProperties } from "./properties.mjs";

/**
 * Adds a preset as a new body by Insert ▾ (`kind`: box, cylinder, sphere, l-bracket, plate, slot, star). It starts in
 * Move with only it picked (Ben, 2026-11-04): unless `keepMove`, that Move is cancelled once it opens, nothing moved,
 * so a check that starts from a part begins with no tool open, as before (insert.mjs checks the Move itself).
 */
export async function insertPreset(page, kind = "box", tap = false, keepMove = false) {
  const press = (sel) => (tap ? page.tap(sel) : page.click(sel));
  await press("#insert");
  await press(`#insert-${kind}`);
  if (keepMove) return;
  await page.waitForFunction(() => document.getElementById("move-panel")?.hidden === false, null, { timeout: 30000 });
  await page.evaluate(() => document.getElementById("move-cancel").click());
  await page.waitForFunction(() => document.getElementById("move-panel")?.hidden === true && document.getElementById("properties-toggle")?.getAttribute("aria-expanded") !== "true", null, { timeout: 10000 });
}

/**
 * The part most checks start from: the 40 × 30 × 20 mm box (V = 40 · 30 · 20
 * = 24,000 mm³), inserted into the empty design a fresh page opens with
 * (its hint showing says it is empty) and built.
 */
export async function startWithBox(page, tap = false) {
  await page.locator("#start-hint").waitFor();
  await insertPreset(page, "box", tap);
  await page.waitForFunction(() => document.querySelector("#volume")?.textContent === "24,000 mm³");
}

/** Changes the part's shape with the properties' Shape choice (the toolbar's shape buttons until U0d). */
export async function chooseShape(page, kind) {
  await pinProperties(page);
  await openPanel(page, "properties"); // phone: the Properties sheet opens with its toggle (U5)
  await page.selectOption("#shape", kind);
}

/**
 * Reloads to a new, empty project, as every load starts (U0c). The open
 * project is stored first: a reload while a change still waits puts it back
 * from the unsaved-change journal (main.ts), and the hint stays hidden (CI
 * runs 40138678915 and 40141969867).
 */
export async function reloadEmpty(page) {
  await page.waitForFunction(() => document.querySelector("#save-status")?.dataset.state === "saved");
  await page.reload();
  await page.locator("#start-hint").waitFor();
}

/**
 * File ▾ (U0f2a): chooses item `id` (start-fresh for New, open, file-save,
 * file-export-stl), as a person would, by a click or a tap on File ▾ and
 * then on the item.
 */
export async function chooseFile(page, id, tap = false) {
  const press = (sel) => (tap ? page.tap(sel) : page.click(sel));
  await press("#file-menu");
  await openFold(page, `#${id}`, press);
  await press(`#${id}`);
}
/** Opens the row item `sel` of an open menu is behind, if it is behind one (File's More, the workspaces' Coming later), as a person would. */
export async function openFold(page, sel, press) {
  const fold = await page.$eval(sel, (b) => b.closest(".menu-button-folded[hidden]")?.previousElementSibling.id ?? null);
  if (fold !== null) await press(`#${fold}`);
}

/** File ▾'s item `id` as the menu shows it now, [off, tooltip], read with the menu open and the menu closed again. */
export async function fileItem(page, id) {
  await page.click("#file-menu");
  const state = await page.$eval(`#${id}`, (b) => [b.getAttribute("aria-disabled") === "true", b.title]);
  await page.click("#file-menu");
  return state;
}

/**
 * DESIGN ▾ (U0f2b): shows workspace `id` (design, image, laser…) by its
 * item in the workspace button's menu, as a person would, by a click or a
 * tap on the button and then on the item. A workspace the menu doesn't list
 * (the public app lists Design and Slice only, src/listed-workspaces.ts) is
 * opened by its link instead, as it still can be. Slice's item opens Slice
 * for printing, not a workspace: e2e/workspace-list.mjs checks it.
 */
export async function switchTo(page, id, tap = false) {
  const press = (sel) => (tap ? page.tap(sel) : page.click(sel));
  const item = `#workspace-menu-menu [data-workspace="${id}"]`;
  await press("#workspace-menu");
  if ((await page.locator(item).count()) > 0) {
    await openFold(page, item, press);
    return press(item);
  }
  await page.keyboard.press("Escape");
  await page.evaluate((hash) => (location.hash = hash), `#${id}`);
  await page.waitForFunction((want) => document.body.dataset.activeWorkspace === want, id);
}

/**
 * Phone layout (U5): Properties and Browser are sheets over the view, closed
 * until their toggle (#properties-toggle, #browser-toggle) is pressed, and
 * opening one closes the other. Opens sheet `which` ("properties" or
 * "browser") as a person would, pressing its toggle only if the sheet is
 * closed. A no-op where there is no toggle (wide screens).
 */
export async function openPanel(page, which, tap) {
  tap ??= await page.evaluate(() => navigator.maxTouchPoints > 0); // a touch context taps, a mouse one clicks
  const toggle = `#${which}-toggle`;
  if (!(await page.isVisible(toggle))) return;
  await pressUntil(page, toggle, "true", tap);
}

/**
 * Presses sheet toggle `toggle` until its aria-expanded is `want`, as a person
 * taps again when a sheet didn't move. Reading the state and then pressing is
 * a race: the app opens and closes the Properties sheet by itself as tools
 * start and end, so a sheet read as open can shut just before the press lands
 * and the press opens it again (extrude-drag at 375 px, merge queue
 * 2026-10-29: 30 s waiting for a state that never came). Each press waits up
 * to 5 s; a press that needed repeating is logged, and three that change
 * nothing fail with the state seen.
 */
export async function pressUntil(page, toggle, want, tap) {
  const state = () => page.getAttribute(toggle, "aria-expanded");
  for (let press = 1; press <= 3; press++) {
    if ((await state()) === want) {
      if (press > 1) console.log(`  note: ${toggle} needed ${press - 1} presses to be ${want === "true" ? "open" : "shut"}`);
      return;
    }
    await (tap ? page.tap(toggle) : page.click(toggle));
    const done = await page.waitForFunction(([t, w]) => document.querySelector(t)?.getAttribute("aria-expanded") === w, [toggle, want], { timeout: 5000 }).then(() => true, () => false);
    if (done) {
      if (press > 1) console.log(`  note: ${toggle} needed ${press} presses to be ${want === "true" ? "open" : "shut"}`);
      return;
    }
  }
  throw new Error(`${toggle}: 3 presses and still aria-expanded="${await state()}", not "${want}"`);
}

/** Closes whichever phone sheet is open (Properties, Browser) by pressing its toggle, so the view is clear to tap. A no-op where there are no toggles. */
export async function closePanels(page, tap) {
  tap ??= await page.evaluate(() => navigator.maxTouchPoints > 0);
  for (const which of ["properties", "browser"]) {
    const toggle = `#${which}-toggle`;
    if ((await page.isVisible(toggle)) && (await page.getAttribute(toggle, "aria-expanded")) === "true") await pressUntil(page, toggle, "false", tap);
  }
  // A sheet that stayed open (TestLab's on a phone) had the view framed above it; the camera moves back a frame after
  // it shuts (UI review R2b), so screen points worked out from the camera are right only once that has happened.
  await page.waitForFunction(() => document.querySelector("#viewport")?.dataset.viewCover === undefined, null, { timeout: 5000 });
  // …and what the view says of its screen (arrows, handles) is said again in the frames after that.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(undefined)))));
}

/**
 * Phone layout (U5): Properties and Browser are sheets that cover part of
 * the view, so a person closes the open one before reaching what it covers
 * (the timeline, Undo and Redo docked in the view, the View buttons), and
 * opens Properties before using a control in it (a size box, the sketch's
 * and Extrude's buttons). Makes `page.tap`, `page.click`, `page.fill`,
 * `page.check`, `page.uncheck` and `page.selectOption` do that first, so a long check need
 * not repeat closePanels / openPanel before each press. `covered` are the
 * selector prefixes of what a sheet covers. A no-op where there are no
 * toggles (wide screens).
 */
export function sheetsClearFor(page, covered = ["#timeline", "#undo", "#redo", "#view-controls", "[data-view"]) {
  const orig = {};
  for (const m of ["tap", "click", "fill", "check", "uncheck", "selectOption"]) orig[m] = page[m].bind(page);
  const inProperties = (sel) => typeof sel === "string" && page.evaluate((s) => !!document.querySelector(s)?.closest("#properties"), sel).catch(() => false);
  for (const m of ["tap", "click", "fill", "check", "uncheck", "selectOption"]) {
    page[m] = async (sel, ...rest) => {
      if (typeof sel === "string" && (await page.isVisible("#properties-toggle"))) {
        if (["tap", "click"].includes(m) && covered.some((p) => sel.startsWith(p))) {
          await closePanels(page, m === "tap");
          // The assistant is a sheet too at phone width (a person closes it from Menu ▸ AI): shut it the same way.
          await page.evaluate(() => {
            const a = document.getElementById("assistant");
            if (a && !a.hidden && matchMedia("(max-width: 640px)").matches) document.getElementById("assistant-toggle")?.click();
          });
        }
        else if (await inProperties(sel)) await openPanel(page, "properties", m === "tap");
        else {
          // Something in the assistant's sheet, shut earlier by this wrapper (or never opened): open it as Menu ▸ AI does.
          await page.evaluate((x) => {
            const a = document.getElementById("assistant");
            if (a?.hidden && document.querySelector(x)?.closest("#assistant") && matchMedia("(max-width: 640px)").matches) document.getElementById("assistant-toggle")?.click();
          }, sel);
        }
      }
      return orig[m](sel, ...rest);
    };
  }
  // A press or move in the view itself: an open sheet covers part of the view, so it is closed first, as a person would to reach the face under it.
  // A sheet that stays open (TestLab's set-up, UI review R2) has the part framed above it (R2b) and stays open while
  // faces are picked there (R2c): a press above it leaves it open, as a person's would (shutting it would move the part
  // out from under a point aimed with it open).
  for (const [obj, name] of [[page.touchscreen, "tap"], [page.mouse, "click"], [page.mouse, "down"], [page.mouse, "move"]]) {
    const was = obj[name].bind(obj);
    obj[name] = async (...args) => {
      const above = typeof args[0] === "number" && (await page.evaluate(([x, y]) => document.querySelector("#properties[data-sheet-stays]") !== null && !document.elementFromPoint(x, y)?.closest("#properties"), args));
      if (!above && (await page.isVisible("#properties-toggle"))) await closePanels(page, name === "tap");
      return was(...args);
    };
  }
  return page;
}

/**
 * Chooses sketch tool `kind` as a person would: by its button on the sketch toolbar, or, for a shape with none of its own
 * (Tangent arc, Project, a slot…), by its row in Draw ▾, opening the row that holds it first.
 */
export async function sketchTool(page, kind, tap) {
  tap ??= await page.evaluate(() => navigator.maxTouchPoints > 0);
  const press = (sel) => (tap ? page.tap(sel) : page.click(sel));
  if ((await page.locator(`#sketch-tool-${kind}`).count()) > 0) return press(`#sketch-tool-${kind}`);
  await press("#sketch-create");
  const group = await page.$eval(`#sketch-menu-${kind}`, (r) => r.closest(".sketchbar-submenu")?.previousElementSibling.id ?? null);
  // With a mouse, coming to the row already opens its menu (a press would shut it again).
  if (group !== null) await (tap ? page.tap(`#${group}`) : page.hover(`#${group}`));
  await press(`#sketch-menu-${kind}`);
}
/** Whether `kind` is the sketch tool in use: its button pressed, or, with none of its own, its row in Draw ▾ ticked and Draw ▾ lit. */
export const sketchToolOn = (page, kind) =>
  page.evaluate((k) => {
    const button = document.getElementById(`sketch-tool-${k}`);
    if (button) return button.getAttribute("aria-pressed") === "true";
    return document.getElementById(`sketch-menu-${k}`).getAttribute("aria-checked") === "true" && document.getElementById("sketch-create").classList.contains("sketchbar-menu-holds");
  }, kind);

/** Turns sketch grid snap on. On a phone its box is in the Properties sheet: opened for the tap and closed again, leaving the view clear to draw in (a no-op beyond that where there are no toggles). */
export async function gridSnapOn(page) {
  await openPanel(page, "properties");
  await page.check("#sketch-grid-snap");
  await closePanels(page);
}

/**
 * Picks a sketch plane after Create sketch: on the bar over the view at phone width (phone-float.ts, Ben's iPhone notes
 * 10-28: the plane prompt no longer opens the Properties sheet), else the sketch panel's button.
 */
export async function pickPlane(page, id = "XY", tap) {
  tap ??= await page.evaluate(() => navigator.maxTouchPoints > 0);
  await page.locator(`#float-plane-${id}:visible, #sketch-plane-${id}:visible`).first().waitFor();
  const sel = (await page.isVisible(`#float-plane-${id}`)) ? `#float-plane-${id}` : `#sketch-plane-${id}`;
  await (tap ? page.tap(sel) : page.click(sel));
}

/** An end chosen in Extrude's or Edit feature's Ends list (`list` its id), with the Properties sheet opened first on a phone. */
export async function pickEnd(page, list, end) {
  await openPanel(page, "properties");
  await page.selectOption(`#${list}`, end);
}
/** Extrude has a profile the kernel finds closed: it can be extruded once it has a distance. */
export const PROFILE_READY = () => document.querySelector("#extrude-panel:not([hidden])")?.dataset.closed === "true";
/** A tick in the sketch panel's Snapping block put on or off: `id` "sketch-shape-snap" (corners and edges) or "sketch-grid-snap". */
export async function setSnap(page, id, on, tap = false) {
  await openPanel(page, "properties", tap);
  await page.setChecked(`#${id}`, on);
  await closePanels(page, tap);
}
/**
 * Modify ▾ > Mirror of the bodies already picked, across `plane` ("xy", "xz", "yz" or "construct-feature-2"), and OK
 * (the bar over the view's Finish on a phone). `before` runs once the plane is chosen, the mirror image drawn.
 */
export async function mirrorAcross(page, plane, tap = false, before = async () => {}) {
  const press = (sel) => (tap ? page.tap(sel) : page.click(sel));
  await press("#modify-menu");
  await press("#modify-menu-mirror");
  await page.locator(`#mirror-plane-${plane}`).waitFor({ state: "visible" });
  await press(`#mirror-plane-${plane}`);
  await page.waitForFunction(() => document.getElementById("copy-ok")?.disabled === false);
  await before();
  await press((await page.isVisible("#copy-ok")) ? "#copy-ok" : "#float-finish");
  await page.waitForFunction(() => document.getElementById("copy-panel")?.hidden === true);
}

/**
 * Off the home screen to the design, as a person goes: "Back to …" when something is open, New project when nothing is
 * (an untouched design has no Back).
 */
export async function leaveHome(page, tap = false) {
  await page.locator('#home-card:not([hidden]), #home-status:not(:empty), #home-items .home-row').first().waitFor({ state: "visible", timeout: 40000 }); // the list is in
  const to = (await page.isVisible("#home-close")) ? "#home-close" : "#home-new";
  await (tap ? page.tap(to) : page.click(to));
  await page.locator("#home").waitFor({ state: "hidden" });
}

/** Presses Rename or Delete (`act`) in project `id`'s "…" menu on the home screen. */
export async function homeMenu(page, id, act) {
  await page.click(`#home-items .home-row[data-id="${id}"] .home-more`);
  await page.click(`#home-items .home-row[data-id="${id}"] [data-act="${act}"]`);
}
