// Browser check of live while typing (Ben's live-preview rule, 16 Dec 2026; @fission/ui live-typing.ts), in a real
// Chromium at 1280 px (mouse, keyboard) and 375 px (touch, taps):
// - LaserLab: a picked part's X typed key by key moves it on the bed before Enter (its outline's path follows), the box
//   keeps what is typed, and one Undo after Enter takes the whole typing back; the bed's width typed resizes the bed as typed.
// - ImageLab: mm per pixel typed resizes the image (the viewport's size line) before Enter.
// - TestLab: Load 1's amount typed grows its arrow in the view (the picture changes) and its words before Enter,
//   nothing stored (the project's own amount) until Enter, which stores it as one step (T4: arrow length by amount).
// Screenshots: E2E_SHOTS=<dir> saves live-laser-{1280,375}.png, live-image-{1280,375}.png, live-testlab-{before,typed}-{1280,375}.png.
import assert from "node:assert/strict";
import { crc32, deflateSync } from "node:zlib";
import { preview } from "vite";
import { launch, listenErrors } from "./browser.mjs";
import { clickPlane, TOP } from "./sketch-screen.mjs";
import { gridSnapOn, openPanel, pickPlane, startWithBox, switchTo } from "./start.mjs";
import { stepsFollow } from "./testlab-step.mjs";

const PORT = 4659;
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
const until = (page, fn, arg, what, timeout = 15000) => page.waitForFunction(fn, arg, { timeout }).catch(() => assert.fail(`${what}: timed out`));

async function newPage(query, width) {
  const phone = width < 640;
  const context = await browser.newContext({ viewport: { width, height: phone ? 760 : 800 }, ...(phone && { hasTouch: true, isMobile: true }) });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  listenErrors(page, errors);
  await page.goto(`${url}${query}#design`);
  return { context, page, tap: phone };
}

/** Types `text` into the box at `sel` a key at a time, `gap` ms apart (a person typing), never pressing Enter. */
async function keys(page, sel, text, tap, gap = 60) {
  if (tap) await page.tap(sel);
  else await page.click(sel);
  await page.fill(sel, ""); // an emptied box is a refused number while typing: said, nothing changed
  for (const k of text) {
    await page.keyboard.type(k);
    await page.waitForTimeout(gap);
  }
}

/** Load 1's amount as the project holds it (stored, not previewed). */
const storedAmount = (page) => page.evaluate(() => JSON.parse(window.fissionTest.projectText()).workspaces.simulate.studies[0].loads[0].amount);

async function laser(width) {
  const { context, page, tap } = await newPage("?laser", width);
  try {
    // Sketch 1: a 40 × 30 rectangle on XY, the laser's one part.
    await startWithBox(page, tap);
    await page.click("#create-sketch");
    await pickPlane(page, "XY", false);
    await until(page, () => document.querySelector("#viewport").dataset.sketching === "true", null, "sketching");
    await gridSnapOn(page);
    await page.click("#sketch-tool-rectangle");
    for (const p of [[0, 0], [40, 30]]) await clickPlane(page, p, TOP);
    await until(page, () => document.querySelector("#sketch-status")?.textContent === "4 lines, a closed outline.", null, "a closed rectangle");
    await page.click("#finish-sketch");
    await until(page, () => document.querySelector("#viewport").dataset.sketching !== "true", null, "the sketch finished");
    await page.evaluate(() => (location.hash = "#laser"));
    await until(page, () => document.querySelector(".laser-page-words")?.textContent?.startsWith("1 part on the bed."), null, "the laser bed");
    const part = ".laser-flat path.laser-flat-part[data-part]";
    if (tap) await page.tap(part);
    else await page.click(part);
    await openPanel(page, "properties", tap);
    await until(page, () => !document.querySelector(".laser-page-part")?.hidden, null, "the part's boxes");
    const pathBefore = await page.getAttribute(part, "d");
    // X typed 1, 2, 0: before Enter the part is at x = 120 on the bed (its path starts at M120).
    await keys(page, ".laser-page input[name=x]", "120", tap);
    await until(page, (s) => document.querySelector(s)?.getAttribute("d")?.startsWith("M120 "), part, "the part moved to x = 120 before Enter");
    assert.notEqual(await page.getAttribute(part, "d"), pathBefore);
    assert.equal(await page.inputValue(".laser-page input[name=x]"), "120", "the box keeps what is typed");
    if (shots) await page.screenshot({ path: `${shots}/live-laser-${width}.png` });
    await page.keyboard.press("Enter");
    await page.waitForTimeout(300);
    // One Undo takes the whole typing back: the part in the rows again, as before the first key.
    if (tap) await page.tap("#undo");
    else await page.click("#undo");
    await until(page, ([s, d]) => document.querySelector(s)?.getAttribute("d") === d, [part, pathBefore], "one Undo puts the part back where it was before the typing");
    // The bed: 400 mm wide typed as 1, 5, 0: drawn 150 mm wide before Enter.
    await keys(page, ".laser-page input[name=width]", "150", tap);
    await until(page, () => document.querySelector(".laser-flat rect.laser-flat-bed")?.getAttribute("width") === "150", null, "the bed drawn 150 mm wide before Enter");
  } finally {
    await context.close();
  }
}

/** A 200 × 100 PNG at 254 DPI (10,000 px a metre), one colour. */
function plate() {
  const be32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const chunk = (type, data) => {
    const body = Buffer.from([...Buffer.from(type, "ascii"), ...data]);
    return Buffer.from([...be32(data.length), ...body, ...be32(crc32(body))]);
  };
  const rows = [];
  for (let y = 0; y < 100; y++) {
    rows.push(0);
    for (let x = 0; x < 200; x++) rows.push(200, 60, 60, 255);
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", [...be32(200), ...be32(100), 8, 6, 0, 0, 0]), chunk("pHYs", [...be32(10000), ...be32(10000), 1]), chunk("IDAT", [...deflateSync(Buffer.from(rows))]), chunk("IEND", [])]);
}

async function image(width) {
  const { context, page, tap } = await newPage("", width);
  try {
    await switchTo(page, "image", tap);
    await page.setInputFiles("#image-file", { name: "plate.png", mimeType: "image/png", buffer: plate() });
    await until(page, () => document.querySelector("#image-mm")?.textContent === "20 × 10 mm", null, "the plate open at 20 × 10 mm");
    await openPanel(page, "properties", tap);
    // mm per pixel 0.1 → typed 0.25: 50 × 25 mm before Enter, the viewport's own size line too.
    await keys(page, "#image-mmpp", "0.25", tap);
    await until(page, () => document.querySelector("#image-mm")?.textContent === "50 × 25 mm", null, "50 × 25 mm before Enter");
    await until(page, () => document.querySelector("#viewport")?.dataset.image === "200 x 100 px, 50 x 25 mm", null, "the image drawn at 50 × 25 mm before Enter");
    assert.equal(await page.inputValue("#image-mmpp"), "0.25");
    if (shots) await page.screenshot({ path: `${shots}/live-image-${width}.png` });
  } finally {
    await context.close();
  }
}

async function testlab(width) {
  const { context, page, tap } = await newPage("?testlab&test-hooks", width);
  stepsFollow(page);
  try {
    await startWithBox(page, tap);
    await page.evaluate(() => (location.hash = "#simulate"));
    await until(page, () => document.querySelector("section[aria-label='TestLab study'] h2")?.textContent === "Study 1: static stress", null, "Study 1 set up");
    await openPanel(page, "properties", tap);
    if (tap) await page.tap("[data-testlab=add-load]");
    else await page.click("[data-testlab=add-load]");
    // The top face: the box is 40 × 30 × 20, its top's middle (20, 15, 20); a tap there by the view's own pick.
    await page.waitForTimeout(400);
    {
      const box = await page.locator("#viewport canvas").boundingBox();
      const cam = await page.evaluate(() => window.fissionTest.camera());
      const sub = (a, b) => a.map((x, i) => x - b[i]);
      const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      const unit = (a) => a.map((x) => x / Math.sqrt(dot(a, a)));
      const cover = await page.evaluate(() => Number(document.querySelector("#viewport").dataset.viewCover ?? 0));
      const shown = box.height - cover;
      const f = unit(sub(cam.target, cam.position));
      const r = unit(cross(f, cam.up));
      const u = cross(r, f);
      const v = sub([20, 15, 20], cam.position);
      const T = Math.tan(Math.PI / 8);
      const x = box.x + ((dot(v, r) / (dot(v, f) * T * (box.width / shown)) + 1) / 2) * box.width;
      const y = box.y + ((1 - dot(v, u) / (dot(v, f) * T)) / 2) * shown;
      if (tap) await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
    }
    await until(page, () => document.querySelector(".testlab-page-load li")?.textContent?.startsWith("Top face"), null, "the top pushed");
    await openPanel(page, "properties", tap);
    if (await page.isVisible("[data-testlab=pick-load][aria-pressed=true]")) {
      if (tap) await page.tap("[data-testlab=pick-load]");
      else await page.click("[data-testlab=pick-load]");
    }
    await page.waitForTimeout(400);
    const canvas = page.locator("#viewport canvas");
    const before = await canvas.screenshot();
    if (shots) await page.screenshot({ path: `${shots}/live-testlab-before-${width}.png` });
    const words = () => page.textContent(".testlab-page-load .testlab-page-words");
    assert.match(await words(), /^10 N/);
    // 10 N typed as 2, 0, 0, 0: 2,000 N, its arrow longer (0.125 → 0.3 of the part), before Enter.
    await keys(page, ".testlab-page input[name=amount]", "2000", tap);
    await until(page, () => /^2,000 N/.test(document.querySelector(".testlab-page-load .testlab-page-words")?.textContent ?? ""), null, "the load's words say 2,000 N before Enter");
    await page.waitForTimeout(300);
    const typed = await canvas.screenshot();
    assert.notDeepEqual(typed, before, "the view changed while typing: the arrow grew");
    assert.equal(await storedAmount(page), 10, "nothing stored while typing");
    if (shots) await page.screenshot({ path: `${shots}/live-testlab-typed-${width}.png` });
    await page.keyboard.press("Enter");
    await until(page, () => /^2,000 N/.test(document.querySelector(".testlab-page-load .testlab-page-words")?.textContent ?? ""), null, "2,000 N stored");
    await page.waitForTimeout(300);
    assert.equal(await storedAmount(page), 2000, "Enter stored it");
  } finally {
    await context.close();
  }
}

for (const width of [1280, 375]) {
  await check(`LaserLab at ${width} px: X and the bed's width follow typing before Enter, one undo step`, () => laser(width));
  await check(`ImageLab at ${width} px: mm per pixel follows typing before Enter`, () => image(width));
  await check(`TestLab at ${width} px: a load's amount grows its arrow as typed, stored on Enter only`, () => testlab(width));
}
await check("no page errors", async () => assert.deepEqual(errors, []));

await browser.close();
await server.close();
if (failed) {
  console.log(`${failed} check(s) failed`);
  process.exit(1);
}
