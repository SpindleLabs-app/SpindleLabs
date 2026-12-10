// Browser check of colours carried to new bodies (step 66b3): colour-copies.spindle is a red bar (100 × 20 × 10, x 0..100)
// cut through by a blue slot tool (x 30..40) in Combine 1, saved before the Combine was built, so its far end (x 40..100)
// is a piece the app numbers when it first builds it. Opened, that piece must show the bar's red, not grey and not the
// tool's blue: 12 faces coloured (the near end and the piece, 6 each; the tool is used up). The piece picked by a click
// or tap on its top and duplicated (Modify ▾ > Duplicate, the copy slid 40 along Y by the Move that opens) gives a red
// copy: 18 faces. Undo takes the copy off (12), and greyed in Properties the piece shows grey and stays so. Pixels are
// read from the canvas at each body's top middle: red is r well above b. At 1280 × 800 with the mouse and 375 × 667 with
// taps. Screenshots go to E2E_SHOTS when set. Run with `npm run e2e`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { launch } from "./browser.mjs";
import { decodePng } from "./png.mjs";
import { preview } from "vite";
import { pinProperties } from "./properties.mjs";
import { closePanels, openPanel, sheetsClearFor } from "./start.mjs";

const server = await preview({ preview: { port: 4272, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4272/?test-hooks#design";
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;
const project = readFileSync(new URL("./colour-copies.spindle", import.meta.url));

const until = (page, fn, arg, what, timeout = 15000) => page.waitForFunction(fn, arg, { timeout }).catch(() => assert.fail(`${what}: timed out`));
const rebuilt = (page) => until(page, () => document.getElementById("viewport")?.dataset.rebuilding === "false", null, "the rebuild");
const nextFrame = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const sub = (a, b) => a.map((x, i) => x - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => a.map((x) => x / Math.sqrt(dot(a, a)));
const T = Math.tan(Math.PI / 8);
/** Model point `p` on the page, by the view's camera now. */
async function onPage(page, p) {
  const cam = await page.evaluate(() => window.fissionTest.camera());
  const box = await page.locator("#viewport canvas").boundingBox();
  const forward = unit(sub(cam.target, cam.position));
  const right = unit(cross(forward, cam.up));
  const up = cross(right, forward);
  const v = sub(p, cam.position);
  const nx = dot(v, right) / (dot(v, forward) * T * (box.width / box.height));
  const ny = dot(v, up) / (dot(v, forward) * T);
  return { box, x: box.x + ((nx + 1) / 2) * box.width, y: box.y + ((1 - ny) / 2) * box.height };
}
/** The canvas pixel over model point `p`, [r, g, b]: the canvas keeps its drawing buffer. */
async function pixelAt(page, p) {
  await nextFrame(page);
  const s = await onPage(page, p);
  const u = await page.evaluate(() => document.querySelector("#viewport canvas").toDataURL("image/png"));
  const img = decodePng(Buffer.from(u.slice(u.indexOf(",") + 1), "base64"));
  const i = 4 * (Math.round(s.y - s.box.y) * img.width + Math.round(s.x - s.box.x));
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
}
// Red #d7263d lit: red far above blue. The grey #9aa7b8 has blue above red, the tool's blue #2f6fdb too.
const isRed = ([r, g, b]) => r - b > 60 && r > g;
const isGrey = ([r, , b]) => b > r;
const facesColoured = (page) => page.evaluate(() => document.querySelector("#viewport [data-face-colours], #viewport[data-face-colours]")?.dataset.faceColours ?? null);
const facesSay = (page, n, what) => until(page, (w) => (document.querySelector("#viewport [data-face-colours], #viewport[data-face-colours]")?.dataset.faceColours ?? null) === w, n, what);

// The near end's top middle, the piece's, and (slid 40 along Y) its copy's.
const NEAR = [15, 10, 10];
const FAR = [70, 10, 10];
const COPY = [70, 50, 10];

async function open(width, height, tap) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: tap, isMobile: tap });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(url);
  await page.locator("#start-hint").waitFor();
  await page.setInputFiles("#open-file", { name: "colour-copies.spindle", mimeType: "application/json", buffer: project });
  await until(page, () => document.querySelectorAll("#timeline li[data-item]").length === 4, null, "the file open");
  await rebuilt(page);
  await sheetsClearFor(page);
  return { page, context };
}

let failed = 0;
try {
  for (const [width, height, tap] of [[1280, 800, false], [375, 667, true]]) {
    const at = `${width} px${tap ? ", taps" : ""}`;
    const { page, context } = await open(width, height, tap);
    const press = (sel) => (tap ? page.tap(sel) : page.click(sel));
    try {
      await closePanels(page, tap);
      // The piece numbered and coloured as the file is first built: both ends red, 12 faces.
      await facesSay(page, "12", `${at}: the near end and the piece coloured`);
      for (const [p, what] of [[NEAR, "near end"], [FAR, "piece"]]) {
        const px = await pixelAt(page, p);
        assert.ok(isRed(px), `${at}: the ${what} is the bar's red: ${px}`);
      }
      if (shots) await page.screenshot({ path: `${shots}/copies-piece-${width}.png` });
      // The piece picked and duplicated; the copy slid 40 along Y.
      const s = await onPage(page, FAR);
      if (tap) await page.touchscreen.tap(s.x, s.y);
      else await page.mouse.click(s.x, s.y);
      // A face of the piece picked (its top, named from the bar's top): Duplicate copies the body it is on.
      await until(page, () => (document.body.dataset.selection ?? "").startsWith("face:"), null, `${at}: the piece's top picked`);
      await press("#modify-menu");
      await until(page, () => !document.getElementById("modify-menu-menu").hidden, null, "Modify ▾ opens");
      await press("#modify-menu-duplicate");
      await until(page, () => document.getElementById("move-panel")?.hidden === false, null, `${at}: the Move panel open on the copy`);
      assert.equal(await page.getAttribute('#timeline [data-item="feature-5"]', "title"), "5. Copy 1\nCopy of a piece of Combine 1", `${at}: the piece copied`);
      await page.fill("#move-y", "40");
      await press("#move-ok");
      await until(page, () => document.getElementById("move-panel")?.hidden === true, null, "the Move panel closed");
      await rebuilt(page);
      await closePanels(page, tap);
      await facesSay(page, "18", `${at}: the copy coloured too`);
      const copy = await pixelAt(page, COPY);
      assert.ok(isRed(copy), `${at}: the copy is red: ${copy}`);
      if (shots) await page.screenshot({ path: `${shots}/copies-duplicate-${width}.png` });
      // Undo the Move and the Duplicate: 12 again.
      await press("#undo");
      await rebuilt(page);
      await press("#undo");
      await rebuilt(page);
      await facesSay(page, "12", `${at}: undone, the copy's colour goes with it`);
      // The piece greyed in Properties: grey, and only the near end's 6 faces stay coloured.
      await page.evaluate(() => document.querySelector("#viewport canvas")?.focus());
      const again = await onPage(page, FAR);
      if (tap) await page.touchscreen.tap(again.x, again.y);
      else await page.mouse.click(again.x, again.y);
      await until(page, () => (document.body.dataset.selection ?? "").startsWith("face:"), null, `${at}: the piece's top picked again`);
      await pinProperties(page);
      await openPanel(page, "properties", tap);
      await page.locator("#body-colour").scrollIntoViewIfNeeded();
      assert.equal(await page.textContent("#body-colour-words"), "Red", `${at}: Properties says the piece is Red`);
      await press('#body-colour .colour-swatch[title="Grey (no colour)"]');
      await until(page, () => document.querySelector("#body-colour-words")?.textContent === "Grey", null, `${at}: the row says Grey`);
      await facesSay(page, "6", `${at}: the piece greyed`);
      await closePanels(page, tap);
      const grey = await pixelAt(page, FAR);
      assert.ok(isGrey(grey), `${at}: the piece is grey: ${grey}`);
      assert.equal(await facesColoured(page), "6", `${at}: and it stays grey`);
      console.log(`ok - ${at}`);
    } catch (e) {
      failed++;
      console.log(`not ok - ${at}\n  ${e.message.split("\n").join("\n  ")}`);
      if (shots) await page.screenshot({ path: `${shots}/copies-failed-${width}.png` });
    } finally {
      await context.close();
    }
  }
  assert.deepEqual(errors, [], "no page errors");
  assert.equal(failed, 0, `${failed} failed`);
  console.log("body-colour-copies: ok");
} finally {
  await browser.close();
  await server.close();
}
