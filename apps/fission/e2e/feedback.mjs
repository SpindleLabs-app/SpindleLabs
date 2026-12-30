// Browser check of Feedback and counting visits (Ben, 2026-12-10, launch).
// Feedback: the top bar's Feedback button (Menu on a phone) opens the form;
// Idea is chosen and the picture unticked; ticking it shows the picture of
// the 3D view before anything is sent; Send posts the words, kind, versions
// and the PNG to the report service (a fake one here), says thank you and
// counts "feedback-sent". Counting: a fake count service named before the
// page loads hears one "visit", the first body made ("first-body", once,
// not again for a second body) and an STL export ("export-stl"); unticking
// Settings > Privacy > Count my visits stops every count; Global Privacy
// Control stops them from the start; and a driven browser with no fake
// service named never contacts the real one (the other browser checks).
// 1280 px with a mouse and 375 px with taps. Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { launch } from "./browser.mjs";
import { insertPreset } from "./start.mjs";
import { preview } from "vite";

const server = await preview({ preview: { port: 4318, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4318/";
const browser = await launch();
const errors = [];
let failed = false;
const shots = process.env.E2E_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

const FAKE = "https://fake-service.example";

async function fresh(width, height, touch, o = {}) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, acceptDownloads: true });
  const page = await context.newPage();
  const counts = [];
  const presence = [];
  const reports = [];
  const outside = [];
  page.on("request", (r) => {
    if (/supabase\.co/.test(r.url())) outside.push(r.url());
  });
  await context.route(`${FAKE}/**`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" } });
    const body = JSON.parse(req.postData() ?? "{}");
    if (req.url().endsWith("/rest/v1/rpc/count_event")) {
      counts.push({ event: body.p_event, headers: req.headers() });
      return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*" } });
    }
    // The anonymous "open now" count (admin dashboard), to the same service.
    if (req.url().endsWith("/rest/v1/rpc/count_presence")) {
      presence.push({ body, headers: req.headers() });
      return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*" } });
    }
    reports.push(body);
    return route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ issue: 12, picture: true }) });
  });
  await page.addInitScript(
    ([fake, named, gpc]) => {
      indexedDB.deleteDatabase("fission");
      window.__bugReportService = `${fake}/report`;
      if (named) window.__countService = { url: fake, anonKey: "sb_publishable_test" };
      if (gpc) Object.defineProperty(Navigator.prototype, "globalPrivacyControl", { get: () => true });
    },
    [FAKE, o.counting !== false, o.gpc === true],
  );
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(url + "#design");
  await page.waitForSelector("#feedback-open", { state: "attached" });
  return { page, counts, presence, reports, outside, events: () => counts.map((c) => c.event) };
}
async function check(name, fn) {
  try {
    await fn();
    console.log(`PASS ${name}`);
  } catch (e) {
    failed = true;
    console.log(`FAIL ${name}\n  ${e.message.split("\n").join("\n  ")}`);
  }
}
const until = (page, fn, arg, what) => page.waitForFunction(fn, arg, { timeout: 15000 }).catch(() => assert.fail(`${what}: timed out`));
const settle = (ms = 400) => new Promise((r) => setTimeout(r, ms));

try {
  for (const [width, height, tap] of [[1280, 800, false], [375, 667, true]]) {
    const at = `${width} px${tap ? ", taps" : ""}`;
    await check(`${at}: Feedback opens from the top bar, shows the picture before sending, and sends words, versions and the PNG privately`, async () => {
      const { page, reports, events } = await fresh(width, height, tap);
      const press = (sel) => (tap ? page.tap(sel) : page.click(sel));
      try {
        await insertPreset(page, "box", tap);
        await page.waitForFunction(() => document.querySelector("#volume")?.textContent === "24,000 mm³");
        if (tap) await press("#menu-toggle");
        await press("#feedback-open");
        assert.equal(await page.evaluate(() => document.getElementById("feedback").open), true, "the form opens");
        assert.equal(await page.evaluate(() => document.activeElement?.id), "feedback-words", "the box has the keys");
        assert.equal(await page.getAttribute("#feedback-kind-idea", "aria-checked"), "true");
        assert.equal(await page.isChecked("#feedback-picture"), false, "no picture unless asked");
        assert.equal(await page.isVisible("#feedback-preview"), false);
        // The whole form is on screen, its buttons finger-sized on a phone.
        const box = await page.$eval("#feedback", (d) => d.getBoundingClientRect().toJSON());
        assert.ok(box.left >= 0 && box.right <= width + 0.5 && box.top >= 0 && box.bottom <= height + 0.5, `on screen: ${JSON.stringify(box)}`);
        if (tap) for (const id of ["feedback-go", "feedback-cancel", "feedback-kind-problem"]) assert.ok((await page.$eval(`#${id}`, (b) => b.getBoundingClientRect().height)) >= 43.5, `${id} finger-sized`);
        // A Problem is a bug report, in the same form: the design goes only if ticked, and the words follow.
        const typed = "Colours for bodies, please\nAnd a dark grid";
        await page.fill("#feedback-words", typed);
        await press("#feedback-kind-problem");
        assert.equal(await page.isVisible("#bug-report-what"), true, "a problem asks what happened");
        assert.equal(await page.inputValue("#bug-report-what"), typed, "the words come along");
        assert.equal(await page.isChecked("#bug-report-design"), false, "no design unless asked");
        assert.equal(await page.isVisible("#feedback-email"), false, "a bug report has no reply address");
        assert.ok((await page.textContent("#bug-report-note")).includes("your design (when ticked)"), "the note says what goes");
        await press("#bug-report-design"); // left ticked: an idea still never carries it
        await press("#feedback-kind-idea");
        assert.equal(await page.inputValue("#feedback-words"), typed, "and back");
        assert.ok((await page.textContent("#feedback-note")).includes("Your design isn't sent."), "the note says no design goes");
        await page.fill("#feedback-email", "ada@example.com");
        await press("#feedback-picture");
        await until(page, () => { const i = document.getElementById("feedback-preview"); return !i.hidden && i.complete && i.naturalWidth > 0; }, null, "the picture shows");
        const [w] = await page.$eval("#feedback-preview", (i) => [i.naturalWidth, i.naturalHeight]);
        assert.ok(w > 0 && w <= 1600, `the picture is at most 1600 px wide: ${w}`);
        if (shots) await page.screenshot({ path: `${shots}/feedback-form-${width}.png` });
        await press("#feedback-go");
        await until(page, () => document.getElementById("feedback-status").textContent.startsWith("Thank you"), null, "thanked");
        assert.equal(await page.textContent("#feedback-status"), "Thank you! Your message arrived.");
        if (shots) await page.screenshot({ path: `${shots}/feedback-sent-${width}.png` });
        assert.equal(reports.length, 1);
        const sent = reports[0];
        assert.equal(sent.title, "Feedback (Idea): Colours for bodies, please");
        assert.equal(sent.kind, "feedback");
        assert.equal(sent.design, null, "never the design");
        assert.equal(sent.picture.name, "view.png");
        assert.ok(sent.picture.base64.startsWith("iVBORw0KGgo"), "a PNG");
        assert.ok(sent.body.includes("ada [at] example.com"), "the reply address, spelled out");
        assert.match(sent.body, /- App: \S+\n- Kernel: \d+\.\d+\.\d+\n/);
        await settle();
        assert.ok(events().includes("feedback-sent"), `counted: ${events()}`);
        await press("#feedback-go");
        assert.equal(await page.evaluate(() => document.getElementById("feedback").open), false, "Done closes");
      } finally {
        await page.context().close();
      }
    });
  }

  // 641 to 999 px: no room in the top bar beside Sign in (feedback-open.css), so Settings > About has it. From 1000 px the rail at the left has it (lab-rail.css).
  for (const width of [761, 999]) {
    await check(`${width} px: the top bar's Feedback button is hidden and Settings > About still opens the form`, async () => {
      const { page } = await fresh(width, 800, false);
      try {
        assert.equal(await page.isVisible("#feedback-open"), false, "hidden in the bar");
        await page.click("#settings-open");
        await page.click("#settings-feedback");
        assert.equal(await page.evaluate(() => document.getElementById("feedback").open), true, "the form opens");
      } finally {
        await page.context().close();
      }
    });
  }
  for (const width of [1000, 1060, 1280])
    await check(`${width} px: the rail shows the Feedback button`, async () => {
      const { page } = await fresh(width, 800, false);
      try {
        assert.equal(await page.isVisible(".lab-rail #feedback-open"), true);
      } finally {
        await page.context().close();
      }
    });

  await check("counting: one visit, the first body once, an STL export; no sign-in, no cookie; unticking in Settings stops it", async () => {
    const { page, counts, presence, events } = await fresh(1280, 800, false);
    try {
      await until(page, () => true, null, "loaded");
      await settle(800);
      assert.deepEqual(events(), ["visit"], "one visit");
      await insertPreset(page, "box");
      await page.waitForFunction(() => document.querySelector("#volume")?.textContent === "24,000 mm³");
      await settle(800);
      assert.deepEqual(events(), ["visit", "first-body"]);
      await insertPreset(page, "cylinder");
      await settle(800);
      assert.deepEqual(events(), ["visit", "first-body"], "a second body isn't a first");
      await page.click("#file-menu");
      const [download] = await Promise.all([page.waitForEvent("download"), page.click("#file-export-stl")]);
      assert.match(download.suggestedFilename(), /\.stl$/);
      await settle(800);
      assert.deepEqual(events(), ["visit", "first-body", "export-stl"]);
      assert.equal(presence.length, 1, "one open-now count for the open tab");
      assert.deepEqual(presence[0].body, {}, "the open-now count carries nothing");
      for (const c of [...counts, ...presence]) {
        assert.equal(c.headers.authorization, undefined, "never the sign-in");
        assert.equal(c.headers.cookie, undefined, "no cookie");
        assert.equal(c.headers.apikey, "sb_publishable_test");
      }
      // Settings > Privacy: untick, then nothing more is counted.
      await page.click("#settings-open");
      await page.locator("#settings-counts").scrollIntoViewIfNeeded();
      assert.equal(await page.isChecked("#settings-counts"), true, "on by default");
      await page.click("#settings-counts");
      await page.keyboard.press("Escape");
      await page.click("#file-menu");
      await Promise.all([page.waitForEvent("download"), page.click("#file-export-stl")]);
      await settle(800);
      assert.deepEqual(events(), ["visit", "first-body", "export-stl"], "nothing after turning it off");
      await page.reload();
      await page.waitForSelector("#feedback-open", { state: "attached" });
      await settle(800);
      assert.deepEqual(events(), ["visit", "first-body", "export-stl"], "still off after a reload");
      assert.equal(presence.length, 1, "no open-now count once turned off, even after a reload");
    } finally {
      await page.context().close();
    }
  });

  await check("counting: a browser sending Global Privacy Control is never counted", async () => {
    const { page, presence, events } = await fresh(1280, 800, false, { gpc: true });
    try {
      await insertPreset(page, "box");
      await settle(800);
      assert.deepEqual(events(), []);
      assert.deepEqual(presence, [], "no open-now count either");
    } finally {
      await page.context().close();
    }
  });

  await check("counting: a driven browser with no fake service never contacts the real one", async () => {
    const { page, outside, events } = await fresh(1280, 800, false, { counting: false });
    try {
      await insertPreset(page, "box");
      await settle(800);
      assert.deepEqual(events(), []);
      assert.deepEqual(outside, [], "no request to Supabase");
    } finally {
      await page.context().close();
    }
  });
} finally {
  await browser.close();
  await server.close();
}
const real = errors.filter((e) => !/Failed to load resource/.test(e));
if (real.length) {
  failed = true;
  console.log(`FAIL page errors:\n  ${real.join("\n  ")}`);
}
process.exit(failed ? 1 : 0);
