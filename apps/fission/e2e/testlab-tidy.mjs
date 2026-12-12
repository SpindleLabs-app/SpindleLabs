// Browser check of the TestLab tidy-ups from the 10 Dec UI review (R3b to R3g), behind ?testlab, in a real Chromium on
// the real kernel, at 1280 px with a mouse and 375 × 667 with taps.
// - R3d: one body, already the one tested, shows no Body to test card (the browser card is gone, not standing empty);
//   on a phone no Browser pill opens an empty sheet; with two bodies the list (and pill) is back, each radio button beside its body's name, not in the middle of the row.
// - R3e: a load added before any face is "10 N square into the face, no face picked yet", never "on 0 faces"; once a face is tapped,
//   "10 N square into the face on 1 face".
// - R3c: the view's legend reads as a key: "Held here" and "Load 1" side by side on one line, each after a swatch in
//   its own colour (the colour its faces are marked in).
// - R3f: PLA chosen, Made of shows one line of numbers; which way a print's numbers are, its notes and their sources
//   wait under "More about PLA", shut. On a phone Made of stays under a third of the screen.
// - R3b: two faces tapped 0.3 s apart are both held, and the first tapped again 0.8 s later is let go (the review saw
//   such a second tap ignored); in the situation guide's pick step two faces 0.8 s apart are both held.
// - R3g: the situation guide asks the material first, as the set-up by hand does.
// Deliberate breaks (each must turn a check red): BREAK=card keeps the one-body card, BREAK=pill keeps a phone's Browser pill for it, BREAK=radio gives the radio the
// row's width again, BREAK=key stacks the legend and drops its swatches, BREAK=more opens More about, BREAK=quick
// swallows a tap on the view within 1 s of the one before.
// Screenshots: E2E_SHOTS=<dir> saves testlab-tidy-{one-body,two-bodies,key,made}-{1280,375}.png.
import assert from "node:assert/strict";
import { preview } from "vite";
import { launch, listenErrors } from "./browser.mjs";
import { openPanel } from "./start.mjs";
import { openStep } from "./testlab-step.mjs";

const PORT = 4674;
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: "error" });
const browser = await launch();
const shots = process.env.E2E_SHOTS;
const BREAK = process.env.BREAK ?? "";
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
const status = (page) => page.evaluate(() => document.querySelector(".testlab-page-status")?.textContent ?? "(no page)");
const until = (page, fn, arg, what, timeout = 20000) => page.waitForFunction(fn, arg, { timeout }).catch(async () => assert.fail(`${what}: timed out (status: "${await status(page)}")`));
const shot = async (page, name, width) => {
  if (shots) await page.screenshot({ path: `${shots}/testlab-tidy-${name}-${width}.png` });
};

const box = (n, width = 40, depth = 20, height = 10) => ({
  dependsOn: [],
  id: `feature-${n}`,
  intent: { parameters: { width, depth, height }, summary: `Box: ${width} × ${depth} × ${height} mm`, type: "box" },
  provenance: { from: [], self: { id: `feature-${n}`, label: `Box ${n}`, workspace: "design" } },
  suppressed: false,
});
const move = {
  dependsOn: ["feature-2"],
  id: "feature-3",
  intent: { parameters: { pivotX: 0, pivotY: 0, pivotZ: 0, turnX: 0, turnY: 0, turnZ: 0, x: 60, y: 0, z: 0 }, summary: "Move Box 2 by (60, 0, 0) mm", type: "move" },
  provenance: { from: [{ id: "feature-2", label: "Box 2", workspace: "design" }], self: { id: "feature-3", label: "Move 1", workspace: "design" } },
  suppressed: false,
};
const project = (features) => ({ formatVersion: 2, links: [], materials: [], name: "Tidy", units: { length: "mm" }, workspaces: { design: { nextId: features.length + 1, profiles: [], sketches: [], version: 4, timeline: { features } } } });
const ONE = project([box(1)]); // 40 × 20 × 10: front y = 0, top z = 10
const TWO = project([box(1), box(2), move]);

// The pinhole camera (testlab-page.mjs's sums): forward = unit(target − position), right = unit(forward × up), up = right × forward; 45° field.
const sub = (a, b) => a.map((x, i) => x - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => a.map((x) => x / Math.hypot(...a));
const T = Math.tan(Math.PI / 8);
async function screenOf(page, p) {
  const cam = await page.evaluate(() => window.fissionTest.camera());
  const r = await page.locator("#viewport canvas").boundingBox();
  const forward = unit(sub(cam.target, cam.position));
  const right = unit(cross(forward, cam.up));
  const up = cross(right, forward);
  const v = sub(p, cam.position);
  const ahead = dot(v, forward);
  return { x: r.x + ((dot(v, right) / (ahead * T * (r.width / r.height)) + 1) / 2) * r.width, y: r.y + ((1 - dot(v, up) / (ahead * T)) / 2) * r.height };
}
async function still(page) {
  let last = null;
  for (let i = 0; i < 60; i++) {
    await page.waitForTimeout(100);
    const now = await page.evaluate(() => window.fissionTest.camera());
    if (last !== null && ["position", "target"].every((k) => now[k].every((x, j) => Math.abs(x - last[k][j]) < 1e-6))) return;
    last = now;
  }
  assert.fail("the camera never came to rest");
}
/** Where world point `p` is on screen, failing when anything but the view's canvas is on top there. */
async function spot(page, p) {
  const s = await screenOf(page, p);
  const on = await page.evaluate(([x, y]) => {
    const e = document.elementFromPoint(x, y);
    return e?.tagName === "CANVAS" && e.closest("#viewport") ? "canvas" : e ? e.id || String(e.className) || e.tagName : "nothing";
  }, [s.x, s.y]);
  assert.equal(on, "canvas", `[${p}] is under ${on} on screen, not the canvas`);
  return s;
}
const hit = (page, s, tap) => (tap ? page.touchscreen.tap(s.x, s.y) : page.mouse.click(s.x, s.y));
const press = async (page, sel, tap) => {
  await openPanel(page, "properties", tap);
  if (tap) await page.tap(sel);
  else await page.click(sel);
};
const facesOf = (page, sel) => page.evaluate((sel) => [...document.querySelectorAll(`${sel} .testlab-page-faces li:not(.testlab-page-none)`)].map((li) => li.querySelector("span")?.textContent).join(), sel);

async function newPage(width, file) {
  const tap = width <= 640;
  const context = await browser.newContext({ viewport: { width, height: tap ? 667 : 800 }, hasTouch: tap, isMobile: tap });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  await page.addInitScript((b) => {
    const css = {
      pill: "#workspace #browser-toggle:not(#none) { display: inline-flex !important; }",
      radio: ".testlab-bodies label > input[type=radio]:not(#none) { flex: 1 !important; }",
      key: ".overlay-legend:not([hidden]):not(#none) { display: block !important; } .overlay-legend li:not(#none) { display: list-item !important; } .overlay-legend li::before { content: none !important; }",
    }[b];
    if (css) addEventListener("DOMContentLoaded", () => document.head.append(Object.assign(document.createElement("style"), { textContent: css })));
    // "card": the list never leaves the browser card (the old way: the card stood there for one body).
    if (b === "card") {
      const remove = Element.prototype.remove;
      Element.prototype.remove = function () {
        if (this.classList?.contains("testlab-bodies") && document.querySelector(".testlab-page[aria-label='TestLab study']")?.isConnected) return;
        remove.call(this);
      };
    }
    if (b === "more") addEventListener("DOMContentLoaded", () => new MutationObserver(() => document.querySelectorAll("details.testlab-page-more:not([open])").forEach((d) => (d.open = true))).observe(document.body, { subtree: true, childList: true }));
    if (b === "quick") {
      let last = -Infinity;
      addEventListener("pointerdown", (e) => {
        if (!(e.target instanceof HTMLCanvasElement) || !e.target.closest("#viewport")) return;
        if (e.timeStamp - last < 1000) e.stopImmediatePropagation();
        else last = e.timeStamp;
      }, true);
    }
  }, BREAK);
  listenErrors(page, errors);
  await page.goto(`http://localhost:${PORT}/?testlab&test-hooks#design`);
  await page.locator("#start-hint").waitFor();
  await page.setInputFiles("#open-file", { name: "tidy.spindle", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file)) });
  await page.waitForFunction(() => document.querySelector("#volume")?.textContent !== "");
  await page.evaluate(() => (location.hash = "#simulate"));
  return { context, page, tap };
}

/** The Body to test card: shown or not, and each row's radio and name (left edges, px). */
const bodiesCard = (page) =>
  page.evaluate(() => {
    const list = document.querySelector(".testlab-bodies");
    const card = document.querySelector("#browser");
    const shown = (e) => e !== null && e.checkVisibility() && e.getBoundingClientRect().height > 0;
    const rows = [...document.querySelectorAll(".testlab-bodies li")].filter(shown).map((li) => {
      const radio = li.querySelector("input[type=radio]").getBoundingClientRect();
      const label = li.querySelector("label");
      const range = document.createRange();
      range.selectNodeContents(label.lastChild);
      const name = range.getBoundingClientRect();
      return { radioLeft: radio.left, radioWidth: radio.width, labelLeft: label.getBoundingClientRect().left, radioRight: radio.right, nameLeft: name.left, text: label.textContent.trim() };
    });
    return { list: shown(list), card: shown(card), rows };
  });

async function setUp(width) {
  // One body: no card. Then a load before any face, the key, Made of, and quick taps.
  const { context, page, tap } = await newPage(width, ONE);
  await until(page, () => document.querySelector("[data-testlab=situation-skip]") !== null, null, "What is it for? offered");
  const one = await bodiesCard(page);
  assert.equal(one.list, false, `one body, already tested: no Body to test list ${JSON.stringify(one)}`);
  assert.equal(one.card, false, `the empty card is gone too ${JSON.stringify(one)}`);
  // On a phone the card is the Browser pill's sheet: no pill to open an empty one.
  if (tap) assert.equal(await page.evaluate(() => document.querySelector("#browser-toggle")?.checkVisibility() ?? false), false, "no Browser pill for an empty sheet");
  await press(page, "[data-testlab=situation-skip]", tap);
  await until(page, () => document.querySelector("[data-testlab=pick-held]") !== null || document.querySelector(".testlab-steps") !== null, null, "the set-up");
  await shot(page, "one-body", width);

  // R3f: PLA's line alone; the rest under More about PLA, shut.
  await openStep(page, "made");
  await page.selectOption(".testlab-page select[name=material]", "pla");
  await until(page, () => /Stiffness 2,160 MPa, breaking strength 35 MPa, 1\.24 g\/cm³\./.test(document.querySelector(".testlab-page-material")?.textContent ?? ""), null, "PLA's numbers");
  const made = await page.evaluate(() => {
    const m = [...document.querySelectorAll(".testlab-page-material")].at(-1);
    const more = m.querySelector("details.testlab-page-more");
    return { lines: m.querySelectorAll(":scope > p").length, summary: more?.querySelector("summary")?.textContent, open: more?.open, height: m.getBoundingClientRect().height, screen: innerHeight, layersShown: [...m.querySelectorAll("p")].some((p) => /across the layers \(along them/.test(p.textContent) && p.checkVisibility()) };
  });
  assert.equal(made.lines, 1, `one line of numbers ${JSON.stringify(made)}`);
  assert.equal(made.summary, "More about PLA");
  assert.equal(made.open, false, "More about PLA starts shut");
  assert.equal(made.layersShown, false, "the layers' words wait under More about");
  if (tap) assert.ok(made.height < made.screen / 3, `Made of under a third of the phone's screen ${JSON.stringify(made)}`);
  await shot(page, "made", width);

  // R3e: a load before any face says so in words.
  await openStep(page, "pushed");
  await press(page, "[data-testlab=add-load]", tap);
  const words = () => page.evaluate(() => [...document.querySelectorAll(".testlab-page-load .testlab-page-words")].map((p) => p.textContent).find((t) => / N /.test(t)) ?? null);
  await until(page, () => document.querySelector(".testlab-page-load") !== null, null, "Load 1");
  assert.equal(await words(), "10 N square into the face, no face picked yet");
  await page.click('#viewport [data-view="home"]').catch(() => page.tap('#viewport [data-view="home"]'));
  await still(page);
  await hit(page, await spot(page, [20, 10, 10]), tap); // the top's middle
  await until(page, () => [...document.querySelectorAll(".testlab-page-load .testlab-page-faces li span")].some((s) => s.textContent === "Top face"), null, "the top pushed");
  if (tap) await page.tap("[data-testlab=view-done]"); // on a wide screen the next Pick faces to hold ends it
  await openStep(page, "pushed");
  assert.equal(await words(), "10 N square into the face on 1 face");

  // R3b: two faces tapped quickly, 0.3 s then 0.8 s apart: all held.
  await openStep(page, "held");
  await press(page, "[data-testlab=pick-held]", tap);
  await page.waitForTimeout(400); // the sheet sliding away
  const front = await spot(page, [20, 0, 5]);
  const right = await spot(page, [40, 10, 5]);
  await hit(page, front, tap);
  await page.waitForTimeout(300);
  await hit(page, right, tap);
  await until(page, () => document.querySelectorAll(".testlab-page-held .testlab-page-faces li:not(.testlab-page-none)").length === 2, null, "front and right held, 0.3 s apart", 5000);
  await page.waitForTimeout(800);
  await hit(page, front, tap); // 0.8 s later, the front again: let go (a tap ignored would leave it held)
  await page.waitForTimeout(1500);
  assert.equal(await facesOf(page, ".testlab-page-held"), "Right face", "every quick tap counted");

  // R3c: the key: Held here and Load 1 on one line, each after a swatch in its own colour.
  const key = await page.evaluate(() => {
    const lis = [...document.querySelectorAll("#viewport .overlay-legend:not([hidden]) li")];
    return lis.map((li) => {
      const r = li.getBoundingClientRect();
      const before = getComputedStyle(li, "::before");
      return { text: li.textContent, top: Math.round(r.top), swatch: before.content !== "none" && parseFloat(before.width) >= 8, swatchColour: before.backgroundColor, colour: getComputedStyle(li).color };
    });
  });
  assert.deepEqual(key.map((k) => k.text), ["Held here", "Load 1"]);
  assert.equal(new Set(key.map((k) => k.top)).size, 1, `side by side on one line ${JSON.stringify(key)}`);
  for (const k of key) assert.ok(k.swatch && k.swatchColour === k.colour, `${k.text} after a swatch in its own colour ${JSON.stringify(k)}`);
  assert.notEqual(key[0].colour, key[1].colour, "held and pushed in their own colours");
  await shot(page, "key", width);
  await context.close();
}

async function twoBodies(width) {
  const { context, page, tap } = await newPage(width, TWO);
  await until(page, () => document.querySelectorAll("input[name=testlab-body]").length === 2, null, "both bodies listed");
  if (tap) assert.ok(await page.evaluate(() => document.querySelector("#browser-toggle")?.checkVisibility()), "two bodies: the Browser pill is back");
  await openPanel(page, "browser", tap);
  const two = await bodiesCard(page);
  assert.equal(two.list, true, "two bodies: the list is back");
  assert.deepEqual(two.rows.map((r) => r.text), ["Body 1", "Body 2"]);
  // The radio its own size at the row's start (with the row's width it sat in the middle), the name just after it.
  for (const r of two.rows) {
    assert.ok(r.radioWidth <= 24 && r.radioLeft - r.labelLeft <= 8, `the radio at the start of ${r.text}'s row ${JSON.stringify(r)}`);
    assert.ok(r.nameLeft - r.radioRight >= 0 && r.nameLeft - r.radioRight <= 16, `the radio beside ${r.text} ${JSON.stringify(r)}`);
  }
  await shot(page, "two-bodies", width);
  await context.close();
}

async function guideMaterialFirst(width) {
  const { context, page, tap } = await newPage(width, ONE);
  await until(page, () => document.querySelector("[data-testlab=situation-hook]") !== null, null, "the situations");
  await press(page, "[data-testlab=situation-hook]", tap);
  await until(page, () => document.querySelector(".testlab-situations-guide")?.dataset.step === "1", null, "the guide's step 1");
  assert.ok(await page.locator("select[name=guide-material]").isVisible(), "step 1 asks the material");
  await page.selectOption("select[name=guide-material]", "petg");
  await press(page, "[data-testlab=guide-next]", tap);
  await until(page, () => document.querySelector(".testlab-situations-guide")?.dataset.step === "2", null, "the guide's step 2");
  await page.waitForTimeout(400);
  await page.click('#viewport [data-view="home"]').catch(() => page.tap('#viewport [data-view="home"]'));
  await still(page);
  // R3b in the guide: two faces 0.8 s apart both held.
  const back = await spot(page, [20, 20, 5]).catch(() => null);
  const front = await spot(page, [20, 0, 5]);
  const top = await spot(page, [20, 10, 10]);
  await hit(page, front, tap);
  await page.waitForTimeout(800);
  await hit(page, top, tap);
  await page.waitForTimeout(600);
  await openPanel(page, "properties", tap);
  const chips = await page.evaluate(() => [...document.querySelectorAll(".testlab-situations-guide .testlab-page-faces li span")].map((s) => s.textContent).join());
  assert.equal(chips, "Front face,Top face", `both quick taps held in the guide (back on screen: ${back !== null})`);
  await press(page, "[data-testlab=guide-cancel]", tap);
  await context.close();
}

try {
  for (const width of [1280, 375]) {
    const how = width <= 640 ? "375 px with taps" : "1280 px";
    await check(`${how}: one body, no card; a load before its face in words; the key side by side; Made of short; quick taps all held`, () => setUp(width));
    await check(`${how}: two bodies listed, each radio beside its name`, () => twoBodies(width));
    await check(`${how}: the situation guide asks the material first; quick taps held there too`, () => guideMaterialFirst(width));
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
if (failed > 0) process.exit(1);
