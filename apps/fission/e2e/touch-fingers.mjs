// Browser check of several fingers, a palm or a thumb on the view at once, and of the phone and tablet layouts
// around the open tools (touch hunt 22 Dec 2026; the rules are in packages/viewport/src/fingers.ts). Real fingers
// through Chromium's own touch input:
// - a pinch that begins on Extrude's arrow or on a sketch's corner zooms, and leaves the distance and the corner alone;
//   a second finger once the arrow has moved is not heard; a touch the browser calls off puts the distance back;
// - with Move open, a tap on the part where Undo is about to rise picks the part and does not press Undo;
// - with a thumb resting on the timeline bar, a tap picks a face and Move's handle drags;
// - a palm landing while a pen turns the view throws nothing, and fingers and pen go on working;
// - with Measure open, a held finger opens no body menu, and closing Measure puts away the sheet it opened;
// - the +/− key turns 20 into −20 in Move, on touch screens only;
// - on an upright tablet the panels of Chamfer, Shell and Pattern stay open once something is picked;
// - a sketch at split-screen widths is no wider than the window; Print check's words stand clear of an open tool's bar;
//   Edit feature's two tick boxes are the same size, each level with its words; the print preview opens with the whole
//   print inside a phone's window; in LaserLab a second finger during a part's drag doesn't make the bed jump.
// E2E_DIST names another build, ONLY one check. Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { chosen, launch, listenErrors, untilBodies } from "./browser.mjs";
import { preview } from "vite";
import { decodePng } from "./png.mjs";
import { openSlice } from "./slice-page-lib.mjs";
import { closePanels, insertPreset, openPanel, pickPlane, startWithBox } from "./start.mjs";

const PORT = 5178;
const server = await preview({ ...(process.env.E2E_DIST ? { build: { outDir: process.env.E2E_DIST } } : {}), preview: { port: PORT, strictPort: true }, logLevel: "error" });
const browser = await launch();
const errors = [];
let failed = 0;
async function check(name, run) {
  if (!chosen(name)) return;
  const t = Date.now();
  try {
    await run();
    console.log(`ok - ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
  } catch (e) {
    failed++;
    console.log(`not ok - ${name}\n   ${e.stack.split("\n").slice(0, 12).join("\n   ")}`);
  }
  for (const c of browser.contexts()) await c.close();
}

const until = (page, fn, arg, what, timeout = 15000) => page.waitForFunction(fn, arg, { timeout }).catch(() => assert.fail(`${what}: timed out`));
const v = (page, key) => page.evaluate((k) => document.getElementById("viewport").dataset[k] ?? "", key);
const cam = (page) => page.evaluate(() => window.fissionTest.camera());
const moved = (a, b) => Math.max(...[...a.position, ...a.target].map((x, i) => Math.abs(x - [...b.position, ...b.target][i])));
const press = (page, sel) => page.evaluate((s) => document.querySelector(s).click(), sel);
const frames = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(undefined)))));
/** Waits until the camera has come to rest, and says where. */
async function rest(page) {
  let last = await cam(page);
  for (let i = 0, still = 0; i < 100; i++) {
    await page.waitForTimeout(50);
    const now = await cam(page);
    still = moved(last, now) < 1e-6 ? still + 1 : 0;
    if (still === 3) return now;
    last = now;
  }
  return assert.fail("the camera never came to rest");
}
async function fresh(width, height, { box = true, query = "", touch = true } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  listenErrors(page, errors);
  await page.goto(`http://localhost:${PORT}/?test-hooks${query}#design`);
  if (box) await startWithBox(page, touch);
  else await page.locator("#start-hint").waitFor();
  return page;
}
/** Real fingers, each with its own number: `down(1, [x, y])`, `move({ 1: [x, y] })` in steps, `up(1)`, `cancel()`. */
async function fingers(page) {
  const cdp = await page.context().newCDPSession(page);
  let down = {};
  const send = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: Object.entries(points).map(([id, [x, y]]) => ({ x, y, id: Number(id) })) });
  return {
    cdp,
    async down(id, at) {
      down = { ...down, [id]: at };
      await send("touchStart", down);
    },
    async move(to, steps = 6) {
      const from = down;
      for (let k = 1; k <= steps; k++) {
        down = { ...from };
        for (const [id, [x, y]] of Object.entries(to)) down[id] = [from[id][0] + ((x - from[id][0]) * k) / steps, from[id][1] + ((y - from[id][1]) * k) / steps];
        await send("touchMove", down);
        await frames(page);
      }
    },
    async up(id) {
      const { [id]: gone, ...left } = down;
      down = left;
      await send("touchEnd", Object.keys(left).length ? { [id]: gone } : {}); // the points it names are the ones lifted; none named, all
    },
    async cancel() {
      down = {};
      await send("touchCancel", {});
    },
  };
}
/** Where model point `p` is on screen (the view's camera sees 45° top to bottom). */
async function screen(page, p) {
  const c = await cam(page), b = await page.locator("#viewport canvas").first().boundingBox();
  const sub = (a, d) => a.map((x, i) => x - d[i]), dot = (a, d) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2];
  const cross = (a, d) => [a[1] * d[2] - a[2] * d[1], a[2] * d[0] - a[0] * d[2], a[0] * d[1] - a[1] * d[0]], unit = (a) => a.map((x) => x / Math.sqrt(dot(a, a)));
  const ahead = unit(sub(c.target, c.position)), right = unit(cross(ahead, c.up)), up = cross(right, ahead), d = sub(p, c.position), half = dot(d, ahead) * Math.tan(Math.PI / 8);
  return [b.x + ((dot(d, right) / (half * (b.width / b.height)) + 1) / 2) * b.width, b.y + ((1 - dot(d, up) / half) / 2) * b.height];
}
const overCanvas = (page, [x, y]) => page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest("#viewport canvas") !== null, [x, y]);
/** A finger's tap on model point `p`, sheets shut first. */
async function tapAt(page, p) {
  await closePanels(page, true);
  const at = await screen(page, p);
  assert.ok(await overCanvas(page, at), `[${p}] at ${at.map(Math.round)} is in the open`);
  await page.touchscreen.tap(...at);
  await frames(page);
}
/** A square sketched on XY with its corners `r` px from the middle of the view; answers that middle. */
async function square(page, r = 50) {
  await page.tap("#create-sketch");
  await pickPlane(page, "XY", true);
  await until(page, () => document.getElementById("viewport").dataset.sketching === "true", null, "sketching");
  await rest(page);
  await page.tap("#sketch-tool-rectangle");
  const b = await page.locator("#viewport canvas").first().boundingBox(), m = [b.x + b.width / 2, b.y + b.height * 0.55];
  for (const s of [-1, 1]) {
    const at = [m[0] + s * r, m[1] + s * r];
    assert.ok(await overCanvas(page, at), `the corner at ${at} is in the open`);
    await page.touchscreen.tap(...at);
    await page.waitForTimeout(400); // two taps, not a double tap
  }
  await until(page, () => (document.getElementById("viewport").dataset.sketchPoints ?? "").split(" ").length === 4, null, "a rectangle");
  return m;
}
async function extrudeOpen(page) {
  await square(page);
  await press(page, "#extrude");
  await until(page, () => document.getElementById("extrude-panel")?.hidden === false, null, "Extrude open");
  await page.evaluate(() => {
    const d = document.getElementById("extrude-distance");
    d.value = "10";
    d.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await closePanels(page, true);
  await rest(page);
  const a = (await v(page, "arrow")).split(/[ ,]/).map(Number);
  return { middle: [(a[0] + a[2]) / 2, (a[1] + a[3]) / 2], distance: () => page.inputValue("#extrude-distance") };
}
const zoomed = (page, c) => cam(page).then((now) => moved(c, now));
const sheet = (page) => page.getAttribute("#properties-toggle", "aria-expanded");

await check("a pinch begun on Extrude's arrow zooms and leaves the distance; once the arrow has moved a second finger is not heard; a touch called off puts it back", async () => {
  const page = await fresh(412, 915, { box: false });
  const { middle: [x, y], distance } = await extrudeOpen(page);
  const f = await fingers(page);
  let c = await cam(page);
  await f.down(1, [x, y]);
  await f.down(2, [x - 60, y + 160]);
  await f.move({ 1: [x - 15, y + 40], 2: [x - 45, y + 120] });
  await f.up(2);
  await f.up(1);
  await frames(page);
  assert.equal(await distance(), "10", "the pinch left the typed distance");
  assert.ok((await zoomed(page, c)) > 5, "the pinch zoomed");
  // Put back by the finger that drags the arrow itself, then a second finger.
  await rest(page);
  const at = async () => {
    const a = (await v(page, "arrow")).split(/[ ,]/).map(Number);
    return [(a[0] + a[2]) / 2, (a[1] + a[3]) / 2];
  };
  const [ax, ay] = await at();
  c = await cam(page);
  await f.down(1, [ax, ay]);
  await f.move({ 1: [ax, ay - 30] });
  const dragged = await distance();
  assert.notEqual(dragged, "10", "one finger drags the arrow");
  await f.down(2, [ax + 90, ay + 60]);
  await f.move({ 2: [ax + 90, ay - 60] });
  assert.equal(await distance(), dragged, "the second finger changes nothing");
  assert.ok((await zoomed(page, c)) < 1e-6, "nor does it turn the view");
  await f.cancel();
  await until(page, () => document.getElementById("extrude-distance").value === "10", null, "the called-off drag puts 10 back");
});

await check("a pinch begun on a sketch's corner zooms and leaves the corner; one finger still drags it", async () => {
  const page = await fresh(412, 915, { box: false });
  const [x, y] = await square(page);
  await press(page, "#sketch-tool-select");
  const before = await v(page, "sketchPoints"), c = await cam(page), f = await fingers(page);
  await f.down(1, [x + 50, y + 50]);
  await f.down(2, [x - 50, y - 45]);
  await f.move({ 1: [x + 90, y + 90], 2: [x - 90, y - 90] });
  await f.up(1);
  await f.up(2);
  await frames(page);
  assert.equal(await v(page, "sketchPoints"), before, "the square is as drawn");
  assert.ok((await zoomed(page, c)) > 5, "the pinch zoomed");
  await rest(page);
  const s = await screen(page, [...before.split(" ")[2].split(",").map(Number), 0]);
  await f.down(1, s);
  await f.move({ 1: [s[0] - 30, s[1] - 30] });
  await f.up(1);
  await until(page, (was) => document.getElementById("viewport").dataset.sketchPoints !== was, before, "one finger drags the corner");
});

await check("Move open: a tap on the part where Undo is about to rise picks the part and leaves Undo alone", async () => {
  /** Move open on an unpicked box, zoomed in as to see a detail, its sheet shut. */
  const ready = async () => {
    const page = await fresh(393, 852);
    await closePanels(page, true);
    await page.keyboard.press("Escape");
    await page.mouse.move(196, 468);
    for (let i = 0; i < 5; i++) await page.mouse.wheel(0, -120);
    await page.tap("#move");
    await until(page, () => document.getElementById("move-panel")?.hidden === false, null, "Move open");
    await closePanels(page, true);
    await rest(page);
    return page;
  };
  const picked = (page) => until(page, () => document.body.dataset.selection === "body:feature-1" && document.getElementById("properties-toggle").getAttribute("aria-expanded") === "true", null, "the box picked, the sheet up");
  let page = await ready();
  await page.touchscreen.tap(165, 358);
  await picked(page);
  await frames(page);
  const u = await page.locator("#undo").boundingBox(), at = [u.x + u.width / 2, u.y + u.height / 2];
  await page.context().close();
  page = await ready();
  assert.ok(await overCanvas(page, at), "before the tap the part is there, not Undo");
  await page.evaluate(() => document.getElementById("undo").addEventListener("click", () => (document.body.dataset.undoPressed = "yes")));
  await page.touchscreen.tap(...at);
  await picked(page);
  await page.waitForTimeout(900); // the longest a tap's click is waited for (fingers.ts TAP_CLICK_MS), and more
  assert.equal(await page.evaluate(() => document.body.dataset.undoPressed ?? ""), "", "the same tap did not press Undo");
  assert.equal(await page.evaluate(() => document.getElementById("move-panel").hidden), false, "Move is still open");
  // A tap on Undo itself still works: it closes Move or takes the box back, either way it is pressed.
  await page.tap("#undo");
  assert.equal(await page.evaluate(() => document.body.dataset.undoPressed ?? ""), "yes", "a tap on Undo presses it");
});

await check("with a thumb resting on the timeline bar a tap picks a face and Move's handle drags", async () => {
  const page = await fresh(800, 1280);
  await closePanels(page, true);
  await page.keyboard.press("Escape");
  const f = await fingers(page), bar = await page.locator("#timeline").boundingBox(), thumb = [bar.x + bar.width - 30, bar.y + bar.height / 2];
  await f.down(9, thumb);
  const front = await screen(page, [20, 0, 10]);
  await f.down(1, front);
  await f.up(1);
  await until(page, () => document.body.dataset.selection === "face:feature-1/front", null, "the front face picked");
  await f.up(9);
  await press(page, "#move");
  await page.waitForTimeout(400);
  if ((await v(page, "moveHandles")) === "") await tapAt(page, [20, 0, 10]);
  await until(page, () => (document.getElementById("viewport").dataset.moveHandles ?? "") !== "", null, "Move's handles");
  await closePanels(page, true);
  const c = await rest(page), said = (await v(page, "moveHandles")).split(" "), z = said[said.indexOf("z") + 1].split(",").map(Number);
  await f.down(9, thumb);
  await f.down(1, z);
  await f.move({ 1: [z[0], z[1] - 40] });
  await f.up(1);
  await f.up(9);
  await until(page, () => Number(document.getElementById("move-z").value) > 0, null, "the handle raised the box");
  assert.ok((await zoomed(page, c)) < 1e-6, "and the view stayed put");
});

await check("a palm landing while a pen turns the view throws nothing; finger, pinch and pen then all work", async () => {
  const page = await fresh(800, 1280), f = await fingers(page);
  await rest(page);
  const pen = (type, x, y, buttons) => f.cdp.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons, pointerType: "pen", clickCount: 1 });
  const works = async (what, run) => {
    const c = await cam(page);
    await run();
    await frames(page);
    assert.ok((await zoomed(page, c)) > 1, `${what} moves the view`);
    await page.waitForTimeout(400); // the next press is no double tap
  };
  const before = errors.length;
  for (const palmFirst of [true, false]) {
    await works("the pen", async () => {
      await pen("mousePressed", 400, 300, 1);
      await pen("mouseMoved", 430, 300, 1);
      await f.down(1, [250, 900]);
      await f.move({ 1: [255, 905] }, 2);
      if (palmFirst) await f.up(1);
      await pen("mouseMoved", 480, 300, 1);
      await pen("mouseReleased", 480, 300, 0);
      if (!palmFirst) await f.up(1);
    });
    await works("a finger", async () => {
      await f.down(5, [300, 700]);
      await f.move({ 5: [360, 720] });
      await f.up(5);
    });
    await works("a pinch", async () => {
      await f.down(6, [300, 700]);
      await f.down(7, [500, 700]);
      await f.move({ 6: [250, 700], 7: [550, 700] });
      await f.up(6);
      await f.up(7);
    });
  }
  assert.deepEqual(errors.splice(before), [], "no errors");
});

await check("Measure open on a phone: a held finger opens no menu, and closing it puts its sheet away", async () => {
  const page = await fresh(375, 667);
  await closePanels(page, true);
  await page.tap("#inspect-menu");
  await page.tap("#inspect-measure");
  await rest(page);
  const f = await fingers(page), at = await screen(page, [20, 15, 20]);
  await f.down(1, at);
  await page.waitForTimeout(900); // HOLD_MS is 500
  await f.up(1);
  assert.equal(await page.evaluate(() => [...document.querySelectorAll("dialog[open], [role=menu]")].filter((m) => m.checkVisibility()).length), 0, "no body menu over Measure");
  await tapAt(page, [20, 0, 10]);
  await until(page, () => document.getElementById("properties-toggle").getAttribute("aria-expanded") === "true", null, "Measure's numbers in the sheet");
  await page.tap("#measure-close");
  await until(page, () => document.getElementById("properties-toggle").getAttribute("aria-expanded") === "false", null, "the sheet put away");
  // One the person opened is left as it was.
  await openPanel(page, "properties", true);
  await press(page, "#inspect-measure");
  await until(page, () => document.getElementById("measure-panel")?.hidden === false, null, "Measure open");
  await page.tap("#measure-close");
  await frames(page);
  assert.equal(await sheet(page), "true", "a sheet the person opened stays");
});

for (const [width, height, touch] of [[375, 667, true], [1280, 800, false]]) await check(`${width} px: Move's +/− key ${touch ? "turns 20 into −20 and back" : "is not shown with a mouse"}`, async () => {
  const page = await fresh(width, height, { box: false, touch });
  await insertPreset(page, "box", touch, true);
  await until(page, () => document.getElementById("move-panel")?.hidden === false, null, "Move open");
  if (!touch) return assert.equal(await page.locator("#move-panel .sign-key").isVisible(), false);
  await openPanel(page, "properties", true);
  await page.tap("#move-x");
  await page.fill("#move-x", "20");
  await page.tap("#move-panel .sign-key");
  assert.equal(await page.inputValue("#move-x"), "-20");
  assert.equal(await page.evaluate(() => document.activeElement?.id), "move-x", "the box keeps the focus, so the keyboard stays up");
  // At its full size: a pressed button is drawn a little smaller for a moment (motion.css).
  await until(page, () => document.querySelector("#move-panel .sign-key").getAnimations().length === 0, null, "the press drawn");
  const key = await page.locator("#move-panel .sign-key").boundingBox();
  assert.ok(key.width >= 44 && key.height >= 44 && key.x >= 0 && key.x + key.width <= width, `a finger's size and on the screen (${JSON.stringify(key)})`);
  await page.tap("#float-finish");
  await until(page, () => document.getElementById("move-panel").hidden, null, "Move finished");
  await until(page, () => /"x":\s*-20\b/.test(window.fissionTest.projectText()), null, "the move kept is −20 along X");
});

await check("an upright tablet: Chamfer, Shell and Pattern keep their size box and OK once something is picked", async () => {
  for (const [tool, menu, p, box] of [["chamfer", "modify-menu", [20, 0, 20], "#chamfer-distance"], ["shell", "modify-menu", [20, 15, 20], "#shell-thickness"], ["pattern", "create-menu", [20, 15, 20], "#pattern-spacing"]]) {
    const page = await fresh(800, 1180, { query: "&chamfer&shell&pattern" });
    await page.tap(`#${menu}`);
    await page.tap(`#${menu}-${tool}`);
    await rest(page);
    await page.touchscreen.tap(...(await screen(page, p)));
    await page.waitForTimeout(600);
    for (const sel of [box, `#${tool}-ok`]) assert.ok(await page.isVisible(sel), `${tool}: ${sel} in sight after the pick`);
    await page.context().close();
  }
});

await check("a sketch at split-screen widths is no wider than the window", async () => {
  const page = await fresh(694, 800, { box: false });
  await page.tap("#create-sketch");
  await pickPlane(page, "XY", true);
  await until(page, () => document.getElementById("viewport").dataset.sketching === "true", null, "sketching");
  for (const width of [641, 694, 721, 760]) {
    await page.setViewportSize({ width, height: 800 });
    await frames(page);
    const wide = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, window: innerWidth, dimension: document.getElementById("sketch-tool-dimension").getBoundingClientRect().right }));
    assert.ok(wide.page <= width && wide.window === width && wide.dimension <= width, `${width} px: ${JSON.stringify(wide)}`);
  }
});

await check("Print check's words stand clear of an open tool's bar on a phone", async () => {
  const page = await fresh(375, 667);
  await closePanels(page, true);
  await page.tap("#inspect-menu");
  await page.locator("#inspect-menu-menu").getByText("Print check").first().tap();
  await until(page, () => !!document.querySelector(".overlay-legend:not([hidden])")?.textContent, null, "Print check's words");
  for (const open of ["#move", "#extrude", "#create-sketch"]) {
    await press(page, open);
    await until(page, () => document.getElementById("phone-float")?.checkVisibility(), null, `${open}'s bar`);
    await closePanels(page, true);
    const apart = await page.evaluate(() => document.querySelector(".overlay-legend").getBoundingClientRect().top - document.getElementById("phone-float").getBoundingClientRect().bottom);
    assert.ok(apart >= 0, `${open}: the words start ${apart} px below the bar`);
    await page.locator("#phone-float").getByText("Cancel").tap();
  }
});

await check("Edit feature's Distance, Flip and Ends are each a finger tall, on one line each, their left and right edges level", async () => {
  const page = await fresh(393, 852, { box: false });
  await extrudeOpen(page);
  await page.tap("#float-finish");
  await untilBodies(page, 1);
  await closePanels(page, true);
  const id = await page.$$eval("#timeline [data-item]", (l) => l.map((x) => x.dataset.item).find((x) => x.startsWith("feature")));
  await page.tap(`#timeline [data-item="${id}"]`);
  await closePanels(page, true);
  await page.tap(`#timeline [data-more="${id}"]`);
  await page.tap("#row-menu-edit");
  await until(page, () => document.getElementById("edit-ends") !== null, null, "Edit feature");
  await openPanel(page, "properties", true);
  const [distance, flip, ends] = await page.evaluate(() => ["#edit-height", ".extrude-flip:has(#edit-flip)", "#edit-ends"].map((s) => {
    const r = document.querySelector(s).getBoundingClientRect();
    return { left: r.left, right: r.right, height: r.height, middle: r.top + r.height / 2 };
  }));
  for (const [name, r] of Object.entries({ distance, flip, ends })) assert.ok(r.height >= 44, `${name} is ${r.height} px tall`);
  assert.ok(Math.abs(distance.middle - flip.middle) < 1, `Flip beside the distance: ${distance.middle} and ${flip.middle}`);
  assert.ok(Math.abs(distance.left - ends.left) < 1 && Math.abs(flip.right - ends.right) < 1, `level edges: ${distance.left}, ${ends.left}; ${flip.right}, ${ends.right}`);
});

await check("the print preview opens with the whole print inside a phone's window", async () => {
  const page = await fresh(375, 667);
  await openSlice(page, true);
  await page.tap("#slice-page-preview");
  await until(page, () => Number(document.querySelector("#print-preview-view canvas")?.dataset.frames ?? 0) > 0, null, "the preview drawn", 60000);
  await page.waitForTimeout(800);
  await page.addStyleTag({ content: "#print-preview > :not(#print-preview-view) { visibility: hidden !important }" });
  await frames(page);
  const { width, height, data } = decodePng(await page.screenshot({ scale: "css" })), channels = data.length / width / height;
  // The print is orange or red; the page and its bed are blue and grey.
  const print = (x, y) => {
    const i = channels * (y * width + x);
    return data[i] - data[i + 2] > 60;
  };
  let left = width, right = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (print(x, y)) (left = Math.min(left, x)), (right = Math.max(right, x));
  assert.ok(right - left > width / 3, `a print is drawn (${left} to ${right})`);
  assert.ok(left > 4 && right < width - 5, `clear of both sides: columns ${left} to ${right} of ${width}`);
});

await check("LaserLab: a second finger during a part's drag doesn't make the bed jump", async () => {
  const page = await fresh(412, 915, { box: false, query: "&laser" });
  await square(page);
  await press(page, "#finish-sketch");
  await until(page, () => document.getElementById("viewport").dataset.sketching !== "true", null, "the sketch finished");
  await page.evaluate(() => (location.hash = "#laser"));
  await until(page, () => document.body.dataset.activeWorkspace === "laser" && document.querySelector(".laser-flat path.laser-flat-part"), null, "the bed");
  await closePanels(page, true);
  await page.waitForTimeout(400);
  const flat = () => page.evaluate(() => {
    const bed = document.querySelector(".laser-flat"), r = bed.querySelector("path.laser-flat-part").getBoundingClientRect();
    return { scale: Number(bed.dataset.scale), at: [r.x + r.width / 2, r.y + r.height / 2], dragging: bed.dataset.dragging ?? bed.dataset.moving ?? "" };
  });
  const { at: [x, y] } = await flat(), f = await fingers(page);
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(400);
  await f.down(1, [x, y]);
  await f.move({ 1: [x + 50, y - 50] });
  assert.notEqual((await flat()).at[0], x, "one finger drags the part");
  await f.down(2, [x - 40, y + 70]);
  const { scale } = await flat();
  await f.move({ 1: [x + 51, y - 50] }, 1);
  // 1 px on a spread of about 150 px is under 1 %; the jump was tens of per cent.
  const jump = Math.abs((await flat()).scale / scale - 1);
  await f.cancel();
  assert.ok(jump < 0.03, `1 px changed the zoom by ${(100 * jump).toFixed(0)} %`);
});

await browser.close();
await server.close();
assert.deepEqual(errors, [], "no page errors");
if (failed) process.exit(1);
