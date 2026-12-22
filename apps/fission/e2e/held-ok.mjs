// Browser check of SliceLab reached while the last OK is still with the kernel (bug-reports #39 and #46), in a real
// Chromium on the real kernel. The kernel's requests are held back by hand, so nothing leans on how fast the machine is.
// - Two 20 × 20 × 5 boxes, 1 on top of the other's place; Move takes Box 1 to x + 50, so the plate is 70 mm wide (20
//   before). OK, then SliceLab at once: it says it is waiting; Slice and download pressed while it waits saves nothing
//   until the step lands, then a file whose plastic is 70 mm wide (its lines' outer edges: the paths are a line in, 69.6).
// - Undo in SliceLab keeps the print settings (100 % infill, supports on) and the plate follows it back to 20 mm.
// - A post standing on a plate as its own body: "Supports not needed" after a slice, no button to turn them on.
// At 1280 px and 375 px nothing runs off the side. Screenshots: SHOTS=<dir>.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { preview } from "vite";
import { launch, listenErrors } from "./browser.mjs";
import { pinProperties } from "./properties.mjs";
import { openSlice, pick, picked } from "./slice-page-lib.mjs";

const PORT = 4696;
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: "error" });
const browser = await launch();
const shots = process.env.SHOTS;
const errors = [];
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`ok - ${name}`);
  } catch (e) {
    failed++;
    console.log(`not ok - ${name}\n  ${(e.stack ?? String(e)).split("\n").join("\n  ")}`);
  }
}
const until = (page, fn, arg, what, timeout = 30000) => page.waitForFunction(fn, arg, { timeout }).catch(() => assert.fail(`${what}: timed out`));
const box = (n, [w, d, h]) => ({ dependsOn: [], id: `feature-${n}`, intent: { parameters: { width: w, depth: d, height: h }, summary: `Box: ${w} × ${d} × ${h} mm`, type: "box" }, provenance: { from: [], self: { id: `feature-${n}`, label: `Box ${n}`, workspace: "design" } }, suppressed: false });
const move = (n, body, [x, y, z]) => ({ dependsOn: [`feature-${body}`], id: `feature-${n}`, intent: { type: "move", parameters: { x, y, z, turnX: 0, turnY: 0, turnZ: 0, pivotX: 0, pivotY: 0, pivotZ: 0, bodies: [`body:feature-${body}`] }, summary: `Move Box ${body} by (${x}, ${y}, ${z}) mm` }, provenance: { from: [{ workspace: "design", id: `feature-${body}`, label: `Box ${body}` }], self: { id: `feature-${n}`, label: "Move 1", workspace: "design" } }, suppressed: false });
const project = (features) => ({ formatVersion: 2, links: [], materials: [], name: "Held", units: { length: "mm" }, workspaces: { design: { nextId: features.length + 1, profiles: [], sketches: [], version: 6, timeline: { features } } } });
/** How wide in x the outer walls of plain G-code are laid (mm), to the lines' middles. */
function wide(gcode) {
  let x = 0;
  const span = [Infinity, -Infinity];
  let laying = false;
  for (const l of gcode.split("\n")) {
    if (l.startsWith(";TYPE:")) laying = /Outer wall/.test(l);
    if (!/^G[0123] /.test(l)) continue;
    const to = / X(-?[\d.]+)/.exec(l);
    if (to) x = Number(to[1]);
    if (laying && to && Number(/ E(-?[\d.]+)/.exec(l)?.[1] ?? 0) > 0) (span[0] = Math.min(span[0], x)), (span[1] = Math.max(span[1], x));
  }
  return span[1] - span[0];
}
async function open(width, start, flags = "") {
  const phone = width < 640;
  const context = await browser.newContext({ viewport: { width, height: phone ? 760 : 800 }, acceptDownloads: true, ...(phone && { hasTouch: true, isMobile: true }) });
  const page = await context.newPage();
  listenErrors(page, errors);
  // While held, nothing sent to a worker leaves: an OK stays with the kernel until __hold(false).
  await page.addInitScript(() => {
    let held = null;
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (m, ...rest) {
      if (held && m?.op !== undefined) return void held.push(() => send.call(this, m, ...rest));
      return send.call(this, m, ...rest);
    };
    window.__hold = (on) => {
      if (on) return void (held ??= []);
      const kept = held ?? [];
      held = null;
      for (const f of kept) f();
    };
    window.__held = () => held?.length ?? 0;
  });
  await page.goto(`http://localhost:${PORT}/?test-hooks${flags}#design`);
  await page.locator("#start-hint").waitFor();
  await page.setInputFiles("#open-file", { name: "Held.spindle", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(start)) });
  await until(page, (n) => document.querySelectorAll("#timeline li[data-item]").length === n, start.workspaces.design.timeline.features.length, "the file open");
  await calm(page);
  return { page, close: () => context.close() };
}
const calm = (page) => until(page, () => document.querySelector("#viewport")?.dataset.rebuilding === "false" && !window.fissionTest.historyBusy(), null, "Design settled");
const plate = (page, n) => until(page, (w) => document.querySelector(".slice-page-words")?.textContent?.startsWith(w), n, `the plate saying "${n}"`);
const download = async (page) => {
  const d = page.waitForEvent("download", { timeout: 60000 });
  await page.click("#slice-page-download");
  return d;
};
const sizeOf = async (d) => wide(readFileSync(await d.path(), "utf8"));
const fits = async (page) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nothing runs off the side");

await check("Move's OK still with the kernel: SliceLab waits, and the file is the design with the Move; Undo keeps the settings", async () => {
  const { page, close } = await open(1280, project([box(1, [20, 20, 5]), box(2, [20, 20, 5])]));
  await pinProperties(page);
  await openSlice(page);
  await page.evaluate(() => document.querySelectorAll("#properties details").forEach((d) => (d.open = true)));
  await pick(page, "format", "Plain G-code");
  await pick(page, "infill", "100");
  await pick(page, "supports", "Normal (columns)");
  const infill = await picked(page, "infill");
  const supports = await picked(page, "supports");
  await page.evaluate(() => (location.hash = "#design"));
  await until(page, () => document.body.dataset.activeWorkspace === "design", null, "Design shown");
  await calm(page);
  await page.evaluate(() => document.querySelectorAll('#browser details').forEach((d) => (d.open = true)));
  await page.click('#browser [data-node="body-1"]');
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press("m");
  await until(page, () => document.getElementById("move-panel")?.hidden === false, null, "Move opens");
  await page.fill("#move-x", "50");
  await calm(page);
  await page.evaluate(() => window.__hold(true));
  await page.click("#move-ok");
  await until(page, () => window.__held() > 0, null, "the OK held");
  await openSlice(page);
  await until(page, () => /Waiting for the last step in DesignLab/.test(document.querySelector(".slice-page-words")?.textContent ?? ""), null, "SliceLab says it is waiting");
  if (shots) await page.screenshot({ path: `${shots}/held-ok-waiting-1280.png` });
  let saved = false;
  const file = download(page).then((d) => ((saved = true), d));
  await page.waitForTimeout(700);
  assert.equal(saved, false, "nothing saved while it waits");
  await page.evaluate(() => window.__hold(false));
  const got = await sizeOf(await file);
  assert.ok(Math.abs(got - 69.6) < 0.2, `${got} mm wide, 69.6 by hand`);
  await plate(page, "2 bodies");
  assert.equal(await picked(page, "infill"), infill);
  await page.keyboard.press("Control+z");
  await calm(page);
  await plate(page, "2 bodies");
  assert.equal(await picked(page, "infill"), infill, "Undo keeps the infill");
  assert.equal(await picked(page, "supports"), supports, "Undo keeps the supports: without them the next print would fail");
  const back = await sizeOf(await download(page));
  assert.ok(Math.abs(back - 19.6) < 0.2, `${back} mm wide after Undo, 19.6 by hand`);
  await close();
});

for (const width of [1280, 375])
  await check(`${width} px: a post standing on a plate as its own body needs no supports`, async () => {
    const { page, close } = await open(width, project([box(1, [40, 40, 5]), box(2, [10, 10, 20]), move(3, 2, [15, 15, 5])]));
    if (width > 640) await pinProperties(page);
    await openSlice(page, width < 640);
    await plate(page, "2 bodies");
    await (await download(page)).path();
    await until(page, () => /Supports (not needed|recommended)/.test(document.querySelector("#properties, .slice-print, body").textContent), null, "the supports hint");
    const said = await page.evaluate(() => document.body.textContent.match(/Supports (not needed|recommended)[^.]*\./)[0]);
    assert.match(said, /^Supports not needed/);
    await fits(page);
    if (shots) await page.screenshot({ path: `${shots}/held-ok-post-${width}.png` });
    await close();
  });

await check("no errors in the console", async () => assert.deepEqual(errors, []));
await browser.close();
await new Promise((r) => server.httpServer.close(r));
process.exit(failed ? 1 : 0);
