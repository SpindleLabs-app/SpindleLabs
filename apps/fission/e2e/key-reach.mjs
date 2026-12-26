// Browser check that a key or a second press reaches only what the person is in (keyboard and click hunt 22 Dec 2026):
// - Escape in Save's name box or in History shuts that and keeps the Move behind it as typed; Tab stays in the name box
//   and Delete there leaves the design alone;
// - Ctrl+Z from a size box gives the focus back to the box, so the next Backspace is its own;
// - Space on an item of Insert presses it; Enter on a Browser row reached by keyboard picks its body, a clicked row's
//   Enter is still the open tool's (Delete on a design's tab: tabs.mjs);
// - Enter held on STL and Ctrl+S held save one file each; Ctrl+Z held still goes on;
// - Ctrl+Z with a shape half drawn drops only that shape, and Redo still brings a finished one back; in a chain of lines
//   it takes the last line; in the sketch's Create menu it does nothing;
// - copy and paste work on the body picked in the view; a double-click on a row picks it for the open Move;
// - a double-click that opens a box doesn't shut it, a drag out of it doesn't either, and a tap outside presses nothing
//   behind; Create sketch says by the pointer, on a phone too, why a curved face takes no sketch.
// Volumes by hand: 40 · 30 · 20 = 24,000 mm³. E2E_DIST names another build, ONLY one check.
import assert from "node:assert/strict";
import { chosen, launch, listenErrors, untilBodies } from "./browser.mjs";
import { preview } from "vite";
import { pinProperties } from "./properties.mjs";
import { EMPTY_TOP, screenPoint } from "./sketch-screen.mjs";
import { closePanels, insertPreset, openPanel, pickPlane, startWithBox } from "./start.mjs";

const PORT = 5181;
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
    console.log(`not ok - ${name}\n   ${e.stack.split("\n").slice(0, 8).join("\n   ")}`);
  }
  for (const c of browser.contexts()) await c.close();
}

const until = (page, fn, arg, what, timeout = 15000) => page.waitForFunction(fn, arg, { timeout }).catch(() => assert.fail(`${what}: timed out`));
async function fresh({ box = true, width = 1280, height = 800, touch = false, asks = true } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.addInitScript((asks) => {
    indexedDB.deleteDatabase("fission");
    if (!asks) return;
    // Save asks for a name in the app's own box, as in a browser with no file picker.
    Object.defineProperty(navigator, "webdriver", { get: () => false, configurable: true });
    Object.defineProperty(window, "showSaveFilePicker", { value: undefined, configurable: true });
  }, asks);
  listenErrors(page, errors);
  await page.goto(`http://localhost:${PORT}/?test-hooks#design`);
  if (box) await startWithBox(page, touch);
  else await page.locator("#start-hint").waitFor();
  return page;
}
/** No rebuild running, then a moment for anything it starts. */
async function settle(page, ms = 400) {
  await until(page, () => document.querySelector("#viewport")?.dataset.rebuilding !== "true", null, "the rebuild");
  await page.waitForTimeout(ms);
}
const focus = (page, sel) => page.evaluate((s) => document.querySelector(s).focus(), sel);
const focused = (page) => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
const design = (page) => page.evaluate(() => JSON.parse(window.fissionTest.projectText()).workspaces.design);
const items = async (page) => (await design(page))?.timeline.features.length ?? 0;
const curves = async (page) => ((await design(page))?.sketches ?? []).reduce((n, s) => n + s.curves.length, 0);
const row = (n) => `#browser [data-node="body-${n}"]`;
const moveX = (page) => page.evaluate(() => (document.getElementById("move-panel").hidden ? "shut" : document.getElementById("move-x").value));
/** Move open on Body 1 with 25 typed for X. */
async function moving(page) {
  await page.click(row(1));
  await page.click("#move");
  await until(page, () => !document.getElementById("move-panel").hidden, null, "Move open");
  await page.fill("#move-x", "25");
  await settle(page);
}
/** A sketch on XY, and `at(x, y)`: a click at that spot of it in mm. */
async function sketching(page) {
  await page.click("#create-sketch");
  await openPanel(page, "properties", false);
  await pickPlane(page, "XY", false);
  await until(page, () => document.querySelector("#viewport").dataset.sketching === "true", null, "the sketch");
  await closePanels(page, false);
  const box = await page.locator("#viewport canvas").boundingBox();
  return async (x, y) => {
    const p = screenPoint(box, [x, y, 0], EMPTY_TOP);
    await page.mouse.click(p.x, p.y);
    await page.waitForTimeout(350);
  };
}
const blur = (page) => page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
const nameBox = (page) => page.locator(".save-name").waitFor();

await check("Escape in the name box shuts the box and keeps Move as typed; Tab and Delete stay in it", async () => {
  const page = await fresh();
  await moving(page);
  await page.keyboard.press("Control+s");
  await nameBox(page);
  await page.keyboard.press("Escape");
  await settle(page);
  assert.equal(await page.locator(".save-name").count(), 0);
  assert.equal(await moveX(page), "25");
  await page.click("#move-cancel");
  await page.click(row(1));
  await page.keyboard.press("Control+s");
  await nameBox(page);
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.querySelector(".save-name").contains(document.activeElement)), true, `Tab ${i + 1}`);
  }
  await focus(page, ".save-name button");
  await page.keyboard.press("Delete");
  await settle(page);
  assert.equal(await items(page), 1);
});

await check("Escape in History shuts it and keeps Move as typed", async () => {
  const page = await fresh();
  await moving(page);
  await focus(page, "#history");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  await page.keyboard.press("Escape");
  await settle(page);
  assert.equal(await page.getAttribute("#history", "aria-expanded"), "false");
  assert.equal(await moveX(page), "25");
});

await check("Ctrl+Z from a size box leaves the focus in it, and Backspace is the box's", async () => {
  const page = await fresh();
  await pinProperties(page);
  await page.click(row(1));
  await page.fill("#width", "55");
  await page.keyboard.press("Enter");
  await settle(page, 800);
  await focus(page, "#width");
  await page.keyboard.press("Control+z");
  await until(page, () => document.querySelector("#volume")?.textContent === "24,000 mm³", null, "undone");
  await settle(page);
  assert.equal(await focused(page), "width");
  await page.keyboard.press("Backspace");
  await settle(page);
  assert.equal(await items(page), 1);
});

await check("Space on Insert's Box adds a box", async () => {
  const page = await fresh({ box: false });
  await focus(page, "#insert");
  await page.keyboard.press("Space");
  await page.waitForTimeout(200);
  await page.keyboard.press("Space");
  await untilBodies(page, 1);
});

await check("Enter on a row reached by keyboard picks its body for Move; on a clicked row it is Move's OK", async () => {
  const page = await fresh();
  await insertPreset(page, "cylinder");
  await untilBodies(page, 2);
  await moving(page);
  await focus(page, row(2));
  await page.keyboard.press("Enter");
  await settle(page);
  assert.equal(await moveX(page), "25", "still open");
  assert.equal(await page.getAttribute(row(2), "aria-current"), "true");
  await page.click(row(2)); // takes it out again; the row now has the focus of a click
  await page.keyboard.press("Enter");
  await until(page, () => document.getElementById("move-panel").hidden, null, "Move's OK");
  assert.equal(await items(page), 3, "two bodies and one Move");
});

await check("a held Enter on STL and a held Ctrl+S save once each; a held Ctrl+Z goes on", async () => {
  const page = await fresh({ asks: false }); // a file goes out with no name asked
  let files = 0;
  page.on("download", () => files++);
  const hold = async (key, times) => {
    for (let i = 0; i < times; i++) {
      await page.keyboard.down(key);
      await page.waitForTimeout(33);
    }
    await page.keyboard.up(key);
  };
  await focus(page, "#tool-export_stl");
  await hold("Enter", 25);
  await settle(page, 2500);
  assert.equal(files, 1, "STL files");
  await blur(page);
  await page.keyboard.down("Control");
  await hold("s", 25);
  await page.keyboard.up("Control");
  await settle(page, 2500);
  assert.equal(files, 2, "and one project");
  await insertPreset(page, "cylinder");
  await untilBodies(page, 2);
  await settle(page);
  await blur(page);
  await page.keyboard.down("Control");
  await hold("z", 25);
  await page.keyboard.up("Control");
  await untilBodies(page, 0, "both bodies undone by one hold");
});

await check("Ctrl+Z drops only the shape half drawn; Redo and a chain of lines work as before", async () => {
  const page = await fresh({ box: false });
  const at = await sketching(page);
  const undo = async (key = "z") => (await blur(page), await page.keyboard.press(`Control+${key}`), await settle(page));
  await page.click("#sketch-tool-rectangle");
  await at(0, 0);
  await at(20, 10);
  assert.equal(await curves(page), 4);
  await at(-20, -20);
  assert.match(await page.evaluate(() => document.getElementById("undo").title), /the shape being drawn/);
  await undo();
  assert.equal(await curves(page), 4, "the finished rectangle stays");
  assert.equal(await page.getAttribute("#sketch-tool-rectangle", "aria-pressed"), "true", "the tool stays lit");
  await undo();
  assert.equal(await curves(page), 0, "the next one takes it");
  await at(-20, -20);
  await undo("y");
  assert.equal(await curves(page), 4, "Redo with a corner clicked");
  await page.keyboard.press("Escape");
  await page.click("#sketch-tool-line");
  await at(-20, 0);
  await undo();
  assert.equal(await curves(page), 4, "a line's first click");
  await at(-20, 0);
  await at(-20, 15);
  await at(-10, 15);
  assert.equal(await curves(page), 6);
  await undo();
  assert.equal(await curves(page), 5, "a chain: its last line");
});

await check("keys in the sketch's Create menu don't act on the sketch behind it", async () => {
  const page = await fresh({ box: false });
  const at = await sketching(page);
  await page.click("#sketch-tool-rectangle");
  await at(0, 0);
  await at(20, 10);
  await page.click("#sketch-create");
  for (const key of ["Control+z", "Delete", "e"]) await page.keyboard.press(key);
  await settle(page);
  assert.equal(await curves(page), 4);
  assert.equal(await page.evaluate(() => document.querySelector("#viewport").dataset.sketching), "true");
});

await check("Ctrl+C and Ctrl+V copy the body picked in the view after Move's OK", async () => {
  const page = await fresh();
  await moving(page);
  await page.keyboard.press("Enter");
  await until(page, () => document.getElementById("move-panel").hidden, null, "Move's OK");
  await settle(page, 800);
  await page.keyboard.press("Escape");
  const v = await page.locator("#viewport canvas").boundingBox();
  await page.mouse.click(v.x + v.width / 2, v.y + v.height / 2);
  await settle(page);
  if (!(await page.locator(`${row(1)}[aria-current="true"]`).count())) await page.click(row(1));
  await page.keyboard.press("Control+c");
  await page.waitForTimeout(300);
  await page.keyboard.press("Control+v");
  await untilBodies(page, 2);
});

await check("a double-click on another body's row picks it for the open Move, which stays as typed", async () => {
  const page = await fresh();
  await insertPreset(page, "cylinder");
  await untilBodies(page, 2);
  await moving(page);
  await page.dblclick(row(2));
  await settle(page);
  assert.equal(await moveX(page), "25");
  assert.equal(await page.getAttribute(row(2), "aria-current"), "true");
});

await check("the double-click that opens Settings leaves it open; a drag out of it too; a click outside shuts it", async () => {
  const page = await fresh();
  const open = () => page.evaluate(() => document.getElementById("settings").open);
  await page.dblclick("#settings-open");
  await page.waitForTimeout(700);
  assert.equal(await open(), true, "after the double-click");
  const r = await page.locator("#settings").boundingBox();
  await page.mouse.move(r.x + r.width / 2, r.y + 20);
  await page.mouse.down();
  await page.mouse.move(r.x - 40, r.y + 20, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  assert.equal(await open(), true, "after the drag");
  await page.mouse.click(r.x - 40, r.y + 20);
  await until(page, () => !document.getElementById("settings").open, null, "shut by a click outside"); // WebKit hears the click a moment after
});

await check("a tap outside the name box shuts it and presses nothing behind it", async () => {
  const page = await fresh({ touch: true });
  await page.tap("#save");
  await nameBox(page);
  await page.waitForTimeout(700);
  const b = await page.locator("#tool-export_stl").boundingBox();
  await page.evaluate(() => {
    window.__pressed = 0;
    document.getElementById("tool-export_stl").addEventListener("click", () => window.__pressed++, true);
  });
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  await page.waitForTimeout(600);
  assert.equal(await page.locator(".save-name").count(), 0);
  assert.equal(await page.evaluate(() => window.__pressed), 0);
});

for (const [what, width, height, touch] of [["a phone", 375, 700, true], ["a wide screen", 1280, 800, false]])
  await check(`Create sketch says why a curved face takes no sketch, by the pointer or once on the phone's bar, on ${what}`, async () => {
    // At the finger the words lay over the face and the bar's plane buttons, and said again what the bar says.
    const box = touch ? ".phone-float-refused" : "#sketch-hint";
    const page = await fresh({ box: false, width, height, touch });
    await insertPreset(page, "sphere", touch);
    await untilBodies(page, 1);
    await settle(page, 800);
    await (touch ? page.tap("#create-sketch") : page.click("#create-sketch"));
    await page.waitForTimeout(500);
    const v = await page.locator("#viewport canvas").boundingBox();
    // The sphere stands clear of the three planes at the middle of its upper half.
    const tries = [[0.5, 0.35], [0.5, 0.4], [0.55, 0.42], [0.45, 0.42], [0.5, 0.5]];
    let said = "";
    for (const [x, y] of tries) {
      const at = [v.x + v.width * x, v.y + v.height * y];
      if (await page.evaluate(() => document.querySelector("#viewport").dataset.sketching === "true")) assert.fail("a plane was picked");
      await (touch ? page.touchscreen.tap(...at) : page.mouse.click(...at));
      await page.waitForTimeout(400);
      said = (await page.isVisible(box)) ? await page.textContent(box) : "";
      if (said) break;
    }
    assert.match(said, /flat|curved/i);
    if (touch) assert.equal(await page.isVisible("#sketch-hint"), false, "said once");
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${width}.png` });
    const h = await page.locator(box).boundingBox();
    assert.ok(h.x >= v.x && h.x + h.width <= v.x + v.width + 0.5, "inside the view");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    assert.equal(await page.locator(box).isHidden(), true, "gone with the tool");
  });

await check("Tab after a tool closes goes back to its button; Tab after Create sketch goes to the XY button", async () => {
  const page = await fresh();
  await page.click(row(1));
  for (const close of ["#move-ok", "#move-cancel"]) {
    await focus(page, "#move");
    await page.keyboard.press("Enter");
    await until(page, () => !document.getElementById("move-panel").hidden, null, "Move open");
    await page.fill("#move-x", "5");
    await settle(page);
    await focus(page, close);
    await page.keyboard.press("Enter");
    await until(page, () => document.getElementById("move-panel").hidden, null, "Move shut");
    await settle(page);
    await page.keyboard.press("Tab");
    assert.equal(await focused(page), "move", close);
  }
  await focus(page, "#create-sketch");
  await page.keyboard.press("Enter");
  await page.locator("#sketch-plane-XY").waitFor();
  await page.keyboard.press("Tab");
  assert.equal(await focused(page), "sketch-plane-XY");
  await page.keyboard.press("Tab");
  assert.equal(await focused(page), "sketch-plane-XZ", "then the browser's own order");
});

await check("Ctrl+S, Ctrl+O and Ctrl+D over Settings are kept from the browser; arrows move in the right-click menu and Settings' choices", async () => {
  const page = await fresh();
  await page.evaluate(() => {
    window.kept = [];
    addEventListener("keydown", (e) => e.ctrlKey && e.key !== "Control" && window.kept.push([e.key, e.defaultPrevented]));
  });
  await page.click(row(1), { button: "right" });
  await page.locator("#row-menu[open]").waitFor();
  const first = await focused(page);
  await page.keyboard.press("ArrowDown");
  assert.notEqual(await focused(page), first);
  await page.keyboard.press("ArrowUp");
  assert.equal(await focused(page), first);
  await page.keyboard.press("Escape");
  await focus(page, "#settings-open");
  await page.keyboard.press("Enter");
  await page.locator("dialog[open] [data-choice=light]").waitFor();
  for (const k of ["s", "o", "d"]) await page.keyboard.press(`Control+${k}`);
  assert.deepEqual(await page.evaluate(() => window.kept), [["s", true], ["o", true], ["d", true]]);
  assert.equal(await page.locator(".save-name").count(), 0, "nothing saved behind Settings");
  const choice = () => page.evaluate(() => [document.activeElement.dataset.choice, document.activeElement.getAttribute("aria-checked")]);
  await focus(page, "dialog[open] [data-choice=light]");
  await page.keyboard.press("ArrowRight");
  const [next, on] = await choice();
  assert.notEqual(next, "light");
  assert.equal(on, "true");
});

await browser.close();
await server.close();
assert.deepEqual(errors, [], "no page errors");
if (failed) process.exit(1);
