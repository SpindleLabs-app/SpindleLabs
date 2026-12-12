// Browser checks of a long Combine and a refused one (Ben's robot arm, 2026-12-11: Join with all 91 bodies of the
// example robot arm kept OK greyed out for minutes with no word, then said "Combine 27 can't be made … Combine one
// tool at a time to see which").
// - While the kernel checks, the panel shows the shared progress bar (packages/ui, as TestLab's Run): what it checks over
//   the bar, the whole track shimmering (nothing is known of how far), the time so far under it from 2 s, when Cancel
//   reads Stop, and past 15 s a calm note beside the time says it is slow; Stop lets the kernel go, says nothing was changed, keeps the panel open and the design
//   as it was (every item built). On a phone the bar over the view says the same and its Cancel reads Stop.
// - A refused Join of several tools names the bodies where it is refused (not "one tool at a time"), says "This
//   Join" (not the item's name, which no row shows yet), and offers to leave the named tool out; pressing it joins the
//   rest. The file e2e/combine-side-on.spindle: Box 1 40 × 30 × 20, Box 2 10 × 10 × 10 on its top, Rod r 5 standing
//   with its round side touching Box 1's side x = 40 along a line (the kernel refuses that contact for now, step 41d).
// At 1280 px with the mouse and at 375 px with taps. Screenshots go to E2E_SHOTS when set. Run with `npm run e2e`
// (after `npm run build`).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chosen, launch } from "./browser.mjs";
import { preview } from "vite";
import { closePanels } from "./start.mjs";

const server = await preview({ preview: { port: 4994, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4994/";
const browser = await launch();
const shots = process.env.E2E_SHOTS;
const errors = [];
const logs = [];
const press = (page, sel, tap) => (tap ? page.tap(sel) : page.click(sel));
const until = (page, fn, arg, what, timeout = 10000) => page.waitForFunction(fn, arg, { timeout }).catch(async () => assert.fail(`${what}: timed out`));
// Waits for the design to be built. A build that keeps the kernel answering is waited for up to `capMs`; one with no
// kernel answer for `quietMs` is a hang and fails at once. After Stop the fresh kernel builds the whole arm again, which
// on the merge queue's software-drawn runners took over 120 s while answering all the while (runs 48885205175,
// 48932015187); a reload builds it in ~4 s here, so the slow build after a restart is logged as its own finding.
// On a failure it says where, what the page showed and how long since the kernel last answered.
const rebuilt = async (page, what = "the design built", { quietMs = 30000, capMs = 360000 } = {}) => {
  const start = Date.now();
  for (;;) {
    const s = await page.evaluate(() => ({
      done: document.querySelector("#viewport")?.dataset.rebuilding === "false",
      quiet: performance.now() - (window.__lastAnswer ?? 0),
      answers: window.__answers ?? 0,
    }));
    if (s.done) return;
    const late = Date.now() - start > capMs;
    if (late || s.quiet > quietMs) {
      const seen = await page.evaluate(() => ({
        rebuilding: document.querySelector("#viewport")?.dataset.rebuilding,
        items: document.querySelectorAll("#timeline li[data-item]").length,
        red: document.querySelectorAll("#timeline li[data-item][data-failed]").length,
        panel: document.getElementById("combine-panel")?.hidden === false,
        error: document.getElementById("combine-error")?.hidden === false ? document.getElementById("combine-error")?.textContent : null,
      })).catch((e) => String(e));
      assert.fail(`${what}: ${late ? `not built in ${capMs / 1000} s` : `no kernel answer for ${Math.round(s.quiet / 1000)} s (a hang)`}; ${s.answers} answers so far; the page showed ${JSON.stringify(seen)}; last console lines: ${logs.slice(-8).join(" / ")}`);
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
};
const items = (page) => page.$$eval("#timeline li[data-item]", (els) => els.length);
const red = (page) => page.$$eval("#timeline li[data-item][data-failed]", (rows) => rows.map((r) => r.dataset.item));
const text = (page, id) => page.$eval(`#${id}`, (e) => (e.hidden ? null : e.textContent));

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

async function fresh(width, tap) {
  const context = await browser.newContext({ viewport: { width, height: width > 640 ? 800 : 667 }, hasTouch: tap, isMobile: tap });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  // Every kernel answer counted, with the time of the last (rebuilt tells a slow build from a hang by it).
  await page.addInitScript(() => {
    const listen = Worker.prototype.addEventListener;
    const seen = new WeakSet();
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (...args) {
      if (!seen.has(this)) {
        seen.add(this);
        window.__lastAnswer = performance.now(); // a new kernel: its clock starts now
        listen.call(this, "message", () => {
          window.__answers = (window.__answers ?? 0) + 1;
          window.__lastAnswer = performance.now();
        });
      }
      return post.apply(this, args);
    };
  });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("console", (m) => /^(log|info|warning|error)$/.test(m.type()) && !/GL Driver|GPU stall/.test(m.text()) && logs.push(`${m.type()}: ${m.text().slice(0, 200)}`));
  await page.goto(`${url}?combine#design`);
  await page.locator("#start-hint").waitFor();
  return page;
}

/** Modify ▾ > Combine, on the bodies selected now (the first the target). */
async function openCombine(page, tap) {
  await closePanels(page, tap);
  await press(page, "#modify-menu", tap);
  await press(page, "#modify-menu-combine", tap);
  await until(page, () => document.getElementById("combine-panel")?.hidden === false, null, "the Combine panel open");
}

try {
  for (const [width, tap] of [[1280, false], [375, true]]) {
    const at = `${width} px${tap ? ", taps" : ""}`;
    await check(`${at}: the robot arm joined whole: the working line, seconds, the slow note and Stop, then the design as it was`, async () => {
      const page = await fresh(width, tap);
      try {
        await press(page, "#insert", tap);
        await press(page, "#insert-example-robot-arm", tap);
        await page.waitForFunction(() => document.querySelectorAll("#timeline li[data-item]").length === 272, null, { timeout: 60000 });
        await rebuilt(page, "the robot arm built");
        assert.deepEqual(await red(page), []);
        // Every body selected (the Bodies list's select-all), the first, Body 1, the target: Ben's 91 bodies.
        await page.evaluate(() => document.querySelector(".select-all-bodies")?.click());
        await openCombine(page, tap);
        assert.equal(await text(page, "combine-working"), null, "no working line before OK");
        await press(page, "#combine-ok", tap);
        await until(page, () => document.getElementById("combine-working")?.hidden === false, null, "the working line");
        // Watched in the page every frame until 3 s show: the words stay, and Cancel reads Stop exactly while the time
        // shows (never one without the other), so a quick Cancel still calls off and a late one stops.
        const watched = await page.evaluate(() => new Promise((done) => {
          const seen = [];
          const look = () => {
            const words = document.getElementById("combine-working-line")?.textContent;
            const time = document.getElementById("combine-working-time")?.textContent ?? "";
            const cancel = document.getElementById("combine-cancel")?.textContent;
            const last = seen[seen.length - 1];
            if (!last || last.words !== words || last.time !== time || last.cancel !== cancel) seen.push({ words, time, cancel });
            if (/^([3-9]|\d\d+) s so far$/.test(time) || seen.length > 50) done(seen);
            else requestAnimationFrame(look);
          };
          look();
        }));
        for (const w of watched) {
          assert.equal(w.words, "Checking the Join of 91 bodies…", JSON.stringify(watched));
          assert.match(w.time, /^(\d+ s so far)?$/, JSON.stringify(watched));
          assert.equal(w.cancel, w.time ? "Stop" : "Cancel", `Stop exactly while the time shows: ${JSON.stringify(watched)}`);
        }
        assert.equal(await page.$eval("#combine-ok", (b) => b.disabled), true);
        // The shared bar, drawn: a track across the panel, the whole of it shimmering (no value claimed).
        const track = await page.$eval("#combine-working .progress-bar-track", (t) => {
          const r = t.getBoundingClientRect();
          const now = t.querySelector(".progress-bar-now").getBoundingClientRect();
          return { role: t.getAttribute("role"), value: t.getAttribute("aria-valuenow"), known: t.closest(".progress-bar").dataset.known, width: r.width, height: r.height, nowWidth: now.width, panel: document.getElementById("combine-panel").getBoundingClientRect().width };
        });
        assert.equal(track.role, "progressbar");
        assert.equal(track.value, null, "no value claimed");
        assert.equal(track.known, "false");
        // Its size where the panel is on show (at 1280 px; a phone's sheet may be shut over the view).
        if (!tap || track.panel > 0) {
          assert.ok(track.height >= 6 && track.width > track.panel * 0.5, `a track across the panel: ${JSON.stringify(track)}`);
          assert.ok(Math.abs(track.nowWidth - track.width) < 1, `the whole track shimmers: ${JSON.stringify(track)}`);
        }
        // The slow note from 15 s, the page answering all the while (the kernel works in its worker).
        assert.equal(await text(page, "combine-working-slow"), "", "not slow yet");
        assert.equal(await text(page, "combine-cancel"), "Stop", "Stop once the seconds show");
        // The slow note from 15 s: waited for once, at 1280 px (the phone shows the same panel words).
        if (!tap) {
          await until(page, () => (document.getElementById("combine-working-slow")?.textContent ?? "") !== "", null, "the slow note", 20000);
          assert.equal(await text(page, "combine-working-slow"), "This is taking a while: a Combine of many bodies can take a few minutes. Stop leaves the design as it was.");
          if (shots) await page.screenshot({ path: `${shots}/combine-slow-${width}.png` });
        }
        if (tap) {
          // On a phone the bar over the view says what is checked and the time so far too, and its Cancel reads Stop and stops.
          assert.match((await text(page, "float-why")) ?? "", /^Checking the Join of 91 bodies… \d+ s so far$/);
          assert.equal(await text(page, "float-cancel"), "Stop");
          // The seconds count on in place: the bar's Stop stays the same button, so a tap on it is never lost.
          const stop = await page.$("#float-cancel");
          const before = await text(page, "float-why");
          await until(page, (w) => document.getElementById("float-why")?.textContent !== w, before, "the bar's seconds counting");
          assert.equal(await stop.evaluate((b) => b.isConnected), true, "the same Stop button");
        }
        await press(page, tap ? "#float-cancel" : "#combine-cancel", tap);
        await until(page, () => document.getElementById("combine-error")?.hidden === false, null, "stopped words");
        assert.equal(await text(page, "combine-error"), "The Combine was stopped, so nothing was changed.");
        assert.equal(await text(page, "combine-working"), null, "the working line gone");
        assert.equal(await text(page, "combine-cancel"), "Cancel");
        assert.equal(await page.$eval("#combine-panel", (p) => p.hidden), false, "the panel stays open");
        if (shots) await page.screenshot({ path: `${shots}/combine-stopped-${width}.png` });
        // The design as it was: every item, no Combine added, and the fresh kernel building it again (answering, not
        // stuck behind the stopped Join). The whole build back is not waited for: after a restart the arm takes minutes
        // on a software-drawn runner (merge queue job 150528713625 ran past its 45 min with it), and a design built
        // whole again after a restart is restart-heal.mjs's check.
        assert.equal(await items(page), 272, "every item and no Combine added (a recorded Join would be item 273)");
        const since = await page.evaluate(() => window.__answers ?? 0);
        await until(page, (n) => (window.__answers ?? 0) >= n + 20, since, "the fresh kernel answering (building the design again)", 30000);
        assert.equal(await items(page), 272);
        // Cancel now closes the panel (no check running).
        await press(page, "#combine-cancel", tap);
        await until(page, () => document.getElementById("combine-panel")?.hidden === true, null, "the panel closed");
      } finally {
        await page.context().close();
      }
    });

    await check(`${at}: a refused Join of several tools names the bodies, says This Join, and Leave out joins the rest`, async () => {
      const page = await fresh(width, tap);
      try {
        await page.setInputFiles("#open-file", { name: "combine-side-on.spindle", mimeType: "application/json", buffer: readFileSync(new URL("./combine-side-on.spindle", import.meta.url)) });
        await page.waitForFunction(() => document.querySelectorAll("#timeline li[data-item]").length === 5, null, { timeout: 15000 });
        await rebuilt(page, "the side-on fixture built");
        await page.evaluate(() => document.querySelector(".select-all-bodies")?.click());
        await openCombine(page, tap);
        await press(page, "#combine-ok", tap);
        await until(page, () => document.getElementById("combine-error")?.hidden === false, null, "the refusal", 30000);
        assert.equal(
          await text(page, "combine-error"),
          "This Join can't be made: where Box 1 (Body 1) and Rod (Body 3) meet, a round face touches a flat face side on, or comes very close to it without crossing it. Move or resize one a little so they cross clearly or stay apart; this case is coming.",
        );
        assert.equal(await text(page, "combine-leave-out"), "Leave out Body 3 and try again");
        if (shots) await page.screenshot({ path: `${shots}/combine-leave-out-${width}.png` });
        await press(page, "#combine-leave-out", tap);
        // Box 1 and Box 2 joined (24000 + 1000), the Rod left as it was: the panel shuts and says what it did.
        await until(page, () => document.getElementById("combine-panel")?.hidden === true, null, "the Join recorded", 30000);
        await rebuilt(page, "the Join of the rest built");
        assert.equal(await items(page), 6);
        assert.deepEqual(await red(page), []);
        assert.match((await text(page, "combine-done")) ?? "", /Body 2/);
        if (shots) await page.screenshot({ path: `${shots}/combine-left-out-${width}.png` });
      } finally {
        await page.context().close();
      }
    });
  }
  await check("no page errors", async () => assert.deepEqual(errors, []));
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
if (failed > 0) process.exit(1);
