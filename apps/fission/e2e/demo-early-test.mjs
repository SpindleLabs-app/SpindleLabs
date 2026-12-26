// The ?demo tour's step 12 test, started early (src/demo-early-test.ts, 2026-12-11), in the browser on the real kernel.
// Every stress test the page sends its kernel worker is counted, with the workspace on screen as it is sent. Read step
// 11 for 12 s (the test needs about 8 s on a fast laptop) and press Next: the kernel was sent one stress test, and it
// was sent while Design was on screen (step 11), never by step 12's TestLab; step 12's result is the one the step
// works out for itself with nothing started early (the same verdict, safety factor and biggest stress: the kernel's
// own answer, only sooner), and it comes sooner. At 1280 px with a mouse and 375 px with taps. Next pressed at once on
// step 11: the card says the test's own stage and seconds while it finishes, still one test sent. × on step 11, Back to
// step 10, or an edit of the design (the pattern's count typed 5) lets the kernel go (a fresh worker) instead of
// leaving it busy; reading step 11 to the end lets nothing go. A deliberate break (test-hooks&no-early-test: never
// started early): its one test is sent from TestLab, which the rule above catches. Port 4886.
import assert from "node:assert/strict";
import { preview } from "vite";
import { chosen, launch, listenErrors } from "./browser.mjs";
import { testDone } from "../src/demo-steps.ts";

/** How long the check reads step 11 before Next. */
const READ_MS = 12000;

const server = await preview({ ...(process.env.E2E_DIST ? { build: { outDir: process.env.E2E_DIST } } : {}), preview: { port: 4886, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4886/";
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;

const until = (page, fn, arg, what, timeout = 20000) => page.waitForFunction(fn, arg, { timeout }).catch(async () => assert.fail(`${what}: timed out (${await page.evaluate(() => document.getElementById("demo-tour-status")?.textContent ?? "")})`));
const onStep = (page, i, timeout = 180000) => until(page, (k) => document.getElementById("demo-tour")?.dataset.step === String(k) && document.getElementById("demo-tour")?.dataset.busy === "false", i, `the tour's step ${i}`, timeout);

/** A page on `query`, counting the kernel workers made (a fresh one each time the kernel is let go). */
async function fresh(width, height, tap, query = "?demo&test-hooks&no-early-helper") {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: tap, isMobile: tap });
  const page = await context.newPage();
  await page.addInitScript(() => {
    indexedDB.deleteDatabase("fission");
    // Each stress test sent to a kernel worker, with the workspace on screen as it went; and each worker's number
    // (in the order made: the app's kernel is 1) for the tests sent and the workers let go.
    const Real = window.Worker;
    window.Worker = class extends Real {
      constructor(...a) {
        super(...a);
        this.__n = window.__made = (window.__made ?? 0) + 1;
        (window.__madeAt ??= []).push({ worker: this.__n, step: document.getElementById("demo-tour")?.dataset.step ?? "offer" });
      }
      terminate() {
        (window.__letGo ??= []).push(this.__n);
        return super.terminate();
      }
    };
    const post = Worker.prototype.postMessage;
    Real.prototype.postMessage = function (m, ...rest) {
      if (m && m.op === "stress_test") {
        (window.__stressSent ??= []).push(document.body.dataset.activeWorkspace ?? "");
        (window.__stressTo ??= []).push({ worker: this.__n, step: document.getElementById("demo-tour")?.dataset.step ?? "offer" });
      }
      return post.call(this, m, ...rest);
    };
  });
  listenErrors(page, errors);
  const workers = { made: 0 };
  page.on("worker", (w) => /kernel\.worker/.test(w.url()) && workers.made++);
  await page.goto(`${url}${query}#design`);
  return { page, workers };
}

/** Watch the tour, Next to step 11 done (the six arms up). */
async function toStep11(page, tap) {
  await until(page, () => document.getElementById("demo-tour-watch") !== null, null, "the offer", 60000);
  await until(page, () => document.getElementById("viewport")?.dataset.rebuilding === "false", null, "the frame built", 60000);
  await (tap ? page.tap("#demo-tour-watch") : page.click("#demo-tour-watch"));
  await onStep(page, 0);
  for (let i = 1; i <= 11; i++) {
    await (tap ? page.tap("#demo-tour-next") : page.click("#demo-tour-next"));
    await onStep(page, i);
  }
}

/** Next from step 11 and step 12's time (ms) to its result, with the result's verdict, safety factor and stress. */
async function step12(page, tap) {
  const t0 = Date.now();
  await (tap ? page.tap("#demo-tour-next") : page.click("#demo-tour-next"));
  await onStep(page, 12);
  const ms = Date.now() - t0;
  assert.equal(await page.textContent("#demo-tour-caption"), testDone("Holds"));
  const result = await page.evaluate(() => ({
    verdict: document.querySelector(".testlab-results-verdict")?.textContent ?? null,
    factor: document.querySelector(".testlab-results-factor-value")?.textContent?.trim() ?? null,
    stress: /([\d.,]+) MPa/.exec(document.querySelector(".testlab-results")?.textContent ?? "")?.[1] ?? null,
  }));
  return { ms, result, sent: await page.evaluate(() => window.__stressSent ?? []) };
}

/** The rule the early test keeps: one stress test sent, from Design (step 11), none from step 12's TestLab. */
const sentEarly = (sent) => sent.length === 1 && sent[0] === "design";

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

/** Step 12 with nothing started early (the deliberate break's switch): its own result, for the others to equal. */
let own = null;

try {
  await check("a deliberate break: nothing started early, step 12's TestLab sends the test itself, which the rule catches; its result is the one to equal", async () => {
    const { page } = await fresh(1280, 800, false, "?demo&test-hooks&no-early-test");
    try {
      await toStep11(page, false);
      await page.waitForTimeout(READ_MS);
      const { ms, result, sent } = await step12(page, false);
      console.log(`  step 12 without the early test: ${ms} ms, tests sent from ${sent.join(", ")}`);
      assert.deepEqual(sent, ["simulate"], "one test, sent by TestLab");
      assert.equal(sentEarly(sent), false, "the rule catches it");
      assert.equal(result.verdict, "Holds");
      assert.equal(result.factor, "2.51");
      assert.match(result.stress ?? "", /^\d/);
      own = { ...result, ms };
    } finally {
      await page.context().close();
    }
  });

  for (const [width, height, tap] of [
    [1280, 800, false],
    [375, 667, true],
  ])
    await check(`${width} px: step 11 read for ${READ_MS / 1000} s, one test sent, from step 11; step 12's result sooner and the same as it works out itself; no kernel let go`, async () => {
      const { page, workers } = await fresh(width, height, tap);
      try {
        await toStep11(page, tap);
        const made = workers.made;
        await page.waitForTimeout(READ_MS);
        const { ms, result, sent } = await step12(page, tap);
        console.log(`  ${width} px step 12: ${ms} ms, tests sent from ${sent.join(", ")}`);
        assert.equal(sentEarly(sent), true, `one test, sent from step 11: ${sent.join(", ")}`);
        if (own) assert.ok(ms < own.ms, `sooner than step 12 working it out itself (${ms} ms against ${own.ms} ms)`);
        assert.equal(workers.made, made, "the kernel was never let go");
        assert.equal(result.verdict, "Holds");
        assert.equal(result.factor, "2.51");
        if (own) assert.deepEqual(result, { verdict: own.verdict, factor: own.factor, stress: own.stress }, "the result step 12 works out itself");
        if (shots) await page.screenshot({ path: `${shots}/demo-early-12-${width}.png` });
        // The pattern is back to 4 (the tour's Undo), and the next step goes on as before.
        await (tap ? page.tap("#demo-tour-next") : page.click("#demo-tour-next"));
        await onStep(page, 13);
      } finally {
        await page.context().close();
      }
    });

  await check("1280 px: Next at once on step 11, the card says the early test's stage and seconds until the result, which holds", async () => {
    const { page, workers } = await fresh(1280, 800, false);
    try {
      await toStep11(page, false);
      const made = workers.made;
      await page.click("#demo-tour-next");
      const said = new Set();
      for (const end = Date.now() + 180000; ; ) {
        const now = await page.evaluate(() => ({ words: document.getElementById("demo-tour-status")?.textContent ?? "", busy: document.getElementById("demo-tour")?.dataset.busy }));
        if (/^Running the stress test: .+ \d+ s so far\.$/.test(now.words)) said.add(now.words.replace(/ \d+ s so far\.$/, ""));
        if (now.busy === "false") break;
        assert.ok(Date.now() < end, "step 12 still running after 180 s");
        await page.waitForTimeout(100);
      }
      console.log(`  said: ${[...said].join(" | ")}`);
      assert.ok([...said].some((w) => /Solving…|Making the mesh…|Working out the stresses…/.test(w)), "the test's own stage was said");
      assert.equal(await page.textContent(".testlab-results-verdict"), "Holds");
      assert.equal(workers.made, made, "the kernel was never let go");
      assert.equal(sentEarly(await page.evaluate(() => window.__stressSent ?? [])), true, "one test, sent from step 11");
    } finally {
      await page.context().close();
    }
  });

  for (const [what, leave] of [
    ["× ends the tour", (page) => page.click("#demo-tour-close")],
    ["Back to step 10", (page) => page.click("#demo-tour-back")],
    [
      "the design edited (the pattern's count typed 5 and OK)",
      async (page) => {
        await page.fill("#pattern-count3", "5");
        await page.dispatchEvent("#pattern-count3", "change");
        await until(page, () => !document.getElementById("pattern-ok")?.disabled, null, "the pattern's OK", 30000);
        await page.click("#pattern-ok");
      },
    ],
  ])
    await check(`1280 px: ${what} while step 12's test works early lets the kernel go`, async () => {
      const { page, workers } = await fresh(1280, 800, false);
      try {
        await toStep11(page, false);
        const made = workers.made;
        // Left once the test is under way, not after a fixed wait: step 11 first builds the four-armed frame on the
        // kernel, which a slow runner can take seconds over, and a leave before the test is sent has nothing to let go
        // (the app rightly sends none then). Sent, it works about 8 s, so the leave finds it still working.
        await until(page, () => (window.__stressSent ?? []).length === 1, null, "the early test sent", 60000);
        await leave(page);
        await until(page, () => (window.__letGo ?? []).includes(1) && (window.__made ?? 0) === 2, null, "the busy kernel (worker 1) let go and a fresh one made", 20000);
        assert.deepEqual(await page.evaluate(() => window.__stressSent), ["design"], "the one early test, sent from step 11");
        for (const end = Date.now() + 5000; workers.made === made && Date.now() < end; ) await page.waitForTimeout(50); // Playwright's own word of it, a moment behind the page's
        assert.equal(workers.made, made + 1, "a fresh kernel worker: the busy one let go");
        await until(page, () => document.getElementById("viewport")?.dataset.rebuilding === "false", null, "the design built again", 60000);
      } finally {
        await page.context().close();
      }
    });

  // The helper kernel (2026-12-12, Ben's grandad's old computer): the test is sent as the demo opens, to a kernel of its
  // own, so even Next pressed at once through every step finds it done or nearly. The deliberate break for this rule is
  // the checks above (no-early-helper): their one test goes to the app's kernel (worker 1) at step 11.
  for (const [width, height, tap] of [
    [1280, 800, false],
    [375, 667, true],
  ])
    await check(`${width} px: the test goes to a helper kernel as the demo opens; Next at once through every step; step 12's result sooner and the same; the helper let go, the app's kernel never`, async () => {
      const { page } = await fresh(width, height, tap, "?demo");
      try {
        await toStep11(page, tap);
        const { ms, result } = await step12(page, tap);
        const to = await page.evaluate(() => window.__stressTo ?? []);
        const letGo = await page.evaluate(() => window.__letGo ?? []);
        console.log(`  ${width} px step 12: ${ms} ms, tests sent to ${JSON.stringify(to)}, workers let go ${JSON.stringify(letGo)}`);
        assert.equal(to.length, 1, "one test sent");
        assert.notEqual(to[0].worker, 1, "to a helper, not the app's kernel");
        // The helper is made as the demo opens; its test goes once it has built the frame (a few seconds on a slow
        // runner, so Next pressed at once can be a step or two on), always well before step 11, where the old start was.
        const madeAt = await page.evaluate(() => window.__madeAt ?? []);
        const helperAt = madeAt.find((m) => m.worker === to[0].worker)?.step;
        assert.ok(helperAt === "offer" || helperAt === "0", `the helper made as the demo opened (${helperAt})`);
        assert.ok(to[0].step === "offer" || Number(to[0].step) < 11, `the test sent before step 11 (${to[0].step})`);
        assert.ok(letGo.includes(to[0].worker), "the helper let go once done");
        assert.ok(!letGo.includes(1), "the app's kernel never let go");
        assert.equal(result.verdict, "Holds");
        assert.equal(result.factor, "2.51");
        if (own) assert.deepEqual(result, { verdict: own.verdict, factor: own.factor, stress: own.stress }, "the result step 12 works out itself");
        if (own) assert.ok(ms < own.ms, `sooner than step 12 working it out itself (${ms} ms against ${own.ms} ms)`);
        if (shots) await page.screenshot({ path: `${shots}/demo-helper-12-${width}.png` });
      } finally {
        await page.context().close();
      }
    });

  await check("1280 px: Look around myself while the helper works lets the helper go, never the app's kernel, and sends it no test", async () => {
    const { page } = await fresh(1280, 800, false, "?demo");
    try {
      await until(page, () => document.getElementById("demo-tour-watch") !== null && document.getElementById("viewport")?.dataset.rebuilding === "false", null, "the offer, the frame built", 60000);
      await until(page, () => (window.__made ?? 0) >= 2, null, "the helper made", 20000);
      await page.click("#demo-tour-alone");
      await until(page, () => (window.__letGo ?? []).length > 0, null, "the helper let go", 10000);
      const letGo = await page.evaluate(() => window.__letGo);
      assert.ok(!letGo.includes(1), `the app's kernel kept (${JSON.stringify(letGo)})`);
      const to = await page.evaluate(() => window.__stressTo ?? []);
      assert.ok(to.every((t) => t.worker !== 1), "no test sent to the app's kernel");
    } finally {
      await page.context().close();
    }
  });

  for (const [width, height, tap] of [
    [1280, 800, false],
    [375, 667, true],
  ])
    await check(`${width} px: a slow step 12 says so and offers Skip the test, which stops the test and goes to the last step`, async () => {
      const { page } = await fresh(width, height, tap, "?demo&test-hooks&no-early-test&skip-after=1");
      try {
        await toStep11(page, tap);
        await (tap ? page.tap("#demo-tour-next") : page.click("#demo-tour-next"));
        await until(page, () => document.getElementById("demo-tour-skip") !== null, null, "Skip the test", 30000);
        assert.match(await page.textContent("#demo-tour-slow"), /^This computer is taking a while/);
        // Kept while the card says the seconds, four times a second.
        await page.waitForTimeout(800);
        assert.ok(await page.isVisible("#demo-tour-skip"), "still offered");
        if (shots) await page.screenshot({ path: `${shots}/demo-skip-${width}.png` });
        await (tap ? page.tap("#demo-tour-skip") : page.click("#demo-tour-skip"));
        await onStep(page, 13, 60000);
        assert.equal(await page.isVisible("#demo-tour-export"), true, "the last step's buttons");
        assert.equal(await page.evaluate(() => document.querySelector(".testlab-results") !== null), false, "no result shown");
        assert.equal(await page.evaluate(() => document.getElementById("demo-tour-skip")), null, "Skip gone");
      } finally {
        await page.context().close();
      }
    });
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
if (errors.length) {
  console.log(`not ok - no page errors\n  ${errors.join("\n  ")}`);
  failed++;
}
process.exit(failed ? 1 : 0);
