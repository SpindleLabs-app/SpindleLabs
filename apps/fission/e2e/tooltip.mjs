// Browser check of the instant tooltips and quick info (Ben, 2026-11-04). A mouse over a toolbar icon shows a
// box in the app's look at once (not after the browser's second), with the browser's own tooltip held back; the
// box follows the theme (light and dark); a right-click on an icon opens the quick info with the whole title, and
// Escape closes it; a right-click on the 3D view still opens the body menu with no tooltip; a finger shows no
// hover box. Run with `npm run e2e` (after `npm run build`). SHOTS=dir saves screenshots.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { launch } from "./browser.mjs";
import { preview } from "vite";
import { pinProperties } from "./properties.mjs";
import { sheetsClearFor, startWithBox } from "./start.mjs";

const server = await preview({ preview: { port: 4201, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4201/";
const browser = await launch();
const errors = [];
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
let failed = false;

async function fresh(scheme, { width = 1280, touch = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 800 }, colorScheme: scheme, hasTouch: touch, tooltips: true });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(url + "#design");
  await pinProperties(page);
  await startWithBox(page, touch);
  await sheetsClearFor(page);
  return page;
}
async function check(name, fn) {
  try {
    await fn();
    console.log(`PASS ${name}`);
  } catch (e) {
    failed = true;
    console.log(`FAIL ${name}\n  ${e.message.split("\n").join("\n  ")}`);
  }
}
const box = (page) => page.locator("#tooltip");

for (const scheme of ["dark", "light"]) {
  await check(`${scheme}: hover shows the box at once, in the theme, with the browser's own tooltip held back`, async () => {
    const page = await fresh(scheme);
    const title = await page.getAttribute("#extrude", "title");
    assert.ok(title && title.includes(": "), `Extrude has a title with a name and words: ${title}`);
    await page.hover("#extrude");
    // Within one frame or two: far under the browser's own second.
    await page.waitForSelector("#tooltip:not([hidden])", { timeout: 300 });
    assert.equal(await page.evaluate(() => document.getElementById("extrude").matches("[title]")), false, "the browser's tooltip would show too");
    assert.equal(await page.evaluate(() => document.getElementById("extrude").title), title, "yet the element still answers for its title");
    // The button says "Extrude" itself at this width, so the box says what that does, and that there is more.
    assert.match(await box(page).locator(".words").textContent(), /^Make a solid from a closed sketch/);
    assert.equal(await box(page).locator(".hint").textContent(), "Right-click for more");
    // The box wears the theme: its background is the surface token, its text the text token.
    const [bg, surface, fg, text] = await page.evaluate(() => {
      const paint = (prop, value) => {
        const d = document.createElement("div");
        d.style[prop] = value;
        document.body.append(d);
        const c = getComputedStyle(d)[prop];
        d.remove();
        return c;
      };
      const cs = getComputedStyle(document.getElementById("tooltip"));
      return [cs.backgroundColor, paint("backgroundColor", "var(--surface)"), cs.color, paint("color", "var(--text)")];
    });
    assert.equal(bg, surface);
    assert.equal(fg, text);
    // On screen, under the icon.
    const [t, i] = await Promise.all([box(page).boundingBox(), page.locator("#extrude").boundingBox()]);
    assert.ok(t.y >= i.y + i.height - 1 || t.y + t.height <= i.y + 1, "not over the icon");
    assert.ok(t.x >= 0 && t.x + t.width <= 1280, "inside the page");
    if (shots) await page.screenshot({ path: `${shots}/tooltip-${scheme}.png` });
    await page.mouse.move(5, 400);
    await page.waitForSelector("#tooltip", { state: "hidden", timeout: 300 });
    assert.equal(await page.evaluate(() => document.getElementById("extrude").matches("[title]")), true, "the title comes back as a real attribute");
    await page.context().close();
  });

  await check(`${scheme}: right-click on an icon opens the quick info, Escape closes it`, async () => {
    const page = await fresh(scheme);
    const title = await page.getAttribute("#extrude", "title");
    await page.click("#extrude", { button: "right" });
    await page.waitForSelector("#tooltip.pinned");
    assert.equal(await box(page).locator(".words").textContent(), title);
    if (shots) await page.screenshot({ path: `${shots}/quick-info-${scheme}.png` });
    await page.keyboard.press("Escape");
    await page.waitForSelector("#tooltip", { state: "hidden" });
    assert.equal(await page.getAttribute("#extrude", "title"), title);
    // Moving the mouse away from the pinned box does not close it; a click elsewhere does.
    await page.click("#extrude", { button: "right" });
    await page.mouse.move(600, 400);
    assert.equal(await box(page).isVisible(), true);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForSelector("#tooltip", { state: "hidden" });
    await page.context().close();
  });
}

await check("the top bar: a tip says what the button doesn't show, or stays away; no right-click is offered on plain words", async () => {
  const page = await fresh("dark");
  /** The box's words and hint over `sel`, null when no box shows. */
  const tip = async (sel) => {
    await page.mouse.move(5, 400);
    await page.hover(sel);
    await page.waitForTimeout(100);
    return page.evaluate(() => { const t = document.getElementById("tooltip"); return t.hidden ? null : [t.querySelector(".words").textContent, t.querySelector(".hint").textContent]; });
  };
  await page.waitForFunction(() => document.getElementById("save-status").textContent === "Saved");
  assert.equal(await tip("#save-status"), null, "Saved says so itself");
  assert.deepEqual(await tip("#workspace-menu"), ["Go to another workspace", ""]);
  assert.deepEqual(await tip("#file-menu"), ["New, Open, Save and Export", ""]);
  assert.deepEqual(await tip("#save"), ["Save the whole project as a .spindle file (Ctrl+S)", ""]);
  assert.deepEqual(await tip("#feedback-open"), ["Tell the SpindleLabs team an idea, a problem or something you like.", "Right-click for more"]);
  assert.equal(await tip("#settings-open"), null, "Settings shows its word in the rail");
  assert.deepEqual(await tip("#project-name"), ["The project's name: click to rename it", ""], "not a button: all of it at once");
  // Where a tool shows no word (a narrower window) the box gives its name.
  await page.setViewportSize({ width: 900, height: 800 });
  assert.deepEqual(await tip("#extrude"), ["Extrude", "Right-click for more"]);
  await page.context().close();
});

await check("a right-click on the body in the 3D view still opens its own menu, with no tooltip", async () => {
  const page = await fresh("dark");
  const v = page.viewportSize();
  await page.mouse.click(v.width / 2, v.height / 2, { button: "right" });
  await page.waitForTimeout(400);
  assert.equal(await box(page).isVisible(), false);
  assert.ok((await page.locator("[role=menu]:visible").count()) >= 1, "the body menu opened");
  await page.context().close();
});

await check("a right-click on a text field keeps the browser's menu and shows no quick info", async () => {
  const page = await fresh("dark");
  const field = page.locator("input:visible").first();
  if (await field.count()) {
    await field.click({ button: "right" });
    assert.equal(await box(page).isVisible(), false);
  }
  await page.context().close();
});

await check("375 px with a finger: a tap shows no hover box", async () => {
  const page = await fresh("dark", { width: 375, touch: true });
  const target = page.locator("button[title]:visible").first();
  await target.tap();
  await page.waitForTimeout(300);
  assert.equal(await box(page).isVisible(), false);
  await page.context().close();
});

await check("375 px with a finger: a tap on the sketch's greyed Delete says what to do", async () => {
  const page = await fresh("dark", { width: 375, touch: true });
  await page.evaluate(() => document.getElementById("create-sketch").click());
  await page.evaluate(() => document.getElementById("sketch-plane-XY").click());
  await page.waitForFunction(() => document.querySelector("#viewport").dataset.sketching === "true");
  await page.waitForTimeout(500);
  const bin = page.locator("#sketch-delete");
  await bin.scrollIntoViewIfNeeded();
  const b = await bin.boundingBox();
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  await page.waitForTimeout(200);
  assert.equal(await box(page).isVisible(), true);
  assert.match(await box(page).textContent(), /pick|select|click/i);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await page.context().close();
});

await browser.close();
await server.close();
if (errors.length) {
  console.log("page errors:", errors.slice(0, 5));
  failed = true;
}
process.exit(failed ? 1 : 0);
