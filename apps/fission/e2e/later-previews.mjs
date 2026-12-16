// Browser check that an edited Chamfer or Shell whose body a later item
// changes still previews its end result (edit-preview.ts; Ben, 16 Dec 2026:
// every edit shows its end result before it is committed; until now the
// panel said "No preview"). The designs, chamfer-later.spindle and
// shell-later.spindle: Box 1, 40 × 30 × 20 at the origin, then a 2 mm Chamfer
// of its top front edge or a 2 mm Shell with its top open, then a Move of
// 60 mm along X. Worked by hand: the chamfer at 3 mm takes 40 · 3 · 3 / 2 =
// 180 mm³, so the preview is 23,820 mm³ (2 mm: 23,920); the shell at 3 mm
// leaves 24,000 − 34 · 24 · 17 = 10,128 mm³ (2 mm: 24,000 − 36 · 26 · 18 =
// 7,152). The preview is drawn see-through, the panel says why, and OK makes
// the volume the preview said. 1280 px with a mouse and 375 px with taps.
// Screenshots go to E2E_SHOTS when set. Run with `npm run e2e` (after
// `npm run build`). Port 4972.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bounds, launch } from "./browser.mjs";
import { preview } from "vite";
import { closePanels } from "./start.mjs";

const server = await preview({ preview: { port: 4972, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4972/";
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

async function fresh(width, height, tap, query, file) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: tap, isMobile: tap, acceptDownloads: true });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`${url}?test-hooks${query}#design`);
  await page.locator("#start-hint").waitFor();
  await page.setInputFiles("#open-file", { name: file.name, mimeType: "application/json", buffer: file.buffer });
  await until(page, () => document.querySelectorAll("#timeline li[data-item]").length === 3, null, "the file open", 15000);
  await rebuilt(page);
  await settle(page);
  return page;
}

const items = (page, n) => until(page, (k) => document.querySelectorAll("#timeline li[data-item]").length === k, n, `${n} timeline items`);
const ghost = (page, on) => until(page, (w) => (document.querySelector("[data-extrude-preview]")?.dataset.extrudePreview ?? "false") === w, String(on), `see-through preview ${on ? "drawn" : "gone"}`);
async function openEditOf(page, tap, item) {
  await closePanels(page, tap);
  if (tap) await page.locator(`#timeline [data-item="${item}"]`).dispatchEvent("contextmenu");
  else await page.click(`#timeline [data-item="${item}"]`, { button: "right" });
  await until(page, () => document.getElementById("row-menu")?.open, null, "the item's menu");
  await press(page, "#row-menu-edit", tap);
}
const file = (name) => ({ name, mimeType: "application/json", buffer: readFileSync(new URL(`./${name}`, import.meta.url)) });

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

async function journey(width, height, tap, tool) {
  const t = { chamfer: { file: "chamfer-later.spindle", panel: "chamfer-panel", box: "chamfer-distance", why: "chamfer-preview-why", ok: "chamfer-ok", cancel: "chamfer-cancel", start: 23920, want: 23820, words: "Items after this Chamfer change its body" }, shell: { file: "shell-later.spindle", panel: "shell-panel", box: "shell-thickness", why: "shell-preview-why", ok: "shell-ok", cancel: "shell-cancel", start: 7152, want: 10128, words: "Items after this Shell change its body" } }[tool];
  const page = await fresh(width, height, tap, `&${tool}`, file(t.file));
  try {
    near(await stl(page, tap), t.start, [[60, 100], [0, 30], [0, 20]], "as opened");
    await openEditOf(page, tap, "feature-2");
    await until(page, (id) => document.getElementById(id)?.hidden === false, t.panel, "the panel open");
    await page.locator(`#${t.box}`).fill("3");
    await until(page, ([id, w]) => { const p = document.getElementById(id); return p !== null && !p.hidden && p.textContent.startsWith(w); }, [t.why, t.words], "the panel says why it is see-through");
    await ghost(page, true);
    await until(page, ([id, v]) => Math.abs(Number(document.getElementById(id)?.dataset.previewVolume) - v) < 0.01, [t.panel, t.want], `previewed ${t.want} mm³`);
    if (shots) await page.screenshot({ path: `${shots}/later-${tool}-${width}.png` });
    // A size that doesn't read: no see-through preview.
    await page.locator(`#${t.box}`).fill("x");
    await ghost(page, false);
    await page.locator(`#${t.box}`).fill("3");
    await ghost(page, true);
    // Cancel puts it away, nothing recorded.
    await press(page, `#${t.cancel}`, tap);
    await ghost(page, false);
    await items(page, 3);
    // OK makes what the preview said.
    await openEditOf(page, tap, "feature-2");
    await page.locator(`#${t.box}`).fill("3");
    await ghost(page, true);
    await press(page, `#${t.ok}`, tap);
    await until(page, (id) => document.getElementById(id)?.hidden === true, t.panel, "the panel closed");
    await rebuilt(page);
    await ghost(page, false);
    near(await stl(page, tap), t.want, [[60, 100], [0, 30], [0, 20]], "OK made the previewed volume");
  } finally {
    await page.context().close();
  }
}

try {
  for (const tool of ["chamfer", "shell"]) {
    await check(`1280 px: an edited ${tool} with a later Move previews see-through, says why, and OK makes the volume it previewed`, () => journey(1280, 800, false, tool));
    await check(`375 px with taps: the same for ${tool}`, () => journey(375, 740, true, tool));
  }
} finally {
  await browser.close();
  server.httpServer.close();
}

if (errors.length) {
  console.log(`not ok - page errors\n  ${errors.join("\n  ")}`);
  failed++;
}
if (failed) process.exit(1);
