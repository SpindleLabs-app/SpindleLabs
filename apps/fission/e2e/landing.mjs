// The landing page in the browser (index.html #landing, public/landing-init.js, src/landing.ts; Ben 2026-12-10): a
// plain first visit opens on it with the app hidden behind and still loading; its three picks sit in the first screen
// at 1280 px (mouse) and 375 px (taps), keys pressed on it never reach the app's shortcuts, each pick is counted and
// remembered (a reload opens the app), and nothing spills sideways. "Start a blank design" leaves the empty design
// with its start card; "Watch a drone frame being built" is the ?demo tour; "Open the robot arm" says so at once and keeps
// the page up until the 91-body arm (272 items) is drawn, opened as its own project: from ?welcome the design kept here
// is never seen on the way and never changed (Ben, 2026-12-11). Every other address (?demo, ?all, #design) opens the app as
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

/**
 * Words and targets: nothing under 13 px or in typewriter type, no lone word under the line over the title, and with a
 * finger every link and button 44 px tall (a link inside a sentence is the sentence's own size).
 */
async function easyToRead(page, what) {
  const wrong = await page.evaluate(() => {
    const out = [];
    const root = document.getElementById("landing");
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const e = n.parentElement;
      if (!n.textContent.trim() || !e.checkVisibility()) continue;
      const s = getComputedStyle(e);
      // A drawing's words are sized in its own units: as many times larger on screen as the drawing is.
      const px = parseFloat(s.fontSize) * (e.ownerSVGElement ? e.getScreenCTM().a : 1);
      if (px < 13) out.push(`"${n.textContent.trim()}" is ${Math.round(px * 10) / 10}px`);
      if (/mono|consolas|menlo/i.test(s.fontFamily)) out.push(`"${n.textContent.trim()}" is in typewriter type`);
    }
    const range = document.createRange();
    range.selectNodeContents(root.querySelector(".landing-eyebrow"));
    const lines = [...range.getClientRects()].map((r) => r.width);
    if (lines.length > 1 && lines.at(-1) < lines[0] / 2) out.push(`the line over the title ends in a lone word: ${lines}`);
    if (matchMedia("(pointer: coarse)").matches)
      for (const e of root.querySelectorAll("a, button")) {
        if (!e.checkVisibility() || (e.closest("p, li") && getComputedStyle(e).display === "inline")) continue;
        const r = e.getBoundingClientRect();
        if (r.height < 44 || r.width < 44) out.push(`"${e.textContent.trim() || e.getAttribute("aria-label")}" is ${r.width} × ${r.height}`);
      }
    return out;
  });
  assert.deepEqual(wrong, [], `${what}: easy to read and press`);
}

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
  await easyToRead(page, what);
  assert.deepEqual(await counted(page), ["landing-shown"]);
  // Keys on the page never reach the app behind, once it has loaded: ? would open the shortcuts list.
  await page.waitForFunction(() => document.getElementById("workspace")?.getAttribute("aria-busy") !== "true", null, { timeout: 60000 });
  await page.waitForTimeout(500);
  await page.keyboard.press("?");
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => document.getElementById("shortcuts")?.open ?? false), false, `${what}: ? opened nothing behind the page`);
}

/** Start: the page goes, the empty design with its Start here path, counted and remembered; a reload opens the app. */
async function startsDesign(page, tap, what) {
  await press(page, "#landing .landing-action-main", tap);
  await page.waitForFunction(() => !document.documentElement.classList.contains("landing"), null, { timeout: 3000 }).catch(() => assert.fail(`${what}: the page still there after Start`));
  assert.equal(await appSeen(page), true, `${what}: the app seen`);
  // A first visit gets the Start here path (start-path.ts) in place of the start card.
  await page.waitForSelector("#start-path", { timeout: 30000 });
  assert.deepEqual(await counted(page), ["landing-shown", "landing-start"]);
  assert.match((await landed(page)) ?? "", /^\d{4}-\d\d-\d\d$/, `${what}: remembered`);
  await page.reload();
  assert.equal(await shown(page), false, `${what}: a reload opens the app`);
}

/** The arm drawn live (public/landing-arm.js): its canvas in, its picture faded out under it. */
async function armLive(page, what) {
  await page.waitForFunction(() => document.getElementById("landing-arm")?.classList.contains("landing-arm-live"), null, { timeout: 30000 }).catch(() => assert.fail(`${what}: the arm never drew`));
  // Its fade, 600 ms where a frame comes in time.
  await page.waitForFunction(() => getComputedStyle(document.querySelector("#landing-arm img")).opacity === "0", null, { timeout: 5000 }).catch(() => {});
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("#landing-arm img")).opacity), "0", `${what}: the picture gone under it`);
}
/** The arm's stage as a picture. */
const stage = (page) => page.locator("#landing-arm").screenshot();
/** Within a story (18 s): it comes apart, then goes back together. */
async function armStory(page, what) {
  const apart = (want, ms) => page.waitForFunction((w) => document.getElementById("landing-arm")?.dataset.apart === w, want, { timeout: ms });
  await apart("true", 20000).catch(() => assert.fail(`${what}: the arm never came apart`));
  await apart("false", 12000).catch(() => assert.fail(`${what}: the arm never went back together`));
}

/**
 * Open the robot arm pressed: within a moment the page says the arm is opening (a status, the picks shut off), and it
 * stays over the app until the arm is drawn; the first look at the app is the arm alone (272 items, built), never
 * the design that was open behind the page. Every state seen while it opened, in order.
 */
async function opensArm(page, tap, what) {
  await page.waitForFunction(() => document.getElementById("workspace")?.getAttribute("aria-busy") !== "true", null, { timeout: 60000 });
  await press(page, "#landing a[data-landing=example]", tap);
  const saying = await page.evaluate(() => {
    const s = document.getElementById("landing-opening");
    return s && s.getClientRects().length > 0 && document.documentElement.classList.contains("landing") ? s.textContent.replace(/\s+/g, " ").trim() : null;
  });
  assert.match(saying ?? "", /Opening the robot arm/, `${what}: the page says at once that the arm is opening`);
  assert.equal(await page.getAttribute("#landing", "aria-busy"), "true", `${what}: the page busy`);
  const seen = [];
  const end = Date.now() + 120000;
  for (;;) {
    const s = await page.evaluate(() => ({
      landing: document.documentElement.classList.contains("landing"),
      items: document.querySelectorAll("#timeline li[data-item]").length,
      rebuilding: document.querySelector("#viewport")?.dataset.rebuilding,
    }));
    if (seen.length === 0 || seen.at(-1).landing !== s.landing || seen.at(-1).items !== s.items) seen.push(s);
    if (!s.landing) {
      assert.deepEqual(s, { landing: false, items: 272, rebuilding: "false" }, `${what}: the first look at the app is the arm, built (seen: ${JSON.stringify(seen)})`);
      break;
    }
    assert.ok(Date.now() < end, `${what}: the page still up after 2 minutes (seen: ${JSON.stringify(seen)})`);
    await page.waitForTimeout(40);
  }
  assert.equal(await appSeen(page), true, `${what}: the app seen`);
  assert.equal(await page.evaluate(() => document.querySelectorAll("#timeline li[data-item]").length), 272, `${what}: the arm alone`);
  return seen;
}

/** How many timeline items each project kept in this browser holds, smallest first (IndexedDB "fission", store "kv"). */
const keptSizes = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open("fission");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const all = open.result.transaction("kv").objectStore("kv").getAll();
          all.onerror = () => reject(all.error);
          all.onsuccess = () => {
            const sizes = [];
            for (const v of all.result) {
              try {
                const n = JSON.parse(v)?.workspaces?.design?.timeline?.features?.length;
                if (typeof n === "number") sizes.push(n);
              } catch {
                // not a project
              }
            }
            resolve(sizes.sort((a, b) => a - b));
          };
        };
      }),
  );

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

  await check("Open the robot arm on a first visit: the page says it is opening at once and stays until the arm is drawn; the arm opens as its own project (1280 px)", async () => {
    const page = await firstVisit(1280, 800, false);
    try {
      await page.goto(url);
      const seen = await opensArm(page, false, "first visit");
      assert.deepEqual(await counted(page), ["landing-shown", "landing-example"]);
      assert.equal(await page.isDisabled("#undo"), true, "opened, not inserted: nothing to undo");
      assert.equal(await page.$$eval('#browser .tree-row[data-node^="body-"]', (rows) => rows.length), 91, "its 91 bodies");
      if (shots) await page.screenshot({ path: `${shots}/landing-robot-arm-1280.png` });
      assert.ok(seen.length > 0);
    } finally {
      await page.context().close();
    }
  });

  await check("Open the robot arm from ?welcome with a design kept (Ben, 2026-12-11): the last design is never shown and never changed, the arm opens as its own project (375 px, taps)", async () => {
    // Not firstVisit: its fresh storage on every load would wipe the design kept here (a new context starts empty).
    const context = await browser.newContext({ landing: true, viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    listenErrors(page, errors);
    try {
      // A design of the person's, kept and opened last: the drone frame from the tour (20 items).
      await page.goto(url + "?demo");
      await page.waitForSelector("#demo-tour-offer", { timeout: 60000 });
      await page.waitForFunction(() => document.querySelectorAll("#timeline li[data-item]").length === 20, null, { timeout: 60000 });
      await page.waitForFunction(() => document.querySelector("#viewport")?.dataset.rebuilding === "false", null, { timeout: 60000 });
      await page.waitForTimeout(1500); // its save
      await page.goto(url + "?welcome");
      assert.equal(await shown(page), true, "?welcome: the page");
      // The app has opened the last design behind the page before the pick.
      await page.waitForFunction(() => document.querySelectorAll("#timeline li[data-item]").length === 20, null, { timeout: 60000 });
      await opensArm(page, true, "?welcome");
      if (shots) await page.screenshot({ path: `${shots}/landing-robot-arm-375.png` });
      // Both kept in this browser, each as it was: the person's design (20 items) and the arm (272), never one in the other.
      let sizes = [];
      for (const end = Date.now() + 20000; Date.now() < end; await page.waitForTimeout(250)) if ((sizes = await keptSizes(page)).length >= 2) break; // the arm's first save
      assert.deepEqual(sizes, [20, 272], "the last design kept unchanged beside the arm");
    } finally {
      await page.context().close();
    }
  });

  await check("deliberate break: a page that goes as soon as the arm is picked (the arm then built in sight) is caught", async () => {
    const quick = await firstVisit(1280, 800, false, (js) => js.replace("landing.opening();\n        return;", "landing.opening();\n        landing.close();\n        return;"));
    try {
      await quick.goto(url);
      await assert.rejects(opensArm(quick, false, "broken"), /says at once that the arm is opening/);
    } finally {
      await quick.context().close();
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

  await check("the robot arm's picture shows again when the browser takes 3D drawing away", async () => {
    const page = await firstVisit(1280, 800, false);
    try {
      await page.goto(url);
      await armLive(page, "before");
      await page.$eval("#landing-arm canvas", (c) => c.getContext("webgl2").getExtension("WEBGL_lose_context").loseContext());
      await page.waitForFunction(() => getComputedStyle(document.querySelector("#landing-arm img")).opacity === "1", null, { timeout: 5000 }).catch(() => assert.fail("the picture never came back"));
      assert.equal(await page.locator("#landing-arm canvas").count(), 0);
      assert.equal(await page.locator("#landing-arm-pause").isHidden(), true, "nothing to pause");
    } finally {
      await page.context().close();
    }
  });

  await check("the robot arm behind the picks: drawn live, comes apart and back together, pauses, moves gently under reduced motion, never over the picks, gone with the page (1280 and 375 px)", async () => {
    for (const [width, height, tap] of [[1280, 800, false], [375, 812, true]]) {
      const what = `${width} px`;
      const page = await firstVisit(width, height, tap);
      try {
        await page.goto(url);
        await armLive(page, what);
        // Nothing of the arm's stage over a pick (it sits beside them wide, above them narrow); every pick still a link that works.
        const over = await page.evaluate(() => {
          const stage = document.querySelector(".landing-figure").getBoundingClientRect();
          return [...document.querySelectorAll("#landing .landing-action")].filter((a) => {
            const r = a.getBoundingClientRect();
            return !(r.right <= stage.left || r.left >= stage.right || r.bottom <= stage.top || r.top >= stage.bottom);
          }).length;
        });
        assert.equal(over, 0, `${what}: the arm's stage covers no pick`);
        await armStory(page, what);
        // Paused: the picture holds still; played again, it moves.
        await press(page, "#landing-arm-pause", tap);
        assert.equal(await page.getAttribute("#landing-arm-pause", "aria-label"), "Play the robot arm's animation");
        assert.equal(await page.getAttribute("#landing-arm-pause", "aria-pressed"), null, "the name says it, with no pressed state against it");
        await page.waitForTimeout(300); // a frame already asked for may still land
        const held = await stage(page);
        await page.waitForTimeout(1200);
        assert.ok(held.equals(await stage(page)), `${what}: paused, the arm holds still`);
        await press(page, "#landing-arm-pause", tap);
        assert.equal(await page.getAttribute("#landing-arm-pause", "aria-label"), "Pause the robot arm's animation");
        await page.waitForTimeout(600);
        assert.ok(!held.equals(await stage(page)), `${what}: played again, it moves`);
        if (shots) await page.screenshot({ path: `${shots}/landing-arm-${width}.png` });
        // Start: the page goes, and the arm's drawing with it (its WebGL memory back to the app).
        await press(page, "#landing .landing-action-main", tap);
        await page.waitForFunction(() => !document.documentElement.classList.contains("landing"), null, { timeout: 3000 });
        assert.equal(await page.locator(".landing-arm-canvas").count(), 0, `${what}: the arm's canvas gone with the page`);
      } finally {
        await page.context().close();
      }
    }
    // Reduced motion: it still moves (the home screen's lesson), gently: through a whole story it never comes apart.
    const context = await browser.newContext({ landing: true, viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    listenErrors(page, errors);
    try {
      await page.goto(url);
      await armLive(page, "reduced motion");
      const before = await stage(page);
      for (let t = 0; t < 19; t += 1) {
        assert.equal(await page.getAttribute("#landing-arm", "data-apart"), "false", `reduced motion: still together at ${t} s`);
        await page.waitForTimeout(1000);
      }
      assert.ok(!before.equals(await stage(page)), "reduced motion: it still turns");
    } finally {
      await context.close();
    }
  });

  await check("deliberate breaks: without its click listener Start does nothing, without its key guard ? reaches the app, and an arm that never comes apart; all three caught", async () => {
    const deaf = await firstVisit(1280, 800, false, (js) => js.replace('document.addEventListener(\n    "click"', 'document.addEventListener(\n    "click-off"'));
    try {
      await deaf.goto(url);
      await assert.rejects(startsDesign(deaf, false, "broken"), /still there after Start/);
    } finally {
      await deaf.context().close();
    }
    // The arm's story broken so it never comes apart: the story check must fail.
    const stuck = await firstVisit(1280, 800, false);
    await stuck.context().route("**/landing-arm.js", async (route) => {
      const response = await route.fetch();
      const text = await response.text();
      const body = text.replace("if (s < 8.5) return { apart: ease((s - 6) / 2.5), light: -1 };", "if (s < 8.5) return { apart: 0, light: -1 };").replace("if (s < 12) return { apart: 1, light: -1 };", "if (s < 12) return { apart: 0, light: -1 };").replace("if (s < 14.5) return { apart: 1 - ease((s - 12) / 2.5), light: -1 };", "if (s < 14.5) return { apart: 0, light: -1 };");
      assert.ok(body !== text, "the break changed the arm");
      await route.fulfill({ response, body });
    });
    try {
      await stuck.goto(url);
      await armLive(stuck, "broken");
      await assert.rejects(armStory(stuck, "broken"), /never came apart/);
    } finally {
      await stuck.context().close();
    }
    const leaky = await firstVisit(1280, 800, false, (js) => js.replace("if (landing.on() && !inDialog) e.stopImmediatePropagation();", ""));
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
