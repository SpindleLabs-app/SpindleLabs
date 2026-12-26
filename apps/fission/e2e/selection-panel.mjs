// Browser check of DesignLab's properties panel being about one thing (UI pass 26 Dec 2026), in a real Chromium on the
// built app (`npm run build` first; `node e2e/selection-panel.mjs`), at 1280 x 800 with clicks and 375 x 740 with taps:
// - no body: a title and one line, no boxes; nothing picked: the last shape made is the title, its body's numbers in
//   order, and never "Nothing selected"; a top face clicked in the view: the title names it, its id only in Details;
//   Body 1 picked (not the last): its own sizes, said to be Box 1's, and a width typed changes Box 1 alone; a sketch
//   picked: no body's sizes or numbers under it;
// - the Shape choice on a preset only: none on an extruded sketch or with no body;
// - a 1 µm cube's numbers, never 0; a failed step's words in sight with Details closed;
// - the Fold button on the title's row, clear of it; text at least 13 px; nothing sticking out sideways.
// Screenshots go to E2E_SHOTS when set.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { preview } from "vite";
import { assertNoErrors, chosen, launch, watchErrors } from "./browser.mjs";
import { pinProperties } from "./properties.mjs";
import { closePanels, insertPreset, openPanel } from "./start.mjs";

const PORT = 5021;
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: "error" });
const browser = await launch();
const shots = process.env.E2E_SHOTS;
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

const until = (page, fn, arg, what) => page.waitForFunction(fn, arg, { timeout: 15000 }).catch(() => assert.fail(`${what}: timed out`));
const say = (page, id) => page.textContent(`#${id}`);
const titleIs = (page, want) => until(page, (w) => document.querySelector("#panel-title")?.textContent === w, want, `the title "${want}"`);
/** Which of these are in sight in the panel (laid out, not in a closed Details). */
const seen = (page, ids) => page.evaluate((ids) => ids.filter((id) => document.getElementById(id)?.checkVisibility()), ids);

async function open(width, height, file) {
  const phone = width <= 640;
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone, reducedMotion: "reduce" });
  const page = watchErrors(await context.newPage());
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  await page.goto(`http://localhost:${PORT}/?test-hooks#design`);
  await page.locator("#start-hint").waitFor();
  if (file) {
    await page.setInputFiles("#open-file", { name: file, mimeType: "application/octet-stream", buffer: readFileSync(new URL(file, import.meta.url)) });
    await until(page, () => document.querySelector("#timeline li[data-item]") !== null && document.querySelector("#viewport").dataset.rebuilding === "false" && document.querySelector("#volume")?.textContent !== "—", null, `${file} open`);
  }
  await pinProperties(page);
  await openPanel(page, "properties", phone);
  return { page, context, phone };
}

/** A row of the browser clicked (its drawer covers the sheet at phone width, so by the element). */
const row = (page, node) => page.evaluate((n) => document.querySelector(`#browser .tree-row[data-node="${n}"]`).click(), node);

/** Where a world point is on screen for the camera now (45° field of view). */
async function onScreen(page, p) {
  const { position, target, up } = await page.evaluate(() => window.fissionTest.camera());
  const box = await page.locator("#viewport canvas").first().boundingBox();
  const sub = (a, b) => a.map((x, i) => x - b[i]);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a) => a.map((x) => x / Math.sqrt(dot(a, a)));
  const forward = unit(sub(target, position));
  const right = unit(cross(forward, up));
  const v = sub(p, position);
  const t = Math.tan(Math.PI / 8) * dot(v, forward);
  return [box.x + ((dot(v, right) / (t * (box.width / box.height)) + 1) / 2) * box.width, box.y + ((1 - dot(v, cross(right, forward)) / t) / 2) * box.height];
}

/** What a designer would send back: small text, words or boxes past the panel's edge, Fold off the title's row or over it. */
async function tidy(page, phone, what) {
  const bad = await page.evaluate(() => {
    const out = [];
    const slot = document.getElementById("properties");
    slot.scrollTop = 0;
    const edge = slot.getBoundingClientRect();
    if (slot.scrollWidth > slot.clientWidth) out.push(`scrolls sideways: ${slot.scrollWidth} > ${slot.clientWidth}`);
    for (const e of slot.querySelectorAll(".properties-panel *")) {
      if (!e.checkVisibility()) continue;
      const r = e.getBoundingClientRect();
      if (r.width > 0 && (r.left < edge.left || r.right > edge.right)) out.push(`${e.id || e.className || e.tagName} past the edge`);
      if ([...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() !== "") && parseFloat(getComputedStyle(e).fontSize) < 13) out.push(`${e.id || e.className || e.tagName} under 13 px`);
    }
    return out;
  });
  assert.deepEqual(bad, [], what);
  if (phone) return;
  const row = await page.evaluate(() => {
    const words = document.createRange();
    words.selectNodeContents(document.getElementById("panel-title"));
    const [f, t] = [document.getElementById("properties-handle").getBoundingClientRect(), words.getClientRects()[0]];
    return { off: Math.abs((f.top + f.bottom) / 2 - (t.top + t.bottom) / 2), gap: f.left - words.getBoundingClientRect().right };
  });
  assert.ok(row.off <= 4 && row.gap >= 4, `${what}: Fold on the title's row and clear of it: ${JSON.stringify(row)}`);
}
const shot = async (page, name, width) => shots && page.screenshot({ path: `${shots}/selection-panel-${name}-${width}.png` });

for (const [w, h] of [[1280, 800], [375, 740]]) {
  await check(`${w}: no body: one title and one line, no boxes or numbers`, async () => {
    const { page, context, phone } = await open(w, h);
    assert.equal(await say(page, "panel-title"), "No body yet");
    assert.deepEqual(await seen(page, ["panel-title", "no-part", "selection-empty", "shape", "width", "volume", "status", "panel-details"]), ["panel-title", "no-part"]);
    assert.match(await say(page, "no-part"), /sketch.*Insert/);
    await tidy(page, phone, "no body");
    await shot(page, "empty", w);
    await context.close();
  });

  await check(`${w}: Box 1, Extrude 1 and Cylinder 1: nothing picked, a face, another body, a sketch`, async () => {
    const { page, context, phone } = await open(w, h, "timeline-card.spindle");
    // Nothing picked: Cylinder 1, ⌀16 × 30 mm: 8² · π · 30 = 6031.857894… mm³; 2π · 8 · (8 + 30) = 1910.088333… mm².
    assert.equal(await say(page, "panel-title"), "Cylinder 1");
    assert.equal(await say(page, "body-heading"), "Body 3");
    assert.deepEqual([await say(page, "volume"), await say(page, "area")], ["6,031.86 mm³", "1,910.09 mm²"]);
    assert.deepEqual([await page.getAttribute("#volume", "title"), await say(page, "volume-full")], ["6,031.857895 mm³", "6,031.857895 mm³"]);
    assert.equal(await say(page, "topology"), "3 faces, 2 edges, 2 corners");
    assert.equal(await say(page, "status"), "Solid checked, no problems");
    assert.deepEqual(await seen(page, ["selection-empty", "sizes-heading", "shape", "width", "depth", "height", "status", "topology", "intent"]), ["selection-empty", "shape", "width", "height", "status"]);
    assert.doesNotMatch(await page.$eval("#properties", (p) => p.innerText), /Nothing selected|Parameters|Topology|Validation|\d [VEF]\b/i);
    const font = await page.$eval("#volume", (e) => [getComputedStyle(e).fontFamily, getComputedStyle(document.body).fontFamily, getComputedStyle(e).fontVariantNumeric]);
    assert.deepEqual(font, [font[1], font[1], "tabular-nums"], "numbers in the app's own font");
    // The swatches in even rows of seven.
    const tops = await page.$$eval(".colour-swatch, .colour-custom", (all) => all.map((e) => Math.round(e.getBoundingClientRect().top)));
    assert.deepEqual([tops.filter((t) => t === tops[0]).length, new Set(tops).size], [7, 2]);
    await tidy(page, phone, "nothing picked");
    await shot(page, "preset", w);

    // The box's top (z = 20), near its corner clear of the other bodies.
    await closePanels(page, phone);
    const [x, y] = await onScreen(page, [36, 20, 20]);
    await (phone ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
    await titleIs(page, "Top face of Body 1");
    await openPanel(page, "properties", phone);
    assert.equal(await say(page, "sizes-heading"), "Sizes of Box 1");
    assert.equal(await page.$eval("#selection-list", (l) => l.innerText.trim()), "Flat");
    assert.deepEqual(await seen(page, ["selection-empty", "picked-ids"]), [], "the id waits in Details");
    await tidy(page, phone, "a face");
    await shot(page, "face", w);
    await page.click("#panel-details > summary");
    assert.deepEqual([await seen(page, ["picked-ids"]), await say(page, "picked-ids")], [["picked-ids"], "face:feature-1/top"]);
    await tidy(page, phone, "Details open");
    await page.click("#panel-details > summary");

    // Body 1, not the last: its own sizes, and a width typed changes it alone: 50 · 30 · 20 = 30,000 mm³.
    await row(page, "body-1");
    await titleIs(page, "Body 1");
    assert.deepEqual([await page.inputValue("#width"), await say(page, "volume"), await say(page, "sizes-heading")], ["40", "24,000 mm³", "Sizes of Box 1"]);
    await openPanel(page, "properties", phone);
    const [actions, sizes] = await page.evaluate(() => ["selection-actions", "panel-sizes"].map((id) => document.getElementById(id).getBoundingClientRect()).map((r) => [r.top, r.height]));
    assert.ok(actions[1] > 0 && actions[0] < sizes[0], "its actions come before its sizes");
    await page.fill("#width", "50");
    await until(page, () => document.querySelector("#volume").textContent === "30,000 mm³", null, "Box 1 50 wide");
    await shot(page, "body1", w);
    await row(page, "body-3");
    await titleIs(page, "Body 3");
    assert.equal(await page.inputValue("#width"), "16", "Cylinder 1 kept its size");

    await page.evaluate(() => document.querySelector('#browser .tree-row[data-node^="sketches/"], #browser [data-node="sketches"] .tree-row[data-node]').click());
    await titleIs(page, "Sketch 1");
    assert.deepEqual(await seen(page, ["panel-title", "shape", "width", "height", "volume", "panel-details"]), ["panel-title"], "no body's sizes under a sketch");
    await context.close();
  });

  await check(`${w}: an extruded sketch has its distance and no Shape choice`, async () => {
    const { page, context, phone } = await open(w, h, "follow-side.spindle");
    assert.equal(await say(page, "panel-title"), "Extrude 2");
    assert.deepEqual(await seen(page, ["shape", "width", "depth", "height"]), ["height"]);
    assert.equal(await page.inputValue("#height"), "8");
    await tidy(page, phone, "an extrude");
    await shot(page, "extrude", w);
    await context.close();
  });

  await check(`${w}: a failed step's words are in sight with Details closed, naming the step`, async () => {
    const { page, context, phone } = await open(w, h, "failed-hole.spindle");
    assert.equal(await page.$eval("#panel-details", (d) => d.open), false);
    assert.equal(await say(page, "panel-title"), "Box 1");
    assert.deepEqual(await seen(page, ["feature-failure"]), ["feature-failure"]);
    assert.match(await say(page, "feature-failure"), /^Extrude 1 can't be made: /);
    await tidy(page, phone, "a failed step");
    await shot(page, "failed", w);
    await context.close();
  });
}

await check("1280: a 1 µm cube's numbers are never 0", async () => {
  const { page, context, phone } = await open(1280, 800);
  await insertPreset(page, "box");
  await pinProperties(page);
  for (const id of ["width", "depth", "height"]) await page.fill(`#${id}`, "0.001");
  // 0.001³ = 1e-9 mm³ and 6 · 0.001² = 6e-6 mm².
  await until(page, () => document.querySelector("#volume").textContent === "1 × 10⁻⁹ mm³", null, "the tiny cube");
  assert.equal(await say(page, "area"), "6 × 10⁻⁶ mm²");
  await tidy(page, phone, "a tiny cube");
  await context.close();
});

await check("no page errors", () => assertNoErrors());
await browser.close();
await server.close();
if (failed > 0) process.exit(1);
