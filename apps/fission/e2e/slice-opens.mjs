// Browser check of SliceLab as it opens, in a real Chromium on the real kernel, at 1280 px with the mouse and 375 px with
// taps:
// - A small plate's time and plastic are there without a press, from one slice.
// - Going to DesignLab in the middle of that slice lets the engine go at once (its worker is stopped in the same task) and
//   nothing comes of it; back in SliceLab it is worked out again.
// - A plate that would take a while (a ball) is never sent to the engine unasked: a button does it.
// - An empty design says "Nothing to print yet." once, over the view on a phone (no sheet to open first), and its button goes
//   to DesignLab; no card with nothing in it, no settings, no buttons.
// - A part too big for the P1S: the reason itself on the card, in red, and the printer's plate drawn under the part.
// - With three bodies, a press on a row lights that body alone, and a press on a body lights its row.
// - Save print file and its note are in sight whatever is scrolled, at a laptop's height too; words are 13 px or more and
//   what is pressed 36 px (44 to tap); a warning (walls too thin) is open on the card.
// Run with `npm run e2e` (after `npm run build`); SHOTS=dir saves screenshots.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { preview } from "vite";
import { assertNoErrors, chosen, launch, watchErrors } from "./browser.mjs";
import { cardOf, landed, openSlice, pick } from "./slice-page-lib.mjs";

const DIST = process.env.E2E_DIST ? process.env.E2E_DIST.replace(/\/?$/, "/") : fileURLToPath(new URL("../dist/", import.meta.url));
if (!existsSync(DIST + "index.html")) throw new Error("build the app first (npm run build)");
const PORT = 4634;
const server = await preview({ build: { outDir: DIST }, preview: { port: PORT, strictPort: true }, logLevel: "error" });
const browser = await launch();
const shots = process.env.SHOTS;
let failed = 0;
async function check(name, fn) {
  if (!chosen(name)) return;
  try {
    await fn();
    console.log(`ok - ${name}`);
  } catch (e) {
    failed++;
    console.log(`not ok - ${name}\n  ${(e.stack ?? String(e)).split("\n").join("\n  ")}`);
  }
}

/** A project of these bodies ([kind, sizes, [x, y, z]]), as Design writes them. */
function project(bodies) {
  const features = bodies.flatMap(([type, sizes, at], i) => {
    const make = (id, kind, parameters, label, dependsOn = []) => ({ id, intent: { type: kind, parameters, summary: label }, provenance: { self: { workspace: "design", id, label }, from: [] }, dependsOn, suppressed: false });
    const body = make(`feature-${i + 1}`, type, sizes, `Body ${i + 1}`);
    const move = at && make(`feature-${bodies.length + i + 1}`, "move", { x: at[0], y: at[1], z: at[2], turnX: 0, turnY: 0, turnZ: 0, pivotX: 0, pivotY: 0, pivotZ: 0, bodies: [`body:${body.id}`] }, `Move ${i + 1}`, [body.id]);
    return move ? [body, move] : [body];
  });
  const made = bodies.map((_, i) => `body:feature-${i + 1}`);
  return { formatVersion: 2, links: [], materials: [], name: "part", units: { length: "mm" }, workspaces: { design: { version: 13, nextId: 2 * bodies.length + 1, profiles: [], sketches: [], timeline: { features }, bodies: made.map((id, k) => ({ id, number: k + 1 })), nextBody: made.length + 1 } } };
}
const box = (width, depth, height, at) => ["box", { width, depth, height }, at];

for (const [width, tap] of [[1280, false], [375, true]]) {
  const at = `${width} px${tap ? ", taps" : ""}`;
  /** DesignLab with these bodies open (none: a new design). */
  const open = async (bodies, height = tap ? 740 : 800) => {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: tap, isMobile: tap });
    watchErrors(context);
    const page = await context.newPage();
    await page.addInitScript(() => {
      localStorage.setItem("spindlelabs.slice.settings-open", "open"); // the printer settings start closed; these checks use them
      window.__slices = 0;
      window.__stopped = 0;
      const send = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (m, ...rest) {
        if (m && (m.op === "print_file_stl" || m.op === "slice_stl")) window.__slices++;
        return send.call(this, m, ...rest);
      };
      const end = Worker.prototype.terminate;
      Worker.prototype.terminate = function () {
        window.__stopped++;
        return end.call(this);
      };
    });
    await page.goto(`http://localhost:${PORT}/?test-hooks#design`);
    await page.locator("#start-hint").waitFor();
    if (bodies.length > 0) {
      const file = project(bodies);
      await page.setInputFiles("#open-file", { name: "part.spindle", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file)) });
      await page.waitForFunction((n) => document.querySelectorAll("#timeline li[data-item]").length === n, file.workspaces.design.timeline.features.length, { timeout: 30000 });
      await page.waitForFunction(() => document.querySelector("#viewport")?.dataset.rebuilding !== "true", null, { timeout: 30000 });
    }
    return { page, press: (sel) => (tap ? page.tap(sel) : page.click(sel)), slices: () => page.evaluate(() => window.__slices), shot: async (name) => shots && (await page.screenshot({ path: `${shots}/slice-opens-${name}-${width}.png` })), done: () => context.close() };
  };

  await check(`${at}: opened, a small plate is worked out by itself; DesignLab lets the engine go in the middle of it`, async () => {
    const t = await open([box(40, 30, 20)]);
    try {
      await openSlice(t.page, tap);
      const card = await landed(t.page);
      assert.match(card.main, /^\d+ min \d+(\.\d)? g of PLA$/);
      assert.deepEqual([card.layers, card.offers, await t.slices()], [100, null, 1]);
      await t.shot("small");
      // Another setting, and away while the engine has it: stopped in the same task as the page change, by the page itself.
      await pick(t.page, "infill", "100");
      const left = await t.page.evaluate(async () => {
        while (window.__slices < 2) await new Promise((r) => setTimeout(r, 5));
        const before = window.__stopped;
        location.hash = "#design";
        while (document.body.dataset.activeWorkspace !== "design") await new Promise((r) => setTimeout(r, 0));
        return window.__stopped - before;
      });
      assert.equal(left, 1, "the engine's worker stopped by the time DesignLab shows");
      await t.page.waitForTimeout(1500);
      assert.equal(await t.slices(), 2, "nothing asked for from a page that was left");
      await openSlice(t.page, tap);
      assert.equal((await landed(t.page)).layers, 100);
      assert.equal(await t.slices(), 3);
    } finally {
      await t.done();
    }
  });

  await check(`${at}: a ball waits for its button, and the engine is never asked before`, async () => {
    const t = await open([["sphere", { diameter: 20, centreZ: 10 }]]);
    try {
      await openSlice(t.page, tap);
      const card = await landed(t.page, "none");
      assert.deepEqual([card.main, card.offers], [null, "Work out time and plastic"]);
      await pick(t.page, "walls", "3");
      await t.page.waitForTimeout(1200);
      assert.equal(await t.slices(), 0);
      assert.equal((await cardOf(t.page)).offers, "Work out time and plastic");
      await t.shot("ball");
      await t.press("#slice-page-slice");
      assert.equal((await landed(t.page)).layers, 100, "20 / 0.2");
      assert.equal(await t.slices(), 1);
    } finally {
      await t.done();
    }
  });

  await check(`${at}: an empty design says so once, in sight, and its button goes to DesignLab`, async () => {
    const t = await open([]);
    try {
      await t.page.evaluate(() => (location.hash = "#slice"));
      const button = tap ? "#slice-empty-to-design" : "#slice-page-to-design";
      await t.page.locator(button).waitFor({ state: "visible", timeout: 15000 });
      const seen = await t.page.evaluate(() => {
        const whole = (e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; };
        const says = [...document.querySelectorAll("strong")].filter((e) => e.textContent === "Nothing to print yet." && e.checkVisibility() && whole(e));
        return { says: says.length, list: document.querySelectorAll(".slice-page-plate").length, controls: [...document.querySelectorAll(".slice-page-print :is(select, input)")].filter((e) => e.checkVisibility()).length, save: document.getElementById("slice-page-download").checkVisibility() };
      });
      assert.deepEqual(seen, { says: 1, list: 0, controls: 0, save: false });
      if (tap) assert.ok((await t.page.locator(button).boundingBox()).height >= 44, "44 px to tap");
      await t.shot("empty");
      await t.press(button);
      await t.page.waitForFunction(() => document.body.dataset.activeWorkspace === "design");
    } finally {
      await t.done();
    }
  });

  await check(`${at}: a part too big for the P1S: the reason on the card in red, and the printer's plate in the view`, async () => {
    const t = await open([box(300, 200, 20)]);
    try {
      await openSlice(t.page, tap);
      const card = await landed(t.page, "refused");
      assert.match(card.said, /^The part is 300 mm wide, .* the P1S's plate takes 256 × 256 mm\./);
      assert.equal(await t.page.evaluate(() => /below/.test(document.getElementById("slice-page-result").textContent)), false);
      const view = () => t.page.$eval("#viewport", (v) => [v.dataset.overlays ?? "", v.dataset.overlayPlaces ?? ""]);
      assert.deepEqual(await view(), ["slice-plate", "points 0 lines 4"], "four edges: its plate");
      await t.shot("too-big");
      await pick(t.page, "format", "Another printer");
      assert.deepEqual(await view(), ["", ""], "another printer's plate is not known");
      await pick(t.page, "format", "Bambu Lab P1S");
      assert.equal((await view())[0], "slice-plate");
      await t.page.evaluate(() => (location.hash = "#design"));
      await t.page.waitForFunction(() => document.body.dataset.activeWorkspace === "design");
      assert.doesNotMatch((await view())[0], /slice-plate/, "not left over DesignLab");
    } finally {
      await t.done();
    }
  });

  await check(`${at}: three bodies: a row lights its body, and a body its row`, async () => {
    const t = await open([box(40, 30, 20), box(20, 20, 20, [60, 0, 0]), box(20, 20, 20, [0, 60, 0])]);
    try {
      await openSlice(t.page, false); // the view must be clear of the sheet to press a body
      await landed(t.page);
      if (tap) await t.press("#browser-toggle");
      await t.press(".slice-page-bodies li:nth-child(2) button");
      const pressed = () => t.page.$$eval(".slice-page-bodies button", (bs) => bs.map((b) => b.getAttribute("aria-pressed")));
      const lit = () => t.page.$eval("#viewport", (v) => v.dataset.highlight);
      assert.deepEqual([await pressed(), await lit()], [["false", "true", "false"], "faces 1 edges "]);
      await t.shot("bodies");
      await t.press(".slice-page-bodies li:nth-child(2) button");
      assert.deepEqual([await pressed(), await lit()], [["false", "false", "false"], "faces  edges "]);
      // A press in the middle of the first body, where the view, framed on all three, has it.
      if (tap) await t.press("#browser-toggle");
      await (tap ? t.page.touchscreen.tap(60, 400) : t.page.mouse.click(285, 430));
      await t.page.waitForFunction(() => document.querySelectorAll('.slice-page-bodies button[aria-pressed="true"]').length === 1, null, { timeout: 5000 }).catch(() => assert.fail("a press on a body lit no row"));
      assert.deepEqual([await pressed(), await lit()], [["true", "false", "false"], "faces 0 edges "]);
    } finally {
      await t.done();
    }
  });

  await check(`${at}: Save print file and its note stay in sight; words and targets are big enough; thin walls are said on the card`, async () => {
    const t = await open([box(40, 30, 10), box(40, 1, 20, [0, 25, 0])], tap ? 667 : 600);
    try {
      await openSlice(t.page, tap);
      const card = await landed(t.page);
      assert.match(await t.page.textContent("#slice-page-unprinted"), /^Some walls can't be printed full yet, so about \d+\.\d\d mm³ of the part won't print/);
      assert.equal(await t.page.isVisible("#slice-page-unprinted"), true, "open, not in a fold");
      assert.equal(await t.page.$eval("#slice-page-unprinted", (e) => e.closest("details")), null);
      assert.equal(card.layers, 100);
      await t.page.$eval("#slice-page-details", (d) => (d.open = true));
      for (const to of ["#slice-page-live", "#slice-page-supports", "#slice-page-fits-open"]) {
        // A control reached with Tab scrolls only as far as it must, which must be clear of the bar at the bottom; the live line is scrolled to.
        await t.page.$eval(to, (e) => e.scrollIntoView({ block: e.matches("input, button") ? "nearest" : "center" }));
        const free = await t.page.evaluate((sel) => {
          const top = (e) => { const r = e.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.top >= 0 && r.bottom <= innerHeight && (e === hit || e.contains(hit)); };
          return ["#slice-page-untested", "#slice-page-download", "#slice-page-preview", sel].filter((s) => !top(document.querySelector(s)));
        }, to);
        assert.deepEqual(free, [], `scrolled to ${to}: all in sight, nothing over them`);
      }
      const small = await t.page.$$eval(".slice-page *", (es) => es.filter((e) => e.checkVisibility() && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 13).map((e) => `${e.id || e.className}: ${getComputedStyle(e).fontSize}`));
      assert.deepEqual(small, [], "no words under 13 px");
      const low = await t.page.$$eval(".slice-page :is(button, select, summary, input:not([type=checkbox])), .slice-page label:has(> [type=checkbox])", (es, least) => es.filter((e) => e.checkVisibility() && e.getBoundingClientRect().height < least - 0.5).map((e) => `${e.id || e.className || e.tagName}: ${e.getBoundingClientRect().height}`), tap ? 44 : 36);
      assert.deepEqual(low, [], "nothing to press too low");
      // No list cuts the words it shows short.
      const cut = await t.page.$$eval(".slice-page-print select", (ss) => ss.filter((s) => {
        const c = document.createElement("canvas").getContext("2d");
        const at = getComputedStyle(s);
        c.font = `${at.fontWeight} ${at.fontSize} ${at.fontFamily}`;
        return s.checkVisibility() && c.measureText(s.selectedOptions[0].textContent).width > s.clientWidth - parseFloat(at.paddingLeft) - parseFloat(at.paddingRight);
      }).map((s) => s.id));
      assert.deepEqual(cut, [], "every list shows its words whole");
      await t.shot("thin");
    } finally {
      await t.done();
    }
  });
}

try {
  assertNoErrors();
} catch (e) {
  failed++;
  console.log(`not ok - ${e.message}`);
}
await browser.close();
await server.close();
if (failed) process.exit(1);
