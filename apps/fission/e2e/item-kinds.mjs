// Browser check of the lists that go by an item's kind (bug-reports #69),
// at 1280 px with a mouse and 375 px with taps, with no switch in the
// address, on opened files (made with workspaces/design/test/item-kinds-lib.ts):
// - item-kinds-shell.spindle: a 40 × 30 × 20 block with a 10 × 10 hole,
//   hollowed with 2 mm walls and both ends open, is two tubes: Body 1 and
//   Body 3 in the Bodies list, both in the STL (7,200 mm³) and both in
//   SliceLab;
// - item-kinds-chamfer.spindle: a boss drawn on a chamfer's sloping face, then
//   a Move 50 mm up: the Move dragged in front of the boss's sketch is
//   refused in words and nothing moves;
// - item-kinds-pattern.spindle: Create sketch, then a click on a Pattern's
//   copy, says why it can't go there (in the Create sketch panel: on a
//   phone, in the Properties sheet, as a curved face's refusal is); the same click on the block it copies
//   starts the sketch.
// Screenshots go to E2E_SHOTS when set. Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { launch } from "./browser.mjs";
import { preview } from "vite";
import { closePanels, openPanel } from "./start.mjs";
import { openSlice } from "./slice-page-lib.mjs";

const server = await preview({ preview: { port: 4989, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4989/";
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;

const until = (page, fn, arg, what, timeout = 10000) => page.waitForFunction(fn, arg, { timeout }).catch(async () => assert.fail(`${what}: timed out`));
const press = (page, sel, tap) => (tap ? page.tap(sel) : page.click(sel));
const camera = (page) => page.evaluate(() => window.fissionTest.camera());
const canvasBox = (page) => page.locator("#viewport").boundingBox();
const nextFrame = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
async function rebuilt(page) {
  await until(page, () => document.querySelector("#viewport")?.dataset.rebuilding === "false", null, "the rebuild landed", 15000);
  await nextFrame(page);
}

const sub = (a, b) => a.map((x, i) => x - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => a.map((x) => x / Math.sqrt(dot(a, a)));
const T = Math.tan(Math.PI / 8);
function toScreen(cam, box, p) {
  const forward = unit(sub(cam.target, cam.position));
  const right = unit(cross(forward, cam.up));
  const up = cross(right, forward);
  const v = sub(p, cam.position);
  const aspect = box.width / box.height;
  const nx = dot(v, right) / (dot(v, forward) * T * aspect);
  const ny = dot(v, up) / (dot(v, forward) * T);
  return { x: box.x + ((nx + 1) / 2) * box.width, y: box.y + ((1 - ny) / 2) * box.height };
}
/** Clicks (or taps) the world point `p` as the camera sees it now; fails if something is over the canvas there. */
async function at(page, p, tap = false) {
  await closePanels(page, tap);
  const s = toScreen(await camera(page), await canvasBox(page), p);
  const on = await page.evaluate(([x, y]) => (document.elementFromPoint(x, y)?.closest("#viewport canvas") ? "canvas" : document.elementFromPoint(x, y)?.id || "other"), [s.x, s.y]);
  if (on !== "canvas") throw new Error(`[${p}] is under ${on} on screen, not the canvas`);
  if (tap) await page.touchscreen.tap(s.x, s.y);
  else await page.mouse.click(s.x, s.y);
}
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

/** The toolbar's STL: its enclosed volume (mm³, the sum over triangles of the signed tetrahedra to the origin). */
async function stl(page, tap) {
  await closePanels(page, tap);
  const [dl] = await Promise.all([page.waitForEvent("download"), press(page, "#toolbar [data-op=export_stl]", tap)]);
  const bytes = readFileSync(await dl.path());
  let volume = 0;
  for (let t = 0; t < bytes.readUInt32LE(80); t++) {
    const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((i) => bytes.readFloatLE(84 + 50 * t + 12 + 12 * k + 4 * i)));
    volume += dot(a, cross(b, c)) / 6;
  }
  return volume;
}
async function open(file, width, tap) {
  const context = await browser.newContext({ viewport: { width, height: tap ? 667 : 800 }, hasTouch: tap, isMobile: tap, acceptDownloads: true });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`${url}?test-hooks#design`);
  await page.locator("#start-hint").waitFor();
  const buffer = readFileSync(new URL(file, import.meta.url));
  const n = JSON.parse(buffer).workspaces.design.timeline.features.length;
  await page.setInputFiles("#open-file", { name: file, mimeType: "application/json", buffer });
  await until(page, (k) => document.querySelectorAll("#timeline li[data-item]").length === k, n, "the file open", 15000);
  await rebuilt(page);
  await settle(page);
  return page;
}
const shot = async (page, name) => shots && (await page.screenshot({ path: `${shots}/${name}.png` }));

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

try {
  for (const [width, tap] of [[1280, false], [375, true]]) {
    await check(`${width} px: a Shell that leaves two tubes lists both, exports both and hands both to SliceLab`, async () => {
      const page = await open("item-kinds-shell.spindle", width, tap);
      try {
        await openPanel(page, "browser");
        const rows = await page.$$eval("#browser [data-node^=body-]", (r) => r.map((x) => x.textContent.trim()));
        assert.deepEqual(rows, ["Body 1", "Body 3"]);
        await shot(page, `kinds-shell-rows-${width}`);
        // The outer tube (40 · 30 − 36 · 26) · 20 = 5,280 and the one round the hole (14 · 14 − 10 · 10) · 20 = 1,920.
        const volume = await stl(page, tap);
        assert.ok(Math.abs(volume - 7200) <= 0.05, `STL ${volume} mm³, want 7,200`);
        await openSlice(page, tap);
        await until(page, () => document.querySelectorAll(".slice-page-bodies li").length > 0, null, "SliceLab lists the bodies", 30000);
        assert.deepEqual(await page.$$eval(".slice-page-bodies li", (n) => n.map((x) => x.textContent)), ["Body 1", "Body 3"]);
        await shot(page, `kinds-shell-slice-${width}`);
      } finally {
        await page.context().close();
      }
    });

    await check(`${width} px: a Move dragged in front of the sketch on a chamfer's face is refused in words, and nothing moves`, async () => {
      // Dragged with the mouse at both widths (timeline.mjs drags with a finger), so the page takes no touch.
      const page = await open("item-kinds-chamfer.spindle", width, false);
      try {
        await closePanels(page, false);
        const order = () => page.$$eval("#timeline li[data-item]", (l) => l.map((x) => x.dataset.item));
        const box = () => page.$eval("#viewport", (v) => v.dataset.drawnBox);
        const [was, drawn] = [await order(), await box()];
        const [move, sketch] = [was.at(-1), was[2]];
        await page.locator(`#timeline [data-item="${move}"]`).scrollIntoViewIfNeeded(); // the phone's bar holds four items at once
        const from = await page.locator(`#timeline [data-item="${move}"]`).boundingBox();
        const to = await page.locator(`#timeline [data-item="${sketch}"]`).boundingBox();
        await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
        await page.mouse.down();
        await page.mouse.move(to.x + 2, to.y + to.height / 2, { steps: 12 });
        await shot(page, `kinds-chamfer-drag-${width}`);
        await page.mouse.up();
        await until(page, () => [...document.querySelectorAll("body *")].some((e) => e.children.length === 0 && e.offsetParent !== null && /^Move \d+ can't go before Sketch 1: Sketch 1 is drawn on Box 1 as it is before Move \d+$/.test(e.textContent.trim())), null, "the refusal in words");
        await shot(page, `kinds-chamfer-refused-${width}`);
        assert.deepEqual(await order(), was);
        assert.equal(await box(), drawn, "nothing moved");
      } finally {
        await page.context().close();
      }
    });

    await check(`${width} px: Create sketch on a Pattern's copy says why it can't; on the block it copies it starts the sketch`, async () => {
      const page = await open("item-kinds-pattern.spindle", width, tap);
      try {
        await closePanels(page, tap);
        await press(page, "#create-sketch", tap);
        await until(page, () => document.querySelector("#sketch-plane-XY") !== null, null, "Create sketch asks where");
        await settle(page);
        // The tops' middles: the copy is 60 mm along X from the block at 0..40.
        await at(page, [80, 15, 20], tap);
        await until(page, () => [...document.querySelectorAll("body *")].some((e) => e.children.length === 0 && e.textContent.trim().startsWith("This face is on a Pattern's copy, and the copies share their names")), null, "the reason in words");
        await shot(page, `kinds-pattern-refused-${width}`);
        await at(page, [20, 0, 8], tap); // the front, low down: clear of the plane buttons and the reason over a phone's view
        await until(page, () => document.querySelectorAll('#timeline li[data-icon="sketch"]').length === 1, null, "the sketch on the block");
      } finally {
        await page.context().close();
      }
    });
  }
  await check("no page errors", async () => assert.deepEqual(errors, []));
} finally {
  await browser.close();
  await server.close();
}
process.exitCode = failed ? 1 : 0;
