// Browser check of the pen (LV2a), in real Chromium: Ada and Sam, each their own browser context and account, against
// the fake live server (e2e/live-fake.ts: the SQL functions' answers, the pen rules of pen.ts, and Realtime's wire
// protocol through the page's real @supabase/realtime-js). Ada starts a session on her box; Sam joins.
//   - Sam's row offers "Ask Ada for the pen" (one tap, no pop-up); Ada's row offers nothing while nobody asks;
//   - Sam taps it: his button shows pressed, his chip says he is waiting (Stop asking); Ada's chip says "Sam asks for
//     the pen" with Hand over, within a moment;
//   - Ada taps Hand over: the pen flies to Sam's circle in 200 ms on both screens; Sam is told "You have the pen" and
//     his change reaches Ada;
//   - Ada (the owner) takes the pen back with one tap; Sam is told "Ada took the pen back";
//   - Sam asks, Ada stays quiet for a minute (the fake's pen times and Sam's pen clock moved on, ?test-hooks): Sam's
//     chip offers Take the pen; one tap and he has it; Ada is told "Sam took the pen";
//   - Sam's tab goes: 15 s later (moved on the same way) Ada's chip says his connection dropped and the pen is free;
//     one tap and she has it;
//   - 375 px with touch, both themes: the pen button and chip buttons 44 px, the chip clear of the toolbar, view cube
//     and bottom bar, nothing scrolls sideways;
//   - no page errors, no fingerprint reports.
// Timings (ask seen by the holder, hand-over seen by both) are printed. Run with `npm run e2e`. SHOTS=dir saves screenshots
// and a side-by-side clip of the whole hand-over loop (live-pen.webm).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, preview } from "vite";
import { chosen, launch } from "./browser.mjs";
import { FakeLiveServer } from "./live-fake.ts";
import { pinProperties } from "./properties.mjs";
import { startWithBox } from "./start.mjs";

const SERVICE = "https://test-accounts.supabase.co";
const KEY = "test-anon-key";
const REPORTS = "https://reports.test/bug-report";
const USERS = {
  ada: { id: "7f3c2a10-0000-4000-8000-000000000001", name: "Ada Maker", email: "ada@example.com" },
  sam: { id: "7f3c2a10-0000-4000-8000-000000000002", name: "Sam Hill", email: "sam@example.com" },
  kim: { id: "7f3c2a10-0000-4000-8000-000000000003", name: "Kim", email: "kim@example.com" },
};
const PORT = 4939;
const URL_ = `http://localhost:${PORT}/`;
const shots = process.env.SHOTS;
const root = fileURLToPath(new URL("..", import.meta.url));
const dist = mkdtempSync(join(tmpdir(), "live-pen-e2e-"));
const videos = shots ? mkdtempSync(join(tmpdir(), "live-pen-video-")) : null;
const errors = [];
const reports = [];
let failed = false;

async function check(name, fn) {
  if (!chosen(name)) return;
  try {
    await fn();
    console.log(`PASS ${name}`);
  } catch (e) {
    failed = true;
    console.log(`FAIL ${name}\n  ${(e.stack ?? String(e)).split("\n").slice(0, 3).join("\n  ")}\n  page errors: ${JSON.stringify(errors.splice(0))}`);
  }
}

Object.assign(process.env, { SPINDLE_ACCOUNTS: "1", SPINDLE_ACCOUNT_URL: SERVICE, SPINDLE_ACCOUNT_KEY: KEY });
await build({ root, logLevel: "error", build: { outDir: dist, emptyOutDir: true } });
for (const k of ["SPINDLE_ACCOUNTS", "SPINDLE_ACCOUNT_URL", "SPINDLE_ACCOUNT_KEY"]) delete process.env[k];
const server = await preview({ root, build: { outDir: dist }, preview: { port: PORT, strictPort: true }, logLevel: "error" });
const browser = await launch();
const live = new FakeLiveServer();
for (const u of Object.values(USERS)) live.testers.add(u.id);

/** The account service for one person: sign-in, their profile, and the live functions (as e2e/live.mjs). */
function service(user) {
  const svc = { calls: [], codes: new Map(), refresh: new Set(), n: 0 };
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "apikey, authorization, content-type, prefer", "access-control-allow-methods": "POST, GET, PATCH, OPTIONS" };
  const json = (route, status, body) => route.fulfill({ status, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify(body) });
  svc.handle = async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    svc.calls.push(`${req.method()} ${url.pathname}`);
    if (url.pathname === "/auth/v1/authorize") {
      const back = new URL(url.searchParams.get("redirect_to"));
      const code = `code-${user.id}-${++svc.n}`;
      svc.codes.set(code, url.searchParams.get("code_challenge"));
      back.searchParams.set("code", code);
      return route.fulfill({ status: 302, headers: { location: back.href } });
    }
    if (req.headers().apikey !== KEY) return json(route, 401, { error: "no key" });
    const body = req.postDataJSON() ?? {};
    if (url.pathname.startsWith("/rest/v1/")) {
      const what = url.pathname.slice("/rest/v1/".length) + url.search;
      const token = (req.headers().authorization ?? "").replace("Bearer ", "");
      if (live.tokens.get(token) !== user.id) return json(route, 401, { message: "JWT invalid" });
      if (what === "profiles?select=email_opt_in") return json(route, 200, [{ email_opt_in: false }]);
      if (what === "profiles?select=keep_designs") return json(route, 200, [{ keep_designs: false }]);
      const fn = /^rpc\/(live_[a-z]+)$/.exec(what);
      if (fn) return json(route, 200, live.rpc({ id: user.id, name: user.name, email: user.email ?? null }, fn[1], body));
      return json(route, 404, {});
    }
    const issue = () => {
      const refresh = `refresh-${user.id}-${++svc.n}`;
      const access = `access-${user.id}-${svc.n}`;
      svc.refresh.add(refresh);
      live.tokens.set(access, user.id);
      return json(route, 200, { access_token: access, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: refresh, user: { id: user.id, email: user.email, user_metadata: { full_name: user.name } } });
    };
    if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "pkce") {
      const challenge = svc.codes.get(body.auth_code);
      svc.codes.delete(body.auth_code);
      const hashed = createHash("sha256").update(String(body.code_verifier)).digest("base64url");
      return challenge !== undefined && hashed === challenge ? issue() : json(route, 400, { error: "invalid_grant" });
    }
    if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "refresh_token") return svc.refresh.delete(body.refresh_token) ? issue() : json(route, 400, { error: "invalid_grant" });
    if (url.pathname === "/auth/v1/logout") return route.fulfill({ status: 204, headers: cors });
    return json(route, 404, {});
  };
  return svc;
}

/** A browser for `user` at `address`, with the test hooks and a fake bug-report service that only counts. */
async function device(user, address, { phone = false } = {}) {
  const svc = service(user);
  const context = await browser.newContext({
    viewport: { width: phone ? 375 : 1280, height: phone ? 740 : 800 }, hasTouch: phone, colorScheme: phone ? "light" : "dark",
    ...(videos && !phone ? { recordVideo: { dir: videos, size: { width: 640, height: 400 } } } : {}),
  });
  await context.addInitScript((url) => Object.assign(window, { __bugReportService: url }), REPORTS);
  await context.route(`${SERVICE}/**`, svc.handle);
  await context.route(REPORTS, (route) => {
    reports.push(`${user.name}: ${route.request().postData()}`);
    return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify({ issue: 1 }) });
  });
  await context.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) => live.bridge(ws));
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(`${user.name}: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(`${user.name}: ${m.text()}`));
  await page.goto(URL_ + address);
  await page.waitForSelector("#account-open", { state: "attached" });
  return { page, context, svc, user, video: page.video() };
}
const until = (page, fn, arg, what, timeout = 20000) => page.waitForFunction(fn, arg, { timeout }).catch(() => assert.fail(`${what}: timed out`));
const first = (u) => u.name.split(" ")[0];
async function signIn(x, alreadyOpen = false) {
  if (!alreadyOpen && x.phone) await x.page.tap("#menu-toggle");
  if (!alreadyOpen) await (x.phone ? x.page.tap("#account-open") : x.page.click("#account-open"));
  await (x.phone ? x.page.tap("#account .account-google") : x.page.click("#account .account-google"));
  await until(x.page, (n) => document.getElementById("account-open")?.textContent === n, first(x.user), "signed in");
  await x.page.waitForTimeout(300);
  if (await x.page.evaluate(() => document.getElementById("my-designs")?.open)) await x.page.click("#my-designs-close");
}
/** Signed in, on a fresh load with the test hooks (signing in comes back to the address without them). */
async function ready(x) {
  await signIn(x);
  await x.page.goto(URL_ + "?live&test-hooks");
  await until(x.page, (n) => document.getElementById("account-open")?.textContent === n && !!window.fissionTest, first(x.user), "signed in, with hooks");
}
/**
 * A link opened in a tab always asks "Join or Not now" (security hunt 2026-12-11 C1, SL #996), even when it came before
 * live started (LV2c): no ask is a failure. Join.
 */
async function pressJoin(x) {
  await until(x.page, () => document.querySelector('#app-update[data-kind="live-invite"]') !== null, undefined, "asked to join", 30000);
  await (x.phone ? x.page.tap("#app-update-reload") : x.page.click("#app-update-reload"));
}
const volume = (page) => page.textContent("#volume");
const untilVolume = (page, text, what) => until(page, (t) => document.querySelector("#volume")?.textContent === t, text, `${what} (${text})`);
/** Built and drawn: no rebuild running, and two frames since. */
async function built(page) {
  await until(page, () => document.getElementById("viewport")?.dataset.rebuilding === "false", undefined, "built");
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}
const text = (page) => page.evaluate(() => window.fissionTest.projectText());
const fingerprint = (page) => page.evaluate(() => window.fissionTest.fingerprint());
const camera = (page) => page.evaluate(() => JSON.stringify(window.fissionTest.camera()));
const selection = (page) => page.evaluate(() => document.body.dataset.selection ?? "");
/** The History panel's step names, newest first (opened, read, closed again). */
async function steps(page) {
  await page.click("#history");
  const names = await page.evaluate(() => [...document.querySelectorAll("#history-panel .history-name")].map((n) => n.textContent.trim()));
  await page.click("#history");
  return names;
}
const rowIs = (page, faces, pen, what) =>
  until(page, ([want, holder]) => {
    const el = document.getElementById("live-people");
    if (!el || el.hidden || el.dataset.dot !== "live") return false;
    const all = [...el.querySelectorAll(".live-faces > .live-avatar")];
    return all.map((f) => f.textContent).join(",") === want && all.filter((f) => f.classList.contains("live-has-pen")).map((f) => f.textContent).join(",") === holder;
  }, [faces.join(","), pen], what);
const timings = {};

/** What the pen offers on a page: the button's label and state, the chip's kind, words and button. */
const penOn = (page) =>
  page.evaluate(() => {
    const b = document.getElementById("live-pen");
    const c = document.getElementById("live-pen-chip");
    const a = document.getElementById("live-pen-act");
    return {
      button: b && !b.hidden ? `${b.getAttribute("aria-label")}${b.getAttribute("aria-pressed") === "true" ? " (pressed)" : ""}` : null,
      chip: c && !c.hidden ? `${c.dataset.kind}: ${c.querySelector(".live-pen-words").textContent}${a.hidden ? "" : ` [${a.textContent}]`}` : null,
    };
  });
const untilPen = (page, want, what, timeout) =>
  until(page, (w) => {
    const b = document.getElementById("live-pen");
    const c = document.getElementById("live-pen-chip");
    const a = document.getElementById("live-pen-act");
    const button = b && !b.hidden ? `${b.getAttribute("aria-label")}${b.getAttribute("aria-pressed") === "true" ? " (pressed)" : ""}` : null;
    const chip = c && !c.hidden ? `${c.dataset.kind}: ${c.querySelector(".live-pen-words").textContent}${a.hidden ? "" : ` [${a.textContent}]`}` : null;
    return ("button" in w ? button === w.button : true) && ("chip" in w ? chip === w.chip : true);
  }, want, what, timeout);
/** Watches for the pen's flight on a page from now on: resolves with its duration (ms) as the browser runs it, or null. */
const watchFlight = (page) =>
  page.evaluate(() => {
    window.__flight = null;
    const row = document.getElementById("live-people");
    const seen = new MutationObserver(() => {
      const f = row.querySelector(".live-pen-fly");
      if (!f || window.__flight) return;
      const a = f.getAnimations()[0];
      window.__flight = { duration: a?.effect.getTiming().duration ?? null, landing: !!row.querySelector(".live-pen-landing") };
      seen.disconnect();
    });
    seen.observe(row, { childList: true });
  });
const flight = (page) => until(page, () => window.__flight !== null, undefined, "the pen flew").then(() => page.evaluate(() => window.__flight));
const member = (user) => live.sessions[0].members.find((m) => m.user === user.id).id;

let ada = null;
let sam = null;
try {
  ada = await device(USERS.ada, "?live&test-hooks");
  await ready(ada);
  await startWithBox(ada.page);
  let link = "";

  await check("Ada starts, Sam joins: Sam's row offers Ask Ada for the pen; Ada's offers nothing while nobody asks", async () => {
    await ada.page.click("#file-menu");
    await ada.page.click("#file-live");
    await ada.page.click("#live-start");
    await until(ada.page, () => /^http/.test(document.getElementById("live-link")?.value ?? ""), undefined, "link shown");
    link = await ada.page.inputValue("#live-link");
    await ada.page.click("#live-close");
    const t = Date.now();
    while (live.sessions[0]?.copy === null && Date.now() - t < 10000) await new Promise((r) => setTimeout(r, 50));
    sam = await device(USERS.sam, "?live&test-hooks");
    await ready(sam);
    await sam.page.locator("#start-hint").waitFor();
    await sam.page.goto(link.replace("?live#", "?live&test-hooks#"));
    await pressJoin(sam);
    await untilVolume(sam.page, "24,000 mm³", "Sam sees Ada's box");
    await rowIs(sam.page, ["AM", "SH"], "AM", "Sam's row: Ada has the pen");
    await rowIs(ada.page, ["AM", "SH"], "AM", "Ada sees Sam");
    await untilPen(sam.page, { button: "Ask Ada for the pen", chip: null }, "Sam's pen button");
    assert.deepEqual(await penOn(ada.page), { button: null, chip: null });
    // The button sits in the row, before the Show eye, and is a real 32 px target at least.
    const r = await sam.page.evaluate(() => {
      const kids = [...document.getElementById("live-people").children].filter((e) => !e.hidden).map((e) => e.id || e.className);
      const b = document.getElementById("live-pen").getBoundingClientRect();
      return { kids, w: b.width, h: b.height };
    });
    assert.deepEqual(r.kids, ["live-people-open", "live-pen", "live-show"]);
    assert.ok(r.w >= 32 && r.h >= 32, JSON.stringify(r));
    if (shots) await sam.page.screenshot({ path: `${shots}/pen-ask-button-sam-1280.png` });
  });

  await check("Sam asks with one tap: pressed, waiting; Ada's chip asks to hand over within a moment, no pop-up", async () => {
    const t0 = Date.now();
    await sam.page.click("#live-pen");
    await untilPen(ada.page, { chip: "asked-me: Sam asks for the pen [Hand over]", button: "Hand the pen to Sam" }, "Ada asked");
    timings.ask = Date.now() - t0;
    await untilPen(sam.page, { button: "Stop asking for the pen (pressed)", chip: "waiting: Asked Ada for the pen [Stop asking]" }, "Sam waiting");
    assert.equal(await ada.page.evaluate(() => document.querySelectorAll("dialog[open]").length), 0, "no pop-up");
    // Sam's name is highlighted; pressing it shows his email, pressing again hides it (Ben, 12 Dec).
    assert.equal(await ada.page.textContent("#live-pen-chip button.live-pen-who"), "Sam");
    assert.equal(await ada.page.isVisible("#live-pen-chip .live-pen-email"), false);
    await ada.page.click("#live-pen-chip button.live-pen-who");
    await until(ada.page, () => document.querySelector("#live-pen-chip .live-pen-email")?.textContent === "sam@example.com", undefined, "Sam's email shown");
    assert.equal(await ada.page.isVisible("#live-pen-chip .live-pen-email"), true);
    assert.equal(await ada.page.isVisible("#live-pen-act"), true, "Hand over still there");
    if (shots) await ada.page.screenshot({ path: `${shots}/pen-asked-email-ada-1280.png` });
    await ada.page.click("#live-pen-chip button.live-pen-who");
    assert.equal(await ada.page.isVisible("#live-pen-chip .live-pen-email"), false);
    // The people row names Sam (his own name, not "Someone").
    assert.equal(await ada.page.evaluate(() => [...document.querySelectorAll("#live-people .live-faces > .live-avatar")].map((f) => f.textContent).join(",")), "AM,SH");
    if (shots) {
      await ada.page.screenshot({ path: `${shots}/pen-asked-ada-1280.png` });
      await sam.page.screenshot({ path: `${shots}/pen-waiting-sam-1280.png` });
    }
  });

  await check("Ada hands over: the pen flies to Sam in 200 ms on both screens; Sam has it, told so; his change reaches Ada", async () => {
    await watchFlight(ada.page);
    await watchFlight(sam.page);
    const t0 = Date.now();
    await ada.page.click("#live-pen-act");
    await rowIs(sam.page, ["AM", "SH"], "SH", "Sam has the pen");
    timings.handSam = Date.now() - t0;
    await rowIs(ada.page, ["AM", "SH"], "SH", "Ada sees it");
    timings.handAda = Date.now() - t0;
    for (const [who, page] of [["Ada", ada.page], ["Sam", sam.page]]) {
      const f = await flight(page);
      assert.equal(f.duration, 200, `${who}: a 200 ms flight`);
      assert.ok(f.landing, `${who}: Sam's own badge waits under it`);
    }
    await until(sam.page, () => !document.querySelector("#live-people .live-pen-fly"), undefined, "landed", 2000);
    await untilPen(sam.page, { chip: "note: You have the pen" }, "Sam told");
    await untilPen(ada.page, { button: "Take the pen back", chip: null }, "Ada can take it back; nothing said to her");
    await pinProperties(sam.page);
    await sam.page.fill("#width", "60");
    await untilVolume(sam.page, "36,000 mm³", "Sam's change");
    await untilVolume(ada.page, "36,000 mm³", "reaches Ada");
    await until(sam.page, () => document.getElementById("live-pen-chip").hidden, undefined, "the note goes by itself", 8000);
  });

  await check("Ada takes the pen back with one tap; Sam is told", async () => {
    await ada.page.click("#live-pen");
    await rowIs(ada.page, ["AM", "SH"], "AM", "Ada has it again");
    await untilPen(sam.page, { chip: "note: Ada took the pen back", button: "Ask Ada for the pen" }, "Sam told");
    if (shots) await sam.page.screenshot({ path: `${shots}/pen-taken-back-sam-1280.png` });
  });

  await check("Sam asks, Ada stays quiet a minute: Sam's chip offers Take the pen; one tap; Ada is told", async () => {
    await sam.page.click("#live-pen");
    await untilPen(sam.page, { chip: "waiting: Asked Ada for the pen [Stop asking]" }, "waiting");
    await untilPen(ada.page, { chip: "asked-me: Sam asks for the pen [Hand over]" }, "Ada asked");
    // A minute passes with no step from Ada (her heartbeats go on): the server's times and Sam's pen clock moved on.
    live.age(0, 60_000);
    await sam.page.evaluate(() => window.fissionLiveTest.skip(60_000));
    await untilPen(sam.page, { chip: "idle: Ada hasn't edited for a minute [Take the pen]", button: "Take the pen" }, "offered");
    if (shots) await sam.page.screenshot({ path: `${shots}/pen-idle-sam-1280.png` });
    await sam.page.click("#live-pen-act");
    await rowIs(sam.page, ["AM", "SH"], "SH", "Sam took it");
    await untilPen(ada.page, { chip: "note: Sam took the pen" }, "Ada told");
  });

  await check("Sam's tab goes: 15 s on, Ada's chip says his connection dropped and the pen is free; one tap and it's hers", async () => {
    const samPage = sam.page;
    await samPage.goto("about:blank");
    await until(ada.page, () => [...document.querySelectorAll("#live-people .live-faces > .live-avatar")].map((f) => f.textContent).join(",") === "AM", undefined, "Sam gone from Ada's row");
    await untilPen(ada.page, { button: "Take the pen back" }, "as if he were here, at first");
    live.age(0, 15_001, { unheard: true });
    await ada.page.evaluate(() => window.fissionLiveTest.skip(15_001));
    await untilPen(ada.page, { chip: "away: Sam's connection dropped [Take the pen]", button: "Take the pen" }, "offered as free");
    if (shots) await ada.page.screenshot({ path: `${shots}/pen-away-ada-1280.png` });
    await ada.page.click("#live-pen-act");
    await rowIs(ada.page, ["AM"], "AM", "Ada has it");
    await untilPen(ada.page, { button: null }, "nothing more to offer");
    await pinProperties(ada.page);
    await ada.page.fill("#height", "10");
    await untilVolume(ada.page, "18,000 mm³", "Ada can change the design again");
  });

  await check("375 px with touch, both themes: Kim asks; the pen button and the chip's button are 44 px, clear of the bars", async () => {
    for (const scheme of ["dark", "light"]) {
      const kim = await device(USERS.kim, "?live&test-hooks", { phone: true });
      kim.phone = true;
      try {
        await kim.page.emulateMedia({ colorScheme: scheme });
        await ready(kim);
        // Live starts once the kernel has said its release (LV1d2): a link opened in the same tab before that is missed.
        await until(kim.page, () => !!window.fissionLiveTest, undefined, "live started on Kim's page", 30000);
        await kim.page.goto(link.replace("?live#", "?live&test-hooks#"));
        await pressJoin(kim);
        await until(kim.page, () => document.getElementById("live-people")?.dataset.dot === "live", undefined, "Kim in", 30000).catch(async (e) => {
          throw new Error(`${e.message}: ${await kim.page.evaluate(() => JSON.stringify({ dot: document.getElementById("live-people")?.dataset.dot, hidden: document.getElementById("live-people")?.hidden, status: document.getElementById("live-status")?.textContent, notice: document.querySelector("#app-update")?.textContent, url: location.href }))}`);
        });
        await untilPen(kim.page, { button: "Ask Ada for the pen" }, "Kim's button");
        await kim.page.tap("#live-pen");
        await untilPen(kim.page, { chip: "waiting: Asked Ada for the pen [Stop asking]" }, "Kim waiting");
        const box = await kim.page.evaluate(() => {
          const r = (sel) => document.querySelector(sel)?.getBoundingClientRect();
          const c = r("#live-pen-chip"), b = r("#live-pen"), a = r("#live-pen-act");
          const clear = ["#toolbar", ".view-cube", "#panel-toggles", "#browser-toggle", "#properties-toggle", "#start-hint", "#timeline", ".view-controls", "#undo-redo", "#live-people", "#live-look"].map((s) => [s, r(s)]).filter(([, x]) => x && x.width > 0);
          const hits = clear.filter(([, x]) => !(c.right <= x.left || c.left >= x.right || c.bottom <= x.top || c.top >= x.bottom)).map(([s]) => s);
          return { chip: [c.left, c.top, c.right, c.bottom], button: b.height, act: a.height, hits, wide: document.documentElement.scrollWidth };
        });
        assert.ok(box.chip[0] >= 0 && box.chip[2] <= 375, `on screen: ${JSON.stringify(box)}`);
        assert.ok(box.button >= 44 && box.act >= 44, `44 px: ${JSON.stringify(box)}`);
        assert.deepEqual(box.hits, [], `clear of the bars and cube: ${JSON.stringify(box)}`);
        assert.ok(box.wide <= 375, "nothing scrolls sideways");
        await untilPen(ada.page, { chip: "asked-me: Kim asks for the pen [Hand over]" }, "Ada asked by Kim");
        if (shots) await kim.page.screenshot({ path: `${shots}/pen-waiting-375-${scheme}.png` });
        await kim.page.tap("#live-pen-act"); // Stop asking
        await untilPen(kim.page, { button: "Ask Ada for the pen", chip: null }, "Kim stopped asking");
        await untilPen(ada.page, { chip: null }, "Ada's chip gone");
      } finally {
        await kim.context.close();
      }
    }
  });

  // Ben's two-account check (12 Dec 2026): the same account in a second browser was the same person twice, both pages
  // sharing one pen. Now the newest page takes over; the first is told in plain words and is out of the session.
  await check("Sam opens the session in a second browser: that page takes over, the first closes with plain words", async () => {
    // (Sam's first page went away above: coming back, the tab rejoins its session by itself.)
    await sam.page.goto(URL_ + "?live&test-hooks");
    await rowIs(sam.page, ["AM", "SH"], "AM", "Sam back in, Ada has the pen");
    const sam2 = await device(USERS.sam, "?live&test-hooks");
    try {
      await ready(sam2);
      await sam2.page.locator("#start-hint").waitFor();
      await sam2.page.goto(link.replace("?live#", "?live&test-hooks#"));
      await pressJoin(sam2);
      await until(sam.page, () => /You opened this live session in another tab or browser, so it closed here\. Carry on there\./.test(document.querySelector('#app-update[data-kind="live"]')?.textContent ?? ""), undefined, "the first page told");
      assert.equal(await sam.page.evaluate(() => document.getElementById("live-people")?.hidden ?? true), true, "the first page's people row is gone");
      await untilVolume(sam2.page, await volume(ada.page), "the new page follows Ada's design");
      await rowIs(sam2.page, ["AM", "SH"], "AM", "the new page's row: Sam once, Ada has the pen");
      await rowIs(ada.page, ["AM", "SH"], "AM", "Ada still sees Sam once");
    } finally {
      await sam2.context.close();
    }
  });

  await check("no page errors and no fingerprint reports all along", async () => {
    assert.deepEqual(reports, []);
    assert.deepEqual(errors, []);
  });

  const cpu = cpus()[0]?.model ?? "unknown CPU";
  console.log(`  timings on ${cpu} (${cpus().length} threads), fake service on the same machine: ask seen by Ada ${timings.ask} ms after Sam's tap; hand-over seen by Sam ${timings.handSam} ms, by Ada ${timings.handAda} ms after Ada's tap`);
} finally {
  const vids = [ada?.video, sam?.video];
  await ada?.context.close();
  await sam?.context.close();
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
  if (shots && vids[0] && vids[1]) {
    const [a, b] = await Promise.all(vids.map((v) => v.path()));
    try {
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", a, "-i", b, "-filter_complex", "[0:v][1:v]hstack=inputs=2", `${shots}/live-pen.webm`]);
      console.log(`  clip: ${shots}/live-pen.webm`);
    } catch (e) {
      console.log(`  no clip: ${e.message.split("\n")[0]}`);
    }
  }
}
process.exit(failed ? 1 : 0);
