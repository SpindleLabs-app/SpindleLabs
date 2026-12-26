// Typing goes where the person is looking (beginner rework A7 and A10, 22 December 2026). A number box pressed for the
// first time selects its number, so what is typed replaces it (a part was silently 107 mm tall: "10" typed into a 7);
// a second press puts the cursor where it is pressed, and a name box is never selected whole. With a tool open, digits,
// the minus, the point and Enter reach the tool wherever the last press was: straight after E, after a press on the
// view, after a button or a list in its panel (Enter after Through all turned it off again). A tool opens with its
// panel at the top. On a phone Enter in Width goes on to Height. In the real app with a mouse at 1280 px and with taps
// at 393 px. Port 4880.
import assert from "node:assert/strict";
import { preview } from "vite";
import { chosen, launch, listenErrors } from "./browser.mjs";
import { Walker } from "./click-guard-lib.mjs";
import { closePanels, openPanel, pickPlane, PROFILE_READY, startWithBox } from "./start.mjs";

const server = await preview({ preview: { port: 4880, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4880/?combine&test-hooks#design";
const errors = [];
const browser = await launch();

async function open(tap) {
  const context = await browser.newContext(tap ? { viewport: { width: 393, height: 760 }, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 700 } });
  const page = await context.newPage();
  listenErrors(page, errors);
  await page.goto(url);
  await page.locator("#start-hint").waitFor({ timeout: 60000 });
  return { page, w: new Walker(page, { tap }) };
}
/** Chooses `value` in the list `sel` as a mouse does: pressed first, so its keys go back to the tool. */
async function byMouse(page, sel, value) {
  await page.click(sel);
  await page.selectOption(sel, value);
}
const value = (page, sel) => page.$eval(sel, (e) => e.value);
const becomes = (page, sel, want, what) =>
  page.waitForFunction(([s, v]) => document.querySelector(s)?.value === v, [sel, want], { timeout: 5000 }).catch(async () => assert.fail(`${what}: ${sel} reads "${await value(page, sel).catch(() => "nothing")}", not "${want}"`));
/** Presses `sel` at its middle or, `end`, at the right of its text, as a finger lands. */
async function pressBox(page, sel, tap, end = true) {
  const b = await page.locator(sel).boundingBox();
  const at = { x: end ? b.width - 6 : 4, y: b.height / 2 };
  await (tap ? page.tap(sel, { position: at }) : page.click(sel, { position: at }));
}
/** A 10 mm square drawn on the ground with typed sizes, still open. */
async function square(w, from = [0, 0, 0]) {
  await w.page.click("#create-sketch");
  await pickPlane(w.page, "XY", false);
  await w.sketching();
  await rectangle(w, from);
}
async function rectangle(w, from) {
  await w.key("r");
  await w.at(from);
  await w.type("10");
  await w.key("Tab");
  await w.type("10");
  await w.key("Enter");
}
/** The 40 × 30 × 20 box with a sketch on its top, and Extrude open as a Cut. */
async function cutOpen(w) {
  await startWithBox(w.page);
  await w.page.click("#create-sketch");
  await w.at([5, 5, 20]);
  await w.sketching();
  await rectangle(w, [2, 2, 20]);
  await w.key("e");
  await w.until("Extrude open", () => document.getElementById("extrude-panel")?.hidden === false);
  await w.until("Extrude has its profile", PROFILE_READY);
}

let failed = 0;
async function check(name, tap, fn) {
  if (!chosen(name)) return;
  const { page, w } = await open(tap);
  try {
    await fn(page, w);
    console.log(`ok - ${name}`);
  } catch (e) {
    failed++;
    if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/typing-${failed}.png` });
    console.log(`not ok - ${name}\n  ${e.message.split("\n").slice(0, 4).join("\n  ")}`);
  } finally {
    await page.context().close();
  }
}

try {
  await Promise.all([
    (async () => {
      for (const tap of [false, true]) {
        await check(`A7: the first press on a size selects it, the next puts the cursor there (${tap ? "taps" : "mouse"})`, tap, async (page) => {
          await startWithBox(page, tap);
          await openPanel(page, "properties", tap);
          assert.equal(await value(page, "#height"), "20");
          await pressBox(page, "#height", tap);
          await page.keyboard.type("7");
          await becomes(page, "#height", "7", "the first press, 7 typed");
          await pressBox(page, "#height", tap);
          await page.keyboard.type("5");
          await becomes(page, "#height", "75", "the second press keeps the cursor's place");
          await pressBox(page, "#width", tap);
          await page.keyboard.type("60");
          await becomes(page, "#width", "60", "another box, its first press");
          // Back to the first box: a new visit, so its number is selected again.
          await pressBox(page, "#height", tap);
          await page.keyboard.type("9");
          await becomes(page, "#height", "9", "come back to");
        });
      }
      await check("A7: a size in Extrude and in a sketch's boxes is selected; a number dragged over keeps what was dragged; a name is not", false, async (page, w) => {
        await square(w);
        await w.key("e");
        await becomes(page, "#extrude-distance", "0", "Extrude opens");
        await page.keyboard.type("12");
        await page.click("#viewport canvas", { position: { x: 30, y: 300 } }); // away from everything
        await pressBox(page, "#extrude-distance", false);
        await page.keyboard.type("30");
        await becomes(page, "#extrude-distance", "30", "Extrude's box pressed again after the view");
        await page.keyboard.press("Escape");
        await page.click('#browser .tree-row[data-label="Sketch 1"]:visible', { button: "right" });
        const rename = page.locator("[role=menuitem]:has-text('Rename'), button:has-text('Rename')").first();
        await rename.click();
        const name = page.locator(".rename-box input, #rename-input, #rename-box input").first();
        await name.waitFor();
        await name.click({ position: { x: 60, y: 8 } });
        assert.ok(await name.evaluate((e) => e.selectionStart === e.selectionEnd), "a press in a name puts the cursor there");
      });
    })(),
    (async () => {
      await check("A10: E then -5 at once, and a number typed after a press on the view, are Extrude's", false, async (page, w) => {
        await square(w);
        await w.press("#finish-sketch");
        await page.waitForFunction(() => document.querySelector("#viewport").dataset.sketching !== "true");
        for (const k of ["e", "-", "5"]) await page.keyboard.press(k);
        await becomes(page, "#extrude-distance", "-5", "E, -, 5 with no wait");
        await page.click("#viewport canvas", { position: { x: 30, y: 300 } });
        await page.keyboard.type("12", { delay: 25 });
        await becomes(page, "#extrude-distance", "12", "typed after a press on the view");
        await w.extrudeReady();
        await page.keyboard.press("Enter");
        await w.until("extruded", () => /\d/.test(document.querySelector("#volume")?.textContent ?? "") );
        assert.equal(await page.textContent("#volume"), "1,200 mm³"); // 10 · 10 · 12
      });
      await check("A10: Enter after Through everything is OK, and it stays on", false, async (page, w) => {
        await cutOpen(w);
        await page.click('#extrude-operation input[value="cut"]');
        await byMouse(page, "#extrude-ends", "through");
        await w.extrudeReady();
        await page.keyboard.press("Enter");
        await page.waitForFunction(() => document.getElementById("extrude-panel")?.hidden === true, null, { timeout: 8000 }).catch(async () => assert.fail(`Enter made nothing; Ends is ${await page.inputValue("#extrude-ends")}`));
        await w.until("a hole through", () => document.querySelector("#volume")?.textContent === "22,000 mm³"); // 24,000 − 10 · 10 · 20
      });
      await check("A10: a number typed after a button or a picture in the panel is the Distance", false, async (page, w) => {
        await cutOpen(w);
        await page.click('#extrude-operation input[value="cut"]');
        await page.keyboard.type("6");
        await becomes(page, "#extrude-distance", "6", "after the Operation pictures");
        await byMouse(page, "#extrude-ends", "symmetric");
        await page.keyboard.type("8");
        await becomes(page, "#extrude-distance", "8", "after Ends");
        // Reached with the keyboard, a control keeps its keys: the list its arrows, a button its Space.
        await page.focus("#extrude-distance");
        for (let i = 0; i < 6 && !(await page.evaluate(() => document.activeElement?.id === "extrude-ends")); i++) await page.keyboard.press("Tab");
        await page.keyboard.press("ArrowUp");
        assert.equal(await page.inputValue("#extrude-ends"), "distance");
        assert.equal(await page.evaluate(() => document.activeElement?.id), "extrude-ends", "Tab and an arrow leave the keys on the list");
        await page.focus("#extrude-distance");
        await page.keyboard.press("Tab");
        await page.keyboard.press("Space");
        assert.deepEqual([await page.inputValue("#extrude-distance"), await page.evaluate(() => document.activeElement?.id)], ["-8", "extrude-flip"], "Tab and Space leave the keys on Flip");
      });
      await check("A10: a tool opens with its panel at the top, however far the panel was scrolled", false, async (page, w) => {
        await startWithBox(page);
        await page.setViewportSize({ width: 1280, height: 420 });
        await page.$eval("#properties", (e) => (e.scrollTop = 9999));
        assert.ok(await page.$eval("#properties", (e) => e.scrollTop > 40), "scrolled down to begin with");
        await page.click("#viewport canvas", { position: { x: 30, y: 200 } });
        await w.key("m");
        await w.until("Move open", () => document.getElementById("move-panel")?.hidden === false);
        await page.waitForTimeout(100);
        assert.equal(await page.$eval("#properties", (e) => e.scrollTop), 0);
      });
    })(),
    (async () => {
      await check("A10: on a phone Enter in Width goes on to Height, and there it draws", true, async (page, w) => {
        await page.tap("#create-sketch");
        await pickPlane(page, "XY", true);
        await w.sketching();
        await page.tap("#sketch-tool-rectangle");
        await w.at([0, 0, 0]);
        await page.tap("#sketch-type");
        await page.keyboard.type("30");
        await page.keyboard.press("Enter");
        assert.equal(await page.evaluate(() => document.activeElement?.id), "typed-height", "the keys go on to Height");
        assert.equal(await value(page, "#typed-width"), "30", "Width kept");
        await page.keyboard.type("20");
        await page.keyboard.press("Enter");
        await w.until("a closed 30 × 20", () => !document.getElementById("float-extrude")?.disabled && document.querySelector("#typed-entry")?.hidden !== false);
        await closePanels(page, true);
      });
    })(),
  ]);
  assert.deepEqual(errors, [], "no page or console errors");
} finally {
  await browser.close();
  await server.close();
}
if (failed) process.exit(1);
