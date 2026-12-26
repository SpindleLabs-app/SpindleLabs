// Browser check of quiet frames while a kernel call works a while (core long-calls.ts, 16 Dec 2026, speed on old
// computers): once a call has been out LONG_CALL_MS (300 ms) every view draws only what moves, input, or 4 a second
// (viewport quiet-frames.ts), until it is answered. The ?demo tour's step 12 with no early test (test-hooks&
// no-early-test, skip-after=600 so a slow machine is never offered the skip) sends the drone frame's stress test to the
// app's own kernel when step 12 starts: about 12 s here at full speed, 52 s on the slow-PC bench, where the view drew
// 1,566 frames of a scene that did not change, starving the kernel's worker. Checked at 1280 px: while the stress test
// is out, from 300 ms after it was sent until it is answered, the view is quiet with TestLab on screen and leaves
// out the frames that would show the same picture; it is loud again once the answer is in; and the result is the
// tour's own (Holds, safety factor 2.51: what is drawn and answered never changes). Deliberate break: built from a
// main without long-calls.ts (E2E_DIST), the view stays loud through the stress test and the check fails. Port 4902.
import assert from "node:assert/strict";
import { preview } from "vite";
import { launch, listenErrors } from "./browser.mjs";
import { testDone } from "../src/demo-steps.ts";

const server = await preview({ ...(process.env.E2E_DIST ? { build: { outDir: process.env.E2E_DIST } } : {}), preview: { port: 4902, strictPort: true }, logLevel: "error" });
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
const onStep = (page, i, timeout = 300000) => until(page, (k) => document.getElementById("demo-tour")?.dataset.step === String(k) && document.getElementById("demo-tour")?.dataset.busy === "false", i, `the tour's step ${i}`, timeout);

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    indexedDB.deleteDatabase("fission");
    // The main view's frames (a page frame in which its canvas had a draw call), each time it went quiet or loud, and
    // each stress test sent to a kernel worker and answered.
    const d = (window.drawn = { tick: 0, last: -1, frames: [], quiet: [], tests: [] });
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
    const RealWorker = window.Worker;
    window.Worker = class extends RealWorker {
      constructor(...a) {
        super(...a);
        this.addEventListener("message", (e) => {
          const t = d.tests.find((x) => x.worker === this && x.id === e.data?.id && x.got === null);
          if (t && "ok" in e.data) t.got = performance.now();
        });
      }
      postMessage(m, ...rest) {
        if (m?.op === "stress_test") d.tests.push({ worker: this, id: m.id, sent: performance.now(), got: null });
        return super.postMessage(m, ...rest);
      }
    };
  });
  listenErrors(page, errors);
  await page.goto("http://localhost:4902/?demo&test-hooks&no-early-test&skip-after=600#design");
  await until(page, () => document.getElementById("demo-tour-watch") !== null, null, "the offer", 60000);
  await until(page, () => document.getElementById("viewport")?.dataset.rebuilding === "false", null, "the frame built", 60000);
  await page.click("#demo-tour-watch");
  await onStep(page, 0);
  for (let i = 1; i <= 11; i++) {
    await page.click("#demo-tour-next");
    await onStep(page, i);
  }
  await page.click("#demo-tour-next");
  await onStep(page, 12);
  const { quiet, frames, tests, at } = await page.evaluate(() => ({ ...window.drawn, tests: window.drawn.tests.map(({ sent, got }) => ({ sent, got })), at: performance.now() }));
  const leftOut = await page.evaluate(() => Number(document.querySelector("[data-frames-left-out]")?.dataset.framesLeftOut ?? 0));
  /** Whether the view was quiet at time t (the last change at or before t). */
  const quietAt = (t) => quiet.filter(([when]) => when <= t).at(-1)?.[1] === true;
  const test = tests.at(-1);
  console.log(`# stress tests ${JSON.stringify(tests.map(({ sent, got }) => Math.round((got ?? at) - sent)))} ms; quiet/loud ${JSON.stringify(quiet.slice(-8).map(([t, on, w]) => [Math.round(t - (test?.sent ?? 0)), on, w]))}; ${leftOut} frames left out in all`);

  await check("step 12 sent one stress test to the app's own kernel (no early test), and it was answered", () => {
    assert.equal(tests.length, 1, `${tests.length} stress tests sent`);
    assert.notEqual(test.got, null);
    assert.ok(test.got - test.sent > 1000, `the stress test took ${Math.round(test.got - test.sent)} ms: too short to check quiet frames by`);
  });
  await check("from 300 ms after it was sent until it was answered, the view was quiet with TestLab on screen", () => {
    // Every quiet/loud change inside that window is to quiet (Design's lend before the test may end as it starts).
    const from = test.sent + 300 + 100; // the 300 ms timer, and a page task's slack
    const inside = quiet.filter(([t]) => t > from && t < test.got);
    assert.ok(quietAt(from), `loud ${Math.round(from - test.sent)} ms after the stress test was sent`);
    assert.deepEqual(inside.filter(([, on]) => !on), [], "went loud while the stress test worked");
    assert.equal(quiet.filter(([t]) => t <= from).at(-1)?.[2], "simulate", "quiet, but not with TestLab on screen");
  });
  await check("meanwhile, frames that would show the same picture were left out: at most ~4 drawn a second", () => {
    const from = test.sent + 400;
    const drawn = frames.filter((t) => t > from && t < test.got).length;
    const seconds = (test.got - from) / 1000;
    // Quiet: a still frame every 250 ms or more (more often only if the camera moved; the tour's glide ends at the step's start).
    assert.ok(drawn <= seconds * 4 + 3, `${drawn} frames drawn in ${seconds.toFixed(1)} s of the stress test`);
  });
  await check("and it is loud again once the answer is in", () => {
    assert.equal(quiet.at(-1)?.[1], false);
    assert.ok(quiet.at(-1)[0] >= test.got - 1, "went loud before the answer");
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
