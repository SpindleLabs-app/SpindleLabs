// Browser check of the guide (How SpindleLabs works): opened from the top bar's
// Guide button (inside Menu at 375 px) and from a ?guide link; Next walks
// through every chapter in order and each chapter's 3D scene really draws
// (the stage with the canvas differs from the stage with it hidden); keys
// jump between chapters and never reach the app's shortcuts behind it; the
// B-rep bracket comes apart with the scroll and its VERTEX, EDGE and FACE
// labels appear only then, pinned on screen; Escape and Close return to
// the app unchanged with focus back on Guide; nothing spills sideways at
// 375 px; under reduced motion the picture holds still; with no WebGL the
// words still work and the drawing check fails, as it must. Next glides
// (no jump) and stops exactly where the next chapter's words come to rest;
// every card fits on screen with no scroll bar of its own, both faces, at
// laptop and phone sizes; and one scene fades into the next with no
// frame-to-frame jump (stepped frame by frame on a hand-turned clock).
// Run with `npm run e2e` (after `npm run build`), or alone with `node e2e/guide.mjs`.
import assert from "node:assert/strict";
import { launch } from "./browser.mjs";
import { compareImages, decodePng } from "./png.mjs";
import { preview } from "vite";
import { startWithBox } from "./start.mjs";

const server = await preview({ preview: { port: 4183, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4183/";
const browser = await launch();
const errors = [];

// Every check's pages are closed when it ends: a guide left open keeps drawing every frame, and a run's worth of them
// starves the machine (page loads then time out).
const open = [];
async function fresh({ width = 1280, height = 800, touch = false, reducedMotion = "no-preference", query = "", init, clock = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, reducedMotion });
  open.push(context);
  const page = await context.newPage();
  // A hand-turned clock for frame-by-frame checks: until window.stepper.hold() the page runs as normal; after it, the
  // page's time stands still and its animation frames wait until the test calls window.stepper.step(ms), which moves
  // time on and runs them once (the browser's own frames still draw the result on screen).
  if (clock)
    await page.addInitScript(() => {
      const realFrame = requestAnimationFrame.bind(window);
      const realNow = performance.now.bind(performance);
      let held = null;
      let waiting = [];
      window.requestAnimationFrame = (f) => (held === null ? realFrame(f) : (waiting.push(f), waiting.length));
      performance.now = () => (held === null ? realNow() : held);
      window.stepper = {
        // Frames already asked of the browser still run once on real time; waiting two real frames lets them run and ask
        // again, so from then on every frame of the page's waits for step().
        hold: () => {
          held = realNow();
          return new Promise((r) => realFrame(() => realFrame(r)));
        },
        step: (ms) => {
          held += ms;
          const run = waiting;
          waiting = [];
          run.forEach((f) => f(held));
        },
        presented: () => new Promise((r) => realFrame(() => realFrame(r))),
        /** Lets time run again; frames that were waiting run on the browser's next real one. */
        release: () => {
          held = null;
          const run = waiting;
          waiting = [];
          run.forEach((f) => realFrame(f));
        },
        /** Steps `n` frames of `ms` and returns the scroll after each (fast: no waiting for the screen). */
        run: (n, ms = 16) => {
          if (waiting.length === 0) throw new Error("no frame is waiting to be stepped");
          const sc = document.querySelector(".guide-scroll");
          const ys = [];
          for (let k = 0; k < n; k++) {
            window.stepper.step(ms);
            ys.push(sc.scrollTop);
          }
          return ys;
        },
      };
    });
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  if (init) await page.addInitScript(init);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto(url + query);
  // A new project starts empty (U0c): the 40 × 30 × 20 box, inserted; with ?guide the guide is over the app, so the design stays empty.
  if (query.includes("guide")) await page.waitForFunction(() => document.querySelector("#start-hint") !== null);
  else await startWithBox(page);
  return page;
}

/** The shown chapter's card, and its More panel opened and closed again: where each sits and what it says. */
async function cardSides(page) {
  return page.evaluate(async () => {
          const card = document.querySelector(".guide-chapter[data-active] .guide-card");
          const b = card.getBoundingClientRect();
          const front = { top: b.top, bottom: b.bottom, height: b.height, inner: card.scrollHeight - card.clientHeight, overflow: getComputedStyle(card).overflowY, foot: innerWidth < 760 ? document.querySelector(".guide-nav").getBoundingClientRect().top : innerHeight };
          const open = card.querySelector(".guide-more-open");
          if (!open) return [front];
          open.click();
          const panel = document.querySelector(".guide-more");
          const p = panel.getBoundingClientRect();
          const nav = [...document.querySelectorAll(".guide-nav button, .guide-bar .guide-close")].map((n) => n.getBoundingClientRect());
          const under = nav.some((n) => n.bottom > p.top && n.top < p.bottom && n.right > p.left && n.left < p.right);
          const more = { panel: true, top: p.top, bottom: p.bottom, left: p.left, right: p.right, sideways: panel.scrollWidth - panel.clientWidth, title: panel.querySelector("h2")?.textContent, chapter: card.querySelector("h2").textContent, expanded: open.getAttribute("aria-expanded"), under };
          panel.querySelector(".guide-panel-close").click();
          return [front, { ...more, closed: panel.hidden, expandedAfter: open.getAttribute("aria-expanded") }];
        });
}

/** What is wrong with a card and its More panel (cardSides) on a width × height screen, one line each. */
function sideProblems(id, [card, more], width, height) {
  const problems = [];
  if (card.inner > 0) problems.push(`${id}: ${card.inner} px hidden inside the card (overflow ${card.overflow})`);
  if (card.top < 0 || card.bottom > height) problems.push(`${id}: the card runs off the screen (${Math.round(card.top)}–${Math.round(card.bottom)} of ${height})`);
  if (card.bottom > card.foot) problems.push(`${id}: the card runs under the foot's Back and Next (${Math.round(card.bottom)} of ${Math.round(card.foot)})`);
  if (more) {
    if (more.top < 0 || more.bottom > height || more.left < 0 || more.right > width) problems.push(`${id} More: off the screen ${JSON.stringify(more)}`);
    if (more.sideways > 0) problems.push(`${id} More: scrolls sideways`);
    if (more.under) problems.push(`${id} More: covers the guide's buttons`);
    if (more.title !== more.chapter) problems.push(`${id} More: shows ${more.title}`);
    if (more.expanded !== "true" || more.expandedAfter !== "false" || !more.closed) problems.push(`${id} More: open and closed state wrong ${JSON.stringify(more)}`);
  }
  return problems;
}

let failed = false;
// GUIDE_ONLY=<regex> runs just the checks whose names match (the reduced-motion one is timing-sensitive, so run it alone when the machine is busy).
const only = process.env.GUIDE_ONLY ? new RegExp(process.env.GUIDE_ONLY) : null;
async function check(name, fn) {
  if (only && !only.test(name)) return;
  try {
    await fn();
    console.log(`PASS ${name}`);
  } catch (e) {
    failed = true;
    console.log(`FAIL ${name}\n  ${e.message.split("\n").join("\n  ")}`);
  } finally {
    await Promise.all(open.splice(0).map((c) => c.close()));
  }
}

const chapters = (page) => page.$$eval(".guide-chapter", (s) => s.map((x) => x.dataset.id));
const chapter = (page) => page.evaluate(() => document.querySelector("dialog.guide")?.dataset.chapter ?? null);
const frames = (page) => page.evaluate(() => Number(document.querySelector("dialog.guide")?.dataset.frames ?? 0));
async function waitChapter(page, id) {
  await page.waitForFunction((id) => document.querySelector("dialog.guide")?.dataset.chapter === id, id, { timeout: 8000 });
}
async function framesAdvance(page) {
  const before = await frames(page);
  await page.waitForFunction((n) => Number(document.querySelector("dialog.guide").dataset.frames) > n + 3, before, { timeout: 5000 });
}
/** Frames the "turns slowly" check waits between its two pictures: 1.2 s at 60 frames a second. */
const TURN_FRAMES = 72;
/** Waits until the guide has drawn `n` more frames, however long a busy machine takes to draw them. */
async function framesPass(page, n) {
  const before = await frames(page);
  await page.waitForFunction((want) => Number(document.querySelector("dialog.guide").dataset.frames) >= want, before + n, { timeout: 30000 });
}
/** Waits until no glide is moving the page and no scene is fading into another. */
async function settled(page) {
  await page.waitForFunction(() => {
    const d = document.querySelector("dialog.guide");
    return d && d.dataset.gliding === undefined && d.dataset.blending === undefined;
  }, null, { timeout: 8000 });
}
/**
 * Where chapter `i`'s words come to rest, worked out from the page itself
 * (not from the guide's own numbers): the scroll at which its card's top
 * reaches its sticky place, chapter top + padding above the card − the
 * card's CSS top.
 */
const restOf = (page, i) =>
  page.evaluate((i) => {
    const s = document.querySelectorAll(".guide-chapter")[i];
    const card = s.querySelector(".guide-card");
    return Math.max(0, Math.round(s.offsetTop + parseFloat(getComputedStyle(s).paddingTop) - parseFloat(getComputedStyle(card).top)));
  }, i);
/** Scrolls straight to chapter `i` at progress `p` (0 to 1). */
async function scrollTo(page, i, p) {
  await page.evaluate(
    ([i, p]) => {
      const sc = document.querySelector(".guide-scroll");
      const { rests, leads } = document.querySelector("dialog.guide").stops;
      const stop = i + 1 < rests.length ? rests[i + 1] - leads[i + 1] : sc.scrollHeight - sc.clientHeight;
      sc.scrollTop = rests[i] + p * (stop - rests[i]);
    },
    [i, p],
  );
  await page.waitForFunction(([i, p]) => {
    const d = document.querySelector("dialog.guide");
    return d.dataset.chapter === document.querySelectorAll(".guide-chapter")[i].dataset.id && Math.abs(Number(d.dataset.progress) - p) < 0.01;
  }, [i, p]);
  await settled(page);
  await framesAdvance(page);
}
const shot = async (page, clip) => decodePng(await page.screenshot({ clip }));
/** Pixels of the stage that change when the 3D canvas (and its labels) are hidden: what the scene draws. */
async function drawn(page, clip) {
  const hide = (v) => page.evaluate((v) => document.querySelectorAll(".guide-canvas, .guide-labels, .guide-leaders").forEach((e) => (e.style.visibility = v)), v);
  const withScene = await shot(page, clip);
  await hide("hidden");
  const without = await shot(page, clip);
  await hide("");
  return compareImages(withScene, without, { channel: 24, maxPixels: 0 }).differing;
}
const WIDE_STAGE = { x: 560, y: 80, width: 640, height: 640 };
const NARROW_STAGE = { x: 0, y: 70, width: 375, height: 300 };

try {
  await check("Guide in the top bar opens the guide full screen; Next walks every chapter in order and each one's scene draws", async () => {
    const page = await fresh();
    await page.click("#guide-open");
    await page.waitForSelector("dialog.guide[open][data-frames]");
    const box = await page.$eval("dialog.guide", (d) => d.getBoundingClientRect().toJSON());
    assert.deepEqual([box.x, box.y, box.width, box.height], [0, 0, 1280, 800], "full screen");
    assert.equal(await page.$eval("dialog.guide", (d) => d.dataset.webgl), "on");
    const ids = await chapters(page);
    assert.equal(ids.length, 25); // TV3 added TestLab (after workspaces)
    assert.equal(ids[0], "welcome");
    assert.equal(ids.at(-1), "words");
    assert.equal(await page.isDisabled(".guide-prev"), true, "no previous chapter at the start");
    for (let i = 0; i < ids.length; i++) {
      if (i > 0) {
        await page.click(".guide-next");
        await waitChapter(page, ids[i]);
      }
      await settled(page);
      await framesAdvance(page);
      assert.equal(await page.$eval(`.guide-chapter[data-id="${ids[i]}"]`, (s) => s.hasAttribute("data-active")), true, `${ids[i]}'s words are the ones shown`);
      if (ids[i] === "words") continue; // the words chapter covers its scene with the full list
      await page.waitForTimeout(150);
      const px = await drawn(page, WIDE_STAGE);
      assert.ok(px > 2000, `${ids[i]}: the scene drew only ${px} pixels`);
    }
    assert.equal(await page.isDisabled(".guide-next"), true, "no next chapter at the end");
    // Every word is listed on the last chapter.
    assert.ok((await page.$$eval('.guide-chapter[data-id="words"] dt', (d) => d.length)) >= 40);
  });

  await check("keys jump chapters and never reach the app behind; Escape returns to the app unchanged with focus on Guide", async () => {
    const page = await fresh();
    const volume = await page.textContent("#volume");
    await page.click("#guide-open");
    await page.waitForSelector("dialog.guide[open][data-frames]");
    await page.keyboard.press("End");
    await waitChapter(page, "words");
    await page.keyboard.press("Home");
    await waitChapter(page, "welcome");
    await page.keyboard.press("ArrowDown");
    await waitChapter(page, "parametric");
    await page.keyboard.press("PageDown");
    await waitChapter(page, "sketch");
    await page.keyboard.press("ArrowUp");
    await waitChapter(page, "parametric");
    // The app's own keys: ? opens its shortcut list, R picks a tool. Neither may fire behind the guide.
    await page.keyboard.press("?");
    await page.keyboard.press("r");
    assert.equal(await page.evaluate(() => document.getElementById("shortcuts")?.open ?? false), false, "? opened the app's shortcut list behind the guide");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector("dialog.guide"));
    assert.equal(await page.evaluate(() => document.activeElement?.id), "guide-open");
    assert.equal(await page.textContent("#volume"), volume);
    // And the app's keys work again once it is closed.
    await page.keyboard.press("?");
    assert.equal(await page.evaluate(() => document.getElementById("shortcuts")?.open ?? false), true);
  });

  await check("B-rep: the bracket comes apart with the scroll; VERTEX, EDGE and FACE appear only then, each pinned to the scene", async () => {
    const page = await fresh();
    await page.click("#guide-open");
    await page.waitForSelector("dialog.guide[data-frames]");
    const i = (await chapters(page)).indexOf("brep");
    const labels = () => page.$$eval(".guide-labels span", (s) => s.map((e) => ({ text: e.textContent, opacity: Number(e.style.opacity), box: e.getBoundingClientRect().toJSON() })));
    await scrollTo(page, i, 0.05);
    const together = await shot(page, WIDE_STAGE);
    assert.deepEqual((await labels()).map((l) => [l.text, l.opacity]), [["VERTEX", 0], ["EDGE", 0], ["FACE", 0]]);
    await scrollTo(page, i, 0.9);
    const apart = await shot(page, WIDE_STAGE);
    const moved = compareImages(together, apart, { channel: 24, maxPixels: 0 }).differing;
    assert.ok(moved > 20000, `the bracket barely changed (${moved} pixels)`);
    const shown = await labels();
    assert.deepEqual(shown.map((l) => [l.text, l.opacity]), [["VERTEX", 1], ["EDGE", 1], ["FACE", 1]]);
    // Each label sits on screen, right of the words, with its leader ending in a dot on screen.
    const card = await page.$eval('.guide-chapter[data-id="brep"] .guide-card', (c) => c.getBoundingClientRect().right);
    for (const l of shown) assert.ok(l.box.x >= card && l.box.x + l.box.width <= 1280 && l.box.y >= 0 && l.box.y + l.box.height <= 800, `${l.text} is off its place: ${JSON.stringify(l.box)}`);
    const dots = await page.$$eval(".guide-leaders circle", (c) => c.map((e) => [Number(e.getAttribute("cx")), Number(e.getAttribute("cy"))]));
    assert.equal(dots.length, 3);
    for (const [x, y] of dots) assert.ok(x > 0 && x < 1280 && y > 0 && y < 800);
    // Scrolling back puts it together again (the scroll drives it both ways).
    await scrollTo(page, i, 0.05);
    const again = await shot(page, WIDE_STAGE);
    assert.ok(compareImages(together, again, { channel: 24, maxPixels: 0 }).differing < moved / 4, "scrolling back should close it up");
  });

  await check("a ?guide link opens it straight away, and it reopens where it was left", async () => {
    const page = await fresh({ query: "?guide" });
    await page.waitForSelector("dialog.guide[open][data-frames]");
    assert.equal(await chapter(page), "welcome");
    const i = (await chapters(page)).indexOf("mesh");
    await scrollTo(page, i, 0.3);
    await page.click(".guide-close");
    await page.waitForFunction(() => !document.querySelector("dialog.guide"));
    await page.click("#guide-open");
    await page.waitForSelector("dialog.guide[data-frames]");
    assert.equal(await chapter(page), "mesh");
  });

  await check("?guide=<chapter> opens it at that chapter; an unknown chapter opens at the start", async () => {
    const page = await fresh({ query: "?guide=testing", reducedMotion: "reduce" });
    await page.waitForSelector("dialog.guide[open][data-frames]");
    assert.equal(await chapter(page), "testing");
    const card = await page.$eval('.guide-chapter[data-id="testing"] .guide-card', (c) => c.getBoundingClientRect().toJSON());
    assert.ok(card.top >= 0 && card.bottom <= 800, `its card is on screen ${JSON.stringify(card)}`);
    const other = await fresh({ query: "?guide=no-such-chapter" });
    await other.waitForSelector("dialog.guide[open][data-frames]");
    assert.equal(await chapter(other), "welcome");
  });

  for (const [width, height, touch] of [
    [1280, 800, false],
    [375, 667, true],
  ]) {
    await check(`${width} px: Contents lists every chapter under its part, marks the one shown, and a pick goes there and closes it`, async () => {
      const page = await fresh({ width, height, touch, reducedMotion: "reduce", query: "?guide" });
      await page.waitForSelector("dialog.guide[data-frames]");
      const ids = await chapters(page);
      if (touch) await page.tap(".guide-options-open"); // behind the foot bar's More
      await (touch ? page.tap(".guide-contents-open") : page.click(".guide-contents-open"));
      const list = await page.evaluate(() => {
        const c = document.querySelector(".guide-contents");
        const b = c.getBoundingClientRect();
        return {
          parts: [...c.querySelectorAll("h3")].map((h) => h.textContent),
          names: [...c.querySelectorAll("button[data-index]")].map((x) => x.querySelector(".guide-contents-name").textContent),
          current: c.querySelector("button[aria-current]")?.dataset.index,
          expanded: document.querySelector(".guide-contents-open").getAttribute("aria-expanded"),
          box: { top: b.top, bottom: b.bottom, left: b.left, right: b.right },
          sideways: c.scrollWidth - c.clientWidth,
          focused: c.contains(document.activeElement),
        };
      });
      assert.deepEqual(list.parts, ["Using DesignLab", "Inside the kernel", "Around the kernel", "Words"]);
      assert.equal(list.names.length, ids.length);
      assert.equal(list.names[ids.indexOf("testing")], "How the kernel is built and tested");
      assert.equal(list.current, "0");
      assert.equal(list.expanded, "true");
      assert.ok(list.focused, "focus moved into Contents");
      assert.ok(list.box.top >= 0 && list.box.bottom <= height && list.box.left >= 0 && list.box.right <= width && list.sideways <= 0, `Contents on screen ${JSON.stringify(list)}`);
      if (process.env.GUIDE_SHOTS) await page.screenshot({ path: `${process.env.GUIDE_SHOTS}/guide-contents-${width}.png` });
      const pick = page.locator(`.guide-contents button[data-index="${ids.indexOf("brep")}"]`);
      await (touch ? pick.tap() : pick.click());
      await waitChapter(page, "brep");
      assert.equal(await page.isVisible(".guide-contents"), false, "a pick closes Contents");
      assert.equal(await page.getAttribute(".guide-contents-open", "aria-expanded"), "false");
    });
  }

  await check("More follows the chapter while it stays open; Escape closes it first, then the guide", async () => {
    const page = await fresh({ reducedMotion: "reduce", query: "?guide=coedges" });
    await page.waitForSelector("dialog.guide[data-frames]");
    await page.click('.guide-chapter[data-id="coedges"] .guide-more-open');
    assert.equal(await page.textContent(".guide-more h2"), "Topology: what touches what");
    assert.match(await page.textContent(".guide-more"), /16 − 24 \+ 10 − 2 = 0/);
    await page.click(".guide-next");
    await waitChapter(page, "curves");
    assert.equal(await page.textContent(".guide-more h2"), "Exact curves and surfaces", "More follows the chapter");
    assert.equal(await page.isVisible(".guide-labels"), true);
    assert.equal(await page.$eval(".guide-labels", (l) => getComputedStyle(l).opacity), "0", "the scene's labels wait under an open panel");
    await page.keyboard.press("Escape");
    assert.equal(await page.isVisible(".guide-more"), false);
    assert.ok(await page.$("dialog.guide[open]"), "Escape closed only More");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector("dialog.guide"));
  });

  await check("Licences beside Close opens the third-party notices in a new tab: every shipped package, with its licence text", async () => {
    // licences.mjs lists them and its tests check the lists; here the built
    // app serves the file the link names. three's MIT text names its
    // authors; glam ships as MIT; unicode-ident's Unicode licence is the
    // AND half that once went missing; tslib is copied inside web-llm.
    const page = await fresh({ query: "?guide" });
    await page.waitForSelector("dialog.guide[open][data-frames]");
    const link = await page.$eval(".guide-licences", (a) => ({ box: a.getBoundingClientRect().toJSON(), close: document.querySelector(".guide-close").getBoundingClientRect().toJSON(), rel: a.rel, target: a.target }));
    assert.ok(link.box.width > 0 && link.box.right <= link.close.left && link.box.top >= 0, `Licences sits left of Close: ${JSON.stringify(link)}`);
    assert.deepEqual([link.rel, link.target], ["noopener", "_blank"]);
    const [notices] = await Promise.all([page.context().waitForEvent("page"), page.click(".guide-licences")]);
    await notices.waitForLoadState();
    assert.equal(new URL(notices.url()).pathname, "/third-party-licences.txt");
    const text = await notices.evaluate(() => document.body.innerText);
    await notices.close();
    assert.match(text, /^Third-party licences for SpindleLabs/);
    for (const line of [/\nthree 0\.\d+\.\d+: MIT\n/, /three\.js authors/, /\n@mlc-ai\/web-llm [\d.]+: Apache-2\.0\n/, /\nglam [\d.]+: MIT \(offered as MIT OR Apache-2\.0\)\n/, /UNICODE LICENSE V3/, /\ntslib \(TypeScript's helpers\), inside @mlc-ai\/web-llm: 0BSD\n/]) assert.match(text, line);
    const response = await page.request.get(`${url}third-party-licences.txt`);
    assert.equal(response.status(), 200);
    assert.match(response.headers()["content-type"], /^text\/plain/);
    // The guide stays open behind the new tab.
    assert.ok(await page.$("dialog.guide[open]"));
  });

  await check("Privacy beside Licences opens the privacy and terms page in a new tab, and the page says what the app really does", async () => {
    const page = await fresh({ query: "?guide" });
    await page.waitForSelector("dialog.guide[open][data-frames]");
    const link = await page.$eval(".guide-privacy", (a) => ({ box: a.getBoundingClientRect().toJSON(), licences: document.querySelector(".guide-licences").getBoundingClientRect().toJSON(), rel: a.rel, target: a.target }));
    assert.ok(link.box.width > 0 && link.box.right <= link.licences.left && link.box.top >= 0, `Privacy sits left of Licences: ${JSON.stringify(link)}`);
    assert.deepEqual([link.rel, link.target], ["noopener", "_blank"]);
    const [tab] = await Promise.all([page.context().waitForEvent("page"), page.click(".guide-privacy")]);
    await tab.waitForLoadState();
    assert.equal(new URL(tab.url()).pathname, "/privacy.html");
    const headings = await tab.$$eval("h1, h2, h3", (hs) => hs.map((h) => h.textContent));
    await tab.close();
    assert.deepEqual(headings, ["Privacy and terms", "Privacy", "Who we are", "What is kept on your device", "Your account, if you make one", "My designs", "Settings that follow you", "Print log", "Sharing links", "The public library", "Live design", "Friends", "Emails", "Payments", "What leaves your device", "Children and students", "Seeing, changing and deleting your data", "Terms of use", "Questions"]);
    // The words must match the app: the assistant's Remove key button, the providers it offers (described, never named: Ben 11 Dec 2026), and the licences file it links.
    const words = await (await page.request.get(`${url}privacy.html`)).text();
    const assistant = await import("node:fs").then((fs) => fs.readFileSync(new URL("../src/assistant.ts", import.meta.url), "utf8"));
    assert.match(assistant, />Remove key</);
    for (const said of ["choose Remove key", "online AI providers the assistant offers", "AI program you run on your own computer", "in-browser model", "no outside analytics company", "Count my visits anonymously", "Global Privacy Control", 'href="third-party-licences.txt"', 'href="kernel-licence.txt"', "spindlelabs.app"]) assert.ok(words.includes(said), said);
    // The kernel licence the page links is served beside the app, as the release ships it.
    const licence = await page.request.get(`${url}kernel-licence.txt`);
    assert.equal(licence.status(), 200);
    assert.match(await licence.text(), /^SpindleLabs Kernel Licence[^]*Copyright \(c\) 2026 Ben \(GitHub: benpy28\)( and Panosolid)?\. All rights reserved\./);
    assert.ok(await page.$("dialog.guide[open]"));
  });

  await check("The privacy page runs under its own strict policy: no script, no outside request, nothing wider than a 375 px phone", async () => {
    const context = await browser.newContext({ viewport: { width: 375, height: 740 }, bypassCSP: false });
    const tab = await context.newPage();
    const requests = [];
    const problems = [];
    tab.on("request", (r) => requests.push(r.url()));
    tab.on("console", (m) => m.type() === "error" && problems.push(m.text()));
    tab.on("pageerror", (e) => problems.push(e.message));
    await tab.goto(`${url}privacy.html`);
    const csp = await tab.$eval('meta[http-equiv="Content-Security-Policy"]', (m) => m.content);
    assert.match(csp, /default-src 'none'/);
    assert.equal(await tab.$$eval("script", (s) => s.length), 0);
    // A script slipped into the page would be refused by the policy, not run.
    const ran = await tab.evaluate(() => {
      const s = document.createElement("script");
      s.textContent = "window.ranInline = true";
      document.body.append(s);
      return window.ranInline === true;
    });
    assert.equal(ran, false);
    const width = await tab.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(width <= 375, `scrollWidth ${width}`);
    await context.close();
    // The page itself, and at most its icon: the browser asks for the icon in its own time, sometimes
    // after the tab has closed (it was missing in a merge-queue run), so it may or may not be in the list.
    const unexpected = requests.filter((r) => ![`${url}privacy.html`, `${url}favicon.svg`].includes(r));
    assert.deepEqual(unexpected, []);
    assert.ok(requests.includes(`${url}privacy.html`), requests.join("\n"));
    assert.ok(problems.every((p) => /Content Security Policy|Content-Security-Policy/.test(p)), problems.join("\n")); // only the refused test script
  });

  await check("375 px: the head is the name and Close; Back and Next in a bar at the foot; Contents, Play, Privacy and Licences behind More, every one a finger's height", async () => {
    const page = await fresh({ width: 375, height: 740, touch: true, query: "?guide" });
    await page.waitForSelector("dialog.guide[open][data-frames]");
    /** The buttons and links on screen in `sel`, each by its words with its box. */
    const shown = (sel) => page.$$eval(`${sel} :is(button, a)`, (els) => els.filter((e) => e.checkVisibility()).map((e) => ({ words: e.innerText.trim(), ...e.getBoundingClientRect().toJSON(), height: e.offsetHeight /* laid out: a press sinks for a moment */ })));
    assert.equal((await page.innerText(".guide-title")).trim(), "Guide");
    const head = await shown(".guide-bar");
    assert.deepEqual(head.map((b) => b.words), ["Close"]);
    const foot = await page.$eval(".guide-nav", (n) => n.getBoundingClientRect().toJSON());
    assert.deepEqual([foot.left, foot.right, foot.bottom, foot.height], [0, 375, 740, 56], "the foot's bar");
    assert.deepEqual((await shown(".guide-nav")).map((b) => b.words), ["More", "Back", "Next"]);
    await page.tap(".guide-options-open");
    assert.equal(await page.getAttribute(".guide-options-open", "aria-expanded"), "true");
    const rows = await shown(".guide-options");
    assert.deepEqual(rows.map((b) => b.words), ["Contents", "Play", "Privacy", "Licences"]);
    for (const b of [...head, ...rows, ...(await shown(".guide-nav"))]) assert.ok(b.height >= 44 && b.left >= 0 && b.right <= 375 && b.top >= 0 && b.bottom <= 740, JSON.stringify(b));
    assert.equal(await page.getAttribute(".guide-privacy", "href"), "privacy.html");
    assert.equal(await page.getAttribute(".guide-licences", "href"), "third-party-licences.txt");
    // A tap elsewhere, and Escape, put it away with the guide still open; Escape again closes the guide.
    await page.touchscreen.tap(330, 330);
    assert.deepEqual(await shown(".guide-options"), []);
    await page.tap(".guide-options-open");
    await page.keyboard.press("Escape");
    assert.deepEqual(await shown(".guide-options"), []);
    assert.equal(await page.evaluate(() => document.activeElement.className), "guide-options-open");
    // Two panels put away by Escape one after the other: the guide itself stays.
    for (const [open, panel] of [[".guide-contents-open", ".guide-contents"], [".guide-chapter[data-active] .guide-more-open", ".guide-more"]]) {
      if (panel === ".guide-contents") await page.tap(".guide-options-open");
      await page.tap(open);
      await page.waitForSelector(`${panel}:not([hidden])`);
      await page.keyboard.press("Escape");
      await page.waitForSelector(panel, { state: "hidden" });
      assert.equal(await page.$eval("dialog.guide", (d) => d.open), true, `Escape puts ${panel} away, not the guide`);
    }
    // Next is the one main button, and stays so under a finger that just pressed it.
    await page.tap(".guide-next");
    assert.deepEqual(await page.$$eval(".guide-nav button", (bs) => bs.filter((b) => b.checkVisibility() && getComputedStyle(b).backgroundImage !== "none").map((b) => b.className)), ["guide-next"]);
    // Turned to a wide screen, the links are back beside Close and the four stand in a row.
    await page.setViewportSize({ width: 900, height: 600 });
    await page.waitForFunction(() => document.querySelector(".guide-bar .guide-privacy") !== null);
    assert.deepEqual((await shown(".guide-bar")).map((b) => b.words), ["Privacy", "Licences", "Close"]);
    assert.deepEqual((await shown(".guide-nav")).map((b) => b.words), ["Contents", "Play", "↑", "Next ↓"]);
  });

  await check("375 px with taps: Guide is in Menu, nothing spills sideways, Next walks every chapter, Close returns", async () => {
    const page = await fresh({ width: 375, height: 740, touch: true });
    await page.tap("#menu-toggle");
    await page.tap("#guide-open");
    await page.waitForSelector("dialog.guide[open][data-frames]");
    const ids = await chapters(page);
    for (let i = 0; i < ids.length; i++) {
      if (i > 0) {
        await page.tap(".guide-next");
        await waitChapter(page, ids[i]);
      }
      const spill = await page.evaluate(() => {
        const sc = document.querySelector(".guide-scroll");
        const card = document.querySelector(".guide-chapter[data-active] .guide-card").getBoundingClientRect();
        return { scroll: sc.scrollWidth - sc.clientWidth, left: card.left, right: card.right };
      });
      assert.equal(spill.scroll, 0, `${ids[i]}: the page scrolls sideways`);
      assert.ok(spill.left >= 0 && spill.right <= 375, `${ids[i]}: the card spills off the screen (${spill.left}–${spill.right})`);
      if (ids[i] !== "words" && i % 4 === 0) {
        await settled(page);
        await framesAdvance(page);
        const px = await drawn(page, NARROW_STAGE);
        assert.ok(px > 1000, `${ids[i]}: the scene drew only ${px} pixels above the words`);
      }
    }
    await page.tap(".guide-close");
    await page.waitForFunction(() => !document.querySelector("dialog.guide"));
  });

  await check("reduced motion: the picture holds still; with motion allowed it turns slowly", async () => {
    // The turn is a step per drawn frame (guide.ts: yaw += SPIN / 60), so both pictures wait on frames drawn, not on
    // the clock: a busy runner draws fewer frames a second, and 1.2 s of it turned too little (it dequeued #70).
    // 72 frames is the 1.2 s at 60 frames a second the check always meant; a scene that doesn't turn still fails.
    const still = await fresh({ reducedMotion: "reduce", query: "?guide" });
    await still.waitForSelector("dialog.guide[data-frames]");
    await settled(still);
    await framesAdvance(still);
    const a = await shot(still, WIDE_STAGE);
    await framesPass(still, TURN_FRAMES);
    const b = await shot(still, WIDE_STAGE);
    assert.ok(compareImages(a, b, { channel: 24, maxPixels: 0 }).differing < 50, "the scene moved under reduced motion");
    const moving = await fresh({ query: "?guide" });
    await moving.waitForSelector("dialog.guide[data-frames]");
    await settled(moving); // the first scene, and the sky, in place
    await framesPass(moving, 60);
    const c = await shot(moving, WIDE_STAGE);
    await framesPass(moving, TURN_FRAMES);
    const d = await shot(moving, WIDE_STAGE);
    assert.ok(compareImages(c, d, { channel: 24, maxPixels: 0 }).differing > 500, "the scene should turn when motion is allowed");
  });

  await check("with motion allowed the picture only ever turns one way, however slowly the machine draws", async () => {
    // SpindleLabs#804: the turn is a step per drawn frame, but its gentle sway was on the clock, so on a machine drawing
    // few frames a second the sway swung back faster than the frames turned it on, and the picture stood still or turned
    // back (the "turns slowly" check above then saw no change). Stepped on the hand-turned clock at 100 ms a frame
    // (10 frames a second, a busy runner with software drawing) for 200 frames: 20 s, more than one whole sway
    // (2π × 2.4 s = 15.1 s), so the sway's fastest swing back is inside. By hand: each frame turns 0.07 / 60 =
    // 0.00117 rad on; a sway of 0.08 × sin(t / 2400 ms) swings back at most 0.08 × 100 / 2400 = 0.0033 rad in a
    // 100 ms frame, more than the turn, if it is on the clock; tied to the frames (16.7 ms each) it swings at most
    // 0.08 × 16.7 / 2400 = 0.00056 rad a frame, less than the turn, so every frame turns on.
    const page = await fresh({ query: "?guide", clock: true });
    await page.waitForSelector("dialog.guide[data-frames]");
    await settled(page);
    await page.evaluate(() => window.stepper.hold());
    const turns = await page.evaluate(() => {
      const d = document.querySelector("dialog.guide");
      const out = [];
      for (let k = 0; k < 200; k++) {
        window.stepper.step(100);
        out.push(Number(d.dataset.turn));
      }
      return out;
    });
    await page.evaluate(() => window.stepper.release());
    const back = turns.findIndex((t, k) => k > 0 && !(t > turns[k - 1]));
    assert.equal(back, -1, `frame ${back} turned from ${turns[back - 1]} to ${turns[back]}: the picture stood still or turned back`);
  });

  for (const [width, height] of [[1280, 800], [375, 667]]) {
    await check(`${width}×${height}: Next glides (no jump) and stops exactly where the next chapter's words come to rest`, async () => {
      // Stepped on the hand-turned clock, 16 ms a frame, so the check is the same on a fast machine and a slow one.
      const page = await fresh({ width, height, query: "?guide", clock: true });
      await page.waitForSelector("dialog.guide[data-frames]");
      const ids = await chapters(page);
      const from = ids.indexOf("sketch");
      await page.evaluate((y) => (document.querySelector(".guide-scroll").scrollTop = y), await restOf(page, from));
      await waitChapter(page, "sketch");
      await settled(page);
      const goal = await restOf(page, from + 1);
      await page.evaluate(() => window.stepper.hold());
      const start = await page.evaluate(() => {
        document.querySelector(".guide-next").click();
        return document.querySelector(".guide-scroll").scrollTop;
      });
      const ys = await page.evaluate(() => window.stepper.run(90)); // 1.44 s, past the longest glide (1 s)
      const distance = goal - start;
      // Lands exactly at rest (to the pixel) and stays there.
      const landed = ys.findIndex((y) => Math.abs(y - goal) <= 1);
      assert.ok(landed >= 0, `never reached ${goal}: ended at ${ys.at(-1)}`);
      assert.ok(ys.slice(landed).every((y) => Math.abs(y - goal) <= 1), "it moved again after landing");
      // A glide, not a jump: forwards only, at least 600 ms of frames (37 at 16 ms) on the way, none moving more than a
      // tenth of the distance (an eased glide of 600 ms or more moves at most 1.5 × distance × 16/600 = 4% a frame).
      const steps = ys.map((y, k) => y - (k ? ys[k - 1] : start));
      assert.ok(steps.every((d) => d >= 0), "it went backwards");
      assert.ok(landed >= 36, `it got there in ${landed + 1} frames (${(landed + 1) * 16} ms): a jump, not a glide`);
      assert.ok(Math.max(...steps) <= distance / 10, `one frame moved ${Math.max(...steps)} of ${distance} px`);
      // Eased: slow at both ends, fastest in the middle.
      const third = Math.floor(landed / 3);
      const mid = Math.max(...steps.slice(third, 2 * third));
      assert.ok(steps[0] < mid / 4 && steps[landed] < mid / 2, `not eased: first ${steps[0]}, middle ${mid}, last ${steps[landed]} px a frame`);
      // At rest the card's top is at its sticky place (its words have just stopped moving), the whole card is on screen,
      // fully shown, and the scene starts from its beginning.
      await page.evaluate(() => window.stepper.release());
      await waitChapter(page, ids[from + 1]);
      await page.waitForTimeout(700); // the words' fade-in
      const card = await page.$eval(".guide-chapter[data-active] .guide-card", (c) => ({ box: c.getBoundingClientRect().toJSON(), place: parseFloat(getComputedStyle(c).top), opacity: Number(getComputedStyle(c).opacity) }));
      assert.ok(Math.abs(card.box.top - card.place) <= 1, `the card's top is at ${card.box.top}, its resting place is ${card.place}`);
      assert.ok(card.box.bottom <= height && card.box.top >= 0, `the card runs off the screen: ${card.box.top}–${card.box.bottom}`);
      assert.equal(card.opacity, 1);
      assert.equal(await page.$eval("dialog.guide", (d) => d.dataset.progress), "0.000");
    });
  }

  await check("Next pressed twice quickly goes two chapters, and lands at the second's resting place", async () => {
    const page = await fresh({ query: "?guide", clock: true });
    await page.waitForSelector("dialog.guide[data-frames]");
    await settled(page);
    await page.evaluate(() => window.stepper.hold());
    await page.evaluate(() => {
      document.querySelector(".guide-next").click();
      window.stepper.run(5);
      document.querySelector(".guide-next").click();
    });
    const ys = await page.evaluate(() => window.stepper.run(90));
    assert.ok(Math.abs(ys.at(-1) - (await restOf(page, 2))) <= 1, `ended at ${ys.at(-1)}, not at chapter 3's words (${await restOf(page, 2)})`);
    await page.evaluate(() => window.stepper.release());
    await waitChapter(page, (await chapters(page))[2]);
  });

  await check("the reader's own scrolling takes over from a glide", async () => {
    // On the hand-turned clock, so the wheel always lands part-way through the glide: on real time a slow runner could
    // finish the glide before the wheel came and the check tested nothing (it failed about 1 run in 4 on main).
    const page = await fresh({ query: "?guide", clock: true });
    await page.waitForSelector("dialog.guide[data-frames]");
    await settled(page);
    await page.evaluate(() => window.stepper.hold());
    await page.evaluate(() => {
      document.querySelector(".guide-next").click();
      window.stepper.run(10); // 160 ms of a glide of at least 600 ms
    });
    assert.ok(await page.$eval(".guide-scroll", (s) => s.scrollTop > 40), "part-way through the glide before the wheel");
    assert.equal(await page.$eval("dialog.guide", (d) => d.dataset.gliding), "", "still gliding when the wheel comes");
    await page.mouse.move(900, 400);
    await page.mouse.wheel(0, 30);
    await page.waitForFunction(() => document.querySelector("dialog.guide").dataset.gliding === undefined, null, { timeout: 2000 });
    // Well after the glide would have ended (90 frames, 1.44 s, past the longest glide), the page is not at the next
    // chapter's words: the wheel's 30 px moved it from part-way, and nothing pulled it on.
    const ys = await page.evaluate(() => window.stepper.run(90));
    assert.ok(Math.abs(ys.at(-1) - (await restOf(page, 1))) > 20, `the glide carried on to ${ys.at(-1)} after the wheel`);
    await page.evaluate(() => window.stepper.release());
  });

  for (const [width, height] of [[1280, 800], [1280, 720], [375, 667], [375, 740]]) {
    await check(`${width}×${height}: every chapter's card fits on screen with no scroll bar of its own, and its More panel fits beside or under the buttons`, async () => {
      const page = await fresh({ width, height, reducedMotion: "reduce", query: "?guide" });
      await page.waitForSelector("dialog.guide[data-frames]");
      const ids = await chapters(page);
      const problems = [];
      for (let i = 0; i < ids.length; i++) {
        if (ids[i] === "words") continue; // the full word list is a page of its own that scrolls with the guide
        await page.evaluate((y) => (document.querySelector(".guide-scroll").scrollTop = y), await restOf(page, i));
        await waitChapter(page, ids[i]);
        problems.push(...sideProblems(ids[i], await cardSides(page), width, height));
      }
      assert.deepEqual(problems, []);
      if (width === 1280 && height === 800 || width === 375 && height === 667) {
        // Screenshots for the pull request (the sketch chapter: the one with the most words).
        await page.evaluate((y) => (document.querySelector(".guide-scroll").scrollTop = y), await restOf(page, ids.indexOf("sketch")));
        await waitChapter(page, "sketch");
        await framesAdvance(page);
        await page.screenshot({ path: `${process.env.GUIDE_SHOTS ?? "/tmp"}/guide-sketch-${width}.png` });
      }
    });
  }

  await check("deliberate break: More's sheet moved up over the guide's buttons at 375 px, and the fit check reports it", async () => {
    const page = await fresh({ width: 375, height: 667, reducedMotion: "reduce", query: "?guide=brep" });
    await page.waitForSelector("dialog.guide[data-frames]");
    await waitChapter(page, "brep");
    await page.addStyleTag({ content: ".guide-panels .guide-more { top: 40px !important; }" });
    assert.match(sideProblems("brep", await cardSides(page), 375, 667).join("\n"), /covers the guide's buttons/);
  });

  await check("one scene fades into the next: frame by frame, no jump; partway through both are on screen", async () => {
    const page = await fresh({ clock: true, query: "?guide" });
    await page.waitForSelector("dialog.guide[data-frames]");
    // Only the 3D pictures: the sky, words and labels (which change on their own timers) are hidden.
    await page.addStyleTag({ content: ".guide-sky, .guide-scroll, .guide-labels, .guide-leaders, .guide-bar, .guide-rail, .guide-nav { visibility: hidden !important; }" });
    const ids = await chapters(page);
    const from = ids.indexOf("parametric");
    await page.evaluate((y) => (document.querySelector(".guide-scroll").scrollTop = y), await restOf(page, from));
    await waitChapter(page, "parametric");
    await settled(page);
    const step = async () => {
      await page.evaluate(() => window.stepper.step(16));
      await page.evaluate(() => window.stepper.presented());
    };
    // Stop time, then move to the next chapter's words and step one frame (16 ms) at a time.
    await page.evaluate(() => window.stepper.hold());
    await step();
    await step();
    const stage = { x: 0, y: 0, width: 1280, height: 800 };
    let last = await shot(page, stage);
    const first = last;
    await page.evaluate((y) => (document.querySelector(".guide-scroll").scrollTop = y), await restOf(page, from + 1));
    await page.waitForFunction((id) => document.querySelector("dialog.guide").dataset.chapter === id, ids[from + 1], { polling: 50 });
    const jumps = [];
    let both = 0;
    for (let k = 0; k < 60; k++) {
      await step();
      const now = await shot(page, stage);
      jumps.push(compareImages(last, now, { channel: 24, maxPixels: 0 }).differing);
      last = now;
      const opacities = await page.$$eval(".guide-canvas", (c) => c.map((e) => Number(e.style.opacity)));
      if (process.env.GUIDE_DEBUG) console.log(k, jumps.at(-1), opacities, await page.$eval("dialog.guide", (d) => [d.dataset.frames, d.dataset.blend, d.dataset.chapter, performance.now()]));
      if (opacities.every((o) => o > 0.2 && o < 0.8)) both++;
    }
    const total = compareImages(first, last, { channel: 24, maxPixels: 0 }).differing;
    assert.ok(total > 20000, `the scene hardly changed between chapters (${total} pixels)`);
    // The turning alone moves a few hundred pixels a frame; a cut moves most of the picture at once.
    assert.ok(Math.max(...jumps) < total / 8, `one frame changed ${Math.max(...jumps)} of the ${total} pixels that change in all: a cut, not a blend (frames: ${jumps.join(", ")})`);
    assert.ok(both >= 10, `both scenes were on screen together in only ${both} frames`);
    assert.equal(await page.$eval("dialog.guide", (d) => d.dataset.blending ?? "done"), "done", "the blend never finished");
  });

  await check("reduced motion: Next goes straight to the words' resting place and the scene changes at once", async () => {
    const page = await fresh({ reducedMotion: "reduce", query: "?guide" });
    await page.waitForSelector("dialog.guide[data-frames]");
    const ids = await chapters(page);
    const y = await page.evaluate(() => {
      document.querySelector(".guide-next").click();
      return document.querySelector(".guide-scroll").scrollTop;
    });
    assert.equal(y, await restOf(page, 1), "under reduced motion Next should not glide");
    await waitChapter(page, ids[1]);
    assert.equal(await page.$eval("dialog.guide", (d) => d.dataset.blending ?? "none"), "none");
  });

  await check("Space plays the guide at a steady pace and again pauses, even with a button focused; the hint shows at the start and goes once played", async () => {
    const page = await fresh({ query: "?guide", clock: true });
    await page.waitForSelector("dialog.guide[data-frames]");
    await page.waitForTimeout(500); // the hint's fade-in
    const hint = () => page.$eval(".guide-hint", (h) => ({ opacity: Number(getComputedStyle(h).opacity), text: h.innerText }));
    const before = await hint();
    assert.equal(before.opacity, 1, "the hint is not showing at the start");
    assert.match(before.text, /Space.*steady pace/);
    // Next has focus (as after clicking it), yet Space plays instead of pressing Next. Time is stepped 16 ms a frame.
    await page.focus(".guide-next");
    await page.evaluate(() => window.stepper.hold());
    const h = await page.$eval(".guide-scroll", (s) => s.clientHeight);
    const still = await page.evaluate(() => window.stepper.run(20));
    assert.ok(still.every((y) => y === still[0]), "the page moved before Space");
    await page.keyboard.press(" ");
    assert.equal(await page.$eval("dialog.guide", (d) => d.dataset.playing !== undefined), true, "Space did not start playing");
    const ys = await page.evaluate(() => window.stepper.run(125)); // 2 s
    // By hand: 0.15 screens a second on an 800 px view is 120 px a second, so 2 s is 240 px (to a pixel for rounding),
    // 1.92 px a frame: never backwards, never more than 3 px in a frame (no jump to the next chapter), and steady
    // (each half second the same 60 px).
    assert.equal(h, 800);
    assert.ok(Math.abs(ys.at(-1) - still[0] - 240) <= 1, `played ${ys.at(-1) - still[0]} px in 2 s, not 240`);
    const steps = ys.map((y, k) => y - (k ? ys[k - 1] : still[0]));
    assert.ok(steps.every((d) => d >= 0 && d <= 3), `uneven steps: ${steps.join(",")}`);
    for (let k = 31; k < 125; k += 31) assert.ok(Math.abs(ys[k] - ys[k - 31] - 59.52) <= 1, `half a second moved ${ys[k] - ys[k - 31]} px, not 59.5`);
    assert.equal(await page.$eval(".guide-play", (b) => [b.getAttribute("aria-label"), b.getAttribute("aria-pressed")].join()), "Pause,");
    // Space again pauses, and it stays put.
    await page.keyboard.press(" ");
    const after = await page.evaluate(() => window.stepper.run(40));
    assert.ok(after.every((y) => y === after[0]), "still moving after Space paused it");
    assert.equal(await page.$eval(".guide-play", (b) => [b.getAttribute("aria-label"), b.getAttribute("aria-pressed")].join()), "Play,");
    await page.evaluate(() => window.stepper.release());
    assert.equal(await page.$eval(".guide-hint", (h) => h.hasAttribute("data-shown")), false, "the hint should go once the guide has played");
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".guide-hint")).opacity === "0", null, { timeout: 4000 }); // its fade-out
    // The reader's own wheel stops a play too.
    await page.keyboard.press(" ");
    await page.waitForFunction(() => document.querySelector("dialog.guide").dataset.playing !== undefined);
    await page.mouse.move(900, 400);
    await page.mouse.wheel(0, 20);
    await page.waitForFunction(() => document.querySelector("dialog.guide").dataset.playing === undefined, null, { timeout: 2000 });
  });

  await check("375 px with taps: the hint says to swipe or tap Next; Play scrolls steadily, and Pause, in reach at the foot, stops it", async () => {
    const page = await fresh({ width: 375, height: 740, touch: true, query: "?guide" });
    await page.waitForSelector("dialog.guide[data-frames]");
    await page.waitForTimeout(500);
    const text = await page.$eval(".guide-hint", (h) => h.innerText);
    assert.match(text, /^Swipe up, or tap Next\.$/);
    assert.doesNotMatch(text, /Space/, "a phone has no Space bar to press");
    const box = await page.$eval(".guide-hint", (h) => h.getBoundingClientRect().toJSON());
    assert.ok(box.left >= 0 && box.right <= 375, `the hint spills off the screen (${box.left}–${box.right})`);
    const y0 = await page.$eval(".guide-scroll", (s) => s.scrollTop);
    await page.tap(".guide-options-open");
    await page.tap(".guide-play");
    await page.waitForTimeout(1500);
    const y1 = await page.$eval(".guide-scroll", (s) => s.scrollTop);
    // About 0.15 × 740 = 111 px a second: well over 40 px in 1.5 s, and nowhere near a chapter (over 1,000 px).
    assert.ok(y1 - y0 > 40 && y1 - y0 < 400, `moved ${y1 - y0} px in 1.5 s`);
    assert.equal(await page.textContent(".guide-options-open"), "Pause");
    await page.tap(".guide-options-open");
    assert.equal(await page.textContent(".guide-options-open"), "More");
    await page.waitForTimeout(100);
    const y2 = await page.$eval(".guide-scroll", (s) => s.scrollTop);
    await page.waitForTimeout(500);
    assert.equal(await page.$eval(".guide-scroll", (s) => s.scrollTop), y2, "Pause did not stop it");
  });

  await check("labels are the words' own font on a solid chip; the ring is the accent and never round a whole panel", async () => {
    const page = await fresh({ query: "?guide=brep", reducedMotion: "reduce" });
    await page.waitForSelector("dialog.guide[data-frames]");
    await page.waitForSelector(".guide-labels span", { state: "attached" });
    const label = await page.$eval(".guide-labels span", (e) => { const c = getComputedStyle(e); return { same: c.fontFamily === getComputedStyle(document.querySelector(".guide-card p")).fontFamily, back: c.backgroundColor, size: parseFloat(c.fontSize) }; });
    assert.equal(label.same, true);
    assert.match(label.back, /^rgb\(/, `a solid chip, not see-through: ${label.back}`);
    assert.ok(label.size >= 13);
    await page.keyboard.press("Tab"); // the keyboard is in use, so the focus shows
    await page.focus(".guide-chapter[data-active] .guide-more-open");
    const ring = await page.evaluate(() => { const c = getComputedStyle(document.activeElement); const probe = Object.assign(document.createElement("i"), { style: "color: var(--accent)" }); document.querySelector("dialog.guide").append(probe); const accent = getComputedStyle(probe).color; probe.remove(); return [document.activeElement.tagName, c.outlineStyle, c.outlineColor === accent]; });
    assert.deepEqual(ring, ["BUTTON", "solid", true]);
    await page.keyboard.press("Enter");
    await page.waitForSelector(".guide-more:not([hidden])");
    assert.equal(await page.$eval(".guide-more", (m) => m === document.activeElement && getComputedStyle(m).outlineStyle), "none", "the panel has the focus, for its keys, and no ring");
  });

  await check("no WebGL: the guide says so, the words still work, and the drawing check fails as it must", async () => {
    const page = await fresh({
      query: "?guide",
      init: () => {
        const real = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
          if (this.classList.contains("guide-canvas")) return null;
          return real.call(this, type, ...rest);
        };
      },
    });
    await page.waitForSelector("dialog.guide[open]");
    assert.equal(await page.$eval("dialog.guide", (d) => d.dataset.webgl), "off");
    assert.equal(await page.isVisible(".guide-no3d"), true);
    await page.click(".guide-next");
    await waitChapter(page, "parametric");
    assert.ok((await drawn(page, WIDE_STAGE)) < 50, "with no canvas the stage must look the same hidden or not");
  });
} finally {
  await browser.close();
  server.httpServer.close();
}

const unexpected = errors.filter((e) => !/WebGL|getContext|Error creating WebGL context/i.test(e));
if (unexpected.length) {
  failed = true;
  console.log(`FAIL page errors:\n  ${unexpected.join("\n  ")}`);
}
if (failed) process.exit(1);
