// Browser checks of build times (Ben, 2026-12-11; workspaces/design build-times.ts): the robot arm example (272
// items) put in beside a box, then every built Timeline row in the Browser ends with its time ("12 ms", "1.4 s"),
// quiet and before its ⋯, the Timeline folder says the whole rebuild's, a slow one (1 s or more) is marked, and an
// item's card on the bar ends with "Built in …". Settings > DesignLab > Show build times is on by default; off, the
// times show only on hover and for the picked row, and the choice is kept through a reload. At 1280 px with the
// mouse and 375 px with taps, light and dark, with screenshots (BUILD_TIMES_SHOTS=<folder>) and a deliberate break
// that fails. Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { launch } from "./browser.mjs";
import { preview } from "vite";
import { insertPreset } from "./start.mjs";

const server = await preview({ preview: { port: 4997, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4997/";
const browser = await launch();
const errors = [];
const shots = process.env.BUILD_TIMES_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const press = (page, sel, tap) => (tap ? page.tap(sel) : page.click(sel));
const rebuilt = (page, timeout = 120000) => page.waitForFunction(() => document.querySelector("#viewport")?.dataset.rebuilding === "false", null, { timeout });

let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`ok - ${name}`);
  } catch (e) {
    failed++;
    console.log(`not ok - ${name}\n  ${e.message.split("\n").join("\n  ")}`);
  }
}

async function fresh(width, touch, scheme, keep = false) {
  const context = await browser.newContext({ viewport: { width, height: width > 640 ? 800 : 667 }, hasTouch: touch, isMobile: touch, colorScheme: scheme, tooltips: true });
  const page = await context.newPage();
  if (!keep) await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(url + "#design");
  await page.waitForSelector("#start-hint", { state: "visible" });
  return page;
}

/** The robot arm put in beside a box, built. */
async function robotArm(page, tap) {
  await insertPreset(page, "box", tap);
  await press(page, "#insert", tap);
  await press(page, "#insert-example-robot-arm", tap);
  await page.waitForFunction(() => document.querySelectorAll("#timeline li[data-item]").length === 273, null, { timeout: 60000 });
  await rebuilt(page);
}

/** The Browser open (a drawer at phone width, the floating panel's fold on a wide screen) and its Timeline folder open. */
async function openTimelineRows(page, tap) {
  if (await page.isVisible("#browser-toggle")) {
    if ((await page.getAttribute("#browser-toggle", "aria-expanded")) !== "true") await press(page, "#browser-toggle", tap);
  } else if (!(await page.$eval("#browser .browser-fold", (d) => d.open))) await press(page, "#browser .browser-fold > summary", tap);
  await page.waitForSelector('#browser details[data-node="timeline"]', { state: "attached", timeout: 30000 }); // a design's own: not there until it is open
  if (!(await page.$eval('#browser details[data-node="timeline"]', (d) => d.open))) await press(page, '#browser details[data-node="timeline"] > summary', tap);
}

/** Every Timeline row: its item, whether it built (no red, grey), its time's words, and whether the time shows. */
const rows = (page) =>
  page.$$eval('#browser details[data-node="timeline"] .tree-row[data-node]', (els) =>
    els.map((row) => {
      const t = row.parentElement.querySelector(":scope > .build-time");
      return {
        id: row.dataset.node,
        red: row.classList.contains("timeline-menu"),
        words: t?.textContent ?? null,
        slow: t?.dataset.slow === "true",
        shown: t ? getComputedStyle(t).display !== "none" : false,
        afterRow: t ? t.previousElementSibling === row || t.previousElementSibling?.classList.contains("retry-row") : null,
        beforeMore: t ? t.nextElementSibling?.classList.contains("delete-ask-more") : null,
      };
    }),
  );
const WORDS = /^(<1 ms|\d{1,3} ms|\d\.\d s|\d{2} s|\d+ min( \d+ s)?)$/;

try {
  for (const [width, tap] of [[1280, false], [375, true]]) {
    for (const scheme of ["light", "dark"]) {
      await check(`${width} px ${scheme}${tap ? ", taps" : ""}: robot arm: every built row ends with its time, quiet, before its ⋯; the folder says the whole rebuild's`, async () => {
        const page = await fresh(width, tap, scheme);
        try {
          await robotArm(page, tap);
          await openTimelineRows(page, tap);
          const all = await rows(page);
          assert.equal(all.length, 273);
          const built = all.filter((r) => !r.red);
          assert.equal(built.length, 273, "every item built");
          for (const r of built) {
            assert.match(r.words ?? "", WORDS, `${r.id}: ${r.words}`);
            assert.ok(r.shown, `${r.id} shows its time (on by default)`);
            assert.ok(r.afterRow && r.beforeMore, `${r.id}: the time sits after the row's words and before its ⋯`);
            assert.equal(r.slow, /s$/.test(r.words) && !/ms$/.test(r.words), `${r.id}: marked slow exactly when shown in seconds (${r.words})`);
          }
          const total = await page.$eval('#browser details[data-node="timeline"] > summary > .build-time', (t) => ({ words: t.textContent, title: t.title }));
          assert.match(total.words, WORDS);
          assert.equal(total.title, `Rebuilt in ${total.words}`);
          // Quiet: the time's colour is the dim text colour, no bigger than the row's words and never under 13 px; a slow one is the warning colour.
          const look = await page.evaluate(() => {
            const t = document.querySelector('#browser details[data-node="timeline"] .build-time:not([data-slow])');
            const row = t.parentElement.querySelector(".tree-row");
            const probe = document.createElement("span");
            probe.style.color = "var(--text-dim)";
            document.body.append(probe);
            const dim = getComputedStyle(probe).color;
            probe.remove();
            return { colour: getComputedStyle(t).color, dim, size: parseFloat(getComputedStyle(t).fontSize), rowSize: parseFloat(getComputedStyle(row).fontSize), oneLine: t.getBoundingClientRect().height < 24 };
          });
          assert.equal(look.colour, look.dim, "dim text");
          assert.ok(look.size >= 13 && look.size <= look.rowSize, `readable, no bigger than the row (${look.size}, ${look.rowSize})`);
          assert.ok(look.oneLine, "on one line");
          // Nothing new on the bottom bar: its items hold no time.
          assert.equal(await page.$$eval("#timeline .build-time", (t) => t.length), 0);
          if (shots) {
            await page.locator('#browser details[data-node="timeline"] .tree-row[data-node]').nth(40).scrollIntoViewIfNeeded();
            await page.screenshot({ path: `${shots}/rows-${scheme}-${width}.png` });
          }
          // The card on the bar ends with the item's time (a hover; a finger's tap on an item shows its card too).
          // At phone width the Browser is a drawer over the bar: closed first, as a person would.
          if ((await page.isVisible("#browser-toggle")) && (await page.getAttribute("#browser-toggle", "aria-expanded")) === "true") await press(page, "#browser-toggle", tap);
          const id = built[5].id;
          const item = `#timeline li[data-item="${id}"]`;
          await page.locator(item).scrollIntoViewIfNeeded();
          if (tap) await page.tap(item);
          else await page.hover(item);
          await page.waitForSelector("#timeline-card:not([hidden])");
          const cardTime = await page.$eval("#timeline-card", (c) => ({ last: c.lastElementChild?.className, words: c.querySelector(".build-time")?.textContent }));
          assert.equal(cardTime.last, "build-time");
          assert.equal(cardTime.words, `Built in ${built[5].words}`);
          if (shots) await page.screenshot({ path: `${shots}/card-${scheme}-${width}.png` });
        } finally {
          await page.context().close();
        }
      });
    }
  }

  await check("1280 px: never saved; Show build times off: only the hovered and the picked rows show theirs; kept through a reload; on again shows all", async () => {
    // Kept through the reload (a new context starts empty anyway), so the rows checked after it are the design's.
    const page = await fresh(1280, false, "dark", true);
    try {
      await robotArm(page, false);
      // Never saved: what the browser stores for the design holds no time.
      await page.waitForFunction(() => document.querySelector("#save-status")?.dataset.state === "saved", null, { timeout: 30000 });
      const stored = await page.evaluate(
        () =>
          new Promise((resolve) => {
            const open = indexedDB.open("fission");
            open.onsuccess = () => {
              const db = open.result;
              const names = [...db.objectStoreNames];
              if (names.length === 0) return resolve("");
              const all = [];
              const tx = db.transaction(names, "readonly");
              for (const n of names) tx.objectStore(n).getAll().onsuccess = (e) => all.push(...e.target.result);
              tx.oncomplete = () => resolve(JSON.stringify(all));
            };
            open.onerror = () => resolve("");
          }),
      );
      assert.ok(stored.length > 1000, "the design was saved");
      assert.ok(!/build-?times?|Built in|builtIn|"ms":/i.test(stored), "no build time in what is saved");
      await page.click("#settings-open");
      await page.waitForSelector("#settings[open]");
      const box = "#settings [data-section=design] #settings-build-times";
      assert.equal(await page.isChecked(box), true, "on by default");
      await page.click(box);
      await page.click("#settings .close");
      await openTimelineRows(page, false);
      await page.mouse.move(640, 400); // nothing hovered
      let all = await rows(page);
      assert.ok(all.every((r) => r.words !== null), "still drawn");
      assert.deepEqual(all.filter((r) => r.shown).map((r) => r.id), [], "none shows");
      const target = all[10].id;
      await page.hover(`#browser .tree-row[data-node="${target}"]`);
      all = await rows(page);
      assert.deepEqual(all.filter((r) => r.shown).map((r) => r.id), [target], "the hovered row shows its time");
      if (process.env.BUILD_TIMES_BREAK) assert.equal(all.filter((r) => r.shown).length, 0, "deliberate break: no row shows its time on hover");
      if (shots) await page.screenshot({ path: `${shots}/off-hover-dark-1280.png` });
      await page.reload();
      await page.waitForSelector("#start-hint", { state: "attached" });
      await rebuilt(page);
      await openTimelineRows(page, false);
      await page.mouse.move(640, 400);
      all = await rows(page);
      assert.equal(all.length, 273, "the design came back");
      assert.deepEqual(all.filter((r) => r.shown).map((r) => r.id), [], "still off after a reload");
      await page.click("#settings-open");
      await page.waitForSelector("#settings[open]");
      assert.equal(await page.isChecked(box), false);
      await page.click(box);
      await page.click("#settings .close");
      all = await rows(page);
      assert.equal(all.filter((r) => r.shown).length, all.length, "on again: every row shows its time, at once");
    } finally {
      await page.context().close();
    }
  });

  await check("no errors in the console", async () => {
    assert.deepEqual(errors, []);
  });
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
