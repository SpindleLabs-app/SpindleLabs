// Browser checks from the website bug hunt of 2026-12-11 (Ben: "go around the website and find bugs and
// inconveniences"), in a real Chromium:
// - Tick boxes keep their own size beside words that wrap (packages/ui theme.css, the rule after `label input`). theme.css gave every box
//   in a label `flex: 1; min-width: 0`, so in LaserLab's parts list a part whose name wrapped had a 0 px tick box that
//   could not be seen or pressed, and Settings' "Snap to grid in new sketches" box sat in the middle of its row. With the
//   robot arm (91 bodies, 66 closed sketches) in LaserLab every box is at least 12 px and pressing one takes that part off
//   the bed; at 1280 and at 375 px with taps. The deliberate break puts the old rule back and the check sees 0 px boxes.
// - LaserLab's words under a full bed are grouped (workspaces/laser page.ts leftWords): a count, then the parts too big
//   and the parts with no room by name, a few each, not one long sentence per part.
// - "Open the robot arm" on the landing page puts the arm in with no "Start here" card over it (start-path.ts read the
//   pick after src/landing.ts had already taken it).
// - The landing page scrolls (wheel, keyboard, its scrollbar dragged) and its links work with ?all on for the tab: the
//   home screen (on with ?all) opened under it and made the landing page inert (main.ts).
// - The print preview's thin-walls warning (Ben: "the print preview text runs off the screen") is a whole line of its own
//   over the time-lapse, not the end of the heading's one line cut to "…"; at 1280 and at 375 px with taps. The slice is
//   of a 10 mm cube with a 20 × 0.4 × 10 mm fin beside it (swapped in for the plate's file, as slice-print-fixes.mjs
//   swaps cubes): the fin is thinner than the 0.7 mm or so the slicer can print.
import assert from "node:assert/strict";
import { preview } from "vite";
import { assertNoErrors, launch, watchErrors } from "./browser.mjs";
import { openSlice } from "./slice-page-lib.mjs";
import { startWithBox } from "./start.mjs";

const PORT = 5011;
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: "error" });
const url = `http://localhost:${PORT}/`;
const browser = await launch();
let failed = 0;
/** SITE_ONLY=<words>: only the checks whose names hold them (while fixing one). */
const only = process.env.SITE_ONLY;
async function check(name, fn) {
  if (only && !name.includes(only)) return;
  try {
    await fn();
    console.log(`ok - ${name}`);
  } catch (e) {
    failed++;
    console.log(`not ok - ${name}\n  ${(e.stack ?? String(e)).split("\n").join("\n  ")}`);
  }
}
const press = (page, sel, tap) => (tap ? page.tap(sel) : page.click(sel));
const ARM_ITEMS = 272;
const armIn = (page) => page.waitForFunction((n) => document.querySelectorAll("#timeline li[data-item]").length === n, ARM_ITEMS, { timeout: 90000 });
const rebuilt = (page) => page.waitForFunction(() => document.querySelector("#viewport")?.dataset.rebuilding === "false", null, { timeout: 120000 });

/** A new browser at `address`; `landing`: a first visit that gets the landing page (browser.mjs skips it otherwise). */
async function fresh(width, tap, address, landing = false) {
  const context = await browser.newContext({ landing, viewport: { width, height: width > 640 ? 800 : 740 }, hasTouch: tap, isMobile: tap });
  watchErrors(context);
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  await page.goto(url + address);
  return page;
}

/** Every tick box in LaserLab's parts list: its width and height, px, and whether it is ticked. */
const ticks = (page) =>
  page.$$eval(".laser-page-parts input[type=checkbox]", (boxes) =>
    boxes.map((b) => {
      const r = b.getBoundingClientRect();
      return { w: r.width, h: r.height, on: b.checked, part: b.dataset.part, words: b.closest("label").textContent.trim() };
    }),
  );
const onBed = (page) => page.$eval(".laser-page-words", (p) => Number(/^(\d+) parts? on the bed\./.exec(p.textContent)?.[1] ?? NaN));

try {
  for (const [width, tap] of [[1280, false], [375, true]]) {
    await check(`${width} px${tap ? ", taps" : ""}: LaserLab with the robot arm: every tick box seen and pressable, the words under the bed grouped`, async () => {
      const page = await fresh(width, tap, "?laser#design");
      try {
        await page.waitForSelector("#start-hint", { state: "visible" });
        await press(page, "#insert", tap);
        await press(page, "#insert-example-robot-arm", tap);
        await armIn(page);
        await rebuilt(page);
        await page.evaluate(() => (location.hash = "#laser"));
        await page.waitForFunction(() => document.querySelectorAll(".laser-page-parts input[type=checkbox]").length > 60, null, { timeout: 60000 });
        // On a phone the parts list is in the Browser sheet.
        if (tap && (await page.getAttribute("#browser-toggle", "aria-expanded")) !== "true") await page.tap("#browser-toggle");
        await page.waitForFunction(() => document.querySelector(".laser-page-parts input[type=checkbox]")?.getClientRects().length > 0, null, { timeout: 10000 });
        const all = await ticks(page);
        const wrapped = all.filter((t) => t.words.length > 24);
        assert.ok(wrapped.length > 20, `parts with long names to wrap: ${wrapped.length}`);
        const squeezed = all.filter((t) => t.w < 12 || t.h < 12);
        assert.deepEqual(squeezed, [], "every tick box at least 12 px");
        // Pressing a long-named part's box takes it off the bed (by the box itself, not its words).
        // (A part taken off can let one left off for want of room on, so the count may stay: the words change, the box is off.)
        const before = await page.textContent(".laser-page-words");
        const target = wrapped.find((t) => t.on);
        const box = `.laser-page-parts input[data-part="${target.part}"]`;
        await page.locator(box).scrollIntoViewIfNeeded();
        await press(page, box, tap);
        await page.waitForFunction((w) => document.querySelector(".laser-page-words")?.textContent !== w, before, { timeout: 30000 });
        assert.equal(await page.isChecked(box), false, `${target.words} ticked off`);
        assert.ok(Number.isFinite(await onBed(page)));
        // The words: grouped, not a sentence a part. On a 400 mm bed the arm's plinth (940 mm) and 8 more are too big, and
        // over 30 find no room: each group names 6 and counts the rest.
        const words = await page.textContent(".laser-page-words");
        assert.match(words, /^\d+ parts on the bed\. \d+ parts are left off\. Too big for the bed: Plinth sketch, [^.]+ and \d+ more\. No room left on the bed \(make the bed bigger, or turn off another part\): [^.]+ and \d+ more\.$/);
        assert.doesNotMatch(words, / is left off: it is /, "no sentence per part");
        assert.ok(words.length < 700, `words under the bed: ${words.length} letters`);
        // The deliberate break: the old rule back, the same check sees squeezed boxes.
        await page.addStyleTag({ content: "label input[type=checkbox] { flex: 1 !important; min-width: 0 !important; }" });
        const broken = (await ticks(page)).filter((t) => t.w < 12);
        assert.ok(broken.length > 0, `with the old rule ${broken.length} boxes squeezed`);
        if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/label-ticks-laser-${width}.png` });
      } finally {
        await page.context().close();
      }
    });
  }

  await check("1280 px: Settings' snap switch sits at the end of its row, like the other controls", async () => {
    const page = await fresh(1280, false, "#design");
    try {
      await page.waitForSelector("#start-hint", { state: "visible" });
      await page.click("#settings-open");
      const box = page.locator(".settings .grid-snap input[type=checkbox]");
      await box.waitFor();
      const [b, row] = await box.evaluate((e) => [e.getBoundingClientRect().toJSON(), document.querySelector(".settings .grid-field").getBoundingClientRect().toJSON()]);
      assert.ok(b.width >= 12, `box ${b.width} px wide`);
      assert.ok(Math.abs(row.right - b.right) <= 1, `box ${row.right - b.right} px from where the grid size's row ends`);
      const was = await box.isChecked();
      await box.click();
      assert.equal(await box.isChecked(), !was);
    } finally {
      await page.context().close();
    }
  });

  await check("the landing page's Open the robot arm: the arm goes in and no Start here card comes over it", async () => {
    const page = await fresh(1280, false, "", true);
    try {
      await page.waitForSelector("#landing a[data-landing=example]", { state: "visible" });
      await page.click("#landing a[data-landing=example]");
      await armIn(page);
      await rebuilt(page);
      await page.waitForTimeout(1500); // the card would come within a moment of the page going
      assert.equal(await page.$eval("#start-path", (e) => !e.hidden && e.getClientRects().length > 0).catch(() => false), false, "no Start here card");
      const kept = await page.evaluate(() => JSON.parse(localStorage.getItem("spindlelabs-settings") ?? "{}").startPath ?? "");
      assert.equal(kept, "", "nothing kept that would bring it back on the next visit");
    } finally {
      await page.context().close();
    }
  });

  await check("the landing page's Start a blank design still offers Start here", async () => {
    const page = await fresh(1280, false, "", true);
    try {
      await page.waitForSelector("#landing a.landing-action-main[data-landing=start]", { state: "visible" });
      await page.click("#landing a.landing-action-main[data-landing=start]");
      await page.waitForSelector("#start-path", { state: "visible", timeout: 30000 });
    } finally {
      await page.context().close();
    }
  });

  for (const width of [1280, 375]) {
    await check(`${width} px: the landing page with ?all on for the tab scrolls by wheel, keyboard and scrollbar, and its links work`, async () => {
      const page = await fresh(width, false, "?all", true);
      try {
        // ?all is remembered for the tab; the landing page asked for again, as Ben had it.
        await page.goto(url + "?welcome");
        await page.waitForSelector("#landing a.landing-action-main", { state: "visible" });
        await page.waitForFunction(() => document.querySelector("#home") !== null, null, { timeout: 60000 });
        await page.waitForTimeout(3000); // the app has started behind it (the home screen came up here)
        assert.equal(await page.$eval("#landing", (l) => l.inert || l.closest("[inert]") !== null), false, "the landing page is not inert");
        const top = () => page.$eval("#landing", (l) => l.scrollTop);
        await page.mouse.move(width / 2, 400);
        await page.mouse.wheel(0, 600);
        await page.waitForFunction(() => document.getElementById("landing").scrollTop > 0, null, { timeout: 5000 }).catch(() => {});
        assert.ok((await top()) > 0, "the wheel scrolls it");
        await page.$eval("#landing", (l) => (l.scrollTop = 0));
        await page.locator("#landing a.landing-action-main").focus();
        await page.keyboard.press("End");
        await page.waitForTimeout(500);
        // End on a focused link scrolls the page in Chromium; if not, Tab to the last link brings it into view.
        if ((await top()) === 0) for (let i = 0; i < 12; i++) await page.keyboard.press("Tab");
        assert.ok((await top()) > 0, "the keyboard scrolls it");
        await page.$eval("#landing", (l) => (l.scrollTop = 0));
        const bar = await page.$eval("#landing", (l) => l.offsetWidth - l.clientWidth);
        if (bar > 0) {
          const x = width - bar / 2;
          await page.mouse.move(x, 30);
          await page.mouse.down();
          await page.mouse.move(x, 300, { steps: 8 });
          await page.mouse.up();
          assert.ok((await top()) > 0, "dragging its scrollbar scrolls it");
        }
        // Its links still go: Start a blank design shows the app, and no home screen over it.
        await page.$eval("#landing", (l) => (l.scrollTop = 0));
        await page.click("#landing a.landing-action-main");
        await page.waitForFunction(() => !document.documentElement.classList.contains("landing"));
        assert.equal(await page.$eval("#home", (h) => h.hidden), true, "the pick goes to the design, not the home screen");
      } finally {
        await page.context().close();
      }
    });
  }

  for (const [width, tap] of [[1280, false], [375, true]]) {
    await check(`${width} px${tap ? ", taps" : ""}: the print preview of walls too thin says so whole, on a line of its own`, async () => {
      const page = await fresh(width, tap, "#design");
      try {
        await page.evaluate(() => {
          // A 10 mm cube and a 20 × 0.4 × 10 mm fin as a binary STL, given to the slicer in place of the plate's file.
          const fin = () => {
            const faces = [[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]];
            const out = new DataView(new ArrayBuffer(84 + 50 * 24));
            out.setUint32(80, 24, true);
            let t = 0;
            // [x0, size x, size y, size z]: a 10 mm cube (printable, so the slice is made) and the fin beside it.
            for (const [x0, sx, sy, sz] of [[0, 10, 10, 10], [20, 20, 0.4, 10]]) {
              const corner = (i) => [x0 + (i & 1) * sx, ((i >> 1) & 1) * sy, ((i >> 2) & 1) * sz];
              for (const f of faces) {
                [f[0], f[2], f[1]].forEach((i, c) => corner(i).forEach((v, k) => out.setFloat32(84 + t * 50 + 12 + c * 12 + k * 4, v, true)));
                t++;
              }
            }
            return new Uint8Array(out.buffer);
          };
          const send = Worker.prototype.postMessage;
          Worker.prototype.postMessage = function (m, ...rest) {
            if (m && (m.op === "slice_stl" || m.op === "print_file_stl")) m = { ...m, args: [fin(), ...m.args.slice(1)] };
            return send.call(this, m, ...rest);
          };
        });
        await startWithBox(page, tap);
        await openSlice(page, tap);
        await press(page, "#slice-page-preview", tap);
        await page.waitForSelector("#print-preview[open]", { timeout: 90000 }).catch(async (e) => {
          throw new Error(`no preview; the Slice page says: ${await page.textContent(".slice-page-slice-words").catch(() => "?")} (${e.message.split("\n")[0]})`);
        });
        const note = page.locator("#print-preview-warning");
        await note.waitFor({ state: "visible" });
        assert.match(await note.textContent(), /^Some walls can't be printed full yet, so about \d+\.\d\d mm³ of the part won't print: walls under about 0\.7 mm are left out, .* Walls 0\.7 mm or 3 mm thick print full, and 1\.3 mm all but a hair\.$/);
        assert.doesNotMatch(await page.textContent("#print-preview-words"), /thinner/, "the heading keeps the slice's own words");
        const fits = await note.evaluate((e) => {
          const r = e.getBoundingClientRect();
          return { whole: e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1, inside: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight };
        });
        assert.deepEqual(fits, { whole: true, inside: true }, "the warning shown whole, inside the window");
        // The heading's words whole too, and the heading clear of the Show card or strip under it.
        const head = await page.evaluate(() => {
          const w = document.getElementById("print-preview-words");
          return { whole: w.scrollHeight <= w.clientHeight + 1 && w.scrollWidth <= w.clientWidth + 1, bottom: document.querySelector(".print-preview-head").getBoundingClientRect().bottom, show: document.getElementById("print-preview-show").getBoundingClientRect().top };
        });
        assert.equal(head.whole, true, "the heading's words whole");
        assert.ok(head.bottom <= head.show, `the heading (to ${head.bottom}) above the Show card (from ${head.show})`);
        // Its words are there whole on hover as well.
        assert.equal(await page.getAttribute("#print-preview-words", "title"), await page.textContent("#print-preview-words"));
        if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/print-preview-thin-${width}.png` });
      } finally {
        await page.context().close();
      }
    });
  }

  await check("no page errors, console errors or failed requests", () => assertNoErrors());
} finally {
  await browser.close();
  server.httpServer.close();
}
if (failed) {
  console.log(`${failed} website bug hunt check(s) failed`);
  process.exit(1);
}
