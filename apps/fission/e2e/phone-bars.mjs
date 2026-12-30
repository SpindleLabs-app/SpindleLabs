// Browser check of the phone's two bars (Ben's iPhone 16 Pro screenshot, 27 Dec 2026), on the built app; touch only.
// 1. The Design toolbar scrolled anywhere: no tool shows left of the pinned Search or through it, at 402 and 320 px wide and
//    held sideways (874 x 340, 568 x 320). A tool's words stay inside its own button (568 x 320). In a sketch, where
//    nothing is pinned, the row fades at its left edge.
// 2. The view bar on two rows (361 to 430 px): Top, Front and Right stand under Orbit, Pan and Zoom, Fit over Home, and one
//    line runs down the whole bar between Zoom and Fit, another across from it between the two rows of three; no group draws a line of its own. As on an iPhone, which has no
//    Full screen button, and with one.
// 3. Where the bar wraps by itself (700 px with the assistant open) the group that starts the second row has no line before it.
// 4. Where the view bar is one swiped row (320 px; 568 x 320) it fades at the edge more lies past, and not at its end.
// Each was red on the build before. Screenshots go to E2E_SHOTS when set. Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { preview } from "vite";
import { chosen, launch, listenErrors } from "./browser.mjs";
import { startWithBox } from "./start.mjs";

const PORT = 4683;
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: "error" });
const browser = await launch();
const shots = process.env.E2E_SHOTS;
const errors = [];
let failed = 0;
async function check(name, fn) {
  if (!chosen(name)) return;
  try {
    await fn();
    console.log(`ok - ${name}`);
  } catch (e) {
    failed++;
    console.log(`not ok - ${name}\n  ${(e.stack ?? String(e)).split("\n").join("\n  ")}`);
  }
}
async function open(width, height, { fullScreen = false, touch = true } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch });
  const page = await context.newPage();
  await page.addInitScript((has) => {
    indexedDB.deleteDatabase("fission");
    Object.defineProperty(Document.prototype, "fullscreenEnabled", { get: () => has });
  }, fullScreen);
  listenErrors(page, errors);
  await page.goto(`http://localhost:${PORT}/`);
  await startWithBox(page, touch);
  return { page, context };
}
const frames = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const shot = async (page, name) => shots && page.screenshot({ path: `${shots}/phone-bars-${name}.png` });

for (const [w, h] of [[402, 686], [320, 568], [874, 340], [568, 320]]) {
  await check(`${w} x ${h}: no tool shows beside or through the pinned Search, however far the toolbar is scrolled`, async () => {
    const { page, context } = await open(w, h);
    const end = await page.$eval("#toolbar", (t) => t.scrollWidth - t.clientWidth);
    assert.ok(end > 60, `the toolbar scrolls (${end} px)`);
    for (let at = 0; at <= end; at += 23) {
      await page.$eval("#toolbar", (t, x) => { t.scrollLeft = x; }, at);
      await frames(page); // data-more follows the scroll event
      // Everything from the toolbar card's left edge to Search's right one is Search (or, before any scroll, the bare row).
      const stray = await page.evaluate(() => {
        const row = document.getElementById("toolbar"), pinned = row.querySelector(".command-search-button");
        const r = pinned.getBoundingClientRect(), bar = row.getBoundingClientRect(), out = [];
        for (let x = bar.left + 2; x < r.right - 1; x += 3) for (const y of [bar.top + 8, bar.top + bar.height / 2, bar.bottom - 8]) {
          const hit = document.elementFromPoint(x, y);
          if (hit !== row && !pinned.contains(hit)) out.push(`${x},${y}: ${hit?.id || hit?.className}`);
        }
        const ground = getComputedStyle(pinned);
        return { out, left: r.left - bar.left - row.clientLeft, painted: ground.backgroundImage !== "none" || /^rgb\(/.test(ground.backgroundColor), soft: getComputedStyle(pinned, "::after").content !== "none" };
      });
      assert.deepEqual(stray.out, [], `scrolled ${at}`);
      assert.ok(stray.painted, "Search has a ground of its own, so what passes under it is hidden");
      if (at > 1) assert.ok(stray.left <= 0.5 && stray.soft, `scrolled ${at}: Search reaches the card's edge with a soft edge after it ${JSON.stringify(stray)}`);
    }
    await page.$eval("#toolbar", (t) => { t.scrollLeft = 110; });
    await frames(page);
    await shot(page, `search-${w}`);
    await context.close();
  });
}

await check("568 x 320: each tool's words stay inside its button", async () => {
  const { page, context } = await open(568, 320);
  const over = await page.$$eval("#toolbar .toolbar-group-tool", (tools) => tools.filter((t) => t.checkVisibility()).filter((t) => {
    const b = t.getBoundingClientRect(), word = t.querySelector(".tool-word")?.getBoundingClientRect();
    return word && word.width > 2 && (word.left < b.left - 0.5 || word.right > b.right + 0.5);
  }).map((t) => t.id));
  assert.deepEqual(over, []);
  await context.close();
});

await check("402 x 686: in a sketch, with nothing pinned, the toolbar fades at its left edge once scrolled", async () => {
  const { page, context } = await open(402, 686);
  await page.tap("#create-sketch");
  await page.locator("#float-plane-XY, #sketch-plane-XY").locator("visible=true").first().tap();
  await page.waitForFunction(() => document.querySelector("#toolbar .sketchbar-create:not([hidden])") !== null);
  const left = () => page.$eval("#toolbar", (t) => [getComputedStyle(t).maskImage !== "none", getComputedStyle(t).getPropertyValue("--scroll-more-left").trim()]);
  assert.deepEqual(await left(), [true, "0px"], "at the start only the right fades");
  await page.$eval("#toolbar", (t) => { t.scrollLeft = 110; });
  await page.waitForFunction(() => document.getElementById("toolbar").dataset.more === "left right");
  assert.deepEqual(await left(), [true, "40px"]);
  await shot(page, "sketch-402");
  await context.close();
});

/** The view bar: each button's middle, the lines drawn before its groups, and the phone's one line. */
const lines = (page) => page.evaluate(() => {
  const bar = document.querySelector("#viewport .view-controls");
  const mid = {};
  for (const b of bar.querySelectorAll("button")) {
    const r = b.getBoundingClientRect();
    mid[b.getAttribute("aria-label")] = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  const clear = (c) => c === "transparent" || /, 0\)$/.test(c);
  const groups = [...bar.querySelectorAll(".nav-group")].map((g) => {
    const s = getComputedStyle(g);
    return { first: g.querySelector("button").getAttribute("aria-label"), line: s.display !== "contents" && parseFloat(s.borderLeftWidth) > 0 && !clear(s.borderLeftColor) };
  });
  const one = getComputedStyle(bar.querySelector('.nav-group:has(> [data-view="fit"])'), "::before");
  const across = getComputedStyle(bar.querySelector('.nav-group:has(> [data-view="top"])'), "::before");
  return { across: across.content === "none" ? null : { width: parseFloat(across.width), height: across.height }, inner: bar.clientWidth - 12, mid, lined: groups.filter((g) => g.line).map((g) => g.first), one: one.content === "none" ? null : { width: one.width, height: parseFloat(one.height) }, height: bar.getBoundingClientRect().height };
});

for (const [w, h, fullScreen] of [[361, 700, false], [375, 667, false], [402, 686, false], [402, 686, true], [430, 800, false]]) {
  await check(`${w} x ${h}${fullScreen ? " with Full screen" : ""}: the view bar's two rows line up, with one line down the bar`, async () => {
    const { page, context } = await open(w, h, { fullScreen });
    const b = await lines(page);
    for (const [over, under] of [["Orbit", "Top"], ["Pan", "Front"], ["Zoom", "Right"], ...(fullScreen ? [["Fit", "Home"], ["Look at", "Full screen"]] : [])]) {
      assert.ok(Math.abs(b.mid[over].x - b.mid[under].x) <= 1 && b.mid[under].y > b.mid[over].y + 40, `${under} under ${over} ${JSON.stringify(b.mid)}`);
    }
    // Home alone stands midway between Fit and Look at.
    if (!fullScreen) assert.ok(Math.abs(b.mid.Home.x - (b.mid.Fit.x + b.mid["Look at"].x) / 2) <= 1, `Home in the middle ${JSON.stringify(b.mid)}`);
    // Even columns: Orbit to Pan as far as Zoom to Fit.
    assert.ok(Math.abs((b.mid.Pan.x - b.mid.Orbit.x) - (b.mid.Fit.x - b.mid.Zoom.x)) <= 1, "even columns");
    assert.deepEqual(b.lined, [], "no group draws a line of its own");
    // Two 44 px rows and the 7 px between are 95 px; the line keeps 6 px clear at each end: 83.
    assert.deepEqual(b.one, { width: "1px", height: 83 });
    // The line between the rows: the first three of the five columns, less the 10 px it starts in by.
    assert.ok(b.across?.height === "1px" && Math.abs(b.across.width - (b.inner * 3 / 5 - 10)) <= 1, `the line between the rows ${JSON.stringify([b.across, b.inner])}`);
    await shot(page, `view-${w}${fullScreen ? "-full" : ""}`);
    await context.close();
  });
}

await check("700 x 800 with the assistant open: the bar wraps, and no line stands before the group that starts the second row", async () => {
  const { page, context } = await open(700, 800, { touch: false });
  assert.deepEqual((await lines(page)).lined, ["Fit", "Home"], "on one row, a line before each later group");
  await page.click("#assistant-toggle");
  await page.waitForFunction(() => document.querySelector("#viewport .view-controls").getBoundingClientRect().height > 60);
  await frames(page);
  const b = await lines(page);
  assert.ok(b.mid.Home.y > b.mid.Orbit.y + 20, "Home on the second row");
  assert.deepEqual(b.lined, ["Fit"]);
  await shot(page, "wrapped-700");
  await context.close();
});

for (const [w, h] of [[320, 568], [568, 320]]) {
  await check(`${w} x ${h}: the view bar, one swiped row, fades at the edge more lies past, and not at its end`, async () => {
    const { page, context } = await open(w, h, { fullScreen: true });
    const fade = () => page.$eval("#view-controls", (b) => { const s = getComputedStyle(b); return [s.maskImage !== "none", s.getPropertyValue("--scroll-more-left"), s.getPropertyValue("--scroll-more-right")]; });
    assert.deepEqual(await fade(), [true, "0px", "40px"], "at the start");
    await shot(page, `swiped-${w}`);
    await page.$eval("#view-controls", (b) => { b.scrollLeft = b.scrollWidth; });
    await frames(page);
    assert.deepEqual(await fade(), [true, "40px", "0px"], "at the end");
    await context.close();
  });
}

await check("no page or console errors", async () => assert.deepEqual(errors, []));
await browser.close();
await server.close();
process.exit(failed ? 1 : 0);
