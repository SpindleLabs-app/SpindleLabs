// Browser check of the UI review of 2026-12-10, item 4 and item 12: a workspace not built yet (RenderLab, CNCLab,
// PCBLab, VectorLab, LayoutLab: opened by their links, none is listed in the public app) at phone width, 375 × 667
// with taps.
// - Its "Expected …" page fills the area under the top bar at once, as Community's does (phone-community.mjs), with no
//   Properties pill: before, the page waited in the shut Properties sheet and Design's box showed as if the workspace
//   worked. Going back to #design brings Design's view and pills back with the sheet shut.
// - No roadmap step numbers ("Work starts after CAD step 25") anywhere on the page, at 375 or 1280 px.
// - At 1280 px the page is still the centred page (placeholder-centred), unchanged.
// - With ?testlab, TestLab mounts its real page, which is not a words-only page: it keeps its Properties sheet and pill.
// SHOTS=dir saves placeholder-<id>-375.png. Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { launch } from "./browser.mjs";
import { preview } from "vite";

const server = await preview({ preview: { port: 4371, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4371/";
const browser = await launch();
const errors = [];
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
let failed = false;

const until = (page, fn, arg, what) => page.waitForFunction(fn, arg, { timeout: 8000 }).catch(() => assert.fail(`${what}: timed out`));
async function fresh(width, height, touch, query = "") {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(url + query + "#design");
  await page.locator("#start-hint").waitFor();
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
const go = async (page, id) => {
  await page.evaluate((h) => (location.hash = h), `#${id}`);
  await until(page, (want) => document.body.dataset.activeWorkspace === want, id, `${id} shown`);
};
/** The share of the 3D view's box that `sel` covers, from their boxes on screen. */
async function covers(page, sel) {
  return page.evaluate((s) => {
    const a = document.querySelector("#viewport").getBoundingClientRect();
    const el = document.querySelector(s);
    if (!el || el.offsetParent === null) return 0;
    const b = el.getBoundingClientRect();
    const w = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
    const h = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    return (w * h) / (a.width * a.height);
  }, sel);
}
const WORDS_ONLY = [["render", "RenderLab"], ["manufacture", "CNCLab"], ["circuit", "PCBLab"], ["vector", "VectorLab"], ["layout", "LayoutLab"], ["video", "VideoLab"]];

try {
  await check("375 px: each workspace not built yet shows its page at once over the view, no Properties pill, no step numbers", async () => {
    const page = await fresh(375, 667, true);
    assert.equal(await page.isVisible("#properties-toggle"), true, "Design shows its Properties pill");
    for (const [id, title] of WORDS_ONLY) {
      await go(page, id);
      await page.locator("#properties .placeholder h2", { hasText: title }).waitFor();
      assert.equal(await page.isVisible("#properties .placeholder h2"), true, `${title}'s page shows without a tap on Properties`);
      const c = await covers(page, "#properties");
      assert.ok(c > 0.95, `${title}'s page covers the view (${c})`);
      assert.equal(await page.isVisible("#properties-toggle"), false, `${title}: no Properties pill`);
      const box = await page.locator("#properties .placeholder .coming-soon").boundingBox();
      assert.ok(box && box.y > 40 && box.y + box.height < 667, `${title}'s expected window on screen at ${box?.y}`);
      assert.doesNotMatch(await page.textContent("#properties .placeholder"), /CAD step|Work starts/, `${title}: no roadmap step numbers`);
      if (shots) await page.screenshot({ path: `${shots}/placeholder-${id}-375.png` });
    }
    await go(page, "design");
    assert.equal(await page.isVisible("#properties-toggle"), true, "Design's Properties pill back");
    assert.ok((await covers(page, "#properties")) < 0.01, "the Properties sheet shut again over Design");
    await page.context().close();
  });

  await check("1280 px: the centred page as before, with no step numbers", async () => {
    const page = await fresh(1280, 720, false);
    for (const [id, title] of WORDS_ONLY) {
      await go(page, id);
      await page.locator("#properties .placeholder h2", { hasText: title }).waitFor();
      assert.equal(await page.evaluate(() => document.body.classList.contains("placeholder-centred")), true, `${title} centred`);
      assert.doesNotMatch(await page.textContent("#properties .placeholder"), /CAD step|Work starts/, `${title}: no roadmap step numbers`);
    }
    await page.context().close();
  });

  await check("375 px with ?testlab: TestLab's real page keeps its Properties sheet and pill", async () => {
    const page = await fresh(375, 667, true, "?testlab");
    await go(page, "simulate");
    await until(page, () => !!document.querySelector(".testlab-page"), null, "TestLab's page mounted");
    assert.equal(await page.evaluate(() => document.body.classList.contains("placeholder-page")), false, "not a words-only page");
    assert.equal(await page.isVisible("#properties-toggle"), true, "TestLab keeps its Properties pill");
    await page.context().close();
  });
  await check("no page errors", async () => assert.deepEqual(errors, []));
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
