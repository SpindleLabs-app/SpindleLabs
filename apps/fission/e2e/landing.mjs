// The landing page in the browser (index.html #landing, public/landing-init.js, src/landing.ts; Ben 2026-12-10): a
// plain first visit opens on it with the app hidden behind and still loading; its three picks sit in the first screen
// at 1280 px (mouse) and 375 px (taps), keys pressed on it never reach the app's shortcuts, each pick is counted and
// remembered (a reload opens the app), and nothing spills sideways. "Start a blank design" leaves the empty design
// with its start card; "Watch a drone frame being built" is the ?demo tour; "Open the robot arm" puts the 91-body arm
// into the blank design through Insert ▾ as one undo step (its 272 items). Every other address (?demo, ?all, #design) opens the app as
// before, and ?welcome shows the page again. Deliberate breaks: the page's click listener taken out (Start then does
// nothing and the check must fail), and the key guard taken out (a key reaches the app and the check must fail).
// Screenshots to E2E_SHOTS. Port 4898.
import assert from "node:assert/strict";
import { preview } from "vite";
import { chosen, launch, listenErrors } from "./browser.mjs";

const server = await preview({ preview: { port: 4898, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4898/";
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;

/** A first visit's browser (no LANDED key), optionally with landing-init.js served changed by `breakInit`. */
async function firstVisit(width, height, tap, breakInit = null) {
  const context = await browser.newContext({ landing: true, viewport: { width, height }, hasTouch: tap, isMobile: tap });
  if (breakInit) {
    await context.route("**/landing-init.js", async (route) => {
      const response = await route.fetch();
      const body = breakInit(await response.text());
      assert.notEqual(body, await response.text(), "the break changed the script");
      await route.fulfill({ response, body });
    });
  }
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  listenErrors(page, errors);
  return page;
}

const shown = (page) => page.evaluate(() => document.documentElement.classList.contains("landing") && getComputedStyle(document.getElementById("landing")).display !== "none");
const appSeen = (page) => page.evaluate(() => getComputedStyle(document.getElementById("topbar")).visibility === "visible" && getComputedStyle(document.getElementById("workspace")).visibility === "visible");
const counted = (page) => page.evaluate(() => [...(window.spindleLanding?.counted ?? [])]);
const landed = (page) => page.evaluate(() => localStorage.getItem("spindle-landed"));
const press = (page, sel, tap) => (tap ? page.tap(sel) : page.click(sel));

/** The page on a first visit: shown, the app hidden, the picks in the first screen, nothing sideways, one count. */
async function opensOnLanding(page, width, height, what) {
  await page.goto(url);
  assert.equal(await shown(page), true, `${what}: the landing page`);
  assert.equal(await page.textContent("#landing h1"), "CAD that opens in a browser tab.");
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById("topbar")).visibility), "hidden", `${what}: the app hidden behind`);
  const picks = await page.$$eval("#landing .landing-actions a", (as) => as.map((a) => ({ pick: a.dataset.landing, ...a.getBoundingClientRect().toJSON() })));
  assert.deepEqual(picks.map((p) => p.pick), ["start", "tour", "example"]);
  for (const p of picks) {
    assert.ok(p.bottom <= height && p.top >= 0, `${what}: ${p.pick} in the first screen (${p.top}..${p.bottom} of ${height})`);
    assert.ok(p.height >= 44 && p.left >= 0 && p.right <= width, `${what}: ${p.pick} a full-size target inside the window`);
  }
  const wide = await page.evaluate(() => ({ scroll: document.getElementById("landing").scrollWidth, client: document.getElementById("landing").clientWidth }));
  assert.ok(wide.scroll <= wide.client, `${what}: nothing spills sideways (${wide.scroll} > ${wide.client})`);
  assert.deepEqual(await counted(page), ["landing-shown"]);
  // Keys on the page never reach the app behind, once it has loaded: ? would open the shortcuts list.
  await page.waitForFunction(() => document.getElementById("workspace")?.getAttribute("aria-busy") !== "true", null, { timeout: 60000 });
  await page.waitForTimeout(500);
  await page.keyboard.press("?");
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => document.getElementById("shortcuts")?.open ?? false), false, `${what}: ? opened nothing behind the page`);
}

/** Start: the page goes, the empty design with its start card, counted and remembered; a reload opens the app. */
async function startsDesign(page, tap, what) {
  await press(page, "#landing .landing-action-main", tap);
  await page.waitForFunction(() => !document.documentElement.classList.contains("landing"), null, { timeout: 3000 }).catch(() => assert.fail(`${what}: the page still there after Start`));
  assert.equal(await appSeen(page), true, `${what}: the app seen`);
  await page.waitForSelector("text=Start your design", { timeout: 30000 });
  assert.deepEqual(await counted(page), ["landing-shown", "landing-start"]);
  assert.match((await landed(page)) ?? "", /^\d{4}-\d\d-\d\d$/, `${what}: remembered`);
  await page.reload();
  assert.equal(await shown(page), false, `${what}: a reload opens the app`);
}

let failed = 0;
async function check(name, fn) {
  if (!chosen(name)) return;
  try {
    await fn();
    console.log(`ok - ${name}`);
  } catch (e) {
    failed++;
    console.log(`not ok - ${name}\n  ${e.message.split("\n").join("\n  ")}`);
  }
}

try {
  await check("1280 px with a mouse: a first visit opens on the landing page; Start a blank design opens the empty design, counted and remembered", async () => {
    const page = await firstVisit(1280, 800, false);
    try {
      await opensOnLanding(page, 1280, 800, "1280 px");
      if (shots) await page.screenshot({ path: `${shots}/landing-1280.png` });
      if (shots) await page.screenshot({ path: `${shots}/landing-1280-full.png`, fullPage: false, clip: undefined });
      await startsDesign(page, false, "1280 px");
      if (shots) await page.screenshot({ path: `${shots}/landing-start-1280.png` });
    } finally {
      await page.context().close();
    }
  });

  await check("375 px with taps: the picks in the first screen; Watch a drone frame being built is the ?demo tour", async () => {
    const page = await firstVisit(375, 812, true);
    try {
      await opensOnLanding(page, 375, 812, "375 px");
      if (shots) await page.screenshot({ path: `${shots}/landing-375.png` });
      await Promise.all([page.waitForURL(/\?demo$/), page.tap("#landing a[data-landing=tour]")]);
      assert.equal(await shown(page), false, "the tour's page opens on the app");
      await page.waitForSelector("#demo-tour-offer", { timeout: 60000 });
      assert.match((await landed(page)) ?? "", /^\d{4}/, "remembered");
    } finally {
      await page.context().close();
    }
  });

  await check("375 px with taps: Start a blank design", async () => {
    const page = await firstVisit(375, 812, true);
    try {
      await opensOnLanding(page, 375, 812, "375 px");
      await startsDesign(page, true, "375 px");
      if (shots) await page.screenshot({ path: `${shots}/landing-start-375.png` });
    } finally {
      await page.context().close();
    }
  });

  await check("Open the robot arm puts the 91-body arm into the blank design as one undo step", async () => {
    const page = await firstVisit(1280, 800, false);
    try {
      await page.goto(url);
      await page.click("#landing a[data-landing=example]");
      assert.equal(await shown(page), false);
      // The arm's 272 timeline items in the empty design, one undo step named for it (e2e/example-models.mjs checks
      // the arm itself: every item built, its 91 bodies).
      await page.waitForFunction(() => document.querySelectorAll("#timeline li[data-item]").length === 272, null, { timeout: 120000 });
      assert.deepEqual(await counted(page), ["landing-shown", "landing-example"]);
      assert.equal(await page.getAttribute("#undo", "title").then((t) => t?.startsWith("Undo Insert Robot arm")), true, "one undo step named for it");
      await page.waitForFunction(() => document.querySelector("#viewport")?.dataset.rebuilding === "false", null, { timeout: 120000 });
      assert.equal(await page.$$eval('#browser .tree-row[data-node^="body-"]', (rows) => rows.length), 91, "its 91 bodies");
      if (shots) await page.screenshot({ path: `${shots}/landing-robot-arm-1280.png` });
    } finally {
      await page.context().close();
    }
  });

  await check("every other address opens the app as before, on a first visit too; ?welcome shows the page again", async () => {
    const page = await firstVisit(1280, 800, false);
    try {
      for (const address of ["?demo", "#design", "?all", "?guide"]) {
        await page.goto(url + address);
        assert.equal(await shown(page), false, `${address}: the app`);
        assert.deepEqual(await counted(page), [], `${address}: nothing counted`);
      }
      await page.evaluate(() => localStorage.setItem("spindle-landed", "earlier"));
      await page.goto(url);
      assert.equal(await shown(page), false, "been here: the app");
      await page.goto(url + "?welcome");
      assert.equal(await shown(page), true, "?welcome: the page");
    } finally {
      await page.context().close();
    }
  });

  await check("deliberate breaks: without its click listener Start does nothing, and without its key guard ? reaches the app; both caught", async () => {
    const deaf = await firstVisit(1280, 800, false, (js) => js.replace('document.addEventListener(\n    "click"', 'document.addEventListener(\n    "click-off"'));
    try {
      await deaf.goto(url);
      await assert.rejects(startsDesign(deaf, false, "broken"), /still there after Start/);
    } finally {
      await deaf.context().close();
    }
    const leaky = await firstVisit(1280, 800, false, (js) => js.replace("if (landing.on()) e.stopImmediatePropagation();", ""));
    try {
      await leaky.waitForTimeout(0);
      await assert.rejects(opensOnLanding(leaky, 1280, 800, "broken"), /opened nothing behind the page/);
    } finally {
      await leaky.context().close();
    }
  });

  assert.deepEqual(errors, [], "no page or console errors");
} finally {
  await browser.close();
  await server.close();
}
if (failed) process.exit(1);
