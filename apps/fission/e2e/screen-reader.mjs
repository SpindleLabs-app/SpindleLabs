// Browser check of what a screen reader hears and what Windows high contrast shows (bug-reports #52): a step that breaks is
// said once with why, and its Timeline row, the bar's item and the folded panel's button say so in words; Extrude's refusal is
// an alert its box points at; the print check's answer is said when it changes; an eye has no pressed state beside its
// name; saving is not spoken of, Undo and Redo are; what is greyed out can be reached and says why; the Timeline's items are
// buttons in a list; no folder's button holds another; and in high contrast (forced colours) a tool or setting that is on, the failed step and the colour swatches are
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
    await check(`Undo and Redo say what they did, and saving after a change says nothing (${width} px)`, async () => {
      const { page } = box;
      const step = (await page.getAttribute("#undo", "title")).match(/^Undo (.+?)( \(|$)/)[1];
      // Everything any live region is given from here on, whatever the page takes away again.
      await page.evaluate(() => {
        window.heard = [];
        new MutationObserver((ms) => {
          for (const m of ms) {
            const at = m.target instanceof Element ? m.target : m.target.parentElement;
            if (at?.closest('[role="status"], [role="alert"], [aria-live]:not([aria-live="off"])')) window.heard.push(m.type === "characterData" ? m.target.data : [...m.addedNodes].map((n) => n.textContent).join(" "));
          }
        }).observe(document.body, { subtree: true, childList: true, characterData: true });
      });
      for (const [id, word] of [["undo", "Undid"], ["redo", "Redid"]]) {
        await page.evaluate((b) => document.getElementById(b).click(), id);
        await page.waitForFunction((w) => document.querySelector("#said p:last-child")?.textContent.startsWith(w), word);
        assert.equal((await said(page)).at(-1), `${word} ${step}`);
      }
      await page.waitForFunction(() => document.getElementById("save-status").dataset.state === "saved");
      await page.waitForTimeout(1500); // past the autosave's own wait
      const heard = await page.evaluate(() => window.heard);
      assert.ok(heard.some((w) => /^Undid/.test(w)), "the listener hears");
      assert.deepEqual(heard.filter((w) => /sav(ed|ing)/i.test(w)), []);
    });
    await check(`Redo, Look at and Exploded view, greyed out, are still reached by focus and say why; a press does nothing (${width} px)`, async () => {
      const { page } = box;
      for (const sel of ["#redo", "[data-view=look-at]", "#inspect-explode"]) {
        const got = await page.$eval(sel, (b) => {
          b.focus();
          const shown = b.checkVisibility();
          const reached = document.activeElement === b;
          b.click();
          return { shown, reached, off: b.getAttribute("aria-disabled"), plain: b.disabled, title: b.title };
        });
        assert.deepEqual([got.off, got.plain, got.reached || !got.shown], ["true", false, true], `${sel} ${JSON.stringify(got)}`);
        assert.match(got.title, /\S/, sel);
      }
      assert.equal(await page.evaluate(() => document.querySelector("#viewport").dataset.exploded), undefined);
      assert.match(await page.textContent("#volume"), /24,000/);
    });
    await check(`the Timeline: each item a button in the list, Space picks it; the marker a separator inside its own list item (${width} px)`, async () => {
      const { page } = box;
      const got = await page.evaluate(() => {
        const list = document.querySelector("#timeline ol");
        return { children: [...new Set([...list.children].map((c) => `${c.tagName} ${c.getAttribute("role")}`))], separators: list.querySelectorAll("li > [role=separator]").length };
      });
      assert.deepEqual(got, { children: ["LI null"], separators: 1 });
      const item = page.getByRole("listitem").getByRole("button", { name: /^1\. Box 1/ });
      assert.equal(await item.count(), 1);
      await item.focus();
      await page.keyboard.press("Space");
      await page.waitForFunction(() => document.activeElement?.matches('#timeline [data-item] [role=button][aria-current="true"]'), null, { timeout: 5000 });
    });
    await check(`the Browser's folders: no button inside a folder's own button, and "Timeline" apart from its time (${width} px)`, async () => {
      const { page } = box;
      const got = await page.$$eval("#browser summary", (ss) => ss.map((s) => [s.textContent, s.querySelectorAll("button, [role=button], a, input").length]));
      assert.ok(got.length >= 4, JSON.stringify(got));
      assert.deepEqual(got.filter(([, n]) => n > 0), []);
      assert.doesNotMatch(got.map(([t]) => t).join("|"), /Timeline\d/);
      // The eye beside the folder still hides its bodies, and doesn't fold it.
      const folder = '#browser .browser-folder:has(> details[data-node="bodies"])';
      const open = () => page.$eval(`${folder} > details`, (d) => d.open);
      const was = await open();
      if (tap) await openPanel(page, "browser", true);
      await (tap ? page.tap(`${folder} > [data-eye]`) : page.click(`${folder} > [data-eye]`));
      await page.waitForFunction((f) => /^Show /.test(document.querySelector(`${f} > [data-eye]`)?.getAttribute("aria-label") ?? ""), folder);
      assert.equal(await open(), was);
      await (tap ? page.tap(`${folder} > [data-eye]`) : page.click(`${folder} > [data-eye]`));
      await page.waitForFunction((f) => /^Hide /.test(document.querySelector(`${f} > [data-eye]`)?.getAttribute("aria-label") ?? ""), folder);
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
