// Browser check of the phone view bar folding to one row (UI review R4, packages/ui/src/styles/view-controls-fold.css),
// in a real Chromium on the built app (`npm run build` first; run with `node e2e/phone-view-fold.mjs`).
// - At 375 x 740 the bar is two rows (about 98 px) with all ten buttons: Orbit, Pan, Zoom | Fit, Look at | Home, Top,
//   Front, Right | Full screen.
// - While a sketch is edited it is one row (under 60 px) of six: Top, Front, Right and Full screen are gone; each of the
//   six is on screen, a finger's size and the top thing where it sits (nothing covers it). Finished, two rows again.
// - In TestLab with the Properties sheet open (its steps), the same one row, and the sheet still ends above the bar;
//   the sheet shut, two rows again.
// - Held sideways (667 x 375) and at 1280 x 800 the bar keeps every button while sketching.
// With the fold's class taken off the bar (FOLD_OFF=1, the deliberate break) the sketch and TestLab checks fail.
// Screenshots go to E2E_SHOTS when set.
import assert from "node:assert/strict";
import { preview } from "vite";
import { chosen, launch, listenErrors } from "./browser.mjs";
import { openPanel, closePanels } from "./start.mjs";

const PORT = 4671;
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: "error" });
const browser = await launch();
const shots = process.env.E2E_SHOTS;
const errors = [];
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
// The 40 x 20 x 10 mm block of testlab-steps.mjs.
const block = { formatVersion: 2, links: [], materials: [], name: "Block", units: { length: "mm" }, workspaces: { design: { nextId: 2, profiles: [], sketches: [], version: 4, timeline: { features: [{ dependsOn: [], id: "feature-1", intent: { parameters: { width: 40, depth: 20, height: 10 }, summary: "Box: 40 × 20 × 10 mm", type: "box" }, provenance: { from: [], self: { id: "feature-1", label: "Box 1", workspace: "design" } }, suppressed: false }] } } } };

const ALL = ["Orbit", "Pan", "Zoom", "Fit", "Look at", "Home", "Top", "Front", "Right", "Full screen"];
const ONE_ROW = ["Orbit", "Pan", "Zoom", "Fit", "Look at", "Home"];

/** The bar's height, and each shown button: its name, whether it is inside the window and the bar, its size, and whether a tap at its middle reaches it. */
const bar = (page) => page.evaluate(() => {
  const el = document.querySelector("#viewport .view-controls");
  const b = el.getBoundingClientRect();
  const shown = [...el.querySelectorAll("button")].filter((x) => x.getClientRects().length > 0).map((x) => {
    const r = x.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { name: x.getAttribute("aria-label"), w: r.width, h: r.height, inside: r.left >= b.left - 0.5 && r.right <= b.right + 0.5 && r.right <= innerWidth && r.bottom <= innerHeight, top: hit === x || x.contains(hit) };
  });
  return { height: b.height, bottom: b.bottom, top: b.top, names: shown.map((s) => s.name), shown };
});
const oneRow = (b, what) => {
  assert.deepEqual(b.names, ONE_ROW, `${what}: the six one-row buttons`);
  assert.ok(b.height < 60, `${what}: one row, ${b.height} px tall`);
  for (const s of b.shown) assert.ok(s.inside && s.top && s.w >= 44 && s.h >= 44, `${what}: ${s.name} on screen, uncovered and finger-sized: ${JSON.stringify(s)}`);
};
const twoRows = (b, what) => {
  // Full screen is left out where the browser can't go full screen (headless Chromium can).
  assert.deepEqual(b.names.filter((n) => n !== "Full screen"), ALL.slice(0, 9), `${what}: every button`);
  assert.ok(b.height > 85, `${what}: two rows, ${b.height} px tall`);
};

async function open(width, height, phone = true) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  listenErrors(page, errors);
  await page.goto(`http://localhost:${PORT}/?testlab&test-hooks#design`);
  await page.locator("#start-hint").waitFor();
  if (process.env.FOLD_OFF) await page.evaluate(() => document.querySelector("#viewport .view-controls").classList.remove("view-controls-fold"));
  await page.setInputFiles("#open-file", { name: "block.spindle", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(block)) });
  await page.waitForFunction(() => document.querySelector("#volume")?.textContent === "8,000 mm³");
  return { page, context };
}
async function sketch(page, tap) {
  await (tap ? page.tap("#create-sketch") : page.click("#create-sketch"));
  await page.waitForTimeout(300);
  const plane = (await page.isVisible("#float-plane-XY")) ? "#float-plane-XY" : "#sketch-plane-XY";
  await (tap ? page.tap(plane) : page.click(plane));
  await page.waitForFunction(() => document.querySelector("#toolbar .sketchbar-create:not([hidden])") !== null);
  await page.waitForTimeout(300);
}
const shot = async (page, name) => shots && page.screenshot({ path: `${shots}/view-fold-${name}.png` });

await check("375 x 740: two rows at rest, one row while sketching, two again once finished", async () => {
  const { page, context } = await open(375, 740);
  twoRows(await bar(page), "at rest");
  await shot(page, "rest-375");
  await sketch(page, true);
  oneRow(await bar(page), "sketching");
  await shot(page, "sketch-375");
  // A tap on Pan in the folded bar works (it lights).
  await page.tap('#viewport .view-controls [data-nav="pan"]');
  assert.equal(await page.getAttribute('#viewport .view-controls [data-nav="pan"]', "aria-pressed"), "true", "Pan lit by a tap on the one-row bar");
  await page.tap((await page.isVisible("#float-finish")) ? "#float-finish" : "#finish-sketch");
  await page.waitForFunction(() => document.querySelector("#toolbar .sketchbar-create:not([hidden])") === null);
  await page.waitForTimeout(300);
  twoRows(await bar(page), "sketch finished");
  await context.close();
});

await check("375 x 740 TestLab: one row while the set-up sheet is open, the sheet above it; two rows once shut", async () => {
  const { page, context } = await open(375, 740);
  await page.evaluate(() => (location.hash = "#simulate"));
  await page.waitForFunction(() => document.querySelector("[data-testlab=situation-skip]") !== null);
  await openPanel(page, "properties", true);
  await page.tap("[data-testlab=situation-skip]");
  await page.waitForFunction(() => document.querySelector(".testlab-steps") !== null);
  await page.waitForTimeout(400);
  const b = await bar(page);
  oneRow(b, "TestLab sheet open");
  const sheet = await page.$eval("#properties", (p) => p.getBoundingClientRect().bottom);
  assert.ok(sheet <= b.top + 0.5, `the sheet (bottom ${sheet}) ends above the bar (top ${b.top})`);
  await shot(page, "testlab-375");
  await closePanels(page, true);
  await page.waitForTimeout(300);
  twoRows(await bar(page), "TestLab sheet shut");
  await context.close();
});

await check("667 x 375 sideways and 1280 x 800: every button stays while sketching", async () => {
  for (const [w, h, phone] of [[667, 375, true], [1280, 800, false]]) {
    const { page, context } = await open(w, h, phone);
    await sketch(page, phone);
    const b = await bar(page);
    assert.deepEqual(b.names.filter((n) => n !== "Full screen"), ALL.slice(0, 9), `${w}: every button while sketching`);
    await shot(page, `sketch-${w}`);
    await context.close();
  }
});

assert.deepEqual(errors, [], "no page or console errors");
await browser.close();
await server.close();
if (failed > 0) process.exit(1);
