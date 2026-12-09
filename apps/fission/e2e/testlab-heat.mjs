// Browser check of TestLab's heat study (H4c, behind ?testlab&heat), in a real Chromium on the real kernel.
// - Without ?heat, TestLab offers no Strength / Heat choice.
// - With it, the 40 × 30 × 20 box (x 0..40, y 0..30, z 0..20) from Design: Heat makes the heat study on the box, made of
//   PLA; Add a hold, the bottom (z = 0) tapped, typed 80 °C; Add cooling, the top (z = 20) tapped, still air at 20 °C.
//   Run works it out on the kernel. By hand: the sides let no heat through, so heat flows straight up through PLA
//   (k = 0.182 W/(m·K)) and leaves the top into still air (h = 5 W/(m²·K)), both over A = 40 × 30 mm = 1.2e-3 m².
//   The part's resistance L/(k·A) = 0.02 / (0.182 · 1.2e-3) = 91.58 K/W, the air's 1/(h·A) = 1/(5 · 1.2e-3) =
//   166.67 K/W, in series 258.24 K/W: Q = 60 / 258.24 = 0.2323 W, and the top sits at 20 + 0.2323 · 166.67 = 58.7 °C.
//   The card: hottest 80 °C, coldest 58.7 °C, the hold puts 0.232 W in, the air takes 0.232 W away; the view in the
//   colour map, the red and violet dots each with its legend line; the legend bar from 58.7 °C to 80 °C.
// - The cooling changed to your own 10,000 W/(m²·K) on the front face (y = 0) beside the held bottom: the answer goes
//   past the temperatures set (the mesh is too coarse where they meet), the card warns in words and shows its numbers;
//   H4m: the words name the 0.0182 mm layer and the spacing that clears it, never promising Fine shrinks it.
// - At 375 px with taps: picking puts the Properties sheet away, the hint over the view is in sight, the card, the
//   group boxes fit the width, and the bottom bar stays clear.
// - H4f: Show by the hottest turns the view to look up at the held bottom, Show by the coldest down at the cooled top;
//   Mesh set to Fine runs at 4.99 mm (by hand below) and the top is still 58.7 °C (a straight line in z, exact on any mesh).
// - H4k: Check the mesh after that Fine run solves Normal and says all three numbers settled.
// - H4l: back on Normal, Run and Check the mesh (Fine solved), then Show Fine's result: the card headed "Fine result",
//   its Mesh line, the top still 58.7 °C at 4.99 mm, the check's last line saying so; Back to your run. At 1280 px the
//   straying run (10,000 W/(m²·K) beside the hold) is checked too: the stray line names each run that strays; H4n: and
//   names the 0.0182 mm layer Fine is still too coarse for, and the heat moved line says its watts aren't to be trusted.
// - H4o: the straying run and its check at 375 px too, every line wrapping inside its box; and the box made 0.4 mm high
//   (too big for how thin it is) is refused in TestLab's own words, never the kernel's advice to make a wall thicker.
// - H5b: the bottom held at 80 °C and Cool every other face pressed (nothing to tap): the box says "on every other
//   face (5 now)", the view paints the five faces amber, a room (a hot car, 60 °C) types its temperature and back to a
//   room's 20 °C, a new fluid (air inside a closed box, 2.5 W/(m²·K)) and back to still air, each with its source line.
//   Run: the hold puts in what the five faces take away, between the 1-D bounds by hand: no less than the top alone
//   with insulated sides (0.2323 W, above) and no more than all 4,000 mm² of them at 80 °C, 5 · 4e-3 · 60 = 1.2 W.
//   Screenshots testlab-heat-others-{setup,card}-{1280,375}.png.
// Screenshots: E2E_SHOTS=<dir> saves testlab-heat-fine{,-card}-{1280,375}.png and testlab-heat-stray{,-box}-{1280,375}.png (H4l; 375 px since H4o), testlab-heat-show-{hottest,coldest}-{1280,375}.png, testlab-heat-mesh-{1280,375}.png, testlab-heat-check{,-box}-{1280,375}.png,
// testlab-heat-setup-{1280,375}.png, testlab-heat-result-{1280,375}.png,
// testlab-heat-card-{1280,375}.png, testlab-heat-warning-{1280,375}.png and testlab-heat-too-big-{1280,375}.png (H4o).
import assert from "node:assert/strict";
import { preview } from "vite";
import { launch, listenErrors } from "./browser.mjs";
import { pinProperties } from "./properties.mjs";
import { closePanels, openPanel, pressUntil, startWithBox } from "./start.mjs";
import { openStep, stepsFollow } from "./testlab-step.mjs";

const PORT = 4641;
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

/**
 * H4o: every line of a box wraps inside it: nothing wider than the box (a long number or word would push past the
 * panel's edge on a phone), each text line's right edge within the box, and the box itself inside the screen.
 */
async function fitsInside(page, selector, what) {
  const r = await page.evaluate((sel) => {
    const box = document.querySelector(sel);
    const b = box.getBoundingClientRect();
    const out = [];
    for (const el of box.querySelectorAll("*")) {
      const e = el.getBoundingClientRect();
      if (e.width === 0) continue;
      if (e.right > b.right + 0.5 || e.left < b.left - 0.5) out.push(`${el.tagName}.${el.className}: ${e.left}..${e.right}`);
      if (el.scrollWidth > el.clientWidth + 0.5 && getComputedStyle(el).overflowX !== "visible") out.push(`${el.tagName}.${el.className} scrolls`);
    }
    return { left: b.left, right: b.right, spill: box.scrollWidth - box.clientWidth, width: innerWidth, out };
  }, selector);
  assert.ok(r.spill <= 0 && r.left >= 0 && r.right <= r.width && r.out.length === 0, `${what} fits its box: ${JSON.stringify(r)}`);
}

/** Heat, PLA, the bottom held at 80 °C, the top in still air at 20 °C, all by clicks or taps. */
async function setUpHeat(page, tap, width) {
  await until(page, () => document.querySelector("section[aria-label='TestLab study'] h2")?.textContent === "Study 1: static stress", null, "Study 1 set up");
  await press(page, "[data-testlab=kind-heat]", tap);
  await until(page, () => /^Heat study \d+: heat$/.test(document.querySelector("section[aria-label='TestLab study'] h2")?.textContent ?? ""), null, "the heat study");
  await openPanel(page, "properties", tap);
  await page.selectOption(".testlab-page select[name=heat-material]", "pla");
  await until(page, () => /Lets heat through at 0\.182 W\/\(m·K\)\./.test(document.querySelector(".testlab-page-material")?.textContent ?? ""), null, "PLA's conductivity");
  await press(page, "[data-testlab=add-held]", tap);
  if (tap) await page.waitForTimeout(300); // the sheet sliding away
  // H5g2: on a touch screen the hint also says how to reach a face behind.
  await until(page, () => document.querySelector("#testlab-view-hint")?.textContent === `Tap the faces Hold 1 holds at its temperature. Tap a picked face to let it go.${matchMedia("(pointer: coarse)").matches ? " Tap the same spot again for the face behind it." : ""}`, null, "the hint over the view");
  // The bottom faces away from the home view: the camera turned to look up at it from below (as an orbit would),
  // then put back where it was.
  const home = await page.evaluate(() => window.fissionTest.camera());
  await page.evaluate((h) => {
    const d = Math.hypot(...h.position.map((x, i) => x - h.target[i]));
    const w = [0.4, -0.5, -0.77].map((x) => x / Math.hypot(0.4, 0.5, 0.77));
    window.fissionTest.restoreCamera({ position: h.target.map((t, i) => t + d * w[i]), target: h.target, up: [0, 0, 1] });
  }, home);
  await page.waitForTimeout(200);
  await at(page, [20, 15, 0], tap);
  await until(page, () => document.querySelector("fieldset[data-kind=held] li")?.textContent?.startsWith("Bottom face"), null, "the bottom held");
  await typeIn(page, "fieldset[data-kind=held] input[name=temperature]", "80", tap);
  await until(page, () => document.querySelector("fieldset[data-kind=held] .testlab-page-words")?.textContent === "Held at 80 °C on 1 face", null, "80 °C in words");
  await press(page, "[data-testlab=add-cooler]", tap);
  if (tap) await page.waitForTimeout(300);
  await page.evaluate((h) => window.fissionTest.restoreCamera(h), home);
  await page.waitForTimeout(200);
  await at(page, [20, 15, 20], tap);
  await until(page, () => document.querySelector("fieldset[data-kind=cooled] li")?.textContent?.startsWith("Top face"), null, "the top cooled");
  if (shots) await page.screenshot({ path: `${shots}/testlab-heat-setup-${width}.png` });
  await press(page, "fieldset[data-kind=cooled] [data-testlab=pick-heat]", tap);
  await fits(page, "set-up");
  await openPanel(page, "properties", tap);
}

async function shownResult(page) {
  await until(page, () => document.querySelector(".testlab-heat-card") !== null || /^Not run|^Stopped|didn't check out/.test(document.querySelector(".testlab-page-status")?.textContent ?? ""), null, "Run's result", 120000);
  assert.equal(await status(page), "");
  await until(page, () => Number(document.querySelector("[data-colour-map]")?.getAttribute("data-colour-map") ?? 0) > 0, null, "the colour map drawn");
}

for (const width of [1280, 375]) {
  await check(`a heat study set up, run and read at ${width} px: the top at 58.7 °C by hand`, async () => {
    const { context, page, tap } = await newPage("?testlab&heat&test-hooks", width);
    await startWithBox(page, tap);
    await toTestLab(page);
    await setUpHeat(page, tap, width);
    await press(page, "[data-testlab=run]", tap);
    await shownResult(page);
    assert.equal(await page.locator(".testlab-heat-extreme[data-which=hottest] .testlab-heat-extreme-value").textContent(), "80 °C");
    assert.equal(await page.locator(".testlab-heat-extreme[data-which=coldest] .testlab-heat-extreme-value").textContent(), "58.7 °C");
    const setUp = await page.locator(".testlab-heat-card .testlab-results-setup").evaluate((dl) => [...dl.children].map((e) => e.textContent));
    assert.deepEqual(setUp, ["Part", "Body 1", "Made of", "PLA (lets heat through at 0.182 W/(m·K))", "Hold 1", "Held at 80 °C on 1 face: puts 0.232 W in", "Cooling 1", "Still air at 20 °C (5 W/(m²·K)) on 1 face: takes 0.232 W away"]);
    assert.equal(await page.locator(".testlab-heat-outside").count(), 0);
    const legend = await page.locator(".testlab-heat-results .testlab-results-legend").textContent();
    assert.equal(legend, "58.7 °C80 °C");
    const lines = await page.locator("#viewport .overlay-legend li").evaluateAll((lis) => lis.map((li) => [li.textContent, li.dataset.severity]));
    assert.deepEqual(lines, [["● Red dot: hottest", "error"], ["● Violet dot: coldest", "info"]]);
    await openPanel(page, "properties", tap);
    await page.locator(".testlab-heat-card").scrollIntoViewIfNeeded();
    if (shots) {
      await page.screenshot({ path: `${shots}/testlab-heat-result-${width}.png` });
      await page.locator(".testlab-heat-card").screenshot({ path: `${shots}/testlab-heat-card-${width}.png` });
    }
    await fits(page, "result");
    if (shots && tap) await page.screenshot({ path: `${shots}/testlab-heat-map-${width}.png` }); // the sheet away: the colour map
    // H5a, the probe: a tap on the front face a quarter of the way up reads the temperature there. Heat flows straight
    // up through the 20 mm of PLA and out of the top into still air, so by hand the flow is (80 − 20) / (L/k + 1/h)
    // = 60 / (0.020/0.182 + 1/5) = 60 / 0.30989 = 193.6 W/m², and at z = 5 mm the part is 193.6 × 0.005/0.182 = 5.32 °C
    // under the held bottom: 74.68 °C, a straight line in z that tet10 holds exactly. The tap lands within a few tenths
    // of a millimetre of z = 5 (1.06 °C a millimetre), so the reading is checked to 0.15 °C.
    await closePanels(page, tap);
    await at(page, [20, 0, 5], tap);
    await until(page, () => document.querySelectorAll(".testlab-probe").length === 1, null, "the probe's label");
    const read = await page.locator(".testlab-probe .testlab-probe-value").textContent();
    assert.match(read, /^\d+(\.\d)? °C$/);
    assert.ok(Math.abs(parseFloat(read) - 74.68) <= 0.15, `the probe reads ${read}, by hand 74.68 °C`);
    assert.equal(await page.locator(".testlab-probe-near").count(), 0, "heat has no sharp-spot words");
    if (shots) await page.screenshot({ path: `${shots}/testlab-heat-probe-${width}.png` });
    // H4f, Show: each button turns the view to its dot. The bottom is held at 80 °C, so the hottest place is on the
    // bottom (seen from below: the camera under the target); the coldest is on the cooled top (seen from above).
    const looking = () => page.evaluate(() => {
      const c = window.fissionTest.camera();
      const d = c.position.map((x, i) => x - c.target[i]);
      return d.map((x) => x / Math.hypot(...d));
    });
    const before = await page.evaluate(() => window.fissionTest.camera());
    for (const [which, below] of [["hottest", true], ["coldest", false]]) {
      await openPanel(page, "properties", tap);
      await press(page, `[data-testlab=show-${which}]`, tap);
      await page.waitForTimeout(900); // the half-second glide
      const d = await looking();
      assert.ok(below ? d[2] < -0.3 : d[2] > 0.3, `Show ${which}: looking from ${d.map((x) => x.toFixed(2))}`);
      if (shots) await page.screenshot({ path: `${shots}/testlab-heat-show-${which}-${width}.png` });
    }
    // H4f, Mesh: Fine sends half the kernel's own size. The box 40 × 30 × 20: thinnest 20, diagonal 53.9, so the
    // kernel's own max(10, 0.9) = 10 mm under 20/1.5; Fine 10/2 taken 1e-6 smaller, three figures down: 4.99 mm. Heat
    // flowing straight up is a straight line in z, which every mesh holds exactly: the top is still 58.7 °C.
    await openPanel(page, "properties", tap);
    await page.selectOption(".testlab-page select[name=heat-mesh]", "fine");
    await until(page, () => /^Fine: half the usual size/.test(document.querySelector(".testlab-heat-mesh .testlab-page-words")?.textContent ?? ""), null, "Fine's words");
    await press(page, "[data-testlab=run]", tap);
    await shownResult(page);
    assert.equal(await page.locator(".testlab-heat-extreme[data-which=coldest] .testlab-heat-extreme-value").textContent(), "58.7 °C");
    assert.match(await page.locator(".testlab-heat-results .testlab-results-how").textContent(), /A fine mesh of [\d,]+ tetrahedra \(ten points each\) with [\d,]+ points, about 4\.99 mm apart/);
    await openPanel(page, "properties", tap);
    await openStep(page, "mesh"); // on a phone, the set-up's steps (H5g3)
    await page.locator(".testlab-heat-mesh").scrollIntoViewIfNeeded();
    if (shots) await page.screenshot({ path: `${shots}/testlab-heat-mesh-${width}.png` });
    await fits(page, "fine result");
    // H4k, Check the mesh after the Fine run: only Normal is solved (10 mm). Heat flowing straight up is a straight line
    // in z on both meshes, so all three numbers settle: hottest 80 °C (held), coldest 58.7 °C, 0.232 W moved.
    await press(page, ".testlab-heat-results [data-testlab=check-mesh]", tap);
    await until(page, () => document.querySelector(".testlab-heat-results .testlab-meshcheck-verdict") !== null || document.querySelector(".testlab-meshcheck-refused") !== null, null, "the heat check", 120000);
    assert.equal(await page.locator(".testlab-meshcheck-verdict").textContent(), "Settled: the hottest, the coldest and the heat moved each changed by 5% or less from Normal to Fine.");
    const checked = await page.locator(".testlab-heat-results .testlab-meshcheck-lines li").allTextContents();
    assert.match(checked[0], /^Normal: [\d,]+ points about 10 mm apart\. Fine: [\d,]+ points about 4\.99 mm apart\.$/);
    assert.match(checked[1], /^Hottest: 80 °C on Normal, 80 °C on Fine \(no change\): settled\.$/);
    assert.match(checked[2], /^Coldest: 58\.7 °C on Normal, 58\.7 °C on Fine \((no change|less than a millionth of the 60 °C span)\): settled\.$/);
    assert.match(checked[3], /^Heat moved: 0\.232 W on Normal, 0\.232 W on Fine \((no change|less than a millionth)\): settled\.$/);
    await page.locator(".testlab-heat-results .testlab-meshcheck").scrollIntoViewIfNeeded();
    if (shots) {
      await page.screenshot({ path: `${shots}/testlab-heat-check-${width}.png` });
      await page.locator(".testlab-heat-results .testlab-meshcheck").screenshot({ path: `${shots}/testlab-heat-check-box-${width}.png` });
    }
    await fits(page, "heat check");
    // H4l, Show Fine's result: Mesh back to Normal and Run (10 mm), Check the mesh solves Fine (4.99 mm); its result
    // goes above in the Run's place. The top is a straight line in z on any mesh: 58.7 °C on Fine too.
    await openPanel(page, "properties", tap);
    await page.selectOption(".testlab-page select[name=heat-mesh]", "normal");
    await press(page, "[data-testlab=run]", tap);
    await shownResult(page);
    assert.match(await page.locator(".testlab-heat-results .testlab-results-how").textContent(), /about 10 mm apart/);
    await openPanel(page, "properties", tap);
    await press(page, ".testlab-heat-results [data-testlab=check-mesh]", tap);
    await until(page, () => document.querySelector(".testlab-heat-results [data-testlab=show-fine]") !== null || document.querySelector(".testlab-meshcheck-refused") !== null, null, "the heat check with Fine's run", 120000);
    assert.equal(await page.locator(".testlab-heat-results [data-testlab=show-fine]").textContent(), "Show Fine's result");
    await press(page, ".testlab-heat-results [data-testlab=show-fine]", tap);
    await until(page, () => document.querySelector(".testlab-heat-results h3")?.textContent === "Fine result", null, "Fine's result shown");
    assert.equal(await page.locator(".testlab-heat-extreme[data-which=coldest] .testlab-heat-extreme-value").textContent(), "58.7 °C");
    assert.match(await page.locator(".testlab-heat-card").textContent(), /MeshFine, from Check the mesh \(not the run you made\)/);
    assert.match(await page.locator(".testlab-heat-results .testlab-results-how").textContent(), /A fine mesh of [\d,]+ tetrahedra \(ten points each\) with [\d,]+ points, about 4\.99 mm apart/);
    const fineLines = await page.locator(".testlab-heat-results .testlab-meshcheck-lines li").allTextContents();
    assert.equal(fineLines.at(-1), "The result above is Fine's run from this check, not the run you made: Back to your run shows yours again.");
    assert.equal(await page.locator(".testlab-heat-results [data-testlab=show-fine]").textContent(), "Back to your run");
    await page.locator(".testlab-heat-card").scrollIntoViewIfNeeded();
    if (shots) {
      await page.screenshot({ path: `${shots}/testlab-heat-fine-${width}.png` });
      await page.locator(".testlab-heat-results").screenshot({ path: `${shots}/testlab-heat-fine-card-${width}.png` });
    }
    await fits(page, "Fine's result");
    await press(page, ".testlab-heat-results [data-testlab=show-fine]", tap);
    await until(page, () => document.querySelector(".testlab-heat-results h3")?.textContent === "Result", null, "the Run's result again");
    assert.match(await page.locator(".testlab-heat-results .testlab-results-how").textContent(), /about 10 mm apart/);
    await page.evaluate((h) => window.fissionTest.restoreCamera(h), before); // back to where the checks below tap
    await page.waitForTimeout(200);
    {
      // H4o: at both widths (375 px with taps since H4o: the film words make these lines the longest TestLab writes).
      // The cooling moved to the front face (y = 0), your own 10,000 W/(m²·K): beside the held bottom, the mesh is too
      // coarse for the thin layer k/h = 0.018 mm there, so the answer strays past 20..80 °C: said in words, not clamped.
      await press(page, "fieldset[data-kind=cooled] li button", tap);
      await page.selectOption("fieldset[data-kind=cooled] select[name=fluid]", "own");
      await typeIn(page, "fieldset[data-kind=cooled] input[name=coefficient]", "10000", tap);
      await press(page, "fieldset[data-kind=cooled] [data-testlab=pick-heat]", tap);
      await at(page, [20, 0, 10], tap);
      await until(page, () => document.querySelector("fieldset[data-kind=cooled] li")?.textContent?.startsWith("Front face"), null, "the front cooled");
      await press(page, "fieldset[data-kind=cooled] [data-testlab=pick-heat]", tap);
      await press(page, "[data-testlab=run]", tap);
      await shownResult(page);
      const warning = page.locator(".testlab-heat-outside");
      assert.equal(await warning.count(), 1, "warned");
      assert.match(await warning.textContent(), /past the temperatures you set/);
      // H4m: the warning names the layer instead of promising Fine shrinks it. PLA in water: k/h = 0.182 / 10,000 m =
      // 0.0182 mm, against Normal's points about 10 mm apart (549 layers); it clears only near ten layers per spacing,
      // 0.182 mm, (10 / 0.182)³ = 54.945³ = 165,877 times the points (figure says it to the unit).
      const words = await warning.textContent();
      assert.doesNotMatch(words, /should shrink|Run it again/);
      assert.match(words, /Cooling 1 takes heat so strongly that where its faces meet a face held or cooled at another temperature, the temperature changes across a layer about 0\.0182 mm thin, far thinner than this mesh's points, about 10 mm apart, can follow\./);
      assert.match(words, /only once its points are about 0\.182 mm apart, about 165,8\d\d times the points of this run\. Check the mesh, under the result, runs Fine and shows how much of it is left\.$/);
      const shown = (which) => page.locator(`.testlab-heat-extreme[data-which=${which}] .testlab-heat-extreme-value`).textContent();
      const coldest = Number((await shown("coldest")).replace("−", "-").replace(" °C", ""));
      const hottest = Number((await shown("hottest")).replace(" °C", ""));
      assert.ok(coldest < 20 || hottest > 80, `shown as worked out: ${coldest} to ${hottest} °C`);
      await warning.scrollIntoViewIfNeeded();
      if (shots) await page.screenshot({ path: `${shots}/testlab-heat-warning-${width}.png` });
      await fitsInside(page, ".testlab-heat-outside", "the stray warning");
      // H4l: Check the mesh on the straying run: a line says which runs go past the temperatures set and by how much.
      await press(page, ".testlab-heat-results [data-testlab=check-mesh]", tap);
      await until(page, () => document.querySelector(".testlab-heat-results .testlab-meshcheck-verdict") !== null || document.querySelector(".testlab-meshcheck-refused") !== null, null, "the straying run's check", 120000);
      const strayed = await page.locator(".testlab-heat-results .testlab-meshcheck-lines li").allTextContents();
      const line = strayed.find((l) => / past the temperatures you set, which the real part can't do/.test(l));
      assert.ok(line, strayed.join("\n"));
      assert.match(line, /^(Both answers go past the temperatures you set, which the real part can't do: Normal by [\d.]+ °C, Fine by [\d.]+ °C \([\d.]+% of the [\d.]+ °C span\)|Normal's answer goes [\d.]+ °C past|Fine's answer goes [\d.]+ °C \()/);
      console.log(`  stray check: ${await page.locator(".testlab-meshcheck-verdict").textContent()} | ${strayed.join(" | ")}`);
      // H4n: Fine (4.99 mm apart) is 274 of the 0.0182 mm layers, past FILM_CELLS (10), and strays: the stray line names
      // the layer and the spacing that clears it (0.182 mm), and the heat moved line says the watts through Cooling 1's
      // faces aren't to be trusted on either mesh.
      assert.match(line, /Fine by /, "Fine strays too");
      assert.match(line, /Cooling 1 changes the temperature across a layer about 0\.0182 mm thin, and Fine's points, about 4\.99 mm apart, are 274 times that: a mesh clears it only once its points are about 0\.182 mm apart\.$/);
      const moved = strayed.find((l) => l.startsWith("Heat moved:"));
      assert.match(moved, /not settled\. Where Cooling 1's faces meet a face held or cooled at another temperature, .* aren't to be trusted on either mesh\./);
      await page.locator(".testlab-heat-results .testlab-meshcheck").scrollIntoViewIfNeeded();
      if (shots) {
        await page.screenshot({ path: `${shots}/testlab-heat-stray-${width}.png` });
        await page.locator(".testlab-heat-results .testlab-meshcheck").screenshot({ path: `${shots}/testlab-heat-stray-box-${width}.png` });
      }
      await fitsInside(page, ".testlab-heat-results .testlab-meshcheck", "the straying run's check");
      await fits(page, "the straying run's check");
    }
    await context.close();
  });
}

// H4q: at 0.2 mm the surface mesh's own cap is reached first, and its refusal asked to "choose a larger mesh size",
// which Normal (no size chosen) can't do: said in TestLab's words too. 40 · 30 / 0.2² = 30,000 against 13,333.
const TOO_THIN = [
  { height: "0.3", volume: "360 mm³", said: /^Not run: This part's Normal mesh needs more points than TestLab can solve \(at most [\d,]+\)\. A mesh's points must be about as close together as the part's thinnest walls and smallest details are small, so a part that is large for how thin it is needs a great many\.$/, shot: "too-big" },
  { height: "0.2", volume: "240 mm³", said: /^Not run: This part's Normal mesh needs more than [\d,]+ points over its faces, more than TestLab can mesh\. A mesh's points must be about as close together as the part's thinnest walls and smallest details are small, so a part that is large for how thin it is needs a great many\.$/, shot: "too-big-surface" },
];
for (const width of [1280, 375]) for (const thin of TOO_THIN) {
  // H4o: the box made 0.3 mm high in Design (40 × 30 × 0.3): the kernel's own mesh must be about as fine as the part is
  // thin, so Normal needs more points than TestLab can solve. Points grow as area / thickness². By the probe on kernel
  // 0.33.93 a stress test refused 100 × 60 × 1 (6,000) and took 100 × 60 × 2 (1,500); since 0.33.102 a heat test takes
  // three times the points, so 0.4 mm (7,500) now runs, and 40 · 30 / 0.3² = 13,333 is past twice 6,000. (At 0.2 mm,
  // 30,000, the surface mesh alone is past its own limit first, a refusal said in other words.)
  // The status says it in TestLab's words: no thicker wall, no mesh size to type.
  await check(`a part too big for how thin it is is refused in TestLab's words at ${width} px (${thin.height} mm)`, async () => {
    const { context, page, tap } = await newPage("?testlab&heat&test-hooks", width);
    await startWithBox(page, tap);
    await toTestLab(page);
    await setUpHeat(page, tap, width);
    await page.evaluate(() => (location.hash = "#design"));
    await until(page, () => document.body.dataset.activeWorkspace === "design", null, "Design shown");
    await pinProperties(page);
    await openPanel(page, "properties", tap);
    await page.fill("#height", thin.height);
    await page.press("#height", "Enter");
    await until(page, (v) => document.querySelector("#volume")?.textContent === v, thin.volume, `the box ${thin.height} high`); // 40 × 30 × 0.3 = 360, × 0.2 = 240
    await toTestLab(page);
    await until(page, () => (document.querySelector(".testlab-page-status")?.textContent ?? "x") === "", null, "the held and cooled faces found again");
    await press(page, "[data-testlab=run]", tap);
    await until(page, () => /^Not run/.test(document.querySelector(".testlab-page-status")?.textContent ?? ""), null, "refused", 120000);
    const said = await status(page);
    assert.match(said, thin.said);
    assert.doesNotMatch(said, /mesh size|thicker/i);
    await page.locator(".testlab-page-status").scrollIntoViewIfNeeded();
    if (shots) await page.screenshot({ path: `${shots}/testlab-heat-${thin.shot}-${width}.png` });
    await fitsInside(page, ".testlab-page-status", "the refusal");
    await fits(page, "the refusal");
    await context.close();
  });
}

for (const width of [1280, 375]) {
  await check(`H5b: every other face in still air at ${width} px, with a room and a fluid chosen, run between the bounds by hand`, async () => {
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
    const home = await page.evaluate(() => window.fissionTest.camera());
    await page.evaluate((h) => {
      const d = Math.hypot(...h.position.map((x, i) => x - h.target[i]));
      const w = [0.4, -0.5, -0.77].map((x) => x / Math.hypot(0.4, 0.5, 0.77));
      window.fissionTest.restoreCamera({ position: h.target.map((t, i) => t + d * w[i]), target: h.target, up: [0, 0, 1] });
    }, home);
    await page.waitForTimeout(200);
    await at(page, [20, 15, 0], tap);
    await until(page, () => document.querySelector("fieldset[data-kind=held] li")?.textContent?.startsWith("Bottom face"), null, "the bottom held");
    await page.evaluate((h) => window.fissionTest.restoreCamera(h), home);
    await typeIn(page, "fieldset[data-kind=held] input[name=temperature]", "80", tap);
    await press(page, "fieldset[data-kind=held] [data-testlab=pick-heat]", tap);
    await press(page, "[data-testlab=add-others]", tap);
    await until(page, () => /on every other face \(5 now\)/.test(document.querySelector("fieldset[data-others=true]")?.textContent ?? ""), null, "every other face, 5 now");
    assert.equal(await page.locator("fieldset[data-others=true] [data-testlab=pick-heat]").count(), 0, "nothing to pick");
    assert.equal(await page.locator("[data-testlab=add-others]").count(), 0, "offered once");
    assert.equal(await page.locator("#testlab-view-hint").filter({ hasText: "Tap the faces" }).count(), 0, "no picking started");
    // A room types its number; a new fluid shows its source.
    await page.selectOption("fieldset[data-others=true] select[name=room]", "car");
    await until(page, () => document.querySelector("fieldset[data-others=true] input[name=temperature]")?.value === "60", null, "a hot car's 60 °C");
    await page.selectOption("fieldset[data-others=true] select[name=fluid]", "closed-box");
    await until(page, () => /Air inside a closed box: .*Table 1\.1/.test(document.querySelector("fieldset[data-others=true] .testlab-page-sources")?.textContent ?? ""), null, "the closed box's source");
    await page.selectOption("fieldset[data-others=true] select[name=room]", "room");
    await page.selectOption("fieldset[data-others=true] select[name=fluid]", "still-air");
    await until(page, () => /^Still air at 20 °C \(5 W\/\(m²·K\)\) on every other face \(5 now\)/.test(document.querySelector("fieldset[data-others=true] .testlab-page-words")?.textContent ?? ""), null, "back to still air at 20 °C");
    await page.locator("fieldset[data-others=true]").scrollIntoViewIfNeeded();
    if (shots) await page.screenshot({ path: `${shots}/testlab-heat-others-setup-${width}.png` });
    await fitsInside(page, "fieldset[data-others=true]", "the every-other-face box");
    await fits(page, "every other face set up");
    await press(page, "[data-testlab=run]", tap);
    await shownResult(page);
    assert.equal(await page.locator(".testlab-heat-extreme[data-which=hottest] .testlab-heat-extreme-value").textContent(), "80 °C");
    const setUp = await page.locator(".testlab-heat-card .testlab-results-setup").evaluate((dl) => [...dl.children].map((e) => e.textContent));
    const watts = (w) => Number(/: (?:puts|takes) ([\d.]+) W/.exec(w)[1]);
    assert.equal(setUp[5].replace(/: puts.*/, ""), "Held at 80 °C on 1 face");
    assert.match(setUp[7], /^Still air at 20 °C \(5 W\/\(m²·K\)\) on every other face: takes [\d.]+ W away$/);
    const q = watts(setUp[5]);
    assert.equal(watts(setUp[7]), q, "what the hold puts in, the air takes away");
    assert.ok(q > 0.2323 && q < 1.2, `${q} W between 0.2323 and 1.2 W`);
    await openPanel(page, "properties", tap);
    await page.locator(".testlab-heat-card").scrollIntoViewIfNeeded();
    if (shots) await page.locator(".testlab-heat-card").screenshot({ path: `${shots}/testlab-heat-others-card-${width}.png` });
    await fits(page, "every other face's result");
    await context.close();
  });
}

/** Settings > General > Temperatures (H5c2): picks °C or °F as a person would, and closes Settings. */
async function chooseTemperature(page, unit) {
  if (await page.locator("#menu-toggle").isVisible()) await page.click("#menu-toggle");
  await page.click("#settings-open");
  await page.waitForSelector("#settings[open]");
  await page.click(`#settings [data-section=general] [data-temperature=${unit}]`);
  assert.equal(await page.getAttribute(`#settings [data-temperature=${unit}]`, "aria-checked"), "true");
  if (shots) await page.screenshot({ path: `${shots}/testlab-heat-settings-${unit}-${page.viewportSize().width}.png` });
  await page.click("#settings .close");
  await page.waitForFunction(() => !document.querySelector("#settings")?.hasAttribute("open"));
}

for (const width of [1280, 375]) {
  await check(`H5c2: Settings > Temperatures > °F words the run's result in °F at ${width} px; 212 °F typed is 100 °C kept; °C again`, async () => {
    const { context, page, tap } = await newPage("?testlab&heat&test-hooks", width);
    await startWithBox(page, tap);
    await toTestLab(page);
    await setUpHeat(page, tap, width);
    await press(page, "[data-testlab=run]", tap);
    await shownResult(page);
    await chooseTemperature(page, "F");
    assert.equal(await page.evaluate(() => document.documentElement.dataset.temperature), "F");
    // By hand: 80 °C is 80 × 9/5 + 32 = 176 °F; the top's 58.7 °C (the first check's) is 105.66 + 32 = 137.66, so 137.7 °F
    // (the kernel's own coldest, about 58.69 °C, rounds the same).
    await openPanel(page, "properties", tap);
    await until(page, () => document.querySelector(".testlab-heat-extreme[data-which=hottest] .testlab-heat-extreme-value")?.textContent === "176 °F", null, "the hottest in °F");
    assert.equal(await page.locator(".testlab-heat-extreme[data-which=coldest] .testlab-heat-extreme-value").textContent(), "137.7 °F");
    const setUp = await page.locator(".testlab-heat-card .testlab-results-setup").evaluate((dl) => [...dl.children].map((e) => e.textContent));
    assert.equal(setUp[5], "Held at 176 °F on 1 face: puts 0.232 W in");
    assert.equal(setUp[7], "Still air at 68 °F (5 W/(m²·K)) on 1 face: takes 0.232 W away");
    assert.equal(await page.locator(".testlab-heat-results .testlab-results-legend").textContent(), "137.7 °F176 °F");
    assert.equal(await page.inputValue("fieldset[data-kind=held] input[name=temperature]"), "176");
    assert.equal(await page.locator("fieldset[data-kind=held] .testlab-heat-unit").textContent(), "°F");
    // The view's dots say it too, and the page says no bare °C anywhere (a quoted source keeps its °C with the °F after it).
    const words = await page.evaluate(() => document.querySelector("section[aria-label='TestLab study']").textContent + [...document.querySelectorAll("#viewport .overlay-legend li")].map((li) => li.textContent + (li.title ?? "")).join(""));
    assert.deepEqual([...words.matchAll(/.{0,30}°C(?! \([^)]*°F\))(?!\/).{0,10}/g)].map((m) => m[0]), [], "no bare °C on the page");
    await page.locator(".testlab-heat-card").scrollIntoViewIfNeeded();
    if (shots) {
      await page.screenshot({ path: `${shots}/testlab-heat-fahrenheit-${width}.png` });
      await page.locator(".testlab-heat-card").screenshot({ path: `${shots}/testlab-heat-fahrenheit-card-${width}.png` });
    }
    await fits(page, "the result in °F");
    // Boiling water typed in °F: 212 °F is (212 − 32) × 5/9 = 100 °C, kept, shown 212 again (and 100 once °C is chosen, below).
    await typeIn(page, "fieldset[data-kind=held] input[name=temperature]", "212", tap);
    await until(page, () => document.querySelector("fieldset[data-kind=held] .testlab-page-words")?.textContent === "Held at 212 °F on 1 face", null, "212 °F in words");
    assert.equal(await page.inputValue("fieldset[data-kind=held] input[name=temperature]"), "212");
    if (shots) await page.screenshot({ path: `${shots}/testlab-heat-fahrenheit-setup-${width}.png` });
    // Back to °C: the hold shows 100 and its words say °C.
    await chooseTemperature(page, "C");
    await openPanel(page, "properties", tap);
    await until(page, () => document.querySelector("fieldset[data-kind=held] .testlab-page-words")?.textContent === "Held at 100 °C on 1 face", null, "100 °C in words");
    assert.equal(await page.inputValue("fieldset[data-kind=held] input[name=temperature]"), "100");
    await context.close();
  });
}

await check("H5c2: without ?heat, Settings has no Temperatures row (nothing there uses it)", async () => {
  const { context, page } = await newPage("?testlab&test-hooks");
  await startWithBox(page, false);
  await page.click("#settings-open");
  await page.waitForSelector("#settings[open]");
  assert.equal(await page.locator("#settings [data-unit=mm]").count(), 1, "the Units row is there");
  assert.equal(await page.locator("#settings [data-temperature]").count(), 0);
  await context.close();
});

await check("without ?heat there is no Strength or Heat choice", async () => {
  const { context, page, tap } = await newPage("?testlab&test-hooks");
  await startWithBox(page, tap);
  await toTestLab(page);
  await until(page, () => document.querySelector("section[aria-label='TestLab study'] h2")?.textContent === "Study 1: static stress", null, "Study 1 set up");
  assert.equal(await page.locator("[data-testlab=kind-heat]").count(), 0);
  await context.close();
});

assert.deepEqual(errors, [], "no page errors");
await browser.close();
await server.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
