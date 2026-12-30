// Browser check of picking the part to test by clicking it (UI pass 26 Dec 2026, Ben: "here i wish clicking a body
// selected the body for you"), in a real Chromium with `?testlab`, at 1280 px with a mouse and 375 px with taps.
// The file, worked by hand (the home view looks along (-1, 1, -1)):
//   Body 1, 20 mm cube, corner at (0, 0, 0). Body 2, 10 mm cube centred (-20, 40, -20): 30 steps further along the
//   view's own way from Body 1's centre (10, 10, 10), so wholly behind it. Body 3, 20 mm cube, corner (0, -70, 0), red.
//   Body 4, 20 mm cube, corner (30, 0, 0), hidden in Design.
// - Every body Design shows is there to click, arriving from Design, after a reload straight into TestLab and after
//   Change part (each one's own pixel is lit body, not background; the hidden one's place is background).
// - The panel asks "Click the part you want to test" ("Tap" with a finger); no Run, no "Not run yet", no simulation note.
// - A click on empty space and one where the hidden body stands do nothing. One where Body 1 stands in front of Body 2
//   picks Body 1; one on Body 3 picks Body 3; each is one undo step, and Undo brings the picking back.
// - The mouse over Body 3 lights its row; the mouse or the keyboard on Body 3's row lights the body in the view.
// - With a face held and a load made, clicking another body asks first and changes nothing; Keep keeps it all.
// - Picking faces still picks faces of the part tested. The situations and the form are never both on the page.
// - Run is off with its reason until the set-up is whole, and is the only primary button.
// Screenshots: E2E_SHOTS=<dir> saves testlab-part-{pick,asks,form}-{1280,375}.png.
import assert from "node:assert/strict";
import { preview } from "vite";
import { launch, listenErrors } from "./browser.mjs";
import { openPanel } from "./start.mjs";
import { asksWhatFor, openStep, settled, setUpMyself, stepsFollow } from "./testlab-step.mjs";
import { screenOf } from "./view-point.mjs";

const PORT = 4993;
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

const item = (n, label, type, parameters, of) => ({
  dependsOn: of ? [`feature-${of}`] : [],
  id: `feature-${n}`,
  intent: { parameters, summary: label, type },
  provenance: { from: of ? [{ id: `feature-${of}`, label: `Box ${of}`, workspace: "design" }] : [], self: { id: `feature-${n}`, label, workspace: "design" } },
  suppressed: false,
});
const cube = (n, side) => item(n, `Box ${n}`, "box", { width: side, depth: side, height: side });
const move = (n, of, x, y, z) => item(n, `Move ${n}`, "move", { pivotX: 0, pivotY: 0, pivotZ: 0, turnX: 0, turnY: 0, turnZ: 0, bodies: [`body:feature-${of}`], x, y, z }, of);
const features = [cube(1, 20), cube(2, 10), move(5, 2, -25, 35, -25), cube(3, 20), move(6, 3, 0, -70, 0), cube(4, 20), move(7, 4, 30, 0, 0)];
const project = {
  formatVersion: 2,
  links: [],
  materials: [],
  name: "Pick a part",
  units: { length: "mm" },
  workspaces: { design: { nextId: 8, profiles: [], sketches: [], version: 38, bodies: [1, 2, 3, 4].map((n) => ({ id: `body:feature-${n}`, number: n })), nextBody: 5, timeline: { features }, hidden: ["body:feature-4"], colours: { "body:feature-3": "#d03030" } } },
};
const FRONT_OF_1 = [10, 0, 10]; // its front face's middle
const CENTRE_OF_1 = [10, 10, 10]; // on screen the same place as Body 2's centre, behind it
const FRONT_OF_3 = [10, -70, 10];
const HIDDEN_4 = [40, 10, 10];
const EMPTY = [10, -10, 60]; // above Body 1

const panelWords = (page) => page.evaluate(() => document.querySelector("section[aria-label='TestLab study']")?.textContent ?? "");
const until = (page, fn, arg, what, timeout = 20000) => page.waitForFunction(fn, arg, { timeout }).catch(async () => assert.fail(`${what}: timed out (panel: "${(await panelWords(page)).slice(0, 300)}")`));
const steps = (page) => page.evaluate(() => JSON.stringify(document.querySelector("#undo").getAttribute("aria-label")) + document.querySelector("#undo").getAttribute("aria-disabled"));
const picked = (page) => page.evaluate(() => [...document.querySelectorAll(".testlab-bodies li")].filter((li) => li.dataset.picked === "true").map((li) => li.textContent.trim()).join());
const lit = (page) => page.evaluate(() => [...document.querySelectorAll(".testlab-bodies li")].filter((li) => li.dataset.lit === "true").map((li) => li.textContent.trim()).join());

/** Clicks or taps world point `p` on the canvas; fails when anything else is on top of it. */
async function at(page, p, tap) {
  const s = await screenOf(page, p);
  const on = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName ?? "nothing", [s.x, s.y]);
  assert.equal(on, "CANVAS", `[${p}] is on the canvas`);
  if (tap) await page.touchscreen.tap(s.x, s.y);
  else await page.mouse.click(s.x, s.y);
  await page.waitForTimeout(400);
  await settled(page);
}
/** The pixel drawn at world point `p`: [r, g, b]. */
async function pixel(page, p) {
  const { decodePng } = await import("./png.mjs");
  const s = await screenOf(page, p);
  const { data } = decodePng(await page.screenshot({ clip: { x: Math.round(s.x), y: Math.round(s.y), width: 1, height: 1 } }));
  return [data[0], data[1], data[2]];
}
const far = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]));

/** Every body Design shows is drawn, in its own colour, and the hidden one isn't. */
async function allShown(page, how) {
  const [one, three, none, four] = [await pixel(page, FRONT_OF_1), await pixel(page, FRONT_OF_3), await pixel(page, EMPTY), await pixel(page, HIDDEN_4)];
  assert.ok(far(one, none) > 40, `${how}: Body 1 is drawn (${one} against the background's ${none})`);
  assert.ok(three[0] > three[2] + 40, `${how}: Body 3 is drawn, in its own red (${three})`);
  // What shows there is the ground: near the darker ground at EMPTY, or the pool of light under the parts, a blue at least
  // twice its red. A body's grey has its blue within a third of its red, and Body 3's red has less blue than red.
  assert.ok(far(four, none) < 40 || four[2] > 2 * four[0], `${how}: the hidden body isn't drawn (${four} against ${none})`);
}

/** The picking: the ask, nothing to run, every body in the view. */
async function picking(page, tap, how) {
  await until(page, (w) => document.querySelector(".testlab-part-ask")?.textContent === w, `${tap ? "Tap" : "Click"} the part you want to test`, `${how}: the ask`);
  const words = await panelWords(page);
  assert.doesNotMatch(words, /Not run yet|simulation|What is it for|from the list\.?.*from the list/);
  assert.equal(await page.locator("[data-testlab=run], .testlab-steps, .testlab-situations").count(), 0, `${how}: nothing to run or set up yet`);
  await allShown(page, how);
}

async function pickParts(width) {
  const tap = width < 640;
  const context = await browser.newContext({ viewport: { width, height: tap ? 760 : 800 }, ...(tap && { hasTouch: true, isMobile: true }) });
  const page = await context.newPage();
  stepsFollow(page);
  listenErrors(page, errors);
  const press = (sel) => (tap ? page.tap(sel) : page.click(sel));
  await page.goto(`${url}?testlab&test-hooks#design`);
  await page.locator("#start-hint").waitFor();
  await page.setInputFiles("#open-file", { name: "parts.spindle", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(project)) });
  await until(page, () => document.querySelectorAll("#timeline li[data-item]").length === 7, null, "the file open");
  await page.waitForTimeout(500);
  await page.evaluate(() => (location.hash = "#simulate"));
  await until(page, () => document.body.dataset.activeWorkspace === "simulate", null, "TestLab shown");
  await picking(page, tap, "from Design");
  if (shots) await page.screenshot({ path: `${shots}/testlab-part-pick-${width}.png` });
  assert.deepEqual(await page.locator(".testlab-bodies li").allTextContents().then((t) => t.map((x) => x.trim())), ["Body 1", "Body 2", "Body 3"]);

  // Empty space, and the hidden body's place: nothing.
  const before = await steps(page);
  await at(page, EMPTY, tap);
  await at(page, HIDDEN_4, tap);
  assert.equal(await picked(page), "");
  assert.equal(await steps(page), before, "no undo step");
  assert.equal(await page.locator(".testlab-part-ask").count(), 1);

  // The hover link, with a mouse.
  if (!tap) {
    const calm = await pixel(page, FRONT_OF_3);
    const s = await screenOf(page, FRONT_OF_3);
    await page.mouse.move(s.x, s.y, { steps: 3 });
    await until(page, () => document.querySelector(".testlab-bodies li[data-lit=true]")?.textContent.trim() === "Body 3", null, "Body 3's row lit by the mouse over the body");
    await page.mouse.move(...(await screenOf(page, EMPTY).then((e) => [e.x, e.y])), { steps: 3 });
    await until(page, () => document.querySelector(".testlab-bodies li[data-lit=true]") === null, null, "the light out over empty space");
    await page.hover(".testlab-bodies li >> nth=2");
    assert.equal(await lit(page), "Body 3");
    await page.waitForTimeout(100);
    assert.ok(far(await pixel(page, FRONT_OF_3), calm) > 15, "Body 3 lit in the view by its row");
    await page.mouse.move(5, 795);
    await until(page, () => document.querySelector(".testlab-bodies li[data-lit=true]") === null, null, "the light out again");
    // The keyboard: the list is real radio buttons, and the one focused lights its body.
    await page.focus(".testlab-bodies li >> nth=2 >> input");
    assert.equal(await lit(page), "Body 3", "the keyboard's row");
    assert.equal(await page.locator(".testlab-bodies [role=radiogroup] input[type=radio]").count(), 3);
    await page.evaluate(() => document.activeElement.blur());
  }

  // Body 1 in front of Body 2: the one in front. One undo step, which Undo takes back to the picking.
  await at(page, CENTRE_OF_1, tap);
  await asksWhatFor(page, "Strength test", "Testing Body 1");
  assert.equal(await picked(page), "Body 1");
  await press("#undo");
  await picking(page, tap, "after Undo");
  await at(page, FRONT_OF_3, tap);
  await asksWhatFor(page, "Strength test", "Testing Body 3");
  assert.equal(await picked(page), "Body 3");
  // Then the part alone, framed: the camera looks at Body 3's middle, (10, -60, 10).
  await screenOf(page, FRONT_OF_3); // the glide over
  const { target } = await page.evaluate(() => window.fissionTest.camera());
  assert.ok(far(target, [10, -60, 10]) < 5, `the part alone, framed: looking at ${target}`);

  // A reload lands straight in TestLab with the part kept; Change part shows them all again.
  await page.waitForTimeout(1500); // saved
  await page.reload();
  await asksWhatFor(page, "Strength test", "Testing Body 3");
  await openPanel(page, "properties", tap);
  await press("[data-testlab=change-part]");
  await picking(page, tap, "Change part after a reload");
  await press("[data-testlab=keep-part]");
  await asksWhatFor(page, "Strength test", "Testing Body 3");
  // No part yet, and a reload: every body straight away.
  await press("#undo");
  await until(page, () => document.querySelector(".testlab-part-ask") !== null || document.querySelector(".testlab-page-body") !== null, null, "Undo after a reload");
  if ((await page.locator(".testlab-part-ask").count()) === 0) {
    // The saved file holds no undo steps: start the picking again on a study with no part.
    await press("[data-testlab=change-part]");
  } else {
    await page.waitForTimeout(1500);
    await page.reload();
  }
  await picking(page, tap, "straight into TestLab");

  // Body 1 set up: the form in place of the situations, never both; Run off with its reason.
  await at(page, FRONT_OF_1, tap);
  await setUpMyself(page, tap, "Strength test", "Testing Body 1");
  assert.equal(await page.locator(".testlab-situations").count(), 0, "the form alone");
  await openStep(page, "run");
  assert.equal(await page.locator("[data-testlab=run]").getAttribute("aria-disabled"), "true");
  assert.equal(await page.locator(".testlab-page-run-off").textContent(), "Before you can run: choose a material, pick a face to hold and add a load.");
  await page.selectOption(".testlab-page select[name=material]", "pla");
  await press("[data-testlab=pick-held]");
  await at(page, FRONT_OF_1, tap);
  await until(page, () => document.querySelector(".testlab-page-held li")?.textContent?.startsWith("Front face"), null, "picking faces still holds a face");
  assert.equal(await picked(page), "Body 1", "and never changes the part");
  await press("[data-testlab=add-load]");
  await at(page, [10, 10, 20], tap);
  await until(page, () => document.querySelector(".testlab-page-load li")?.textContent?.startsWith("Top face"), null, "the top pushed");
  await press("[data-testlab=pick-load]");
  if (shots) await page.screenshot({ path: `${shots}/testlab-part-form-${width}.png` });
  await openStep(page, "run");
  assert.equal(await page.locator("[data-testlab=run]").getAttribute("aria-disabled"), null, "all there: Run is on");

  // Another body clicked with that set-up made: asked, and nothing lost by it.
  await press("[data-testlab=change-part]");
  await picking(page, tap, "Change part with a set-up");
  await at(page, FRONT_OF_3, tap);
  await until(page, () => document.querySelector(".testlab-part-ask")?.textContent === "Test Body 3 instead?", null, "asked first");
  assert.match(await panelWords(page), /This takes 1 held face and 1 load off Body 1\. Undo brings them back\./);
  if (shots) await page.screenshot({ path: `${shots}/testlab-part-asks-${width}.png` });
  await press("[data-testlab=keep-part]");
  await until(page, () => document.querySelector(".testlab-page-body")?.textContent === "Testing Body 1", null, "Body 1 still");
  await openStep(page, "held");
  assert.match(await page.locator(".testlab-page-held li").first().textContent(), /^Front face/, "kept");
  await openStep(page, "pushed");
  assert.match(await page.locator(".testlab-page-load li").first().textContent(), /^Top face/, "kept");
  // Yes: Body 3, and one Undo brings Body 1 and all of it back.
  await press("[data-testlab=change-part]");
  await at(page, FRONT_OF_3, tap);
  await press("[data-testlab=change-yes]");
  await until(page, () => document.querySelector(".testlab-page-body")?.textContent === "Testing Body 3", null, "Body 3");
  await press("#undo");
  await until(page, () => document.querySelector(".testlab-page-body")?.textContent === "Testing Body 1", null, "Body 1 back");
  await openStep(page, "held");
  assert.match(await page.locator(".testlab-page-held li").first().textContent(), /^Front face/, "its held face back");
  assert.ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= width, "nothing wider than the page");
  await context.close();
}

try {
  await check("1280 px with a mouse: a click on a body picks it, its row and it light each other, and no set-up is ever lost by one", () => pickParts(1280));
  await check("375 px with taps: the same by tapping", () => pickParts(375));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
if (failed > 0) process.exit(1);
