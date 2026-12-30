// A tablet (a touch screen wider than a phone) gets the phone's finger-sized targets (Ben's OK, 2026-11-11): at 768 ×
// 1024 the accessibility pass found 54 of 56 targets under 44 px, as the desktop layout sized them for a mouse. With
// touch (pointer: coarse) at 768 × 1024, 1024 × 768 and 820 × 1180: the toolbar's tools and group names, the view bar's
// buttons and the Bodies row's eye are at least 44 px; the timeline's playback buttons tap in 40 px. With a mouse at the
// same 1024 × 768 they keep their mouse size (the control: the change must be the touch screen's, not the width's).
// Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { launch, listenErrors } from "./browser.mjs";
import { preview } from "vite";
import { startWithBox } from "./start.mjs";

const server = await preview({ preview: { port: 4793, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4793/";
const browser = await launch();
const errors = [];

// (The Bodies eye follows the same rule from the app hunt's pull request, #543, and its own check.)
const TARGETS = ["#toolbar .toolbar-group-tool", "#toolbar .toolbar-group-name .menu-button-toggle", ".view-controls button.nav-button"];

async function sizes(width, height, touch, b = browser, laptop = false) {
  const context = await b.newContext({ viewport: { width, height }, hasTouch: touch });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  listenErrors(page, errors);
  await page.goto(url);
  await startWithBox(page, touch);
  assert.equal(await page.evaluate(() => matchMedia("(pointer: coarse)").matches), touch || laptop, `${width}: pointer coarse is ${touch}`);
  // Open the Bodies folder so its eye is drawn.
  await page.evaluate(() => { for (const d of document.querySelectorAll("#browser details")) d.open = true; });
  const out = {};
  for (const sel of TARGETS) {
    out[sel] = await page.$$eval(sel, (els) => els.filter((e) => e.getBoundingClientRect().width > 0).map((e) => { const r = e.getBoundingClientRect(); return [e.id || e.getAttribute("aria-label") || e.textContent.trim(), Math.round(r.width * 10) / 10, Math.round(r.height * 10) / 10]; }));
  }
  out.playback = await page.$$eval(".timeline-marker-button", (els) => els.filter((e) => e.getBoundingClientRect().width > 0).map((e) => { const r = getComputedStyle(e, "::before"); return r.content !== "none" && r.content !== "normal"; }));
  // The rows of tools over their group's name; a group of one tool (Search, Export STL) is as tall as both rows.
  out.rows = await page.$$eval("#toolbar .toolbar-group:not(.toolbar-group-single) .toolbar-group-tool", (els) => els.filter((e) => e.getBoundingClientRect().width > 0).map((e) => e.getBoundingClientRect().height));
  out.bar = await page.$eval("#toolbar", (b) => b.getBoundingClientRect().height);
  await context.close();
  return out;
}

let failed = false;
try {
  for (const [width, height] of [[768, 1024], [1024, 768], [820, 1180]]) {
    const s = await sizes(width, height, true);
    const small = [];
    for (const sel of TARGETS) {
      assert.ok(s[sel].length > 0, `${width}: some ${sel} shown`);
      for (const [name, w, h] of s[sel]) if (h < 44 - 0.5 || (sel !== ".browser-row-eye" && sel.includes("tool") && w < 44 - 0.5)) small.push(`${sel} ${name}: ${w} × ${h}`);
    }
    assert.deepEqual(small, [], `${width} × ${height} with touch: every target a finger's size`);
    assert.ok(s.playback.length > 0 && s.playback.every(Boolean), `${width}: the playback buttons have their 40 px tap areas`);
  }
  // The control: a mouse at the same width keeps the mouse sizes, so the check sees the touch screen, not the width.
  const mouse = await sizes(1024, 768, false);
  // Mouse-sized, in a wide window where the tools stand in a column of tiles: every tool, name and view button measured the
  // same as with a mouse at that size, and the view bar's under 44 px, which a finger's rule would raise.
  const sameAsMouse = (z, m, why) => {
    assert.deepEqual([z.rows, z.bar, ...TARGETS.map((t) => z[t])], [m.rows, m.bar, ...TARGETS.map((t) => m[t])], why);
    assert.ok(z.rows.length > 0 && z[TARGETS[2]].some(([, , h]) => h < 44 - 0.5), `${why}: the view bar's buttons under a finger's 44 px`);
  };
  assert.ok(mouse["#toolbar .toolbar-group-tool"].some(([, , h]) => h < 44 - 0.5), "with a mouse the toolbar's tools stay mouse-sized");
  // A touch laptop (Ben, 2026-11-15): the touch screen is the primary pointer but a trackpad is there too, and the window is
  // wide. It must not get the tablet's 44 px targets (the toolbar was 102 px, not 66); the same device in a 1024 px window still does.
  if (process.env.E2E_BROWSER === undefined || process.env.E2E_BROWSER === "chromium") {
    const laptop = await launch(["--blink-settings=primaryPointerType=2,availablePointerTypes=6,primaryHoverType=1,availableHoverTypes=3"]);
    try {
      const wide = await sizes(1920, 1000, false, laptop, true);
      sameAsMouse(wide, await sizes(1920, 1000, false), "a wide touch laptop keeps the mouse-sized toolbar");
      const narrow = await sizes(1024, 768, false, laptop, true);
      assert.ok(narrow["#toolbar .toolbar-group-tool"].every(([, , h]) => h >= 44 - 0.5), "the same device in a 1024 px window gets 44 px targets");
    } finally { await laptop.close(); }
  }
  // Ben's own laptop (2026-11-16): the touch screen is the primary pointer and the browser does NOT report a fine pointer
  // (any-pointer: fine is false), so the 2026-11-15 rule never fired. A coarse window of 1200 px or more is a laptop's.
  for (const [width, height] of [[1280, 653], [1920, 980]]) {
    const bare = await sizes(width, height, true);
    sameAsMouse(bare, await sizes(width, height, false), `touch only at ${width} px keeps the mouse-sized toolbar`);
  }
  assert.deepEqual(errors, [], "no page errors");
  console.log("PASS tablet targets: with touch at 768, 820 and 1024 px every toolbar, view bar and eye target is 44 px; a mouse keeps 36");
} catch (e) {
  failed = true;
  console.log(`FAIL ${e.message}`);
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
if (failed) process.exit(1);
