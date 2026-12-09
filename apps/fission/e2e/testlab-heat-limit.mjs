// Browser check of TestLab's heat-limit warning (behind ?testlab&heat), in a real Chromium on the real kernel: Ben's
// 100 W study of 5 Dec (hottest 107,128.6 °C on a small PLA part) as a box anyone can work by hand.
// - The 40 × 30 × 20 box (x 0..40, y 0..30, z 0..20) from Design, made of PLA; Add a hold, the bottom (z = 0) tapped,
//   20 °C; Add heat, the top (z = 20) tapped, 100 W in all. By hand: the sides let no heat through, so all 100 W flows
//   straight down through A = 40 × 30 mm = 1.2e-3 m² of PLA (k = 0.182 W/(m·K)) over L = 0.02 m, a fall of
//   Q·L/(k·A) = 100 · 0.02 / (0.182 · 1.2e-3) = 9,157.5 K: the top sits at 20 + 9,157.5 = 9,177.5 °C.
// - The card still shows 9,177.5 °C (never capped) and says first, as an alert, that it is far past where PLA melts
//   (160 °C) and softens (57 °C), and that a real part would melt long before. At 375 px with taps the card fits and
//   the bottom bar stays clear.
// Screenshots: E2E_SHOTS=<dir> saves testlab-heat-limit-{1280,375}.png and testlab-heat-limit-card-{1280,375}.png.
import assert from "node:assert/strict";
import { preview } from "vite";
import { launch, listenErrors } from "./browser.mjs";
import { openPanel, pressUntil, startWithBox } from "./start.mjs";
import { stepsFollow } from "./testlab-step.mjs";

const PORT = 4657;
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

// The pinhole camera (navigation.mjs's sums), as testlab-page.mjs.
const sub = (a, b) => a.map((x, i) => x - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => a.map((x) => x / Math.sqrt(dot(a, a)));
const T = Math.tan(Math.PI / 8);
async function screenOf(page, p) {
  const cam = await page.evaluate(() => window.fissionTest.camera());
  const box = await page.locator("#viewport canvas").boundingBox();
  const forward = unit(sub(cam.target, cam.position));
  const right = unit(cross(forward, cam.up));
  const up = cross(right, forward);
  const v = sub(p, cam.position);
  const nx = dot(v, right) / (dot(v, forward) * T * (box.width / box.height));
  const ny = dot(v, up) / (dot(v, forward) * T);
  return { x: box.x + ((nx + 1) / 2) * box.width, y: box.y + ((1 - ny) / 2) * box.height };
}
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
async function newPage(query, width = 1280) {
  const phone = width < 640;
  const context = await browser.newContext({ viewport: { width, height: phone ? 760 : 800 }, ...(phone && { hasTouch: true, isMobile: true }) });
  const page = await context.newPage();
  stepsFollow(page); // H5g3: a press on a set-up control opens its step first on a phone
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  listenErrors(page, errors);
  await page.goto(`${url}${query}#design`);
  return { context, page, tap: phone };
}
const toTestLab = async (page) => {
  await page.evaluate(() => (location.hash = "#simulate"));
  await until(page, () => document.body.dataset.activeWorkspace === "simulate", null, "TestLab shown");
};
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

/** Nothing in the panel runs off its side, and the bottom bar is neither covered nor pushed off the screen. */
async function fits(page, what) {
  const read = () => page.evaluate(() => {
    const panel = document.querySelector("section[aria-label='TestLab study']");
    const p = panel.getBoundingClientRect();
    // The bars along the foot: the view's own controls and the timeline row, each on screen and on top where shown.
    const bars = [...document.querySelectorAll("#viewport .view-controls, #timeline")].map((bar) => {
      const b = bar.getBoundingClientRect();
      const shown = b.height > 0 && b.width > 0 && getComputedStyle(bar).visibility !== "hidden";
      const mid = shown ? document.elementFromPoint((b.left + b.right) / 2, Math.min(b.bottom - 2, (b.top + b.bottom) / 2)) : null;
      return { id: bar.id || bar.className, top: b.top, bottom: b.bottom, shown, onTop: !shown || mid === bar || bar.contains(mid), over: mid ? mid.id || mid.className || mid.tagName : null };
    });
    return { spill: panel.scrollWidth - panel.clientWidth, left: p.left, right: p.right, width: innerWidth, height: innerHeight, bars };
  });
  let r = await read();
  assert.ok(r.spill <= 0 && r.left >= 0 && r.right <= r.width, `${what}: the panel fits: ${JSON.stringify(r)}`);
  // On a phone the Properties sheet covers the foot while open, by design: put away, the bars are there and free.
  if (await page.isVisible("#properties-toggle")) {
    await pressUntil(page, "#properties-toggle", "false", true);
    await page.waitForTimeout(300);
    r = await read();
  }
  for (const b of r.bars.filter((b) => b.shown)) assert.ok(b.bottom <= r.height + 0.5 && b.onTop, `${what}: ${b.id} stays on screen and uncovered: ${JSON.stringify(b)}`);
}


for (const width of [1280, 375]) {
  await check(`100 W into a PLA box at ${width} px: 9,177.5 °C by hand, shown, and the melting warning first`, async () => {
    const { context, page, tap } = await newPage("?testlab&heat&test-hooks", width);
    await startWithBox(page, tap);
    await toTestLab(page);
    await until(page, () => document.querySelector("section[aria-label='TestLab study'] h2")?.textContent === "Study 1: static stress", null, "Study 1 set up");
    await press(page, "[data-testlab=kind-heat]", tap);
    await until(page, () => /^Heat study \d+: heat$/.test(document.querySelector("section[aria-label='TestLab study'] h2")?.textContent ?? ""), null, "the heat study");
    await openPanel(page, "properties", tap);
    await page.selectOption(".testlab-page select[name=heat-material]", "pla");
    await press(page, "[data-testlab=add-held]", tap);
    if (tap) await page.waitForTimeout(300);
    // The bottom faces away from the home view: look up at it from below, then back.
    const home = await page.evaluate(() => window.fissionTest.camera());
    await page.evaluate((h) => {
      const d = Math.hypot(...h.position.map((x, i) => x - h.target[i]));
      const w = [0.4, -0.5, -0.77].map((x) => x / Math.hypot(0.4, 0.5, 0.77));
      window.fissionTest.restoreCamera({ position: h.target.map((t, i) => t + d * w[i]), target: h.target, up: [0, 0, 1] });
    }, home);
    await page.waitForTimeout(200);
    await at(page, [20, 15, 0], tap);
    await until(page, () => document.querySelector("fieldset[data-kind=held] li")?.textContent?.startsWith("Bottom face"), null, "the bottom held");
    await typeIn(page, "fieldset[data-kind=held] input[name=temperature]", "20", tap);
    await until(page, () => document.querySelector("fieldset[data-kind=held] .testlab-page-words")?.textContent === "Held at 20 °C on 1 face", null, "20 °C in words");
    await press(page, "[data-testlab=add-heater]", tap);
    if (tap) await page.waitForTimeout(300);
    await page.evaluate((h) => window.fissionTest.restoreCamera(h), home);
    await page.waitForTimeout(200);
    await at(page, [20, 15, 20], tap);
    await until(page, () => document.querySelector("fieldset[data-kind=heated] li")?.textContent?.startsWith("Top face"), null, "the top heated");
    await press(page, "fieldset[data-kind=heated] [data-testlab=pick-heat]", tap);
    await typeIn(page, "fieldset[data-kind=heated] input[name=amount]", "100", tap);
    await until(page, () => document.querySelector("fieldset[data-kind=heated] .testlab-page-words")?.textContent === "100 W on 1 face", null, "100 W in words");
    await press(page, "[data-testlab=run]", tap);
    await until(page, () => document.querySelector(".testlab-heat-card") !== null || /^Not run|^Stopped|didn't check out/.test(document.querySelector(".testlab-page-status")?.textContent ?? ""), null, "Run's result", 120000);
    assert.equal(await status(page), "");
    assert.equal(await page.locator(".testlab-heat-extreme[data-which=hottest] .testlab-heat-extreme-value").textContent(), "9,177.5 °C");
    assert.equal(await page.locator(".testlab-heat-extreme[data-which=coldest] .testlab-heat-extreme-value").textContent(), "20 °C");
    const limit = page.locator(".testlab-heat-card .testlab-heat-limit");
    assert.equal(await limit.getAttribute("role"), "alert");
    assert.equal(await limit.getAttribute("data-past"), "melts");
    assert.equal(
      await limit.textContent(),
      "Far too hot for PLA: the hottest place, 9,177.5 °C, is past where PLA melts (160 °C), and it starts to soften at 57 °C. The test treats the part as solid at any temperature, so a real part would soften and melt long before it got this hot. Read this as much more heat than the part can take, not as a temperature it would reach.",
    );
    // Said before the set-up lines: the first thing read under the numbers.
    assert.ok(await page.evaluate(() => {
      const w = document.querySelector(".testlab-heat-card .testlab-heat-limit");
      const dl = document.querySelector(".testlab-heat-card .testlab-results-setup");
      return (w.compareDocumentPosition(dl) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    }), "the warning comes before the set-up");
    await openPanel(page, "properties", tap);
    await page.locator(".testlab-heat-card").scrollIntoViewIfNeeded();
    if (shots) {
      await page.screenshot({ path: `${shots}/testlab-heat-limit-${width}.png` });
      await page.locator(".testlab-heat-card").screenshot({ path: `${shots}/testlab-heat-limit-card-${width}.png` });
    }
    await fits(page, "result");
    await context.close();
  });
}

assert.deepEqual(errors, [], "no page errors");
await browser.close();
await server.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
