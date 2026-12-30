// Start here in the browser (workspaces/design start-path.ts, Ben 2026-12-10): a first visit's blank design, once
// the landing page's "Start a blank design" is picked, shows three steps, sketch, extrude, export, in place of the
// empty design's card. At 1280 px with a mouse and at 375 and 320 px with taps, a person follows it from its own buttons:
// Create sketch (lit on the toolbar), the ground plane, a closed square drawn, Extrude (lit), a height, OK (or Finish
// Extrude on a phone), Export STL (lit): each step ticks itself as it is done, the file is really saved, and the last
// step says it is all done and is remembered, so a reload never shows it again. At every stage it covers none of the
// bottom bar (view controls, Undo, Redo, timeline), the Browser, the Properties pill or panel, the view cube, or the
// bar over the view on a phone (bounding boxes). ✕ closes it for good over a reload. ?demo and a browser that has
// been here never see it. On a phone it is one line above the view controls that never opens itself, says what to do in
// each tool, and lies over neither the square being drawn nor Undo, whose tap undoes (A8). Deliberate breaks: the step's tick word changed in the served app (a step that never ticks)
// and the card moved over the view controls by a stylesheet; the same checks must fail on both.
// Screenshots to E2E_SHOTS. Port 4891.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { preview } from "vite";
import { chosen, launch, listenErrors } from "./browser.mjs";
import { closePanels, openPanel, pickPlane } from "./start.mjs";

const server = await preview({ preview: { port: 4891, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4891/";
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

/**
 * A first visit's browser (`landing: true`: no key from an earlier visit), the landing page's Start picked. `breakApp`
 * changes the app's script as it is served; `css` is a stylesheet added to the page.
 */
async function firstDesign(width, height, tap, { breakApp = null, css = null } = {}) {
  const context = await browser.newContext({ landing: true, viewport: { width, height }, hasTouch: tap, isMobile: tap });
  if (breakApp) {
    await context.route(/\/assets\/index-[^/]*\.js$/, async (route) => {
      const response = await route.fetch();
      const text = await response.text();
      const body = breakApp(text);
      assert.ok(body !== text, "the break changed the app");
      await route.fulfill({ response, body });
    });
  }
  const page = await context.newPage();
  listenErrors(page, errors); // a new context's storage is empty: no project to clear, and a reload keeps the design
  await page.goto(url);
  await page.waitForFunction(() => document.getElementById("workspace")?.getAttribute("aria-busy") !== "true", null, { timeout: 60000 });
  if (css) await page.addStyleTag({ content: css });
  await (tap ? page.tap('#landing a[data-landing="start"]') : page.click('#landing a[data-landing="start"]'));
  await page.locator("#start-path").waitFor({ timeout: 20000 });
  return page;
}

const press = (page, sel, tap) => (tap ? page.tap(sel) : page.click(sel));
const until = (page, fn, arg, what, timeout = 15000) => page.waitForFunction(fn, arg, { timeout }).catch(() => assert.fail(`${what}: timed out`));
const states = (page) => page.$$eval("#start-path li", (ls) => ls.map((l) => l.dataset.state).join(","));
const ticked = (page, want, what) => until(page, (w) => [...document.querySelectorAll("#start-path li")].map((l) => l.dataset.state).join(",") === w, want, `${what}: steps ${want}`, 20000);
/** The buttons lit now (start-path.ts RING_CLASS), on screen and drawn with their ring (start-ring.css), by id. */
const ringed = (page) => page.evaluate(() => [...document.querySelectorAll(".start-ring")].filter((b) => b.getClientRects().length > 0 && getComputedStyle(b).outlineStyle === "solid").map((b) => b.id).join(","));
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("spindlelabs-settings") ?? "{}").startPath ?? "");

/** What Start here must never cover, where it is on screen now. */
const KEEP_CLEAR = ["#timeline", "#undo", "#redo", "#view-controls", "#browser", "#properties", "#properties-toggle", "#browser-toggle", ".view-cube", ".phone-float", ".solid-badge"];

/** Start here is on screen and overlaps nothing in KEEP_CLEAR that is (a box test, as the eye sees them). */
async function clear(page, what) {
  const r = await page.evaluate((sels) => {
    const box = (e) => e.getBoundingClientRect().toJSON();
    const path = document.getElementById("start-path");
    const seen = (e) => e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden" && box(e).width > 0 && box(e).height > 0;
    return { path: seen(path) ? box(path) : null, others: sels.flatMap((s) => [...document.querySelectorAll(s)].filter(seen).map((e) => ({ s, ...box(e) }))) };
  }, KEEP_CLEAR);
  assert.ok(r.path, `${what}: Start here on screen`);
  const { width, height } = page.viewportSize();
  assert.ok(r.path.left >= 0 && r.path.right <= width && r.path.top >= 0 && r.path.bottom <= height, `${what}: inside the window`);
  for (const o of r.others) {
    const apart = o.right <= r.path.left || o.left >= r.path.right || o.bottom <= r.path.top || o.top >= r.path.bottom;
    assert.ok(apart, `${what}: Start here (${Math.round(r.path.left)},${Math.round(r.path.top)} to ${Math.round(r.path.right)},${Math.round(r.path.bottom)}) covers ${o.s} (${Math.round(o.left)},${Math.round(o.top)} to ${Math.round(o.right)},${Math.round(o.bottom)})`);
  }
}

async function shot(page, name) {
  if (shots) await page.screenshot({ path: `${shots}/start-path-${name}.png` });
}

/** A closed square in the sketch being drawn, around the middle of the view (grid snap off: any four points close). */
async function square(page, tap) {
  const box = await page.locator("#viewport").boundingBox();
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height * (tap ? 0.5 : 0.6);
  for (const [dx, dy] of [[-50, -40], [50, -40], [50, 40], [-50, 40], [-50, -40]]) {
    const over = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("#start-path") != null, [cx + dx, cy + dy]);
    assert.equal(over, false, "Start here lies over the drawing");
    if (tap) await page.touchscreen.tap(cx + dx, cy + dy);
    else await page.mouse.click(cx + dx, cy + dy);
    await page.waitForTimeout(150);
  }
}

/** The whole path from its own buttons at this size, checked at every stage. */
async function follows(page, width, tap) {
  const what = `${width} px${tap ? ", taps" : ""}`;
  assert.equal(await page.isVisible("#start-hint"), false, `${what}: the empty design's card stays away`);
  assert.equal(await states(page), "now,later,later");
  assert.equal(await page.textContent("#start-path-count"), "1 of 3");
  assert.equal(await stored(page), "on", "on in this browser");
  assert.equal(await ringed(page), "create-sketch", "Create sketch lit on the toolbar");
  assert.equal(await page.getAttribute("#start-path", "data-open"), String(!tap), "open on a wide screen; one line on a phone");
  await clear(page, `${what}, blank design`);
  if (tap) {
    // Name, button and ✕ in a row, each clear of the next; again in wider letters (GitHub's machines have a wider
    // font than this check's author had: there the button lay over the name at 320 px).
    const inRow = () => page.evaluate(() => {
      const box = (q) => document.querySelector(q).getBoundingClientRect();
      const words = document.createRange();
      words.selectNodeContents(document.querySelector(".start-path-kicker"));
      const [card, name, quick, close] = [box("#start-path"), words.getBoundingClientRect(), box("#start-path-quick"), box("#start-path-close")];
      return card.left <= name.left && name.right <= quick.left && quick.right <= close.left && close.right <= card.right && name.top >= card.top && name.bottom <= card.bottom && quick.width >= 44 && quick.height >= 44;
    });
    assert.ok(await inRow(), `${what}: its button beside its name, not over it`);
    for (const [font, spacing] of [["inherit", 1.2], ["inherit", 2.4], ["DejaVu Sans, Verdana, sans-serif", 0], ["DejaVu Sans, Verdana, sans-serif", 1.2]]) {
      const wider = await page.addStyleTag({ content: `#start-path, #start-path * { letter-spacing: ${spacing}px !important; ${font === "inherit" ? "" : `font-family: ${font} !important;`} }` });
      assert.ok(await inRow(), `${what}: the same in wider letters (${font}, ${spacing} px apart)`);
      await wider.evaluate((style) => style.remove());
    }
  }
  await shot(page, `${width}-1-blank`);

  await press(page, tap ? "#start-path-quick" : "#start-path-sketch", tap);
  await until(page, () => document.getElementById("start-path")?.dataset.tool === "plane", null, "picking a plane");
  assert.match(await page.textContent("#start-path-how"), /^Pick a plane/);
  if (tap) assert.equal(await page.innerText("#start-path-toggle"), "Pick a plane: XY is the ground.", `${what}: the line says it`);
  await clear(page, `${what}, picking a plane`);
  await shot(page, `${width}-2-plane`);
  await pickPlane(page, "XY", tap);
  await until(page, () => document.querySelector("#viewport").dataset.sketching === "true", null, "sketching");
  assert.match(await page.textContent("#start-path-how"), /^Draw a closed outline/, `${what}: the words move on once the plane is picked`);
  if (tap) assert.equal(await page.innerText("#start-path-toggle"), "Draw a closed shape.", `${what}: the line too`);
  await clear(page, `${what}, sketching`);
  if (tap) await shot(page, `${width}-2b-sketch`);
  await square(page, tap);
  await ticked(page, "ticked,now,later", `${what}, a closed square`);
  assert.equal(await ringed(page), "extrude", "Extrude lit");
  await clear(page, `${what}, outline closed`);
  await shot(page, `${width}-3-closed`);

  // Extrude from Start here: at phone width from the folded line's own button.
  if (tap) assert.equal(await page.getAttribute("#start-path", "data-open"), "false", "folded while sketching");
  await press(page, tap ? "#start-path-quick" : "#start-path-extrude", tap);
  await until(page, () => document.getElementById("start-path")?.dataset.tool === "extrude", null, "Extrude open");
  await until(page, (id) => document.getElementById(id)?.classList.contains("start-ring") && getComputedStyle(document.getElementById(id)).outlineStyle === "solid", tap ? "float-finish" : "extrude-ok", "its OK lit");
  assert.equal(await ringed(page), tap ? "float-finish" : "extrude-ok", "and only it");
  if (tap) {
    // Extrude's sheet opens by itself with the distance in it: Start here makes way for it, and is back once it is shut.
    await until(page, () => document.getElementById("properties-toggle")?.getAttribute("aria-expanded") === "true", null, "Extrude's sheet up");
    assert.equal(await page.isVisible("#start-path"), false, "Start here makes way for the sheet");
    await closePanels(page, true);
  }
  await clear(page, `${what}, Extrude open`);
  if (tap) {
    assert.equal(await page.innerText("#start-path-toggle"), "Drag the arrow, then Finish Extrude.");
    await shot(page, `${width}-3b-extrude`);
  }
  if (tap) await openPanel(page, "properties", true);
  await page.fill("#extrude-distance", "10");
  await until(page, () => document.querySelector("#extrude-ok")?.disabled === false, null, "Extrude's OK on");
  if (tap) {
    await closePanels(page, true);
    await page.tap("#float-finish");
  } else await page.press("#extrude-distance", "Enter");
  await ticked(page, "ticked,ticked,now", `${what}, extruded`);
  assert.equal(await page.textContent("#start-path-count"), "3 of 3");
  assert.equal(await ringed(page), "tool-export_stl", "Export lit");
  await clear(page, `${what}, extruded`);
  await shot(page, `${width}-4-export`);

  const saved = page.waitForEvent("download", { timeout: 30000 });
  if (tap) {
    // Opened by a tap, it grows upwards and still covers nothing; the badge's check is made with it so.
    assert.equal(await page.getAttribute("#start-path", "data-open"), "false", "still one line");
    await page.tap("#start-path-toggle", { position: { x: 30, y: 22 } }); // on "Start here", left of its button
    await clear(page, `${what}, opened`);
    await shot(page, `${width}-4b-opened`);
  }
  await press(page, "#start-path-export", tap);
  assert.match((await saved).suggestedFilename(), /\.stl$/);
  await ticked(page, "ticked,ticked,ticked", `${what}, exported`);
  assert.equal(await page.getAttribute("#start-path", "data-current"), "done");
  assert.equal(await stored(page), "done", "remembered at once");
  assert.equal(await ringed(page), "");
  // The export's check came out clean: its card has nothing to add to the last word here, so it stays away.
  await page.locator('.solid-badge[data-state="solid"]').waitFor({ state: "attached" });
  assert.equal(await page.isVisible(".solid-badge"), false, "no second card over the part");
  await clear(page, `${what}, done`);
  await shot(page, `${width}-5-done`);
  // One way out: its Close, or on a phone's one line, which says the part is made, the ✕.
  const [out, other] = tap ? ["#start-path-close", "#start-path-quick"] : ["#start-path-finish", "#start-path-close"];
  assert.equal(await page.isVisible(other), false, `${other} beside ${out}`);
  if (tap) assert.equal((await page.locator("#start-path-toggle").innerText()).trim(), "You made a part");
  await press(page, out, tap);
  assert.equal(await page.isVisible("#start-path"), false, "Close puts it away");
  await page.reload();
  await page.locator("#topbar").waitFor();
  await page.waitForFunction(() => document.getElementById("workspace")?.getAttribute("aria-busy") !== "true", null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  assert.equal(await page.isVisible("#start-path"), false, "done: never again");
}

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
  for (const [width, height, tap] of [[1280, 800, false], [375, 740, true], [320, 568, true]]) {
    await check(`a first visit follows Start here from its own buttons: each step ticks as it is done, nothing covered, done for good (${width} px${tap ? ", taps" : ""})`, async () => {
      const page = await firstDesign(width, height, tap);
      try {
        await follows(page, width, tap);
      } finally {
        await page.context().close();
      }
    });
  }

  await check("at 320 × 568 Undo beside it undoes, and with the keyboard up in a tool it is away", async () => {
    const page = await firstDesign(320, 568, true);
    try {
      await page.tap("#start-path-quick");
      await pickPlane(page, "XY", true);
      await until(page, () => document.querySelector("#viewport").dataset.sketching === "true", null, "sketching");
      await page.setViewportSize({ width: 320, height: 330 });
      assert.equal(await page.isVisible("#start-path"), false, "no room for it over a keyboard");
      await page.setViewportSize({ width: 320, height: 568 });
      assert.equal(await page.isVisible("#start-path"), true);
      const undo = await page.locator("#undo").boundingBox();
      await page.touchscreen.tap(undo.x + undo.width / 2, undo.y + undo.height / 2);
      await until(page, () => document.querySelector("#viewport").dataset.sketching !== "true", null, "the tap on Undo");
      assert.equal(await page.isVisible("#start-path"), true, "and Start here still there");
    } finally {
      await page.context().close();
    }
  });

  await check("✕ closes it for good over a reload, and the empty design's card is put away with it", async () => {
    const page = await firstDesign(1280, 800, false);
    try {
      await page.click("#start-path-close");
      assert.equal(await page.isVisible("#start-path"), false);
      assert.equal(await stored(page), "closed");
      assert.equal(await page.isVisible("#start-hint"), false, "one ✕ for both");
      await page.reload();
      await page.waitForFunction(() => document.getElementById("workspace")?.getAttribute("aria-busy") !== "true", null, { timeout: 60000 });
      await page.locator("#start-hint").waitFor({ timeout: 20000 });
      assert.equal(await page.isVisible("#start-path"), false, "closed for good: the plain empty design's card instead");
    } finally {
      await page.context().close();
    }
  });

  await check("a reload part-way keeps its place; ?demo and a browser that has been here never see it", async () => {
    const page = await firstDesign(1280, 800, false);
    try {
      await page.click("#start-path-sketch");
      await pickPlane(page, "XY", false);
      await until(page, () => document.querySelector("#viewport").dataset.sketching === "true", null, "sketching");
      await square(page, false);
      await ticked(page, "ticked,now,later", "a closed square");
      await page.click("#finish-sketch");
      await page.waitForTimeout(1000); // the design saved
      await page.reload();
      await page.locator("#start-path").waitFor({ timeout: 30000 });
      assert.equal(await states(page), "ticked,now,later", "the sketch still ticked after a reload");
    } finally {
      await page.context().close();
    }
    const context = await browser.newContext({ landing: true, viewport: { width: 1280, height: 800 } });
    const demo = await context.newPage();
    listenErrors(demo, errors);
    try {
      await demo.goto(url + "?demo#design");
      await demo.waitForFunction(() => document.getElementById("workspace")?.getAttribute("aria-busy") !== "true", null, { timeout: 60000 });
      await demo.waitForTimeout(3000);
      assert.equal(await demo.isVisible("#start-path"), false, "?demo");
      assert.equal(await stored(demo), "", "?demo: nothing written");
    } finally {
      await context.close();
    }
    const old = await browser.newContext({ viewport: { width: 1280, height: 800 } }); // been here (e2e/browser.mjs pastLanding)
    const back = await old.newPage();
    listenErrors(back, errors);
    try {
      await back.goto(url + "#design");
      await back.locator("#start-hint").waitFor({ timeout: 60000 });
      assert.equal(await back.isVisible("#start-path"), false, "been here: the empty design's card, as ever");
    } finally {
      await old.close();
    }
  });

  await check("deliberate breaks: a step that never ticks, and the card over the view controls; both caught", async () => {
    const stuck = await firstDesign(1280, 800, false, { breakApp: (js) => js.replaceAll(/(["'`])ticked\1/g, "$1stuck$1") });
    try {
      await assert.rejects(follows(stuck, 1280, false), /steps ticked,now,later: timed out/);
    } finally {
      await stuck.context().close();
    }
    const over = await firstDesign(1280, 800, false, { css: "#viewport#viewport#viewport .start-path#start-path:not(#none) { top: auto; bottom: -40px; left: 200px; }" });
    try {
      await assert.rejects(clear(over, "broken"), /covers #view-controls/);
    } finally {
      await over.context().close();
    }
    const across = await firstDesign(375, 740, true, { css: "#viewport#viewport#viewport .start-path#start-path:not(#none) { bottom: 40%; }" });
    try {
      await assert.rejects(follows(across, 375, true), /over the drawing|covers/);
    } finally {
      await across.context().close();
    }
  });

  assert.deepEqual(errors, [], "no page or console errors");
} finally {
  await browser.close();
  await server.close();
}
if (failed) process.exit(1);
