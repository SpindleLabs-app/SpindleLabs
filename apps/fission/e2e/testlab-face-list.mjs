// Browser check of "Choose from a list" (TestLab H5g1, behind ?testlab), in a real Chromium on the real kernel, at
// 1280 px with a mouse and 375 px with taps.
// - The 40 × 30 × 20 box from Design is tested without being asked; Set it up myself, then Pick faces to hold.
// - Under Done picking, "Choose from a list" is closed; opened, it lists the box's six faces by name (Top, Bottom,
//   Front, Back, Left, Right), none pressed.
// - Back face chosen from the list: Held here lists "Back face", its row is pressed, the list is still open, and the
//   view paints the hold ("Held here" in the overlays' legend), all without a tap on the part.
// - Show by Left face turns the view (the camera moves) and stores nothing; chosen again, Back face is let go.
// - Nothing in the panel runs off its side; on a phone every row is big enough for a finger (40 px or more), and with the
//   sheet put away the bars along the foot stay on screen and uncovered.
// Screenshots: E2E_SHOTS=<dir> saves testlab-face-list-{open,chosen,shown}-{1280,375}.png.
import assert from "node:assert/strict";
import { preview } from "vite";
import { launch, listenErrors } from "./browser.mjs";
import { openPanel, pressUntil, startWithBox } from "./start.mjs";
import { stepsFollow } from "./testlab-step.mjs";

const PORT = 4418;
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
const status = (page) => page.evaluate(() => document.querySelector(".testlab-page-status")?.textContent ?? "(no page)");
const until = (page, fn, arg, what, timeout = 15000) => page.waitForFunction(fn, arg, { timeout }).catch(async () => assert.fail(`${what}: timed out (status: "${await status(page)}")`));
const shot = async (page, name, width) => shots && (await page.screenshot({ path: `${shots}/testlab-face-list-${name}-${width}.png` }));

async function newPage(width) {
  const phone = width < 640;
  const context = await browser.newContext({ viewport: { width, height: phone ? 760 : 800 }, ...(phone && { hasTouch: true, isMobile: true }) });
  const page = await context.newPage();
  stepsFollow(page); // H5g3: a press on a set-up control opens its step first on a phone
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  listenErrors(page, errors);
  await page.goto(`${url}?testlab&test-hooks#design`);
  return { context, page, tap: phone };
}
const press = async (page, sel, tap) => {
  await openPanel(page, "properties", tap);
  if (tap) await page.tap(sel);
  else await page.click(sel);
};
const rows = (page) => page.evaluate(() => [...document.querySelectorAll(".testlab-face-list-pick")].map((b) => `${b.getAttribute("aria-pressed") === "true" ? "✓ " : ""}${b.textContent}`));

/** Nothing in the panel runs off its side; the list's rows fit a finger on a phone; with the sheet away the foot's bars are clear. */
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
    const small = innerWidth < 640 ? [...document.querySelectorAll(".testlab-face-list button, .testlab-face-list summary")].filter((e) => e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().height < 40).map((e) => e.textContent) : [];
    return { spill: panel.scrollWidth - panel.clientWidth, left: p.left, right: p.right, width: innerWidth, height: innerHeight, wide: document.documentElement.scrollWidth, bars, small };
  });
  let r = await read();
  assert.ok(r.spill <= 0 && r.left >= 0 && r.right <= r.width && r.wide <= r.width, `${what}: the panel fits: ${JSON.stringify(r)}`);
  assert.deepEqual(r.small, [], `${what}: list controls under 40 px on a phone`);
  if (await page.isVisible("#properties-toggle")) {
    await pressUntil(page, "#properties-toggle", "false", true);
    await page.waitForTimeout(300);
    r = await read();
  }
  for (const b of r.bars.filter((b) => b.shown)) assert.ok(b.bottom <= r.height + 0.5 && b.onTop, `${what}: ${b.id} stays on screen and uncovered: ${JSON.stringify(b)}`);
}

async function fromList(width) {
  const { context, page, tap } = await newPage(width);
  await startWithBox(page, tap);
  await page.evaluate(() => (location.hash = "#simulate"));
  await until(page, () => document.querySelector("[data-testlab=situation-skip]") !== null, null, "What is it for? offered");
  await press(page, "[data-testlab=situation-skip]", tap);
  await press(page, "[data-testlab=pick-held]", tap);
  await until(page, () => document.querySelector(".testlab-face-list") !== null, null, "the list under Done picking");
  await openPanel(page, "properties", tap);
  assert.equal(await page.evaluate(() => document.querySelector(".testlab-face-list").open), false, "closed at first");
  await press(page, ".testlab-face-list summary", tap);
  await until(page, () => document.querySelector(".testlab-face-list")?.open === true, null, "the list open");
  assert.deepEqual((await rows(page)).sort(), ["Back face", "Bottom face", "Front face", "Left face", "Right face", "Top face"]);
  await shot(page, "open", width);
  await press(page, ".testlab-face-list-pick:text-is('Back face')", tap);
  await until(page, () => document.querySelector(".testlab-page-held li span")?.textContent === "Back face", null, "Back face held");
  await openPanel(page, "properties", tap);
  assert.equal(await page.evaluate(() => document.querySelector(".testlab-face-list")?.open), true, "still open");
  assert.ok((await rows(page)).includes("✓ Back face"), JSON.stringify(await rows(page)));
  await until(page, () => [...document.querySelectorAll("#viewport .overlay-legend *")].some((e) => /Held here/.test(e.textContent ?? "")), null, "the hold painted in the view");
  await shot(page, "chosen", width);
  await fits(page, "the list open with a face chosen");
  // Show turns the view to a face and stores nothing.
  const before = await page.evaluate(() => JSON.stringify(window.fissionTest.camera()));
  const held = await page.locator(".testlab-page-held li").allTextContents();
  await press(page, ".testlab-face-list li:has(.testlab-face-list-pick:text-is('Left face')) .testlab-face-list-show", tap);
  await until(page, (b) => JSON.stringify(window.fissionTest.camera()) !== b, before, "the view turned to Left face");
  await page.waitForTimeout(700); // the glide ends
  await shot(page, "shown", width);
  await openPanel(page, "properties", tap);
  assert.deepEqual(await page.locator(".testlab-page-held li").allTextContents(), held, "Show stores nothing");
  // Chosen again: let go, as a second tap does.
  await press(page, ".testlab-face-list-pick:text-is('✓ Back face'), .testlab-face-list-pick[aria-pressed=true]", tap);
  await until(page, () => document.querySelector(".testlab-page-held .testlab-page-faces li") === null && document.querySelector(".testlab-page-held .testlab-form-need") !== null, null, "Back face let go");
  await context.close();
}

try {
  await check("1280 px: faces chosen from the list by name hold and let go as taps do; Show turns the view; the panel fits", () => fromList(1280));
  await check("375 px with taps: the same, rows big enough for a finger, the bottom bars clear", () => fromList(375));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
if (failed > 0) process.exit(1);
