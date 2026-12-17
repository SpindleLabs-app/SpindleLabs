// Browser check of Edit feature's live preview (edit-preview.ts; Ben, 16 Dec
// 2026: every edit shows its end result before it is committed). The design:
// Box 1, a 10 mm cube at the origin, opened from a file. Worked by hand:
// typing a width of 20 draws the cube 20 wide (x 0..20) in place before OK,
// with the panel saying it is the body as OK makes it; Cancel draws it 10
// wide again and records nothing; a width that isn't a number says there is
// no preview and draws the cube as it is; a width of 30 then OK makes
// 3,000 mm³ at x 0..30, the preview's x 0..30 exactly. 1280 px with a mouse
// and 375 px with taps. Screenshots go to E2E_SHOTS when set. Run with
// `npm run e2e` (after `npm run build`). Port 4971.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bounds, launch } from "./browser.mjs";
import { preview } from "vite";
import { closePanels } from "./start.mjs";

const server = await preview({ preview: { port: 4971, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4971/";
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;

const until = (page, fn, arg, what, timeout = 10000) => page.waitForFunction(fn, arg, { timeout }).catch(async () => assert.fail(`${what}: timed out`));
const press = (page, sel, tap) => (tap ? page.tap(sel) : page.click(sel));
const camera = (page) => page.evaluate(() => window.fissionTest.camera());
const nextFrame = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
async function rebuilt(page) {
  await until(page, () => document.querySelector("#viewport")?.dataset.rebuilding === "false", null, "the rebuild landed", 15000);
  await nextFrame(page);
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
async function settle(page) {
  let last = null;
  for (let i = 0; i < 100; i++) {
    await page.waitForTimeout(100);
    const now = await camera(page);
    if (last && [...now.position, ...now.target].every((x, k) => Math.abs(x - [...last.position, ...last.target][k]) < 1e-6)) return now;
    last = now;
  }
  throw new Error("the camera never settled");
}
/** The toolbar's STL: its enclosed volume (mm³, the sum over triangles of the signed tetrahedra to the origin) and its bounds. */
async function stl(page, tap) {
  await closePanels(page, tap);
  const [dl] = await Promise.all([page.waitForEvent("download"), press(page, "#toolbar [data-op=export_stl]", tap)]);
  const bytes = readFileSync(await dl.path());
  let volume = 0;
  const pts = [];
  for (let t = 0; t < bytes.readUInt32LE(80); t++) {
    const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((i) => bytes.readFloatLE(84 + 50 * t + 12 + 12 * k + 4 * i)));
    volume += dot(a, cross(b, c)) / 6;
    pts.push(a, b, c);
  }
  return { volume, bounds: bounds(pts) };
}
function near(got, volume, bounds, what) {
  assert.ok(Math.abs(got.volume - volume) <= 0.05, `${what}: volume ${got.volume}, want ${volume}`);
  got.bounds.flat().forEach((x, i) => assert.ok(Math.abs(x - bounds.flat()[i]) <= 1e-3, `${what}: bounds ${JSON.stringify(got.bounds)}, want ${JSON.stringify(bounds)}`));
}

const features = [
  {
    dependsOn: [],
    id: "feature-1",
    intent: { parameters: { width: 10, depth: 10, height: 10 }, summary: "Box: 10 × 10 × 10 mm", type: "box" },
    provenance: { from: [], self: { id: "feature-1", label: "Box 1", workspace: "design" } },
    suppressed: false,
  },
];
const project = { formatVersion: 2, links: [], materials: [], name: "Edit preview check", units: { length: "mm" }, workspaces: { design: { nextId: 2, profiles: [], sketches: [], version: 4, timeline: { features } } } };

async function fresh(width, height, tap, query) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: tap, isMobile: tap, acceptDownloads: true });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`${url}?test-hooks${query}#design`);
  await page.locator("#start-hint").waitFor();
  await page.setInputFiles("#open-file", { name: "edit-preview.spindle", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(project)) });
  await until(page, () => document.querySelectorAll("#timeline li[data-item]").length === 1, null, "the file open", 15000);
  await rebuilt(page);
  await settle(page);
  return page;
}

const drawnX = (page) => page.evaluate(() => Number((document.getElementById("viewport")?.dataset.drawnBox ?? "").split(" ")[3]));
const drawnWide = (page, x, what) => until(page, (w) => Math.abs(Number((document.getElementById("viewport")?.dataset.drawnBox ?? "").split(" ")[3]) - w) < 1e-3, x, what);
const previewSays = (page, start) => until(page, (w) => { const p = document.getElementById("feature-edit-preview"); return p !== null && !p.hidden && p.textContent.startsWith(w); }, start, `the preview line says ${start}…`);
const editOpen = (page) => until(page, () => document.getElementById("feature-edit")?.hidden === false, null, "Edit feature open");
const editClosed = (page) => until(page, () => document.getElementById("feature-edit")?.hidden === true, null, "Edit feature closed");
/** OK's and Cancel's boxes on the screen, to the pixel. */
const buttonsAt = (page) => page.evaluate(() => ["feature-edit-ok", "feature-edit-cancel"].map((id) => { const r = document.getElementById(id).getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round); }));
const items = (page, n) => until(page, (k) => document.querySelectorAll("#timeline li[data-item]").length === k, n, `${n} timeline items`);
async function openEdit(page, tap) {
  await closePanels(page, tap);
  if (tap) {
    await page.locator('#timeline [data-item="feature-1"]').dispatchEvent("contextmenu");
  } else await page.click('#timeline [data-item="feature-1"]', { button: "right" });
  await until(page, () => document.getElementById("row-menu")?.open, null, "Box 1's menu");
  await press(page, "#row-menu-edit", tap);
  await editOpen(page);
}

let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`ok - ${name}`);
  } catch (e) {
    failed++;
    console.log(`not ok - ${name}\n  ${e.message.split("\n").join("\n  ")}`);
  }
}

async function journey(width, height, tap) {
  const page = await fresh(width, height, tap, "");
  const tag = `${width}`;
  try {
    assert.ok(Math.abs((await drawnX(page)) - 10) < 1e-3, "the cube drawn 10 wide");
    await openEdit(page, tap);
    assert.equal(await page.$eval("#feature-edit-preview", (p) => p.hidden), true, "no preview line before anything is typed");
    const opened = await buttonsAt(page);
    await page.locator("#edit-width").fill("20");
    await previewSays(page, "Preview: the body as OK makes it.");
    // The line comes in after the typing pause, as a person reaches for OK: OK and Cancel never move under the pointer.
    assert.deepEqual(await buttonsAt(page), opened, "OK and Cancel where they were before the preview line came in");
    await drawnWide(page, 20, "drawn 20 wide before OK");
    assert.equal(await page.$eval("#feature-edit", (b) => b.dataset.previewWay), "in-place");
    assert.ok(Math.abs(Number(await page.$eval("#feature-edit", (b) => b.dataset.previewVolume)) - 2000) < 1e-6, "preview 2,000 mm³");
    await items(page, 1);
    if (shots) await page.screenshot({ path: `${shots}/edit-preview-${tag}-typed.png` });
    // Not a number: no preview, the cube as it is.
    await page.locator("#edit-width").fill("abc");
    await previewSays(page, "No preview: these sizes don't make a body.");
    assert.deepEqual(await buttonsAt(page), opened, "OK and Cancel still there with the no-preview line");
    await drawnWide(page, 10, "drawn as it is again");
    // Cancel: nothing recorded, drawn as it was.
    await page.locator("#edit-width").fill("25");
    await drawnWide(page, 25, "drawn 25 wide");
    await press(page, "#feature-edit-cancel", tap);
    await editClosed(page);
    await drawnWide(page, 10, "drawn 10 wide after Cancel");
    await items(page, 1);
    near(await stl(page, tap), 1000, [[0, 10], [0, 10], [0, 10]], "Cancel kept the cube");
    // OK makes what the preview drew.
    await openEdit(page, tap);
    await page.locator("#edit-width").fill("30");
    await drawnWide(page, 30, "drawn 30 wide before OK");
    if (shots) await page.screenshot({ path: `${shots}/edit-preview-${tag}-before-ok.png` });
    await press(page, "#feature-edit-ok", tap);
    await editClosed(page);
    await rebuilt(page);
    await drawnWide(page, 30, "30 wide after OK");
    near(await stl(page, tap), 3000, [[0, 30], [0, 10], [0, 10]], "OK made the preview's body");
    if (shots) await page.screenshot({ path: `${shots}/edit-preview-${tag}-done.png` });
  } finally {
    await page.context().close();
  }
}

try {
  await check("1280 px: typing Box 1's width draws it at the new size in place before OK; not a number draws it as it is; Cancel puts it back; OK makes exactly the preview (3,000 mm³, x 0..30)", () => journey(1280, 800, false));
  await check("375 px with taps: the same", () => journey(375, 740, true));
} finally {
  await browser.close();
  server.httpServer.close();
}

if (errors.length) {
  console.log(`not ok - page errors\n  ${errors.join("\n  ")}`);
  failed++;
}
if (failed) process.exit(1);
