// The click-count guard, expert tasks: the cleanest routes of someone who knows CAD, by shortcuts and typed sizes, with
// every preview switch on (?all) at 1366 × 700, each on a new design tab to the saved STL: a name tag, a bracket with
// two holes cut in each side, the same bracket joined from two plates, a hollow box with a lid, and the box's sketch resized from 60 to
// 70 mm. Each must be the right part (volumes by hand below) and take no more clicks and keys than its limit
// (EXPERT_LIMITS, packages/testing/src/click-guard.ts), so no change slows down the people who are quickest.
// (The deliberate breaks are in click-guard-jobs.mjs, on the same counter and judge.) Screenshots go to E2E_SHOTS when set. ONLY=<words> walks the
// tasks whose names hold them. Port 4877.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { preview } from "vite";
import { EXPERT_LIMITS, judgeWalk } from "../../../packages/testing/src/click-guard.ts";
import { chosen, launch, listenErrors } from "./browser.mjs";
import { Walker } from "./click-guard-lib.mjs";
import { gridSnapOn } from "./start.mjs";

const server = await preview({ preview: { port: 4877, strictPort: true }, logLevel: "error" });
const errors = [];
const shots = process.env.E2E_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

const pressed = (w, sel) => w.until(`${sel} pressed`, (s) => document.querySelector(s)?.getAttribute("aria-pressed") === "true", sel);

/** Every switch on, past the home screen; set-up, not counted: Snap to grid ticked in a sketch that Undo takes back, as an expert leaves it on. */
async function expert(browser, name) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 700 }, acceptDownloads: true });
  const page = await context.newPage();
  listenErrors(page, errors);
  await page.goto("http://localhost:4877/?all&test-hooks");
  await page.locator("#home-new").waitFor();
  await page.keyboard.press("Enter"); // New project
  await page.locator("#start-hint").waitFor();
  const w = new Walker(page, { shots: shots && `${shots}/click-guard-expert-${name.replaceAll(/\W+/g, "-")}` });
  await page.click("#create-sketch");
  await page.click("#sketch-plane-XY");
  await w.sketching();
  await gridSnapOn(page);
  await page.keyboard.press("Control+z");
  await w.until("the set-up sketch gone", () => document.querySelector("#viewport").dataset.sketching !== "true");
  return w;
}
/** Search's first entry for `words` (none: the last one used, Create sketch). */
async function search(w, words) {
  await w.key("s");
  await w.until("search open", () => document.activeElement?.matches("input[type=search], #command-search input, [role=combobox]"));
  if (words) await w.type(words);
  await w.key("Enter");
}
async function newTab(w, plane) {
  await w.press("#design-tabs-add");
  await w.page.locator("#start-hint").waitFor();
  await search(w);
  await w.press(`#sketch-plane-${plane}`);
  await w.sketching();
}
async function sketchOn(w, face) {
  await search(w);
  await w.at(face);
  await w.sketching();
}
async function rectangle(w, corner, width, height) {
  await w.key("r");
  await w.at(corner);
  await w.type(width);
  await w.key("Tab");
  await w.type(height);
  await w.key("Enter");
}
async function grid(w, mm) {
  await w.press("#sketch-grid");
  await w.key("Control+a");
  await w.type(mm);
  await w.key("Enter");
}
async function circles(w, mm, ...centres) {
  await w.key("c");
  await grid(w, mm);
  for (const c of centres) {
    await w.at(c);
    await w.type("5");
    await w.key("Enter");
  }
}
async function extrudeOpen(w) {
  await w.key("e");
  await w.until("Extrude open", () => document.getElementById("extrude-panel")?.hidden === false);
}
/** The Operation list, by its letter, then the region: that press shuts the list, which takes the letter's choice. */
async function operation(w, letter, value, region) {
  await w.press("#extrude-operation");
  await w.type(letter);
  await w.at(region);
  await w.until(`Operation ${value}`, (v) => document.getElementById("extrude-operation").value === v, value);
}
/** Enter as OK; the timeline then holds `steps`. */
async function ok(w, steps) {
  await w.extrudeReady();
  await w.key("Enter");
  await w.built(steps);
}
const stl = (w) => w.saves(() => search(w, "stl"));

const HOLE = Math.PI * 2.5 * 2.5;
// An L of 5 mm plates, (60 · 5 + 5 · 55) · 25 = 14,375, less four 5 mm holes through 5 mm, 4 · 98.17: 13,982.3 mm³
// (a saved hole is a polygon, up to 0.5 mm³ short of its circle; a missing hole would be 98 mm³ out).
const BRACKET = { size: [60, 25, 60], volume: 14375 - 4 * 5 * HOLE, off: 3 };

const TASKS = {
  // 60 × 20 × 3 with a 5 mm hole: (1200 − 19.635) · 3 = 3,541.1 mm³.
  "name tag": {
    volume: (1200 - HOLE) * 3, off: 0.3, size: [60, 20, 3],
    async make(w) {
      await newTab(w, "XY");
      await rectangle(w, [0, 0, 0], "60", "20");
      await circles(w, "2", [6, 10, 0]);
      await extrudeOpen(w);
      await w.type("3");
      await w.at([30, 10, 0]);
      await ok(w, 2);
    },
  },
  "bracket, two cuts": {
    ...BRACKET,
    async make(w) {
      await newTab(w, "XZ");
      await w.key("l");
      await w.wheel(400); // the 60 mm leg up fits
      await w.at([0, 0, 0]);
      for (const [aim, length] of [[[30, 0, 0], "60"], [[60, 0, 20], "5"], [[30, 0, 5], "55"], [[5, 0, 30], "55"], [[-20, 0, 58], "5"]]) {
        await w.aim(aim);
        await w.type(length);
        await w.key("Enter");
      }
      await w.at([0, 0, 0]);
      await extrudeOpen(w);
      await w.type("25");
      await ok(w, 2);
      const y = -12.5; // the front plane's outline goes towards the front
      let steps = 2;
      for (const [face, ...holes] of [[[50, y, 5], [20, y, 5], [45, y, 5]], [[5, y, 52], [5, y, 20], [5, y, 45]]]) {
        await sketchOn(w, face);
        await circles(w, "2.5", ...holes);
        await w.key("Escape");
        // Both holes in one Cut: Ctrl held for the second.
        await extrudeOpen(w);
        await w.type("-5");
        await w.at(holes[0]);
        await w.until("Cut chosen by itself", () => document.getElementById("extrude-operation").value === "cut");
        for (const hole of holes.slice(1)) await w.at(hole, { hold: "Control" });
        await w.until("both holes picked", (n) => document.getElementById("extrude-profile")?.textContent === `${n} selected`, holes.length);
        await ok(w, (steps += 2));
      }
    },
  },
  "bracket, joined": {
    ...BRACKET,
    async make(w) {
      await newTab(w, "XY");
      await rectangle(w, [0, 0, 0], "60", "25");
      await circles(w, "2.5", [20, 12.5, 0], [45, 12.5, 0]);
      await w.key("Escape");
      await extrudeOpen(w);
      await w.type("5");
      await w.at([30, 3, 0]);
      await ok(w, 2);
      await search(w);
      await w.press("#sketch-plane-YZ");
      await w.sketching();
      await w.wheel(650);
      await rectangle(w, [0, 0, 0], "25", "60");
      await circles(w, "2.5", [0, 12.5, 20], [0, 12.5, 45]);
      await w.key("Escape");
      await extrudeOpen(w);
      await w.type("5");
      await operation(w, "j", "join", [0, 3, 30]);
      await ok(w, 4);
    },
  },
  // Walls and floor 2 mm: 60 · 40 · 30 − 56 · 36 · 28 = 15,552, and the lid 60 · 40 · 2 = 4,800: 20,352 mm³.
  "box and lid": {
    volume: 20352, off: 0.01, size: [60, 40, 32],
    async make(w) {
      await newTab(w, "XY");
      await rectangle(w, [0, 0, 0], "60", "40");
      await extrudeOpen(w);
      await w.type("30");
      await ok(w, 2);
      await search(w, "shell");
      await w.until("Shell open", () => document.getElementById("shell-panel")?.hidden === false);
      await w.at([30, 20, 30]);
      await w.press("#shell-thickness");
      await w.key("Control+a");
      await w.type("2");
      await w.until("Shell's OK on", () => document.getElementById("shell-ok")?.disabled === false);
      await w.key("Enter");
      await w.built(3);
      await sketchOn(w, [1, 20, 30]);
      await w.key("r");
      await w.at([0, 0, 30]);
      await w.at([60, 40, 30]);
      await extrudeOpen(w);
      await w.type("2");
      await ok(w, 5);
    },
    // The lid was drawn on the box's corners, so it follows: 70 · 40 · 30 − 66 · 36 · 28 = 17,472, and 5,600: 23,072 mm³.
    then: {
      name: "resize 60 to 70", volume: 23072, off: 0.01, size: [70, 40, 32],
      async make(w) {
        await w.doublePress("#timeline li[data-item]");
        await w.sketching();
        await w.press("#sketch-tool-dimension");
        await pressed(w, "#sketch-tool-dimension");
        await w.at([30, 0, 0]);
        await w.until("the size box", () => document.activeElement?.matches("input"));
        await w.type("70");
        await w.key("Enter");
        await w.press("#finish-sketch");
        await w.built(5);
      },
    },
  },
};

let failed = false;
const report = (ok, line) => {
  if (!ok) failed = true;
  console.log(line);
};
function part(got, { size, volume, off }) {
  assert.deepEqual(got.bounds.map(([lo, hi]) => Math.round((hi - lo) * 1e3) / 1e3), size, "the part's size");
  assert.ok(Math.abs(got.volume - volume) <= off, `${got.volume} mm³, want ${volume}`);
}
async function walk(browser, name) {
  const w = await expert(browser, name);
  const task = TASKS[name];
  try {
    await task.make(w);
    part(await stl(w), task);
    let v = judgeWalk(name, w, EXPERT_LIMITS[name]);
    report(v.ok, v.line);
    if (task.then) {
      w.clicks = w.keys = 0;
      await task.then.make(w);
      v = judgeWalk(task.then.name, w, EXPERT_LIMITS[task.then.name]);
      report(v.ok, v.line);
      part(await stl(w), task.then);
    }
  } catch (e) {
    if (shots) await w.page.screenshot({ path: `${w.shots}-failed.png` });
    report(false, `FAIL ${name}: ${e.message}\n  after ${w.steps.slice(-3).join("; ")}`);
  } finally {
    await w.page.context().close();
  }
}

try {
  const names = Object.keys(TASKS).filter((n) => chosen(n));
  // All at once, as nothing is timed: a browser each, since one browser draws all its pages on one processor.
  await Promise.all(names.map(async (name) => {
    const browser = await launch();
    await walk(browser, name);
    await browser.close();
  }));
  report(errors.length === 0, `${errors.length ? "FAIL" : "PASS"} no page errors${errors.map((e) => `\n  ${e}`).join("")}`);
} finally {
  await new Promise((r) => server.httpServer.close(r));
}
if (failed) process.exit(1);
console.log("click guard, expert tasks: passed");
