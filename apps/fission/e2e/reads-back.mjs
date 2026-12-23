// Browser check that a design SpindleLabs couldn't open again never replaces the last one it can (autosave.ts `reads`,
// main.ts `opensAsFile`; bug-reports #60: "Saved", and the next visit couldn't open the project). No tool makes such a
// design on purpose, so the page is given a broken reader: any project text with a width of 77.125 reads with its
// design damaged, and the app's real reader refuses it. At 1280 px with the mouse and 375 px with taps:
//   - 50 wide is stored; 77.125 wide is not: the mark says so and why, on the page and in view, and the store holds 50;
//   - Save writes nothing over the file saved before, and says why;
//   - closing the tab asks first;
//   - Undo makes it "Saved" again, and Save writes the file again;
//   - left at 77.125 all the same, a reload opens 50 wide, says so, and keeps the other in this browser;
//   - another file opened at 77.125 says that project is kept without its last changes.
// Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { preview } from "vite";
import { launch } from "./browser.mjs";
import { pinProperties } from "./properties.mjs";
import { chooseFile, closePanels, openPanel, startWithBox } from "./start.mjs";
import { check, fails, REAL_FILE_PICKER, readFile, savedMark, storedProjects, volumeIs } from "./save-picker-lib.mjs";

const server = await preview({ preview: { port: 4954, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4954/";
const browser = await launch();
const errors = [];

/** A design holding 77.125 anywhere reads back damaged: its timeline is a word, which the design's reader refuses. */
const BROKEN_READER = () => {
  const parse = JSON.parse;
  JSON.parse = (text, reviver) => {
    const value = parse(text, reviver);
    if (typeof text === "string" && text.includes("77.125") && value?.workspaces?.design) value.workspaces.design.timeline = "damaged";
    return value;
  };
};
const until = (page, fn, arg, what) => page.waitForFunction(fn, arg, { timeout: 15000 }).catch(() => assert.fail(`${what}: timed out`));
const text = (page, sel) => page.textContent(sel);
const UNOPENABLE = /^Not saved: SpindleLabs couldn't open this project again as it is now, so your latest changes aren't stored\. The last version that opens is still kept\. Use Undo until this message goes, and please send it to us with Report a bug \(can't open the design workspace's data: .+\)\.$/;
const refused = (page) => until(page, () => document.querySelector("#save-status").dataset.state === "error", null, "the state refused");
const widths = async (page) => (await storedProjects(page)).map((p) => /"width":([\d.]+)/.exec(p.sizes.replace(/\s/g, ""))?.[1] ?? p.sizes);

for (const [width, tap] of [
  [1280, false],
  [375, true],
]) {
  const at = `${width} px${tap ? ", taps" : ""}`;
  const fresh = async () => {
    const context = await browser.newContext({ viewport: { width, height: tap ? 812 : 800 }, hasTouch: tap });
    await context.addInitScript(REAL_FILE_PICKER);
    await context.addInitScript(BROKEN_READER);
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await page.goto(url + "#design");
    await startWithBox(page, tap);
    await pinProperties(page);
    await savedMark(page);
    return { context, page };
  };
  const press = (page, sel) => (tap ? page.tap(sel) : page.click(sel));
  const save = (page) => (tap ? chooseFile(page, "file-save", true) : page.click("#save")); // on a phone Save is in Menu
  const typeWidth = async (page, value) => {
    await openPanel(page, "properties", tap);
    await press(page, "#width");
    await page.fill("#width", value);
    await page.press("#width", "Enter");
  };

  await check(`a design that wouldn't open again is not stored over the last one that does, and Undo saves it again (${at})`, async () => {
    const { context, page } = await fresh();
    await typeWidth(page, "50");
    await volumeIs(page, "30,000 mm³"); // 50 · 30 · 20
    await savedMark(page);
    await closePanels(page, tap);
    await save(page);
    await until(page, () => window.__writes.length === 1, null, "the first Save");
    const name = await page.evaluate(() => window.__writes[0]);

    await typeWidth(page, "77.125");
    await volumeIs(page, "46,275 mm³"); // 77.125 · 30 · 20
    await refused(page);
    assert.match(await text(page, "#save-status"), UNOPENABLE);
    await closePanels(page, tap);
    const box = await page.locator("#save-status").boundingBox();
    assert.ok(box && box.width > 100 && box.height > 10 && box.x >= 0 && box.x + box.width <= width + 0.5, `the words are in view: ${JSON.stringify(box)}`);
    await page.screenshot({ path: `e2e/reads-back-${width}.png` });
    assert.deepEqual(await widths(page), ["50"], "the store still holds the last one that opens");

    await save(page);
    await until(page, () => /^Nothing was saved: SpindleLabs couldn't open this file again/.test(document.querySelector("#file-status").textContent), null, "Save says why");
    assert.equal((await readFile(page, name)).includes("77.125"), false, "the file saved before is as it was");
    assert.deepEqual(await page.evaluate(() => window.__writes), [name], "nothing written");

    const asked = [];
    page.on("dialog", (d) => (asked.push(d.type()), d.dismiss()));
    await page.close({ runBeforeUnload: true });
    await until(page, () => true, null, "the page still here");
    for (let i = 0; i < 50 && asked.length === 0; i++) await page.waitForTimeout(100);
    assert.deepEqual(asked, ["beforeunload"], "closing asks first");

    await press(page, "#undo");
    await volumeIs(page, "30,000 mm³");
    await savedMark(page);
    await save(page);
    await until(page, () => window.__writes.length === 2, null, "Save writes again");
    await context.close();
  });

  await check(`left like that, a reload opens the last one that opens, and says so (${at})`, async () => {
    const { context, page } = await fresh();
    await typeWidth(page, "50");
    await volumeIs(page, "30,000 mm³");
    await savedMark(page);
    await typeWidth(page, "77.125");
    await refused(page);
    page.on("dialog", (d) => d.accept());
    await page.reload();
    await volumeIs(page, "30,000 mm³");
    assert.match(await text(page, "#file-status"), /couldn't be read, so the project is as it was last saved; they're kept in this browser/);
    const kept = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("panoshape.unsaved-unreadable/") && localStorage.getItem(k).includes("77.125")).length);
    assert.equal(kept, 1, "kept for a build that reads it");
    await context.close();
  });

  await check(`another file opened over such a design says it is kept without its last changes (${at})`, async () => {
    const { context, page } = await fresh();
    await typeWidth(page, "60");
    await volumeIs(page, "36,000 mm³"); // 60 · 30 · 20; the file opened below is 50 wide
    await savedMark(page);
    await typeWidth(page, "77.125");
    await volumeIs(page, "46,275 mm³");
    await closePanels(page, tap);
    await page.setInputFiles("#open-file", new URL("saved.spindle", import.meta.url).pathname);
    await until(page, () => document.querySelector("#file-status").textContent === "The project you had open is kept without its last changes: SpindleLabs couldn't have opened it again with them.", null, "Open says so");
    await savedMark(page);
    const kept = await widths(page);
    assert.equal(kept.length, 2, "both projects kept");
    assert.ok(kept.includes("60") && kept.includes("50") && !kept.includes("77.125"), `kept: ${kept}`);
    await context.close();
  });
}
await check("no page errors", async () => assert.deepEqual(errors, []));
await browser.close();
await server.close();
process.exit(fails() ? 1 : 0);
