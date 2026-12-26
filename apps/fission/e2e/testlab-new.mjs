// Browser check of File > New with a test and a laser layout set up (bug-reports #65, L7-2), behind ?testlab&laser, in a
// real Chromium on the real kernel. The old design's test stayed, and as a new design's items get the same ids, a new box
// had the old holds, 20 N and PLA on it. Both pages are opened before New, so each is kept warm in the background.
// - after New and a new box: TestLab has no material, hold or load; LaserLab keeps the bed the person set (which parts
//   were turned off, placed or engraved goes: new-design.test.mjs);
// - Undo past New: the old design is back with its test;
// - the same with TestLab open beside Design in the split view.
import assert from "node:assert/strict";
import { preview } from "vite";
import { launch, listenErrors } from "./browser.mjs";
import { chooseFile } from "./start.mjs";

const PORT = 4995;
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

const face = (part, label) => ({ ref: { kind: "face", id: `face:feature-1/${part}` }, label });
const FILE = {
  formatVersion: 2,
  links: [],
  materials: [],
  name: "Old",
  units: { length: "mm" },
  workspaces: {
    design: {
      nextId: 2,
      profiles: [],
      sketches: [],
      version: 4,
      timeline: { features: [{ dependsOn: [], id: "feature-1", intent: { parameters: { width: 40, depth: 20, height: 10 }, summary: "Box: 40 × 20 × 10 mm", type: "box" }, provenance: { from: [], self: { id: "feature-1", label: "Box 1", workspace: "design" } }, suppressed: false }] },
    },
    simulate: {
      version: 8,
      nextId: 4,
      studies: [{ id: "study-1", name: "Study 1", kind: "static", body: { ref: { kind: "body", id: "body:feature-1" }, label: "Body 1" }, material: "pla", mesh: "normal", fixtures: [{ id: "fixture-2", faces: [face("front", "Front face")] }], loads: [{ id: "load-3", faces: [face("top", "Top face")], amount: 20, unit: "N", direction: "down" }] }],
    },
    laser: { version: 4, bed: { width: 1400, height: 900 }, gap: 3, thickness: 3, off: ["feature-1"], placed: {}, ops: {} },
  },
};
const go = (page, id) => page.evaluate((h) => (location.hash = h), `#${id}`);
/** TestLab as shown: whether it asks "What is it for?" (only a study with nothing set up does, in place of the form), the material chosen, the faces held and pushed, and the loads' amounts. */
async function testShown(page) {
  await go(page, "simulate");
  await until(page, () => document.querySelector("#properties select[name=material], #properties .testlab-situations") !== null, null, "TestLab's page");
  await page.waitForTimeout(500);
  return page.evaluate(() => ({
    asks: document.querySelector("#properties .testlab-situations") !== null,
    material: document.querySelector("#properties select[name=material]")?.value ?? "",
    faces: [...document.querySelectorAll("#properties .testlab-page-faces li:not(.testlab-page-none) span:first-child")].map((s) => s.textContent),
    amounts: [...document.querySelectorAll("#properties input[name=amount]")].map((i) => i.value),
  }));
}
/** The bed width LaserLab shows. */
async function bedShown(page) {
  await go(page, "laser");
  await until(page, () => document.querySelector("#properties input[name=width]") !== null, null, "LaserLab's page");
  await page.waitForTimeout(500);
  return page.locator("#properties input[name=width]").inputValue();
}

async function openOld(more = "") {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  listenErrors(page, errors);
  await page.goto(`http://localhost:${PORT}/?testlab&laser&test-hooks${more}#design`);
  await page.locator("#start-hint").waitFor();
  await page.setInputFiles("#open-file", { name: "old.spindle", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(FILE)) });
  await until(page, () => /^8,000/.test(document.querySelector("#volume")?.textContent ?? ""), null, "the old box, 40 × 20 × 10 = 8,000 mm³");
  return { context, page };
}
async function pressNew(page) {
  await chooseFile(page, "start-fresh");
  await until(page, () => document.getElementById("start-fresh-dialog").open, null, "New asks");
  await page.click("#start-fresh-confirm");
  await until(page, () => document.querySelector("#viewport").dataset.shape === "none", null, "the empty design");
}

try {
  await check("New lets go of the old design's test and laser layout, keeps the bed, and Undo brings them all back", async () => {
    const { context, page } = await openOld();
    const old = await testShown(page);
    assert.deepEqual(old, { asks: false, material: "pla", faces: ["Front face", "Top face"], amounts: ["20"] });
    assert.equal(await bedShown(page), "1400");
    await go(page, "design");
    await pressNew(page);
    await page.click("#insert");
    await page.click("#insert-box");
    await until(page, () => document.querySelector("#viewport").dataset.shape !== "none", null, "the new box");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
    assert.deepEqual(await testShown(page), { asks: true, material: "", faces: [], amounts: [] });
    assert.equal(await bedShown(page), "1400", "the bed is the person's machine, not the design's");
    await go(page, "design");
    for (let i = 0; i < 6 && !/^8,000/.test((await page.locator("#volume").textContent()) ?? ""); i++) {
      await page.click("#undo");
      await page.waitForTimeout(700);
    }
    assert.match(await page.locator("#volume").textContent(), /^8,000/, "the old box back");
    assert.deepEqual(await testShown(page), old);
    assert.equal(await bedShown(page), "1400");
    await context.close();
  });
  await check("New with TestLab open beside Design: its page lets go at once, and Undo fills it in again", async () => {
    const { context, page } = await openOld("&all-workspaces");
    await page.click("#split-toggle");
    await page.waitForSelector("#split-choice");
    if ((await page.evaluate(() => document.body.dataset.split)) !== "simulate") await page.selectOption("#split-choice", "simulate");
    const shown = (want) => until(page, (w) => (document.querySelector("#split-properties select[name=material]")?.value ?? "") === w, want, `material "${want}" beside Design`);
    await shown("pla");
    await pressNew(page);
    await shown("");
    await page.waitForTimeout(500);
    assert.equal(await page.locator("#split-properties .testlab-page-faces li:not(.testlab-page-none)").count(), 0, "nothing held or pushed");
    await page.click("#undo");
    await shown("pla");
    await context.close();
  });
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
if (failed > 0) process.exit(1);
