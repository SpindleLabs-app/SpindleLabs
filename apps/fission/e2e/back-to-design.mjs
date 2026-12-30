// Browser check of leaving DesignLab and coming back (UI pass, 26 Dec 2026). Two bodies, one orange, and a circle placed by eye on
// a sketch, so the note "Sketch 1 won't move if..." is up. Then:
// - TestLab draws its own part in the shared view, and SliceLab its plate; back in DesignLab the very same corners,
//   colours and sketches are drawn as before leaving, with the kernel holding no more bodies than it did;
// - in every other lab DesignLab's note and its sketch lines are gone, and both are back in DesignLab;
// - a body hidden by its eye before leaving is still hidden after.
// At 1280 × 800 with the mouse and 375 × 740 with taps. Screenshots go to E2E_SHOTS when set.
// Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { preview } from "vite";
import { assertNoErrors, launch, watchErrors } from "./browser.mjs";
import { pinProperties } from "./properties.mjs";
import { closePanels, openPanel, pickPlane, sheetsClearFor, startWithBox, insertPreset, switchTo } from "./start.mjs";

const server = await preview({ preview: { port: 5011, strictPort: true }, logLevel: "error" });
const browser = await launch();
const shots = process.env.E2E_SHOTS;
let failed = 0;
const until = (page, fn, arg, what, timeout = 30000) => page.waitForFunction(fn, arg, { timeout }).catch(() => assert.fail(`${what}: timed out`));
const frames = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const settled = async (page) => {
  await until(page, () => !window.fissionTest.historyBusy() && document.querySelector("#viewport").dataset.rebuilding === "false", null, "the rebuild landed");
  await frames(page);
};
/** What is on show: every corner of the drawn body, the sketches, the coloured faces and the note's words (null: hidden). */
const seen = (page) =>
  page.evaluate(() => {
    const note = document.querySelector("#wont-follow-line");
    const { corners, sketches } = window.fissionTest.drawn();
    return { corners, sketches, coloured: document.querySelector("#viewport").dataset.faceColours ?? "none", note: note === null || note.hidden ? null : note.textContent };
  });

async function check(name, width, height, tap, fn) {
  const context = watchErrors(await browser.newContext({ viewport: { width, height }, hasTouch: tap, isMobile: tap }));
  const page = await context.newPage();
  try {
    await page.goto("http://localhost:5011/?all-workspaces&testlab&laser&test-hooks");
    if (tap) sheetsClearFor(page);
    await fn(page, tap);
    console.log(`ok - ${name}`);
  } catch (e) {
    failed++;
    console.log(`not ok - ${name}\n  ${e.message.split("\n").slice(0, 12).join("\n  ")}`);
    if (shots) await page.screenshot({ path: `${shots}/back-failed-${width}.png` });
  }
  await context.close();
}

/** The box and an L bracket (Body 1 orange), and a circle placed by eye on a sketch on the ground beside them. */
async function design(page, tap) {
  const press = (sel) => (tap ? page.tap(sel) : page.click(sel));
  await startWithBox(page, tap);
  await pinProperties(page);
  await openPanel(page, "properties", tap);
  await page.locator("#body-colour").scrollIntoViewIfNeeded();
  await press('#body-colour [aria-label="Orange"]');
  await until(page, () => document.querySelector("#viewport").dataset.faceColours === "6", null, "Body 1 orange, all 6 faces");
  await closePanels(page, tap);
  await insertPreset(page, "l-bracket", tap);
  await settled(page);
  // A circle by eye on the ground: nothing holds it to the bodies.
  await press("#create-sketch");
  await pickPlane(page, "XY", tap);
  await until(page, () => document.querySelector("#viewport").dataset.sketching === "true", null, "the sketch open");
  await press("#sketch-tool-circle");
  await page.waitForTimeout(800);
  const box = await page.locator("#viewport").boundingBox();
  const at = [box.x + box.width * (tap ? 0.24 : 0.05), box.y + box.height * (tap ? 0.71 : 0.9)];
  await (tap ? page.touchscreen.tap(...at) : page.mouse.click(...at));
  await page.locator("#typed-diameter").waitFor();
  await page.fill("#typed-diameter", "5");
  await page.press("#typed-diameter", "Enter");
  await press("#finish-sketch");
  await until(page, () => document.querySelector("#wont-follow-line")?.hidden === false, null, "the note that the sketch won't follow");
  await settled(page);
}

async function rounds(page, tap) {
  await design(page, tap);
  const width = page.viewportSize().width;
  const before = await seen(page);
  assert.equal(before.sketches, 1, "Sketch 1 is drawn");
  assert.match(before.note, /^Sketch 1 won't move if a body changes size\./);
  const builds = await page.evaluate(() => window.fissionTest.bodyCount());
  // Each lab draws something else (or nothing) in the shared view; TestLab first, after picking Body 2 to test there.
  const labs = { simulate: "drawn over", slice: "drawn over", laser: null, image: null };
  for (const [lab, over] of Object.entries(labs)) {
    await switchTo(page, lab, tap);
    if (lab === "simulate") {
      await until(page, () => document.querySelectorAll(".testlab-bodies input[type=radio]:not(:disabled)").length === 2, null, "TestLab's two parts to pick from");
      await page.evaluate(() => document.querySelectorAll(".testlab-bodies input[type=radio]")[1].click());
    }
    if (over) await page.waitForFunction((was) => window.fissionTest.drawn().corners.join() !== was, before.corners.join(), { timeout: 30000 }).catch(() => assert.fail(`${lab}: never drew its own body, so this check shows nothing`));
    await frames(page);
    const there = await seen(page);
    if (shots) await page.screenshot({ path: `${shots}/back-${lab}-${width}.png` });
    assert.equal(there.note, null, `${lab}: DesignLab's note is over the view`);
    assert.equal(there.sketches, 0, `${lab}: DesignLab's sketches are drawn`);
    await switchTo(page, "design", tap);
    await frames(page);
    assert.deepEqual(await seen(page), before, `back from ${lab}: the view shows what it did before leaving`);
    assert.equal(await page.evaluate(() => window.fissionTest.bodyCount()), builds, `back from ${lab}: nothing was built again`);
  }
  if (shots) await page.screenshot({ path: `${shots}/back-design-${width}.png` });
  // A body hidden by its eye is still hidden after a lab drew over the view.
  await openPanel(page, "browser", tap);
  await (tap ? page.tap("#browser [data-eye='body-1']") : page.click("#browser [data-eye='body-1']"));
  await closePanels(page, tap);
  await settled(page);
  const hidden = await seen(page);
  assert.ok(hidden.corners.length < before.corners.length, "Body 1 is hidden");
  await switchTo(page, "slice", tap);
  await page.waitForFunction((was) => window.fissionTest.drawn().corners.join() !== was, hidden.corners.join(), { timeout: 30000 });
  await switchTo(page, "design", tap);
  await frames(page);
  assert.deepEqual(await seen(page), hidden, "Body 1 is still hidden");
}

await check("1280 px, mouse: back from every lab DesignLab shows its own bodies, colours, eyes, sketch and note", 1280, 800, false, rounds);
await check("375 px, touch: the same", 375, 740, true, rounds);
await browser.close();
await server.close();
if (failed) process.exit(1);
assertNoErrors();
process.exit(0);
