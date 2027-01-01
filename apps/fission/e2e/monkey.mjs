// The monkey tester: a seeded chaotic user driving the real Design app in
// the browser (the bug hunt's new angle, after the kernel fuzzers). Each
// step it picks what a careless user might do from whatever the page offers
// right then: a button, a menu row or a fold; junk typed into a size or
// angle box (negatives, 1e308, NaN, empty…); clicks, drags and the wheel on
// the view; keys (the sketch tools, Escape, Ctrl+Z…); a right-click on a
// browser row; a phone-sized window; the last saved file opened again,
// sometimes edited first (an item suppressed, the rollback marker moved,
// two items swapped, one dropped, a size broken, the file cut short, a
// solid added, or a plain sketch and its extrude);
// a reload. Then it checks, after every step:
//   - no uncaught error and nothing written to the console as an error;
//   - Save gives a file, and its Design data keeps its rules (ids unique and
//     never reused, the marker on an item, nothing built from a later item),
//     and every id new since the last step comes from the counter, unless
//     the document is one seen before (Undo and Redo bring old ids back);
//   - an Edit feature OK changed that item's sizes and nothing else;
//   - the timeline bar and the Bodies group show what that file says, by a
//     model written apart from Design's own (`expectedView`, monkey-core.mjs);
//   - the kernel holds no more bodies than the Bodies group lists (a leak);
//   - the page never scrolls sideways.
// And, as steps of their own: Undo then Redo gives the same file and the
// same Undo label; Save, Open that file gives the same file back; a reload
// brings the same file back from the browser's store; selecting each body
// in turn selects that body, names its feature, shows its volume (worked
// from the file) and lights only its own block of faces; Escape closes every
// dialog and a sketch can always be finished, leaving Create sketch ready.
//
// Every run is seeded. A failure prints the seed and the actions; the
// whole list is written to e2e/monkey-results/ at once; then it is
// replayed, and if it fails the same way again the shrinker (delta
// debugging) replays shorter lists in fresh pages until it has a short list
// that still fails the same way, written over it (a list that does not fail
// again is a timing failure and stays whole, issue #248). Kept in e2e/regressions/monkey-*.json, a list
// replays on every run and must pass.
//
// Environment: FISSION_SEED (one seed) or MONKEY_SEEDS ("1-40" or "3,7"),
// default 1-3; MONKEY_STEPS, default 60; MONKEY_REPLAY=<file> replays one
// action list; MONKEY_SHRINK=0 skips shrinking; MONKEY_SHRINK_MINUTES
// (default 60) stops it, keeping the shortest list found so far; MONKEY_KNOWN=0 fails on the
// known bugs too (KNOWN_BUGS); MONKEY_FOCUS=edit picks item menus and
// double-clicks four times as often (hunts on editing early items, 25a5),
// and timeline, ask and phone steer the plant hunts (monkey-core.mjs nextAction);
// MONKEY_MINUTES, the run's own time limit (past it a session stops after
// its action and says "cut off", shrinking stops, later seeds say "not
// started", and the summary is printed; issues #476, #477);
// MONKEY_PORT (default 4210);
// MONKEY_OUT serves another build folder than dist (the plants build there).
// Run after `npm run build`: node e2e/monkey.mjs
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { projectText } from "./saved-project.mjs";
import { preview } from "vite";
import { launch } from "./browser.mjs";
import { switchTo } from "./start.mjs";
import { shownNumber, summaryShown, volumeShown } from "./monkey-units.mjs";
import { documentRules, editFile, editLeaks, expectedView, kernelShare, kernelVerdict, modelVolume, newPiecesOnly, nextAction, unsettled, pressed, reusedIds, rng, settledText, shrinkFailure, signature } from "./monkey-core.mjs";

const PORT = Number(process.env.MONKEY_PORT || 4210);
const STEPS = Number(process.env.MONKEY_STEPS || 60);
// The run's own time limit (issues #476, #477): past it a session stops after its action, shrinking stops, no
// new seed starts, and the summary is still printed, so a job's limit never kills the monkey mid-session.
const MINUTES = Number(process.env.MONKEY_MINUTES || Infinity);
const DEADLINE = Date.now() + MINUTES * 60_000;
// Combine is switched on (35f1d: the hidden tool, `?combine`), so the monkey presses it long before it goes public.
const url = `http://localhost:${PORT}/?test-hooks&combine#design`;
const here = (p) => new URL(p, import.meta.url);

/** "1-3,7" as [1, 2, 3, 7]. */
const seedList = (text) => text.split(",").flatMap((part) => {
  const [a, b] = part.split("-").map(Number);
  return b === undefined ? [a] : Array.from({ length: b - a + 1 }, (_, i) => a + i);
});

/**
 * App bugs already reported and being fixed, by name: the check that finds
 * one still runs, and a run where it shows says so at the end instead of
 * failing, so the hunt carries on past it; once the bug no longer shows,
 * the run fails until the mark is removed (as sketch-tool.mjs's `known`).
 * MONKEY_KNOWN=0 turns every mark off, to see the bug fail.
 */
const KNOWN_BUGS = process.env.MONKEY_KNOWN === "0" ? {} : { /* none open */ };
/** Known bugs that show as an uncaught error, by the error's words. */
const KNOWN_ERRORS = {};

class Failure extends Error {
  constructor(check, message) {
    super(`${check}: ${message}`);
    this.check = check;
    this.detail = message;
  }
}
const fail = (check, message) => {
  throw new Failure(check, message);
};

/** A fresh page on the app, its errors collected. */
async function open(browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(`uncaught: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`console error: ${m.text()}`));
  // Every dialog is answered No, Cancel or Stay; the page's own "Leave site?" asks are counted (the reload action's check).
  const asks = { leave: 0 };
  page.on("dialog", (d) => {
    if (d.type() === "beforeunload") asks.leave++;
    d.dismiss().catch(() => {});
  });
  // The kernel calls since `settle` began, for its message (`kernelShare`); the calls themselves go through untouched.
  await page.addInitScript(() => {
    window.__monkeyCalls = [];
    const heard = new WeakSet();
    const { postMessage, terminate } = Worker.prototype;
    Worker.prototype.terminate = function () {
      window.__monkeyCalls = window.__monkeyCalls.filter((c) => c.worker !== this || c.ms !== undefined);
      return terminate.call(this);
    };
    Worker.prototype.postMessage = function (message, ...rest) {
      postMessage.call(this, message, ...rest);
      if (typeof message?.op !== "string") return;
      window.__monkeyCalls.push({ worker: this, id: message.id, at: performance.now() });
      if (heard.has(this)) return;
      heard.add(this);
      this.addEventListener("message", ({ data }) => {
        // Progress on the way has the call's id too; only its answer says ok or not.
        const call = data?.ok === undefined ? undefined : window.__monkeyCalls.find((c) => c.worker === this && c.id === data.id);
        if (call) call.ms = data.ms ?? 0;
      });
    };
  });
  await page.goto(url);
  // A new project starts empty (U0c): ready once the kernel has said its version and the start hint shows.
  await page.waitForFunction(() => !!document.getElementById("topbar")?.dataset.kernel && document.querySelector("#start-hint")?.hidden === false, null, { timeout: 20000 });
  return { context, page, errors, asks, saved: null, savedName: "Untitled.spindle", known: new Set(), design: null, seen: new Set(), combined: new Set(), tried: 0 };
}

/** In the page: what can be clicked, typed into and right-clicked now, each with a selector a replay can find again. */
function offered() {
  // The modelling flow (sketch, draw, extrude, delete, start fresh: File ▾'s New, U0f2a) is picked more often than the other workspaces (DESIGN ▾'s items, U0f2b).
  const HOT = '#create-sketch, [id^="sketch-"], [id^="extrude"], #file-menu, [id^="start-fresh"], [id^="delete-ask"], [id^="row-menu"], #finish-sketch, [data-workspace="design"], #extrude-panel button, #sketch-panel button, #feature-edit button, #modify-menu, #modify-menu-combine, #combine-panel button';
  const COLD = '#workspace-menu, [data-workspace]:not([data-workspace="design"]), #split-toggle';
  // The controls of the mode the app is in (a sketch, the Extrude panel, the Edit feature panel (25a5), a dialog, a menu): a user mostly works there.
  const LOCAL = "#sketch-panel, .sketchbar, #typed-entry, #extrude-panel, dialog[open], #row-menu, #feature-edit, #combine-panel";
  const KEYS = ["workspace", "op", "shape", "node", "nav", "view", "item", "field", "kind"];
  const sel = (e) => {
    if (e.id) return `#${CSS.escape(e.id)}`;
    const attrs = KEYS.filter((k) => e.dataset[k] !== undefined).map((k) => `[data-${k}="${e.dataset[k]}"]`);
    if (attrs.length) return `${e.tagName.toLowerCase()}${attrs.join("")}`;
    const text = e.textContent.trim().replace(/\s+/g, " ").slice(0, 40);
    return text ? `${e.tagName.toLowerCase()}:text-is("${text.replace(/"/g, '\\"')}")` : null;
  };
  const usable = (e) => {
    const r = e.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0 || e.disabled || e.closest("[inert], [hidden]")) return false;
    const cx = Math.min(Math.max(r.left + r.width / 2, 0), innerWidth - 1);
    const cy = Math.min(Math.max(r.top + r.height / 2, 0), innerHeight - 1);
    const top = document.elementFromPoint(cx, cy);
    return top !== null && (top === e || e.contains(top) || top.contains(e));
  };
  const all = [...document.querySelectorAll("button, summary, [role=menuitem], input, select, li[data-item]")].filter((e) => usable(e) && !e.closest(".account-google")); // never one that leaves the app (LEAVES below)
  const targets = [];
  const inputs = [];
  for (const e of all) {
    const s = sel(e);
    if (!s) continue;
    const local = e.closest(LOCAL) !== null;
    if (e.tagName === "INPUT" && e.type !== "button" && e.type !== "file") inputs.push({ sel: s, type: e.type, local });
    else if (e.tagName !== "INPUT" && e.tagName !== "SELECT") targets.push({ sel: s, hot: e.matches(HOT), cold: e.matches(COLD), local });
  }
  // Browser rows and the timeline bar's items (24f3: a right-click opens the item's menu: marker here, suppress, delete).
  const rows = [...document.querySelectorAll("#browser .tree-row[data-node], #timeline li[data-item]")].filter(usable).map((e) => ({ sel: sel(e), sketch: (e.dataset.node ?? e.dataset.item).startsWith("sketch"), body: /^body-\d+$/.test(e.dataset.node ?? "") }));
  const prompt = [...document.querySelectorAll('[id^="sketch-plane-"]')].some(usable);
  // Combine (35f1d) can be made: the flag shows it in Modify ▾ and there are two bodies to pick.
  const combine = document.getElementById("modify-menu") !== null && document.querySelectorAll('#browser .tree-row[data-node^="body-"]').length >= 2;
  return { targets, inputs, rows, prompt, combine, sketching: document.querySelector("#viewport")?.dataset.sketching === "true" };
}

/** In the page: what the Design view shows now (null when Design is not on screen). */
function shown() {
  const bar = document.querySelector("#timeline .timeline-bar");
  const view = document.querySelector("#viewport");
  return {
    design: bar !== null,
    items: [...document.querySelectorAll("#timeline li[data-item]")].map((li) => ({ id: li.dataset.item, suppressed: li.dataset.suppressed === "true", rolledBack: li.dataset.rolledBack === "true" })),
    failed: [...document.querySelectorAll("#timeline li[data-item][data-failed]")].map((li) => li.dataset.item),
    bodies: document.querySelectorAll('#browser .tree-row[data-node^="body-"]').length,
    rows: [...document.querySelectorAll('#browser .tree-row[data-node^="body-"]')].map((r) => `${r.dataset.node} ${r.textContent}`),
    sketching: view?.dataset.sketching === "true",
    // A rebuild still running: the bar's failed marks and the Bodies rows are not the last edit's yet.
    rebuilding: view?.dataset.rebuilding === "true",
    // Combine's OK waiting on the kernel's check (combine-panel.ts busy): the Combine is recorded when it answers, so the
    // page still has a change to come though nothing on it moves meanwhile (issue #445: the bar read before the Combine
    // landed, the file saved after).
    checking: document.getElementById("combine-ok")?.dataset.busy === "1",
    // Work the undo history holds (main.ts `historyBusy`): a timeline Delete the kernel still plans is recorded when it
    // answers, with nothing on the page marking it meanwhile (issue #650: the bar read before Delete Sketch landed, the
    // file saved after it).
    held: window.fissionTest?.historyBusy?.() === true,
    // A kept project being read from the store (main.ts `openStored`, File > Projects' Open): nothing on the page shows the
    // wait, and the page changes when it lands (issue #895: the bar read before, the file saved after).
    opening: window.fissionTest?.openingStored?.() === true,
    data: { ...(view?.dataset ?? {}) },
    undo: document.getElementById("undo")?.title,
    redo: document.getElementById("redo")?.title,
    dialogs: [...document.querySelectorAll("dialog[open]")].map((d) => d.id || "a dialog"),
    sideways: document.documentElement.scrollWidth - innerWidth,
    extruding: document.getElementById("extrude-panel") !== null && document.getElementById("extrude-panel").getClientRects().length > 0,
    // Move or Rotate open: a body row's click adds that body to the ones moved, as Fusion's selection box does (35e2b, issue #221).
    // Its own hidden flag, not whether it is drawn: on a phone an open panel can wait in the shut sheet.
    moving: document.getElementById("move-panel")?.hidden === false || document.getElementById("combine-panel")?.hidden === false,
    // The bodies an open Move previews where they would go: each a body of its own in the kernel until OK or Cancel.
    previewing: document.getElementById("move-panel")?.hidden === false ? document.querySelectorAll('#browser .tree-row[data-node^="body-"][aria-current="true"]').length : 0,
  };
}

/**
 * Leaves full screen (the nav bar's Full screen button, which the monkey
 * clicks like any other) before the window is resized, as a person must:
 * Chromium 156 refuses to resize a full-screen window ("To resize
 * minimized/maximized/fullscreen window, restore it to normal state first",
 * seed 202610260 on CI), where 153 allowed it. Waits for the page to say it
 * has left, so the resize that follows finds a normal window.
 */
async function leaveFullScreen(page) {
  if (!(await page.evaluate(() => document.fullscreenElement !== null))) return;
  await page.evaluate(() => document.exitFullscreen().catch(() => {}));
  await page.waitForFunction(() => document.fullscreenElement === null, null, { timeout: 5000 });
}

/** Waits until the page stops changing (two reads 150 ms apart agree, no rebuild running, no Combine check waiting), at most 6 s; a page still changing then is a failure. */
async function settle(page) {
  let last = "";
  let before = null;
  let view = null;
  // A call the action itself made may still be out: it stays.
  await page.evaluate(() => void (window.__monkeyCalls = (window.__monkeyCalls ?? []).filter((c) => c.ms === undefined)));
  const kernel = async () => kernelShare(...(await page.evaluate(() => [window.__monkeyCalls.map(({ at, ms }) => ({ at, ms })), performance.now()])));
  const until = Date.now() + 6000;
  while (Date.now() < until) {
    const now = JSON.stringify(await page.evaluate(shown));
    before = view;
    view = JSON.parse(now);
    if (now === last && !view.rebuilding && !view.checking && !view.held && !view.opening) return view;
    last = now;
    await page.waitForTimeout(150);
  }
  // What kept it from settling, so a nightly failure that never replays (#397: timing on CI's runner) still names its cause.
  fail("settles", `the page was still changing 6 s after the action (${unsettled(before, view)}; ${await kernel()})`);
}

/** More than Save's double-click time (REPEAT_MS, 500 ms), so each of the monkey's saves is a press of its own. */
const SAVE_GAP_MS = 600;

/**
 * Save: the file's text, which also becomes the file `open` reopens. Only a
 * project file counts: a Download STL clicked earlier finishes when the
 * kernel has made the mesh, which on a slow runner can be after the next
 * action began, and its file then arrived first (issue #362: "not JSON",
 * the STL's "SpindleLabs STL: …" header). `stray` (the self-test) starts
 * such a download in the same moment as Save.
 *
 * The gap since the last press is measured by the page's clock, at the
 * click itself (issue #454): the app's double-click guard reads the page's
 * clock, and timed from here a slow runner's late-arriving click could land
 * under 500 ms after the one before, which the guard rightly takes as one
 * press, so no file came. `lag` (the self-test) makes this click land that
 * late.
 */
async function save(s, { stray = false, lag = 0 } = {}) {
  const project = (d) => d.suggestedFilename().endsWith(".spindle");
  // Save takes presses closer than 500 ms to the one before as one press, a double-click (packages/ui press-guard.ts,
  // REPEAT_MS): the monkey saves after every action, often sooner than a person could, so it waits that out first.
  const click = async ({ stray, lag, gap }) => {
    const pause = (ms) => new Promise((done) => setTimeout(done, ms));
    if (lag) await pause(lag);
    const wait = (window.__monkeySavedAt ?? -Infinity) + gap - performance.now();
    if (wait > 0) await pause(wait);
    if (stray) Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob(["SpindleLabs STL: stray"])), download: "fission-box.stl" }).click();
    window.__monkeySavedAt = performance.now();
    document.getElementById("save").click();
  };
  const [download] = await Promise.all([s.page.waitForEvent("download", { predicate: project, timeout: 8000 }).catch(() => null), s.page.evaluate(click, { stray, lag, gap: SAVE_GAP_MS })]);
  if (!download) fail("save", "Save gave no file");
  const text = projectText(readFileSync(await download.path()));
  try {
    JSON.parse(text);
  } catch (e) {
    fail("save", `Save wrote a file that is not JSON (${e.message})`);
  }
  s.saved = text;
  s.savedName = download.suggestedFilename();
  return text;
}

/** Opens `text` as a file through the file picker File ▾'s Open… opens (U0f2a). */
async function openFile(s, text, name) {
  const [chooser] = await Promise.all([s.page.waitForEvent("filechooser", { timeout: 5000 }), s.page.evaluate(() => document.getElementById("open-file").click())]);
  await chooser.setFiles({ name, mimeType: "application/json", buffer: Buffer.from(text) });
}

/** JSON with every object's keys sorted, so key order (which the writer sorts anyway) never counts as a change. */
const sortKeys = (v) => (Array.isArray(v) ? v.map(sortKeys) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v);
const canonical = (text) => JSON.stringify(sortKeys(JSON.parse(text)));
/** The first place two JSON values differ, for a message. */
function firstDifference(a, b, path = "") {
  if (JSON.stringify(a) === JSON.stringify(b)) return null;
  if (a && b && typeof a === "object" && typeof b === "object") {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const d = firstDifference(a[k], b[k], `${path}/${k}`);
      if (d) return d;
    }
  }
  return `${path || "/"}: ${JSON.stringify(a)?.slice(0, 120)} became ${JSON.stringify(b)?.slice(0, 120)}`;
}
function same(check, before, after) {
  if (canonical(before) !== canonical(after)) fail(check, firstDifference(JSON.parse(before), JSON.parse(after)));
}

/** A sketch's way out: its Cancel, or Finish Sketch, on screen. */
const WAY_OUT = "#sketch-cancel:visible, button:visible:has-text('Finish Sketch'), button:visible:has-text('Finish sketch')";

/** The checks after every step. */
async function check(s) {
  const view = await settle(s.page);
  for (const [name, words] of Object.entries(KNOWN_ERRORS))
    if (KNOWN_BUGS[name] && s.errors.some((e) => words.test(e))) {
      s.known.add(name);
      s.errors.splice(0, s.errors.length, ...s.errors.filter((e) => !words.test(e)));
    }
  if (s.errors.length) fail("no errors", s.errors.splice(0).join(" | "));
  if (view.sideways > 1) fail("no sideways scrolling", `the page is ${view.sideways} px wider than the window`);
  // A sketch open always has a way out on screen, after every action, not only when the monkey happens to leave every
  // mode (unstick): at 120 steps a seed seldom sketched at phone width and then left, so no-finish-on-phone went
  // unseen in 40 seeds (nightly 7 Dec).
  if (view.sketching && !(await s.page.locator(WAY_OUT).count())) fail("never stuck", "a sketch is open with no Cancel or Finish Sketch on screen");
  const text = await save(s);
  const design = JSON.parse(text).workspaces?.design;
  if (!design) fail("save", "the saved file has no Design data");
  const broken = documentRules(design);
  if (broken.length) fail("document rules", broken.join("; "));
  // 25a5: a new id comes from the counter, unless the document is one seen before (Undo, Redo, a fresh start).
  const key = canonical(JSON.stringify(design));
  if (s.design && !s.seen.has(key)) {
    const reused = reusedIds(s.design, design);
    if (reused.length) fail("ids come from the counter", reused.join("; "));
    // A new document whose last step is an Edit feature OK ("Undo Edit Extrude 1"): that item's sizes changed and nothing else.
    if (/^Undo Edit /.test(view.undo ?? "")) {
      const leaks = editLeaks(s.design, design);
      if (leaks.length) fail("an edit changes only its item", `${view.undo}: ${leaks.join("; ")}`);
    }
  }
  s.seen.add(key);
  s.design = design;
  // Combines made in the run (35f1d), each id once: how often the monkey got the hidden tool all the way to OK.
  for (const f of design.timeline.features) if (f.intent.type === "combine") s.combined.add(f.id);
  if (view.design) {
    const failed = new Set(view.failed);
    const want = expectedView(design, failed);
    if (JSON.stringify(view.items) !== JSON.stringify(want.items)) fail("timeline bar matches the file", `shown ${JSON.stringify(view.items)}, file says ${JSON.stringify(want.items)}`);
    // The bar's failed marks, where the file alone says whether the kernel builds a solid (kernelVerdict).
    for (const id of want.solids) {
      const f = design.timeline.features.find((x) => x.id === id);
      const verdict = kernelVerdict(f, design);
      if (verdict !== null && (verdict === "fails") !== failed.has(id)) fail("failed items match the file", `${f.intent.summary} (${id}) ${failed.has(id) ? "is marked failed" : "is not marked failed"}, but by its sizes${verdict === "builds" && f.intent.type === "extrude" ? " and its sketch's outline" : ""} it ${verdict === "fails" ? "fails" : "builds"}`);
    }
    // Finding 5: a row for each solid that built, none for one that failed, each "Body n" by its place among the solids that build.
    // A Combine's piece is the kernel's to make (monkey-core.mjs): its row counts when the app shows it.
    const rows = want.rows.map((r) => `${r.row} Body ${r.place}`).filter((r, i) => !want.rows[i].piece || view.rows.includes(r));
    if (JSON.stringify(view.rows) !== JSON.stringify(rows)) fail("Bodies group matches the file", `rows ${JSON.stringify(view.rows)}, the file builds ${JSON.stringify(rows)}`);
    // A body store of its own still at work (an STL export clicked last makes its file from one rebuild of its own, move-tool.ts
    // endStls) holds its bodies until it closes: they are no leak, so the count waits for it, as long as a slow runner
    // needs (bug-reports #23: the toolbar's STL on a 14-body design read as 6 bodies leaked).
    const stores = await s.page.waitForFunction(() => window.fissionTest.ownStores() === 0, null, { timeout: 30000, polling: 100 }).then(() => 0, () => s.page.evaluate(() => window.fissionTest.ownStores()));
    // A rebuild still running may hold a body it is about to free, so a count over is read again before it counts as a leak.
    let held = await s.page.evaluate(() => window.fissionTest.bodyCount());
    for (let i = 0; i < 4 && held > view.bodies; i++) {
      await s.page.waitForTimeout(500);
      held = await s.page.evaluate(() => window.fissionTest.bodyCount());
    }
    // Each body built is kept once in the kernel (rebuild.ts's BodyCache; two equal bodies share one), so the kernel never holds more than the Bodies group lists, and one more while the Extrude panel previews, and one for each body an open Move previews.
    // A built Combine's inputs and the bodies a built Move moved, as they were, are kept too, so each builds again at once (`want.held`).
    const extra = (view.extruding ? 1 : 0) + view.previewing + want.held;
    if (held > view.bodies + extra) fail("no kernel body leaks", `the kernel holds ${held} bodies, the Bodies group lists ${view.bodies}${view.extruding ? " and the Extrude panel is open" : ""}${view.previewing ? `, and Move previews ${view.previewing}` : ""}${want.held ? `, and its Moves and Combines keep ${want.held} bodies as they were` : ""}${stores ? `, with ${stores} body stores of their own still open 30 s on` : ""}`);
  }
  if (s.errors.length) fail("no errors", s.errors.splice(0).join(" | "));
}

/** Controls that leave the app for another site (Sign in with Google goes to Google's page): a session that left can't be checked, so the tester never presses them. */
// A link that loads another page leaves too: a click meant for the view landed on the sign-in dialog's "Privacy and
// terms" link at 375 px and the page navigated away (issue #568, seed 359812416). A blob: link is a download.
const LEAVES = '.account-google, a[href]:not([href^="#"]):not([href^="blob:"])';
/** Is the point (page pixels) on a control that leaves the app, as when a dialog lies over the view? */
const leavesAt = (page, x, y) => page.evaluate(([px, py, leaves]) => document.elementFromPoint(px, py)?.closest(leaves) != null, [x, y, LEAVES]);
/**
 * Would `key` press such a control? Enter and Space press whatever has the keyboard, and the sign-in dialog opens with
 * its Google button focused (private bug-reports #114: the run went to Google's page and every check after it failed).
 */
const leavesByKey = async (page, key) => (key === "Enter" || key === "Space" || key === " ") && page.evaluate((leaves) => document.activeElement?.closest(leaves) != null, LEAVES);

const viewBox = (page) => page.evaluate(() => {
  const r = document.querySelector("#viewport").getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
});

/** Does one action; returns false when what it names is not on the page now (the step is then a no-op). */
async function act(s, a) {
  const { page } = s;
  const find = async () => {
    const loc = page.locator(a.sel).first();
    return (await loc.count()) && (await loc.isVisible()) && (await loc.isEnabled()) ? loc : null;
  };
  switch (a.do) {
    case "click":
    case "menu": {
      const loc = await find();
      if (!loc) return false;
      await loc.click({ timeout: 2000, button: a.do === "menu" ? "right" : "left" }).catch(() => {});
      return true;
    }
    case "double": {
      const loc = await find();
      if (!loc) return false;
      await loc.dblclick({ timeout: 2000 }).catch(() => {});
      return true;
    }
    case "type": {
      const loc = await find();
      if (!loc) return false;
      await loc.click({ timeout: 2000 }).catch(() => {});
      if (await leavesByKey(page, "Space")) return false; // the click missed the box: a space typed would press the control
      await page.keyboard.press("Control+a");
      await page.keyboard.press("Backspace"); // emptied first, as a user clearing the box does
      await page.keyboard.type(a.text);
      if (a.finish !== "none") await page.keyboard.press(a.finish);
      return true;
    }
    case "canvas": {
      const b = await viewBox(page);
      const [x, y] = [b.x + a.x * b.w, b.y + a.y * b.h];
      if (await leavesAt(page, x, y)) return false;
      if (a.double) await page.mouse.dblclick(x, y);
      else await page.mouse.click(x, y);
      return true;
    }
    case "drag": {
      const b = await viewBox(page);
      if ((await leavesAt(page, b.x + a.x * b.w, b.y + a.y * b.h)) || (await leavesAt(page, b.x + a.x2 * b.w, b.y + a.y2 * b.h))) return false;
      if (a.shift) await page.keyboard.down("Shift");
      await page.mouse.move(b.x + a.x * b.w, b.y + a.y * b.h);
      await page.mouse.down({ button: a.button });
      await page.mouse.move(b.x + a.x2 * b.w, b.y + a.y2 * b.h, { steps: 5 });
      await page.mouse.up({ button: a.button });
      if (a.shift) await page.keyboard.up("Shift");
      return true;
    }
    case "hover": {
      const b = await viewBox(page);
      await page.mouse.move(b.x + a.x * b.w, b.y + a.y * b.h, { steps: 3 });
      return true;
    }
    case "wheel": {
      const b = await viewBox(page);
      await page.mouse.move(b.x + a.x * b.w, b.y + a.y * b.h);
      await page.mouse.wheel(0, a.dy);
      return true;
    }
    case "key":
      if (await leavesByKey(page, a.key)) return false;
      await page.keyboard.press(a.key);
      return true;
    case "resize":
      await leaveFullScreen(page);
      await page.setViewportSize({ width: a.size[0], height: a.size[1] });
      return true;
    case "open": {
      if (!s.saved) return false;
      const before = s.saved;
      const text = editFile(before, a.edit, a.at);
      await openFile(s, text, s.savedName);
      await settle(page);
      s.errors.splice(0, s.errors.length, ...s.errors.filter((e) => !refusal(e)));
      const after = await save(s);
      // Opened, the file's data is shown as it was (a valid edit); refused, the project is as before.
      const valid = (() => {
        try {
          return canonical(settledText(text)); // its bodies' numbers settled as the app settles them (35e)
        } catch {
          return null;
        }
      })();
      // A piece the kernel first makes now (the edit changed what a Combine leaves) is numbered as it appears (issue #944).
      const opened = valid !== null && newPiecesOnly(settledText(text), after);
      if (canonical(after) !== valid && canonical(after) !== canonical(before) && !opened)
        fail("open shows the file or keeps the project", `opening a file edited by "${a.edit}" left neither: ${firstDifference(JSON.parse(valid ?? before), JSON.parse(after))}`);
      return true;
    }
    case "reload": {
      const before = await save(s);
      await page.waitForTimeout(800); // the store writes after a change; a user closing the tab at once is another matter
      // A file just opened is kept once it has shown (a busy runner took over 800 ms, issue #247): the top bar says Saved then.
      await page.waitForFunction(() => document.getElementById("save-status")?.dataset.state !== "saving", null, { timeout: 20000 }).catch(() => fail("a reload brings the project back", "the top bar still said Saving… 20 s after the last action"));
      // An OK the kernel still holds, or a question it waits on (a Cut that removes nothing, cut-ask.ts), is not recorded
      // yet, so leaving would lose it: the page asks first (main.ts askBeforeLeaving, SL #708) and the monkey answers Stay.
      // page.reload() then waited 30 s for a reload the answer had called off (issue #749, seed 202612091).
      if (await page.evaluate(() => window.fissionTest.waitingToRecord())) {
        const asked = s.asks.leave;
        await page.evaluate(() => location.reload());
        for (let i = 0; i < 20 && s.asks.leave === asked; i++) await page.waitForTimeout(100);
        if (s.asks.leave === asked) fail("leaving asks first", "a reload with an OK or a question still unrecorded went without asking");
        await settle(page);
        same("staying after the ask keeps the project", before, await save(s));
        return true;
      }
      await page.reload(); // to the workspace on screen (its #link), so the timeline may not be there
      // Ready means the last project is open again, not just the kernel: Save before that writes a file without the design (a bug of its own, found by seed 124 under load, reproduced with the CPU slowed 8×).
      // An empty design has no timeline rows to wait for (seed 32 reloaded one and waited forever), only the bar.
      const design = JSON.parse(before).workspaces?.design;
      const empty = !design || (design.timeline?.features?.length ?? 0) + (design.sketches?.length ?? 0) === 0;
      await page.waitForFunction(
        (empty) => !!document.getElementById("topbar")?.dataset.kernel && (location.hash !== "#design" || document.querySelector(empty ? "#timeline .timeline-marker" : "#timeline li[data-item]") !== null),
        empty,
        { timeout: 20000 },
      );
      if (!(await page.evaluate(() => location.hash === "#design"))) await page.waitForTimeout(1500);
      await settle(page);
      same("a reload brings the project back", before, await save(s));
      return true;
    }
    case "undo-redo": {
      const can = await page.evaluate(() => !document.getElementById("undo").hasAttribute("aria-disabled"));
      if (!can) return false;
      const before = await save(s);
      const label = (await settle(page)).undo;
      await page.evaluate(() => document.getElementById("undo").click());
      await settle(page);
      // A tool open: Undo cancels just it (issue #520), which recorded nothing, so the file is as it was.
      if (/^Undo: cancel /.test(label ?? "")) {
        same("Undo with a tool open cancels it and changes nothing", before, await save(s));
        const after = await settle(page);
        if (/^Undo: cancel /.test(after.undo ?? "") && after.undo === label) fail("undo cancels the open tool", `after ${label}, the tool is still open`);
        return true;
      }
      // Held work waiting on the person's answer (a Cut that removes nothing asks first; settle has waited out any held
      // work running by itself): Undo waits for the answer and then takes that step back, or nothing if none is recorded
      // (History.callOff). So nothing is taken back yet, the press is shown waiting, and Redo has nothing yet (issue #945).
      if (/^Undo waits for the change still being worked out/.test(label ?? "")) {
        same("Undo waiting for an answer changes nothing yet", before, await save(s));
        const after = await page.evaluate(() => ({ waiting: document.getElementById("undo").getAttribute("aria-busy") === "true", asked: document.querySelector("dialog[open]") !== null }));
        if (!after.waiting && after.asked) fail("undo then redo", `after ${label}, the question is still open but Undo no longer shows it waits`);
        return true;
      }
      const redoable = await page.evaluate(() => !document.getElementById("redo").hasAttribute("aria-disabled"));
      if (!redoable) fail("undo then redo", `after ${label}, Redo is off`);
      await page.evaluate(() => document.getElementById("redo").click());
      const back = await settle(page);
      same("undo then redo gives the same file", before, await save(s));
      if (back.undo !== label) fail("undo then redo", `the Undo label was "${label}", then "${back.undo}"`);
      return true;
    }
    case "round-trip": {
      const before = await save(s);
      await openFile(s, before, s.savedName);
      await settle(page);
      same("save then open gives the same file", before, await save(s));
      return true;
    }
    case "combine": {
      // 35f1d: Modify ▾'s Combine, a target and a tool picked by their Bodies rows, an operation, Keep tools, then OK
      // (or Cancel): what a person does with the panel, all of it through the real buttons.
      const view = await settle(page);
      if (!view.design || view.sketching || view.dialogs.length || view.extruding || view.moving) return false;
      const rows = await page.$$eval('#browser .tree-row[data-node^="body-"]', (rs) => rs.map((r) => r.dataset.node));
      if (rows.length < 2) return false;
      const target = rows[Math.floor(a.a * rows.length)];
      const others = rows.filter((r) => r !== target);
      const tool = others[Math.floor(a.b * others.length)];
      await page.evaluate(() => document.getElementById("modify-menu")?.click());
      if (!(await page.evaluate(() => document.getElementById("modify-menu-combine") !== null))) return false;
      await page.evaluate(() => document.getElementById("modify-menu-combine").click());
      if (!(await page.evaluate(() => document.getElementById("combine-panel")?.hidden === false))) return false;
      // A body selected before Combine opened is its target already: a click on it would take it out again.
      for (const row of [target, tool]) {
        if (await page.evaluate((row) => document.querySelector(`#browser .tree-row[data-node="${row}"]`)?.getAttribute("aria-current") === "true", row)) continue;
        await page.evaluate((row) => document.querySelector(`#browser .tree-row[data-node="${row}"]`)?.click(), row);
        await settle(page);
      }
      // The operation must be in reach once both bodies are picked (35f1d: at phone width it was in the shut sheet, so
      // this waited 30 s); a panel the picks closed (a Cancel, an Escape) has nothing to choose.
      if (await page.evaluate(() => document.getElementById("combine-panel")?.hidden === false && document.getElementById("combine-hint")?.hidden === true)) {
        await page.selectOption("#combine-operation", a.op, { timeout: 5000 }).catch(() => fail("combine reachable", "Combine's operation is out of reach with its bodies picked"));
      }
      await page.evaluate((keep) => {
        const box = document.getElementById("combine-keep");
        if (box && box.checked !== keep) box.click();
      }, a.keep);
      // Tried: OK pressed with both fields filled, so the kernel answered (a Combine made, or refused in words: curved
      // bodies wait for step 37). The night counts these too, since the monkey's bodies are often spheres.
      if (a.ok && (await page.evaluate(() => document.getElementById("combine-ok")?.disabled === false))) s.tried++;
      await page.evaluate((ok) => document.getElementById(ok ? "combine-ok" : "combine-cancel")?.click(), a.ok);
      return true;
    }
    case "select-bodies": {
      // Each body in turn, by its Bodies row: the selection, the Feature panel, the Body panel's volume and the highlighted faces must all be that body's.
      const can = (view) => view.design && !view.sketching && !view.dialogs.length && !view.extruding && !view.moving;
      if (!can(await settle(page)) || !s.saved) return false;
      // A box still being typed in is left first and the file saved after it, as the first row's click would leave it: "1e" in
      // Height is 1 while it is typed, and the size before it once left (private bug-reports #119: a cylinder rightly shown
      // 30 mm high was judged by the file saved at 1 mm).
      // With no box being typed in, the file saved by the last check stands. Leaving the box may change the selected body's size alone.
      const left = await page.evaluate(() => {
        const box = document.activeElement;
        if (!box?.matches("input, select, textarea")) return null;
        const of = /^body:([^/ ]+)$/.exec(document.body.dataset.selection ?? "")?.[1] ?? null;
        box.blur();
        return { of };
      });
      const view = await settle(page);
      if (!can(view)) return false;
      const before = JSON.parse(s.saved).workspaces.design;
      const design = left === null ? before : JSON.parse(await save(s)).workspaces.design;
      if (left?.of != null) {
        const sizes = new Map(before.timeline.features.map((f) => [f.id, JSON.stringify(f.intent.parameters)]));
        for (const f of design.timeline.features)
          if (f.id !== left.of && ["box", "cylinder", "sphere"].includes(f.intent.type) && sizes.has(f.id) && sizes.get(f.id) !== JSON.stringify(f.intent.parameters))
            fail("selection agrees", `leaving the box typed in for ${left.of} changed ${f.id} from ${sizes.get(f.id)} to ${JSON.stringify(f.intent.parameters)}`);
      }
      const model = expectedView(design, new Set(view.failed));
      // A Combine's piece counts when the app shows it (as in the per-step check).
      const rows = model.rows.filter((r) => !r.piece || view.rows.includes(`${r.row} Body ${r.place}`));
      if (rows.length !== view.bodies) return false; // the per-step check reports that
      const blocks = [];
      const wrong = []; // every disagreement, so the message shows the whole pattern
      // A body hidden by its eye is not drawn, so its row selects nothing (browser.ts rowReferences) and the bodies in view are the rest (issue #42).
      // Listed by body id since Design data version 6 (35ec). The Bodies folder's eye hides every body (document.ts
      // bodyHidden; issues #42 and #248: a click landing on that eye left the monkey expecting every row to select).
      const shut = new Set(design.hidden ?? []);
      const folderShut = shut.has("folder-bodies");
      const isHidden = (body) => folderShut || shut.has(body);
      const inView = rows.filter((r) => !isHidden(r.body)).length;
      for (const { row, place, id, body, combined } of rows) {
        // A hidden body's row has no click of its own, so the selection stays what it was (issue #444: after Body 4's
        // row, clicking hidden Body 10's left Body 4 selected, which the monkey read as Body 10's row selecting it).
        const before = await page.evaluate(() => document.body.dataset.selection ?? "");
        await page.evaluate((row) => document.querySelector(`#browser .tree-row[data-node="${row}"]`).click(), row);
        await settle(page);
        const got = await page.evaluate(() => ({
          selection: document.body.dataset.selection ?? "",
          intent: document.getElementById("intent")?.textContent ?? "",
          volume: document.getElementById("volume")?.textContent ?? "",
          topology: document.getElementById("topology")?.textContent ?? "",
          stale: document.getElementById("stats")?.dataset.stale === "true",
          highlight: document.querySelector("#viewport").dataset.highlight ?? "",
          unit: document.documentElement.dataset.unit ?? "mm", // Settings' unit (U2c, issue #427): the screens show it, the design keeps mm
        }));
        const f = design.timeline.features.find((x) => x.id === id);
        const name = `Body ${place} (${f.intent.summary})`;
        if (isHidden(body)) {
          if (got.selection !== before) wrong.push(`clicking hidden ${name} changed the selection from "${before}" to "${got.selection}"`);
          blocks.push([]);
          continue;
        }
        // A piece is its own body ("body:<combine>/piece:k"), made by its Combine.
        if (got.selection !== body) wrong.push(`clicking ${name} selected "${got.selection}"`);
        if (got.intent !== summaryShown(f.intent.summary, got.unit)) wrong.push(`with ${name} selected the Feature panel says "${got.intent}" (in ${got.unit})`);
        const faces = /faces ([\d,]*)/.exec(got.highlight)?.[1].split(",").filter(Boolean).map(Number) ?? [];
        const shownFaces = Number(/(\d+) face/.exec(got.topology)?.[1]);
        if (!got.stale) {
          // A Combine's target and pieces are what the kernel made of them, which the file alone can't say.
          const want = combined ? null : volumeShown(modelVolume(design, f), got.unit);
          const volume = shownNumber(got.volume); // powers of ten too ("9.15 × 10⁻⁴ in³", issues #473, #480, #481)
          // The panel rounds to a few figures (shortQuantity in properties.ts); 0.5% is far inside the gap between any two different bodies the monkey makes, and far outside the kernel's 1e-6 relative volume error.
          if (want !== null && !(Math.abs(volume - want) <= 0.005 * want)) wrong.push(`with ${name} selected the Body panel shows ${got.volume}, but that body is ${want.toPrecision(6)} ${got.unit}³`);
          // With every body selected (one body alone) the app lights none of them on purpose (scene.ts), so the count is checked from two bodies up.
          if (inView > 1 && faces.length !== shownFaces) wrong.push(`with ${name} selected ${faces.length} faces light up, but the Body panel says it has ${shownFaces}`);
        }
        blocks.push(faces);
      }
      // joinBodies (scene.ts) numbers each body's faces after the previous body's, so the bodies' faces are back-to-back blocks in order.
      let next = 0;
      for (const [k, faces] of blocks.entries()) {
        if (!faces.length) continue;
        if (faces.some((x, i) => x !== faces[0] + i) || faces[0] !== next) wrong.push(`Body ${rows[k].place} lights faces ${faces[0]}..${faces.at(-1)}, but its faces should start at ${next}, after the bodies before it`);
        next = faces.at(-1) + 1;
      }
      await page.keyboard.press("Escape");
      if (wrong.length) fail("selection agrees", wrong.join("; "));
      return true;
    }
    case "unstick": {
      for (let i = 0; i < 4; i++) {
        await page.keyboard.press("Escape");
        await settle(page);
      }
      const view = await settle(page);
      if (view.dialogs.length) fail("never stuck", `${view.dialogs.join(", ")} stays open after Escape`);
      if (!view.design) {
        await switchTo(page, "design");
        await settle(page);
      }
      if ((await settle(page)).sketching) {
        const out = page.locator(WAY_OUT).first();
        if (!(await out.count())) fail("never stuck", "a sketch is open with no Cancel or Finish Sketch on screen");
        // Landed: the sketch closed, though Playwright's own wait after the press ran out (issue #398).
        await pressed(out, async () => !(await settle(page)).sketching);
      }
      const end = await settle(page);
      if (end.sketching) fail("never stuck", "still sketching after Finish Sketch");
      const ready = await page.evaluate(() => {
        const b = document.getElementById("create-sketch");
        return b !== null && !b.disabled;
      });
      if (!ready) fail("never stuck", "Create sketch is missing or off after leaving every mode");
      return true;
    }
  }
  throw new Error(`unknown action ${JSON.stringify(a)}`);
}

/** A console message that only reports a refused file (the app saying so is right, not an error). */
const refusal = () => false;

/**
 * Runs `actions` (or, with `random`, makes up `steps` of them) in a fresh
 * page, checking after each. Returns { actions, failure }: the actions done,
 * the last one the one that failed.
 */
async function run(browser, { actions, random, steps }) {
  const s = await open(browser);
  const done = [];
  try {
    await check(s);
    const count = actions ? actions.length : steps;
    for (let i = 0; i < count; i++) {
      if (Date.now() >= DEADLINE) return { actions: done, failure: null, cutOff: true, known: [...s.known], combined: s.combined.size, tried: s.tried };
      let a;
      if (actions) a = actions[i];
      else {
        const page = await s.page.evaluate(offered);
        a = nextAction(random, { ...page, haveSave: s.saved !== null, focus: process.env.MONKEY_FOCUS });
      }
      done.push(a);
      const did = await Promise.race([act(s, a), s.page.waitForTimeout(30000).then(() => fail("settles", "an action took over 30 s"))]);
      if (process.env.MONKEY_VERBOSE) console.log(`  ${i + 1}. ${did ? "" : "(not on the page) "}${JSON.stringify(a)}`);
      await check(s);
    }
    return { actions: done, failure: null, known: [...s.known], combined: s.combined.size, tried: s.tried };
  } catch (e) {
    const failure = e instanceof Failure ? { check: e.check, message: e.detail } : { check: "the tester itself", message: e.stack ?? String(e) };
    return { actions: done, failure, known: [...s.known], combined: s.combined.size, tried: s.tried };
  } finally {
    await s.context.close();
  }
}

/** Box 1 40 × 30 × 20 at the origin and Box 2 a 10 mm cube moved (100, 0, 0): apart, so a Cut of Box 2 from Box 1 asks first (as combine-cut-ask.mjs). */
const apartBoxes = (() => {
  const prov = (id, label, from = []) => ({ from, self: { id, label, workspace: "design" } });
  const box = (n, w, d, h) => ({ dependsOn: [], id: `feature-${n}`, intent: { parameters: { width: w, depth: d, height: h }, summary: `Box: ${w} × ${d} × ${h} mm`, type: "box" }, provenance: prov(`feature-${n}`, `Box ${n}`), suppressed: false });
  const move = { dependsOn: ["feature-2"], id: "feature-3", intent: { parameters: { pivotX: 0, pivotY: 0, pivotZ: 0, turnX: 0, turnY: 0, turnZ: 0, x: 100, y: 0, z: 0 }, summary: "Move Box 2 by (100, 0, 0) mm", type: "move", bodies: ["body:feature-2"] }, provenance: prov("feature-3", "Move 1", [{ id: "feature-2", label: "Box 2", workspace: "design" }]), suppressed: false };
  return { formatVersion: 2, links: [], materials: [], name: "apart", units: { length: "mm" }, workspaces: { design: { nextId: 4, profiles: [], sketches: [], version: 4, timeline: { features: [box(1, 40, 30, 20), box(2, 10, 10, 10), move] } } } };
})();

async function main() {
  const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: "error", ...(process.env.MONKEY_OUT ? { build: { outDir: process.env.MONKEY_OUT } } : {}) });
  const browser = await launch();
  const results = here("./monkey-results/");
  let failed = 0;
  let combinesMade = 0;
  let combinesTried = 0;
  const report = async (name, seed, out) => {
    combinesMade += out.combined ?? 0;
    combinesTried += out.tried ?? 0;
    const known = out.known.length ? `; known bug seen: ${out.known.join(", ")}` : "";
    // How many Combines the run made (35f1d): the hidden tool is only tested where the monkey gets it to OK.
    const combines = out.tried || out.combined ? `, ${out.combined} Combine${out.combined === 1 ? "" : "s"} made of ${out.tried} tried` : "";
    if (out.cutOff) return console.log(`${name}: cut off after ${out.actions.length} actions by the run's time limit (MONKEY_MINUTES ${MINUTES}), every check passed until then${combines}${known}`);
    if (!out.failure) return console.log(`${name}: pass (${out.actions.length} actions${combines}${known})`);
    failed++;
    console.log(`${name}: FAIL at action ${out.actions.length}: ${out.failure.check}: ${out.failure.message}`);
    mkdirSync(results, { recursive: true });
    writeFileSync(new URL("./.gitignore", results), "*\n"); // results are for the person running it; a kept case goes in regressions/
    const file = new URL(`./${name.replace(/[^\w.-]+/g, "-")}.json`, results);
    const keep = (actions, how) => writeFileSync(file, JSON.stringify({ seed, failure: out.failure, ...how, actions }, null, 2) + "\n");
    // The whole list first, so a job that runs out of time while shrinking still leaves the actions (issue #248: none were kept).
    keep(out.actions, { shrunk: false });
    if (process.env.MONKEY_SHRINK !== "0" && out.failure.check !== "the tester itself") {
      const want = signature(out.failure);
      const minutes = Number(process.env.MONKEY_SHRINK_MINUTES || 60);
      let cut = false; // a replay the run's time limit stopped, which says nothing about the failure
      const shrunk = await shrinkFailure(out.actions, async (candidate) => {
        const again = await run(browser, { actions: candidate });
        cut ||= Boolean(again.cutOff);
        return again.failure !== null && signature(again.failure) === want;
      }, { deadline: Math.min(Date.now() + minutes * 60_000, DEADLINE) });
      if (!shrunk.replayed && cut) {
        console.log("  the run's time limit came before its actions were replayed; the whole list is kept");
        keep(out.actions, { shrunk: false, outOfTime: true });
      } else if (!shrunk.replayed) {
        console.log("  did not fail again when its actions were replayed: a timing failure (a slow runner or a race); the whole list is kept");
        keep(out.actions, { shrunk: false, replayed: false });
      } else {
        console.log(`  shrunk to ${shrunk.list.length} actions in ${shrunk.tries} replays${shrunk.outOfTime ? ` (stopped after ${minutes} min: the shortest list found so far)` : ""}:`);
        for (const a of shrunk.list) console.log(`    ${JSON.stringify(a)}`);
        keep(shrunk.list, { shrunk: true, replayed: true, ...(shrunk.outOfTime ? { outOfTime: true } : {}) });
      }
    }
    console.log(`  saved to ${file.pathname}`);
  };
  try {
    // The tester's own check: Save takes the project file, not another
    // download that lands first (issue #362).
    {
      const s = await open(browser);
      try {
        JSON.parse(await save(s, { stray: true }));
        console.log("self-test save beside a stray download: pass");
      } catch (e) {
        failed++;
        console.log(`self-test save beside a stray download: FAIL: ${e.detail ?? e.message}`);
      } finally {
        await s.context.close();
      }
    }
    // And the check waits for a timeline Delete the kernel still plans (issue #650): with every kernel answer 800 ms
    // late, the bar read at once still shows the deleted Move while the file saved after it has none.
    {
      const s = await open(browser);
      try {
        await openFile(s, readFileSync(here("./timeline-card.spindle"), "utf8"), "timeline-card.spindle");
        await s.page.locator('#timeline li[data-item="feature-15"]').waitFor({ timeout: 20000 });
        await settle(s.page);
        await s.page.evaluate(() => {
          const send = Worker.prototype.postMessage;
          Worker.prototype.postMessage = function (message, ...rest) {
            setTimeout(() => send.call(this, message, ...rest), 800);
          };
        });
        await s.page.click('#timeline li[data-item="feature-15"]', { button: "right" });
        await s.page.locator("dialog[open] button", { hasText: /^Delete$/ }).click();
        const items = (await settle(s.page)).items.map((i) => i.id);
        const file = JSON.parse(await save(s)).workspaces.design.timeline.features.map((f) => f.id);
        if (JSON.stringify(items) !== JSON.stringify(file)) throw new Error(`bar ${items.join(",")}, file ${file.join(",")}`);
        if (file.includes("feature-15")) throw new Error("the Delete was never recorded");
        console.log("self-test check waits for a planned delete: pass");
      } catch (e) {
        failed++;
        console.log(`self-test check waits for a planned delete: FAIL: ${e.detail ?? e.message}`);
      } finally {
        await s.context.close();
      }
    }
    // And Undo pressed while a question waits for its answer (issue #945, seed 202612070: a Cut that removes nothing asks
    // first, cut-ask.ts, and the monkey's next action was undo-redo): the press waits for the answer, so nothing is taken
    // back yet and Redo has nothing to redo. Box 2, a 10 mm cube moved to x 100..110, shares no point with Box 1's 0..40.
    {
      const s = await open(browser);
      try {
        await openFile(s, JSON.stringify(apartBoxes), "apart.spindle");
        await s.page.locator('#timeline li[data-item="feature-3"]').waitFor({ timeout: 20000 });
        await check(s);
        await act(s, { do: "combine", a: 0, b: 0, op: "cut", keep: false, ok: true });
        await check(s);
        if (!(await s.page.evaluate(() => document.getElementById("cut-ask")?.open === true))) throw new Error("the Cut never asked");
        if (!(await act(s, { do: "undo-redo" }))) throw new Error("Undo was not pressed");
        await check(s);
        if (!(await s.page.evaluate(() => document.getElementById("cut-ask")?.open === true))) throw new Error("the question went without an answer");
        console.log("self-test undo while a question waits: pass");
      } catch (e) {
        failed++;
        console.log(`self-test undo while a question waits: FAIL: ${e.detail ?? e.message}`);
      } finally {
        await s.context.close();
      }
    }
    // And Reload while that question waits (issue #749, seed 202612091: a Cut, then a reload): nothing is recorded yet, so
    // the page asks before leaving (main.ts askBeforeLeaving, SL #708) and the monkey answers Stay, as it answers every
    // dialog: the project and the question stay as they were. It once waited 30 s for a reload the answer called off.
    {
      const s = await open(browser);
      try {
        await openFile(s, JSON.stringify(apartBoxes), "apart.spindle");
        await s.page.locator('#timeline li[data-item="feature-3"]').waitFor({ timeout: 20000 });
        await check(s);
        await act(s, { do: "combine", a: 0, b: 0, op: "cut", keep: false, ok: true });
        await check(s);
        if (!(await s.page.evaluate(() => document.getElementById("cut-ask")?.open === true))) throw new Error("the Cut never asked");
        const reloaded = await Promise.race([act(s, { do: "reload" }), new Promise((done) => setTimeout(() => done("late"), 20000))]);
        if (reloaded === "late") throw new Error("the reload took over 20 s");
        await check(s);
        if (!(await s.page.evaluate(() => document.getElementById("cut-ask")?.open === true))) throw new Error("the question went without an answer");
        console.log("self-test reload while a question waits: pass");
      } catch (e) {
        failed++;
        console.log(`self-test reload while a question waits: FAIL: ${e.detail ?? e.message}`);
      } finally {
        await s.context.close();
      }
    }
    // And the check waits for a project kept in this browser while it opens (issue #895: after Projects' Open the bar
    // was read before the project was read from the store, with nothing on the page marking the wait). Every store read
    // answers 800 ms late here; settled, the page must show the project opened.
    {
      const s = await open(browser);
      try {
        await openFile(s, JSON.stringify(apartBoxes), "apart.spindle");
        await s.page.locator('#timeline li[data-item="feature-3"]').waitFor({ timeout: 20000 });
        await check(s);
        await openFile(s, JSON.stringify({ ...apartBoxes, name: "one", workspaces: { design: { ...apartBoxes.workspaces.design, nextId: 2, timeline: { features: apartBoxes.workspaces.design.timeline.features.slice(0, 1) } } } }), "one.spindle");
        await s.page.waitForFunction(() => document.querySelectorAll("#timeline li[data-item]").length === 1, null, { timeout: 20000 });
        await check(s);
        await s.page.click("#file-menu");
        await s.page.click("#file-projects");
        const row = s.page.locator("#projects-items .project-row", { has: s.page.locator(".project-row-name", { hasText: /^apart$/ }) });
        await row.waitFor({ timeout: 20000 });
        await s.page.evaluate(() => {
          const get = IDBObjectStore.prototype.get;
          const on = Object.getOwnPropertyDescriptor(IDBRequest.prototype, "onsuccess");
          IDBObjectStore.prototype.get = function (...args) {
            const r = get.apply(this, args);
            Object.defineProperty(r, "onsuccess", { get: () => on.get.call(r), set: (fn) => on.set.call(r, fn && ((e) => setTimeout(() => fn.call(r, e), 800))) });
            return r;
          };
        });
        await row.locator(".project-open").click();
        const items = (await settle(s.page)).items.map((i) => i.id);
        if (!items.includes("feature-3")) throw new Error(`settled with the bar showing ${items.join(",")}, before the project opened`);
        await check(s);
        console.log("self-test check waits for a kept project opening: pass");
      } catch (e) {
        failed++;
        console.log(`self-test check waits for a kept project opening: FAIL: ${e.detail ?? e.message}`);
      } finally {
        await s.context.close();
      }
    }
    // And the check waits for an STL export still making its file (bug-reports #23, seed 359909647, last action the
    // toolbar's STL): a design with a Combine is exported from one rebuild on a body store of its own (move-tool.ts
    // endStls), whose bodies the kernel holds until the file is made. With every kernel answer 800 ms late, a check
    // read while it runs counted them as a leak.
    {
      const s = await open(browser);
      try {
        const lapped = { ...apartBoxes, name: "lapped", workspaces: { design: { ...apartBoxes.workspaces.design, timeline: { features: apartBoxes.workspaces.design.timeline.features.map((f) => (f.id === "feature-3" ? { ...f, intent: { ...f.intent, parameters: { ...f.intent.parameters, x: 35 }, summary: "Move Box 2 by (35, 0, 0) mm" } } : f)) } } } };
        await openFile(s, JSON.stringify(lapped), "lapped.spindle");
        await s.page.locator('#timeline li[data-item="feature-3"]').waitFor({ timeout: 20000 });
        await check(s);
        await act(s, { do: "combine", a: 0, b: 0, op: "join", keep: false, ok: true });
        await check(s);
        if (!(await s.page.evaluate(() => [...document.querySelectorAll("#timeline li[data-item]")].length === 4))) throw new Error("the Combine was never made");
        await s.page.evaluate(() => {
          const send = Worker.prototype.postMessage;
          Worker.prototype.postMessage = function (message, ...rest) {
            setTimeout(() => send.call(this, message, ...rest), 800);
          };
        });
        const held = await s.page.evaluate(() => window.fissionTest.bodyCount());
        await s.page.click("#tool-export_stl");
        // The export's own store must be seen at work, or this tests nothing.
        await s.page.waitForFunction(() => window.fissionTest.ownStores() > 0, null, { timeout: 5000, polling: 20 });
        await check(s);
        // And once it is closed every body it built is freed: the kernel holds what it held before the export.
        const after = await s.page.evaluate(() => window.fissionTest.bodyCount());
        if (after !== held) throw new Error(`the kernel held ${held} bodies before the export and ${after} after it`);
        console.log("self-test check waits for an STL export: pass");
      } catch (e) {
        failed++;
        console.log(`self-test check waits for an STL export: FAIL: ${e.detail ?? e.message}`);
      } finally {
        await s.context.close();
      }
    }
    // And no key presses a control that leaves the app (private bug-reports #114): the sign-in dialog opens with its
    // Google button focused, and Enter or a typed space there would leave for Google's page.
    {
      const s = await open(browser);
      try {
        await s.page.click("#account-open");
        await s.page.waitForFunction((leaves) => document.activeElement?.closest(leaves) != null, LEAVES, { timeout: 5000 }); // else this tests nothing
        const at = s.page.url();
        for (const key of ["Enter", "Space"]) if (await act(s, { do: "key", key })) throw new Error(`${key} was pressed on it`);
        if (!(await act(s, { do: "key", key: "Escape" }))) throw new Error("Escape was not pressed");
        await check(s);
        if (s.page.url() !== at) throw new Error(`the page went to ${s.page.url()}`);
        console.log("self-test no key leaves the app: pass");
      } catch (e) {
        failed++;
        console.log(`self-test no key leaves the app: FAIL: ${e.detail ?? e.message}`);
      } finally {
        await s.context.close();
      }
    }
    // And a size left half typed is judged as the panel shows it once the box is left (private bug-reports #119), while a
    // panel that goes on showing the half-typed size is still caught: one that says 1 for the height of 20 is planted on the page.
    {
      const s = await open(browser);
      try {
        await openFile(s, JSON.stringify(apartBoxes), "apart.spindle");
        await s.page.locator('#timeline li[data-item="feature-3"]').waitFor({ timeout: 20000 });
        await check(s);
        await s.page.click('#browser .tree-row[data-node="body-1"]');
        await settle(s.page);
        if (!(await act(s, { do: "type", sel: "#height", text: "1e", finish: "none" }))) throw new Error("the Height box took no typing");
        await check(s);
        const typed = JSON.parse(s.saved).workspaces.design.timeline.features[0].intent.parameters.height;
        if (typed !== 1) throw new Error(`the file saved while typing has height ${typed}, not 1, so this tests nothing`);
        if (!(await act(s, { do: "select-bodies" }))) throw new Error("the bodies were not selected");
        await s.page.evaluate(() => {
          const intent = document.getElementById("intent");
          const lie = () => intent.textContent.includes("× 20 mm") && (intent.textContent = intent.textContent.replace("× 20 mm", "× 1 mm"));
          new MutationObserver(lie).observe(intent, { childList: true, characterData: true, subtree: true });
        });
        await s.page.click('#browser .tree-row[data-node="body-1"]');
        await settle(s.page);
        if (!(await act(s, { do: "type", sel: "#height", text: "1e", finish: "none" }))) throw new Error("the Height box took no typing again");
        await check(s);
        const said = await act(s, { do: "select-bodies" }).then(() => "nothing", (e) => `${e.check}: ${e.detail ?? e.message}`);
        if (!/selection agrees.*Feature panel says "Box: 40 × 30 × 1 mm"/.test(said)) throw new Error(`a wrong panel was not caught; it said: ${said}`);
        console.log("self-test a half-typed size is judged once left: pass");
      } catch (e) {
        failed++;
        console.log(`self-test a half-typed size is judged once left: FAIL: ${e.detail ?? e.message}`);
      } finally {
        await s.context.close();
      }
    }
    // And a page that doesn't settle says what the kernel was doing (private bug-reports #115): nothing, or an answer that never came.
    for (const [name, never, says] of [
      ["a page changing by itself", false, /still changing 6 s .*; 0 kernel answers, 0\.0 s of its work\)$/],
      ["a kernel that never answers", true, /still changing 6 s .*; 0 kernel answers, 0\.0 s of its work, \d+ still waited for, the oldest [5-7]\.\d s\)$/],
    ]) {
      const s = await open(browser);
      try {
        await s.page.evaluate((never) => {
          // A worker with nothing in it: no call to it is ever answered.
          if (never) new Worker(URL.createObjectURL(new Blob([""]))).postMessage({ id: 1, op: "never" });
          let n = 0;
          setInterval(() => (document.querySelector("#viewport").dataset.planted = String(n++)), 50);
        }, never);
        const said = await settle(s.page).then(() => "nothing", (e) => e.message);
        if (!says.test(said)) throw new Error(`it said: ${said}`);
        console.log(`self-test ${name} says so: pass`);
      } catch (e) {
        failed++;
        console.log(`self-test ${name} says so: FAIL: ${e.detail ?? e.message}`);
      } finally {
        await s.context.close();
      }
    }
    // And two saves give two files when the first click reached the page late, as on a slow runner (issue #454).
    {
      const s = await open(browser);
      try {
        await save(s, { lag: 400 });
        JSON.parse(await save(s));
        console.log("self-test save after a late click: pass");
      } catch (e) {
        failed++;
        console.log(`self-test save after a late click: FAIL: ${e.detail ?? e.message}`);
      } finally {
        await s.context.close();
      }
    }
    if (process.env.MONKEY_REPLAY) {
      const saved = JSON.parse(readFileSync(process.env.MONKEY_REPLAY, "utf8"));
      await report(`replay ${process.env.MONKEY_REPLAY.split("/").at(-1)}`, saved.seed, await run(browser, { actions: saved.actions }));
    } else {
      const regressions = here("./regressions/");
      for (const f of existsSync(regressions) && !process.env.MONKEY_NO_REGRESSIONS ? readdirSync(regressions).filter((f) => /^monkey-.*\.json$/.test(f)) : []) {
        const saved = JSON.parse(readFileSync(new URL(f, regressions), "utf8"));
        await report(`regression ${f}`, saved.seed, await run(browser, { actions: saved.actions }));
      }
      const seeds = process.env.FISSION_SEED ? [Number(process.env.FISSION_SEED)] : seedList(process.env.MONKEY_SEEDS || "1-3");
      for (const seed of seeds) {
        if (Date.now() >= DEADLINE) {
          console.log(`seed ${seed}: not started: the run's time limit (MONKEY_MINUTES ${MINUTES}) came first`);
          continue;
        }
        await report(`seed ${seed}`, seed, await run(browser, { random: rng(seed), steps: STEPS }));
      }
    }
  } finally {
    await browser.close();
    await server.close();
  }
  // Read by monkey_night.py: a night that never got Combine to OK has not tested it (35f1d).
  console.log(`monkey: ${combinesMade} Combine${combinesMade === 1 ? "" : "s"} made, ${combinesTried} tried`);
  console.log(failed ? `monkey: ${failed} failed` : "monkey: all passed");
  process.exitCode = failed ? 1 : 0;
}

await main();

