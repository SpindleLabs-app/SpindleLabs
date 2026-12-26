// Browser check of a step that didn't work: it was one small red mark on the timeline and a missing shape, and on a phone
// not even the Properties button said so. A box with a cut that fails (failed-hole.spindle), at 1280 × 800 dark and light
// and 375 × 740 with taps, dark and light:
// 1. The strip "Extrude 1 didn't work." over the view: whole on the screen, over no other control, the view's bar and the
//    timeline clear of it; the Properties button wears the warning mark.
// 2. Why? opens the step's card, with the reason; Fix it opens the step, and the strip gives way to the tool.
// 3. It goes when the step is turned off, comes back with Undo, is not in another lab, and is there again back in Design.
// Screenshots go to E2E_SHOTS when set. Port 5013. Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { preview } from "vite";
import { assertNoErrors, launch, watchErrors } from "./browser.mjs";
import { closePanels, switchTo } from "./start.mjs";

const server = await preview({ preview: { port: 5013, strictPort: true }, logLevel: "error" });
const browser = await launch();
const shots = process.env.E2E_SHOTS;
const file = readFileSync(new URL("./failed-hole.spindle", import.meta.url));

const until = (page, fn, arg, what, timeout = 30000) => page.waitForFunction(fn, arg, { timeout }).catch(() => assert.fail(`${what}: timed out`));
const stripIs = (page, want) =>
  until(page, (w) => {
    const e = document.getElementById("failed-steps");
    return (e === null || !e.checkVisibility() ? null : e.querySelector("#failed-steps-words").textContent) === w;
  }, want, `the strip reads ${want}`);

/** What is wrong with where the strip stands: whole on the screen, over no control shown, its buttons under their own middles. */
const placed = (page) =>
  page.evaluate(() => {
    const strip = document.getElementById("failed-steps");
    const r = strip.getBoundingClientRect();
    const out = [];
    if (r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) out.push("off the screen");
    const words = strip.querySelector("#failed-steps-words");
    if (words.scrollWidth > words.clientWidth) out.push("its words are cut off");
    for (const b of strip.querySelectorAll("button")) {
      const o = b.getBoundingClientRect();
      if (document.elementFromPoint(o.x + o.width / 2, o.y + o.height / 2) !== b) out.push(`${b.id} is covered`);
    }
    for (const e of document.querySelectorAll("button, input, select, a, [role=button], .view-controls")) {
      if (strip.contains(e) || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const o = e.getBoundingClientRect();
      if (o.width > 0 && o.right > r.left && o.left < r.right && o.bottom > r.top && o.top < r.bottom) out.push(`over ${e.id || e.className || e.textContent}`);
    }
    return out;
  });

let failures = 0;
for (const [width, height, scheme] of [[1280, 800, "dark"], [1280, 800, "light"], [375, 740, "dark"], [375, 740, "light"]]) {
  const tap = width < 700;
  const at = `${width} px ${scheme}`;
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, hasTouch: tap, isMobile: tap });
  const page = await context.newPage();
  watchErrors(page);
  const press = (sel) => (tap ? page.tap(sel) : page.click(sel));
  const shot = async (what) => shots && (await page.screenshot({ path: `${shots}/failed-steps-${what}-${width}-${scheme}.png` }));
  try {
    await page.goto("http://localhost:5013/?all-workspaces&testlab&test-hooks#design");
    await page.locator("#start-hint").waitFor();
    assert.equal(await page.isVisible("#failed-steps"), false, "nothing failed, nothing said");
    const mark = () => page.evaluate(() => getComputedStyle(document.querySelector(innerWidth > 640 ? ".properties-fold-handle" : "#properties-toggle"), "::after").content);
    assert.doesNotMatch(await mark(), /⚠/);
    await page.setInputFiles("#open-file", { name: "failed-hole.spindle", mimeType: "application/octet-stream", buffer: file });
    await until(page, () => document.querySelector('#timeline li[data-item="feature-5"]')?.dataset.failed === "true", null, "the cut fails");
    await closePanels(page, tap);

    // 1.
    await stripIs(page, "Extrude 1 didn't work.");
    assert.deepEqual(await placed(page), []);
    assert.match(await mark(), /⚠/, "the Properties button wears the mark");
    await shot("strip");

    // 2.
    await press("#failed-steps-why");
    await until(page, () => document.getElementById("timeline-card")?.checkVisibility() && document.getElementById("timeline-card").dataset.item === "feature-5", null, "the step's card");
    const card = await page.textContent("#timeline-card");
    assert.match(card, /Extrude 1/);
    assert.match(card, /Failed: \w+/, "the card says why");
    const off = await page.evaluate(() => {
      const [c, b] = [document.getElementById("timeline-card"), document.querySelector("#viewport .view-controls")].map((e) => e.getBoundingClientRect());
      return c.top < 0 || c.left < 0 || c.right > innerWidth || (c.right > b.left && c.left < b.right && c.bottom > b.top && c.top < b.bottom);
    });
    assert.equal(off, false, "the card is on the screen, clear of the view bar");
    await shot("why");
    await press("#failed-steps-fix");
    await until(page, () => document.getElementById("feature-edit")?.hidden === false, null, "the step opens");
    await stripIs(page, null);
    await shot("fix");
    await page.keyboard.press("Escape");
    await until(page, () => document.getElementById("feature-edit")?.hidden !== false, null, "the step closes");
    await closePanels(page, tap);
    await stripIs(page, "Extrude 1 didn't work.");

    // 3.
    const item = page.locator('#timeline li[data-item="feature-5"]');
    await item.scrollIntoViewIfNeeded();
    if (tap) {
      if ((await page.locator("#timeline [data-more]").count()) === 0) await item.tap();
      await page.locator("#timeline [data-more]").tap();
    } else await item.click({ button: "right" });
    await press("#row-menu-suppress");
    await stripIs(page, null);
    await until(page, () => document.querySelector('#timeline li[data-item="feature-5"]').dataset.suppressed === "true", null, "turned off");
    await page.keyboard.press("Control+z");
    await stripIs(page, "Extrude 1 didn't work.");
    await switchTo(page, "simulate", tap);
    await stripIs(page, null);
    assert.doesNotMatch(await page.evaluate(() => getComputedStyle(document.getElementById("properties-toggle"), "::after").content), /⚠/, "no mark in another lab");
    await switchTo(page, "design", tap);
    await stripIs(page, "Extrude 1 didn't work.");
    assert.deepEqual(await placed(page), [], "back in Design");
    assertNoErrors();
    console.log(`PASS ${at}`);
  } catch (err) {
    failures++;
    console.log(`FAIL ${at}: ${err.message}`);
    await page.screenshot({ path: `/tmp/failed-steps-${width}-${scheme}.png` }).catch(() => {});
  }
  await context.close();
}
await browser.close();
await server.close();
process.exit(failures === 0 ? 0 : 1);
