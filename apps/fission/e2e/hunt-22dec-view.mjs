// Browser check of the 22 Dec 2026 app hunt's view fixes (bug-reports #38), each a failing run of the hunt's own script
// before its fix:
// A6-1: on a phone, the Properties sheet TestLab opens goes when TestLab is left; DesignLab's bottom bar is not covered.
// A6-2: while the AI's change is drawn before Accept, a click or double-click on the view picks nothing (it named the
//   design's body under the preview's: Delete then asked to delete the other body).
// A6-5: closing the AI panel takes its preview off the view (the 90 mm box was drawn as the design); opened again, it is back.
// A6-6: the AI's preview line goes once the design changes (Insert ▾ Sphere).
// A6-7: the page's pixel ratio changing (a sharper screen, zoom) sizes the canvas again without a reload.
// A6-9: Exploded view's bar stays with DesignLab (in SliceLab its Spread threw the parts off the plate).
// A6-4: the demo tour ended during step 11 changes nothing more; at step 11 a box of your own makes Next leave the six
//   arms (with words) rather than Undo taking your box.
// A2-5 (#36): Exploded view is greyed while a tool is open, so a tool's preview is never drawn beside the bodies drawn apart.
// The AI is a stand-in built-in model whose answers the check gives (no model, nothing leaves the machine), as in the hunt.
// Volumes by hand: the box 40 × 30 × 20 = 24,000 mm³; the AI's 90 × 30 × 20 = 54,000 mm³.
// Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { preview } from "vite";
import { launch, listenErrors } from "./browser.mjs";
import { insertPreset, startWithBox } from "./start.mjs";

const port = 4846;
const server = await preview({ preview: { port, strictPort: true }, logLevel: "error" });
const url = `http://localhost:${port}/`;
const browser = await launch();
const errors = [];

async function page(width = 1280, height = 800, scale = 1) {
  const phone = width < 641;
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, hasTouch: phone, isMobile: phone, reducedMotion: "reduce" });
  const p = await context.newPage();
  listenErrors(p, errors);
  // No WebGPU (no in-browser model) and a built-in model whose answers this check gives one at a time.
  await p.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "gpu", { get: () => undefined, configurable: true });
    window.waiters = [];
    Object.defineProperty(globalThis, "LanguageModel", { configurable: true, value: { availability: async () => "available", create: async () => ({ prompt: () => new Promise((r) => window.waiters.push(r)), destroy() {} }) } });
    window.answer = (s) => window.waiters.shift()?.(JSON.stringify(s));
  });
  return { p, context, phone };
}

const view = (p) => p.evaluate(() => ({ ...document.getElementById("viewport").dataset }));
const aiLineShown = (p) => p.evaluate(() => document.getElementById("ai-preview-line")?.hidden === false);
const box90 = { commands: [{ op: "set_part", shape: "box", width: 90, depth: 30, height: 20 }], explanation: "A wider box." };

async function askAi(p, answer) {
  await p.fill("#ai-prompt", "make it 90 wide");
  await p.evaluate(() => document.getElementById("ai-ask").requestSubmit());
  await p.waitForFunction(() => window.waiters.length > 0);
  await p.evaluate((a) => window.answer(a), answer);
  await p.waitForFunction(() => document.getElementById("viewport").dataset.aiPreview === "exact", null, { timeout: 30000 });
}

// ---- A6-2, A6-5, A6-6: the AI's preview
{
  const { p, context } = await page();
  await p.goto(`${url}?test-hooks`);
  await startWithBox(p);
  await p.click("#assistant-toggle");
  await p.click("#ai-turn-on");
  await askAi(p, box90);
  assert.equal((await view(p)).drawnVolume, "54000", "the preview is drawn: 90 × 30 × 20");
  // A6-2: a click and a double-click in the middle of the view, on the preview's box, pick nothing.
  const [x, y] = await p.$eval("#viewport canvas", (e) => {
    const r = e.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  });
  await p.mouse.click(x, y);
  await p.mouse.dblclick(x, y);
  await p.waitForTimeout(300);
  assert.equal(await p.evaluate(() => document.body.dataset.selection ?? ""), "", "A6-2: a click on the preview selects nothing");
  // A6-5: the panel closed: the design itself drawn, 40 wide; opened again, the preview back with Accept in reach.
  await p.click("#assistant-toggle");
  await p.waitForFunction(() => document.getElementById("viewport").dataset.drawnVolume === "24000", null, { timeout: 10000 });
  assert.equal((await view(p)).drawnBox, "0.000 0.000 0.000 40.000 30.000 20.000", "A6-5: with the panel closed the design is drawn, not the preview");
  await p.click("#assistant-toggle");
  await p.waitForFunction(() => document.getElementById("viewport").dataset.drawnVolume === "54000", null, { timeout: 30000 });
  assert.equal(await p.isVisible("#ai-accept"), true, "opened again: the preview and its Accept are back");
  // A6-6: the design changed (a sphere inserted): the design is drawn, and the preview's line goes with the preview.
  await insertPreset(p, "sphere");
  await p.waitForFunction(() => !["54000", "24000"].includes(document.getElementById("viewport").dataset.drawnVolume), null, { timeout: 15000 });
  assert.equal(await aiLineShown(p), false, "A6-6: the line about the old design is gone");
  await context.close();
}

// ---- A6-9 and A2-5: Exploded view
{
  const { p, context } = await page();
  await p.goto(url);
  await startWithBox(p);
  await insertPreset(p, "cylinder");
  // A2-5: with Move open, Exploded view is greyed (the search box or a key changes nothing either).
  await p.click("#move");
  await p.waitForFunction(() => document.getElementById("move-panel")?.hidden === false);
  await p.waitForFunction(() => document.getElementById("inspect-explode")?.hasAttribute("aria-disabled") === true, null, { timeout: 5000 });
  await p.evaluate(() => document.getElementById("move-cancel").click());
  await p.waitForFunction(() => document.getElementById("inspect-explode")?.hasAttribute("aria-disabled") === false, null, { timeout: 5000 });
  await p.evaluate(() => document.getElementById("inspect-explode").click());
  await p.waitForFunction(() => document.getElementById("explode-bar")?.hidden === false);
  // A6-9: SliceLab has no Exploded view bar; DesignLab's comes back with DesignLab.
  await p.evaluate(() => (location.hash = "#slice"));
  await p.waitForFunction(() => document.body.dataset.activeWorkspace === "slice");
  await p.waitForTimeout(500);
  assert.equal(await p.isVisible("#explode-bar"), false, "A6-9: the bar is not over SliceLab's view");
  await p.evaluate(() => (location.hash = "#design"));
  await p.waitForFunction(() => document.body.dataset.activeWorkspace === "design");
  assert.equal(await p.isVisible("#explode-bar"), true, "back in DesignLab, its bar is back");
  await context.close();
}

// ---- A6-7: the pixel ratio changes with the window's size the same
{
  const { p, context } = await page(1000, 700, 1);
  await p.goto(url);
  await startWithBox(p);
  const canvas = () => p.$eval("#viewport canvas", (c) => [c.width, c.clientWidth, devicePixelRatio]);
  const [w1, css1] = await canvas();
  assert.equal(w1, css1, "at ratio 1 a canvas pixel per page pixel");
  const cdp = await context.newCDPSession(p);
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1000, height: 700, deviceScaleFactor: 2, mobile: false });
  await p.waitForFunction(() => {
    const c = document.querySelector("#viewport canvas");
    return c.width === 2 * c.clientWidth;
  }, null, { timeout: 5000 });
  await context.close();
}

// ---- A6-1: a phone, TestLab and back (?all opens TestLab)
for (const [width, height] of [
  [375, 667],
  [393, 852],
]) {
  const { p, context } = await page(width, height);
  await p.goto(`${url}?all`);
  await p.waitForTimeout(1000);
  if (await p.isVisible("#home-close")) await p.click("#home-close");
  await startWithBox(p, true);
  /** The bottom bar's buttons that something else covers at their middle. */
  const covered = () =>
    p.evaluate(() => {
      const shown = [...document.querySelectorAll("#view-controls button")].filter((b) => b.checkVisibility());
      return shown.filter((b) => {
        const r = b.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !top || !b.contains(top);
      }).length;
    });
  for (const to of ["simulate", "design", "simulate", "slice"]) {
    await p.evaluate((h) => (location.hash = h), `#${to}`);
    await p.waitForFunction((h) => document.body.dataset.activeWorkspace === h, to);
    await p.waitForTimeout(800);
    const open = await p.$eval("#properties-toggle", (t) => t.getAttribute("aria-expanded"));
    if (to === "simulate") assert.equal(open, "true", `${width}: TestLab opens its set-up sheet`);
    else {
      assert.equal(open, "false", `A6-1 ${width}: the sheet TestLab opened went with it (${to})`);
      assert.equal(await covered(), 0, `A6-1 ${width}: none of ${to}'s bottom bar is covered`);
    }
  }
  await context.close();
}


// ---- A6-4: the demo tour's step 11
{
  const tourAt = (p) => p.evaluate(() => ({ step: document.getElementById("demo-tour")?.dataset.step ?? null, said: document.getElementById("demo-tour-status")?.textContent ?? "", arms: [...document.querySelectorAll("#timeline li[data-item]")].map((l) => l.title).find((t) => /of Arm\b/.test(t))?.split("\n")[1] ?? "", items: document.querySelectorAll("#timeline li[data-item]").length }));
  const start = async () => {
    const { p, context } = await page();
    await p.goto(`${url}?demo#design`);
    await p.waitForSelector("#demo-tour-watch", { timeout: 60000 });
    await p.waitForFunction(() => document.getElementById("viewport")?.dataset.rebuilding === "false", null, { timeout: 60000 });
    await p.click("#demo-tour-watch");
    await p.waitForFunction(() => document.getElementById("demo-tour")?.dataset.busy === "false", null, { timeout: 60000 });
    const next = async (i) => {
      await p.click("#demo-tour-next");
      await p.waitForFunction((k) => document.getElementById("demo-tour").dataset.step === String(k) && document.getElementById("demo-tour").dataset.busy === "false", i, { timeout: 120000 });
    };
    return { p, context, next };
  };
  {
    // Escape as step 11's Pattern panel opens: four arms, and four arms 8 s later, with no panel left open.
    const { p, context, next } = await start();
    for (let i = 1; i <= 10; i++) await next(i);
    await p.click("#demo-tour-next");
    await p.waitForSelector("#pattern-panel:not([hidden])");
    await p.keyboard.press("Escape");
    await p.waitForTimeout(8000);
    const at = await tourAt(p);
    assert.equal(at.step, null, "the tour ended");
    assert.match(at.arms, /^4 of Arm/, "A6-4: the tour changed nothing after it ended");
    assert.equal(await p.isVisible("#pattern-panel"), false, "and left no Pattern panel open");
    await context.close();
  }
  {
    // At step 11 (six arms) a box of the person's own, then Next: the box stays, the arms stay six, and the card says why.
    const { p, context, next } = await start();
    for (let i = 1; i <= 11; i++) await next(i);
    if (await p.isVisible("#pattern-cancel")) await p.click("#pattern-cancel");
    await insertPreset(p, "box");
    const before = await tourAt(p);
    await p.click("#demo-tour-next");
    await p.waitForFunction(() => document.getElementById("demo-tour").dataset.busy === "false" && /six arms were left/.test(document.getElementById("demo-tour-status")?.textContent ?? ""), null, { timeout: 60000 });
    const after = await tourAt(p);
    assert.equal(after.items, before.items, "A6-4: the tour's Undo did not take the person's box");
    assert.match(after.arms, /^6 of Arm/);
    await context.close();
  }
}

assert.deepEqual(errors, [], "no page errors");
console.log("hunt-22dec-view: A6-1, A6-2, A6-4, A6-5, A6-6, A6-7, A6-9 and A2-5 pass");
await browser.close();
await server.close();
process.exit(0);
