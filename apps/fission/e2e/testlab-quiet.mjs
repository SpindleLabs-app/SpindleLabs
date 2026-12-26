// Browser check of quiet frames while Design rebuilds for TestLab (simulate quiet-lend.ts, 2026-12-12): the ?demo
// tour's step 12 borrows the drone frame from Design built now, ~200 kernel calls that each waited behind a frame of
// the frame on show in software drawing (step 12 at 1280 px: 4.7 s here before, ~9.7 s on a 2-core machine). While
// the body is rebuilt the view is quiet (viewport quiet-frames.ts: frames only when something moves, or 4 a second),
// and loud again before the test itself runs. Checked at 1280 px, the step 11 early test left to finish as the tour
// does: step 12's view goes quiet while Design rebuilds and leaves out the frames that would show the same picture
// (viewer.ts data-frames-left-out; the tour's camera glide meanwhile is drawn), it is loud again at
// the end, and the result is the tour's own (Holds, safety factor 2.51). Deliberate break: built from a main without
// quiet-lend.ts, the view never goes quiet in step 12 and the check fails. Port 4887.
import assert from "node:assert/strict";
import { preview } from "vite";
import { launch, listenErrors } from "./browser.mjs";
import { testDone } from "../src/demo-steps.ts";

const server = await preview({ ...(process.env.E2E_DIST ? { build: { outDir: process.env.E2E_DIST } } : {}), preview: { port: 4887, strictPort: true }, logLevel: "error" });
const browser = await launch();
const errors = [];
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
const until = (page, fn, arg, what, timeout = 20000) => page.waitForFunction(fn, arg, { timeout }).catch(() => assert.fail(`${what}: timed out`));
const onStep = (page, i, timeout = 180000) => until(page, (k) => document.getElementById("demo-tour")?.dataset.step === String(k) && document.getElementById("demo-tour")?.dataset.busy === "false", i, `the tour's step ${i}`, timeout);

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    indexedDB.deleteDatabase("fission");
    // The main view's frames (a page frame in which its canvas had a draw call), and each time it went quiet or loud.
    const d = (window.drawn = { tick: 0, last: -1, frames: [], quiet: [] });
    const loop = () => (d.tick++, requestAnimationFrame(loop));
    requestAnimationFrame(loop);
    const P = WebGL2RenderingContext.prototype;
    for (const name of ["drawElements", "drawArrays"]) {
      const real = P[name];
      P[name] = function (...a) {
        if (this.canvas.closest?.("#viewport") && d.last !== d.tick) (d.last = d.tick), d.frames.push(performance.now());
        return real.apply(this, a);
      };
    }
    new MutationObserver((list) => {
      for (const m of list) if (m.attributeName === "data-quiet") d.quiet.push([performance.now(), m.target.dataset.quiet === "true", document.body.dataset.activeWorkspace ?? ""]);
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ["data-quiet"] });
  });
  listenErrors(page, errors);
  await page.goto("http://localhost:4887/?demo#design");
  await until(page, () => document.getElementById("demo-tour-watch") !== null, null, "the offer", 60000);
  await until(page, () => document.getElementById("viewport")?.dataset.rebuilding === "false", null, "the frame built", 60000);
  await page.click("#demo-tour-watch");
  await onStep(page, 0);
  for (let i = 1; i <= 11; i++) {
    await page.click("#demo-tour-next");
    await onStep(page, i);
  }
  await page.waitForTimeout(12000); // step 11 read to the end: its early test done, as the tour reads it
  const leftOut = () => page.evaluate(() => Number(document.querySelector("[data-frames-left-out]")?.dataset.framesLeftOut ?? 0));
  const leftBefore = await leftOut();
  const from = await page.evaluate(() => ((window.drawn.quiet = []), performance.now()));
  await page.click("#demo-tour-next");
  await onStep(page, 12);
  const to = await page.evaluate(() => performance.now());
  const { quiet, frames } = await page.evaluate(() => ({ quiet: window.drawn.quiet, frames: window.drawn.frames }));
  const left = (await leftOut()) - leftBefore;
  // The time step 12's view was quiet, and the frames drawn meanwhile.
  let quietMs = 0;
  let quietFrames = 0;
  for (let i = 0; i < quiet.length; i++) {
    if (!quiet[i][1]) continue;
    const start = quiet[i][0];
    const end = quiet.slice(i + 1).find(([, on]) => !on)?.[0] ?? to;
    quietMs += end - start;
    quietFrames += frames.filter((t) => t > start && t <= end).length;
  }
  console.log(`# step 12: ${Math.round(to - from)} ms; quiet ${Math.round(quietMs)} ms with ${quietFrames} frames drawn (the tour's camera glides meanwhile) and ${left} left out; quiet/loud ${JSON.stringify(quiet.map(([t, on, w]) => [Math.round(t - from), on, w]))}`);

  await check("step 12's view goes quiet, with TestLab on screen, while Design rebuilds the drone frame for it", () => {
    // Design's own rebuild as the step starts is quiet too; TestLab's lends are the ones made with TestLab on screen.
    assert.ok(quiet.some(([t, on, w]) => on && t >= from && w === "simulate"), "never quiet with TestLab on screen");
  });
  await check("while quiet, frames that would show the same picture are left out (at least 10 a second)", () => {
    // The tour's camera glides to TestLab's view at the start of step 12 (every frame drawn: it moves); after it, a
    // still frame is drawn only every 250 ms. At least 10 a second of quiet left out (a slow machine ticks fewer).
    assert.ok(left >= Math.max(5, (quietMs / 1000) * 10), `${left} frames left out in ${Math.round(quietMs)} ms quiet`);
  });
  await check("and it is loud again at the end of step 12", () => {
    assert.equal(quiet.at(-1)?.[1], false);
    assert.equal(page.isClosed(), false);
  });
  await check("step 12's result is the tour's own: Holds, safety factor 2.51", async () => {
    assert.equal(await page.textContent("#demo-tour-caption"), testDone("Holds"));
    assert.equal(await page.textContent(".testlab-results-verdict"), "Holds");
    assert.equal((await page.textContent(".testlab-results-factor-value"))?.trim(), "2.51");
  });
  await check("no page errors", () => assert.deepEqual(errors, []));
  await context.close();
} catch (e) {
  failed++;
  console.log(`not ok - ${e.stack ?? e}`);
} finally {
  await browser.close();
  server.close();
}
if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
