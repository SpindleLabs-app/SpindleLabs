// Browser check of load cases (TestLab H5j1, behind ?testlab), in a real Chromium on the real kernel, at 1280 px with a
// mouse and 375 px with taps.
// - The 40 × 30 × 20 box from Design, PLA, held on its front face. Case 1: 10 N down on the top (chosen: a new load starts square into its face).
// - Add a load case: two buttons, Case 2 shown (pressed) and empty; the heading says "Study 1, Case 2"; Run's status says
//   "Case 2 pushes on nothing yet". Case 2: 10 N along +X on the top. Add another load case: Case 3 ("Both at once"),
//   both loads typed again (a combined case is a case of its own, never added up silently).
// - 1280: each case Run on the real kernel and its test file exported: the file's project holds the study as run (that
//   case's loads alone, no cases) and its loads as sent are that case's; the same mesh each time, and the solver is
//   linear, so Case 3's displacement at every point is Case 1's plus Case 2's to within 1e-6 of the biggest (the plan's
//   linearity test), and Case 1 shown again shows its own result again (H5j2: results are kept by case).
// - H5j2 Run all cases (both widths): one press runs every case on the real kernel; the list of every case's verdict is
//   worst first (lowest safety factor first), the worst shown and pressed; a tap on another shows its own result.
// - Remove this case on Both at once, then on Case 1: one case, Case 2's load the study's only one, no case buttons.
// - Nothing in the panel runs off its side; on a phone the case buttons fit a finger (44 px) and the bottom bar is clear.
// Screenshots: E2E_SHOTS=<dir> saves testlab-cases-{two,result,all}-{1280,375}.png.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { preview } from "vite";
import { launch, listenErrors } from "./browser.mjs";
import { openPanel, startWithBox } from "./start.mjs";
import { settled, stepsFollow } from "./testlab-step.mjs";
import { screenOf } from "./view-point.mjs";

const PORT = 4997;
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
const status = (page) => page.evaluate(() => document.querySelector(".testlab-page-status")?.textContent ?? "(no page)");
const state = (page) => page.evaluate(() => document.querySelector(".testlab-page-state")?.textContent ?? "(no state line)");
const until = (page, fn, arg, what, timeout = 15000) => page.waitForFunction(fn, arg, { timeout }).catch(async () => assert.fail(`${what}: timed out (status: "${await status(page)}")`));
const shot = async (page, name, width) => shots && (await page.screenshot({ path: `${shots}/testlab-cases-${name}-${width}.png` }));

/** Clicks or taps world point `p`, failing when anything but the view's canvas is on top there. */
async function at(page, p, tap) {
  if (tap) await page.waitForTimeout(300); // the sheet sliding away
  const s = await screenOf(page, p);
  const on = await page.evaluate(([x, y]) => {
    const e = document.elementFromPoint(x, y);
    return e?.tagName === "CANVAS" && e.closest("#viewport") ? "canvas" : e ? e.id || e.className || e.tagName : "nothing";
  }, [s.x, s.y]);
  if (on !== "canvas") throw new Error(`[${p}] is under ${on} on screen, not the canvas`);
  if (tap) await page.touchscreen.tap(s.x, s.y);
  else await page.mouse.click(s.x, s.y);
}

const press = async (page, sel, tap) => {
  await openPanel(page, "properties", tap);
  if (tap) await page.tap(sel);
  else await page.click(sel);
};
const heading = (page) => page.evaluate(() => document.querySelector("section[aria-label='TestLab study'] h2")?.textContent);
const cases = (page) => page.evaluate(() => [...document.querySelectorAll(".testlab-case")].map((b) => `${b.textContent}${b.getAttribute("aria-pressed") === "true" ? "*" : ""}`));
const verdictOrder = (page) => page.evaluate(() => [...document.querySelectorAll(".testlab-case-verdict-name")].map((e) => e.textContent));
const loadWords = (page) => page.evaluate(() => [...document.querySelectorAll(".testlab-page-load .testlab-page-words")].map((p) => p.textContent));

/** Adds a 10 N load on the top of the case shown, pushing `direction`. */
async function topLoad(page, tap, direction) {
  const before = (await loadWords(page)).length;
  await press(page, "[data-testlab=add-load]", tap);
  await at(page, [20, 15, 20], tap); // the top's middle
  await openPanel(page, "properties", tap);
  await until(page, (n) => document.querySelectorAll(".testlab-page-load").length === n + 1 && document.querySelectorAll(".testlab-page-load")[n].querySelector("li")?.textContent?.startsWith("Top face"), before, "the top pushed");
  await press(page, "[data-testlab=pick-load][aria-pressed=true]", tap); // Done picking
  // A new load starts square into its face (11 Dec); any other way is chosen.
  if (direction !== "into") {
    await page.locator(".testlab-page-load").nth(before).locator("select[name=direction]").selectOption(direction);
  }
  const said = { into: "square into the face", down: "down", "+x": "along +X" }[direction];
  await until(page, ([n, d]) => document.querySelectorAll(".testlab-page-load .testlab-page-words")[n]?.textContent === `10 N ${d} on 1 face`, [before, said], "the load in words");
}

/** Nothing in the panel runs off its side; on a phone the case controls fit a finger; with the sheet away the foot's bars are clear. */
async function fits(page, what) {
  const r = await page.evaluate(() => {
    const panel = document.querySelector("section[aria-label='TestLab study']");
    const p = panel.getBoundingClientRect();
    const small = innerWidth < 640 ? [...document.querySelectorAll(".testlab-cases button, .testlab-cases input, [data-testlab=add-case], [data-testlab=run-all], .testlab-case-verdict")].filter((e) => e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().height < 44).map((e) => e.textContent || e.className) : [];
    return { spill: panel.scrollWidth - panel.clientWidth, left: p.left, right: p.right, width: innerWidth, wide: document.documentElement.scrollWidth, small };
  });
  assert.ok(r.spill <= 0 && r.left >= 0 && r.right <= r.width && r.wide <= r.width, `${what}: the panel fits: ${JSON.stringify(r)}`);
  assert.deepEqual(r.small, [], `${what}: case controls under 44 px on a phone`);
  const bars = await page.evaluate(() =>
    ["#undo", "#redo", "#timeline", "#viewport .view-controls"].map((sel) => {
      const bar = document.querySelector(sel);
      if (bar === null) return { sel, shown: false };
      const b = bar.getBoundingClientRect();
      const shown = b.width > 0 && b.height > 0 && getComputedStyle(bar).visibility !== "hidden";
      const mid = shown ? document.elementFromPoint((b.left + b.right) / 2, Math.min(b.bottom - 2, (b.top + b.bottom) / 2)) : null;
      return { sel, shown, bottom: b.bottom, height: innerHeight, onTop: shown && (mid === bar || bar.contains(mid)) };
    }),
  );
  assert.ok(bars.some((b) => b.shown), `${what}: no bottom bar shown`);
  for (const b of bars.filter((b) => b.shown)) assert.ok(b.bottom <= b.height + 0.5 && b.onTop, `${what}: ${b.sel} on screen and uncovered: ${JSON.stringify(b)}`);
}

/** Runs the case shown on the real kernel and exports its test file, read back. */
async function runAndExport(page, tap) {
  await press(page, "[data-testlab=run]", tap);
  await until(page, () => document.querySelector(".testlab-results-card") !== null, null, "the result", 180000);
  await openPanel(page, "properties", tap);
  const button = page.locator(".testlab-results-card [data-testlab=export-file]");
  await button.scrollIntoViewIfNeeded();
  const [download] = await Promise.all([page.waitForEvent("download"), tap ? button.tap() : button.click()]);
  return JSON.parse(readFileSync(await download.path(), "utf8"));
}

async function loadCases(width) {
  const phone = width < 640;
  const tap = phone;
  const context = await browser.newContext({ viewport: { width, height: phone ? 760 : 800 }, ...(phone && { hasTouch: true, isMobile: true }) });
  const page = await context.newPage();
  stepsFollow(page); // H5g3: a press on a set-up control opens its step first on a phone
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  // While window.__e2eKernelHeld is a list, messages to the kernel's worker wait in it (as on a slow machine).
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (...args) {
      if (Array.isArray(window.__e2eKernelHeld)) window.__e2eKernelHeld.push([{ postMessage: (...a) => send.apply(this, a) }, args]);
      else send.apply(this, args);
    };
  });
  listenErrors(page, errors);
  await page.goto(`${url}?testlab&test-hooks#design`);
  await startWithBox(page, tap);
  await page.evaluate(() => (location.hash = "#simulate"));
  await until(page, () => document.querySelector("[data-testlab=situation-skip]") !== null, null, "What is it for? offered");
  await press(page, "[data-testlab=situation-skip]", tap);
  await until(page, () => document.querySelector("section[aria-label='TestLab study'] h2")?.textContent === "Study 1: static stress", null, "Study 1");
  await openPanel(page, "properties", tap);
  await page.selectOption(".testlab-page select[name=material]", "pla");
  await press(page, "[data-testlab=pick-held]", tap);
  await at(page, [20, 0, 10], tap); // the front face's middle
  await openPanel(page, "properties", tap);
  await until(page, () => document.querySelector(".testlab-page-held li")?.textContent?.startsWith("Front face"), null, "the front held");
  await press(page, "[data-testlab=pick-held]", tap); // Done picking

  // Case 1 (the study's one case so far): 10 N down. No case buttons yet.
  await topLoad(page, tap, "down");
  assert.deepEqual(await cases(page), []);

  // Add a load case: Case 1 keeps the load, Case 2 is shown and empty, and Run says so.
  await press(page, "[data-testlab=add-case]", tap);
  await until(page, () => document.querySelectorAll(".testlab-case").length === 2, null, "two cases");
  assert.deepEqual(await cases(page), ["Case 1", "Case 2*"]);
  assert.equal(await heading(page), "Study 1, Case 2: static stress");
  assert.deepEqual(await loadWords(page), []);
  assert.match(await status(page), /Case 2 pushes on nothing yet: add a load to it, or remove the case\./);
  await topLoad(page, tap, "+x");
  await shot(page, "two", width);
  await fits(page, "two cases");

  // Case 3, "Both at once": both loads typed in again. The press draws the panel, and the look-up after it draws it
  // afresh: with the kernel's messages held, as a slow machine holds them, the cursor is put in the name box before
  // that second draw and is still in it after, so what is typed then is the name (it went nowhere once).
  await page.evaluate(() => (window.__e2eKernelHeld = []));
  await press(page, "[data-testlab=add-case]", tap);
  await until(page, () => document.querySelectorAll(".testlab-case").length === 3, null, "three cases");
  await openPanel(page, "properties", tap);
  await page.locator("[data-testlab=case-name]").selectText();
  const first = await page.$("[data-testlab=case-name]");
  await page.evaluate(() => {
    const held = window.__e2eKernelHeld;
    window.__e2eKernelHeld = null;
    for (const [worker, args] of held) worker.postMessage(...args);
  });
  await settled(page);
  assert.equal(await first.evaluate((b) => b.isConnected), false, "the panel was drawn afresh, the name box a new one");
  await page.keyboard.insertText("Both at once");
  await page.press("[data-testlab=case-name]", "Enter");
  await until(page, () => document.querySelector("section[aria-label='TestLab study'] h2")?.textContent === "Study 1, Both at once: static stress", null, "Case 3 renamed");
  await topLoad(page, tap, "down");
  await topLoad(page, tap, "+x");
  assert.deepEqual(await cases(page), ["Case 1", "Case 2", "Both at once*"]);

  if (!phone) {
    // Each case Run on the real kernel, its file read back.
    const files = [];
    for (const [i, name] of ["Case 1", "Case 2", "Both at once"].entries()) {
      await press(page, `.testlab-case >> nth=${i}`, tap);
      await until(page, (n) => document.querySelector("section[aria-label='TestLab study'] h2")?.textContent === `Study 1, ${n}: static stress`, name, `${name} shown`);
      assert.equal(await state(page), "Not run yet.", `${name}: a result is the case's it was run for`);
      const file = await runAndExport(page, tap);
      const study = file.project.workspaces.simulate.studies.find((s) => s.id === file.studyId);
      assert.equal(study.cases, undefined, `${name}: the file's study is the case as run, with no cases`);
      assert.ok(study.loads.every((l) => l.case === undefined), `${name}: its loads carry no case`);
      assert.equal(study.loads.length, i === 2 ? 2 : 1, `${name}: its own loads only`);
      assert.equal(file.sent.loads.length, study.loads.length);
      files.push(file);
    }
    await shot(page, "result", width);
    // Down is −Z, +X along X: 10 N each, as sent.
    const total = (f) => f.sent.loads.reduce((t, l) => t.map((x, k) => x + l.force[k]), [0, 0, 0]);
    assert.deepEqual(total(files[0]).map((x) => Math.round(x * 1e9) / 1e9), [0, 0, -10]);
    assert.deepEqual(total(files[1]).map((x) => Math.round(x * 1e9) / 1e9), [10, 0, 0]);
    assert.deepEqual(total(files[2]).map((x) => Math.round(x * 1e9) / 1e9), [10, 0, -10]);
    // The same part and mesh each time: the same points.
    const [a, b, both] = files.map((f) => f.answer);
    assert.equal(a.points.length, both.points.length);
    assert.deepEqual(a.points, b.points);
    assert.deepEqual(a.points, both.points);
    // Linear: Both at once bends each point by Case 1's plus Case 2's.
    let worst = 0;
    for (let k = 0; k < both.displacement.length; k++) worst = Math.max(worst, Math.abs(both.displacement[k] - a.displacement[k] - b.displacement[k]));
    assert.ok(both.maxDisplacement > 0 && worst <= 1e-6 * both.maxDisplacement, `superposition off by ${worst} mm of ${both.maxDisplacement} mm`);
    // Back to Case 1: its own result again (H5j2), with no new run.
    await press(page, ".testlab-case >> nth=0", tap);
    assert.equal(await state(page), "Up to date with the design.");
    const row = await page.evaluate(() => [...document.querySelectorAll(".testlab-case-verdict")].find((b) => b.querySelector(".testlab-case-verdict-name").textContent === "Case 1")?.querySelector(".testlab-case-verdict-factor")?.textContent);
    assert.equal(`Safety factor ${await page.locator(".testlab-results-factor-value").textContent()}`, row);
    // The list has all three, worst first.
    assert.deepEqual(await verdictOrder(page), [...files.entries()].sort((x, y) => (x[1].answer.safetyFactor ?? Infinity) - (y[1].answer.safetyFactor ?? Infinity) || x[0] - y[0]).map(([i]) => ["Case 1", "Case 2", "Both at once"][i]));
  }

  // H5j2: Run all cases, one press, on the real kernel: every case worked out, the list worst first, the worst shown.
  // Every case already has a verdict from the runs above, and Run all first awaits the view before its run begins, so
  // "no Cancel and three verdicts" is also true just before the run starts (CI, 16 Dec 2026: read too early, the worst
  // was not yet shown). A watcher notes when the run's Cancel button appears, even briefly; done = it came and went.
  await page.evaluate(() => {
    window.__runAllBegan = false;
    const seen = () => document.querySelector("[data-testlab=cancel]") !== null && (window.__runAllBegan = true);
    window.__runAllWatch?.disconnect();
    window.__runAllWatch = new MutationObserver(seen);
    window.__runAllWatch.observe(document.body, { childList: true, subtree: true });
  });
  await press(page, "[data-testlab=run-all]", tap);
  await until(page, () => window.__runAllBegan === true && document.querySelector("[data-testlab=cancel]") === null && document.querySelectorAll(".testlab-case-verdict[data-band]:not([data-band=none])").length === 3, null, "every case run", 300000);
  await page.evaluate(() => window.__runAllWatch.disconnect());
  assert.equal(await status(page), "");
  const order = await page.evaluate(() => [...document.querySelectorAll(".testlab-case-verdict")].map((b) => ({ name: b.querySelector(".testlab-case-verdict-name").textContent, factor: b.querySelector(".testlab-case-verdict-factor").textContent, pressed: b.getAttribute("aria-pressed") })));
  const numberOf = (f) => (f === "Safety factor none" ? Infinity : f === "Safety factor over 1,000" ? 1000.5 : Number(f.replace("Safety factor ", "").replace(/,/g, "")));
  for (let i = 1; i < order.length; i++) assert.ok(numberOf(order[i - 1].factor) <= numberOf(order[i].factor), `worst first: ${JSON.stringify(order)}`);
  assert.equal(order[0].pressed, "true");
  assert.equal(await heading(page), `Study 1, ${order[0].name}: static stress`);
  assert.equal(await state(page), "Up to date with the design.");
  await shot(page, "all", width);
  await fits(page, "every case run");
  // A tap on the last shows its own result, no run.
  await press(page, ".testlab-case-verdict >> nth=2", tap);
  await until(page, (n) => document.querySelector("section[aria-label='TestLab study'] h2")?.textContent === `Study 1, ${n}: static stress`, order[2].name, "the last case shown");
  assert.equal(`Safety factor ${await page.locator(".testlab-results-factor-value").textContent()}`, order[2].factor);

  // Remove this case on Both at once: Case 1 is shown next; removed too, Case 2 is the one case left, its load the
  // study's only one, and no case buttons.
  await press(page, ".testlab-case >> nth=2", tap);
  await press(page, "[data-testlab=remove-case]", tap);
  await until(page, () => document.querySelectorAll(".testlab-case").length === 2, null, "two cases left");
  assert.deepEqual(await cases(page), ["Case 1*", "Case 2"]);
  await press(page, "[data-testlab=remove-case]", tap);
  await until(page, () => document.querySelector(".testlab-cases") === null, null, "one case: no case buttons");
  assert.equal(await heading(page), "Study 1: static stress");
  assert.deepEqual(await loadWords(page), ["10 N along +X on 1 face"]);
  await fits(page, "one case again");
  await context.close();
}

try {
  await check("1280 mouse: three load cases, each run on the real kernel; Both at once is Case 1 plus Case 2 at every point", () => loadCases(1280));
  await check("375 taps: the same set-up in the What pushes step, buttons for a finger, the bottom bar clear", () => loadCases(375));
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
if (failed > 0) process.exit(1);
