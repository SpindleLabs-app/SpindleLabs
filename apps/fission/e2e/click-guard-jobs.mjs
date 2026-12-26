// The click-count guard, beginner jobs: a first visit on the plain address makes a name tag, a box with a lid, a shelf
// bracket and a sign by the buttons on screen, and saves the STL, at 1366 × 700 with a mouse and at 393 × 760, 320 × 568
// and 393 × 460 (a phone's keyboard up) with taps. Each must be the right part (volumes by hand below), take no more
// clicks and keys than its limit, and show no new fault on any screen on the way: a button lying under something, a
// target too small for a finger, a card over the shape (limits and known faults: packages/testing/src/click-guard.ts).
// Deliberate breaks: a needless click, a stylesheet that lays Start here over the Browser's buttons, one that shrinks a button.
// Screenshots go to E2E_SHOTS when set; ONLY=<words> walks the jobs whose names hold them. Port 4878.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { preview } from "vite";
import { JOB_LIMITS, KNOWN_FAULTS, SCREENS, judgeFaults, judgeWalk } from "../../../packages/testing/src/click-guard.ts";
import { chosen, launch, listenErrors } from "./browser.mjs";
import { Walker } from "./click-guard-lib.mjs";

const server = await preview({ preview: { port: 4878, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4878/";
const errors = [];
const shots = process.env.E2E_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

/** A first visit's blank design, from the landing page's Start; `css` is a stylesheet added to the app. */
async function firstVisit(browser, screen, name, css) {
  const { width, height, finger } = SCREENS[screen];
  const context = await browser.newContext({ landing: true, viewport: { width, height }, hasTouch: finger, isMobile: finger, acceptDownloads: true });
  const page = await context.newPage();
  listenErrors(page, errors);
  await page.goto(url);
  await page.waitForFunction(() => document.getElementById("workspace")?.getAttribute("aria-busy") !== "true", null, { timeout: 60000 });
  await (finger ? page.tap("#landing a.landing-action-main") : page.click("#landing a.landing-action-main"));
  await page.locator("#start-path").waitFor();
  await page.goto(`${url}?test-hooks#design`); // the camera, to aim by; Start here is remembered
  await page.locator("#start-path").waitFor();
  if (css) await page.addStyleTag({ content: css });
  return new Walker(page, { tap: finger, finger: finger && screen !== "phone, keyboard up", shots: shots && `${shots}/click-guard-${width}x${height}-${name.replaceAll(" ", "-")}` });
}

async function firstSketch(w) {
  await w.press("#start-path-quick", "#start-path-sketch");
  await w.press("#float-plane-XY", "#sketch-plane-XY");
  await w.sketching();
}
/** A new sketch on the face `spots` lie on: the first of them nothing covers, as a person presses the bit they can see. */
async function sketchOn(w, ...spots) {
  await w.press("#create-sketch");
  let face = spots[0];
  for (const p of spots) if ((await w.spot(p)).over === null) { face = p; break; }
  await w.at(face);
  await w.sketching();
}
async function rectangle(w, corner, width, height) {
  await w.press("#sketch-tool-rectangle");
  await w.at(corner);
  if (w.tap) await w.press("#sketch-type");
  await w.type(width);
  await (w.tap ? w.press("#typed-height") : w.key("Tab"));
  await w.type(height);
  await w.key("Enter");
}
async function circle(w, centre, diameter) {
  await w.press("#sketch-tool-circle");
  await w.at(centre);
  if (w.tap) await w.press("#sketch-type");
  await w.type(diameter);
  await w.key("Enter");
}
/** Snap to grid on at `mm`: the box starts at 10, rubbed out a digit at a time. */
async function snapTo(w, mm) {
  if (w.tap) await w.press("#properties-toggle");
  await w.press("#sketch-grid");
  for (const k of ["End", "Backspace", "Backspace"]) await w.key(k);
  await w.type(mm);
  await w.press("#sketch-grid-snap");
  if (w.tap) await w.press("#properties-toggle");
}
/** Extrudes the open sketch; `region` is pressed when it has several. */
async function extrude(w, mm, region) {
  await w.press("#start-path-quick", "#start-path-extrude", "#float-extrude", "#extrude");
  if (region) await w.at(region);
  // The sheet opens by itself; a tap on the view for the region put it away.
  if (w.tap && (await w.page.getAttribute("#properties-toggle", "aria-expanded")) !== "true") await w.press("#properties-toggle");
  await w.press("#extrude-distance");
  await w.type(mm);
  await w.extrudeReady();
  await w.press("#extrude-ok", "#float-finish");
}
const save = (w) => w.saves(() => w.press("#start-path-quick", "#start-path-export", "#tool-export_stl"));

/** A 5 mm hole. In the saved STL it is a polygon, up to 0.5 mm³ short of its circle through 5 mm; a hole missed would be 58 mm³ out or more. */
const HOLE = Math.PI * 2.5 * 2.5;

const JOBS = {
  // 60 × 20 × 3 with a 5 mm hole: (1200 − 19.635) · 3 = 3,541.1 mm³.
  "name tag": {
    size: [60, 20, 3], volume: (1200 - HOLE) * 3, off: 0.3,
    async make(w, extra) {
      w.shape = [[30, 10, 0]];
      await firstSketch(w);
      await rectangle(w, [0, 0, 0], "60", "20");
      if (extra) await w.press("#sketch-tool-rectangle");
      await circle(w, [10, 10, 0], "5");
      await extrude(w, "3", [40, 10, 0]);
      await w.built(2);
    },
  },
  // Floor 60 · 40 · 2 = 4,800, walls 5 mm thick (2400 − 50 · 30) · 28 = 25,200, lid 4,800: 34,800 mm³ in three touching pieces.
  "box with a lid": {
    size: [60, 40, 32], volume: 34800, off: 0.01, corner: [5, 5, 2],
    async make(w) {
      w.shape = [[30, 20, 0]];
      await firstSketch(w);
      await rectangle(w, [0, 0, 0], "60", "40");
      await extrude(w, "2");
      await w.built(2);
      w.shape = [[30, 20, 2]];
      await sketchOn(w, [30, 20, 2]);
      await snapTo(w, "5");
      await rectangle(w, [0, 0, 2], "60", "40");
      await rectangle(w, [5, 5, 2], "50", "30");
      await extrude(w, "28", [30, 2.5, 2]);
      await w.built(4);
      w.shape = [[30, 2.5, 30]];
      await sketchOn(w, [30, 2.5, 30], [57.5, 20, 30], [57.5, 35, 30]);
      await rectangle(w, [0, 0, 30], "60", "40");
      await extrude(w, "2");
      await w.built(6);
    },
  },
  // A flat leg 60 · 30 · 5 with two holes, 9,000 − 2 · 19.635 · 5 = 8,803.65, and a leg up 5 · 30 · 55 = 8,250: 17,053.65 mm³.
  "shelf bracket": {
    size: [60, 30, 60], volume: 17250 - 10 * HOLE, off: 1, corner: [5, 30, 60],
    async make(w) {
      w.shape = [[30, 5, 0]];
      await firstSketch(w);
      await snapTo(w, "5");
      await rectangle(w, [0, 0, 0], "60", "30");
      await circle(w, [20, 15, 0], "5");
      await circle(w, [45, 15, 0], "5");
      await extrude(w, "5", [30, 5, 0]);
      await w.built(2);
      w.shape = [[30, 5, 5]];
      await sketchOn(w, [30, 5, 5]);
      await rectangle(w, [0, 0, 5], "5", "30");
      await extrude(w, "55");
      await w.built(4);
    },
  },
  // 180 × 70 × 3 with two 5 mm holes 10 mm in from the top corners: (12600 − 2 · 19.635) · 3 = 37,682.2 mm³.
  sign: {
    size: [180, 70, 3], volume: (12600 - 2 * HOLE) * 3, off: 0.6,
    async make(w) {
      w.shape = [[90, 35, 0]];
      await firstSketch(w);
      await rectangle(w, [0, 0, 0], "180", "70");
      await w.press("[data-view=fit]");
      await snapTo(w, "10");
      await circle(w, [10, 60, 0], "5");
      await circle(w, [170, 60, 0], "5");
      await extrude(w, "3", [90, 35, 0]);
      await w.built(2);
    },
  },
};

let failed = false;
const report = (ok, line) => {
  if (!ok) failed = true;
  console.log(line);
};

/** Walks `job`: its walker (counts and faults) and, unless it broke off, its judged part. */
async function walk(browser, screen, name, { extra = false, css } = {}) {
  const w = await firstVisit(browser, screen, name, css);
  try {
    const job = JOBS[name];
    await job.make(w, extra);
    const got = await save(w);
    assert.deepEqual(got.bounds.map(([lo, hi]) => [Math.round(lo * 1e3) / 1e3, Math.round(hi * 1e3) / 1e3]), job.size.map((n) => [0, n]), "the part's size");
    assert.ok(Math.abs(got.volume - job.volume) <= job.off, `${got.volume} mm³, want ${job.volume}`);
    if (job.corner) assert.ok(got.has(job.corner), `a corner at ${job.corner}`);
    return w;
  } catch (e) {
    if (shots) await w.page.screenshot({ path: `${w.shots}-failed.png` });
    throw new Error(`${e.message}\n  after ${w.steps.slice(-3).join("; ")}`);
  } finally {
    await w.page.context().close();
  }
}

const names = Object.keys(JOBS).filter((n) => chosen(n));
const all = names.length === Object.keys(JOBS).length;
try {
  // The screens at once, as nothing is timed: a browser each, since one browser draws all its pages on one processor.
  const run = async (screen) => {
    const browser = await launch();
    const faults = new Map();
    for (const name of names) {
      try {
        const w = await walk(browser, screen, name);
        const v = judgeWalk(`${name}, ${screen}`, w, JOB_LIMITS[name]?.[screen]);
        report(v.ok, v.line);
        for (const [f, step] of w.faults) if (!faults.has(f)) faults.set(f, `${name}: ${step}`);
      } catch (e) {
        report(false, `FAIL ${name}, ${screen}: ${e.message}`);
      }
    }
    const { fresh, gone } = judgeFaults(faults.keys(), KNOWN_FAULTS[screen]);
    report(fresh.length === 0, `${fresh.length ? "FAIL" : "PASS"} ${screen}: no new fault on screen${fresh.map((f) => `\n  ${f} (${faults.get(f)})`).join("")}`);
    if (gone.length && all) console.log(`  no longer seen on ${screen}, strike off in click-guard.ts: ${gone.join("; ")}`);
    await browser.close();
  };
  await Promise.all(Object.keys(SCREENS).map(run));

  if (all) {
    // The breaks, each on the shortest job.
    const browsers = await Promise.all([launch(), launch(), launch()]);
    const [extra, laid, shrunk] = await Promise.all([
      walk(browsers[0], "laptop", "name tag", { extra: true }),
      walk(browsers[1], "laptop", "name tag", { css: "#start-path { left: 0 !important; top: 0 !important; width: 400px !important; height: 320px !important; right: auto !important; bottom: auto !important; transform: none !important; z-index: 999 }" }),
      walk(browsers[2], "phone", "name tag", { css: "#sketch-tool-circle { min-width: 0 !important; width: 24px !important }" }),
    ]);
    await Promise.all(browsers.map((b) => b.close()));
    const caught = (what, ok, seen) => report(ok, `${ok ? "the break" : "FAIL the break"} "${what}" is ${ok ? "caught" : "not caught"}: ${seen}`);
    const over = judgeWalk("name tag, laptop", extra, JOB_LIMITS["name tag"]?.laptop);
    caught("one needless click", !over.ok && /1 more click\(s\)/.test(over.line), over.line);
    const covers = judgeFaults(laid.faults.keys(), KNOWN_FAULTS.laptop).fresh;
    caught("Start here over the Browser", covers.some((f) => /^covered: .* under #start-path$/.test(f)), covers.join("; "));
    const small = judgeFaults(shrunk.faults.keys(), KNOWN_FAULTS.phone).fresh;
    caught("a 24 px button", small.length === 1 && small[0] === "small: #sketch-tool-circle", small.join("; "));
  }
  report(errors.length === 0, `${errors.length ? "FAIL" : "PASS"} no page errors${errors.map((e) => `\n  ${e}`).join("")}`);
} finally {
  await new Promise((r) => server.httpServer.close(r));
}
if (failed) process.exit(1);
console.log("click guard, beginner jobs: passed");
