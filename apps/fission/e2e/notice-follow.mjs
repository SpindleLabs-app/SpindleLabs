// Browser check that the app's one notice (src/app-notice.ts) follows the bottom bar when the bar moves while the notice
// is up (LV2e). LV2d placed it 8 px above the bar, but only when it was shown and on a resize, so a workspace switch
// left it where it was: shown in Image at 375 px (bar top 628) and then switched to Design (Undo/Redo top 588), the
// notice covered Undo/Redo; the other way round it floated 48 px above the bar. At 1280 and 375 px wide, both ways.
// And a notice standing still is not placed again on every frame (merge review C2).
// Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { launch, listenErrors } from "./browser.mjs";
import { preview } from "vite";
import { switchTo } from "./start.mjs";

const server = await preview({ preview: { port: 4900, strictPort: true }, logLevel: "error" });
const browser = await launch();
const errors = [];

/** The notice's bottom edge and the top of the highest bar in the window's lower half (src/notice-place.ts' rule). */
const measure = (page) =>
  page.evaluate(() => {
    const n = document.getElementById("app-update").getBoundingClientRect();
    const bars = [...document.querySelectorAll("#timeline, .view-controls, #undo-redo")]
      .map((e) => e.getBoundingClientRect())
      .filter((b) => b.width > 0 && b.height > 0 && b.top >= innerHeight / 2);
    const hits = bars.filter((b) => n.left < b.right && b.left < n.right && n.top < b.bottom && b.top < n.bottom).length;
    return { bottom: n.bottom, none: bars.length === 0 && n.bottom <= innerHeight - 8, barTop: Math.min(...bars.map((b) => b.top)), hits };
  });

/** Waits until the notice sits 8 px above the bar (±1 px for rounding), covering none of it. */
async function placed(page, what) {
  let seen;
  for (let i = 0; i < 40; i++) {
    seen = await measure(page);
    if (seen.none) return; // no bar on screen (ImageLab before a picture is open): just clear of the window's edge
    if (seen.hits === 0 && Math.abs(seen.barTop - 8 - seen.bottom) <= 1) return;
    await page.waitForTimeout(50);
  }
  assert.fail(`${what}: the notice's bottom is 8 px above the bar and covers none of it: ${JSON.stringify(seen)}`);
}

/**
 * A notice standing still is placed no more (merge review C2): re-watching the bars on each placing told their sizes
 * again at once, so the notice was placed on every frame for as long as it was up (about 60 a second). A workspace
 * still laying itself out may move a bar a few times on a slow machine, so first the placings must go quiet for half
 * a second within 5 seconds (the loop never did: it placed again every frame), and then over the next second with
 * nothing moving the notice may be placed at most twice (a late answer from a watcher set up just before).
 */
async function still(page, what) {
  const count = () => page.evaluate(() => window.fissionTest.noticePlacings());
  let last = await count();
  let quiet = false;
  for (let waited = 0; waited < 5000 && !quiet; waited += 500) {
    await page.waitForTimeout(500);
    const now = await count();
    quiet = now === last;
    last = now;
  }
  assert.ok(quiet, `${what}: the notice kept being placed for 5 seconds with nothing moving`);
  await page.waitForTimeout(1000);
  const placed = (await count()) - last;
  assert.ok(placed <= 2, `${what}: the notice was placed ${placed} times in a second with nothing moving`);
}

let failed = false;
for (const width of [1280, 375]) {
  try {
    const page = await browser.newPage({ viewport: { width, height: width === 375 ? 740 : 800 } });
    await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
    listenErrors(page, errors);
    await page.goto("http://localhost:4900/?all-workspaces&laser&test-hooks");
    await page.waitForFunction(() => !!window.fissionTest && !!document.getElementById("timeline")?.getBoundingClientRect().height);
    await switchTo(page, "image");
    await page.evaluate(() => window.fissionTest.showNotice("A notice that stays up while the workspace changes"));
    await placed(page, `${width} px, shown in Image`);
    await still(page, `${width} px, shown in Image`);
    await switchTo(page, "design");
    await placed(page, `${width} px, then Design (its bar is higher: the timeline and two-row controls)`);
    await still(page, `${width} px, then Design`);
    await switchTo(page, "image");
    await placed(page, `${width} px, back to Image (its bar is lower)`);
    await switchTo(page, "laser");
    await placed(page, `${width} px, then Laser (its own flat bar)`);
    await page.close();
    console.log(`notice-follow: ${width} px ok`);
  } catch (e) {
    failed = true;
    console.error(`notice-follow: ${width} px FAILED`, e);
  }
}
await browser.close();
await server.close();
assert.deepEqual(errors, [], "no page errors");
if (failed) process.exit(1);
