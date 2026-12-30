// Browser check of how fast the design comes back after the kernel starts again (Stop, or a trap healed: SL #988
// follow-up, 2026-12-12). The robot arm example (91 bodies, 272 items) built beside a box rebuilds after a page reload
// in a few seconds, but after a kernel restart it took ~48 s here (~65 s on Ben's laptop) with the same ~910 kernel
// calls and only ~1.5 s of kernel work: the old arm stayed on screen and was drawn every frame (66 ms a frame in
// software drawing), and each kernel answer waited behind a frame. While the design rebuilds the views now draw only
// when something moves (input, the camera) or after a pause, longer after a slow frame (viewport quiet-frames.ts).
// Checked here, 1280 px:
// - the rebuild after a restart takes at most 2x a reload's (plus 2 s), never ~14x;
// - while it runs the main view draws at most ~5 frames a second, not one a frame;
// - the design rebuilt is the same as after the reload: every Timeline row's state, the volume, and what is drawn
//   (each draw call's vertex count over one frame);
// - restarted again, a wheel turn on the view while it rebuilds is drawn in the next page frame (zoom still answers;
//   out, so nothing leaves the view), and the design is the same again;
// - with slow frames (4x device pixels, each frame ~4x as long, as on CI's software drawing, where a frame took longer
//   than the 250 ms pause and the restart's rebuild ran past 180 s in the merge queue), the first two hold too.
// Deliberate breaks: built from a main without the quiet frames, the first two checks fail (48 s vs 3.4 s; ~14 frames
// a second); with the pause counted from the frame's start and never longer (the first version), the slow-frames
// rebuild runs past 180 s. Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { launch } from "./browser.mjs";
import { preview } from "vite";
import { insertPreset } from "./start.mjs";

const server = await preview({ preview: { port: 4996, strictPort: true }, logLevel: "error" });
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

let page;
/** A fresh page at 1280 px, `scale` device pixels a CSS pixel, the kernel workers and the main view's frames counted. */
async function open(scale) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: scale });
  await context.addInitScript(() => {
    // The kernel workers, to make the started one crash as an uncaught error in a call does (kernel-client.ts onerror:
    // a started kernel that errors is let go and a fresh one started, the same restart as Stop and a trap).
    const Real = window.Worker;
    window.kernelWorkers = [];
    window.Worker = class extends Real {
      constructor(...a) {
        super(...a);
        window.kernelWorkers.push(this);
      }
    };
    // The main view's frames drawn (a page frame in which its canvas had a draw call) and each draw call's vertex count,
    // by page frame (counted by a frame loop of this check's own).
    window.drawn = { tick: 0, frames: 0, last: -1, calls: [] };
    const loop = () => (window.drawn.tick++, requestAnimationFrame(loop));
    requestAnimationFrame(loop);
    const P = WebGL2RenderingContext.prototype;
    for (const name of ["drawElements", "drawArrays"]) {
      const real = P[name];
      P[name] = function (...a) {
        const d = window.drawn;
        if (this.canvas.closest?.("#viewport")) {
          if (d.last !== d.tick) (d.last = d.tick), d.frames++;
          d.calls.push([d.tick, a[1]]);
        }
        return real.apply(this, a);
      };
    }
  });
  page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
}

const ROWS = 273;
const rebuilt = () => page.waitForFunction(() => document.querySelector("#viewport")?.dataset.rebuilding === "false", null, { timeout: 180000 });
/** Every Timeline row's state words (its class names and its data, without times), and the volume. */
const design = () =>
  page.evaluate(() => ({
    rows: [...document.querySelectorAll("#timeline li[data-item]")].map((li) => `${li.dataset.item} ${li.className} ${li.dataset.status ?? ""}`),
    volume: document.querySelector("#volume")?.textContent ?? null,
  }));
/** What one frame of the main view draws once all is still: each draw call's vertex count, in order. */
async function frameDrawn() {
  await page.waitForTimeout(1000);
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        // A still view is drawn again only now and then, so the next frame that is drawn, whole once another page frame starts.
        const at = window.drawn.calls.length;
        const look = () => {
          const calls = window.drawn.calls.slice(at);
          if (!calls.length) return void requestAnimationFrame(look);
          requestAnimationFrame(() => resolve(window.drawn.calls.slice(at).filter(([t]) => t === calls[0][0]).map(([, n]) => n)));
        };
        requestAnimationFrame(look);
      }),
  );
}

/**
 * The robot arm beside a box, built, saved and reloaded, then the kernel restarted: at `scale` 1 every check; at 4
 * (16x the pixels, so each frame takes ~4x as long, as on CI's software drawing, where one frame took longer than
 * QUIET_FRAME_MS and the restart's rebuild ran past 180 s in the merge queue) its time and frames only.
 */
async function scenario(scale) {
  const at = scale === 1 ? "" : ` (${scale}x pixels: slow frames)`;
  await open(scale);
  await page.goto("http://localhost:4996/#design");
  await page.waitForSelector("#start-hint", { state: "visible" });
  await insertPreset(page, "box", false);
  await page.click("#insert");
  await page.click("#insert-example-robot-arm");
  await page.waitForFunction((n) => document.querySelectorAll("#timeline li[data-item]").length === n, ROWS, { timeout: 60000 });
  await rebuilt();
  await page.waitForTimeout(2000); // saved

  let started = Date.now();
  await page.reload();
  await page.waitForFunction((n) => document.querySelectorAll("#timeline li[data-item]").length === n, ROWS, { timeout: 60000 });
  await rebuilt();
  const reloadMs = Date.now() - started;
  const afterReload = await design();
  const drawnAfterReload = await frameDrawn();
  console.log(`# reload rebuilt in ${reloadMs} ms${at}`);

  /** The kernel crashed as in a call (a restart), and the frames the main view draws until the design is rebuilt. */
  async function restart(during = async () => null) {
    const started = Date.now();
    const before = await page.evaluate(() => {
      const at = window.drawn.frames;
      window.kernelWorkers.at(-1).dispatchEvent(new ErrorEvent("error", { message: "restart-speed check" }));
      return at;
    });
    await page.waitForFunction(() => document.querySelector("#viewport")?.dataset.rebuilding === "true", null, { timeout: 10000 });
    const seen = await during();
    await rebuilt();
    return { ms: Date.now() - started, frames: (await page.evaluate(() => window.drawn.frames)) - before, seen };
  }

  const first = await restart();
  console.log(`# restart rebuilt in ${first.ms} ms, ${first.frames} frames drawn${at}`);
  await check(`the rebuild after a kernel restart takes at most 2x a reload's plus 2 s${at} (${first.ms} ms vs ${reloadMs} ms)`, () => {
    assert.ok(first.ms <= 2 * reloadMs + 2000, `${first.ms} ms after the restart, ${reloadMs} ms after the reload`);
  });
  await check(`while it rebuilds the view draws at most ~5 frames a second, not every frame${at} (${first.frames} in ${first.ms} ms)`, () => {
    // QUIET_FRAME_MS 250 gives 4 a second at most; the frames as it ends, until the check sees it ended, are allowed for.
    assert.ok(first.frames <= (first.ms / 1000) * 5 + 12, `${first.frames} frames in ${first.ms} ms`);
  });
  if (scale !== 1) return void (await page.context().close());
  await check("the design rebuilt after the restart is the reload's: every Timeline row's state and the volume", async () => {
    const after = await design();
    assert.equal(after.rows.length, ROWS);
    assert.deepEqual(after, afterReload);
  });
  await check("and it draws the same: each draw call's vertex count over one frame, once still", async () => {
    const drawnAfter = await frameDrawn();
    assert.ok(drawnAfterReload.length > 0, "nothing drawn after the reload");
    assert.deepEqual([...drawnAfter].sort((a, b) => a - b), [...drawnAfterReload].sort((a, b) => a - b));
  });

  // Again, with a wheel turn on the view part way through: drawn at once (out, so nothing leaves the view).
  const second = await restart(async () => {
    await page.waitForTimeout(400);
    return page.evaluate(
      () =>
        new Promise((resolve) => {
          if (document.querySelector("#viewport")?.dataset.rebuilding !== "true") return resolve(null); // done already
          const canvas = document.querySelector("#viewport canvas");
          const r = canvas.getBoundingClientRect();
          const at = window.drawn.frames;
          const tick = window.drawn.tick;
          const t0 = performance.now();
          canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: 40, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, bubbles: true, cancelable: true }));
          const wait = () => (window.drawn.frames > at ? resolve({ ms: performance.now() - t0, pageFrames: window.drawn.last - tick }) : requestAnimationFrame(wait));
          requestAnimationFrame(wait);
        }),
    );
  });
  const zoom = second.seen;
  console.log(`# with a wheel turn: rebuilt in ${second.ms} ms, ${second.frames} frames; the turn drawn ${zoom === null ? "-" : `${zoom.pageFrames} page frame(s), ${Math.round(zoom.ms)} ms`} after`);
  // In page frames, not ms: how long a page frame takes depends on the machine (on 2 cores here, 254 ms once).
  await check("a wheel turn on the view while it rebuilds is drawn in the next page frame", () => {
    assert.ok(zoom !== null, "the rebuild ended before the wheel turn: nothing to check");
    assert.ok(zoom.pageFrames <= 1, `drawn ${zoom.pageFrames} page frames after`);
  });
  await check("and the design is the reload's again, drawn the same once still", async () => {
    assert.deepEqual(await design(), afterReload);
    const drawnAfter = await frameDrawn();
    assert.deepEqual([...drawnAfter].sort((a, b) => a - b), [...drawnAfterReload].sort((a, b) => a - b));
  });
  await page.context().close();
}

try {
  await scenario(1);
  await scenario(4);
  await check("no page errors", () => assert.deepEqual(errors, []));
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
