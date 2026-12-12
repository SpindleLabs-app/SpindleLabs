// Browser check of Ben's two TestLab asks of 11 Dec, behind ?testlab, in a real Chromium on the real kernel, at 1280 px
// with a mouse and 375 × 667 with taps, in the light theme and the dark:
// - A new load starts square into the face: Add load, the direction select reads "square into the face", first.
// - Run shows a progress bar, not a line of words: every state the bar showed is recorded as it changed (a
//   MutationObserver from the page's start), and must be the honest steps in order: getting the part ready (0 %), then
//   the kernel's own reports, making the mesh (25 %), solving (50 %), working out the stresses (75 %), never going
//   back; Cancel on it; the bar is in the page while it works and gone once the result shows; nothing runs off the
//   screen's side and on a phone the bottom bar is never covered.
// The study is loaded from a file (a 120 × 10 × 10 PLA bar held at its left end, 20 N square into its top, Fine mesh,
// so the kernel is seconds at it), so the bar can be photographed while the kernel solves.
// Deliberate breaks (each must turn a check red): BREAK=words hides the bar's track (a line of words again); BREAK=jump
// reports a later stage before an earlier one. (A new load started down is caught by test/study.test.ts and test/page.test.ts.)
// - Ben 11 Dec: the page scrolled sideways under a result that would break: the "Safety factor about 0.715 (now 0.447)"
//   line of How to make it hold, kept on one line, held the whole panel wider than its column. With a 3,000 N load (so
//   it would break and the ways to make it hold show), at 1920, 1280 and 375 px the page never scrolls sideways and
//   neither does the panel. BREAK=nowrap puts the one-line rule back.
// Screenshots: E2E_SHOTS=<dir> saves testlab-progress-{solving,done}-{1280,375}-{light,dark}.png and testlab-progress-wide-{1920,1280,375}.png.
import assert from "node:assert/strict";
import { preview } from "vite";
import { assertNoErrors, launch, listenErrors } from "./browser.mjs";
import { openPanel } from "./start.mjs";
import { openStep, settled } from "./testlab-step.mjs";

const PORT = 4681;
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
const until = (page, fn, arg, what, timeout = 60000) => page.waitForFunction(fn, arg, { timeout }).catch(async () => assert.fail(`${what}: timed out (status: "${await status(page)}")`));

const face = (name, label) => ({ label, ref: { id: `face:feature-1/${name}`, kind: "face" } });
const FILE = {
  formatVersion: 2,
  links: [],
  materials: [],
  name: "Progress",
  units: { length: "mm" },
  workspaces: {
    design: {
      nextId: 2,
      profiles: [],
      sketches: [],
      version: 4,
      timeline: {
        features: [
          {
            dependsOn: [],
            id: "feature-1",
            intent: { parameters: { width: 120, depth: 10, height: 10 }, summary: "Box: 120 × 10 × 10 mm", type: "box" },
            provenance: { from: [], self: { id: "feature-1", label: "Box 1", workspace: "design" } },
            suppressed: false,
          },
        ],
      },
    },
    simulate: {
      nextId: 4,
      version: 8,
      studies: [
        {
          id: "study-1",
          name: "Study 1",
          kind: "static",
          body: { label: "Body 1", ref: { id: "body:feature-1", kind: "body" } },
          fixtures: [{ id: "fixture-2", faces: [face("left", "Left face")] }],
          loads: [{ id: "load-3", amount: 20, unit: "N", direction: "into", faces: [face("top", "Top face")] }],
          material: "pla",
          mesh: "fine",
        },
      ],
    },
  },
};

async function newPage(width, theme, file = FILE) {
  const tap = width <= 640;
  const context = await browser.newContext({ viewport: { width, height: tap ? 667 : 800 }, hasTouch: tap, isMobile: tap, colorScheme: theme });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  await page.addInitScript((theme) => localStorage.setItem("spindlelabs-settings", JSON.stringify({ theme })), theme);
  // Every state the bar shows, recorded as it changes, from before the page's own scripts run.
  await page.addInitScript((b) => {
    window.__bar = [];
    const seen = () => {
      const bar = document.querySelector(".testlab-page-progress");
      const track = bar?.querySelector("[role=progressbar]");
      const state = bar ? { words: bar.querySelector(".progress-bar-words")?.textContent ?? "", now: track?.getAttribute("aria-valuenow") ?? null } : null;
      const last = window.__bar.at(-1);
      if (state && (!last || last.words !== state.words || last.now !== state.now)) window.__bar.push(state);
      if (b === "words" && bar) bar.querySelector(".progress-bar-row")?.remove();
      if (b === "nowrap" && !document.querySelector("#break-nowrap")) document.head.append(Object.assign(document.createElement("style"), { id: "break-nowrap", textContent: ".testlab-suggest .testlab-suggest-gain { white-space: nowrap !important; } .testlab-page { min-width: auto !important; }" }));
    };
    addEventListener("DOMContentLoaded", () => new MutationObserver(seen).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["aria-valuenow"] }));
    if (b === "jump") {
      // A Worker whose stage reports come back with stresses swapped in for meshing.
      const W = window.Worker;
      window.Worker = class extends W {
        constructor(...a) {
          super(...a);
          this.addEventListener("message", (e) => {
            if (e.data?.testStage === "meshing") e.data.testStage = "stresses";
          }, true);
        }
      };
    }
  }, BREAK);
  listenErrors(page, errors);
  await page.goto(`http://localhost:${PORT}/?testlab&test-hooks#design`);
  await page.locator("#start-hint").waitFor();
  await page.setInputFiles("#open-file", { name: "progress.spindle", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file)) });
  await page.waitForFunction(() => document.querySelector("#volume")?.textContent !== "");
  await page.evaluate(() => (location.hash = "#simulate"));
  await until(page, () => document.querySelector("section[aria-label='TestLab study']") !== null, null, "the TestLab page");
  await settled(page);
  return { context, page, tap };
}

/** Nothing of the bar runs off the side; on a phone, nothing of it is over the bottom bar. */
async function fits(page, tap) {
  const r = await page.evaluate(() => {
    const b = document.querySelector(".testlab-page-progress")?.getBoundingClientRect();
    const foot = document.querySelector("#statusbar, #bottom-bar, .bottom-bar, footer")?.getBoundingClientRect() ?? null;
    return b ? { left: b.left, right: b.right, bottom: b.bottom, w: innerWidth, h: innerHeight, footTop: foot?.top ?? null, footH: foot?.height ?? 0 } : null;
  });
  assert.ok(r, "the bar is on the page");
  assert.ok(r.left >= 0 && r.right <= r.w + 0.5, `the bar fits across ${JSON.stringify(r)}`);
  if (tap && r.footTop !== null && r.footH > 0) assert.ok(r.bottom <= r.footTop + 0.5 || r.bottom > r.h, `the bar is not over the bottom bar ${JSON.stringify(r)}`);
}

for (const width of [1280, 375]) {
  for (const theme of ["light", "dark"]) {
    const { context, page, tap } = await newPage(width, theme);
    const press = async (sel) => {
      await openPanel(page, "properties", tap);
      if (tap) await page.tap(sel);
      else await page.click(sel);
    };
    await check(`${width} ${theme}: Run shows the honest steps on a bar, then the result`, async () => {
      await openStep(page, "run");
      await page.evaluate(() => (window.__bar = []));
      await press("[data-testlab=run]");
      // Photographed while the kernel solves (or as soon after as it shows).
      await until(page, () => /Solving|stresses/.test(document.querySelector(".testlab-page-progress .progress-bar-words")?.textContent ?? ""), null, "the bar at Solving");
      const shown = await page.evaluate(() => {
        const bar = document.querySelector(".testlab-page-progress");
        const track = bar?.querySelector("[role=progressbar]");
        const cancel = bar?.querySelector("[data-testlab=cancel]");
        const r = track?.getBoundingClientRect();
        return { track: r ? r.width > 40 && r.height >= 4 : false, cancel: cancel ? cancel.getBoundingClientRect().height : 0, label: track?.getAttribute("aria-label") ?? null };
      });
      assert.equal(shown.track, true, "a track, not only words");
      assert.ok(shown.cancel >= (tap ? 32 : 20), `Cancel on the bar, ${shown.cancel} px tall`);
      assert.equal(shown.label, "How far the test has got");
      await fits(page, tap);
      if (shots) await page.screenshot({ path: `${shots}/testlab-progress-solving-${width}-${theme}.png` });
      await until(page, () => document.querySelector(".testlab-results") !== null, null, "the result");
      assert.equal(await page.locator(".testlab-page-progress").count(), 0, "the bar goes once the result shows");
      const seen = await page.evaluate(() => window.__bar);
      const words = seen.map((s) => s.words);
      const order = ["Getting the part ready…", "Making the mesh…", "Solving…", "Working out the stresses…"];
      const at = order.map((w) => words.indexOf(w));
      assert.ok(at.every((i) => i >= 0) && at.every((i, k) => k === 0 || i > at[k - 1]), `every step, in order: ${JSON.stringify(seen)}`);
      for (const s of seen) assert.equal(s.now, String(order.indexOf(s.words) * 25), `each step at its place: ${JSON.stringify(s)}`);
      const nows = seen.map((s) => Number(s.now));
      assert.ok(nows.every((n, k) => k === 0 || n >= nows[k - 1]), `never back: ${nows}`);
      await page.waitForTimeout(400);
      if (shots) await page.screenshot({ path: `${shots}/testlab-progress-done-${width}-${theme}.png` });
    });
    if (theme === "light") {
      await check(`${width}: a new load starts square into the face, offered first`, async () => {
        await openStep(page, "pushed");
        await press("[data-testlab=add-load]");
        await until(page, () => document.querySelectorAll(".testlab-page-load").length === 2, null, "Load 2");
        if (tap) await page.tap("[data-testlab=pick-load][aria-pressed=true]"); // the step's own Done picking, in the open sheet (R2c)
        await openStep(page, "pushed");
        const got = await page.evaluate(() => {
          const sel = document.querySelectorAll(".testlab-page-load select[name=direction]")[1];
          return { value: sel.value, first: sel.options[0].value, words: [...document.querySelectorAll(".testlab-page-load .testlab-page-words")].map((p) => p.textContent).find((t) => /^10 N /.test(t)) };
        });
        assert.deepEqual(got, { value: "into", first: "into", words: "10 N square into the face, no face picked yet" });
      });
    }
    await context.close();
  }
}

// A result that would break: 3,000 N on the bar, Normal mesh, so How to make it hold shows its lines.
const BREAKS = structuredClone(FILE);
Object.assign(BREAKS.workspaces.simulate.studies[0], { mesh: "normal" });
BREAKS.workspaces.simulate.studies[0].loads[0].amount = 3000;
for (const width of [1920, 1280, 375]) {
  const { context, page, tap } = await newPage(width, "dark", BREAKS);
  await check(`${width}: a result that would break, with its ways to make it hold, never makes the page or the panel scroll sideways`, async () => {
    await openStep(page, "run");
    await openPanel(page, "properties", tap);
    await (tap ? page.tap("[data-testlab=run]") : page.click("[data-testlab=run]"));
    await until(page, () => document.querySelector(".testlab-suggest .testlab-suggest-gain") !== null, null, "How to make it hold");
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => {
      const d = document.documentElement;
      const p = document.querySelector(".testlab-page");
      return { page: d.scrollWidth - d.clientWidth, body: document.body.scrollWidth - d.clientWidth, panel: p.scrollWidth - p.clientWidth, panelRight: p.getBoundingClientRect().right - innerWidth };
    });
    if (shots) await page.screenshot({ path: `${shots}/testlab-progress-wide-${width}.png` });
    assert.deepEqual({ page: r.page <= 0, body: r.body <= 0, panel: r.panel <= 0, inside: r.panelRight <= 0.5 }, { page: true, body: true, panel: true, inside: true }, JSON.stringify(r));
  });
  await context.close();
}

await check("no page errors", async () => assert.deepEqual(errors, []));
assertNoErrors();
await browser.close();
await server.close();
if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
