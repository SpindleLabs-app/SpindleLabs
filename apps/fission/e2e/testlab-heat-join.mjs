// Browser check of heat tests of joined bodies (TestLab H4d, behind ?testlab&heat), in a real Chromium on the real
// kernel: a file with two boxes 20 × 10 × 10 end to end (Box 1 x 0..20, Box 2 moved to x 20..40; by hand from the file
// below), joined for the heat test only.
// - Heat, Body 1 chosen, Join bodies… with Body 2 ticked: "Joined for this test: Body 1 and Body 2. The design isn't
//   changed." and the words that heat crosses where they meet as one piece. PLA; Add a hold on Body 1's bottom (z = 0)
//   at 80 °C; Add cooling on Body 2's top (z = 10), still air at 20 °C. Each lies level with the other body's, so joined
//   each is one 40 × 10 face: said in words. Run, by hand: heat flows straight up through PLA (k = 0.182 W/(m·K)) over
//   A = 40 × 10 mm = 4e-4 m² and leaves the top into still air (h = 5 W/(m²·K)). The part's resistance
//   L/(k·A) = 0.01 / (0.182 · 4e-4) = 137.36 K/W, the air's 1/(h·A) = 1/(5 · 4e-4) = 500 K/W, in series 637.36 K/W:
//   Q = 60 / 637.36 = 0.0941 W, and the top sits at 20 + 0.0941 · 500 = 67.07 °C. One body alone would hold only half
//   that area: the card's Part line names the joined part.
// - Design afterwards still has its two bodies.
// - At 375 px with taps: the chooser and the card fit, nothing wider than the page.
// - Export test file (H4e) on the heat card, on screen at both widths: the file is the joined part's heat run (kind
//   "heat", one 40 × 10 × 10 bar's faces by hand, PLA's conductivity, the hold and the still air as sent).
// Screenshots: E2E_SHOTS=<dir> saves testlab-heat-join-setup-{1280,375}.png, testlab-heat-join-result-{1280,375}.png,
// testlab-heat-export-{1280,375}.png and the exported file beside them.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { preview } from "vite";
import { launch, listenErrors } from "./browser.mjs";
import { openPanel } from "./start.mjs";
import { setStored, stepsFollow } from "./testlab-step.mjs";

const PORT = 4642;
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
const until = (page, fn, arg, what, timeout = 20000) => page.waitForFunction(fn, arg, { timeout }).catch(async () => assert.fail(`${what}: timed out (status: "${await status(page)}")`));

const box = (n) => ({
  dependsOn: [],
  id: `feature-${n}`,
  intent: { parameters: { width: 20, depth: 10, height: 10 }, summary: "Box: 20 × 10 × 10 mm", type: "box" },
  provenance: { from: [], self: { id: `feature-${n}`, label: `Box ${n}`, workspace: "design" } },
  suppressed: false,
});
const move = {
  dependsOn: ["feature-2"],
  id: "feature-3",
  intent: { parameters: { pivotX: 0, pivotY: 0, pivotZ: 0, turnX: 0, turnY: 0, turnZ: 0, x: 20, y: 0, z: 0 }, summary: "Move Box 2 by (20, 0, 0) mm", type: "move" },
  provenance: { from: [{ id: "feature-2", label: "Box 2", workspace: "design" }], self: { id: "feature-3", label: "Move 1", workspace: "design" } },
  suppressed: false,
};
const project = { formatVersion: 2, links: [], materials: [], name: "Heat join check", units: { length: "mm" }, workspaces: { design: { nextId: 4, profiles: [], sketches: [], version: 4, timeline: { features: [box(1), box(2), move] } } } };

// The pinhole camera (testlab-page.mjs's sums): forward = unit(target − position), right = unit(forward × up), up = right × forward; 45° field.
const sub = (a, b) => a.map((x, i) => x - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => a.map((x) => x / Math.sqrt(dot(a, a)));
const T = Math.tan(Math.PI / 8);
async function screenOf(page, p) {
  const cam = await page.evaluate(() => window.fissionTest.camera());
  const b = await page.locator("#viewport canvas").boundingBox();
  const forward = unit(sub(cam.target, cam.position));
  const right = unit(cross(forward, cam.up));
  const up = cross(right, forward);
  const v = sub(p, cam.position);
  const nx = dot(v, right) / (dot(v, forward) * T * (b.width / b.height));
  const ny = dot(v, up) / (dot(v, forward) * T);
  return { x: b.x + ((nx + 1) / 2) * b.width, y: b.y + ((1 - ny) / 2) * b.height };
}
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

async function opened(width) {
  const phone = width < 640;
  const context = await browser.newContext({ viewport: { width, height: phone ? 760 : 800 }, ...(phone && { hasTouch: true, isMobile: true }) });
  const page = await context.newPage();
  stepsFollow(page); // H5g3: a press on a set-up control opens its step first on a phone
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  listenErrors(page, errors);
  await page.goto(`${url}?testlab&heat&test-hooks#design`);
  await page.locator("#start-hint").waitFor();
  await page.setInputFiles("#open-file", { name: "heat-join.spindle", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(project)) });
  await until(page, () => document.querySelectorAll("#timeline li[data-item]").length === 3, null, "the file open");
  await page.evaluate(() => (location.hash = "#simulate"));
  await until(page, () => document.body.dataset.activeWorkspace === "simulate", null, "TestLab shown");
  return { context, page, tap: phone };
}
const press = async (page, sel, tap) => (tap ? page.tap(sel) : page.click(sel));
const inBrowser = async (page, tap) => tap && openPanel(page, "browser", tap);
const inProperties = async (page, tap) => tap && openPanel(page, "properties", tap);
const fitsWidth = async (page, width, what) => {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(wide <= width, `${what}: the page is ${wide} px wide`);
};

async function heatJoined(width) {
  const { context, page, tap } = await opened(width);
  await inProperties(page, tap);
  await press(page, "[data-testlab=kind-heat]", tap);
  await until(page, () => /^Heat study \d+: heat$/.test(document.querySelector("section[aria-label='TestLab study'] h2")?.textContent ?? ""), null, "the heat study");
  await inBrowser(page, tap);
  await until(page, () => [...document.querySelectorAll("input[name=testlab-body]")].map((r) => r.closest("li").textContent.trim()).join() === "Body 1,Body 2", null, "both bodies listed");
  await press(page, "input[name=testlab-body] >> nth=0", tap);
  await until(page, () => document.querySelector("[data-testlab=join]") !== null, null, "Join bodies… offered for heat");
  await inBrowser(page, tap);
  await press(page, "[data-testlab=join]", tap);
  await until(page, () => document.querySelector("[data-testlab=join-ok]")?.disabled === true, null, "Join off with one body ticked");
  await press(page, "input[name=join-body] >> nth=1", tap);
  await until(page, () => document.querySelector("[data-testlab=join-ok]")?.disabled === false, null, "Join on with two ticked");
  await fitsWidth(page, width, "the chooser");
  await press(page, "[data-testlab=join-ok]", tap);
  await until(page, () => document.querySelector(".testlab-page-body")?.textContent === "Joined for this test: Body 1 and Body 2. The design isn't changed.", null, "the joined words");
  assert.match(await page.locator(".testlab-heat-joined").textContent(), /^Heat crosses where the bodies meet as if they were one piece of one material\./);
  assert.equal(await page.locator(".testlab-page-bodies li[data-joined=true]").count(), 2);
  await inProperties(page, tap);
  await page.selectOption(".testlab-page select[name=heat-material]", "pla");
  await press(page, "[data-testlab=add-held]", tap);
  if (tap) await page.waitForTimeout(300); // the sheet sliding away
  // The bottom faces away from the home view: the camera turned to look up at it from below, then put back.
  const home = await page.evaluate(() => window.fissionTest.camera());
  await page.evaluate((h) => {
    const d = Math.hypot(...h.position.map((x, i) => x - h.target[i]));
    const w = [0.4, -0.5, -0.77].map((x) => x / Math.hypot(0.4, 0.5, 0.77));
    window.fissionTest.restoreCamera({ position: h.target.map((t, i) => t + d * w[i]), target: h.target, up: [0, 0, 1] });
  }, home);
  await page.waitForTimeout(200);
  await at(page, [10, 5, 0], tap);
  await until(page, () => document.querySelector("fieldset[data-kind=held] li")?.textContent?.startsWith("Bottom face of Body 1"), null, "Body 1's bottom held");
  // Stored, not only typed: the join check can redraw the panel between the keys and Enter (it read 20 °C once in CI).
  await inProperties(page, tap);
  await setStored(page, "fieldset[data-kind=held] input[name=temperature]", "80");
  await inProperties(page, tap);
  await press(page, "[data-testlab=add-cooler]", tap);
  if (tap) await page.waitForTimeout(300);
  await page.evaluate((h) => window.fissionTest.restoreCamera(h), home);
  await page.waitForTimeout(200);
  await at(page, [30, 5, 10], tap);
  await until(page, () => document.querySelector("fieldset[data-kind=cooled] li")?.textContent?.startsWith("Top face of Body 2"), null, "Body 2's top cooled");
  await inProperties(page, tap);
  await press(page, "fieldset[data-kind=cooled] [data-testlab=pick-heat]", tap);
  // Each pick lies level with the other body's face, so joined each is one face: said, never silent.
  await until(page, () => /Cooling 1: joining makes Top face of Body 1 one face/.test(document.querySelector(".testlab-page-status")?.textContent ?? ""), null, "the join check's notes");
  assert.equal(await status(page), "Hold 1: joining makes Bottom face of Body 2 one face with a face it picked, so it holds that too. Cooling 1: joining makes Top face of Body 1 one face with a face it picked, so it cools that too.");
  if (shots) await page.screenshot({ path: `${shots}/testlab-heat-join-setup-${width}.png` });
  await inProperties(page, tap);
  await press(page, "[data-testlab=run]", tap);
  await until(page, () => document.querySelector(".testlab-heat-card") !== null || /^Not run|^Stopped|didn't check out/.test(document.querySelector(".testlab-page-status")?.textContent ?? ""), null, "Run's result", 120000);
  assert.ok(!/^Not run|^Stopped|didn't check out/.test(await status(page)), await status(page));
  const value = (which) => page.locator(`.testlab-heat-extreme[data-which=${which}] .testlab-heat-extreme-value`).textContent();
  assert.equal(await value("hottest"), "80 °C");
  const coldest = Number((await value("coldest")).replace(" °C", ""));
  assert.ok(Math.abs(coldest - 67.07) <= 0.1, `the top at ${coldest} °C against 67.07 by hand`);
  const setUp = await page.locator(".testlab-heat-card .testlab-results-setup").evaluate((dl) => [...dl.children].map((e) => e.textContent));
  assert.deepEqual(setUp.slice(0, 2), ["Part", "Body 1 and Body 2, joined"]);
  const q = Number(/puts ([\d.]+) W in$/.exec(setUp[5])?.[1]);
  assert.ok(Math.abs(q - 0.09414) / 0.09414 < 0.01, `${setUp[5]} against 0.0941 W by hand`);
  await inProperties(page, tap);
  await page.locator(".testlab-heat-card").scrollIntoViewIfNeeded();
  await fitsWidth(page, width, "the result");
  if (shots) await page.screenshot({ path: `${shots}/testlab-heat-join-result-${width}.png` });
  // Export test file (H4e): on the heat card, wholly on screen, saves the joined part's heat run whole.
  const button = page.locator(".testlab-heat-card [data-testlab=export-file]");
  await button.scrollIntoViewIfNeeded();
  const r = await button.evaluate((b) => {
    const box = b.getBoundingClientRect();
    return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: innerWidth, height: innerHeight };
  });
  assert.ok(r.left >= 0 && r.right <= r.width && r.top >= 0 && r.bottom <= r.height, `Export test file on screen: ${JSON.stringify(r)}`);
  if (shots) await page.screenshot({ path: `${shots}/testlab-heat-export-${width}.png` });
  const [download] = await Promise.all([page.waitForEvent("download"), tap ? button.tap() : button.click()]);
  assert.equal(download.suggestedFilename(), "body-1-and-body-2-joined.testlab.json");
  const file = JSON.parse(readFileSync(await download.path(), "utf8"));
  assert.equal(file.format, "spindlelabs-testlab-run");
  assert.equal(file.version, 2);
  assert.equal(file.kind, "heat");
  assert.match(file.part.step, /^ISO-10303-21;/);
  // The joined part, by hand: one 40 × 10 × 10 bar, so two 100 mm² ends and four 400 mm² sides.
  assert.deepEqual(file.part.faces.map((f) => Math.round(f.area * 1e6) / 1e6).sort((a, b) => a - b), [100, 100, 400, 400, 400, 400]);
  // PLA's 0.182 W/(m·K), the hold at 80 °C and still air (5 W/(m²·K)) at 20 °C, as sent.
  assert.equal(file.sent.conductivity, 0.182);
  assert.deepEqual(file.sent.held.map((g) => g.temperature), [80]);
  assert.deepEqual(file.sent.cooled.map((g) => [g.coefficient, g.ambient]), [[5, 20]]);
  assert.equal(file.answer.hottest, Math.max(...file.answer.temperature));
  // 80 °C is past PLA's 57 °C softening (heat-results.ts heatLimitWords): its warning is the summary's second line.
  assert.match(file.summary, /^TestLab heat result: hottest 80 °C, coldest [\d.]+ °C\nHot for PLA: the hottest place, 80 °C, is past 57 °C, where PLA starts to soften and lose strength\. [^\n]+\nPart: Body 1 and Body 2, joined\n/);
  assert.equal(await page.locator(".testlab-heat-card .testlab-results-copied").textContent(), "Test file saved.");
  if (shots) writeFileSync(`${shots}/testlab-heat-export-${width}.testlab.json`, JSON.stringify(file, null, 2));
  await page.evaluate(() => (location.hash = "#design"));
  await until(page, () => document.body.dataset.activeWorkspace === "design", null, "Design shown");
  const rows = await page.evaluate(() => [...document.querySelectorAll(".tree-row")].map((r) => r.dataset.node ?? "").filter((n) => /^body-\d+$/.test(n)).length);
  assert.equal(rows, 2, "Design still has its two bodies");
  await context.close();
}

try {
  await check("1280 px: a heat study joins two bodies, picks on both made one face in words, Run's answer by hand; Design unchanged", () => heatJoined(1280));
  await check("375 px with taps: the same, nothing off the side", () => heatJoined(375));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
if (failed > 0) process.exit(1);
