// The one launcher every browser test uses: Chromium by default, or the
// engine E2E_BROWSER names (chromium, firefox or webkit), so CI runs the
// same tests in all three (testing catch-up TC4). In this sandbox Chromium
// comes from /opt/pw-browsers; elsewhere Playwright's own builds are used
// (`npx playwright install --with-deps chromium firefox webkit`).
import { existsSync } from "node:fs";
import { chromium, firefox, webkit } from "playwright";

const ENGINES = { chromium, firefox, webkit };
export const browserName = process.env.E2E_BROWSER || "chromium";
if (!(browserName in ENGINES)) throw new Error(`E2E_BROWSER must be chromium, firefox or webkit, not ${browserName}`);

/**
 * Waits until the kernel holds `n` bodies (`window.fissionTest.bodyCount()`,
 * `?test-hooks`), polling from here: Playwright's waitForFunction takes the
 * Promise an async predicate returns as true at once, so it never waited
 * on a count. Fails naming the count it saw last.
 */
export async function untilBodies(page, n, what = `${n} bodies in the kernel`, timeout = 15000) {
  const end = Date.now() + timeout;
  for (;;) {
    const count = await page.evaluate(() => window.fissionTest?.bodyCount() ?? null);
    if (count === n) return;
    if (Date.now() > end) throw new Error(`${what}: the kernel holds ${count} bodies, not ${n}`);
    await page.waitForTimeout(50);
  }
}

/**
 * Errors seen on the pages and contexts given to `watchErrors` (test audit 2026-11-18 E-7: several checks collected page
 * errors and never read them, or never listened at all, so an uncaught exception after the feature had done its visible
 * part passed). Each entry names its kind: an uncaught exception or unhandled rejection, a console.error, a request
 * that failed (one aborted by a navigation or a closed page, net::ERR_ABORTED, is not an error).
 */
const watched = [];
/**
 * Records every error of `target` (a page, or a context: each of its pages, now and later) less the ones `allow` names
 * (strings found in the text, or RegExps), which a check causes on purpose. Returns `target`. Every file that calls it
 * calls `assertNoErrors()` once its checks are done (e2e/checks.test.mjs holds them to it).
 */
export function watchErrors(target, allow = []) {
  const allowed = (text) => allow.some((a) => (a instanceof RegExp ? a.test(text) : text.includes(a)));
  const note = (kind, text) => !allowed(text) && watched.push(`${kind}: ${text}`);
  const page = (p) => {
    p.on("pageerror", (e) => note("uncaught", process.env.STACKS ? (e.stack ?? e.message) : e.message));
    p.on("console", (m) => m.type() === "error" && note("console.error", m.text()));
    p.on("requestfailed", (r) => {
      const why = r.failure()?.errorText ?? "";
      if (!/ERR_ABORTED|NS_BINDING_ABORTED|cancelled/i.test(why)) note("request failed", `${r.url()} ${why}`);
    });
  };
  if (typeof target.newPage === "function") {
    for (const p of target.pages()) page(p);
    target.on("page", page);
  } else page(target);
  return target;
}
/** Every error `watchErrors` recorded so far (a copy). */
export const errorsSeen = () => [...watched];
/** Fails, listing them, if `watchErrors` recorded any error; then starts afresh. */
export function assertNoErrors(what = "no page errors, console errors or failed requests") {
  const seen = watched.splice(0);
  if (seen.length) throw new Error(`${what}, but ${seen.length}:\n  ${seen.join("\n  ")}`);
}

/**
 * [min, max] of a list of numbers, by a loop (test audit 2026-12-04 AE-6): Math.min(...list) throws a RangeError past about
 * 100k values, which a finer STL (a sphere since kernel 0.33.88, curved booleans next) reaches, and reads as a flake. A NaN
 * anywhere gives [NaN, NaN], as Math.min and Math.max do, so a broken mesh never passes; an empty list gives [Infinity, -Infinity].
 */
export function extent(values) {
  let lo = Infinity, hi = -Infinity;
  for (const v of values) {
    if (Number.isNaN(v)) return [NaN, NaN];
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return [lo, hi];
}
/** [min, max] for x, y and z of a list of points ([x, y, z] each), by `extent`. */
export const bounds = (pts) => [0, 1, 2].map((i) => extent(pts.map((p) => p[i])));

/**
 * Pushes into the check's own `list` every uncaught exception of `page` (its message, as the checks' old
 * `page.on("pageerror", …)` did) and every console.error ("console.error: " and its text), less the ones `allow` names
 * (strings found in the text, or RegExps), which a check causes on purpose (test audit 2026-12-04 AE-2: about 180 checks
 * listened for uncaught exceptions only, so an error the app caught and logged passed). The check's own assertion on
 * `list` then fails on either. The browser's own "Failed to load resource" lines are left out: they report a request
 * that failed (a check's fake service answering 404, or no network on purpose), which the app hears as an answer and the
 * check judges by what it shows; watchErrors is for checks that want failed requests too. Returns `page`.
 */
export function listenErrors(page, list, allow = []) {
  const allowed = (text) => allow.some((a) => (a instanceof RegExp ? a.test(text) : text.includes(a)));
  page.on("pageerror", (e) => !allowed(e.message) && list.push(e.message));
  page.on("console", (m) => {
    if (m.type() !== "error" || m.text().startsWith("Failed to load resource")) return;
    const text = `console.error: ${m.text()}`;
    if (!allowed(text)) list.push(text);
  });
  return page;
}

/** Checks chosen under ONLY so far in this file. */
let chosenCount = 0;
let onlyArmed = false;
/**
 * Whether the check `name` runs: always, unless ONLY is set, then when `match(ONLY, name)` (by default, its name holds
 * ONLY). With ONLY set, a file in which no check was chosen fails as it exits ("ONLY matched nothing"), so a stray ONLY
 * (an env file, a matrix variable) never runs zero checks and reads "all passed" (test audit 2026-11-18 E-11).
 */
export function chosen(name, match = (only, n) => n.includes(only)) {
  const only = process.env.ONLY;
  if (!only) return true;
  if (!onlyArmed) {
    onlyArmed = true;
    process.on("exit", () => {
      if (chosenCount > 0) return;
      console.log(`not ok - ONLY=${JSON.stringify(only)} matched no check in this file: nothing was tested`);
      process.exitCode = 1;
    });
  }
  const yes = Boolean(match(only, name));
  if (yes) chosenCount++;
  return yes;
}

/** Launches the chosen browser; `args`, command-line switches for Chromium (e2e/kernel-restart.mjs caps WebAssembly memory). */
export function launch(args = []) {
  // E2E_CHROMIUM runs the Chromium checks on another build, for example CI's
  // (Playwright's own, "Chrome for Testing", a newer Chrome than a sandbox
  // may have); otherwise a sandbox's preinstalled Chromium, else Playwright's.
  const sandboxChromium = process.env.E2E_CHROMIUM || "/opt/pw-browsers/chromium";
  const options = browserName === "chromium" && existsSync(sandboxChromium) ? { executablePath: sandboxChromium } : {};
  // Headless Firefox on a CI machine with no graphics card refuses WebGL
  // ("AllowWebgl2:false restricts context creation"), so nothing would be
  // drawn; these let it use its software renderer, as Chromium does.
  // Headless, it still found no GL driver ("Exhausted GL driver options"),
  // so CI runs it with a window on a virtual screen (xvfb-run, E2E_HEADED=1)
  // and Mesa's software GL.
  if (browserName === "firefox") options.firefoxUserPrefs = { "webgl.force-enabled": true, "webgl.disabled": false, "webgl.enable-webgl2": true };
  if (process.env.E2E_HEADED) options.headless = false;
  if (browserName === "chromium" && args.length) options.args = args;
  return ENGINES[browserName].launch(options).then(underTestCSP);
}

/** A tool panel's OK or Cancel. */
const FINISHING = /^#(extrude|feature-edit|move|combine|chamfer|shell|pattern|construct)-(ok|cancel)$/;
/**
 * On a phone a tool has one set of finishing buttons, the bar's over the view (#float-finish, #float-cancel); its panel's own OK and Cancel are
 * hidden while the bar is up. So a press on a panel's OK or Cancel lands on the one a person sees. Only a press: what a check reads of the panel's
 * buttons stays theirs, and e2e/phone-sheet.mjs checks that just the bar's are shown.
 */
function onPhoneBar(page) {
  for (const m of ["tap", "click"]) {
    const was = page[m].bind(page);
    page[m] = async (sel, ...rest) => {
      const which = typeof sel === "string" ? FINISHING.exec(sel) : null;
      if (which && (await page.isVisible("#phone-float")) && !(await page.isVisible(sel))) return was(which[2] === "ok" ? "#float-finish" : "#float-cancel", ...rest);
      return was(sel, ...rest);
    };
  }
  return page;
}

/**
 * The app's Content Security Policy (index.html, audit S10) refuses strings
 * run as script, and Playwright's waitForFunction polls by evaluating one in
 * the page, so every context these tests open bypasses the policy unless it
 * passes `bypassCSP: false`. e2e/framing.mjs does, and checks the app under
 * the real policy there (the kernel's WebAssembly, what it refuses).
 * WebKit's bypassCSP ignores a policy given in a <meta> tag, so there the
 * app's page is served with that tag taken out instead.
 *
 * They also emulate a device that prefers dark (`colorScheme: "dark"`; Playwright's own default is light, which would turn the app light under
 * its default "follow the device" theme): the checks were written against the dark theme, and e2e/theme.mjs names the scheme it wants.
 *
 * They block the app's service worker too (offline mode) unless given
 * `serviceWorkers: "allow"`: requests it answers never reach page.route,
 * which many checks use. e2e/offline.mjs allows it and checks it.
 */
function underTestCSP(browser) {
  const newContext = browser.newContext.bind(browser);
  const newPage = browser.newPage.bind(browser);
  browser.newContext = async (options = {}) => {
    const { tooltips, landing, ...rest } = options;
    options = rest;
    const context = await newContext({ bypassCSP: true, serviceWorkers: "block", colorScheme: "dark", ...options });
    if (context && !tooltips) await noTooltips(context);
    if (context && !landing) await pastLanding(context);
    if (context && options.bypassCSP !== false && STRIP_META_CSP) await stripMetaCSP(context);
    if (context) await slowKernel(context);
    if (context) await withViewPicture(context);
    if (context) {
      const open = context.newPage.bind(context);
      context.newPage = async () => onPhoneBar(await open());
    }
    return context;
  };
  browser.newPage = async (options = {}) => {
    const { tooltips, landing, ...rest } = options;
    options = rest;
    const page = await newPage({ bypassCSP: true, serviceWorkers: "block", colorScheme: "dark", ...options });
    if (!tooltips) await noTooltips(page.context());
    if (!landing) await pastLanding(page.context());
    if (options.bypassCSP !== false && STRIP_META_CSP) await stripMetaCSP(page.context());
    await slowKernel(page.context());
    await withViewPicture(page.context());
    return onPhoneBar(page);
  };
  return browser;
}

/**
 * The app's instant tooltips (packages/ui tooltip.ts) keep an element's title from the browser while the pointer is on it, which is exactly where
 * many checks read it (the Undo button after a click). So every context starts with them off (the app's test build honours `window.__noTooltips`);
 * e2e/tooltip.mjs asks for them with `tooltips: true`.
 */
const quiet = new WeakSet();
async function noTooltips(context) {
  if (quiet.has(context)) return;
  quiet.add(context);
  await context.addInitScript(() => (window.__noTooltips = true));
}

/**
 * The 3D view's canvas runs on under the cards round it (viewport bleed.ts), so the view a person sees between them is
 * the box of its element, #viewport, and that is what the checks measure and aim in. `window.viewPicture()` is what is
 * drawn in that box, for the checks that read pixels: a canvas of just that piece, at the screen's own pixels, whose
 * getBoundingClientRect() is the view's.
 */
const pictured = new WeakSet();
async function withViewPicture(context) {
  if (pictured.has(context)) return;
  pictured.add(context);
  await context.addInitScript(() => {
    window.viewPicture = () => {
      const view = document.querySelector("#viewport");
      const drawn = view.querySelector("canvas");
      const [box, all] = [view.getBoundingClientRect(), drawn.getBoundingClientRect()];
      const scale = drawn.width / all.width;
      const piece = document.createElement("canvas");
      [piece.width, piece.height] = [Math.round(box.width * scale), Math.round(box.height * scale)];
      piece.getContext("2d").drawImage(drawn, Math.round((all.left - box.left) * scale), Math.round((all.top - box.top) * scale));
      piece.getBoundingClientRect = () => box;
      return piece;
    };
  });
}

/**
 * The landing page (index.html #landing, public/landing-init.js) shows on a plain first visit, over the app, and most
 * checks open the plain address in a fresh browser. So every context starts as a browser that has been here before
 * (the landing's own LANDED key), unless given `landing: true`: e2e/landing.mjs asks for the first visit.
 */
const landed = new WeakSet();
async function pastLanding(context) {
  if (landed.has(context)) return;
  landed.add(context);
  await context.addInitScript(() => {
    try {
      if (!localStorage.getItem("spindle-landed")) localStorage.setItem("spindle-landed", "e2e");
    } catch {
      // Storage refused (a check's own init script): the gate shows the app anyway.
    }
  });
}

const STRIP_META_CSP = browserName === "webkit";
const META_CSP = /<meta http-equiv="Content-Security-Policy"[^>]*>/;

/** Serves the app's HTML pages to `context` without the CSP <meta> tag. */
function stripMetaCSP(context) {
  return context.route(
    (url) => url.protocol.startsWith("http") && (url.pathname.endsWith("/") || url.pathname.endsWith(".html")),
    async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      await route.fulfill({ response, body: body.replace(META_CSP, "") });
    },
  );
}

/**
 * E2E_KERNEL_DELAY=ms holds each kernel worker answer back a random 0 to ms
 * milliseconds (seeded by E2E_KERNEL_SEED, in order: never overtaking the
 * one before), so the app's rebuilds land at the moments a slow CI runner
 * sees. Checks must pass under it: a check that reads the page while a
 * rebuild is still on its way and passes only when it lands first has a race.
 */
const KERNEL_DELAY = Number(process.env.E2E_KERNEL_DELAY || 0);
const KERNEL_SEED = Number(process.env.E2E_KERNEL_SEED || 1);
const delayed = new WeakSet();
async function slowKernel(context) {
  if (!(KERNEL_DELAY > 0) || delayed.has(context)) return;
  delayed.add(context);
  await context.addInitScript(([max, seed]) => {
    let s = seed >>> 0 || 1;
    const random = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const Real = window.Worker;
    window.Worker = class extends Real {
      constructor(...args) {
        super(...args);
        let last = 0;
        let handler = null;
        super.onmessage = (event) => {
          const at = Math.max(last, performance.now() + random() * max);
          last = at;
          setTimeout(() => handler?.call(this, event), at - performance.now());
        };
        Object.defineProperty(this, "onmessage", { get: () => handler, set: (f) => (handler = f) });
      }
    };
  }, [KERNEL_DELAY, KERNEL_SEED]);
}
