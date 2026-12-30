// Browser check of live design's design itself (LV1d2), in real Chromium: two people, each their own browser context
// and account, against the fake live server (e2e/live-fake.ts: the SQL functions' answers, steps and copies included,
// and Realtime's wire protocol through the page's real @supabase/realtime-js).
//   - Ada makes a box and starts a session; Sam joins from the link and sees the box, built on his own kernel, with the
//     same fingerprint (SHA-256 of the drawn meshes) as Ada's;
//   - Ada's steps land in place on Sam's page: his camera, his selection and his pinned Properties stay as they were;
//     the volume and the size box follow; the step is named "Ada Maker: Change width" in his history;
//   - a server with no room: Ada is told after 10 s that her changes are waiting, and they arrive once there is room;
//   - Ada's Undo reaches Sam;
//   - Sam can't change the design without the pen: his change is put back at once and he is told why, for a moment;
//   - the pen passes to Sam (the server moves it, as LV2a's hand-over will): his change reaches Ada, Ada's camera stays;
//   - opening another design during the session asks first: Stay keeps everything; Leave and open leaves and opens it,
//     the people row goes, and the shared design was kept in Sam's browser;
//   - no fingerprint report is sent all along (the two computers drew the same thing).
// Timings (step seen by the viewer, built, join) are printed with the machine's CPU. Run with `npm run e2e` (it builds its
// own copy with accounts pointed at the fake). SHOTS=dir saves screenshots and a side-by-side clip (live-design.webm).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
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
  lee: { id: "7f3c2a10-0000-4000-8000-000000000004", name: "Lee", email: "lee@example.com" },
  mo: { id: "7f3c2a10-0000-4000-8000-000000000005", name: "Mo", email: "mo@example.com" },
};
const PORT = 4937;
const URL_ = `http://localhost:${PORT}/`;
const shots = process.env.SHOTS;
const root = fileURLToPath(new URL("..", import.meta.url));
const dist = mkdtempSync(join(tmpdir(), "live-design-e2e-"));
const videos = shots ? mkdtempSync(join(tmpdir(), "live-design-video-")) : null;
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

/** A link asks "Join or Not now" before joining (security hunt 2026-12-11 C1): Join. */
async function pressJoin(x) {
  await until(x.page, () => document.querySelector('#app-update[data-kind="live-invite"]') !== null, undefined, "asked to join");
  await (x.phone ? x.page.tap("#app-update-reload") : x.page.click("#app-update-reload"));
}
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
      if (fn?.[1] === "live_since" && live.sinceDelayMs > 0) await new Promise((r) => setTimeout(r, live.sinceDelayMs));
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
  // SLOW_PHONE=8: the phone's CPU slowed 8 times (as a busy CI runner), which brought back the Kim flake before ready() waited for live.
  if (process.env.SLOW_PHONE && phone) { const cdp = await context.newCDPSession(page); await cdp.send("Emulation.setCPUThrottlingRate", { rate: Number(process.env.SLOW_PHONE) }); }
  page.on("pageerror", (e) => errors.push(`${user.name}: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(`${user.name}: ${m.text()}`));
  await page.goto(URL_ + address);
  await page.waitForSelector("#account-open", { state: "attached" });
  return { page, context, svc, user, video: page.video() };
}
/** Everything this browser stores (IndexedDB "fission", store "kv") under keys that name `id`. */
const storedUnder = (page, id) =>
  page.evaluate(async (id) => {
    const db = await new Promise((ok, no) => {
      const r = indexedDB.open("fission");
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
    const out = {};
    await new Promise((ok, no) => {
      const c = db.transaction("kv").objectStore("kv").openCursor();
      c.onsuccess = () => {
        const cur = c.result;
        if (!cur) return ok();
        if (String(cur.key).includes(id)) out[String(cur.key)] = cur.value;
        cur.continue();
      };
      c.onerror = () => no(c.error);
    });
    db.close();
    return out;
  }, id);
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
  // Live starts only once the kernel has said its release (LV1d2), and a link opened in this tab before then is missed
  // (handover LV2b item 3, to be fixed with SL #996's Join ask). On a slow runner the kernel took longer than the steps
  // before the link (merge queue run 48770907484: "Kim sees the session's box: timed out"): wait for live's row first.
  await until(x.page, () => document.getElementById("live-people") !== null, undefined, "live started", 60000);
}
/**
 * LV2c: signed in, then the join link opened in this tab (only the fragment changes) while live still waits for the
 * kernel's release, which is held back until the link is in. The link must still be asked about, never joined by itself.
 */
/**
 * The notice on screen against the bottom bar (Ben's rule, LV2d: the notice used to sit over the view's controls):
 * which bar parts it overlaps (none), and whether it is all on screen.
 */
async function noticeClear(page, what) {
  const seen = await page.evaluate(() => {
    const n = document.getElementById("app-update").getBoundingClientRect();
    const bars = [...document.querySelectorAll("#timeline, .view-controls, #undo-redo")].map((e) => [e.id || e.className, e.getBoundingClientRect()]).filter(([, b]) => b.width > 0 && b.height > 0);
    const hits = bars.filter(([, b]) => n.left < b.right && b.left < n.right && n.top < b.bottom && b.top < n.bottom).map(([s, b]) => `${s} ${Math.round(b.top)}-${Math.round(b.bottom)}`);
    return { notice: [n.left, n.top, n.right, n.bottom].map(Math.round), bars: bars.length, hits, w: innerWidth, h: innerHeight };
  });
  assert.ok(seen.bars >= 2, `${what}: the bottom bar is on screen to keep clear of: ${JSON.stringify(seen)}`);
  assert.deepEqual(seen.hits, [], `${what}: the notice covers none of the bottom bar: ${JSON.stringify(seen)}`);
  const [l, t, r, b] = seen.notice;
  assert.ok(l >= 0 && t >= 0 && r <= seen.w && b <= seen.h, `${what}: all on screen: ${JSON.stringify(seen)}`);
}

async function linkBeforeLive(x, link) {
  await signIn(x);
  let release = () => {};
  const held = new Promise((r) => (release = r));
  const wasm = /\.wasm(\?|$)/;
  const hold = async (route) => (await held, route.continue());
  await x.context.route(wasm, hold);
  try {
    await x.page.goto(URL_ + "?live&test-hooks");
    await until(x.page, (n) => document.getElementById("account-open")?.textContent === n && !!window.fissionTest, first(x.user), "signed in, with hooks");
    await x.page.goto(link.replace("?live#", "?live&test-hooks#"));
    assert.equal(await x.page.evaluate(() => document.getElementById("live-people")), null, "the link came before live started");
    assert.equal(await x.page.evaluate(() => location.hash.includes("live=")), false, "the token left the address at once");
  } finally {
    release();
    await x.context.unroute(wasm, hold);
  }
  await until(x.page, () => document.getElementById("live-people") !== null, undefined, "live started", 60000);
  await x.page.waitForTimeout(500);
  assert.equal(await x.page.evaluate(() => document.getElementById("live-people")?.hidden !== false), true, "not in the session before Join is pressed");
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

let ada = null;
let sam = null;
try {
  ada = await device(USERS.ada, "?live&test-hooks");
  await ready(ada);
  await startWithBox(ada.page);
  let link = "";

  await check("Ada starts a session on her box; Sam joins from the link and sees the same box, drawn the same", async () => {
    await ada.page.click("#file-menu");
    await ada.page.click("#file-live");
    await ada.page.click("#live-start");
    await until(ada.page, () => /^http/.test(document.getElementById("live-link")?.value ?? ""), undefined, "link shown");
    link = await ada.page.inputValue("#live-link");
    await ada.page.click("#live-close");
    // The copy reaches the server before anyone joins (seq 0, the whole design).
    const t = Date.now();
    while (live.sessions[0]?.copy === null && Date.now() - t < 10000) await new Promise((r) => setTimeout(r, 50));
    assert.ok(live.sessions[0].copy, "Ada's design was sent as the session's first copy");
    sam = await device(USERS.sam, "?live&test-hooks");
    await ready(sam);
    await sam.page.locator("#start-hint").waitFor();
    // The link opened in Sam's tab, signed in: asked first, he joins on Join.
    await sam.page.goto(link.replace("?live#", "?live&test-hooks#"));
    const t0 = Date.now();
    await pressJoin(sam);
    await untilVolume(sam.page, "24,000 mm³", "Sam sees Ada's box");
    await built(sam.page);
    timings.join = Date.now() - t0;
    await rowIs(sam.page, ["AM", "SH"], "AM", "Sam's row: Ada has the pen");
    await built(ada.page);
    assert.equal(await text(sam.page), await text(ada.page), "the same design text");
    const [fa, fs] = [await fingerprint(ada.page), await fingerprint(sam.page)];
    assert.match(fa, /^[0-9a-f]{64}$/);
    assert.equal(fs, fa, "the same drawn meshes");
    if (shots) await sam.page.screenshot({ path: `${shots}/live-design-joined-sam-1280.png` });
  });

  await check("Ada's step lands in place on Sam's page: his camera, selection and Properties stay; named after Ada", async () => {
    await pinProperties(sam.page);
    // Sam looks from his own angle and picks something on the box.
    const pose = await sam.page.evaluate(() => window.fissionTest.camera());
    const turned = JSON.parse(JSON.stringify(pose));
    for (const k of Object.keys(turned)) if (Array.isArray(turned[k]) && turned[k].length === 3 && k !== "up") turned[k] = turned[k].map((v, i) => (i === 0 ? v + 15 : v));
    await sam.page.evaluate((p) => window.fissionTest.restoreCamera(p), turned);
    const box = await sam.page.locator("#viewport").boundingBox();
    await sam.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await until(sam.page, () => (document.body.dataset.selection ?? "") !== "", undefined, "Sam picked a face");
    const [cam, sel] = [await camera(sam.page), await selection(sam.page)];
    // Ada makes the box 50 wide: 50 · 30 · 20 = 30,000 mm³.
    const t0 = Date.now();
    await ada.page.fill("#width", "50");
    await untilVolume(ada.page, "30,000 mm³", "Ada's own box");
    await untilVolume(sam.page, "30,000 mm³", "Sam sees the step");
    timings.seen = Date.now() - t0;
    await built(sam.page);
    timings.built = Date.now() - t0;
    assert.equal(await sam.page.inputValue("#width"), "50", "Sam's size box follows");
    assert.equal(await camera(sam.page), cam, "Sam's camera never moved");
    assert.equal(await selection(sam.page), sel, "Sam's selection kept");
    assert.equal(await sam.page.evaluate(() => document.querySelector("#properties")?.hasAttribute("data-folded")), false, "Sam's Properties still open");
    assert.equal(await sam.page.evaluate(() => document.getElementById("undo").title), "Nothing to undo", "the session's steps can't be undone on Sam's page");
    assert.ok((await steps(sam.page)).some((n) => n.includes("Ada Maker: Change width")), `Sam's history: ${JSON.stringify(await steps(sam.page))}`);
    assert.equal(await text(sam.page), await text(ada.page));
    assert.equal(await fingerprint(sam.page), await fingerprint(ada.page));
    if (shots) await sam.page.screenshot({ path: `${shots}/live-design-step-sam-1280.png` });
  });

  await check("no room on the server: after 10 s Ada is told her changes are waiting, and they arrive once there is room", async () => {
    live.full = true;
    try {
      await ada.page.waitForTimeout(1100); // one size typed twice within a second is one undo step (core history.ts MERGE_MS)
      await ada.page.fill("#width", "60"); // 60 · 30 · 20 = 36,000 mm³
      await untilVolume(ada.page, "36,000 mm³", "Ada's own box");
      const waiting = () => ada.page.evaluate(() => { const n = document.getElementById("app-update"); return n && !n.hidden && n.dataset.kind === "live-waiting" ? n.textContent : null; });
      await ada.page.waitForTimeout(5000);
      assert.equal(await waiting(), null, "a short wait says nothing");
      await until(ada.page, () => { const n = document.getElementById("app-update"); return n && !n.hidden && n.dataset.kind === "live-waiting"; }, undefined, "Ada is told");
      assert.match(await waiting(), /can't see your latest changes yet/);
      await noticeClear(ada.page, "changes waiting");
      if (shots) await ada.page.screenshot({ path: `${shots}/live-design-waiting-ada-1280.png` });
      assert.equal(await volume(sam.page), "30,000 mm³", "nothing reached Sam");
    } finally {
      live.full = false;
    }
    await untilVolume(sam.page, "36,000 mm³", "Sam gets the waiting change");
    await until(ada.page, () => { const n = document.getElementById("app-update"); return !n || n.hidden || n.dataset.kind !== "live-waiting"; }, undefined, "the words go");
    await ada.page.click("#undo");
    await untilVolume(sam.page, "30,000 mm³", "and back");
  });

  await check("Ada's Undo reaches Sam", async () => {
    await ada.page.click("#undo");
    await untilVolume(ada.page, "24,000 mm³", "Ada's undo");
    await untilVolume(sam.page, "24,000 mm³", "Sam sees the undo");
    await built(sam.page);
    assert.equal(await text(sam.page), await text(ada.page));
  });

  await check("a step lost on its way to Sam and a slow line: his dot turns amber with Catching up…, then green with the same design (LV2e)", async () => {
    // The fake loses Ada's next step on its way to Sam, and live_since takes 1.5 s, so Sam's catch-up lasts well past
    // CATCH_UP_SHOWN_MS (600 ms): the dot turns amber. Before LV2e nothing checked the amber dot from a real catch-up.
    await pinProperties(ada.page);
    live.loseNextStepFor = USERS.sam.id;
    live.sinceDelayMs = 1500;
    try {
      await ada.page.fill("#width", "45"); // lost on its way to Sam: 45 · 30 · 20 = 27,000 mm³
      await untilVolume(ada.page, "27,000 mm³", "Ada's first step");
      const t = Date.now(); // the step reaches the server (and is lost on its way to Sam) before the next one is made
      while (live.loseNextStepFor !== null && Date.now() - t < 10000) await new Promise((r) => setTimeout(r, 50));
      assert.equal(live.loseNextStepFor, null, "the step was sent, and lost on its way to Sam");
      assert.equal(await volume(sam.page), "24,000 mm³", "Sam never got it");
      await ada.page.fill("#width", "50"); // reaches Sam out of turn: 50 · 30 · 20 = 30,000 mm³
      await untilVolume(ada.page, "30,000 mm³", "Ada's second step");
      await until(sam.page, () => {
        const row = document.getElementById("live-people");
        const words = document.getElementById("live-dot-words");
        return row?.dataset.dot === "catching-up" && words?.textContent === "Catching up…" && words.getBoundingClientRect().width > 0;
      }, undefined, "Sam's dot amber, saying Catching up…");
      if (shots) await sam.page.screenshot({ path: `${shots}/live-design-catching-up-sam-1280.png` });
      await untilVolume(sam.page, "30,000 mm³", "Sam caught up");
      await until(sam.page, () => document.getElementById("live-people")?.dataset.dot === "live", undefined, "Sam's dot green again");
      await built(sam.page);
      assert.equal(await text(sam.page), await text(ada.page));
      assert.equal(await fingerprint(sam.page), await fingerprint(ada.page));
    } finally {
      live.loseNextStepFor = null;
      live.sinceDelayMs = 0;
    }
    await ada.page.fill("#width", "40"); // back to the box the next checks expect
    await untilVolume(sam.page, "24,000 mm³", "Sam has the box back");
    await built(sam.page);
  });

  await check("Sam can't change the design without the pen: put back at once, and told why", async () => {
    const before = await text(sam.page);
    await sam.page.fill("#width", "60");
    await until(sam.page, () => /Only the person with the pen/.test(document.querySelector('#app-update[data-kind="live-pen"]')?.textContent ?? ""), undefined, "the hint");
    await untilVolume(sam.page, "24,000 mm³", "put back");
    await built(sam.page);
    assert.equal(await text(sam.page), before, "Sam's design is the session's again");
    assert.equal(await volume(ada.page), "24,000 mm³", "nothing reached Ada");
    if (shots) await sam.page.screenshot({ path: `${shots}/live-design-taken-back-1280.png` });
    // The hint goes by itself.
    await until(sam.page, () => !document.querySelector('#app-update[data-kind="live-pen"]'), undefined, "the hint gone", 8000);
  });

  await check("the pen passes to Sam: his change reaches Ada, whose camera stays", async () => {
    const s = live.sessions[0];
    const samMember = s.members.find((m) => m.user === USERS.sam.id).id;
    live.rpc({ id: USERS.ada.id, name: USERS.ada.name }, "live_pen", { p_session: s.id, p_action: "give", p_to: samMember });
    await rowIs(sam.page, ["AM", "SH"], "SH", "Sam has the pen");
    await rowIs(ada.page, ["AM", "SH"], "SH", "Ada sees it");
    const cam = await camera(ada.page);
    await sam.page.fill("#height", "10");
    await untilVolume(sam.page, "12,000 mm³", "Sam's box (40 · 30 · 10)");
    await untilVolume(ada.page, "12,000 mm³", "Ada sees Sam's step");
    await built(ada.page);
    assert.equal(await camera(ada.page), cam, "Ada's camera never moved");
    assert.equal(await text(ada.page), await text(sam.page));
    assert.equal(await fingerprint(ada.page), await fingerprint(sam.page));
    if (shots) {
      await ada.page.screenshot({ path: `${shots}/live-design-pen-ada-1280.png` });
      await sam.page.screenshot({ path: `${shots}/live-design-pen-sam-1280.png` });
    }
    // The pen back to Ada for what follows.
    const adaMember = s.owner;
    live.rpc({ id: USERS.sam.id, name: USERS.sam.name }, "live_pen", { p_session: s.id, p_action: "give", p_to: adaMember });
    await rowIs(sam.page, ["AM", "SH"], "AM", "the pen back with Ada");
  });

  await check("opening another design during the session asks first: Stay keeps everything, Leave and open leaves", async () => {
    const other = join(mkdtempSync(join(tmpdir(), "live-design-file-")), "Other.spindle");
    writeFileSync(other, await ada.page.evaluate(() => {
      const p = JSON.parse(window.fissionTest.projectText());
      p.name = "Other";
      return JSON.stringify(p);
    }));
    const shared = await text(sam.page);
    await sam.page.setInputFiles("#open-file", other);
    await until(sam.page, () => document.querySelector('#app-update[data-kind="live-leave"]') !== null, undefined, "the question");
    assert.match(await sam.page.textContent("#app-update"), /You're in a live session\. Leave it to open another design\?/);
    assert.equal(await sam.page.textContent("#app-update-reload"), "Leave and open");
    if (shots) await sam.page.screenshot({ path: `${shots}/live-design-leave-ask-1280.png` });
    await sam.page.click("#app-update-other"); // Stay
    await until(sam.page, () => !document.querySelector('#app-update[data-kind="live-leave"]'), undefined, "question gone");
    await sam.page.waitForTimeout(500);
    assert.equal(await text(sam.page), shared, "nothing opened");
    await rowIs(sam.page, ["AM", "SH"], "AM", "still in");
    // Again, and leave.
    await sam.page.setInputFiles("#open-file", other);
    await until(sam.page, () => document.querySelector('#app-update[data-kind="live-leave"]') !== null, undefined, "the question again");
    await sam.page.click("#app-update-reload");
    await until(sam.page, () => document.getElementById("live-people")?.hidden !== false, undefined, "Sam's row gone");
    await until(sam.page, () => JSON.parse(window.fissionTest.projectText()).name === "Other", undefined, "the other design opened");
    await until(ada.page, () => [...document.querySelectorAll("#live-people .live-faces > .live-avatar")].map((f) => f.textContent).join(",") === "AM", undefined, "Ada sees Sam go");
    // The shared design stayed in Sam's browser, under Projects.
    await sam.page.click("#file-menu");
    await sam.page.click("#file-projects");
    await until(sam.page, (n) => (document.getElementById("projects")?.textContent ?? "").includes(n), "Untitled", "the shared design kept");
  });

  await check("375 px, light, with touch: Kim joins and sees the box; the Join and leave questions fit above the bottom bar, with 44 px buttons", async () => {
    const kim = await device(USERS.kim, "?live&test-hooks", { phone: true });
    kim.phone = true;
    try {
      await linkBeforeLive(kim, link);
      await noticeClear(kim.page, "Kim's Join notice at 375 px");
      if (shots) await kim.page.screenshot({ path: `${shots}/live-design-early-link-ask-375.png` });
      await pressJoin(kim);
      await untilVolume(kim.page, "12,000 mm³", "Kim sees the session's box");
      await built(kim.page);
      assert.equal(await fingerprint(kim.page), await fingerprint(ada.page));
      const other = join(mkdtempSync(join(tmpdir(), "live-design-file-")), "Other.spindle");
      writeFileSync(other, await text(ada.page));
      await kim.page.setInputFiles("#open-file", other);
      await until(kim.page, () => document.querySelector('#app-update[data-kind="live-leave"]') !== null, undefined, "the question");
      const box = await kim.page.evaluate(() => {
        const r = (sel) => document.querySelector(sel).getBoundingClientRect();
        const n = r("#app-update"), y = r("#app-update-reload"), o = r("#app-update-other");
        return { left: n.left, right: n.right, top: n.top, bottom: n.bottom, yes: y.height, no: o.height, wide: document.documentElement.scrollWidth };
      });
      assert.ok(box.left >= 0 && box.right <= 375 && box.top >= 0 && box.bottom <= 740, `on screen: ${JSON.stringify(box)}`);
      assert.ok(box.yes >= 44 && box.no >= 44, `44 px buttons: ${JSON.stringify(box)}`);
      assert.ok(box.wide <= 375, "nothing scrolls sideways");
      await noticeClear(kim.page, "Kim's leave question at 375 px");
      if (shots) await kim.page.screenshot({ path: `${shots}/live-design-leave-ask-375-light.png` });
      await kim.page.tap("#app-update-other"); // Stay
      await until(kim.page, () => !document.querySelector('#app-update[data-kind="live-leave"]'), undefined, "question gone");
      assert.equal(await volume(kim.page), "12,000 mm³");
    } finally {
      await kim.context.close();
    }
  });

  await check("1280 px: a link opened in the same tab before live started is asked about above the bottom bar, and Join joins (LV2c)", async () => {
    const lee = await device(USERS.lee, "?live&test-hooks");
    try {
      await linkBeforeLive(lee, link);
      await noticeClear(lee.page, "Lee's Join notice at 1280 px");
      if (shots) await lee.page.screenshot({ path: `${shots}/live-design-early-link-ask-1280.png` });
      await pressJoin(lee);
      await untilVolume(lee.page, "12,000 mm³", "Lee sees the session's box");
      await built(lee.page);
      assert.equal(await fingerprint(lee.page), await fingerprint(ada.page));
    } finally {
      await lee.context.close();
    }
  });

  await check("Ada inserts the robot arm (a big change, ~600 KB): it reaches Lee as a big change, drawn the same (live, 12 Dec)", async () => {
    // Ben's test, 12 Dec: the robot arm never reached the other person. Its chunks, cut at 192 KB of text, came to
    // ~220 KB as messages (quotes are written \\" inside them), over the 200 KB limit, and sending stopped unsaid.
    const lee = await device(USERS.lee, "?live&test-hooks");
    try {
      await linkBeforeLive(lee, link);
      await pressJoin(lee);
      await untilVolume(lee.page, "12,000 mm³", "Lee sees the session's box");
      await built(lee.page);
      const s = live.sessions[0];
      const before = live.lastSeq(0);
      const items = (page) => page.evaluate(() => document.querySelectorAll("#timeline li[data-item]").length);
      await ada.page.click("#insert");
      await ada.page.click("#insert-example-robot-arm");
      await until(ada.page, () => document.querySelectorAll("#timeline li[data-item]").length > 200, undefined, "Ada's arm inserted", 60000);
      await built(ada.page);
      await until(lee.page, () => document.querySelectorAll("#timeline li[data-item]").length > 200, undefined, "Lee sees the arm", 90000);
      await built(lee.page);
      assert.equal(await items(lee.page), await items(ada.page), "the same timeline");
      assert.equal(await text(lee.page), await text(ada.page));
      assert.equal(await fingerprint(lee.page), await fingerprint(ada.page));
      // Kept as one big change: several chunks under the next number (the fake keeps rows as the SQL's live_steps).
      const kept = s.rows.filter((r) => r.seq > before);
      assert.ok(kept.length > 1 && kept.every((r) => r.of === kept.length && JSON.parse(r.message).type === "chunk"), `a big change in chunks (${kept.length} kept)`);
      assert.equal(await ada.page.evaluate(() => document.querySelector('#app-update[data-kind="live"]')?.textContent ?? ""), "", "nothing refused");
      if (shots) {
        await ada.page.screenshot({ path: `${shots}/live-design-robot-arm-ada-1280.png` });
        await lee.page.screenshot({ path: `${shots}/live-design-robot-arm-lee-1280.png` });
      }
    } finally {
      await lee.context.close();
    }
  });

  await check("Mo's own design that holds the very same text stays his: joining opens the session in a copy of its own (LV7 C2)", async () => {
    // Before LV7, joining took up Mo's own stored project when it held exactly the session's text (as File > Open does),
    // and every step Ada made after was autosaved over it.
    const mo = await device(USERS.mo, "?live&test-hooks");
    try {
      await ready(mo);
      await mo.page.locator("#start-hint").waitFor();
      // The session's last copy (the whole design a joiner opens; later steps are put in place after it).
      const copy = live.sessions[0].copy;
      const shared = copy.parts.map((m) => JSON.parse(m).text).join("");
      assert.equal(createHash("sha256").update(shared).digest("hex"), copy.hash, "the copy's text, whole");
      // A file with no name of its own: the project keeps the name inside it, so Mo stores exactly the session's text.
      await mo.page.setInputFiles("#open-file", { name: ".spindle", mimeType: "application/json", buffer: Buffer.from(shared) });
      await until(mo.page, (t) => window.fissionTest.projectText() === t, shared, "Mo's own copy open", 60000);
      await built(mo.page);
      const own = await mo.page.evaluate(() => document.body.dataset.projectId);
      assert.ok(own, "Mo's own project has an id");
      await mo.page.waitForTimeout(1500); // its first save lands
      const ownBefore = await storedUnder(mo.page, own);
      assert.ok(Object.keys(ownBefore).length > 0, "Mo's own project is stored");
      await mo.page.goto(link.replace("?live#", "?live&test-hooks#"));
      await pressJoin(mo);
      await until(mo.page, (t) => window.fissionTest.projectText() === t, await text(ada.page), "Mo follows the session", 90000);
      await built(mo.page);
      // Kept once it has shown: then under an id of its own.
      await until(mo.page, (id) => !!document.body.dataset.projectId && document.body.dataset.projectId !== id, own, "the session's design kept in a copy of its own");
      // Ada takes the arm back out (Undo): Mo follows; his own project is just as it was.
      await ada.page.click("#undo");
      await until(ada.page, () => document.querySelectorAll("#timeline li[data-item]").length < 200, undefined, "Ada's arm gone", 60000);
      await built(ada.page);
      await until(mo.page, (t) => window.fissionTest.projectText() === t, await text(ada.page), "Mo follows Ada's Undo", 90000);
      await built(mo.page);
      await mo.page.waitForTimeout(1500); // any save would have landed
      assert.deepEqual(await storedUnder(mo.page, own), ownBefore, "Mo's own project never changed");
    } finally {
      await mo.context.close();
    }
  });

  await check("no fingerprint report was sent: both computers drew the same", async () => {
    assert.deepEqual(reports, []);
    assert.deepEqual(errors, []);
  });

  const cpu = cpus()[0]?.model ?? "unknown CPU";
  console.log(`  timings on ${cpu} (${cpus().length} threads), fake service on the same machine: join ${timings.join} ms after the sign-in tap; step seen ${timings.seen} ms, built ${timings.built} ms after Ada's change`);
} finally {
  const vids = [ada?.video, sam?.video];
  await ada?.context.close();
  await sam?.context.close();
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
  if (shots && vids[0] && vids[1]) {
    const [a, b] = await Promise.all(vids.map((v) => v.path()));
    try {
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", a, "-i", b, "-filter_complex", "[0:v][1:v]hstack=inputs=2", `${shots}/live-design.webm`]);
      console.log(`  clip: ${shots}/live-design.webm`);
    } catch (e) {
      console.log(`  no clip: ${e.message.split("\n")[0]}`);
    }
  }
}
process.exit(failed ? 1 : 0);
