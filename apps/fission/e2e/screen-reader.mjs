// Browser check of what a screen reader hears and what Windows high contrast shows (bug-reports #52): a step that breaks is
// said once with why, and its Timeline row, the bar's item and the folded panel's button say so in words; Extrude's refusal is
// an alert its box points at; the print check's answer is said when it changes; an eye has no pressed state beside its
// name; and in high contrast (forced colours) a tool or setting that is on, the failed step and the colour swatches are
// each drawn unlike their neighbour. At 1280 and 375 px (taps). SHOTS=<dir> also saves screenshots.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { preview } from "vite";
import { assertNoErrors, launch, watchErrors } from "./browser.mjs";
import { closePanels, openPanel, startWithBox } from "./start.mjs";

const server = await preview({ preview: { port: 4511, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4511/";
const browser = await launch();
const shots = process.env.SHOTS;
// A 40 × 30 × 20 box and Extrude 1, a Cut the kernel refuses (export-failed.mjs has the working).
const failedHole = readFileSync(new URL("./failed-hole.spindle", import.meta.url));
let failed = false;
async function check(name, fn) {
  try {
    await fn();
    console.log(`PASS ${name}`);
  } catch (e) {
    failed = true;
    console.log(`FAIL ${name}\n  ${e.stack ?? e}`);
  }
}
const said = (page) => page.$$eval("#said p", (ps) => ps.map((p) => p.textContent));
/** How an element is drawn: whatever could tell it from another, a fill of no opacity read as none. */
const look = (page, sel) =>
  page.$eval(sel, (e) => {
    const c = getComputedStyle(e);
    return JSON.stringify([c.backgroundColor.replace(/^rgba\(.*, 0\)$/, "none"), c.color, c.borderTopStyle, c.borderTopWidth, c.borderTopColor, c.outlineStyle === "none" ? "" : c.outlineColor]);
  });

try {
  for (const width of [1280, 375]) {
    const tap = width < 700;
    const press = (page, sel) => (tap ? page.tap(sel) : page.click(sel));
    const open = async (more = {}) => {
      const context = await browser.newContext({ viewport: { width, height: tap ? 667 : 800 }, hasTouch: tap, ...more });
      watchErrors(context);
      const page = await context.newPage();
      await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
      await page.goto(url);
      return { context, page };
    };
    const openFailed = async (page) => {
      await page.waitForSelector("#open-file", { state: "attached" });
      await page.setInputFiles("#open-file", { name: "failed-hole.spindle", mimeType: "application/octet-stream", buffer: failedHole });
      await page.waitForSelector('#timeline li[data-failed="true"]', { timeout: 20000, state: "attached" });
    };

    const { context, page } = await open();
    await openFailed(page);
    await check(`a step that fails is said once, with why, and its row says it in words (${width} px)`, async () => {
      await page.waitForFunction(() => document.querySelector("#said p") !== null);
      const words = (await said(page)).filter((w) => w.includes("failed"));
      assert.equal(words.length, 1, JSON.stringify(words));
      assert.match(words[0], /^Extrude 1 failed: .{10,}[.!?]$/);
      const row = await page.$$eval("#browser .timeline-menu", (bs) => bs.filter((b) => b.textContent.includes("Extrude 1")).map((b) => [b.textContent, b.title])[0]);
      assert.match(row[0], / \(failed\)$/);
      assert.match(row[1], /\(failed: /);
      assert.notEqual(await page.$eval("#properties", (p) => p.dataset.problem), undefined, "the folded panel is marked");
    });
    await check(`Extrude's refusal is an alert, and the box says it is wrong and by which words (${width} px)`, async () => {
      await closePanels(page, tap);
      await press(page, "#extrude");
      await page.waitForFunction(() => /Sketch 1/.test(document.getElementById("extrude-status")?.textContent ?? ""));
      if (tap) await openPanel(page, "properties", true);
      await page.fill("#extrude-distance", "abc");
      await page.press("#extrude-distance", "Enter");
      await page.waitForFunction(() => document.getElementById("extrude-error").textContent !== "");
      const got = await page.evaluate(() => {
        const [input, error] = ["extrude-distance", "extrude-error"].map((id) => document.getElementById(id));
        return [error.getAttribute("role"), input.getAttribute("aria-invalid"), document.getElementById(input.getAttribute("aria-describedby")) === error];
      });
      assert.deepEqual(got, ["alert", "true", true]);
      if (shots) await page.screenshot({ path: `${shots}/refusal-${width}.png` });
    });
    await context.close();

    const box = await open();
    await startWithBox(box.page, tap);
    await check(`an eye's name says what it does, with no pressed state to contradict it (${width} px)`, async () => {
      const eyes = await box.page.$$eval("#browser [data-eye]", (es) => es.map((e) => [e.getAttribute("aria-label"), e.hasAttribute("aria-pressed")]));
      assert.ok(eyes.length > 0);
      for (const [name, pressed] of eyes) assert.ok(/^(Hide|Show) /.test(name) && !pressed, `${name} ${pressed}`);
    });
    await check(`Print check says its answer (${width} px)`, async () => {
      const before = (await said(box.page)).length;
      await box.page.evaluate(() => document.querySelector("#inspect-print-check").click());
      await box.page.waitForFunction((n) => document.querySelectorAll("#said p").length > n, before, { timeout: 20000 });
      assert.match((await said(box.page)).at(-1), /\S/);
      console.log(`     heard: ${(await said(box.page)).at(-1)}`);
    });
    await box.context.close();

    const hc = await open({ forcedColors: "active", colorScheme: "dark" });
    await openFailed(hc.page);
    const differ = async (what, a, b) => assert.notEqual(await look(hc.page, a), await look(hc.page, b), `${what} are drawn alike`);
    await check(`high contrast: the failed step, the marker, the swatches and a chosen setting each show (${width} px)`, async () => {
      if (!tap) await hc.page.mouse.move(640, 300);
      await differ("the failed step and a built one", '#timeline li[data-failed="true"]', '#timeline li.timeline-bar-item:not([data-failed="true"])');
      const marker = await hc.page.$eval(".timeline-bar-marker", (e) => [getComputedStyle(e).backgroundColor, getComputedStyle(document.querySelector("#timeline")).backgroundColor]);
      assert.notEqual(marker[0], marker[1], "the rollback marker is the bar's own colour");
      if (shots) await hc.page.screenshot({ path: `${shots}/high-contrast-${width}.png` });
      await hc.page.evaluate(() => document.querySelector('#browser .tree-row[data-node="body-1"]').click());
      await hc.page.waitForSelector("#body-colour .colour-swatch", { state: "attached" });
      const fill = (name) => hc.page.$eval(`#body-colour .colour-swatch[title="${name}"]`, (e) => getComputedStyle(e).backgroundColor);
      assert.notEqual(await fill("Red"), await fill("Brown"), "the colour swatches have lost their colours");
      await hc.page.evaluate(() => document.querySelector("#settings-open").click());
      await hc.page.waitForSelector("#settings [data-choice=device]");
      await differ("the theme chosen and another", "#settings [data-choice=device]", "#settings [data-choice=light]");
      if (shots) await hc.page.screenshot({ path: `${shots}/high-contrast-settings-${width}.png` });
    });
    await hc.context.close();
  }
  await check("no page errors, console errors or failed requests", async () => assertNoErrors());
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
