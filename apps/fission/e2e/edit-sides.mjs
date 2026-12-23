// Browser check that an edit never leaves a later item on the wrong side, or on half a body (bug-reports #75), on three
// designs worked by hand (Design data version 35, made by Design's own edits):
// - edit-sides-split.spindle: a bar 60 x 30 x 20 with a groove 4 wide, 10 deep at x 40..44 (Box 2 on Move 1, cut out by
//   Combine 1), a slot 4 x 5 cut along its underside by Extrude 1, then a Mirror across YZ. 34,800 - 60 x 4 x 5 = 33,600,
//   twice: 67,200. Move 1's z typed -5, the groove goes right through: the halves are 24,000 + 9,600 less a slot of
//   56 x 4 x 5 = 32,480, twice: 64,960 (the Mirror and the slot used to work on the near half only).
//   Extrude 1 then lists both halves ticked; its depth typed 10 takes 1,120 more each side: 62,720.
// - edit-sides-chamfer.spindle: a block 40 x 30 x 20 with a square hole 10 x 10 through it (Move 1), and a 1 x 4 mm Chamfer
//   along its top front edge. The hole moved over the block's front left corner turns the edge round in the kernel: the 1
//   stays on the face it was on, and only the Chamfer's own Flip swaps them, as its preview draws it.
// - edit-sides-peg.spindle: a box 40 x 30 x 20 turned 90 degrees about Z by Move 1 (x -30..0, y 0..40), a plane 5 mm out
//   from its right face, now facing +Y, and a peg 4 long on it, x -14..-10, y 45..49, z 5..9. Move 1 turned to 270: the box
//   is at x 0..30, y -40..0 and the peg is still out from the same face, y -49..-45 (it used to grow the other way, from
//   the plane towards the box).
// 1280 px with a mouse and 375 px with taps. Screenshots go to E2E_SHOTS when set.
// Port 5010. Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { launch, listenErrors } from "./browser.mjs";
import { preview } from "vite";
import { closePanels } from "./start.mjs";

const server = await preview({ preview: { port: 5010, strictPort: true }, logLevel: "error" });
const url = "http://localhost:5010/";
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;

const until = (page, fn, arg, what, timeout = 15000) => page.waitForFunction(fn, arg, { timeout }).catch(async () => assert.fail(`${what}: timed out`));
const press = (page, sel, tap) => (tap ? page.tap(sel) : page.click(sel));
async function rebuilt(page) {
  await until(page, () => document.querySelector("#viewport")?.dataset.rebuilding === "false", null, "the rebuild landed");
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

/** The project file `name` opened in Design in a fresh window. */
async function open(name, items, tap) {
  const context = await browser.newContext({ viewport: tap ? { width: 375, height: 740 } : { width: 1280, height: 800 }, hasTouch: tap, isMobile: tap, acceptDownloads: true });
  const page = await context.newPage();
  listenErrors(page, errors);
  await page.goto(`${url}?test-hooks&combine&chamfer&construct#design`);
  await page.locator("#start-hint").waitFor({ timeout: 60000 });
  await page.setInputFiles("#open-file", { name, mimeType: "application/json", buffer: readFileSync(new URL(`./${name}`, import.meta.url)) });
  await until(page, (n) => document.querySelectorAll("#timeline li[data-item]").length === n, items, "the file open", 60000);
  await rebuilt(page);
  return page;
}
/** Item `id`'s Edit feature, its panel `panel` open. */
async function edit(page, id, panel, tap) {
  await closePanels(page, tap);
  const item = page.locator(`#timeline [data-item="${id}"]`);
  if (tap) {
    await item.tap();
    await page.tap(`#timeline [data-more="${id}"]`);
  } else await item.click({ button: "right" });
  await press(page, "#row-menu-edit", tap);
  await until(page, (p) => document.getElementById(p)?.hidden === false, panel, `${panel} open`);
}
async function ok(page, button, panel, tap) {
  await press(page, `#${button}`, tap);
  await until(page, (p) => document.getElementById(p)?.hidden !== false, panel, `${panel} closed`);
  await rebuilt(page);
}
/** What the view draws is `volume` mm³ within `box` (x0, y0, z0, x1, y1, z1). */
async function draws(page, volume, box, what) {
  const got = await page.$eval("#viewport", (v) => ({ volume: Number(v.dataset.drawnVolume), box: (v.dataset.drawnBox.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number) }));
  assert.ok(Math.abs(got.volume - volume) < 1e-3, `${what}: ${got.volume} mm³ drawn, not ${volume}`);
  assert.ok(got.box.length === 6 && got.box.every((x, k) => Math.abs(x - box[k]) < 2e-3), `${what}: drawn at ${got.box}, not ${box}`);
}
/** The corners of the toolbar's STL. */
async function corners(page, tap) {
  await closePanels(page, tap);
  const [file] = await Promise.all([page.waitForEvent("download"), press(page, "#toolbar [data-op=export_stl]", tap)]);
  const b = readFileSync(await file.path());
  return Array.from({ length: 3 * b.readUInt32LE(80) }, (_, c) => [0, 1, 2].map((i) => b.readFloatLE(84 + 50 * Math.floor(c / 3) + 12 + 12 * (c % 3) + 4 * i)));
}
/** How far the Chamfer at the block's end x = 40 cuts back along its top (z 20) and down its front (y 0). */
async function cutBack(page, tap) {
  const end = (await corners(page, tap)).filter((p) => Math.abs(p[0] - 40) < 1e-4);
  const top = Math.min(...end.filter((p) => Math.abs(p[2] - 20) < 1e-4).map((p) => p[1]));
  const front = 20 - Math.max(...end.filter((p) => Math.abs(p[1]) < 1e-4).map((p) => p[2]));
  return [top, front].map((x) => Math.round(x * 1000) / 1000);
}

try {
  for (const tap of [false, true]) {
    const width = tap ? 375 : 1280;
    const how = `${width} px${tap ? ", taps" : ""}`;
    {
      const page = await open("edit-sides-split.spindle", 7, tap);
      const box = [-60, 0, 0, 60, 30, 20];
      await draws(page, 67200, box, "as saved");
      await edit(page, "feature-3", "move-panel", tap);
      await page.fill("#move-z", "-5");
      await ok(page, "move-ok", "move-panel", tap);
      await draws(page, 64960, box, "the groove right through: both halves slotted, both mirrored");
      assert.equal(await page.$eval("#kept-warning", (e) => (e.hidden ? "" : e.textContent)), "", "nothing to warn of");
      if (shots) await page.screenshot({ path: `${shots}/edit-sides-split-${width}.png` });
      await edit(page, "feature-14", "feature-edit", tap);
      await until(page, () => document.querySelectorAll("#edit-bodies input:checked").length === 2, null, "Extrude 1 lists both halves, ticked");
      if (shots) await page.screenshot({ path: `${shots}/edit-sides-ticks-${width}.png` });
      await page.fill("#edit-height", "10");
      await ok(page, "feature-edit-ok", "feature-edit", tap);
      await draws(page, 62720, box, "the slot 10 deep in both halves, both mirrored");
      await closePanels(page, tap);
      for (const volume of [64960, 67200]) {
        await press(page, "#undo", tap);
        await until(page, (v) => Math.abs(Number(document.querySelector("#viewport").dataset.drawnVolume) - v) < 1e-3, volume, `undone to ${volume} mm³`);
      }
      await page.context().close();
      console.log(`ok - a bar cut in two by an earlier Move: the slot and the Mirror work on both halves, and Undo puts it back (${how})`);
    }
    {
      const page = await open("edit-sides-chamfer.spindle", 6, tap);
      await draws(page, 21920, [0, 0, 0, 40, 30, 20], "as saved");
      const was = await cutBack(page, tap);
      assert.deepEqual([...was].sort(), [1, 4], "1 along one face, 4 along the other");
      await edit(page, "feature-13", "move-panel", tap);
      await page.fill("#move-x", "-5");
      await page.fill("#move-y", "-5");
      await ok(page, "move-ok", "move-panel", tap);
      await draws(page, 24000 - 500 - 70, [0, 0, 0, 40, 30, 20], "the hole over the corner");
      assert.deepEqual(await cutBack(page, tap), was, "the 1 and the 4 on the faces they were on");
      await edit(page, "feature-15", "chamfer-panel", tap);
      await until(page, () => Math.abs(Number(document.getElementById("chamfer-panel").dataset.previewVolume) - 23430) < 1e-2, null, "Edit feature previews the same Chamfer");
      if (shots) await page.screenshot({ path: `${shots}/edit-sides-chamfer-${width}.png` });
      await press(page, "#chamfer-flip", tap);
      await until(page, () => Math.abs(Number(document.getElementById("chamfer-panel").dataset.previewVolume) - 23430) < 1e-2, null, "and flipped");
      if (shots) await page.screenshot({ path: `${shots}/edit-sides-chamfer-flip-${width}.png` });
      await ok(page, "chamfer-ok", "chamfer-panel", tap);
      assert.deepEqual(await cutBack(page, tap), [...was].reverse(), "Flip swaps them");
      await page.context().close();
      console.log(`ok - an uneven Chamfer keeps each distance on its face when a hole reaches the edge's corner; its own Flip swaps them (${how})`);
    }
    {
      const page = await open("edit-sides-peg.spindle", 5, tap);
      await draws(page, 24064, [-30, 0, 0, 0, 49, 20], "as saved");
      await edit(page, "feature-2", "move-panel", tap);
      await page.fill("#move-turnZ", "270");
      await ok(page, "move-ok", "move-panel", tap);
      await draws(page, 24064, [0, -49, 0, 30, 0, 20], "turned half round, the peg out from the same face");
      if (shots) await page.screenshot({ path: `${shots}/edit-sides-peg-${width}.png` });
      await page.context().close();
      console.log(`ok - a peg on a plane out from a box's face goes with the box turned half round (${how})`);
    }
  }
} finally {
  await browser.close();
  server.httpServer.close();
}
assert.deepEqual(errors, [], "no page errors");
