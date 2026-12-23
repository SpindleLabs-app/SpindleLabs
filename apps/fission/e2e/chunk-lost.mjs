// Browser check of a part of the app's code that couldn't download (Ben,
// 2026-12-18: opening "f1-sf25-style.spindle" said "Couldn't open …: Failed
// to fetch dynamically imported module: …/assets/live-BJKi1zXm.js"). The
// built app loads some code only when first needed (live design with ?live,
// the example models, accounts, the demo), each file named by its contents,
// and a deploy removes the last build's, so a tab older than the site asks
// for a file that answers 404. The site is served as the live site serves it
// (live-site.mjs: `deploy()` renames every file and the old names answer
// 404). Three ways in, each must end with the design kept and a way to the
// new build, never a file that won't open:
// - Ben's: the browser hands over the old page (kept from before a deploy;
//   this tab already reloaded once for the new build, so it doesn't again,
//   fresh-open.ts), and the live design code it never fetched is gone: the
//   notice says SpindleLabs was updated, and a .spindle file still opens
//   (opening waited on live design's start, which had failed); Reload opens
//   the new build with that design;
// - a deploy while the page is open, then Insert ▾ > Example models, whose
//   file is gone: the example is refused in words, the notice says updated,
//   Reload opens the new build with the design;
// - the network drops that file (same build): the notice says part of the
//   app couldn't download; the design stays;
// - the site answers 404 once with an answer the browser may keep a year
//   (same build): Reload gets the file all the same, and the kernel's own
//   file is had without a reload.
// 393 px (Ben's phone, taps) and 1280 px. `E2E_SHOTS` saves screenshots.
// Run with `npm run e2e` (after `npm run build`); a deliberate break (the
// live start's failure passed on again, src/live-switch.ts `liveStarted`)
// fails the first check with Ben's words.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { launch, listenErrors, untilBodies } from "./browser.mjs";
import { liveSite } from "./live-site.mjs";

const UPDATED = "SpindleLabs was updated while this page was open. Reload to get the new version; your design is kept."; // src/kernel-lost.ts
const PART_MISSING = "Part of SpindleLabs couldn't download. Check the connection, then reload; your design is kept."; // src/chunk-lost.ts
const RELOADED_TO = "spindlelabs.reloaded-to"; // src/fresh-open.ts
const project = readFileSync(new URL("./regressions/phone-project-all-red.spindle", import.meta.url));
const ITEMS = 8; // the project's timeline items (app-updated.mjs ALL)
const BODIES = 4; // one body per feature, all built
// Console words the page may say here: live design's start failing is reported (live-switch.ts `liveStarted`), and
// Firefox's own report of the gone file (the server answers 404 with a page), as Chromium's "Failed to load resource"
// is left out by listenErrors itself.
const ALLOW = [/Live design couldn't start/, /Loading module from “[^”]*\/assets\/[^”]*” was blocked because of a disallowed MIME type/];
const browser = await launch();
const shots = process.env.E2E_SHOTS;
let failed = false;

async function check(name, fn) {
  try {
    await fn();
    console.log(`PASS ${name}`);
  } catch (e) {
    failed = true;
    console.log(`FAIL ${name}\n  ${e.stack ?? e}`);
  }
}

const screen = (width) => (width === 393 ? { viewport: { width, height: 852 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true } : { viewport: { width, height: 800 } });
const press = (page, sel, width) => (width === 393 ? page.tap(sel) : page.click(sel));
const items = (page) => page.$$eval("#timeline li[data-item]", (lis) => lis.length);
const notice = async (page, kind) => {
  await page.waitForSelector(`#app-update[data-kind="${kind}"]`, { timeout: 20000 });
  return page.textContent("#app-update span");
};
/** Opens the project by File > Open's picker, as Ben did; fails with what the app said if it didn't open. */
async function open(page) {
  await page.setInputFiles("#open-file", { name: "f1-sf25-style.spindle", mimeType: "application/octet-stream", buffer: project });
  try {
    await page.waitForFunction((n) => document.querySelectorAll("#timeline li[data-item]").length === n, ITEMS, { timeout: 20000 });
  } catch {
    const said = await page.evaluate(() => [...document.querySelectorAll("body *")].map((e) => (e.children.length === 0 ? e.textContent : "")).find((t) => t.includes("Couldn't open")) ?? "nothing");
    throw new Error(`the file didn't open; the app said: ${said}`);
  }
  await untilBodies(page, BODIES, "the opened project's bodies");
}
/** The build `site` serves now: its page's scripts, as kernel-lost.ts `liveBuild` names them. */
async function servedBuild(site) {
  const html = await (await fetch(site.url, { cache: "no-store" })).text();
  return [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => new URL(m[1], site.url).pathname).sort().join("\n");
}
/** Reload by the notice's button: the new build (its scripts renamed by the deploy, v1) with the design kept. */
async function reloadIntoNew(page, width) {
  await Promise.all([page.waitForNavigation(), press(page, "#app-update-reload", width)]);
  await page.waitForFunction(() => [...document.scripts].some((s) => /v1\.js$/.test(s.src)), null, { timeout: 20000 });
  await page.waitForFunction(() => window.fissionTest !== undefined);
  await page.waitForFunction((n) => document.querySelectorAll("#timeline li[data-item]").length === n, ITEMS, { timeout: 20000 });
  await untilBodies(page, BODIES, "every body built on the new build");
  assert.equal(await page.$("#app-update"), null, "no notice on the new build");
}

let port = 4251;
for (const width of [393, 1280]) {
  await check(`${width} px: an old page whose live design code is gone (Ben's): "updated", the file still opens, Reload keeps it`, async () => {
    const site = await liveSite(port++);
    const kept = site.browserCache({ wasm: true }); // the kernel too: the page has its engine, as Ben's had
    // The browser kept only what the old page had fetched: not the live design code (it loads only with ?live). Its
    // style sheet kept, so the failure is the script's own, in Ben's words ("Failed to fetch dynamically imported module").
    for (const path of [...kept.keys()]) if (/^\/assets\/live-.*\.js$/.test(path)) kept.delete(path);
    site.deploy();
    const now = await servedBuild(site);
    const context = await browser.newContext(screen(width));
    // This tab has already reloaded once for the new build and the browser still handed the old page (fresh-open.ts):
    // it never reloads by itself again, as for Ben once he had started.
    await context.addInitScript(([key, build]) => sessionStorage.getItem(key) ?? sessionStorage.setItem(key, build), [RELOADED_TO, now]);
    let loads = 0;
    await context.route("**/*", (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const navigation = request.isNavigationRequest() && path === "/";
      if (navigation) loads++;
      const file = path === "/" && !navigation ? undefined : kept.get(path); // the app's own look at the page asks past every cache
      if (file && (!navigation || loads === 1)) return route.fulfill({ status: 200, contentType: file.contentType, body: file.body });
      return route.continue();
    });
    const page = await context.newPage();
    const errors = [];
    listenErrors(page, errors, ALLOW);
    try {
      await page.goto(`${site.url}?live&test-hooks`);
      await page.waitForFunction(() => window.fissionTest !== undefined);
      assert.equal(await notice(page, "updated"), UPDATED, "the live design code is gone: the page is older than the site");
      await open(page);
      if (shots) await page.screenshot({ path: `${shots}/chunk-lost-opened-${width}.png` });
      await reloadIntoNew(page, width);
      assert.equal(loads, 2, "the old page, then the new build: one reload, by the button");
      assert.deepEqual(errors, [], "no uncaught errors");
    } finally {
      await context.close();
      await site.close();
    }
  });

  await check(`${width} px: a deploy while open, then Insert ▾ > Example models, its file gone: refused in words, "updated", Reload keeps the design`, async () => {
    const site = await liveSite(port++);
    const context = await browser.newContext(screen(width));
    const page = await context.newPage();
    const errors = [];
    listenErrors(page, errors, ALLOW);
    try {
      await page.goto(`${site.url}?test-hooks#design`);
      await page.waitForFunction(() => window.fissionTest !== undefined);
      await open(page);
      site.deploy();
      await press(page, "#insert", width);
      await press(page, "#insert-example-gingerbread-house", width);
      assert.equal(await notice(page, "updated"), UPDATED);
      await page.waitForFunction(() => document.body.textContent.includes("Gingerbread house couldn't be added"), null, { timeout: 10000 });
      assert.equal(await items(page), ITEMS, "the design as it was: nothing added, nothing lost");
      if (shots) await page.screenshot({ path: `${shots}/chunk-lost-updated-${width}.png` });
      await reloadIntoNew(page, width);
      assert.deepEqual(errors, [], "no uncaught errors");
    } finally {
      await context.close();
      await site.close();
    }
  });

  await check(`${width} px: the network drops an example model's file (same build): "couldn't download", the design kept, no reload`, async () => {
    const site = await liveSite(port++);
    const context = await browser.newContext(screen(width));
    const page = await context.newPage();
    const errors = [];
    listenErrors(page, errors, ALLOW);
    try {
      await page.goto(`${site.url}?test-hooks#design`);
      await page.waitForFunction(() => window.fissionTest !== undefined);
      await open(page);
      await page.route("**/assets/gingerbread-house-*.js", (route) => route.abort("internetdisconnected"));
      await page.evaluate(() => (window.fissionTestLoaded = true)); // gone if the page reloads
      await press(page, "#insert", width);
      await press(page, "#insert-example-gingerbread-house", width);
      assert.equal(await notice(page, "part-missing"), PART_MISSING);
      await page.waitForFunction(() => document.body.textContent.includes("Gingerbread house couldn't be added"), null, { timeout: 10000 });
      assert.equal(await items(page), ITEMS, "the design as it was");
      assert.equal(await page.evaluate(() => window.fissionTestLoaded), true, "the same page: nothing reloaded by itself while working");
      if (shots) await page.screenshot({ path: `${shots}/chunk-lost-network-${width}.png` });
      assert.deepEqual(errors, [], "no uncaught errors");
    } finally {
      await context.close();
      await site.close();
    }
  });
}

await check("a 404 the browser may keep: the kernel starts by itself, and an example's file is had after Reload", async () => {
  const site = await liveSite(port++);
  const context = await browser.newContext(screen(1280));
  const page = await context.newPage();
  const count = (n, more) => page.waitForFunction(([k, m]) => { const have = document.querySelectorAll("#timeline li[data-item]").length; return m ? have > k : have === k; }, [n, more], { timeout: 20000 });
  try {
    site.blip(/\.wasm$/);
    await page.goto(`${site.url}?test-hooks#design`);
    await page.waitForFunction(() => /kernel v/.test(document.querySelector("#version")?.textContent ?? ""), null, { timeout: 20000 });
    await open(page);
    site.blip(/gingerbread-house-.*\.js$/);
    await press(page, "#insert", 1280);
    await press(page, "#insert-example-gingerbread-house", 1280);
    assert.equal(await notice(page, "part-missing"), PART_MISSING);
    await Promise.all([page.waitForNavigation(), page.click("#app-update-reload")]);
    await count(ITEMS, false);
    await press(page, "#insert", 1280);
    await press(page, "#insert-example-gingerbread-house", 1280);
    await count(ITEMS, true);
  } finally {
    await context.close();
    await site.close();
  }
});

await browser.close();
if (failed) process.exit(1);
