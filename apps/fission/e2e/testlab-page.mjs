// Browser check of the TestLab page (Simulate workspace step T1, behind ?testlab), in a real Chromium.
// - Without ?testlab, #simulate is still the Simulate placeholder: no page.
// - With ?testlab, the 40 × 30 × 20 box (x 0..40, y 0..30, z 0..20) from Design is tested without being asked: its front
//   face (y = 0) tapped to hold, a load added and the top (z = 20) tapped, typed 5 kg: "5 kg hanging (49.0 N) square into the face on
//   1 face" (5 × 9.80665), made of PLA with its numbers (T2). Run (T5b) works it out on the kernel: the result section
//   with its safety factor in the safe band (by hand: the 40 × 20 section 15 mm from the hold, M = 49 · 15 = 735 N·mm,
//   I = 40 · 20³ / 12 = 26,667 mm⁴, σ = 735 · 10 / 26,667 = 0.28 MPa against PLA's 35, a factor near 100), the part
//   drawn in the colour map, its bend and stress in mm and MPa, and Colour by Bend.
// - The box typed 35 high in Design: back in TestLab the study is out of date with the change note naming the edit, and
//   the top is found again by name at z = 35 (its paint read off the canvas there); the result says it is out of date and
//   the view shows the part as it is now, not the colour map. The box made a sphere: both faces
//   lost, said in words; Undo brings them back.
// - At 375 px with taps: picking puts the Properties sheet away so the body can be tapped; Run shows the result; nothing
//   runs off the side. The picking hint over the view (T5c5) shows inside the window, uncovered, at both widths.
// - Export test file (Ben, 19 Nov): the card's button saves body-1.testlab.json with the run in it, at 1280 and 375 px.
// - The results card (Ben, 19 Nov): the verdict, Body 1, PLA, the 5 kg on the top and the front held, and where it would
//   start to break; 1,000 kg says Would break with no stress or bend on the card, at 1280 and 375 px.
// - Each face the card names is a button: pressed, the view glides square onto that face (the top from above, the front
//   from the front, against the box worked by hand), framed round it and lit for a moment; a press on the view stops a
//   glide; at 375 px a tap puts the sheet away first.
// - Mesh (H4g): Normal says about 3.63 mm apart (the box's volume by hand), Fine 1.81 mm with more points, Coarse 7.26 mm
//   with fewer, at 1280 and 375 px.
// - Check the mesh (H4h): after a Normal Run, Fine solved too and the biggest stresses compared, Settled or Not settled
//   with both runs' numbers, no suggested change of shape, the result unchanged, at 1280 and 375 px. H4j: Show Fine's
//   result shows the Fine run (its card says so) and Back to your run the Run's again; the away line's Show turns the view.
// - H5c: a load in lbf aimed along an edge tapped, flipped, at an angle typed, its arrow drawn, Run's card saying it, at
//   1280 and 375 px (testlab-aim-edge-*, testlab-aim-angle-panel-*, testlab-aim-run-*.png).
// - H5c3: the load's arrow dragged by the mouse at 1280 px and a finger at 375 px, snapped to 15°, the camera still
//   (testlab-aim-drag-*, testlab-aim-dragged-*.png).
// - TV3: the card's scope line (an estimate for a load that stays still, and what it leaves out) and its link, which opens the guide
//   in place at the TestLab chapter; Escape closes it and the result is still there, at 1280 and 375 px.
//   Each dot's line in the key by the part has one mark: a round swatch in its colour, no "●" in the words (UI review R3c follow-up).
// Screenshots: E2E_SHOTS=<dir> saves testlab-1280.png, testlab-taller-1280.png, testlab-lost-1280.png, testlab-375.png, the picking hint over the view as testlab-hint-1280.png and testlab-hint-375.png, and the cards as testlab-card-holds-1280.png and testlab-card-breaks-{1280,375}.png (with testlab-page-breaks-*.png), and the suggestions as testlab-suggest-{1280,375}.png, and a face shown from the card as testlab-face-top-1280.png and testlab-face-front-{1280,375}.png, and the Mesh choice (H4g) as testlab-mesh-fine-{1280,375}.png and testlab-mesh-fine-page-{1280,375}.png, and Check the mesh (H4h, with H4i's line away from sharp spots) as testlab-meshcheck-{1280,375}.png and testlab-meshcheck-page-{1280,375}.png, Fine's result shown (H4j) as testlab-meshcheck-fine-{1280,375}.png and testlab-meshcheck-fine-page-{1280,375}.png, and the view turned to the amber dot as testlab-meshcheck-away-{1280,375}.png, and the biggest pull that sets the safety factor (H4q) as testlab-pull-{1280,375}.png, and the scope line (TV3) as testlab-scope-{1280,375}.png with the guide it opens as testlab-scope-guide-{1280,375}.png.
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { preview } from "vite";
import { launch, listenErrors } from "./browser.mjs";
import { openPanel, chooseShape, closePanels, startWithBox } from "./start.mjs";
import { settledView } from "./view-point.mjs";
import { openFold, openMore, setStored, setUpMyself, stepsFollow } from "./testlab-step.mjs";
import { pinProperties } from "./properties.mjs";

const PORT = 4637;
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
const until = (page, fn, arg, what, timeout = 15000) => page.waitForFunction(fn, arg, { timeout }).catch(async () => assert.fail(`${what}: timed out (status: "${await status(page)}")`));
const status = (page) => page.evaluate(() => document.querySelector(".testlab-page-status")?.textContent ?? "(no page)");
const saying = (page, re, what) => until(page, (s) => new RegExp(s).test(document.querySelector(".testlab-page-status")?.textContent ?? ""), re.source, what);

// The pinhole camera (navigation.mjs's sums): forward = unit(target − position), right = unit(forward × up), up = right × forward; 45° field.
const sub = (a, b) => a.map((x, i) => x - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => a.map((x) => x / Math.sqrt(dot(a, a)));
const T = Math.tan(Math.PI / 8);
async function screenOf(page, p) {
  // The camera and the px under a phone sheet that stays open, read together: the picture is framed in the strip above
  // that sheet (UI review R2b, @fission/viewport cover.ts), as tall as the canvas less the cover.
  const { cam, cover } = await page.evaluate(() => ({ cam: window.fissionTest.camera(), cover: Number(document.querySelector("#viewport").dataset.viewCover ?? 0) }));
  const box = await page.locator("#viewport").boundingBox();
  const shown = box.height - cover;
  const forward = unit(sub(cam.target, cam.position));
  const right = unit(cross(forward, cam.up));
  const up = cross(right, forward);
  const v = sub(p, cam.position);
  const nx = dot(v, right) / (dot(v, forward) * T * (box.width / shown));
  const ny = dot(v, up) / (dot(v, forward) * T);
  return { x: box.x + ((nx + 1) / 2) * box.width, y: box.y + ((1 - ny) / 2) * shown };
}
/** Clicks or taps the world point `p` on the canvas; fails when something else is on top of it. */
async function at(page, p, tap) {
  const s = await screenOf(page, p);
  const on = await page.evaluate(([x, y]) => {
    const e = document.elementFromPoint(x, y);
    return e?.tagName === "CANVAS" && e.closest("#viewport") ? "canvas" : e ? e.id || e.className || e.tagName : "nothing";
  }, [s.x, s.y]);
  if (on !== "canvas") throw new Error(`[${p}] is under ${on} on screen, not the canvas`);
  if (tap) await page.touchscreen.tap(s.x, s.y);
  else await page.mouse.click(s.x, s.y);
}

async function newPage(query, width = 1280) {
  const phone = width < 640;
  const context = await browser.newContext({ viewport: { width, height: phone ? 760 : 800 }, ...(phone && { hasTouch: true, isMobile: true }) });
  const page = await context.newPage();
  stepsFollow(page); // H5g3: a press on a set-up control opens its step first on a phone
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  listenErrors(page, errors);
  await page.goto(`${url}${query}#design`);
  return { context, page, tap: phone };
}
const toTestLab = async (page) => {
  await page.evaluate(() => (location.hash = "#simulate"));
  await until(page, () => document.body.dataset.activeWorkspace === "simulate", null, "TestLab shown");
};
const toDesign = async (page) => {
  await page.evaluate(() => (location.hash = "#design"));
  await until(page, () => document.body.dataset.activeWorkspace === "design", null, "Design shown");
};
const press = async (page, sel, tap) => {
  await openPanel(page, "properties", tap);
  if (tap) await page.tap(sel);
  else await page.click(sel);
};

/**
 * T5c5: the picking hint over the view says `words`, wholly inside the window and on top at its middle (on a phone the
 * Properties sheet stays open while picking, UI review R2c, and the hint is over the part above it).
 */
async function hintShows(page, words, shot, faces = true) {
  // H5g2: on a touch screen a hint for picking faces (not a load's aim) also says how to reach a face behind.
  await until(page, ([w, f]) => { const h = document.querySelector("#testlab-view-hint"); return h !== null && !h.hidden && h.textContent === (f && matchMedia("(pointer: coarse)").matches ? `${w} Tap the same spot again for the face behind it.` : w); }, [words, faces], `the hint "${words}" over the view`);
  const box = await page.evaluate(() => {
    const h = document.querySelector("#testlab-view-hint");
    const r = h.getBoundingClientRect();
    // The hint takes no presses (pointer-events: none), so elementFromPoint skips it: let it take them while asked.
    h.style.pointerEvents = "auto";
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    h.style.pointerEvents = "";
    // The overlays' legend ("Held here") is never under it.
    const legend = document.querySelector(".overlay-legend:not([hidden])")?.getBoundingClientRect();
    const overLegend = legend !== undefined && legend.height > 0 && r.left < legend.right && legend.left < r.right && r.top < legend.bottom && legend.top < r.bottom;
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: innerWidth, height: innerHeight, onTop: top === h || h.contains(top), overLegend };
  });
  assert.ok(!box.overLegend, `the hint lies over the overlays' legend: ${JSON.stringify(box)}`);
  assert.ok(box.left >= 0 && box.right <= box.width && box.top >= 0 && box.bottom <= box.height, `the hint is inside the window: ${JSON.stringify(box)}`);
  assert.ok(box.onTop, "nothing covers the hint");
  if (shots && shot) await page.screenshot({ path: `${shots}/${shot}-${box.width}.png` });
}

/** Holds the front face, adds a 5 kg load on the top, all by clicks or taps on the body. */
async function setUpStudy(page, tap) {
  await setUpMyself(page, tap);
  await press(page, "[data-testlab=pick-held]", tap);
  if (tap) await page.waitForTimeout(300); // the sheet sliding away, the part moving down into the room it leaves
  await hintShows(page, "Tap the faces to hold. Tap a held face to let it go.", "testlab-hint");
  await at(page, [20, 0, 10], tap); // the front face's middle
  await until(page, () => document.querySelector(".testlab-page-held li")?.textContent?.startsWith("Front face"), null, "the front held");
  await press(page, "[data-testlab=add-load]", tap);
  if (tap) await page.waitForTimeout(300); // the sheet sliding away
  await hintShows(page, "Tap the faces Load 1 pushes. Tap a pushed face to let it go.");
  await at(page, [20, 15, 20], tap); // the top's middle
  await until(page, () => document.querySelector(".testlab-page-load li")?.textContent?.startsWith("Top face"), null, "the top pushed");
  await openPanel(page, "properties", tap);
  await page.fill(".testlab-page input[name=amount]", "5");
  await page.press(".testlab-page input[name=amount]", "Enter");
  await page.selectOption(".testlab-page select[name=unit]", "kg");
  // 5 kg × 9.80665 m/s² = 49.03 N.
  await until(page, () => document.querySelector(".testlab-page-load .testlab-page-words")?.textContent === "5 kg hanging (49.0 N) square into the face on 1 face", null, "the load in words");
  // T2: what it is made of, asked once; PLA across its layers: the lower of 2160 and 2370 MPa, and 35 MPa (the maker's sheet).
  assert.match(await status(page), /Choose what the part is made of\./);
  // The common materials (10 Dec 2026): 23 in three groups; one chosen shows its own numbers, wholly on screen.
  await page.selectOption(".testlab-page select[name=material]", "pa6-cf"); // on a phone this opens Material first
  const groups = await page.locator(".testlab-page select[name=material] optgroup").evaluateAll((gs) => gs.map((g) => [g.label, g.children.length]));
  assert.deepEqual(groups, [["3D printing filaments", 15], ["Metals", 7], ["Plastic sheet", 1]]);
  // PA6-CF across the layers: min(2170, 2240) = 2,170 MPa and 48 MPa (its maker's sheet); 1.09 g/cm³.
  await until(page, () => /Stiffness 2,170 MPa, breaking strength 48 MPa, 1\.09 g\/cm³\./.test(document.querySelector(".testlab-page-material")?.textContent ?? ""), null, "PA6-CF's numbers");
  const made = page.locator(".testlab-page-material").last();
  await made.scrollIntoViewIfNeeded();
  const spill = await made.evaluate((d) => {
    const b = d.getBoundingClientRect();
    return { left: b.left, right: b.right, width: innerWidth, spill: d.scrollWidth - d.clientWidth };
  });
  assert.ok(spill.left >= 0 && spill.right <= spill.width && spill.spill <= 0, `Material on screen: ${JSON.stringify(spill)}`);
  // The longest name in the choice never widens the page (it did, to 1,335 px at 1280, before the choice's width: 100%).
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(wide <= page.viewportSize().width, `the page is ${wide} px wide with every material in the choice`);
  if (shots) await page.screenshot({ path: `${shots}/testlab-material-${page.viewportSize().width}.png` });
  await page.selectOption(".testlab-page select[name=material]", "pla");
  await until(page, () => /Stiffness 2,160 MPa, breaking strength 35 MPa, 1\.24 g\/cm³\./.test(document.querySelector(".testlab-page-material")?.textContent ?? ""), null, "PLA's numbers");
  assert.doesNotMatch(await status(page), /Choose what the part is made of/);
}

/** The colour of the canvas pixel at world point `p` (premultiplied RGBA). */
const pixel = async (page, p) => pixelAt(page, await screenOf(page, p));
/** The same at a place on screen already found. */
async function pixelAt(page, s) {
  const shot = await page.screenshot({ clip: { x: Math.round(s.x), y: Math.round(s.y), width: 1, height: 1 } });
  const { decodePng } = await import("./png.mjs");
  const img = decodePng(shot);
  return [...img.data.slice(0, 3)];
}

/** Waits for Run's result: shown, safe, its numbers in mm and MPa, the part in the colour map. */
async function shownResult(page) {
  await until(page, () => document.querySelector(".testlab-results") !== null || /^Not run|^Stopped/.test(document.querySelector(".testlab-page-status")?.textContent ?? ""), null, "Run's result", 120000);
  assert.equal(await status(page), "");
  assert.equal(await page.getAttribute(".testlab-results-factor", "data-band"), "safe");
  const factor = Number((await page.locator(".testlab-results-factor-value").textContent()).replace(/,/g, ""));
  assert.ok(factor > 20 && factor < 1000, `safety factor ${factor} (about 100 by hand)`);
  const facts = await page.locator(".testlab-results-facts dd").allTextContents();
  assert.match(facts[0], /^\d[\d.,]* mm$/);
  assert.match(facts[1], /^\d[\d.,]* MPa, the highest found anywhere in the part \(PLA/);
  await until(page, () => Number(document.querySelector("[data-colour-map]")?.getAttribute("data-colour-map") ?? 0) > 0, null, "the colour map drawn");
  assert.equal(await page.locator("[data-testlab=cancel]").count(), 0);
  // The results card: the verdict and the set-up as it was run, at a glance.
  assert.equal(await page.locator(".testlab-results-verdict").textContent(), "Holds");
  const setUp = await page.locator(".testlab-results-setup").evaluate((dl) => [...dl.children].map((e) => e.textContent));
  assert.deepEqual(setUp, ["Part", "Body 1", "Made of", "PLA, printed", "Pushed", "5 kg hanging (49.0 N) square into Top face", "Held", "Front face"]);
  assert.match(await page.locator(".testlab-results-limit").textContent(), /^It could take about [\d,]+ kg before it starts to break: about [\d.,]+ times this load\.$/);
  await onlyTheAnswer(page);
  await cardInSight(page);
  await dotsExplained(page);
}

/** What a new result shows without a press: the answer, its limits and the two buttons; the set-up is behind Details, shut. */
async function onlyTheAnswer(page) {
  const seen = await page.evaluate(() => {
    const card = document.querySelector(".testlab-results-card");
    const shown = (sel) => card.querySelector(sel)?.checkVisibility() ?? null;
    const buttons = [...card.querySelectorAll(".testlab-results-foot button"), document.querySelector("[data-testlab=check-mesh]")].map((b) => Math.round(b.getBoundingClientRect().height));
    const folds = [...document.querySelectorAll(".testlab-results details")];
    return { verdict: shown(".testlab-results-verdict"), limit: shown(".testlab-results-limit"), scope: shown(".testlab-results-scope"), setUp: shown(".testlab-results-setup"), open: card.querySelector(".testlab-results-details").open, buttons, plain: folds.filter((d) => !d.classList.contains("fold")).length, rows: folds.map((d) => Math.round(d.querySelector("summary").getBoundingClientRect().height)).filter((h) => h > 0), phone: innerWidth <= 640 };
  });
  assert.deepEqual([seen.verdict, seen.limit, seen.scope, seen.setUp, seen.open], [true, true, true, false, false], JSON.stringify(seen));
  assert.equal(seen.plain, 0, "every fold has the shared look");
  assert.ok(seen.buttons.every((h) => h >= (seen.phone ? 44 : 36)) && seen.rows.every((h) => h >= (seen.phone ? 44 : 40)), `buttons and folds big enough to press: ${JSON.stringify(seen)}`);
}

/**
 * Ben (19 Nov): each dot over the result has its own line, naming it, with one round swatch in the dot's own colour. The
 * lines are in the key by the part (view-scale.ts), once, with what red means against what the material can take, since a
 * beginner reads red as danger on any part. The key is wholly in the view and clear of its button bar, Undo and Redo and
 * a phone's open sheet, and takes no presses.
 */
async function dotsExplained(page) {
  const key = await page.evaluate(() => {
    const box = document.querySelector("#viewport .testlab-scale");
    const r = box.getBoundingClientRect();
    const v = document.getElementById("viewport").getBoundingClientRect();
    const seen = (e) => e !== null && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
    const over = [...document.querySelectorAll("#view-controls, #undo, #redo, #history, #viewport .view-cube, #properties, #browser")].filter(seen).filter((e) => {
      const o = e.getBoundingClientRect();
      return o.width > 0 && o.height > 0 && o.left < r.right - 0.5 && r.left < o.right - 0.5 && o.top < r.bottom - 0.5 && r.top < o.bottom - 0.5;
    }).map((e) => e.id || e.className);
    const sheet = document.querySelector(".testlab-results-red");
    return {
      lines: [...box.querySelectorAll("li")].map((li) => {
        const before = getComputedStyle(li, "::before");
        return { words: li.textContent, severity: li.dataset.severity, round: before.borderRadius, colour: before.backgroundColor };
      }),
      listed: [...document.querySelectorAll("#viewport .overlay-legend li")].map((li) => li.textContent),
      ends: box.querySelector(".testlab-scale-row").textContent,
      means: [box.querySelector(".testlab-scale-means"), sheet].filter(seen).map((e) => e.textContent),
      inside: r.left >= v.left && r.right <= v.right && r.top >= v.top && r.bottom <= v.bottom,
      over,
      presses: getComputedStyle(box).pointerEvents,
    };
  });
  assert.deepEqual(key.lines.map((l) => [l.words, l.severity, l.round]), [["Red dot: biggest stress", "error", "50%"], ["Violet dot: biggest bend", "info", "50%"]]);
  assert.notEqual(key.lines[0].colour, key.lines[1].colour, "each swatch in its own dot's colour");
  assert.deepEqual(key.listed, [], "said once: not in the view's own legend too");
  assert.match(key.ends, /^0[\d.,]+ MPa$/);
  assert.equal(key.means.length, 1, `what red means, said once in sight: ${JSON.stringify(key)}`);
  assert.match(key.means[0], /^(Red is|The reddest spot is) .*\d MPa/);
  assert.ok(key.inside && key.over.length === 0 && key.presses === "none", JSON.stringify(key));
}

/**
 * A face named on the card is a button (Ben, 19 Nov): pressed, the view glides square onto that face from outside, framed
 * round it, and lights it (the view's data-highlight) for a moment. Checked against the box worked by hand: `centre` the
 * face's middle, `toward` its outward side; the bent drawing moves the face a few mm, the camera's target must be within
 * 4 mm of the middle and its direction within 10° of square on. The camera may still be gliding for about half a second.
 */
async function showsFace(page, tap, name, centre, toward, shot) {
  await openFold(page, tap); // the set-up is behind the card's Details
  const button = page.locator(".testlab-results-card button[data-testlab-face]", { hasText: name }).first();
  assert.equal(await button.getAttribute("aria-label"), `Show ${name} in the view`);
  const sized = await button.boundingBox();
  assert.ok(sized.height >= 28, `the ${name} button is ${sized.height} px tall`);
  if (tap) await button.tap();
  else await button.click();
  await until(page, () => /faces \d/.test(document.querySelector("[data-highlight]")?.dataset.highlight ?? ""), null, `${name} lit`);
  const { cam } = await settledView(page); // the glide is about half a second; the light lasts two, so nothing is waited for twice
  // On a phone the Properties sheet stays open, the view framing the face in the room above it (UI review R2b).
  if (tap) assert.equal(await page.getAttribute("#properties-toggle", "aria-expanded"), "true", "the Properties sheet stays open");
  const off = Math.hypot(...sub(cam.target, centre));
  assert.ok(off < 4, `the view looks at ${cam.target.map((x) => x.toFixed(1))}, ${off.toFixed(1)} mm from ${name}'s middle ${centre}`);
  const back = unit(sub(cam.position, cam.target));
  const angle = (Math.acos(Math.min(1, dot(back, toward))) * 180) / Math.PI;
  assert.ok(angle < 10, `the view looks ${angle.toFixed(1)}° off square onto ${name}`);
  // Framed round the face: the face's middle lands in the middle of the view, of the strip above a phone's open sheet.
  const s = await screenOf(page, centre);
  const box = await page.locator("#viewport").boundingBox();
  const shown = box.height - Number((await page.getAttribute("#viewport", "data-view-cover")) ?? 0);
  if (tap) assert.ok(shown < box.height, "a phone's open sheet covers the bottom of the view");
  assert.ok(Math.abs(s.x - (box.x + box.width / 2)) < box.width * 0.1 && Math.abs(s.y - (box.y + shown / 2)) < shown * 0.1, `${name}'s middle at ${s.x.toFixed(0)},${s.y.toFixed(0)} on screen`);
  // Lit, the face is a pale patch over the stress colours (a blue tint would vanish on the scale's blue end).
  const lit = await pixelAt(page, s);
  assert.match(await page.getAttribute("[data-highlight]", "data-highlight"), /faces \d/, "still lit when its pixel was read");
  if (shots && shot) await page.screenshot({ path: `${shots}/${shot}` });
  // The light goes out after a moment and the camera stays.
  await until(page, () => /faces  ?edges/.test(document.querySelector("[data-highlight]")?.dataset.highlight ?? ""), null, `${name} no longer lit`, 4000);
  const still = await page.evaluate(() => window.fissionTest.camera());
  assert.deepEqual(still.target, cam.target);
  const after = await pixel(page, centre);
  const sum = (c) => c[0] + c[1] + c[2];
  assert.ok(Math.min(...lit.slice(0, 3)) > Math.min(...after.slice(0, 3)) + 40 && sum(lit) > sum(after) + 60, `${name} lit (${lit}) is not paler than after (${after})`);
  return cam;
}

/** The card is wholly on screen in the panel once scrolled to, and nothing in it runs off its side. */
async function cardInSight(page) {
  await page.locator(".testlab-results-card").scrollIntoViewIfNeeded();
  const box = await page.locator(".testlab-results-card").evaluate((c) => {
    const r = c.getBoundingClientRect();
    return { left: r.left, right: r.right, width: innerWidth, spill: c.scrollWidth - c.clientWidth };
  });
  assert.ok(box.left >= 0 && box.right <= box.width && box.spill <= 0, `the card on screen: ${JSON.stringify(box)}`);
}

/**
 * Export test file (Ben, 19 Nov): the button on the card, wholly on screen, saves one file named for the part with the
 * whole run in it: the 5 kg (5 × 9.80665 = 49.03 N) down on the top as sent, the part as STEP, the card's summary.
 * E2E_SHOTS keeps the file beside the screenshots (testlab-export-<width>.testlab.json), to run again with
 * `npm run testlab-rerun -w @fission/testing -- <file>`.
 */
/**
 * H4q: the box held on its front and pushed down on top is pulled three ways at the held edge, so its biggest pull
 * (largest tension) passes its biggest stress and sets the safety factor (kernel 0.33.102): How it was worked out shows
 * the pull and the sum, and the numbers divide out: 35 MPa ÷ the pull shown = the factor shown, to the rounding of
 * three figures. The words fit the panel at `width`.
 */
async function pullShown(page, tap, width) {
  const how = page.locator("details.testlab-results-how");
  await how.locator("summary").scrollIntoViewIfNeeded();
  await (tap ? how.locator("summary").tap() : how.locator("summary").click());
  const dts = await how.locator(".testlab-results-facts dt").allTextContents();
  assert.deepEqual(dts, ["Biggest bend", "Biggest stress", "Biggest pull"]);
  const pull = await how.locator(".testlab-results-facts dd").nth(2).textContent();
  const sum = /^([\d.]+) MPa pulling the material apart, more than the biggest stress, so the safety factor is measured against it: 35 MPa ÷ ([\d.]+) MPa = ([\d.,]+)$/.exec(pull);
  assert.ok(sum !== null && sum[1] === sum[2], pull);
  const factor = await page.locator(".testlab-results-factor-value").textContent();
  assert.equal(sum[3], factor, "the sum ends on the factor the card shows");
  const stress = Number((await how.locator(".testlab-results-facts dd").nth(1).textContent()).split(" ")[0]);
  assert.ok(Number(sum[1]) > stress, `pull ${sum[1]} over stress ${stress}`);
  assert.ok(Math.abs(35 / Number(sum[1]) - Number(factor)) <= 0.01 * Number(factor), `35 / ${sum[1]} against ${factor}`);
  assert.match(await how.textContent(), new RegExp(`the material is ${factor.replace(".", "\\.")} times stronger than the biggest pull\\.`));
  const line = how.locator(".testlab-results-facts dd").nth(2);
  await line.scrollIntoViewIfNeeded();
  const box = await line.boundingBox();
  assert.ok(box !== null && box.x >= 0 && box.x + box.width <= width, `the pull line fits: ${JSON.stringify(box)}`);
  if (shots) await how.screenshot({ path: `${shots}/testlab-pull-${width}.png` });
  await (tap ? how.locator("summary").tap() : how.locator("summary").click());
}

async function exported(page, tap, width) {
  const button = page.locator(".testlab-results-card [data-testlab=export-file]");
  await button.scrollIntoViewIfNeeded();
  const r = await button.evaluate((b) => {
    const box = b.getBoundingClientRect();
    return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: innerWidth, height: innerHeight };
  });
  assert.ok(r.left >= 0 && r.right <= r.width && r.top >= 0 && r.bottom <= r.height, `Export test file on screen: ${JSON.stringify(r)}`);
  const [download] = await Promise.all([page.waitForEvent("download"), tap ? button.tap() : button.click()]);
  assert.equal(download.suggestedFilename(), "body-1.testlab.json");
  const text = readFileSync(await download.path(), "utf8");
  const file = JSON.parse(text);
  assert.equal(file.format, "spindlelabs-testlab-run");
  assert.equal(file.version, 2);
  assert.equal(file.kind, "static");
  assert.match(file.part.step, /^ISO-10303-21;/);
  assert.equal(file.sent.loads.length, 1);
  assert.ok(Math.abs(Math.hypot(...file.sent.loads[0].force) - 49.03325) < 1e-9, JSON.stringify(file.sent.loads));
  assert.ok(Math.abs(file.sent.loads[0].force[2] + 49.03325) < 1e-9, "straight down");
  // The biggest stress anywhere in the part: the surface's own highest when it was read on the surface, more when inside.
  const { points, vonMises, maxVonMises, maxVonMisesAt } = file.answer;
  const onSurface = vonMises.some((_, i) => [0, 1, 2].every((k) => points[3 * i + k] === maxVonMisesAt[k]));
  if (onSurface) assert.equal(maxVonMises, Math.max(...vonMises));
  else assert.ok(maxVonMises > Math.max(...vonMises), `${maxVonMises} inside, ${Math.max(...vonMises)} on the surface`);
  assert.match(file.summary, /^TestLab result: Holds \(safety factor [\d.,]+\)\nPart: Body 1\nMade of: PLA, printed\n/);
  assert.deepEqual(Object.keys(file.project.workspaces).sort(), ["design", "simulate"]);
  assert.equal(await page.locator(".testlab-results-copied").textContent(), "Test file saved.");
  if (shots) writeFileSync(`${shots}/testlab-export-${width}.testlab.json`, text);
}

/**
 * Ben's case (19 Nov): far past breaking. 1,000 kg on the box's top: about 200 times the 5 kg that gave a factor near
 * 100, so a factor near 0.5 or under: "Would break", where it would start to break in kg, and never the linear stress
 * or bend on the card (not real once broken); the details say so first.
 */
/**
 * TV3: the card says what kind of answer it is (an estimate for a load that stays still, and what it leaves out) and links to the guide's
 * TestLab chapter; the link opens the guide in place at that chapter, over the page, and closing it leaves TestLab as it was.
 */
async function scopeOpensGuide(page, tap, width) {
  const scope = page.locator(".testlab-results-card .testlab-results-scope");
  assert.equal(await scope.textContent(), "An estimate, not a promise, for a load that stays still. It leaves out the part's own weight, buckling, cracks from repeated loads, parts touching, big bends and knocks. What it leaves out");
  assert.ok(await scope.isVisible(), "the scope line is on the card");
  if (shots) await page.locator(".testlab-results-card").screenshot({ path: `${shots}/testlab-scope-${width}.png` });
  const link = scope.locator("a[data-guide=testlab]");
  await link.scrollIntoViewIfNeeded();
  if (tap) await link.tap();
  else await link.click();
  await until(page, () => {
    const d = document.querySelector("dialog.guide");
    if (!d?.open) return false;
    const at = [...d.querySelectorAll(".guide-chapter")].findIndex((s) => s.getAttribute("data-id") === "testlab");
    const rail = [...d.querySelectorAll(".guide-rail button")];
    return at >= 0 && rail[at]?.getAttribute("aria-current") === "step";
  }, null, "the guide open at the TestLab chapter");
  await page.waitForTimeout(1200); // the scene fades in
  assert.match(await page.locator('dialog.guide .guide-chapter[data-id="testlab"]').textContent(), /linear static test/);
  assert.equal(new URL(page.url()).searchParams.has("testlab"), true, "opened in place, not a new page");
  if (shots) await page.screenshot({ path: `${shots}/testlab-scope-guide-${width}.png` });
  await page.keyboard.press("Escape");
  await until(page, () => !document.querySelector("dialog.guide")?.open, null, "the guide closed");
  assert.ok(await page.locator(".testlab-results-card").isVisible(), "the result is still there");
}

async function breaks(page, tap, shot) {
  await openPanel(page, "properties", tap);
  await page.fill(".testlab-page input[name=amount]", "1000");
  await page.press(".testlab-page input[name=amount]", "Enter");
  await until(page, () => document.querySelector(".testlab-page-load .testlab-page-words")?.textContent === "1,000 kg hanging (9,807 N) square into the face on 1 face", null, "1,000 kg in words");
  if (tap) await page.tap("[data-testlab=run]");
  else await page.click("[data-testlab=run]");
  await until(page, () => document.querySelector(".testlab-results-verdict") !== null || /^Not run|^Stopped/.test(document.querySelector(".testlab-page-status")?.textContent ?? ""), null, "Run's result", 120000);
  assert.equal(await page.locator(".testlab-results-verdict").textContent(), "Would break");
  assert.equal(await page.getAttribute(".testlab-results-card", "data-band"), "fails");
  assert.match(await page.locator(".testlab-results-limit").textContent(), /^It would start to break at about [\d,.]+ kg, about (a|two|three|nine|\d+%) ?[a-z]* of this load\.$/);
  const card = await page.locator(".testlab-results-card").textContent();
  assert.doesNotMatch(card, /MPa|Bends at most/, card);
  assert.match(await page.locator(".testlab-results-broken").textContent(), /^Worked out as if the part stayed in one piece/);
  assert.equal(await page.locator(".testlab-results-broken").isVisible(), false, "behind How it was worked out");
  await cardInSight(page);
  await dotsExplained(page);
  if (shots) await page.locator(".testlab-results-card").screenshot({ path: `${shots}/${shot}` });
  if (shots) await page.screenshot({ path: `${shots}/${shot.replace("card", "page")}` });
  await suggestions(page, shot.replace("card-breaks", "suggest"));
}

/**
 * T5c6: under the card, ways to make it hold, open because it would break: stronger materials and the layers (numbers
 * from the result), never a change of shape or of the hold (Ben's patent rule, 5 Dec 2026), and the load that gives a safety factor of 2, in kg: SF / 2
 * times the 1,000 kg. Wholly on screen once scrolled to, nothing running off its side.
 */
async function suggestions(page, shot) {
  const box = page.locator(".testlab-suggest");
  assert.equal(await box.evaluate((d) => d.open), true, "open when it would break");
  assert.equal(await box.locator(":scope > summary").textContent(), "How to make it hold");
  const ids = await box.locator("li").evaluateAll((lis) => lis.map((li) => li.dataset.suggest));
  assert.deepEqual(ids, ["load", "material", "layers"], "what reaches 2 first");
  // Only the load does it: that opens the list, and the other two say they are not enough, in sight.
  assert.match(await box.locator("[data-suggest=load] strong").textContent(), /^Only a smaller load fixes this by itself: keep it to about [\d,.]+ kg\.$/);
  assert.equal(await box.locator("[data-suggest=load] .testlab-suggest-mark").count(), 0);
  for (const id of ["material", "layers"]) {
    const mark = box.locator(`[data-suggest=${id}] .testlab-suggest-mark`);
    assert.equal(await mark.textContent(), "Not enough on its own: it would still break.");
    assert.ok(await mark.isVisible(), `${id} says so without a press`);
  }
  assert.equal(await box.locator("details[open]").count(), 0, "the sums are behind Details");
  const text = await box.textContent();
  assert.doesNotMatch(text, /\b(fillets?|round(ed|ing)?|thick(er|en)|more material|change of shape|hold it differently|change the hold)\b/i, "no change of shape or hold offered");
  // A printed part is offered at most three other filaments, never a metal (10 Dec 2026): for PLA (35 MPa across),
  // PC (56), PA6-CF (48) and PAHT-CF (47), strongest first.
  const offered = await box.locator("[data-suggest=material] details p").textContent();
  assert.match(offered, /^PC \(polycarbonate\): about [\d.,]+; PA6-CF \(nylon, carbon fibre\): about [\d.,]+; PAHT-CF \(nylon, carbon fibre\): about [\d.,]+\. /);
  assert.doesNotMatch(offered, /Aluminium|Steel|Brass|Copper/);
  const factor = Number((await page.locator(".testlab-results-factor-value").textContent()).replace(/,/g, ""));
  const words = await box.locator("[data-suggest=load] details p").textContent();
  const kg = Number(words.match(/keep the load to about ([\d,.]+) kg\./)[1].replace(/,/g, ""));
  assert.ok(Math.abs(kg - (1000 * factor) / 2) <= 0.01 * kg, `${kg} kg against 1,000 × ${factor} / 2`);
  await box.scrollIntoViewIfNeeded();
  const r = await box.evaluate((d) => {
    const b = d.getBoundingClientRect();
    return { left: b.left, right: b.right, width: innerWidth, spill: d.scrollWidth - d.clientWidth };
  });
  assert.ok(r.left >= 0 && r.right <= r.width && r.spill <= 0, `the suggestions on screen: ${JSON.stringify(r)}`);
  if (shots) await box.screenshot({ path: `${shots}/${shot}` });
}

try {
  await check("without ?testlab, Simulate is still the placeholder", async () => {
    const { context, page } = await newPage("?all-workspaces");
    await startWithBox(page);
    await toTestLab(page);
    assert.equal(await page.locator(".testlab-page").count(), 0);
    await context.close();
  });

  await check("1280 px: the box's front held and top pushed by 5 kg, Run shows the result; the box made taller keeps both and marks it out of date; a sphere loses both; Undo", async () => {
    const { context, page } = await newPage("?testlab&test-hooks");
    await startWithBox(page);
    await toTestLab(page);
    await setUpStudy(page, false);
    await page.click("[data-testlab=run]");
    await shownResult(page);
    assert.equal(await page.getAttribute(".testlab-page-state", "data-stale"), "false");
    await pullShown(page, false, 1280);
    if (shots) await page.screenshot({ path: `${shots}/testlab-1280.png` });
    await scopeOpensGuide(page, false, 1280);
    if (shots) await page.locator(".testlab-results-card").screenshot({ path: `${shots}/testlab-card-holds-1280.png` });
    await exported(page, false, 1280);
    // The card's face names are buttons that show the face: the top from above, then the front from the front.
    const topCam = await showsFace(page, false, "Top face", [20, 15, 20], [0, 0, 1], "testlab-face-top-1280.png");
    const before = await showsFace(page, false, "Front face", [20, 0, 10], [0, -1, 0], "testlab-face-front-1280.png");
    // A press on the view while it glides stops it where it is (the person has taken the camera): Top face again, and a
    // press on the bare view (left of the card, checked to be the canvas) part way: it ends neither at the front nor the top.
    const canvas = await page.locator("#viewport").boundingBox();
    const spot = { x: canvas.x + 300, y: canvas.y + canvas.height - 150 };
    assert.equal(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName, [spot.x, spot.y]), "CANVAS");
    await page.locator(".testlab-results-card button[data-testlab-face]", { hasText: "Top face" }).first().click();
    await page.waitForTimeout(150);
    await page.mouse.move(spot.x, spot.y);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(700);
    const stopped = await page.evaluate(() => window.fissionTest.camera());
    const backOf = (c) => unit(sub(c.position, c.target));
    const degrees = (a, b) => (Math.acos(Math.min(1, dot(backOf(a), backOf(b)))) * 180) / Math.PI;
    assert.ok(degrees(stopped, topCam) > 5, `a press stopped the glide: it went on to the top view (${degrees(stopped, topCam).toFixed(1)}° from it)`);
    assert.ok(degrees(stopped, before) > 5, `the glide had started (${degrees(stopped, before).toFixed(1)}° from the front view)`);
    // Under reduced motion there is no glide: the camera is square onto the face at once.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.locator(".testlab-results-card button[data-testlab-face]", { hasText: "Front face" }).first().click();
    const jumped = await page.evaluate(() => window.fissionTest.camera());
    assert.ok(degrees(jumped, before) < 0.5, `under reduced motion the view is at the front at once (${degrees(jumped, before).toFixed(1)}° off)`);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    // Colour by Bend: the key runs 0 to the biggest bend.
    await page.click("[data-testlab-by=bend]");
    await until(page, () => /^0[\d.]+ mm$/.test(document.querySelector("#viewport .testlab-scale-row")?.textContent ?? ""), null, "the bend's key");
    assert.equal(await page.getAttribute("[data-testlab-by=bend]", "aria-pressed"), "true");
    assert.ok((await page.getAttribute("[data-colour-map]", "data-colour-map")) !== null);

    // Made 35 high in Design.
    await toDesign(page);
    await pinProperties(page);
    await page.fill("#height", "35");
    await page.press("#height", "Enter");
    await until(page, () => document.querySelector("#volume")?.textContent === "42,000 mm³", null, "the box 35 high"); // 40 × 30 × 35
    await toTestLab(page);
    await until(page, () => document.querySelector(".testlab-page-state")?.dataset.stale === "true", null, "out of date");
    const notes = await page.locator(".change-note .note-text").allTextContents();
    assert.ok(notes.some((n) => n === "Study 1 out of date: you changed the box in DesignLab. Rerun it in TestLab."), notes.join(" | "));
    await until(page, () => (document.querySelector(".testlab-page-status")?.textContent ?? "x") === "", null, "both faces found again");
    // The result kept, marked out of date, and the view the part as it is now.
    await until(page, () => document.querySelector(".testlab-results")?.dataset.stale === "true", null, "the result out of date");
    assert.equal(await page.locator(".testlab-results h3").textContent(), "Result (out of date)");
    assert.equal(await page.locator("[data-colour-map]").count(), 0, "no colour map on a changed part");
    // The top's paint at z = 35 (where it is now), and the plain body colour at z = 20 on the front, held, so painted too.
    const atTop = await pixel(page, [20, 15, 35]);
    const plainSide = await pixel(page, [40, 15, 17]); // the right side, neither held nor pushed
    assert.notDeepEqual(atTop, plainSide, `the top (${atTop}) is painted, unlike the right side (${plainSide})`);
    if (shots) await page.screenshot({ path: `${shots}/testlab-taller-1280.png` });

    // A sphere: both faces lost, said; Undo: found again.
    await toDesign(page);
    await chooseShape(page, "sphere");
    await until(page, () => !["", "—", "42,000 mm³"].includes(document.querySelector("#volume")?.textContent ?? ""), null, "the sphere built");
    await toTestLab(page);
    await saying(page, /Held here lost its face Front face: the last edit took it off the body\./, "the hold's face lost");
    assert.match(await status(page), /Load 1 lost its face Top face: the last edit took it off the body\./);
    if (shots) await page.screenshot({ path: `${shots}/testlab-lost-1280.png` });
    await page.click("#undo");
    await until(page, () => (document.querySelector(".testlab-page-status")?.textContent ?? "x") === "", null, "found again after Undo");
    await context.close();
  });

  await check("375 px with taps: picking puts the sheet away, the faces are tapped, nothing runs off the side", async () => {
    const { context, page, tap } = await newPage("?testlab&test-hooks", 375);
    await startWithBox(page, true);
    await toTestLab(page);
    await setUpStudy(page, tap);
    await page.tap("[data-testlab=run]");
    await shownResult(page);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(wide <= 375, `the page is ${wide} px wide`);
    await pullShown(page, tap, 375);
    if (shots) await page.screenshot({ path: `${shots}/testlab-375.png` });
    await scopeOpensGuide(page, tap, 375);
    await exported(page, tap, 375);
    if (shots) await page.locator(".testlab-results-card").screenshot({ path: `${shots}/testlab-card-export-375.png` });
    // With a finger: the card's Front face button turns the view to the front, framed above the sheet, which stays open.
    await openPanel(page, "properties", tap);
    await page.locator(".testlab-results-card").scrollIntoViewIfNeeded();
    await showsFace(page, tap, "Front face", [20, 0, 10], [0, -1, 0], "testlab-face-front-375.png");
    await breaks(page, tap, "testlab-card-breaks-375.png");
    await context.close();
  });

  // Mesh (H4g): the 40 × 30 × 20 box by hand holds 24,000 mm³, and a 500th of that is a cube of ∛48 = 3.634 mm, finer
  // than the kernel's own half of 20: Normal's answer says about 3.63 mm apart; Fine sends half, 1.815 rounded down to
  // 1.81 mm, with more points; Coarse twice, 7.26. Each answer must still hold (factor near 100) and the page fit the window.
  for (const width of [1280, 375]) {
    await check(`${width} px: Mesh Fine and Coarse send the box's own size halved and doubled, said under How it was worked out (H4g)`, async () => {
      const { context, page, tap } = await newPage("?testlab&test-hooks", width);
      await startWithBox(page, width === 375);
      await toTestLab(page);
      await setUpStudy(page, width === 375 ? tap : false);
      const how = () => page.locator(".testlab-results-how p").last().textContent();
      const points = (words) => Number(/with ([\d,]+) points/.exec(words)[1].replace(/,/g, ""));
      const runIt = async () => {
        if (width === 375) await openPanel(page, "properties", tap);
        if (width === 375) await page.tap("[data-testlab=run]");
        else await page.click("[data-testlab=run]");
        await shownResult(page);
        return how();
      };
      const normal = await runIt();
      assert.match(normal, /^A mesh of [\d,]+ tetrahedra \(ten points each\) with [\d,]+ points, about 3\.63 mm apart/);
      if (width === 375) await openPanel(page, "properties", tap);
      await page.selectOption("select[name=mesh]", "fine");
      assert.match(await page.locator(".testlab-page-mesh .testlab-page-words").textContent(), /^Fine: half the usual size/);
      assert.equal(await page.locator(".testlab-results").count(), 0, "the result was for another mesh");
      if (shots) await page.locator(".testlab-page-mesh").screenshot({ path: `${shots}/testlab-mesh-fine-${width}.png` });
      const fine = await runIt();
      assert.match(fine, /^A fine mesh of [\d,]+ tetrahedra \(ten points each\) with [\d,]+ points, about 1\.81 mm apart/);
      assert.ok(points(fine) > points(normal), `Fine ${points(fine)} points against Normal's ${points(normal)}`);
      if (shots) await page.screenshot({ path: `${shots}/testlab-mesh-fine-page-${width}.png` });
      if (width === 375) await openPanel(page, "properties", tap);
      await page.selectOption("select[name=mesh]", "coarse");
      const coarse = await runIt();
      assert.match(coarse, /^A coarse mesh of [\d,]+ tetrahedra \(ten points each\) with [\d,]+ points, about 7\.26 mm apart/);
      assert.ok(points(coarse) < points(normal), `Coarse ${points(coarse)} points against Normal's ${points(normal)}`);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(wide <= width, `the page is ${wide} px wide`);
      await context.close();
    });
  }

  // Check the mesh (H4h): after a Normal Run the box's set-up is solved on Fine too (1.81 mm, as the Mesh choice's) and
  // the two biggest stresses (or pulls, when a pull sets the safety factor) compared: the panel says Settled or Not settled with both runs' numbers, the result above
  // unchanged, the study's own Mesh still Normal; no word of it suggests a change of shape (Ben's patent rule).
  for (const width of [1280, 375]) {
    await check(`${width} px: Check the mesh compares Normal with Fine and says whether the biggest stress settled (H4h)`, async () => {
      const { context, page, tap } = await newPage("?testlab&test-hooks", width);
      await startWithBox(page, width === 375);
      await toTestLab(page);
      await setUpStudy(page, width === 375 ? tap : false);
      if (width === 375) await openPanel(page, "properties", tap);
      if (width === 375) await page.tap("[data-testlab=run]");
      else await page.click("[data-testlab=run]");
      await shownResult(page);
      const factor = await page.locator(".testlab-results-factor-value").textContent();
      assert.match(await page.locator(".testlab-meshcheck-about").textContent(), /^Runs the test on two meshes, Normal and Fine/);
      if (width === 375) await page.locator("[data-testlab=check-mesh]").tap();
      else await page.click("[data-testlab=check-mesh]");
      await until(page, () => document.querySelector(".testlab-meshcheck[data-settles]") !== null || document.querySelector(".testlab-meshcheck-refused") !== null || /^Stopped/.test(document.querySelector(".testlab-page-status")?.textContent ?? ""), null, "the mesh check", 240000);
      assert.equal(await page.locator(".testlab-meshcheck-refused").count(), 0, await page.locator(".testlab-meshcheck").textContent());
      const verdict = await page.locator(".testlab-meshcheck-verdict").textContent();
      assert.match(verdict, /^(Sure: a finer check gives (the same safety factor, [\d.,]+|about the same safety factor: [\d.,]+, not [\d.,]+)\.|Less sure: a finer check gives a safety factor of [\d.,]+, not [\d.,]+\.)$/);
      // What moved by how much is behind Details; why it moved, when it did, is in sight.
      assert.equal(await page.locator(".testlab-meshcheck-moved").isVisible(), false);
      const moved = await page.locator(".testlab-meshcheck-moved").textContent();
      assert.match(moved, /^(Settled: the biggest (stress|pull) changed by [\d.]+% from Normal to Fine, within 5%\.|Not settled: the biggest (stress|pull) (rose|fell) [\d.]+% from Normal to Fine\.)$/);
      const why = await page.locator(".testlab-meshcheck > .testlab-meshcheck-why").allTextContents();
      if (moved.startsWith("Not settled")) assert.ok(why.some((w) => /held|corner|edge/.test(w)) && (await page.locator(".testlab-meshcheck-why").first().isVisible()), `the reason in sight: ${why}`);
      const lines = await page.locator(".testlab-meshcheck-lines li").allTextContents();
      assert.match(lines[0], /^Normal: [\d.,]+ MPa, [\d,]+ points about 3\.63 mm apart\. Fine: [\d.,]+ MPa, [\d,]+ points about 1\.81 mm apart\.$/);
      // H4i: when it didn't settle, the stress away from held faces and sharp inside corners, at 2 × Normal's 3.63 mm.
      if (moved.startsWith("Not settled")) assert.ok([...why, ...lines].some((l) => /^(More than 7\.26 mm from any held face or sharp inside corner, the stress (settled|didn't settle either): the biggest there is [\d.,]+ MPa on Fine, and |No point of the surface is more than 7\.26 mm from any held face or sharp inside corner on both meshes)/.test(l)), lines.join("\n"));
      for (const w of [verdict, moved, ...why, ...lines]) assert.doesNotMatch(w, /\b(fillets?|round(ed|ing|s)?|chamfers?|radius|thick(er|en)|reshape|add(ing)?|change it|try)\b/i);
      assert.equal(await page.locator(".testlab-meshcheck a").count(), 0, "no link in the check");
      assert.equal(await page.locator(".testlab-results-factor-value").textContent(), factor, "the Run's result stays as it was");
      await openMore(page);
      assert.equal(await page.locator("select[name=mesh]").inputValue(), "normal");
      if (shots) await page.locator(".testlab-meshcheck").screenshot({ path: `${shots}/testlab-meshcheck-${width}.png` });
      if (shots) await page.screenshot({ path: `${shots}/testlab-meshcheck-page-${width}.png` });
      // H4j: Show Fine's result puts the check's Fine run above (its card says so) and in the view; Back to your run
      // returns the Run's. Then the away line's Show turns the view to the amber dot.
      const press = async (sel) => (width === 375 ? page.locator(sel).tap() : page.click(sel));
      await press("[data-testlab=show-fine]");
      await until(page, () => document.querySelector(".testlab-results h3")?.textContent === "Fine result", null, "Fine's result shown");
      assert.match(await page.locator(".testlab-results-card").textContent(), /Fine, from Check the mesh \(not the run you made\)/);
      assert.equal(await page.locator("[data-testlab=show-fine]").textContent(), "Back to your run");
      if (shots) await page.screenshot({ path: `${shots}/testlab-meshcheck-fine-page-${width}.png` });
      if (shots) await page.locator(".testlab-results").screenshot({ path: `${shots}/testlab-meshcheck-fine-${width}.png` });
      let wide = await page.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(wide <= width, `the page is ${wide} px wide with Fine shown`);
      await press("[data-testlab=show-fine]");
      await until(page, () => document.querySelector(".testlab-results h3")?.textContent === "Result", null, "the Run's result back");
      assert.equal(await page.locator(".testlab-results-factor-value").textContent(), factor, "the Run's own result again");
      if ((await page.locator("[data-testlab=show-away]").count()) > 0) {
        await openFold(page, width === 375, ".testlab-meshcheck-details");
        await press("[data-testlab=show-away]");
        await page.waitForTimeout(900); // the glide
        if (shots) await page.screenshot({ path: `${shots}/testlab-meshcheck-away-${width}.png` });
      }
      wide = await page.evaluate(() => document.documentElement.scrollWidth);
      assert.ok(wide <= width, `the page is ${wide} px wide`);
      await context.close();
    });
  }

  // bug-reports #67: Tab after typing a load leaves the focus on the next control, though the panel is drawn again; and
  // Pick faces then Done picking with nothing changed leaves the result there, in the panel and the view.
  await check("1280 px: Tab after a typed load goes on to its unit; Done picking with nothing changed keeps the result (bug-reports #67)", async () => {
    const { context, page, tap } = await newPage("?testlab&test-hooks", 1280);
    await startWithBox(page, tap);
    await toTestLab(page);
    await setUpStudy(page, tap);
    await page.click(".testlab-page input[name=amount]");
    await page.keyboard.press("Control+A");
    await page.keyboard.type("4");
    await page.keyboard.press("Tab");
    await until(page, () => /^4 kg/.test(document.querySelector(".testlab-page-load .testlab-page-words")?.textContent ?? ""), null, "the load typed is kept");
    await until(page, () => document.querySelector("section[aria-label='TestLab study']")?.dataset.lookingUp !== "true", null, "looked up");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Load 1 unit");
    await press(page, "[data-testlab=run]", tap);
    await until(page, () => document.querySelector(".testlab-results") !== null, null, "Run's result", 120000);
    const coloured = () => Number(document.querySelector("[data-colour-map]")?.getAttribute("data-colour-map") ?? 0) > 0;
    await until(page, coloured, null, "the colour map drawn");
    const factor = await page.textContent(".testlab-results-factor-value");
    await press(page, "[data-testlab=pick-held]", tap);
    await page.waitForFunction(() => !(Number(document.querySelector("[data-colour-map]")?.getAttribute("data-colour-map") ?? 0) > 0));
    await press(page, "[data-testlab=pick-held]", tap);
    await until(page, coloured, null, "the colours back");
    assert.equal(await page.textContent(".testlab-results-factor-value"), factor);
    await context.close();
  });

  // H5a, the probe: after the Run a tap on the part reads the stress there in a label pinned to the spot; the top's edge
  // by the held front face (1 mm from it, well within one 10 mm element) says it is near a sharp spot, a spot on the top
  // 25 mm back from it doesn't; the labels follow the camera (Top view puts each where its spot is now on screen, worked
  // out from the camera as `at` does), stay inside the view and off the bottom bar; ✕ clears one; an edit clears all.
  for (const width of [1280, 375]) {
    await check(`${width} px: the probe reads the stress where the result is tapped, follows the camera, says when it is near a sharp spot (H5a)`, async () => {
      const { context, page, tap } = await newPage("?testlab&test-hooks", width);
      await startWithBox(page, tap);
      await toTestLab(page);
      await setUpStudy(page, tap);
      await press(page, "[data-testlab=run]", tap);
      await until(page, () => document.querySelector(".testlab-results") !== null, null, "Run's result", 120000);
      await until(page, () => Number(document.querySelector("[data-colour-map]")?.getAttribute("data-colour-map") ?? 0) > 0, null, "the colour map drawn");
      assert.equal(await page.locator(".testlab-probe-hint").textContent(), "Tap the part to read the number at that spot (up to 3). Half way up a bent side it can read several times too high, and on a twisted part up to about a quarter too low: a Fine mesh reads closer.");
      if (tap) await closePanels(page, tap);
      // The front face is held and barely moves near it, so the drawn spot is the tapped one to well under a pixel.
      const edge = [20, 1, 20];
      const middle = [32, 25, 20]; // 25 mm from the held front: far from it, and clear of the first label on a phone
      await at(page, edge, tap);
      await until(page, () => document.querySelectorAll(".testlab-probe").length === 1, null, "the first label");
      await at(page, middle, tap);
      await until(page, () => document.querySelectorAll(".testlab-probe").length === 2, null, "the second label");
      // A label is placed over its spot on the view's next drawn frame, not when it is added: wait for both to be placed
      // (read at once, a slow runner found the first with no place yet: merge queue of #934, 6 Dec).
      await until(page, () => [...document.querySelectorAll(".testlab-probe")].every((e) => Number.isFinite(parseFloat(e.style.left)) && Number.isFinite(parseFloat(e.style.top))), null, "both labels placed");
      const labels = () => page.locator(".testlab-probe").evaluateAll((els) => els.map((e) => {
        const r = e.getBoundingClientRect();
        return { probe: e.dataset.probe, value: e.querySelector(".testlab-probe-value")?.textContent, near: e.classList.contains("testlab-probe-near"), left: parseFloat(e.style.left), top: parseFloat(e.style.top), box: { left: r.left, right: r.right, top: r.top, bottom: r.bottom }, hidden: e.hidden };
      }));
      let got = await labels();
      assert.deepEqual(got.map((l) => [l.probe, l.near]), [["1", true], ["2", false]]);
      for (const l of got) assert.match(l.value, /^\d[\d.,]* MPa$/);
      if (shots) await page.screenshot({ path: `${shots}/testlab-probe-${width}.png` });
      // Placed at its spot on the canvas: the label's left/top is the spot in the view's pixels.
      const canvasBox = await page.locator("#viewport").boundingBox();
      const placedAt = async (p, l) => {
        const s = await screenOf(page, p);
        assert.ok(Math.abs(canvasBox.x + l.left - s.x) < 3 && Math.abs(canvasBox.y + l.top - s.y) < 3, `label at (${l.left}, ${l.top}) against the spot (${s.x - canvasBox.x}, ${s.y - canvasBox.y})`);
      };
      await placedAt(edge, got[0]);
      // Top view: each label moves with its spot.
      if (tap) await page.tap("[data-view=top]");
      else await page.click("[data-view=top]");
      await page.waitForTimeout(900); // the camera's move
      const moved = await labels();
      assert.ok(Math.hypot(moved[0].left - got[0].left, moved[0].top - got[0].top) > 5, "the label moved with the camera");
      await placedAt(edge, moved[0]);
      // Each label shown is inside the view and on top where it is; the bottom bar's controls stay on top of any label.
      const view = await page.locator("#viewport").boundingBox();
      for (const l of moved.filter((x) => !x.hidden)) assert.ok(l.box.left >= view.x - 1 && l.box.right <= view.x + view.width + 1, `label inside the view: ${JSON.stringify(l.box)}`);
      const onTop = await page.evaluate(() => [...document.querySelectorAll(".testlab-probe:not([hidden])")].map((e) => {
        const r = e.getBoundingClientRect();
        const top = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
        return top === e || e.contains(top);
      }));
      assert.ok(onTop.every(Boolean), `a label is covered: ${onTop}`);
      // A label dragged under the bottom bar (its spot moved there by hand) stays under it.
      const under = await page.evaluate(() => {
        const bar = document.querySelector("#viewport .view-controls");
        const label = document.querySelector(".testlab-probe:not([hidden])");
        if (!bar || !label) return "no bar or label";
        const b = bar.getBoundingClientRect();
        const v = document.querySelector("#viewport").getBoundingClientRect();
        const [left, top] = [label.style.left, label.style.top];
        label.style.left = `${(b.left + b.right) / 2 - v.left}px`;
        label.style.top = `${b.bottom - v.top + 12}px`; // the label sits above its spot: over the bar's middle
        const mid = document.elementFromPoint((b.left + b.right) / 2, (b.top + b.bottom) / 2);
        [label.style.left, label.style.top] = [left, top];
        return bar.contains(mid) ? "bar on top" : `covered by ${mid?.className}`;
      });
      assert.equal(under, "bar on top");
      if (shots) await page.screenshot({ path: `${shots}/testlab-probe-top-${width}.png` });
      // The list under the result says the whole sentence by the near one.
      await openPanel(page, "properties", tap);
      const items = await page.locator(".testlab-probe-list li").allTextContents();
      assert.match(items[0], /^1: .* MPa\. Near a sharp spot .*this number grows as the mesh gets finer/);
      if (shots) await page.locator(".testlab-probe-list").screenshot({ path: `${shots}/testlab-probe-list-${width}.png` });
      // ✕ on the list's first clears it from the view too.
      const x = page.locator(".testlab-probe-list li").first().locator(".testlab-probe-clear");
      if (tap) await x.tap();
      else await x.click();
      await until(page, () => [...document.querySelectorAll(".testlab-probe")].map((e) => e.dataset.probe).join() === "2", null, "probe 1 cleared");
      got = await labels();
      // A design edit: the part as it is now is shown, and the probes go.
      await toDesign(page);
      await pinProperties(page);
      await page.fill("#height", "35");
      await page.press("#height", "Enter");
      await until(page, () => document.querySelector("#volume")?.textContent === "42,000 mm³", null, "the box 35 high");
      await toTestLab(page);
      await until(page, () => document.querySelector(".testlab-page-state")?.dataset.stale === "true", null, "out of date");
      await until(page, () => document.querySelectorAll(".testlab-probe").length === 0 && !document.querySelector("#viewport [data-view-pins]"), null, "the probes gone");
      await context.close();
    });
  }

  // H5c: the load in lbf, aimed along the top's front edge tapped on the part (where the held front face meets the
  // pushed top), Flip, then at an angle typed; its arrow drawn in the view (three overlay lines: a shaft and a two-line
  // head); Run's card says the load that way; the panel fits at 1280 and 375 px (the tap above a phone's open sheet, R2c).
  for (const width of [1280, 375]) {
    await check(`${width} px: a load in lbf aimed along an edge tapped, flipped, then at an angle typed, its arrow drawn, Run says it (H5c)`, async () => {
      const { context, page, tap } = await newPage("?testlab&test-hooks", width);
      await startWithBox(page, tap);
      await toTestLab(page);
      await setUpStudy(page, tap);
      // Each stored before the next (a redraw between the keys and Enter threw the typing away once in CI at 375 px).
      await setStored(page, ".testlab-page input[name=amount]", "10");
      await setStored(page, ".testlab-page select[name=unit]", "lbf");
      // 10 lbf = 10 × 4.4482216152605 = 44.48 N; the 5 kg bag of flour weighs 49.03 N, and 44.48 is 0.91 of it.
      await until(page, () => document.querySelector(".testlab-page-load .testlab-page-words")?.textContent === "10 lbf (44.5 N) square into the face on 1 face", null, "the load in lbf");
      assert.match(await page.locator(".testlab-aim-size summary").textContent(), /^How big is that\? About the weight of a 5 kg bag of flour\.$/);
      await until(page, () => document.querySelector("#viewport")?.dataset.overlayPlaces === "points 0 lines 3", null, "the down arrow drawn");
      await page.selectOption(".testlab-page select[name=direction]", "edge");
      await hintShows(page, "Tap a straight edge for Load 1 to push along.", undefined, false);
      if (tap) await page.waitForTimeout(300); // the sheet sliding away
      await at(page, [20, 0, 20], tap); // the middle of the edge where the front (y = 0) meets the top (z = 20)
      await until(page, () => /^Pushes along the edge between (Front face and Top face|Top face and Front face)\.$/.test(document.querySelector(".testlab-aim-words")?.textContent ?? ""), null, "aimed along the edge");
      await until(page, () => document.querySelector("#viewport")?.dataset.overlayPlaces === "points 0 lines 3", null, "the edge's arrow drawn");
      if (shots) await page.screenshot({ path: `${shots}/testlab-aim-edge-${width}.png` });
      await press(page, "[data-testlab=aim-flip]", tap);
      await until(page, () => /, the other way\.$/.test(document.querySelector(".testlab-aim-words")?.textContent ?? ""), null, "flipped");
      await openPanel(page, "properties", tap);
      await page.selectOption(".testlab-page select[name=direction]", "angle");
      // The edge runs along X, so either way along it is 0° or 180° from +X, level.
      await until(page, () => /^Pushes level, towards [+−]X\.$/.test(document.querySelector(".testlab-aim-words")?.textContent ?? ""), null, "the angle starts where it pointed");
      // Typed and entered straight after each other, no retry: a redraw between the keys and Enter threw "-45" away once
      // in CI at 1280 px (16 Dec 2026); the page now keeps what is typed across a redraw (typed-carry.ts, merge review C4).
      await page.fill(".testlab-page input[name=around]", "30");
      await page.press(".testlab-page input[name=around]", "Enter");
      await page.fill(".testlab-page input[name=up]", "-45");
      await page.press(".testlab-page input[name=up]", "Enter");
      await until(page, () => document.querySelector(".testlab-aim-words")?.textContent === "Pushes 30° from +X towards +Y, 45° down.", null, "the angle typed");
      // The Properties panel and the page stay within the window with the angle boxes in.
      const fit = await page.evaluate(() => {
        const panel = document.querySelector(".testlab-page");
        const r = panel.getBoundingClientRect();
        return { spill: panel.scrollWidth - panel.clientWidth, left: r.left, right: r.right, page: document.documentElement.scrollWidth, width: innerWidth };
      });
      assert.ok(fit.spill <= 0 && fit.left >= 0 && fit.right <= fit.width && fit.page <= fit.width, `the panel fits: ${JSON.stringify(fit)}`);
      if (shots) await page.locator(".testlab-page-load").screenshot({ path: `${shots}/testlab-aim-angle-panel-${width}.png` });
      await press(page, "[data-testlab=run]", tap);
      await until(page, () => document.querySelector(".testlab-results") !== null || /^Not run|^Stopped/.test(document.querySelector(".testlab-page-status")?.textContent ?? ""), null, "Run's result", 120000);
      assert.equal(await status(page), "");
      await openPanel(page, "properties", tap);
      const setUp = await page.locator(".testlab-results-setup").evaluate((dl) => [...dl.children].map((e) => e.textContent));
      assert.equal(setUp[5], "10 lbf (44.5 N) 30° from +X towards +Y, 45° down on Top face");
      if (shots) await page.screenshot({ path: `${shots}/testlab-aim-run-${width}.png` });
      await context.close();
    });
  }

  // H5c3: the load's arrow dragged in the view, with a mouse at 1280 px and a finger at 375 px. The arrow stands on the
  // top face's middle pointing straight down (the angle starts where "down" points); it is grabbed 0.8 of the way to
  // its tip, so it turns on a sphere 0.8 × 60 px round its foot, on the side away from the camera (it pointed away at
  // the press). A target way is chosen clearly on that side (and not along the line of sight, so it shows), worked out here from the camera, 3° round and 2° down off
  // a whole 15° step so the snap shows, and the pointer moved to where that way's point on the sphere is on screen.
  // Let go, the angle boxes hold the step; the camera never moved (the drag isn't an orbit); one drag counted.
  for (const width of [1280, 375]) {
    await check(`${width} px: a load's arrow dragged ${width === 375 ? "by a finger" : "by the mouse"} aims it, snapped to 15°, the camera still (H5c3)`, async () => {
      const { context, page, tap } = await newPage("?testlab&test-hooks", width);
      await startWithBox(page, tap);
      await toTestLab(page);
      await setUpStudy(page, tap);
      await page.selectOption(".testlab-page select[name=direction]", "angle");
      await until(page, () => document.querySelector(".testlab-aim-words")?.textContent === "Pushes straight down.", null, "the angle starts straight down");
      assert.equal(await page.locator(".testlab-aim-drag").textContent(), "Or drag its arrow on the part: it turns in 15° steps and snaps to the axes.");
      // While Load 1's faces are being picked, the tap is for a face: no arrow until Done picking. (On a phone choosing
      // the material opened step 1, which ended picking, H5g3: Load 1's faces are picked again first.)
      if (tap) {
        await press(page, "[data-testlab=pick-load][aria-pressed=false]", tap);
        // The view is drawn again after the press (a look-up first): the arrow goes once it is.
        await until(page, () => (document.querySelector("#viewport").dataset.aimArrows ?? "") === "", null, "no arrow while picking again");
      }
      assert.equal(await page.evaluate(() => document.querySelector("#viewport").dataset.aimArrows ?? ""), "");
      await press(page, "[data-testlab=pick-load][aria-pressed=true]", tap);
      if (tap) await closePanels(page, tap);
      await until(page, () => /^\S+ [\d.]+,[\d.]+ [\d.]+,[\d.]+$/.test(document.querySelector("#viewport")?.dataset.aimArrows ?? ""), null, "one arrow to drag");
      const said = await page.evaluate(() => document.querySelector("#viewport").dataset.aimArrows);
      const [, f, t] = said.split(" ");
      const foot = f.split(",").map(Number), tip = t.split(",").map(Number);
      const cam = await page.evaluate(() => window.fissionTest.camera());
      const box = await page.locator("#viewport").boundingBox();
      // The foot back in the world: the ray from the camera through it meets the top face, z = 20.
      const forward = unit(sub(cam.target, cam.position));
      const right = unit(cross(forward, cam.up));
      const upward = cross(right, forward);
      const nx = (2 * (foot[0] - box.x)) / box.width - 1, ny = 1 - (2 * (foot[1] - box.y)) / box.height;
      const ray = forward.map((x, k) => x + nx * T * (box.width / box.height) * right[k] + ny * T * upward[k]);
      const footWorld = cam.position.map((x, k) => x + ((20 - cam.position[2]) / ray[2]) * ray[k]);
      // One pixel there is 2 d tan(22.5°) / height mm; the sphere 0.8 × 60 of them.
      const r = (0.8 * 60 * 2 * Math.hypot(...sub(footWorld, cam.position)) * T) / box.height;
      const way = (around, up) => [Math.cos((up * Math.PI) / 180) * Math.cos((around * Math.PI) / 180), Math.cos((up * Math.PI) / 180) * Math.sin((around * Math.PI) / 180), Math.sin((up * Math.PI) / 180)];
      // The far side: the sphere's outward way at the point leans along the line of sight to it (the ray leaves there).
      let best = null;
      for (let around = -165; around <= 180; around += 15)
        for (const up of [-45, -30, -15, 0, 15, 30]) {
          const d = way(around + 3, up - 2);
          const p = footWorld.map((x, k) => x + r * d[k]);
          const lean = dot(d, unit(sub(p, cam.position)));
          // Clearly on the far side (lean 0.3 or more) yet not looking along it, so the arrow is long on screen: nearest 0.4.
          if (lean >= 0.3 && (best === null || Math.abs(lean - 0.4) < Math.abs(best.lean - 0.4))) best = { around, up, p, lean };
        }
      assert.ok(best !== null, "a way clearly on the far side");
      const to = await screenOf(page, best.p);
      const from = [foot[0] + 0.8 * (tip[0] - foot[0]), foot[1] + 0.8 * (tip[1] - foot[1])];
      const steps = 12;
      const step = (k) => [from[0] + ((to.x - from[0]) * k) / steps, from[1] + ((to.y - from[1]) * k) / steps];
      const before = await page.evaluate(() => window.fissionTest.camera());
      if (!tap) {
        await page.mouse.move(...from);
        await until(page, () => (document.querySelector("#viewport").dataset.aimHot ?? "") !== "", null, "the arrow lit under the pointer");
        await page.mouse.down();
        for (let k = 1; k <= steps; k++) await page.mouse.move(...step(k));
        if (shots) await page.screenshot({ path: `${shots}/testlab-aim-drag-${width}.png` });
        await page.mouse.up();
      } else {
        const cdp = await page.context().newCDPSession(page);
        const touchAt = (type, [x, y]) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
        await touchAt("touchStart", from);
        for (let k = 1; k <= steps; k++) await touchAt("touchMove", step(k));
        if (shots) await page.screenshot({ path: `${shots}/testlab-aim-drag-${width}.png` });
        await touchAt("touchEnd", step(steps));
      }
      await until(page, () => Number(document.querySelector("#viewport").dataset.aimDrags ?? 0) >= 1, null, "the drag's end heard by the view");
      const want = { around: best.around === -180 ? 180 : best.around, up: best.up };
      await until(page, (w) => document.querySelector(".testlab-page input[name=around]")?.value === String(w.around) && document.querySelector(".testlab-page input[name=up]")?.value === String(w.up), want, `aimed ${JSON.stringify(want)}`);
      const after = await page.evaluate(() => window.fissionTest.camera());
      assert.ok(Math.hypot(...sub(after.position, before.position)) < 1e-9 && Math.hypot(...sub(after.target, before.target)) < 1e-9, "the camera stayed where it was");
      assert.equal(await page.evaluate(() => document.querySelector("#viewport").dataset.aimDrags), "1");
      // The arrow now stands along the way chosen: its tip on screen lies towards the target's.
      await until(page, (old) => (document.querySelector("#viewport")?.dataset.aimArrows ?? old) !== old, said, "the arrow redrawn along the new way");
      if (shots) await page.screenshot({ path: `${shots}/testlab-aim-dragged-${width}.png` });
      await context.close();
    });
  }

  await check("1280 px: 1,000 kg on the box says Would break, with no stress or bend past breaking on the card", async () => {
    const { context, page, tap } = await newPage("?testlab&test-hooks");
    await startWithBox(page);
    await toTestLab(page);
    await setUpStudy(page, tap);
    await breaks(page, tap, "testlab-card-breaks-1280.png");
  });
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
if (failed > 0) process.exit(1);
