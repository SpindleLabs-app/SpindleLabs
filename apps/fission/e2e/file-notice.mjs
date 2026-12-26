// Browser check of the notice about a file (Ben, 2026-11-15): a refused STL left its yellow notice up until
// Dismiss, even after a whole new part was designed. A passing notice goes at the next change to the project,
// and its words say plainly that STL files can't be opened yet. It is the app's own card (app-notice.ts), 8 px above the
// bottom bars and never on them, with nothing else on the page moved by it; a project from a newer SpindleLabs offers
// Reload; and with "a new version is ready" up too, it stands over that one. At 1280, 375 and 320 px wide, and a phone
// on its side. Screenshots go to /mnt/project-files/file-notice/ when that folder exists. Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { launch, listenErrors } from "./browser.mjs";
import { preview } from "vite";
import { insertPreset, startWithBox } from "./start.mjs";

const server = await preview({ preview: { port: 4189, strictPort: true }, logLevel: "error" });
const browser = await launch();
const errors = [];
const shots = existsSync("/mnt/project-files/") ? "/mnt/project-files/file-notice/" : null;
if (shots) (await import("node:fs")).mkdirSync(shots, { recursive: true });

const drop = (page, name, text) =>
  page.evaluate(
    ([name, text]) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new TextEncoder().encode(text)], name));
      const el = document.querySelector("#viewport");
      el.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
      el.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
    },
    [name, text],
  );
const dropStl = (page) => drop(page, "fancyskull.stl", "solid cube\n");
const notice = (page) => page.textContent("#file-status");
/** Where the bar, the toolbar and the view stand: a notice moves none of them. */
const places = (page) => page.evaluate(() => ["topbar", "toolbar", "viewport", "view-controls", "timeline"].map((id) => [id, JSON.stringify(document.getElementById(id)?.getBoundingClientRect())]));
/** What is wrong with how the card stands and looks, one line each. */
const cardProblems = (page, touch) =>
  page.evaluate((touch) => {
    const out = [];
    const box = document.getElementById("file-notice");
    const n = box.getBoundingClientRect();
    if (!(n.height > 0)) return ["it is not on screen"];
    if (n.left < 0 || n.right > innerWidth || n.top < 0 || n.bottom > innerHeight) out.push(`off the screen: ${JSON.stringify(n)}`);
    if (box.scrollWidth > box.clientWidth || box.scrollHeight > box.clientHeight) out.push("its words are cut off");
    if (parseFloat(getComputedStyle(document.getElementById("file-status")).fontSize) < 14) out.push("its words are under 14 px");
    const bars = [...document.querySelectorAll("#timeline, .view-controls, #undo-redo")].map((e) => e.getBoundingClientRect()).filter((b) => b.width > 0 && b.height > 0);
    for (const b of bars) if (n.left < b.right && b.left < n.right && n.top < b.bottom && b.top < n.bottom) out.push(`on a bar: ${JSON.stringify(b)}`);
    const other = document.getElementById("app-update")?.getBoundingClientRect();
    const low = Math.min(other?.top ?? Infinity, ...bars.filter((b) => b.top >= innerHeight / 2).map((b) => b.top));
    if (Math.abs(low - 8 - n.bottom) > 1) out.push(`not 8 px above what is under it: ${n.bottom}, ${low}`);
    for (const b of box.querySelectorAll("button")) {
      const r = b.getBoundingClientRect();
      if (r.height > 0 && r.height < (touch ? 44 : 40)) out.push(`${b.id} is ${r.height} px tall`);
    }
    return out;
  }, touch);
async function stands(page, touch, what) {
  let wrong;
  for (let i = 0; i < 40; i++) {
    wrong = await cardProblems(page, touch);
    if (wrong.length === 0) return;
    await page.waitForTimeout(50);
  }
  assert.deepEqual(wrong, [], what);
}

let failed = false;
for (const [width, height, touch] of [[1280, 800, false], [375, 740, true], [320, 568, true], [740, 360, true]]) {
  try {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
    const page = await context.newPage();
    await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
    listenErrors(page, errors);
    await page.goto("http://localhost:4189/?test-hooks");
    await startWithBox(page, touch);
    const before = await places(page);
    await dropStl(page);
    await page.waitForFunction(() => document.querySelector("#file-status").textContent.startsWith("Couldn't open"));
    assert.equal(await notice(page), "Couldn't open “fancyskull.stl”: SpindleLabs can't open STL meshes yet. Opening them is planned for DesignLab, as mesh bodies.");
    assert.equal(await page.getAttribute("#file-status", "role"), "alert", "said to a screen reader");
    await stands(page, touch, "the card");
    assert.deepEqual(await places(page), before, "nothing moves for it");
    assert.equal(await page.isVisible("#file-reload"), false, "Reload would not help here");
    if (shots) await page.screenshot({ path: `${shots}notice-shown-${width}.png` });

    // A project a newer SpindleLabs saved: what to do, no version numbers, and Reload does it.
    await drop(page, "arm.spindle", '{"formatVersion": 9999}');
    await page.waitForFunction(() => /newer/.test(document.querySelector("#file-status").textContent));
    assert.equal(await notice(page), "“arm.spindle” was saved by a newer SpindleLabs. Reload this page to update, then open it again.");
    assert.equal(await page.isVisible("#file-reload"), true);
    await stands(page, touch, "with Reload");
    // "A new version is ready" comes up under it, and going again lets it down.
    await page.evaluate(() => window.fissionTest.showNotice("A notice that stays up beside the other"));
    await stands(page, touch, "over the other notice");
    if (shots) await page.screenshot({ path: `${shots}notice-both-${width}.png` });
    await page.evaluate(() => document.getElementById("app-update-reload").click());
    if (await page.$("#app-update")) await page.evaluate(() => document.getElementById("app-update").remove());

    await insertPreset(page, "cylinder", touch); // a new part: the notice was about a file that is not part of it
    await page.waitForFunction(() => document.querySelector("#file-status").textContent === "", null, { timeout: 5000 });
    assert.equal(await page.$eval("#file-notice", (e) => e.getBoundingClientRect().height), 0);
    if (shots) await page.screenshot({ path: `${shots}notice-gone-${width}.png` });

    await drop(page, "arm.spindle", '{"formatVersion": 9999}');
    await page.waitForFunction(() => /newer/.test(document.querySelector("#file-status").textContent));
    await page.evaluate(() => (window.before = true));
    await Promise.all([page.waitForEvent("load"), page[touch ? "tap" : "click"]("#file-reload")]);
    assert.equal(await page.evaluate(() => window.before), undefined, "Reload reloads the page");
    await context.close();
    console.log(`PASS the notice is a card over the bars, moves nothing, offers Reload when it helps, and goes at the next edit (${width})`);
  } catch (e) {
    failed = true;
    console.log(`FAIL (${width})\n  ${e.stack ?? e}`);
  }
}
try {
  assert.deepEqual(errors, []);
} catch (e) {
  failed = true;
  console.log(`FAIL page errors\n  ${e}`);
}
await browser.close();
await new Promise((r) => server.httpServer.close(r));
if (failed) process.exit(1);
console.log("file notice checks passed");
