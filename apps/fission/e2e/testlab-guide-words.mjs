// Browser check of TestLab's guide on a part drawn as a sketch, behind ?testlab&laser, in a real Chromium on the real kernel.
// The part, seen from the front: a wall leg 5 wide and 60 high with a shelf 60 long at its top, 5 thick; 30 deep. So two
// faces look down (z 0 the outer, z 55) and two right (x 60 the outer, x 5), one each of the rest.
// - the faces are called by the way they face, numbered from the outside in, never by a sketch's line; the held step says
//   the whole face is held;
// - Ctrl+Z in the guide, and the Undo button, close just the guide: the design keeps its last step (bug-reports #65, L7-6);
// - a load and a laser bed width typed, then Ctrl+S with the cursor still in the box: the file has the number typed (L7-4);
// - at 375 px the guide's panel fits.
// Screenshots: E2E_SHOTS=<dir> saves testlab-guide-words-{1280,375}.png.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { preview } from "vite";
import { addSketch, drawLine, extrudeSketch } from "@fission/design";
import { launch, listenErrors } from "./browser.mjs";

const PORT = 4996;
const shots = process.env.E2E_SHOTS;
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: "error" });
const browser = await launch();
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
const until = (page, fn, arg, what) => page.waitForFunction(fn, arg, { timeout: 20000 }).catch(() => assert.fail(`${what}: timed out`));

function bracket() {
  const outline = [[0, 0], [5, 0], [5, 55], [60, 55], [60, 60], [0, 60]];
  let { doc, id } = addSketch({ version: 31, nextId: 1, profiles: [], sketches: [], timeline: { features: [] } }, "XZ");
  const end = (curve, which) => doc.sketches[0].curves.find((c) => c.id === curve)[which];
  const ids = [];
  outline.forEach((p, i) => {
    const r = drawLine(doc, id, i === 0 ? p : end(ids[i - 1], "end"), i === outline.length - 1 ? end(ids[0], "start") : outline[i + 1]);
    doc = r.doc;
    ids.push(r.id);
  });
  return extrudeSketch(doc, id, 30).doc;
}
const FILE = Buffer.from(JSON.stringify({ formatVersion: 2, links: [], materials: [], name: "Bracket", units: { length: "mm" }, workspaces: { design: bracket() } }));
const go = (page, id) => page.evaluate((h) => (location.hash = h), `#${id}`);

async function opened(width = 1280) {
  const phone = width < 640;
  const context = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: phone, isMobile: phone, deviceScaleFactor: shots ? 2 : 1 });
  const page = await context.newPage();
  // No save picker: Save hands over a download, which the check reads.
  await page.addInitScript(() => {
    indexedDB.deleteDatabase("fission");
    delete window.showSaveFilePicker;
  });
  listenErrors(page, errors);
  await page.goto(`http://localhost:${PORT}/?testlab&laser&test-hooks#design`);
  await page.locator("#start-hint").waitFor();
  await page.setInputFiles("#open-file", { name: "bracket.spindlelabs.json", mimeType: "application/json", buffer: FILE });
  // 5 × 55 × 30 + 60 × 5 × 30 = 8,250 + 9,000 = 17,250 mm³.
  await until(page, () => /^17,250/.test(document.querySelector("#volume")?.textContent ?? ""), null, "the bracket, 17,250 mm³");
  return { context, page };
}
const step = (page, n) => until(page, (s) => document.querySelector(".testlab-situations-guide")?.dataset.step === s, String(n), `step ${n}`);
const next = (page) => page.click("[data-testlab=guide-next]");
async function startGuide(page) {
  await go(page, "simulate");
  await page.locator("[data-testlab=situation-shelf-bracket]").click();
  await step(page, 1);
  await page.selectOption("select[name=guide-material]", "pla");
  await next(page);
  await step(page, 2);
}
/** The faces offered by the open list. */
async function choices(page) {
  await page.locator(".testlab-face-list summary").click();
  await until(page, () => document.querySelector(".testlab-face-list")?.open === true, null, "the list open");
  return page.locator(".testlab-face-list-pick").allTextContents();
}
/** Presses Ctrl+S and reads the project in the file it saves. */
async function savedBy(page) {
  const [download] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+s")]);
  const bytes = await readFile(await download.path());
  return { bytes, name: download.suggestedFilename() };
}

try {
  await check("the guide calls faces by the way they face, says the whole face is held, and Undo closes just the guide", async () => {
    const { context, page } = await opened();
    await startGuide(page);
    const faces = await choices(page);
    assert.deepEqual([...faces].sort(), ["Back face", "Bottom face 1", "Bottom face 2", "Front face", "Left face", "Right face 1", "Right face 2", "Top face"]);
    assert.match(await page.locator(".testlab-situations-guide").textContent(), /holds the whole face still, not just where screws or glue are/);
    await page.locator(".testlab-face-list-pick", { hasText: "Left face" }).click();
    await until(page, () => document.querySelector(".testlab-situations-guide .testlab-page-faces li span")?.textContent === "Left face", null, "the wall side held");
    if (shots) await page.screenshot({ path: `${shots}/testlab-guide-words-1280.png` });
    const project = await page.locator("#undo").getAttribute("data-project-step");
    assert.match(await page.locator("#undo").getAttribute("title"), /cancel Shelf bracket on a wall/);
    await page.keyboard.press("Control+z");
    await until(page, () => document.querySelector(".testlab-situations-guide") === null && document.querySelector("[data-testlab=situation-shelf-bracket]") !== null, null, "the guide closed, the choices back");
    assert.equal(await page.locator("#undo").getAttribute("data-project-step"), project, "no step of the design taken back");
    await page.locator("[data-testlab=situation-hook]").click();
    await step(page, 1);
    await page.click("#undo");
    await until(page, () => document.querySelector(".testlab-situations-guide") === null, null, "closed by the button too");
    assert.equal(await page.locator("#undo").getAttribute("data-project-step"), project);
    await go(page, "design");
    await until(page, () => /^17,250/.test(document.querySelector("#volume")?.textContent ?? ""), null, "the bracket still there");
    await context.close();
  });

  await check("Save takes the number still being typed, in TestLab and LaserLab", async () => {
    const { context, page } = await opened();
    const reopened = async ({ bytes, name }) => {
      const other = await browser.newPage();
      await other.addInitScript(() => indexedDB.deleteDatabase("fission"));
      await other.goto(`http://localhost:${PORT}/?testlab&laser&test-hooks#design`);
      await other.locator("#start-hint").waitFor();
      await other.setInputFiles("#open-file", { name, mimeType: "application/octet-stream", buffer: bytes });
      await until(other, () => /^17,250/.test(document.querySelector("#volume")?.textContent ?? ""), null, "the file opens");
      return other;
    };
    await go(page, "simulate");
    await page.locator("[data-testlab=situation-skip]").click();
    await page.locator("[data-testlab=add-load]").click();
    const amount = page.locator("#properties input[name=amount]");
    await amount.click();
    await amount.fill("");
    await page.keyboard.type("37");
    const one = await reopened(await savedBy(page));
    await go(one, "simulate");
    await one.locator("#properties input[name=amount]").waitFor();
    assert.equal(await one.locator("#properties input[name=amount]").inputValue(), "37");
    await one.close();
    await go(page, "laser");
    const width = page.locator("#properties input[name=width]");
    await width.click();
    await width.fill("");
    await page.keyboard.type("777");
    const two = await reopened(await savedBy(page));
    await go(two, "laser");
    await two.locator("#properties input[name=width]").waitFor();
    assert.equal(await two.locator("#properties input[name=width]").inputValue(), "777");
    await two.close();
    await context.close();
  });

  await check("at 375 px the guide's held step fits the screen", async () => {
    const { context, page } = await opened(375);
    await startGuide(page);
    const wide = await page.evaluate(() => {
      const g = document.querySelector(".testlab-situations-guide").getBoundingClientRect();
      return { left: g.left, right: g.right, page: document.documentElement.scrollWidth };
    });
    assert.ok(wide.left >= 0 && wide.right <= 375 && wide.page <= 375, JSON.stringify(wide));
    if (shots) await page.screenshot({ path: `${shots}/testlab-guide-words-375.png` });
    await context.close();
  });
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
if (failed > 0) process.exit(1);
