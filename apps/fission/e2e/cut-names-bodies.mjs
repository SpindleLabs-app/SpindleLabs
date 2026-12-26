// Browser check of a Cut that reaches some of the bodies ticked and not others (beginner run, 22 Dec 2026: "The cut
// removes nothing" while it cut the body beyond), with `?combine`, at 1280 px with a mouse and 375 px with taps. The
// design (cut-names-bodies.spindle): Body 1 a 40 × 30 × 20 box, z 0..20; Body 2 the same at z 30..50; Sketch 1 on Body
// 1's top, the square x 10..14, y 10..14 (16 mm²). Worked by hand:
// 1. Extrude, Cut, Through all: the distance turns into the face's own body, so only Body 1 is listed.
// 2. Flip: up, through Body 2 alone. OK asks "This cuts Body 2, not Body 1", its button "Cut Body 2", all of the box on
//    the screen; Cancel (focused) records nothing.
// 3. OK again, Cut Body 2: 24,000 + 24,000 − 16 × 20 = 47,680 mm³, and the row says the same in words.
// Screenshots go to E2E_SHOTS when set. Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { launch, listenErrors } from "./browser.mjs";
import { preview } from "vite";
import { closePanels, openPanel } from "./start.mjs";

const server = await preview({ preview: { port: 4889, strictPort: true }, logLevel: "error" });
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;
const project = readFileSync(new URL("./cut-names-bodies.spindle", import.meta.url));

const until = (page, fn, arg, what, timeout = 30000) => page.waitForFunction(fn, arg, { timeout }).catch(() => assert.fail(`${what}: timed out`));
const press = (page, sel, tap) => (tap ? page.tap(sel) : page.click(sel));
async function rebuilt(page) {
  await page.waitForTimeout(150);
  await until(page, () => document.querySelector("#viewport")?.dataset.rebuilding === "false", null, "the rebuild landed");
}
/** The toolbar's STL's enclosed volume: the signed tetrahedra to the origin, a · (b × c) / 6, summed. */
async function stlVolume(page, tap) {
  await closePanels(page, tap);
  const [dl] = await Promise.all([page.waitForEvent("download"), press(page, "#toolbar [data-op=export_stl]", tap)]);
  const bytes = readFileSync(await dl.path());
  let v = 0;
  for (let t = 0; t < bytes.readUInt32LE(80); t++) {
    const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((i) => bytes.readFloatLE(84 + 50 * t + 12 + 12 * k + 4 * i)));
    v += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  return Math.round(v * 100) / 100;
}
const items = (page) => page.$$eval("#timeline li[data-item]", (all) => all.length);
const bodies = (page) => page.$$eval("#extrude-bodies input[type=checkbox]", (all) => all.map((e) => e.closest("label").textContent.trim()));

try {
  for (const tap of [false, true]) {
    const width = tap ? 375 : 1280;
    const context = await browser.newContext({ viewport: { width, height: tap ? 667 : 800 }, hasTouch: tap, isMobile: tap, acceptDownloads: true });
    const page = await context.newPage();
    await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
    listenErrors(page, errors);
    await page.goto("http://localhost:4889/?test-hooks&combine#design");
    await page.locator("#start-hint").waitFor();
    await page.setInputFiles("#open-file", { name: "cut-names-bodies.spindle", mimeType: "application/json", buffer: project });
    await until(page, () => document.querySelectorAll("#timeline li[data-item]").length === 4, null, "the file opened");
    await rebuilt(page);
    // 1. Into Body 1.
    await closePanels(page, tap);
    await press(page, "#extrude", tap);
    await until(page, () => /Sketch 1 makes a closed outline/.test(document.getElementById("extrude-status")?.textContent ?? ""), null, "Sketch 1 chosen");
    if (tap) await openPanel(page, "properties", true);
    await page.click('#extrude-operation input[value="cut"]');
    await press(page, "#extrude-through", tap);
    await until(page, () => document.querySelectorAll("#extrude-bodies input[type=checkbox]").length === 1, null, "one body listed");
    assert.deepEqual(await bodies(page), ["Body 1"]);
    assert.equal(await page.textContent("#extrude-error"), "");
    // 2. Flipped out of it, through Body 2.
    await press(page, "#extrude-flip", tap);
    await until(page, () => document.querySelectorAll("#extrude-bodies input[type=checkbox]").length === 2, null, "both listed");
    await until(page, () => !document.getElementById("extrude-ok").disabled, null, "OK on");
    await press(page, "#extrude-ok", tap);
    const ask = () => until(page, () => document.getElementById("cut-ask")?.open === true, null, "the question opened");
    await ask();
    assert.deepEqual(await page.evaluate(() => ({ heading: document.getElementById("cut-ask-heading").textContent, words: document.getElementById("cut-ask-words").textContent, go: document.getElementById("cut-ask-go").textContent, focus: document.activeElement.id })), {
      heading: "This cuts Body 2, not Body 1",
      words: "Extrude 1 doesn't reach Body 1, so only Body 2 is cut. Cut Body 2 anyway, or cancel and change it: Flip turns it round.",
      go: "Cut Body 2",
      focus: "cut-ask-cancel",
    });
    const r = await page.locator("#cut-ask").boundingBox();
    assert.ok(r.x >= 0 && r.x + r.width <= width && r.y >= 0 && r.y + r.height <= (tap ? 667 : 800), `the box fits at ${width} px: ${JSON.stringify(r)}`);
    if (shots) await page.screenshot({ path: `${shots}/cut-names-bodies-${width}.png` });
    await press(page, "#cut-ask-cancel", tap);
    await until(page, () => document.getElementById("cut-ask").open === false, null, "Cancel closed it");
    assert.equal(await items(page), 4, "nothing recorded");
    // 3. Cut Body 2 after all.
    if (tap) await openPanel(page, "properties", true);
    await press(page, "#extrude-ok", tap);
    await ask();
    await press(page, "#cut-ask-go", tap);
    await until(page, () => document.querySelectorAll("#timeline li[data-item]").length === 5, null, "recorded");
    await rebuilt(page);
    const row = await page.$$eval("#timeline li[data-item]", (all) => all.at(-1).title);
    assert.match(row, /Extrude 1 cuts Body 2 but doesn't reach Body 1\./);
    assert.equal(await stlVolume(page, tap), 47680);
    await context.close();
    console.log(`ok - ${width} px`);
  }
  assert.deepEqual(errors, []);
  console.log("cut-names-bodies: ok");
} finally {
  await browser.close();
  await server.close();
}
