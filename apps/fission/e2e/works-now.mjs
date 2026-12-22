// Browser check that the home page tells the truth (22 Dec 2026: it listed Extrude's joins and cuts under "Works now"
// while that row was hidden): every "Works now" line maps, below, to controls a visitor finds and can use at the plain
// address, with no switch; a line with no entry fails, so a new claim needs its control named here. Then the two preview
// cards' links and the guide's "guided tour": each opens the tour's address, where TestLab and LaserLab really are.
// At 1280 px; the cards and the guide's link at 375 px too (nothing off the side, the link inside its card).
// Screenshots go to E2E_SHOTS when set. Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { launch, listenErrors } from "./browser.mjs";
import { preview } from "vite";
import { chooseFile } from "./start.mjs";

const server = await preview({ preview: { port: 4890, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4890/";
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;
const project = readFileSync(new URL("./cut-names-bodies.spindle", import.meta.url));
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
const until = (page, fn, arg, what, timeout = 30000) => page.waitForFunction(fn, arg, { timeout }).catch(() => assert.fail(`${what}: timed out`));

/** A control on screen and not switched off; `coming` items in a menu are greyed with aria-disabled. */
async function usable(page, sel) {
  await page.waitForSelector(sel, { state: "visible", timeout: 10000 }).catch(() => assert.fail(`${sel} isn't on the plain page`));
  assert.equal(await page.$eval(sel, (e) => e.disabled === true || e.getAttribute("aria-disabled") === "true"), false, `${sel} is greyed`);
}
/** The menu `menu` opened, each item looked for, and shut again. */
async function inMenu(page, menu, items) {
  await page.click(menu);
  for (const i of items) await usable(page, i);
  await page.keyboard.press("Escape");
}

/** What each "Works now" line needs, worked through on Body 1 and 2 (40 × 30 × 20 boxes) and Sketch 1 (a 4 mm square). */
const LINES = {
  "Sketches with constraints and typed dimensions": async (page) => {
    await inMenu(page, "#create-menu", ["#create-menu-sketch"]);
    await page.dblclick('#timeline li[data-item="sketch-4"]');
    for (const s of ["#sketch-tool-horizontal", "#sketch-tool-vertical", "#sketch-tool-dimension"]) await usable(page, s);
    await page.click("#finish-sketch");
  },
  "Extrude a sketch into an exact solid": async (page) => {
    await page.click("#extrude");
    await until(page, () => /Sketch 1 makes a closed outline/.test(document.getElementById("extrude-status")?.textContent ?? ""), null, "Sketch 1 chosen");
    assert.equal(await page.isVisible("#extrude-operation"), false, "no Join or Cut here yet: once there is, this line can say so");
    await page.fill("#extrude-distance", "5");
    await until(page, () => !document.getElementById("extrude-ok").disabled, null, "OK on");
    await page.click("#extrude-ok");
    await until(page, () => document.querySelectorAll("#timeline li[data-item]").length === 5, null, "extruded");
  },
  "Move, rotate, scale and mirror": async (page) => {
    await inMenu(page, "#modify-menu", ["#modify-menu-move", "#modify-menu-rotate", "#modify-menu-scale"]);
    await page.evaluate(() => document.querySelector('#browser details[data-node="bodies"]')?.setAttribute("open", ""));
    await page.locator('#browser [data-node="bodies"] .tree-row', { hasText: /^\s*Body 1\s*$/ }).first().click(); // a mirror image is of a body picked
    await inMenu(page, "#modify-menu", ["#modify-menu-mirror-xy", "#modify-menu-mirror-yz"]);
  },
  "A timeline you can go back and change": async (page) => {
    await page.click("#timeline li[data-item]", { button: "right" });
    await usable(page, "#row-menu-edit");
    await page.click("#row-menu-edit");
    await until(page, () => document.getElementById("feature-edit")?.hidden === false, null, "Edit feature open");
    await page.fill("#edit-height", "12");
    await page.click("#feature-edit-ok");
    await until(page, () => /12 mm/.test(document.querySelector("#timeline li[data-item]").title), null, "Box 1 changed to 12 mm high");
  },
  "Print check, measure, STL, 3MF and OBJ export": async (page) => {
    await inMenu(page, "#inspect-menu", ["#inspect-menu-print-check", "#inspect-menu-measure"]);
    for (const kind of ["stl", "3mf", "obj"]) {
      if (kind !== "stl") {
        await chooseFile(page, "file-export-mesh");
        await usable(page, `#export-choice-${kind}`);
      }
      const [file] = await Promise.all([page.waitForEvent("download"), kind === "stl" ? chooseFile(page, "file-export-stl") : page.click(`#export-choice-${kind}`)]);
      assert.ok(file.suggestedFilename().endsWith(`.${kind}`), file.suggestedFilename());
    }
  },
};

async function landing(width) {
  const context = await browser.newContext({ landing: true, viewport: { width, height: 800 }, hasTouch: width < 640, isMobile: width < 640 });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  listenErrors(page, errors);
  await page.goto(url);
  await page.waitForSelector("#landing", { state: "visible" });
  return { context, page };
}

try {
  await check("every Works now line maps to controls that work at the plain address", async () => {
    const { context, page } = await landing(1280);
    const lines = await page.$$eval("#landing .landing-status ul:not(.landing-status-preview-list)", (uls) => [...uls[0].children].map((li) => li.textContent.trim()));
    assert.deepEqual(lines, Object.keys(LINES), "each line has its controls named in this check, and none is left over");
    await context.close();
    const plain = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
    const app = await plain.newPage();
    await app.addInitScript(() => indexedDB.deleteDatabase("fission"));
    listenErrors(app, errors);
    await app.goto(url);
    await app.locator("#start-hint").waitFor();
    await app.setInputFiles("#open-file", { name: "works-now.spindle", mimeType: "application/json", buffer: project });
    await until(app, () => document.querySelectorAll("#timeline li[data-item]").length === 4 && document.querySelector("#viewport")?.dataset.rebuilding === "false", null, "the file opened");
    for (const [line, tryIt] of Object.entries(LINES)) {
      try {
        await tryIt(app);
      } catch (e) {
        throw new Error(`"${line}": ${e.message}`, { cause: e });
      }
    }
    await plain.close();
  });

  for (const width of [1280, 375])
    await check(`${width} px: each preview card's link opens the tour, with TestLab and LaserLab really there`, async () => {
      const { context, page } = await landing(width);
      const links = page.locator("#landing .landing-depth-card[data-preview] a");
      assert.deepEqual(await links.allTextContents(), ["See a test in the tour", "Try it in the tour"]);
      for (const l of await links.all()) {
        await l.scrollIntoViewIfNeeded();
        const [a, card] = [await l.boundingBox(), await l.locator("xpath=ancestor::article").boundingBox()];
        assert.ok(a.x >= card.x - 0.5 && a.x + a.width <= card.x + card.width + 0.5 && a.x + a.width <= width, `inside its card: ${JSON.stringify([a, card])}`);
      }
      if (shots) await page.locator(".landing-depth").screenshot({ path: `${shots}/works-now-cards-${width}.png` });
      if (shots) await page.locator(".landing-status").screenshot({ path: `${shots}/works-now-status-${width}.png` });
      if (width < 640) await links.last().tap();
      else await links.last().click();
      await page.waitForURL(/\?demo/);
      await until(page, () => document.querySelectorAll("#timeline li[data-item]").length > 5, null, "the drone opened", 60000);
      for (const [page_, sel] of [["laser", ".laser-page-words"], ["simulate", ".testlab-page"]]) {
        await page.evaluate((h) => (location.hash = `#${h}`), page_);
        await until(page, (s) => document.querySelector(s) !== null, sel, `${page_} is a real page in the tour`);
      }
      await context.close();
    });

  for (const width of [1280, 375])
    await check(`${width} px: the guide's "guided tour" opens the tour in a tab of its own, by a press or by Enter`, async () => {
      const context = await browser.newContext({ viewport: { width, height: 700 }, hasTouch: width < 640, isMobile: width < 640, reducedMotion: "reduce" });
      const page = await context.newPage();
      listenErrors(page, errors);
      await page.goto(`${url}?guide=booleans`);
      const link = page.locator('.guide-chapter[data-id="booleans"][data-active] .guide-card a');
      await link.waitFor();
      if (shots) await page.waitForTimeout(800).then(() => page.screenshot({ path: `${shots}/works-now-guide-${width}.png` }));
      await link.focus();
      for (const go of [() => (width < 640 ? link.tap() : link.click()), () => page.keyboard.press("Enter")]) {
        const [tour] = await Promise.all([context.waitForEvent("page"), go()]);
        assert.equal(new URL(tour.url()).search, "?demo");
        await tour.close();
      }
      assert.ok(await page.isVisible(".guide"), "the guide, and the design behind it, stay open");
      await context.close();
    });
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
if (failed > 0) process.exit(1);
