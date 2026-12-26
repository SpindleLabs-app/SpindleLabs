// Browser check of "Start from a situation" (TestLab H5f, behind ?testlab and ?heat), in a real Chromium on the real
// kernel, at 1280 px with a mouse and 375 px with taps.
// - The 40 × 30 × 20 box (x 0..40, y 0..30, z 0..20) from Design is tested without being asked; its study is empty, so
//   "What is it for?" is offered with five situations and Set it up myself.
// - Shelf bracket on a wall: PLA first (UI review R3g: the material comes first, as in the set-up by hand); Next; the
//   hint over the view asks for the face screwed to the wall; the front (y = 0) tapped; Next; the top (z = 20) tapped;
//   Next; 5 kg (the starting number); Next; "Which way is down when it's in use?" with nothing chosen and Set it up off;
//   Down, as drawn; Set it up. The usual boxes then hold
//   exactly that: Front face held, "5 kg hanging (49.0 N) down on 1 face" (5 × 9.80665 = 49.03 N), PLA; Run holds
//   (testlab-page.mjs works the same set-up by hand: a safety factor near 100).
// - Heat, Warm part in a room: PLA, the top tapped, 2 W, Hot day outdoors (40 °C); Set it up: Heat 1 on the top at 2 W,
//   every other face in still air at 40 °C; Run gives the card.
// - Cancel half-way leaves the study empty (What is it for? again). The guide fits the panel and the bottom bars stay
//   on screen and uncovered at both widths.
// Screenshots: E2E_SHOTS=<dir> saves testlab-situations-{chooser,guide-made,guide-pick,guide-load,done,heat-around,heat-done}-{1280,375}.png.
import assert from "node:assert/strict";
import { preview } from "vite";
import { launch, listenErrors } from "./browser.mjs";
import { openPanel, pressUntil, startWithBox } from "./start.mjs";
import { openStep, setUpMyself, stepsFollow } from "./testlab-step.mjs";
import { screenOf } from "./view-point.mjs";

const PORT = 4653;
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: "error" });
const url = `http://localhost:${PORT}/`;
const browser = await launch();
const shots = process.env.E2E_SHOTS;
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
const status = (page) => page.evaluate(() => document.querySelector(".testlab-page-status")?.textContent ?? document.querySelector(".testlab-situations-guide-status")?.textContent ?? "(no page)");
const until = (page, fn, arg, what, timeout = 15000) => page.waitForFunction(fn, arg, { timeout }).catch(async () => assert.fail(`${what}: timed out (status: "${await status(page)}")`));

// Where a world point is on screen: view-point.mjs's pinhole sums, framed above a phone's open sheet (UI review R2b, R2c).
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => a.map((x) => x / Math.sqrt(dot(a, a)));
/** Clicks or taps the world point `p` on the canvas; fails when something else is on top of it. */
async function at(page, p, tap) {
  const s = await screenOf(page, p);
  const on = await page.evaluate(([x, y]) => {
    const e = document.elementFromPoint(x, y);
    return e?.tagName === "CANVAS" && e.closest("#viewport") ? "canvas" : e ? e.id || e.className || e.tagName : "nothing";
  }, [s.x, s.y]);
  if (on !== "canvas") throw new Error(`[${p}] is under ${on} on screen, not the canvas`);
  if (tap) await page.touchscreen.tap(s.x, s.y);
  else await page.mouse.click(s.x, s.y);
}
async function newPage(width) {
  const phone = width < 640;
  const context = await browser.newContext({ viewport: { width, height: phone ? 760 : 800 }, ...(phone && { hasTouch: true, isMobile: true }) });
  const page = await context.newPage();
  stepsFollow(page); // H5g3: a press on a set-up control opens its step first on a phone
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  listenErrors(page, errors);
  await page.goto(`${url}?testlab&heat&test-hooks#design`);
  return { context, page, tap: phone };
}
const press = async (page, sel, tap) => {
  await openPanel(page, "properties", tap);
  if (tap) await page.tap(sel);
  else await page.click(sel);
};
const typeIn = async (page, sel, value, tap) => {
  await openPanel(page, "properties", tap);
  await page.fill(sel, value);
  await page.press(sel, "Enter");
};
const shot = async (page, name, width) => shots && (await page.screenshot({ path: `${shots}/testlab-situations-${name}-${width}.png` }));
/** The guide's first step since R3g: the material chosen, then Next to the first face step. */
async function madeOf(page, tap, material = "pla") {
  await step(page, 1);
  await openPanel(page, "properties", tap);
  await page.selectOption("select[name=guide-material]", material);
  await press(page, "[data-testlab=guide-next]", tap);
  await step(page, 2);
}
const step = (page, n) => until(page, (k) => document.querySelector(".testlab-situations-guide")?.dataset.step === k, String(n), `the guide at step ${n}`);
// H5g2: on a touch screen the hint also says how to reach a face behind.
const hint = (page, words) => until(page, (w) => { const h = document.querySelector("#testlab-view-hint"); return h !== null && !h.hidden && h.textContent === (matchMedia("(pointer: coarse)").matches ? `${w} Tap the same spot again for the face behind it.` : w); }, words, `the hint "${words}"`);

/** Nothing in the panel runs off its side; with the sheet put away, the bars along the foot are on screen and uncovered. */
async function fits(page, what) {
  const read = () => page.evaluate(() => {
    const panel = document.querySelector("section[aria-label='TestLab study']");
    const p = panel.getBoundingClientRect();
    const bars = [...document.querySelectorAll("#viewport .view-controls, #timeline")].map((bar) => {
      const b = bar.getBoundingClientRect();
      const shown = b.height > 0 && b.width > 0 && getComputedStyle(bar).visibility !== "hidden";
      const mid = shown ? document.elementFromPoint((b.left + b.right) / 2, Math.min(b.bottom - 2, (b.top + b.bottom) / 2)) : null;
      return { id: bar.id || bar.className, bottom: b.bottom, shown, onTop: !shown || mid === bar || bar.contains(mid) };
    });
    // Every control in the guide or the chooser big enough for a finger on a phone.
    const small = innerWidth < 640 ? [...document.querySelectorAll(".testlab-situations-guide button, .testlab-situations-guide input, .testlab-situations-guide select, .testlab-situations button")].filter((e) => e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().height < 40).map((e) => e.dataset.testlab ?? e.name) : [];
    return { spill: panel.scrollWidth - panel.clientWidth, left: p.left, right: p.right, width: innerWidth, height: innerHeight, wide: document.documentElement.scrollWidth, bars, small };
  });
  let r = await read();
  assert.ok(r.spill <= 0 && r.left >= 0 && r.right <= r.width && r.wide <= r.width, `${what}: the panel fits: ${JSON.stringify(r)}`);
  assert.deepEqual(r.small, [], `${what}: controls under 40 px on a phone`);
  if (await page.isVisible("#properties-toggle")) {
    await pressUntil(page, "#properties-toggle", "false", true);
    await page.waitForTimeout(300);
    r = await read();
  }
  for (const b of r.bars.filter((b) => b.shown)) assert.ok(b.bottom <= r.height + 0.5 && b.onTop, `${what}: ${b.id} stays on screen and uncovered: ${JSON.stringify(b)}`);
}

async function shelfBracket(width) {
  const { context, page, tap } = await newPage(width);
  await startWithBox(page, tap);
  await page.evaluate(() => (location.hash = "#simulate"));
  await until(page, () => document.querySelector(".testlab-situations h3")?.textContent === "What is it for?", null, "What is it for? offered");
  await openPanel(page, "properties", tap);
  assert.equal(await page.locator(".testlab-situations-pick").count(), 5);
  await fits(page, "the chooser");
  await openPanel(page, "properties", tap);
  await shot(page, "chooser", width);
  // Cancel half-way first: nothing kept.
  await press(page, "[data-testlab=situation-shelf-bracket]", tap);
  await madeOf(page, tap);
  await hint(page, "Tap the face or faces screwed to the wall. Tap a face again to let it go.");
  await at(page, [20, 0, 10], tap);
  await openPanel(page, "properties", tap);
  await press(page, "[data-testlab=guide-cancel]", tap);
  await until(page, () => document.querySelector(".testlab-situations h3")?.textContent === "What is it for?", null, "offered again after Cancel");
  // One thing at a time: the form isn't there under the situations. Set it up myself puts it in their place (nothing
  // held), and Guide me instead brings them back.
  assert.equal(await page.locator(".testlab-steps, [data-testlab=run], .testlab-page-held").count(), 0, "the form waits for Set it up myself");
  await setUpMyself(page, tap);
  assert.equal(await page.locator(".testlab-situations").count(), 0, "never both");
  await openStep(page, "held"); // on a phone, the set-up's steps (H5g3)
  assert.equal(await page.locator(".testlab-page-held .testlab-page-faces li").count(), 0, "nothing held");
  assert.match(await page.locator(".testlab-page-held .testlab-form-need").textContent(), /^Pick at least one face/);
  await press(page, "[data-testlab=situation-open]", tap);
  await until(page, () => document.querySelector(".testlab-situations h3")?.textContent === "What is it for?" && document.querySelector("[data-testlab=run], .testlab-steps") === null, null, "Guide me instead");
  // Now through to the end.
  await press(page, "[data-testlab=situation-shelf-bracket]", tap);
  await shot(page, "guide-made", width);
  await fits(page, "the guide's first step");
  await madeOf(page, tap);
  await hint(page, "Tap the face or faces screwed to the wall. Tap a face again to let it go.");
  await at(page, [20, 0, 10], tap); // the front face's middle
  await openPanel(page, "properties", tap);
  await until(page, () => document.querySelector(".testlab-situations-guide .testlab-page-faces li")?.textContent?.startsWith("Front face"), null, "the front tapped");
  await shot(page, "guide-pick", width);
  await fits(page, "the guide's first pick step");
  await press(page, "[data-testlab=guide-next]", tap);
  await step(page, 3);
  await hint(page, "Tap the face the shelf rests on. Tap a face again to let it go.");
  await at(page, [20, 15, 20], tap); // the top's middle
  await openPanel(page, "properties", tap);
  await until(page, () => document.querySelector(".testlab-situations-guide .testlab-page-faces li")?.textContent?.startsWith("Top face"), null, "the top tapped");
  await press(page, "[data-testlab=guide-next]", tap);
  await step(page, 4);
  assert.equal(await page.inputValue("input[name=guide-amount]"), "5");
  assert.equal(await page.inputValue("select[name=guide-unit]"), "kg");
  await shot(page, "guide-load", width);
  await fits(page, "the guide's load step");
  await press(page, "[data-testlab=guide-next]", tap);
  await step(page, 5);
  await openPanel(page, "properties", tap);
  assert.match(await page.textContent(".testlab-situations-guide"), /Which way is down when it's in use\?/);
  assert.equal(await page.locator("[data-testlab^=guide-down-][aria-pressed=true]").count(), 0, "no way is chosen for the person");
  assert.equal(await page.isDisabled("[data-testlab=guide-finish]"), true, "Set it up waits for it");
  await shot(page, "guide-down-unsaid", width);
  await press(page, "[data-testlab=guide-down-down]", tap);
  await until(page, () => document.querySelector("[data-testlab=guide-finish]")?.disabled === false, null, "said, so Set it up is on");
  await page.waitForTimeout(300);
  await shot(page, "guide-down", width);
  await fits(page, "the guide's which way is down");
  await press(page, "[data-testlab=guide-finish]", tap);
  await until(page, () => /Set up as "Shelf bracket on a wall"/.test(document.querySelector(".testlab-page-status")?.textContent ?? ""), null, "set up");
  // Exactly what a hand set-up shows (on a phone each in its own step, H5g3: set up, the steps open at Run).
  if (tap) assert.equal(await page.evaluate(() => document.querySelector(".testlab-steps > li[data-open=true]")?.dataset.step), "run");
  await openStep(page, "held");
  assert.equal(await page.locator(".testlab-page-held li span").first().textContent(), "Front face");
  await openStep(page, "pushed");
  assert.equal(await page.locator(".testlab-page-load li span").first().textContent(), "Top face");
  assert.equal(await page.locator(".testlab-page-load .testlab-page-words").first().textContent(), "5 kg hanging (49.0 N) down on 1 face");
  await openStep(page, "made");
  assert.equal(await page.inputValue(".testlab-page select[name=material]"), "pla");
  await shot(page, "done", width);
  await press(page, "[data-testlab=run]", tap);
  await until(page, () => document.querySelector(".testlab-results-verdict") !== null || /^Not run|^Stopped/.test(document.querySelector(".testlab-page-status")?.textContent ?? ""), null, "Run's result", 120000);
  assert.equal(await page.locator(".testlab-results-verdict").textContent(), "Holds");
  await fits(page, "the result");
  await context.close();
}

async function warmRoom(width) {
  const { context, page, tap } = await newPage(width);
  await startWithBox(page, tap);
  await page.evaluate(() => (location.hash = "#simulate"));
  await until(page, () => document.querySelector("[data-testlab=kind-heat]") !== null, null, "the Heat choice");
  await press(page, "[data-testlab=kind-heat]", tap);
  await until(page, () => document.querySelector("[data-testlab=situation-warm-room]") !== null, null, "the heat situations");
  assert.equal(await page.locator(".testlab-situations-pick").count(), 4);
  await press(page, "[data-testlab=situation-warm-room]", tap);
  await madeOf(page, tap);
  await hint(page, "Tap the face or faces the heat comes in by. Tap a face again to let it go.");
  await at(page, [20, 15, 20], tap);
  await openPanel(page, "properties", tap);
  await until(page, () => document.querySelector(".testlab-situations-guide .testlab-page-faces li")?.textContent?.startsWith("Top face"), null, "the top tapped");
  await press(page, "[data-testlab=guide-next]", tap);
  await step(page, 3);
  assert.equal(await page.inputValue("input[name=guide-power]"), "2");
  await press(page, "[data-testlab=guide-next]", tap);
  await step(page, 4);
  await press(page, "[data-testlab=guide-room-summer]", tap);
  await until(page, () => document.querySelector("input[name=guide-around]")?.value === "40", null, "40 °C typed by the room");
  await shot(page, "heat-around", width);
  await fits(page, "the heat guide's air step");
  await press(page, "[data-testlab=guide-finish]", tap);
  await until(page, () => /Set up as "Warm part in a room"/.test(document.querySelector(".testlab-page-status")?.textContent ?? ""), null, "set up");
  await openPanel(page, "properties", tap);
  await openStep(page, "heat"); // on a phone, the set-up's steps (H5g3)
  const groups = await page.locator(".testlab-heat-group").allTextContents();
  assert.equal(groups.length, 2, JSON.stringify(groups));
  assert.match(groups[0], /^Heat 1.*2 W on 1 face.*Top face/);
  assert.match(groups[1], /Still air at 40 °C/);
  assert.match(groups[1], /every other face/);
  await shot(page, "heat-done", width);
  await press(page, "[data-testlab=run]", tap);
  await until(page, () => document.querySelector(".testlab-heat-card") !== null || /^Not run|^Stopped|didn't check out/.test(document.querySelector(".testlab-page-status")?.textContent ?? ""), null, "the heat result", 120000);
  assert.ok(await page.locator(".testlab-heat-card").count(), await status(page));
  await fits(page, "the heat result");
  await context.close();
}

try {
  await check("1280 px: Shelf bracket on a wall guided step by step; Cancel keeps nothing; the boxes hold exactly the answers; Run holds", () => shelfBracket(1280));
  await check("375 px with taps: the same, each tap above the open sheet, nothing off the side, the bottom bars clear", () => shelfBracket(375));
  await check("1280 px: Warm part in a room: 2 W on the top, a hot day's 40 °C air on every other face; Run gives the card", () => warmRoom(1280));
  await check("375 px with taps: the heat situation the same", () => warmRoom(375));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
if (failed > 0) process.exit(1);
