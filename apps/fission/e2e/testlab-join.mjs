// Browser check of TestLab's Join (Ben, 2026-11-19), in a real Chromium with `?testlab`: a file with two steel-coloured
// boxes 50 × 10 × 10 end to end (Box 1 x 0..50, Box 2 moved to x 50..100; worked by hand from the file below).
// - TestLab lists Body 1 and Body 2 and picks neither without asking; Body 1 chosen, Join bodies… opens the chooser:
//   Join off with only Body 1 ticked, on once Body 2 is; the live preview (Ben's rule, 16 Dec) shows both bodies, Body 2's
//   top grey until ticked, then both tops orange (end to end, each becomes one face with the other's) with its words in
//   sight (beside the ticks at 1280; over the view at 375, where the sheet's fold hides them); Join gives "Joined for this test: Body 1 and Body 2. The design
//   isn't changed." and both rows say joined. Body 1's front (y = 0) held and Body 2's top (z = 10) pushed by taps on the
//   view; both lie level with the other body's front and top, so joined each is one face: said in words. Run shows
//   the results card naming "Body 1 and Body 2, joined".
// - Design afterwards still has Box 1 and Box 2 as two bodies: the join never reached the design.
// - Unjoin puts Body 1 back alone and takes Body 2's top off the load, said in words.
// - At 375 px with taps: the chooser's ticks and buttons 32 px tall or more, nothing wider than the page, Run's card.
// Screenshots: E2E_SHOTS=<dir> saves testlab-join-pick-{1280,375}.png, testlab-join-preview-{1280,375}.png and testlab-join-run-{1280,375}.png.
import assert from "node:assert/strict";
import { preview } from "vite";
import { launch, listenErrors } from "./browser.mjs";
import { openPanel } from "./start.mjs";
import { stepsFollow } from "./testlab-step.mjs";
import { screenOf } from "./view-point.mjs";
import { decodePng } from "./png.mjs";

const PORT = 4639;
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
  intent: { parameters: { width: 50, depth: 10, height: 10 }, summary: "Box: 50 × 10 × 10 mm", type: "box" },
  provenance: { from: [], self: { id: `feature-${n}`, label: `Box ${n}`, workspace: "design" } },
  suppressed: false,
});
const move = {
  dependsOn: ["feature-2"],
  id: "feature-3",
  intent: { parameters: { pivotX: 0, pivotY: 0, pivotZ: 0, turnX: 0, turnY: 0, turnZ: 0, x: 50, y: 0, z: 0 }, summary: "Move Box 2 by (50, 0, 0) mm", type: "move" },
  provenance: { from: [{ id: "feature-2", label: "Box 2", workspace: "design" }], self: { id: "feature-3", label: "Move 1", workspace: "design" } },
  suppressed: false,
};
const project = { formatVersion: 2, links: [], materials: [], name: "Join check", units: { length: "mm" }, workspaces: { design: { nextId: 4, profiles: [], sketches: [], version: 4, timeline: { features: [box(1), box(2), move] } } } };

// Where a world point is on screen: view-point.mjs's pinhole sums, framed above a phone's open sheet (UI review R2b, R2c).
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => a.map((x) => x / Math.sqrt(dot(a, a)));
/** The canvas pixel over world point `p`, [r, g, b] (the canvas keeps its drawing buffer). */
async function pixelAt(page, p) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const s = await screenOf(page, p);
  const box = await page.locator("#viewport canvas").boundingBox();
  const u = await page.evaluate(() => document.querySelector("#viewport canvas").toDataURL("image/png"));
  const img = decodePng(Buffer.from(u.slice(u.indexOf(",") + 1), "base64"));
  const scale = img.width / box.width;
  const i = 4 * (Math.round((s.y - box.y) * scale) * img.width + Math.round((s.x - box.x) * scale));
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
}
// The preview's orange (0.96, 0.69, 0.2) lit: red and green far above blue. The view's grey has blue at or above red.
const isOrange = ([r, g, b]) => r - b > 60 && g - b > 30;
const isGrey = ([r, , b]) => b >= r;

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
  await page.goto(`${url}?testlab&test-hooks#design`);
  await page.locator("#start-hint").waitFor();
  await page.setInputFiles("#open-file", { name: "join.spindle", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(project)) });
  await until(page, () => document.querySelectorAll("#timeline li[data-item]").length === 3, null, "the file open");
  await page.evaluate(() => (location.hash = "#simulate"));
  await until(page, () => document.body.dataset.activeWorkspace === "simulate", null, "TestLab shown");
  return { context, page, tap: phone };
}
const press = async (page, sel, tap) => (tap ? page.tap(sel) : page.click(sel));
const inBrowser = async (page, tap) => tap && openPanel(page, "browser", tap);
const inProperties = async (page, tap) => tap && openPanel(page, "properties", tap);

/** The flow at one width: choose, join, pick, run, check the design, unjoin. */
async function joinAndRun(width) {
  const { context, page, tap } = await opened(width);
  await inBrowser(page, tap);
  await until(page, () => [...document.querySelectorAll("input[name=testlab-body]")].map((r) => r.closest("li").textContent.trim()).join() === "Body 1,Body 2", null, "both bodies listed");
  assert.equal(await page.locator("input[name=testlab-body]:checked").count(), 0, "two bodies: none chosen without asking");
  await press(page, "input[name=testlab-body] >> nth=0", tap);
  await until(page, () => document.querySelector("[data-testlab=join]") !== null, null, "Join bodies… offered");
  await inBrowser(page, tap);
  await press(page, "[data-testlab=join]", tap);
  await until(page, () => document.querySelector("[data-testlab=join-ok]")?.disabled === true, null, "Join off with one body ticked");
  // The live preview (Ben's rule, 16 Dec): both bodies side by side in the view, grey until a second is ticked.
  await until(page, () => document.querySelector(".testlab-join-preview")?.dataset.state === "none", null, "the preview waits for a second body");
  const before = await pixelAt(page, [75, 5, 10]);
  assert.ok(isGrey(before), `Body 2's top grey while only Body 1 is ticked: ${before}`);
  await press(page, "input[name=join-body] >> nth=1", tap);
  await until(page, () => document.querySelector("[data-testlab=join-ok]")?.disabled === false, null, "Join on with two ticked");
  // The union Run makes, made in the background: end to end, the two ends at x = 50 go, the eight long sides become one.
  await until(page, () => document.querySelector(".testlab-join-preview")?.dataset.state === "joined", null, "the preview's union");
  assert.equal(await page.locator(".testlab-join-preview p").first().textContent(), "Body 1 and Body 2 make one part: blue faces stay as they are, 8 faces in orange become one with another body's face and 2 faces in red go, where the bodies meet.");
  for (const p of [[25, 5, 10], [75, 5, 10]]) {
    const px = await pixelAt(page, p);
    assert.ok(isOrange(px), `the top at [${p}] orange: it becomes one face with the other bar's: ${px}`);
  }
  if (shots) await page.screenshot({ path: `${shots}/testlab-join-preview-${width}.png` });
  // The words in sight: beside the ticks on a wide screen; on a phone, where the sheet's fold hides them, the first line
  // over the view too (the lesson of SliceLab's preview: a preview out of sight is no preview).
  const first = await page.locator(".testlab-join-preview p").first().textContent();
  const seen = tap ? page.locator("#testlab-view-hint") : page.locator(".testlab-join-preview");
  const box = await seen.boundingBox();
  assert.ok(box && box.y >= 0 && box.y + box.height <= (tap ? 760 : 800), `the preview's words on screen: ${JSON.stringify(box)}`);
  if (tap) assert.equal(await seen.textContent(), first, "the hint over the view says the preview's first line");
  // Every control in the chooser reachable by a finger and on the page.
  const sizes = await page.locator(".testlab-join-pick label, .testlab-join-pick button").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { h: r.height, right: r.right, w: innerWidth }; }));
  assert.ok(sizes.length === 5 && sizes.every((s) => s.h >= 32 && s.right <= s.w), JSON.stringify(sizes));
  if (shots) await page.screenshot({ path: `${shots}/testlab-join-pick-${width}.png` });
  await press(page, "[data-testlab=join-ok]", tap);
  await until(page, () => document.querySelector(".testlab-page-body")?.textContent === "Joined for this test: Body 1 and Body 2. The design isn't changed.", null, "the joined words");
  assert.equal(await page.locator(".testlab-page-bodies li[data-joined=true]").count(), 2);
  // Body 1's front held, Body 2's top pushed (10 N square into it, the starting load: down), steel.
  await inProperties(page, tap);
  await page.selectOption(".testlab-page select[name=material]", "steel-a36");
  await press(page, "[data-testlab=pick-held]", tap);
  await at(page, [25, 0, 5], tap); // on a phone above the open sheet (UI review R2c)
  await until(page, () => document.querySelector(".testlab-page-held li")?.textContent?.startsWith("Front face of Body 1"), null, "Body 1's front held");
  await inProperties(page, tap);
  await press(page, "[data-testlab=add-load]", tap);
  if (tap) await until(page, () => document.querySelector("#testlab-view-hint")?.hidden === false, null, "picking");
  if (tap) assert.equal(await page.evaluate(() => document.querySelector("#properties-toggle")?.getAttribute("aria-expanded")), "true", "the sheet stays open for picking (UI review R2c)");
  await at(page, [75, 5, 10], tap);
  await until(page, () => document.querySelector(".testlab-page-load li")?.textContent?.startsWith("Top face of Body 2"), null, "Body 2's top pushed");
  await inProperties(page, tap);
  await press(page, "[data-testlab=run]", tap);
  await until(page, () => document.querySelector(".testlab-results-card") !== null || /^Not run|^Stopped/.test(document.querySelector(".testlab-page-status")?.textContent ?? ""), null, "Run's result", 120000);
  // Body 1's front lies level with Body 2's, so joined they are one face, held whole: said, never silent.
  assert.match(await status(page), /^Held here: joining makes Front face of Body 2 one face with a face it picked, so it holds that too\. Load 1: joining makes Top face of Body 1 one face with a face it picked, so it pushes on that too\.$/);
  const setUp = await page.locator(".testlab-results-setup").evaluate((dl) => [...dl.children].map((e) => e.textContent));
  assert.deepEqual(setUp.slice(0, 2), ["Part", "Body 1 and Body 2, joined"]);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(wide <= width, `the page is ${wide} px wide`);
  if (shots) await page.screenshot({ path: `${shots}/testlab-join-run-${width}.png` });
  // The design still holds two bodies.
  await page.evaluate(() => (location.hash = "#design"));
  await until(page, () => document.body.dataset.activeWorkspace === "design", null, "Design shown");
  const rows = await page.evaluate(() => [...document.querySelectorAll(".tree-row")].map((r) => r.dataset.node ?? "").filter((n) => /^body-\d+$/.test(n)).length);
  assert.equal(rows, 2, "Design still has its two bodies");
  // Unjoin: Body 1 alone again, Body 2's top taken off its load in words.
  await page.evaluate(() => (location.hash = "#simulate"));
  await until(page, () => document.body.dataset.activeWorkspace === "simulate", null, "TestLab shown");
  await inBrowser(page, tap);
  await press(page, "[data-testlab=unjoin]", tap);
  await until(page, () => document.querySelector(".testlab-page-body")?.textContent === "Testing Body 1 from Design.", null, "Body 1 alone");
  assert.match(await status(page), /Took Top face of Body 2 off: it is on a body no longer tested\./);
  await context.close();
}

try {
  await check("1280 px: two bodies joined for the test, faces picked on both, Run names the joined part; Design unchanged; Unjoin", () => joinAndRun(1280));
  await check("375 px with taps: the same, every control reachable, nothing off the side", () => joinAndRun(375));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
if (failed > 0) process.exit(1);
