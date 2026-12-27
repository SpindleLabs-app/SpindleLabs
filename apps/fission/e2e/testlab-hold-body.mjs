// Browser check: a TestLab hold stays on the body it was picked on, in a real Chromium with `?testlab&combine`. A file
// with Box 1 (60 × 40 × 20), Box 2 (20 × 20 × 30, at x 40..60) cut out of its front right corner, and Box 3 along its
// back. Worked by hand from the file below: the Cut leaves Box 1 a wall at y = 20, x 40..60, z 0..20, 400 mm², named
// from Box 2's back, which is 600 mm² (z 0..30) when Box 2 is whole.
// - All bodies joined for the test, the wall held by a tap at (50, 20, 10).
// - The Cut suppressed in DesignLab: TestLab says the hold lost its face and asks for it again, and Run won't start.
// - Picked again from the list on Body 2: the lost line goes and only Body 2's face is held.
// - Undone and the Cut back: held on Body 1's wall again. At 1280 px, and at 375 px with taps.
// Screenshots: E2E_SHOTS=<dir> saves testlab-hold-body-{held,lost,again}-{1280,375}.png.
import assert from "node:assert/strict";
import { preview } from "vite";
import { launch, listenErrors } from "./browser.mjs";
import { closePanels, openPanel } from "./start.mjs";
import { setUpMyself, settled, stepsFollow } from "./testlab-step.mjs";
import { screenOf } from "./view-point.mjs";

const PORT = 5183;
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: "error" });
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

const from = (...ns) => ns.map((n) => ({ workspace: "design", id: `feature-${n}`, label: `Box ${n}` }));
const item = (n, label, type, parameters, summary, uses = []) => ({ id: `feature-${n}`, intent: { type, parameters, summary }, dependsOn: uses.map((k) => `feature-${k}`), provenance: { self: { workspace: "design", id: `feature-${n}`, label }, from: from(...uses) }, suppressed: false });
const box = (n, width, depth, height) => item(n, `Box ${n}`, "box", { width, depth, height }, `Box: ${width} × ${depth} × ${height} mm`);
const move = (n, label, of, x, y) => item(n, label, "move", { x, y, z: 0, turnX: 0, turnY: 0, turnZ: 0, pivotX: 0, pivotY: 0, pivotZ: 0, bodies: [`body:feature-${of}`] }, `Move Box ${of} by (${x}, ${y}, 0) mm`, [of]);
const project = {
  formatVersion: 2, links: [], materials: [], name: "Hold check", units: { length: "mm" },
  workspaces: {
    design: {
      version: 38, nextId: 7, profiles: [], sketches: [], nextBody: 4,
      bodies: [1, 2, 3].map((n) => ({ id: `body:feature-${n}`, number: n })),
      timeline: { features: [box(1, 60, 40, 20), box(2, 20, 20, 30), box(3, 60, 10, 20), move(4, "Move 1", 2, 40, 0), move(5, "Move 2", 3, 0, 40), item(6, "Combine 1", "combine", { target: "body:feature-1", tools: ["body:feature-2"], operation: "cut", keepTools: false }, "Cut Box 2 from Box 1", [1, 2])] },
    },
  },
};

const status = (page) => page.evaluate(() => document.querySelector(".testlab-page-status")?.textContent ?? "(no page)");
const until = (page, fn, arg, what, timeout = 30000) => page.waitForFunction(fn, arg, { timeout }).catch(async () => assert.fail(`${what}: timed out (status: "${await status(page)}")`));
const held = (page) => page.evaluate(() => [...document.querySelectorAll(".testlab-page-held .testlab-page-faces li > span")].map((e) => e.textContent));
const show = async (page, workspace) => {
  await page.evaluate((w) => (location.hash = `#${w}`), workspace);
  await until(page, (w) => document.body.dataset.activeWorkspace === w, workspace, `${workspace} shown`);
};

async function holdThroughACut(width) {
  const tap = width < 640;
  const context = await browser.newContext({ viewport: { width, height: tap ? 760 : 800 }, ...(tap && { hasTouch: true, isMobile: true }) });
  const page = await context.newPage();
  stepsFollow(page);
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  listenErrors(page, errors);
  const press = (sel) => (tap ? page.tap(sel) : page.click(sel));
  const panel = (name) => tap && openPanel(page, name, true);
  const shot = (name) => shots && page.screenshot({ path: `${shots}/testlab-hold-body-${name}-${width}.png` });
  await page.goto(`http://localhost:${PORT}/?testlab&combine&test-hooks#design`);
  await page.locator("#start-hint").waitFor();
  await page.setInputFiles("#open-file", { name: "hold.spindle", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(project)) });
  await until(page, () => document.querySelectorAll("#timeline li[data-item]").length === 6, null, "the file open");

  // Every body joined, the wall the Cut left held.
  await show(page, "simulate");
  await panel("browser");
  await press("input[name=testlab-body] >> nth=0");
  await until(page, () => document.querySelector("[data-testlab=join]") !== null, null, "Join offered");
  await panel("browser");
  await press("[data-testlab=join]");
  await press("input[name=join-all]");
  await press("[data-testlab=join-ok]");
  await setUpMyself(page, tap, "Strength test", "All bodies joined");
  await press("[data-testlab=pick-held]");
  const s = await screenOf(page, [50, 20, 10]);
  if (tap) await page.touchscreen.tap(s.x, s.y);
  else await page.mouse.click(s.x, s.y);
  await until(page, () => document.querySelectorAll(".testlab-page-held .testlab-page-faces li").length === 1, null, "the wall held");
  await settled(page);
  const [wall] = await held(page);
  assert.match(wall, / of Body 1$/);
  await press("[data-testlab=pick-held]");
  await settled(page);
  await shot("held");

  // The Cut suppressed in DesignLab: the hold's name is on Body 2's whole back now, another face.
  const suppress = async (off) => {
    await show(page, "design");
    await closePanels(page, tap);
    const row = page.locator('#timeline [data-item="feature-6"]');
    await row.scrollIntoViewIfNeeded();
    if (tap) {
      if (!(await page.isVisible('#timeline [data-more="feature-6"]'))) await row.tap();
      await page.tap('#timeline [data-more="feature-6"]');
    } else await row.click({ button: "right" });
    await until(page, () => document.getElementById("row-menu").open, null, "the Combine's menu");
    await press(off ? "#row-menu-suppress" : "#row-menu-unsuppress");
    await until(page, (want) => (document.querySelector('#timeline [data-item="feature-6"]')?.dataset.suppressed === "true") === want, off, off ? "suppressed" : "unsuppressed");
    await until(page, () => document.querySelector("#viewport")?.dataset.rebuilding !== "true", null, "the rebuild landed");
    await show(page, "simulate");
    await settled(page);
    await panel("properties");
  };
  await suppress(true);
  await until(page, () => /lost its face/.test(document.querySelector(".testlab-page-status")?.textContent ?? ""), null, "the lost hold said");
  assert.ok((await status(page)).includes(`Held here lost its face ${wall}: it is on Body 2 now, not on the body it was picked on. Pick a face again or take this one off.`), await status(page));
  assert.deepEqual(await held(page), [`${wall} (lost)`]);
  await shot("lost");

  // Picked again from the list: it takes the lost one's place.
  await press("[data-testlab=pick-held]");
  await page.locator(".testlab-face-list > summary").first().click();
  const again = page.locator("[data-testlab=face-list-pick]", { hasText: /^Back face of Body 2$/ });
  assert.equal(await again.getAttribute("aria-pressed"), "false", "the lost pick isn't shown as picked on Body 2");
  await again.click();
  await until(page, () => document.querySelector(".testlab-page-held .testlab-page-faces li > span")?.textContent === "Back face of Body 2", null, "Body 2's face held");
  await settled(page);
  assert.deepEqual(await held(page), ["Back face of Body 2"]);
  assert.doesNotMatch(await status(page), /lost its face/);
  await press("[data-testlab=pick-held]");
  await shot("again");

  // The Cut back: Body 2 is used up, so its face is asked for again, never taken for Body 1's wall.
  await suppress(false);
  await until(page, () => /it is on Body 1 now, not on the body it was picked on/.test(document.querySelector(".testlab-page-status")?.textContent ?? ""), null, "Body 2's hold lost in its turn");
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(wide <= width, `the page is ${wide} px wide`);
  await context.close();
}

try {
  await check("1280 px: a hold on a cut wall is asked for again when the Cut goes, picked again, and never moves by itself", () => holdThroughACut(1280));
  await check("375 px with taps: the same", () => holdThroughACut(375));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
if (failed > 0) process.exit(1);
