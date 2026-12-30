// Browser check that a button that can't be pressed looks it in every lab (UI pass, 26 Dec 2026): LaserLab's empty page
// and SliceLab's Edit beside Preset had buttons at full strength with a hand pointer, and pressing them did nothing.
// LaserLab's empty page shows no Save at all now; with its one part taken off the bed Save is there, off. The base rule fades them (packages/ui theme.css); a button on beside them is at full
// strength, the pointer over an off one changes nothing, and a menu row off with its reason stays readable (not faded
// twice). 1280 px, dark and light. Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { preview } from "vite";
import { assertNoErrors, launch, watchErrors } from "./browser.mjs";
import { clickPlane, TOP } from "./sketch-screen.mjs";
import { gridSnapOn, pickPlane, startWithBox, switchTo } from "./start.mjs";

const server = await preview({ preview: { port: 5012, strictPort: true }, logLevel: "error" });
const browser = await launch();
const shots = process.env.E2E_SHOTS;
/** Every shown button in `scope`: its words, whether it is off, and how it looks. */
const looks = (page, scope) =>
  page.evaluate((s) => [...document.querySelectorAll(`${s} button`)].filter((b) => b.getClientRects().length > 0 && !b.matches(".menu-button-item")).map((b) => {
    const c = getComputedStyle(b);
    return { words: b.textContent.trim() || b.title, off: b.disabled || b.getAttribute("aria-disabled") === "true", opacity: Number(c.opacity), cursor: c.cursor, flat: c.backgroundImage === "none" && c.boxShadow === "none" && /(rgba?|color)\(.*[,/] ?0?\.[01]\d*\)$|^rgba\(0, 0, 0, 0\)$/.test(c.backgroundColor) };
  }), scope);

/** LaserLab with its one part taken off the bed: Save stays in sight, off, and looks it. */
async function laserPartOff(scheme) {
  const context = watchErrors(await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: scheme }));
  const page = await context.newPage();
  await page.goto("http://localhost:5012/?all-workspaces&laser&test-hooks");
  await page.locator("#start-hint").waitFor();
  await page.click("#create-sketch");
  await pickPlane(page, "XY", false);
  await gridSnapOn(page);
  await page.click("#sketch-tool-rectangle");
  for (const p of [[0, 0], [40, 30]]) await clickPlane(page, p, TOP);
  await page.click("#finish-sketch");
  await switchTo(page, "laser");
  await page.locator(".laser-page-parts input[type=checkbox]").click();
  await page.locator("[data-save=svg]:disabled").waitFor();
  const laser = await looks(page, "#properties");
  assert.equal(laser.find((b) => b.words === "Save cut file")?.off, true, "Save is off with every part taken off the bed");
  for (const b of laser) {
    if (b.off) assert.deepEqual([b.opacity < 0.6 || b.flat, b.cursor], [true, "default"], `${b.words}: off, so faded (or a main button gone flat, its fill and glow gone) with a plain pointer (${JSON.stringify(b)})`);
    else assert.equal(b.opacity, 1, `${b.words}: on, so at full strength`);
  }
  const fill = () => page.$eval("[data-save=svg]", (b) => getComputedStyle(b).backgroundColor);
  await page.mouse.move(640, 300);
  const rest = await fill();
  await page.hover("[data-save=svg]", { force: true });
  await page.waitForTimeout(300);
  assert.equal(await fill(), rest, "the pointer over an off button changes nothing");
  if (shots) await page.screenshot({ path: `${shots}/off-laser-${scheme}.png` });
  await context.close();
}

for (const scheme of ["dark", "light"]) {
  const context = watchErrors(await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: scheme }));
  const page = await context.newPage();
  await page.goto("http://localhost:5012/?all-workspaces&testlab&laser&test-hooks");
  await page.locator("#start-hint").waitFor();
  await switchTo(page, "laser");
  await page.locator("section.laser-page input[name=width]").waitFor();
  assert.deepEqual((await looks(page, "#properties")).filter((b) => b.off), [], "an empty bed shows no dead button");
  await switchTo(page, "design");
  await startWithBox(page);
  await page.click("#inspect-menu");
  const row = await page.evaluate(() => {
    const b = [...document.querySelectorAll('.menu-button-item[aria-disabled="true"]')].find((x) => x.getClientRects().length > 0);
    return b ? { words: b.textContent, opacity: getComputedStyle(b).opacity } : null;
  });
  assert.equal(row?.opacity, "1", `a menu row off with its reason stays readable: ${JSON.stringify(row)}`);
  if (shots) await page.screenshot({ path: `${shots}/off-menu-${scheme}.png` });
  await page.keyboard.press("Escape");
  await switchTo(page, "slice");
  await page.waitForTimeout(1500);
  const slice = await looks(page, "#properties");
  assert.deepEqual(slice.filter((b) => b.off), [], "SliceLab at rest shows no dead button (Edit comes with a preset picked)");
  // Printer fits with nothing typed or kept: Save and Forget are off, and look it beside those that are on.
  await page.click(".slice-page-settings > summary");
  await page.click("#slice-page-fits-open");
  await page.locator("#fit-cal-dialog[open]").waitFor();
  const fits = await looks(page, "#fit-cal-dialog");
  assert.ok(fits.some((b) => b.off) && fits.some((b) => !b.off), `Printer fits has buttons off and on: ${JSON.stringify(fits)}`);
  for (const b of fits) assert.equal(b.opacity < 0.65, b.off, `Printer fits' ${b.words}: ${JSON.stringify(b)}`);
  if (shots) await page.screenshot({ path: `${shots}/off-slice-${scheme}.png` });
  await context.close();
  await laserPartOff(scheme);
  console.log(`ok - ${scheme}: off buttons look off in LaserLab and SliceLab, and a menu's reasons stay readable`);
}
await browser.close();
await server.close();
assertNoErrors();
process.exit(0);
