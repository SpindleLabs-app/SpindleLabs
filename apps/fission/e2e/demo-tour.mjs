// The ?demo tour (src/demo-tour.ts, Ben 2026-12-10) in the browser on the real kernel. `?demo` opens the drone frame
// and offers the tour; Watch the tour walks all 14 steps by the app's own controls: the timeline's marker stepping
// through the build (the stages' volumes in Properties worked by hand: the octagon plate 2√2·34²·5 = 16,348.3088 mm³,
// one arm 108·16·5 = 8,640, the canopy 44·30·16 less two 30 mm long 6 × 6 chamfers = 20,040), the pattern's count typed
// 4 → 6 in its own Edit feature (the bar's item says 6, then 4 again after the tour's Undo), TestLab's Run giving
// "Holds" with the safety factor the headless run gives (2.51, packages/testing journeys/demo-drone.journey.ts), and
// Export STL saving the frame and canopy (52,267.63 + 4,981.38 = 57,249.01 mm³, the panel's own figures). The card
// never covers the view's bars or the timeline; Back, Play, Escape and reduced motion; 1280 px with a mouse and 375 px
// with taps; without ?demo nothing is offered. A deliberate break: the timeline's forward button made deaf, and the
// tour says it couldn't get there instead of going on. Screenshots to E2E_SHOTS. Port 4897.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { preview } from "vite";
import { chosen, launch, listenErrors } from "./browser.mjs";
import { testDone } from "../src/demo-steps.ts";

const server = await preview({ preview: { port: 4897, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4897/";
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;

const until = (page, fn, arg, what, timeout = 20000) => page.waitForFunction(fn, arg, { timeout }).catch(async () => assert.fail(`${what}: timed out (${await page.evaluate(() => document.getElementById("demo-tour-status")?.textContent ?? "")})`));
const press = (page, sel, tap) => (tap ? page.tap(sel) : page.click(sel));
const mm3 = (text) => Number(String(text).replace(/[^\d.]/g, ""));
const near = (got, want, what, rel = 1e-6) => assert.ok(Math.abs(got - want) <= rel * Math.abs(want), `${what}: ${got}, want ${want}`);

async function fresh(width, height, tap, query = "?demo", reduced = false) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: tap, isMobile: tap, acceptDownloads: true, reducedMotion: reduced ? "reduce" : "no-preference" });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  listenErrors(page, errors);
  await page.goto(`${url}${query}#design`);
  return page;
}

/** The tour on step `i` with its work done (busy false). */
const onStep = (page, i, timeout = 60000) => until(page, (k) => document.getElementById("demo-tour")?.dataset.step === String(k) && document.getElementById("demo-tour")?.dataset.busy === "false", i, `the tour's step ${i}`, timeout);

/** The marker's place on the timeline bar (items before it). */
const markerPlace = (page) => page.$$eval("#timeline .timeline-bar > li", (lis) => lis.filter((li) => !li.classList.contains("timeline-bar-more-slot")).findIndex((li) => li.classList.contains("timeline-bar-marker")));
const itemTitle = (page, name) => page.$$eval("#timeline li[data-item]", (lis, n) => lis.find((li) => li.title.split("\n")[0].replace(/^\d+\. /, "") === n)?.title ?? "", name);
const volume = (page) => page.textContent("#volume-full"); // all its figures (the row above rounds)

/** The card clear of the view's bars and the timeline, and inside the window. */
async function clearOfBars(page, what) {
  const r = await page.evaluate(() => {
    const box = (sel) => document.querySelector(sel)?.getBoundingClientRect() ?? null;
    return { card: box(".demo-tour-card"), bar: box("#view-controls"), timeline: box("#timeline"), w: innerWidth };
  });
  assert.ok(r.card, `${what}: the card`);
  if (r.bar && r.bar.height > 0) assert.ok(r.card.bottom <= r.bar.top + 0.5, `${what}: the card (bottom ${r.card.bottom}) clear of the view's bar (top ${r.bar.top})`);
  if (r.timeline && r.timeline.height > 0) assert.ok(r.card.bottom <= r.timeline.top + 0.5, `${what}: the card clear of the timeline`);
  assert.ok(r.card.left >= 0 && r.card.right <= r.w + 0.5, `${what}: the card inside the window (${r.card.left}..${r.card.right} of ${r.w})`);
}

/** An ASCII or binary STL's enclosed volume, Σ a·(b×c)/6 over its triangles. */
function stlVolume(bytes) {
  const tri = (a, b, c) => (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  const text = bytes.toString("latin1", 0, Math.min(bytes.length, 400));
  let v = 0;
  if (text.startsWith("solid") && /facet/.test(text)) {
    const pts = [...bytes.toString("latin1").matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)].map((m) => [Number(m[1]), Number(m[2]), Number(m[3])]);
    for (let i = 0; i + 2 < pts.length; i += 3) v += tri(pts[i], pts[i + 1], pts[i + 2]);
    return v;
  }
  const n = bytes.readUInt32LE(80);
  for (let i = 0; i < n; i++) {
    const o = 84 + 50 * i + 12;
    const p = (k) => [0, 1, 2].map((j) => bytes.readFloatLE(o + 12 * k + 4 * j));
    v += tri(p(0), p(1), p(2));
  }
  return v;
}

/** The last card: no Play, no Next; Back and Watch again in a row, and the one main button, Start my own design, across the card under them, each on one line. */
async function lastCard(page, what, tall) {
  const row = await page.$$eval("#demo-tour .demo-tour-buttons button", (bs) => bs.filter((b) => b.checkVisibility()).map((b) => ({ words: b.textContent, top: Math.round(b.getBoundingClientRect().top), height: b.getBoundingClientRect().height, width: b.getBoundingClientRect().width, lines: ((r) => (r.selectNodeContents(b), new Set([...r.getClientRects()].map((q) => Math.round(q.top))).size))(document.createRange()), main: getComputedStyle(b).backgroundImage !== "none" })));
  assert.deepEqual(row.map((b) => [b.words, b.main]), [["Back", false], ["Watch again", false], ["Start my own design", true]], what);
  assert.equal(row[0].top, row[1].top, `${what}: one row`);
  assert.ok(row[2].top >= row[0].top + row[0].height && row[2].width > row[0].width + row[1].width, `${what}: the main button a row of its own`);
  for (const b of row) assert.ok(b.height >= tall && b.lines === 1, `${what}: ${b.words} is ${b.height} px tall, on ${b.lines} lines`);
  const [card, view] = await page.evaluate(() => ["demo-tour", "viewport"].map((id) => document.getElementById(id).getBoundingClientRect().top));
  assert.ok(card >= view, `${what}: the card (${card}) is on the view (${view}), not on the toolbar`);
  const close = await page.$eval("#demo-tour-close", (b) => [b.getBoundingClientRect().width, b.getBoundingClientRect().height]);
  assert.ok(close.every((n) => n >= tall), `${what}: close is ${close.join(" × ")}`);
}

let failed = 0;
/**
 * Step 12 while it runs (website bug hunt 2026-12-11, Ben: "Building…" for 15 s, TestLab's "Solving…" below the fold):
 * the card says the stage and the seconds, in sight without scrolling. Polled from the press until the result.
 */
async function testRunSaid(page, what) {
  const end = Date.now() + 180000;
  let seen = null;
  for (;;) {
    const now = await page.evaluate(() => {
      const card = document.getElementById("demo-tour")?.getBoundingClientRect();
      return { words: document.getElementById("demo-tour-status")?.textContent ?? "", busy: document.getElementById("demo-tour")?.dataset.busy, inSight: !!card && card.top >= 0 && card.bottom <= innerHeight && card.left >= 0 && card.right <= innerWidth };
    });
    if (/^Running the stress test: .+ \d+ s so far\.$/.test(now.words)) seen = seen ?? now;
    if (now.busy === "false") break;
    if (Date.now() > end) assert.fail(`${what}: step 12 still running after 180 s (${now.words})`);
    await page.waitForTimeout(100);
  }
  assert.notEqual(seen, null, `${what}: the card said the test's stage and seconds while it ran`);
  assert.equal(seen.inSight, true, `${what}: the card was in sight without scrolling`);
}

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
  await check("1280 px: ?demo offers the tour on the drone frame; Watch walks all 14 steps on the real kernel, each stage worked by hand, 4 → 6 arms and back, TestLab holds, Export STL saves both bodies", async () => {
    const page = await fresh(1280, 800, false);
    try {
      await until(page, () => document.getElementById("demo-tour-offer") !== null, null, "the offer", 60000);
      await until(page, () => document.getElementById("viewport")?.dataset.rebuilding === "false", null, "the frame built", 60000);
      assert.equal(await page.textContent("#demo-tour-offer .demo-tour-title"), "A racing drone frame, built in SpindleLabs");
      assert.equal(await page.$$eval("#timeline li[data-item]", (lis) => lis.length), 20);
      assert.equal(await markerPlace(page), 20);
      if (shots) await page.screenshot({ path: `${shots}/demo-offer-1280.png` });
      await page.click("#demo-tour-watch");
      await onStep(page, 0);
      assert.equal(await page.textContent("#demo-tour-count"), "Tour");
      // The Browser panel stays beside the card on a wide window, neither over the other (it is put away where it sat under it).
      const [tree, card] = [await page.locator("#browser").boundingBox(), await page.locator("#demo-tour").boundingBox()];
      assert.equal(await page.$eval("#browser", (b) => getComputedStyle(b).visibility), "visible");
      assert.ok(tree.width > 0 && (card.x + card.width <= tree.x || tree.x + tree.width <= card.x || card.y + card.height <= tree.y || tree.y + tree.height <= card.y), `clear of each other: ${JSON.stringify({ tree, card })}`);
      const places = [20, 2, 4, 6, 8, 10, 11, 12, 16, 18, 20, 20, 20, 20];
      for (let i = 1; i < 14; i++) {
        await page.click("#demo-tour-next");
        if (i === 12) await testRunSaid(page, "1280 px");
        await onStep(page, i, 180000);
        assert.equal(await page.textContent("#demo-tour-status"), "", `step ${i} done with nothing more to say`);
        if (i === 12) assert.equal(await page.textContent("#demo-tour-caption"), testDone("Holds"), "the verdict and what to look at");
        assert.doesNotMatch(await page.textContent("#demo-tour-title"), /\d+\./, "the count says the number, the title doesn't again");
        if (i < 12 || i === 13) assert.equal(await markerPlace(page), places[i], `step ${i}'s marker`);
        await clearOfBars(page, `step ${i}`);
        if (i === 1) near(mm3(await volume(page)), 2 * Math.SQRT2 * 34 ** 2 * 5, "the octagon plate", 1e-8);
        if (i === 2) near(mm3(await volume(page)), 108 * 16 * 5, "one arm");
        if (i === 9) near(mm3(await volume(page)), 44 * 30 * 16 - 2 * ((30 * 6 * 6) / 2), "the chamfered canopy");
        // The edit itself: the pattern's item now says 6 (the view's volume is the canopy's, which the arms don't change).
        if (i === 11) {
          assert.match(await itemTitle(page, "Four arms"), /\n6 of Arm\b/, "the pattern makes 6");
          // The pattern's own panel stays up with its 6 until Next (Ben, 10 Dec: Properties took its place after a few seconds).
          const panel = () => page.evaluate(() => ({ open: document.getElementById("pattern-panel")?.hidden === false, count: (document.getElementById("pattern-count3"))?.value ?? null }));
          assert.deepEqual(await panel(), { open: true, count: "6" }, "step 11 shows the pattern's panel with 6");
          await page.waitForTimeout(10_000);
          assert.deepEqual(await panel(), { open: true, count: "6" }, "10 s later the pattern's panel is still up with 6");
        }
        if (i === 12 || i === 13) assert.equal(await page.evaluate(() => document.getElementById("pattern-panel")?.hidden !== false), true, `step ${i}: the pattern's panel closed`);
        if (i === 12) {
          assert.equal(await page.evaluate(() => document.body.dataset.activeWorkspace), "simulate");
          // The stress colours are on the frame: the key by it runs to a stress in MPa and names the biggest stress's dot.
          assert.match(await page.locator("#viewport .testlab-scale-row").first().innerText(), /\d+(\.\d+)? MPa/);
          assert.match(await page.locator("#viewport .testlab-scale").first().innerText(), /biggest stress/);
          const [c, key] = await page.evaluate(() => [document.getElementById("demo-tour"), document.querySelector("#viewport .testlab-scale")].map((e) => e.getBoundingClientRect().toJSON()));
          assert.ok(c.right <= key.left || c.top >= key.bottom || c.bottom <= key.top, `the card off the view's key: ${JSON.stringify([c, key])}`);
          assert.equal(await page.textContent(".testlab-results-verdict"), "Holds");
          assert.equal((await page.textContent(".testlab-results-factor-value")).trim(), "2.51");
        }
        // Back in Design, the pattern is back to 4 (the tour's Undo as it left step 11).
        if (i === 13) assert.match(await itemTitle(page, "Four arms"), /\n4 of Arm\b/, "the pattern back to 4");
        if (shots) await page.screenshot({ path: `${shots}/demo-${String(i).padStart(2, "0")}-1280.png` });
      }
      assert.equal(await page.textContent("#demo-tour-count"), "The end");
      await lastCard(page, "1280 px", 40);
      // A menu the person opens lies over the card, never under it.
      await page.click("#insert");
      await page.waitForSelector("#insert-box", { state: "visible" });
      const under = await page.$$eval("#insert-menu [role=menuitem], .menu-button-menu:not([hidden]) [role=menuitem]", (bs) => bs.filter((b) => b.checkVisibility()).filter((b) => { const r = b.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return top?.closest("#demo-tour"); }).map((b) => b.id));
      assert.deepEqual(under, [], "menu items under the card");
      await page.keyboard.press("Escape");
      assert.equal(await page.$eval("#demo-tour", (c) => c.isConnected), true, "Escape closed the menu only");
      assert.equal(await page.evaluate(() => document.body.dataset.activeWorkspace), "design");
      const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.click("#demo-tour-export")]);
      assert.match(download.suggestedFilename(), /\.stl$/i);
      near(stlVolume(readFileSync(await download.path())), 52267.62923 + 4981.384274, "the STL: frame and canopy", 1e-4);
      // Escape ends it: the card goes and the Browser panel is back.
      await page.keyboard.press("Escape");
      await until(page, () => document.getElementById("demo-tour") === null, null, "the tour ended");
      assert.equal(await page.$eval("#browser", (b) => getComputedStyle(b).visibility), "visible");
    } finally {
      await page.context().close();
    }
  });

  await check("1280 px: Back steps back (the plate again, 16,348 mm³); Play goes on by itself; × ends it; reduced motion still and at once", async () => {
    const page = await fresh(1280, 800, false, "?demo", true);
    try {
      await until(page, () => document.getElementById("demo-tour-watch") !== null, null, "the offer", 60000);
      assert.equal(await page.$eval(".demo-tour-card", (c) => getComputedStyle(c).animationName), "none", "no slide-in under reduced motion");
      await page.click("#demo-tour-watch");
      await onStep(page, 0);
      await page.click("#demo-tour-next");
      await onStep(page, 1);
      await page.click("#demo-tour-next");
      await onStep(page, 2);
      await page.click("#demo-tour-back");
      await onStep(page, 1);
      near(mm3(await volume(page)), 2 * Math.SQRT2 * 34 ** 2 * 5, "back to the plate", 1e-8);
      assert.equal(await markerPlace(page), 2);
      await page.click("#demo-tour-play");
      assert.equal(await page.textContent("#demo-tour-play"), "Pause");
      await onStep(page, 2, 30000);
      await page.click("#demo-tour-play");
      assert.equal(await page.textContent("#demo-tour-play"), "Play");
      await page.click("#demo-tour-close");
      await until(page, () => document.getElementById("demo-tour") === null, null, "× ended it");
    } finally {
      await page.context().close();
    }
  });

  await check("375 px with taps: Watch, Next to the end; the card on screen and clear of the bars; TestLab's Run holds", async () => {
    const page = await fresh(375, 667, true);
    try {
      await until(page, () => document.getElementById("demo-tour-watch") !== null, null, "the offer", 60000);
      await until(page, () => document.getElementById("viewport")?.dataset.rebuilding === "false", null, "the frame built", 60000);
      if (shots) await page.screenshot({ path: `${shots}/demo-offer-375.png` });
      await page.tap("#demo-tour-watch");
      await onStep(page, 0);
      for (let i = 1; i < 14; i++) {
        await page.tap("#demo-tour-next");
        if (i === 12) await testRunSaid(page, "375 px");
        await onStep(page, i, 180000);
        assert.equal(await page.textContent("#demo-tour-status"), "", `step ${i} done`);
        await clearOfBars(page, `375 px step ${i}`);
        const cut = await page.evaluate(() => {
          const card0 = document.querySelector(".demo-tour-card"), card = card0.getBoundingClientRect();
          return Math.max(...[...card0.querySelectorAll("button")].filter((b) => b.checkVisibility()).map((b) => b.getBoundingClientRect().bottom - card.bottom));
        });
        assert.ok(cut <= 0, `step ${i}: the card's buttons cut off by ${cut} px`);
        assert.equal(await page.$eval(".demo-tour-card", (c) => c.scrollHeight - c.clientHeight), 0, `step ${i}: the card's words all in sight, nothing to scroll`);
        if (i === 12) {
          assert.equal(await page.textContent(".testlab-results-verdict"), "Holds");
          assert.equal(await page.textContent("#demo-tour-caption"), testDone("Holds"));
          // The frame and its colours are what is on screen: TestLab's sheet put away, the card at the view's foot, and the
          // room over it the 3D view's own.
          const seen = await page.evaluate(() => {
            const v = document.getElementById("viewport").getBoundingClientRect(), c = document.getElementById("demo-tour").getBoundingClientRect();
            const mid = document.elementFromPoint(v.left + v.width / 2, (v.top + 50 + c.top) / 2);
            return { sheet: document.getElementById("workspace").dataset.properties, free: (c.top - v.top) / v.height, view: !!mid?.closest("#viewport") };
          });
          assert.equal(seen.sheet, "closed");
          assert.ok(seen.free > 0.4, `the card leaves ${(seen.free * 100).toFixed(0)}% of the view over it`);
          assert.equal(seen.view, true, "nothing over the frame");
          // The view frames the design in that room, between its key and the card.
          await until(page, () => Number(document.querySelector("#viewport [data-view-cover], #viewport[data-view-cover]")?.dataset.viewCover ?? 0) > 0, null, "the frame moved up into the room over the card");
          // Its pill opens the result's own words again, and the card gets out of their way.
          await page.tap("#properties-toggle");
          await until(page, () => document.getElementById("demo-tour").dataset.at === "top", null, "the card at the top");
          await page.tap("#properties-toggle");
          await until(page, () => document.getElementById("demo-tour").dataset.at === "foot", null, "the card at the foot again");
        }
        if (i === 11) {
          // The six arms, not the panel's sheet over them; the bar's item still says 6.
          assert.match(await itemTitle(page, "Four arms"), /\n6 of Arm\b/);
          assert.equal(await page.evaluate(() => document.getElementById("workspace").dataset.properties), "closed", "step 11: no sheet over the arms");
        }
        if (i === 13) {
          // The end card is taller: on this short phone there is no room for the frame over it, so it is at the top and
          // the whole view is back; on a taller one it is at the foot with the frame over it.
          const where = (want) => until(page, ([a, c]) => document.getElementById("demo-tour").dataset.at === a && (document.querySelector("#viewport [data-view-cover], #viewport[data-view-cover]") !== null) === c, want, `the end card: ${want}`);
          await where(["top", false]);
          await page.setViewportSize({ width: 375, height: 740 });
          await where(["foot", true]);
          await clearOfBars(page, "375 × 740 the end");
          await page.setViewportSize({ width: 375, height: 667 });
          await where(["top", false]);
          await lastCard(page, "375 px", 44);
        }
        if (shots && [1, 6, 11, 12, 13].includes(i)) await page.screenshot({ path: `${shots}/demo-${String(i).padStart(2, "0")}-375.png` });
      }
      await page.tap("#demo-tour-close");
      assert.equal(await page.$$eval("#viewport [data-view-cover], #viewport[data-view-cover]", (v) => v.length), 0, "the whole view is given back as the tour ends");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "nothing wider than the page");
    } finally {
      await page.context().close();
    }
  });

  await check("without ?demo (and with ?all alone) nothing is offered and the design is the usual empty one", async () => {
    for (const query of ["", "?all"]) {
      const page = await fresh(1280, 800, false, query);
      try {
        await page.waitForTimeout(2500);
        assert.equal(await page.$("#demo-tour-offer"), null, `${query || "no switch"}: no offer`);
        assert.equal(await page.$$eval("#timeline li[data-item]", (lis) => lis.length), 0);
      } finally {
        await page.context().close();
      }
    }
  });

  await check("a deliberate break: the timeline's forward button made deaf, the tour says it couldn't get there and goes no further", async () => {
    const page = await fresh(1280, 800, false);
    try {
      await until(page, () => document.getElementById("demo-tour-watch") !== null, null, "the offer", 60000);
      await page.click("#demo-tour-watch");
      await onStep(page, 0);
      await page.evaluate(() => document.addEventListener("click", (e) => e.target instanceof Element && e.target.closest('[data-button="forward"]') && e.stopImmediatePropagation(), true));
      await page.click("#demo-tour-next");
      await until(page, () => document.getElementById("demo-tour")?.dataset.busy === "false" && document.getElementById("demo-tour-status")?.textContent !== "", null, "the tour's words", 60000);
      assert.match(await page.textContent("#demo-tour-status"), /didn't reach its place.*Press Next or Back/);
      assert.notEqual(await markerPlace(page), 2, "the marker is not where step 1 wants it");
    } finally {
      await page.context().close();
    }
  });
} finally {
  await browser.close();
  server.httpServer.close();
}

if (errors.length) {
  console.log(`not ok - page errors\n  ${errors.join("\n  ")}`);
  failed++;
}
if (failed) process.exit(1);
