// Browser check of live previews batch 4, timeline drags (Ben's rule, 16 Dec 2026: every change shows its end result
// before it is made; timeline-preview.ts). The design (opened from a file): Box 1 40 × 30 × 20 at the origin, Box 2 the
// same moved (20, 15, 10) by Move 1, Box 3 10 × 10 × 10 moved 100 along x by Move 2. Worked by hand:
// - The marker dragged from the end to between Box 1 and Box 2 (place 1) and held: only Box 1 drawn, 24,000 mm³, box
//   x 0..40 y 0..30 z 0..20, worked out on the helper kernel, with the line over the view. On to before Box 1 (place 0):
//   nothing drawn, 0 mm³. Back to the end: the whole design again (x 0..110, y 0..45, z 0..30), no line. Dragged to
//   place 3 (Box 2 moved, Box 3 not yet), let go far from the bar: nothing recorded, the whole design drawn again.
//   Then to place 3 and let go: the marker there (one undo step), Box 1 and Box 2 drawn (24,000 × 2 − 3,000 overlap
//   not joined: 48,000 mm³ as two bodies), as previewed.
// - Move 2 dragged before Box 3 (refused, a move of Box 3): no preview, the bar's red line. Box 3 dragged to the front
//   (place 0): previewed as the whole design, 49,000 mm³; let go, the order is Box 3 first and nothing else changes.
// 1280 px with a mouse and 375 px with a finger (touch events through CDP). A phone's bar shows three items at a time,
// so there the marker goes only to place 3 (its bar scrolled to the end), and the item dragged is Move 1, past Move 2
// (the same design, 49,000 mm³, previewed so). Screenshots go to E2E_SHOTS when set.
// Run with `npm run e2e` (after `npm run build`). Port 4964.
import assert from "node:assert/strict";
import { launch } from "./browser.mjs";
import { preview } from "vite";
import { closePanels } from "./start.mjs";

const server = await preview({ preview: { port: 4964, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4964/";
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;

const until = (page, fn, arg, what, timeout = 10000) => page.waitForFunction(fn, arg, { timeout }).catch(async () => assert.fail(`${what}: timed out`));



const nextFrame = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
async function rebuilt(page) {
  await until(page, () => document.querySelector("#viewport")?.dataset.rebuilding === "false", null, "the rebuild landed", 15000);
  await nextFrame(page);
}

const box = (n, [w, d, h]) => ({
  dependsOn: [],
  id: `feature-${n}`,
  intent: { parameters: { width: w, depth: d, height: h }, summary: `Box: ${w} × ${d} × ${h} mm`, type: "box" },
  provenance: { from: [], self: { id: `feature-${n}`, label: `Box ${n === 1 ? 1 : n === 2 ? 2 : 3}`, workspace: "design" } },
  suppressed: false,
});
const move = (n, of, label, [x, y, z]) => ({
  dependsOn: [of],
  id: `feature-${n}`,
  intent: { parameters: { pivotX: 0, pivotY: 0, pivotZ: 0, turnX: 0, turnY: 0, turnZ: 0, x, y, z }, summary: `Move ${label} by (${x}, ${y}, ${z}) mm`, type: "move" },
  provenance: { from: [{ id: of, label, workspace: "design" }], self: { id: `feature-${n}`, label: `Move ${n === 3 ? 1 : 2}`, workspace: "design" } },
  suppressed: false,
});
// Box 1 (feature-1), Box 2 (feature-2), Move 1 (feature-3: Box 2 by (20, 15, 10)), Box 3 (feature-4), Move 2 (feature-5: Box 3 by (100, 0, 0)).
const features = [box(1, [40, 30, 20]), box(2, [40, 30, 20]), move(3, "feature-2", "Box 2", [20, 15, 10]), box(4, [10, 10, 10]), move(5, "feature-4", "Box 3", [100, 0, 0])];
features[3].provenance.self.label = "Box 3";
const project = { formatVersion: 2, links: [], materials: [], name: "Timeline preview check", units: { length: "mm" }, workspaces: { design: { nextId: 6, profiles: [], sketches: [], version: 4, timeline: { features } } } };
const ITEMS = features.map((f) => f.id);
const ALL = "0 0 0 110 45 30";
const BOX1 = "0 0 0 40 30 20";
const EXACT = "Preview: the design as letting go here leaves it.";

async function fresh(width, height, tap, query, before = null) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: tap, isMobile: tap, acceptDownloads: true });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  if (before !== null) await page.addInitScript(before);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`${url}?test-hooks${query}#design`);
  await page.locator("#start-hint").waitFor();
  await page.setInputFiles("#open-file", { name: "timeline-preview.spindle", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(project)) });
  await until(page, (all) => [...document.querySelectorAll("#timeline li[data-item]")].map((li) => li.dataset.item).join() === all.join(), ITEMS, "the file open", 15000);
  await rebuilt(page);
  return page;
}


const drawn = (page) => page.$eval("#viewport", (v) => v.dataset.drawnBox);
const preview_ = (page) => page.$eval("#viewport", (v) => ({ state: v.dataset.barPreview ?? "", volume: v.dataset.barPreviewVolume ?? "" }));
const lineOf = (page) => page.$eval("#timeline-preview-line", (l) => (l.hidden ? null : l.textContent));
const order = (page) => page.$$eval("#timeline .timeline-bar li", (lis) => lis.map((li) => (li.classList.contains("timeline-bar-marker") ? "|" : li.dataset.item)).filter(Boolean).join(" "));
const boxOf = (page, sel) => page.locator(sel).boundingBox();
/** Rounds the drawn box to 0.01 mm ("lo x y z hi x y z"). */
const round = (s) => s.split(" ").map((x) => String(Math.round(Number(x) * 100) / 100)).join(" ");
async function exactIs(page, volume, box, what) {
  await until(page, () => document.querySelector("#viewport")?.dataset.barPreview === "exact", null, `${what}: the preview worked out`, 15000);
  const p = await preview_(page);
  assert.ok(Math.abs(Number(p.volume) - volume) <= 0.05, `${what}: volume ${p.volume}, want ${volume}`);
  if (box !== null) assert.equal(round(await drawn(page)), box, `${what}: the drawn box`);
  assert.equal(await lineOf(page), EXACT, `${what}: the line`);
}
async function noPreview(page, what) {
  await until(page, () => (document.querySelector("#viewport")?.dataset.barPreview ?? "") === "", null, `${what}: no preview`);
  assert.equal(await lineOf(page), null, `${what}: no line`);
}

/** A pointer the test moves: the mouse, or a finger through CDP touch events. */
async function pointer(page, tap) {
  if (!tap) return { down: async ([x, y]) => (await page.mouse.move(x, y), page.mouse.down()), move: ([x, y]) => page.mouse.move(x, y, { steps: 6 }), up: () => page.mouse.up() };
  const cdp = await page.context().newCDPSession(page);
  let at = null;
  const touch = (type, [x, y]) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  return {
    down: async (p) => ((at = p), touch("touchStart", p)),
    move: async (p) => {
      for (let i = 1; i <= 6; i++) await touch("touchMove", [at[0] + ((p[0] - at[0]) * i) / 6, at[1] + ((p[1] - at[1]) * i) / 6]);
      at = p;
    },
    up: () => touch("touchEnd", at),
  };
}

async function check(width, height, tap) {
  const page = await fresh(width, height, tap, "");
  const say = (s) => `${width} px${tap ? ", taps" : ""}: ${s}`;
  assert.equal(round(await drawn(page)), ALL);
  await closePanels(page, tap);
  const p = await pointer(page, tap);
  const centre = (b) => [b.x + b.width / 2, b.y + b.height / 2];
  const item = async (id) => boxOf(page, `#timeline [data-item="${id}"]`);
  const gap = async (a, b) => [((await item(a)).x + (await item(a)).width + (await item(b)).x) / 2, centre(await item(a))[1]];
  const marker = async () => centre(await boxOf(page, "#timeline .timeline-bar-marker"));

  // A phone's bar holds three items at a time: scrolled to its end, the marker and places 3 to 5 are on screen.
  const toEnd = () => page.$eval("#timeline .timeline-bar", (l) => (l.scrollLeft = l.scrollWidth));
  if (tap) await toEnd();
  await p.down(await marker());
  if (!tap) {
    // 1. The marker held at place 1: Box 1 alone; at place 0: nothing; back home: everything, no line.
    await p.move(await gap("feature-1", "feature-2"));
    await exactIs(page, 24000, BOX1, say("marker at place 1"));
    if (shots) await page.screenshot({ path: `${shots}/marker-preview-${width}.png` });
    const first = await item("feature-1");
    await p.move([first.x - 2, centre(first)[1]]);
    await exactIs(page, 0, null, say("marker at place 0"));
  }
  const last = await item("feature-5");
  await p.move([last.x + last.width + 6, centre(last)[1]]);
  await noPreview(page, say("marker back home"));
  assert.equal(round(await drawn(page)), ALL);
  // Place 3, then let go far above the bar: called off.
  const g3 = await gap("feature-3", "feature-4");
  await p.move(g3);
  await exactIs(page, 48000, "0 0 0 60 45 30", say("marker at place 3"));
  if (shots && tap) await page.screenshot({ path: `${shots}/marker-preview-${width}.png` });
  await p.move([g3[0], g3[1] - 260]);
  await p.up();
  await noPreview(page, say("let go away"));
  await rebuilt(page);
  assert.equal(round(await drawn(page)), ALL, say("called off: the whole design drawn again"));
  assert.equal(await order(page), "feature-1 feature-2 feature-3 feature-4 feature-5 |");
  // Place 3 and let go there: recorded, drawn as previewed.
  if (tap) await toEnd();
  await p.down(await marker());
  await p.move(await gap("feature-3", "feature-4"));
  await exactIs(page, 48000, "0 0 0 60 45 30", say("marker at place 3 again"));
  await p.up();
  await noPreview(page, say("dropped"));
  await rebuilt(page);
  assert.equal(await order(page), "feature-1 feature-2 feature-3 | feature-4 feature-5");
  assert.equal(round(await drawn(page)), "0 0 0 60 45 30", say("the drop draws what the preview drew"));
  await page.keyboard.press("Control+z");
  await until(page, () => document.querySelector("#timeline .timeline-bar li:last-child")?.classList.contains("timeline-bar-marker"), null, say("undo puts the marker back"));
  await rebuilt(page);
  if (tap) await toEnd();

  // 2. Items: Move 2 before Box 3 is refused (no preview); Box 3 to the front is previewed, then dropped.
  if (tap) {
    await toEnd();
    await page.tap('#timeline [data-item="feature-5"]'); // a finger drags only the picked item
    await page.waitForTimeout(600); // not a double tap
  }
  await p.down(centre(await item("feature-5")));
  await p.move(await gap("feature-3", "feature-4"));
  await until(page, () => document.querySelector(".timeline-reorder-line")?.dataset.state === "refused", null, say("Move 2's refused line"));
  await page.waitForTimeout(400);
  assert.equal((await preview_(page)).state, "", say("a refused place previews nothing"));
  await p.move([centre(await item("feature-5"))[0], centre(await item("feature-5"))[1] - 260]);
  await p.up();
  // Box 3 to the front with the mouse; on a phone (places 3 to 5 on screen), Move 1 past Move 2. Either way the
  // design comes out the same, 49,000 mm³, and is previewed so.
  const [what, to, want] = tap ? ["feature-3", async () => [(await item("feature-5")).x + (await item("feature-5")).width + 4, 0], "feature-1 feature-2 feature-4 feature-5 feature-3 |"] : ["feature-4", async () => [(await item("feature-1")).x - 2, 0], "feature-4 feature-1 feature-2 feature-3 feature-5 |"];
  if (tap) {
    await toEnd();
    // The first tap may only put Move 2's ⋯ away: tapped again (after the double-tap time) until it is picked.
    const isPicked = () => page.$eval(`#timeline [data-item="${what}"]`, (li) => li.classList.contains("timeline-reorder-picked"));
    for (let i = 0; i < 3 && !(await isPicked()); i++) {
      await page.tap(`#timeline [data-item="${what}"]`);
      await page.waitForTimeout(600);
    }
    assert.equal(await isPicked(), true, say(`${what} picked`));
    // Picking draws the bar again, with the ⋯ beside the item: the item put at the row's start, Move 2 then on screen too.
    await page.$eval(`#timeline [data-item="${what}"]`, (li) => {
      const list = li.closest(".timeline-bar");
      list.scrollLeft += li.getBoundingClientRect().left - list.getBoundingClientRect().left;
    });
  }
  const from = centre(await item(what));
  await p.down(from);
  await p.move([(await to())[0], from[1]]);
  await exactIs(page, 49000, ALL, say(`${what} dragged`));
  if (shots) await page.screenshot({ path: `${shots}/reorder-preview-${width}.png` });
  await p.up();
  await noPreview(page, say(`${what} dropped`));
  await rebuilt(page);
  assert.equal(await order(page), want);
  assert.equal(round(await drawn(page)), ALL);
  console.log(`ok - ${say("the marker and an item's drag preview the design as letting go leaves it; refused and called-off drags preview and record nothing")}`);
  await page.context().close();
}

try {
  await check(1280, 800, false);
  await check(375, 740, true);
  assert.deepEqual(errors, [], "no page errors");
} finally {
  await browser.close();
  await server.close();
}
