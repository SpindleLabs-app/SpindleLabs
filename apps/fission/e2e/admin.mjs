// Browser check of the owner's dashboard (?admin, src/admin.ts; Ben, 2026-12-12) in a real Chromium against a fake
// account service answered by Playwright the way supabase/migrations/20261212120000_admin_dashboard.sql does (the SQL
// itself, and that it refuses anyone but the owner, is checked on PostgreSQL by supabase/test/test_admin_dashboard.py).
// Oz is the owner, Ada is not.
//   - the owner signed in sees every card with the service's numbers, Refresh asks again, Back to the app closes it
//     and takes ?admin off the address; nothing about one person is on the page;
//   - Ada signed in, anyone signed out, and the owner on a service without the function (404) are sent to the plain
//     app with nothing shown (signed out, nothing is even asked);
//   - the service unreachable: said in words with Refresh, and the numbers come once it answers;
//   - at 375 px with taps every card fits with nothing sideways, the buttons are 44 px tall, and Back works.
// Run with `npm run e2e` (it builds its own copy with accounts pointed at the fake). SHOTS=dir saves screenshots.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, preview } from "vite";
import { chosen, launch } from "./browser.mjs";

const SERVICE = "https://test-accounts.supabase.co";
const KEY = "test-anon-key";
const OZ = { id: "7f3c2a10-0000-4000-8000-00000000000a", email: "oz@example.com", name: "Oz Owner" };
const ADA = { id: "7f3c2a10-0000-4000-8000-000000000001", email: "ada@example.com", name: "Ada Maker" };
const shots = process.env.SHOTS;
const root = fileURLToPath(new URL("..", import.meta.url));
const dist = mkdtempSync(join(tmpdir(), "admin-e2e-"));
const errors = [];
let failed = false;

async function check(name, fn) {
  if (!chosen(name)) return;
  try {
    await fn();
    console.log(`PASS ${name}`);
  } catch (e) {
    failed = true;
    console.log(`FAIL ${name}\n  ${(e.stack ?? String(e)).split("\n").join("\n  ")}`);
  }
}

Object.assign(process.env, { SPINDLE_ACCOUNTS: "1", SPINDLE_ACCOUNT_URL: SERVICE, SPINDLE_ACCOUNT_KEY: KEY });
await build({ root, logLevel: "error", build: { outDir: dist, emptyOutDir: true } });
for (const k of ["SPINDLE_ACCOUNTS", "SPINDLE_ACCOUNT_URL", "SPINDLE_ACCOUNT_KEY"]) delete process.env[k];
const server = await preview({ root, build: { outDir: dist }, preview: { port: 4994, strictPort: true }, logLevel: "error" });
const URL_ = "http://localhost:4994/";
const browser = await launch();

const iso = (d) => d.toISOString().slice(0, 10);
const DAY = 86400000;
/** admin_stats()'s answer for a service with `users` accounts (hand-picked numbers; days end today, Perth). */
function answer(total) {
  const today = new Date(Date.now() + 8 * 3600000);
  const monday = new Date(today.getTime() - ((today.getUTCDay() + 6) % 7) * DAY);
  return {
    at: new Date().toISOString(),
    users: {
      total, today: 2, week: 9, month: 15, active_1: 5, active_7: 12, active_30: 30, active_from: "sessions",
      days: Array.from({ length: 14 }, (_, i) => ({ day: iso(new Date(today.getTime() - (13 - i) * DAY)), count: [0, 1, 3, 0, 2, 5, 1, 0, 0, 4, 2, 1, 3, 2][i] })),
      weeks: Array.from({ length: 8 }, (_, i) => ({ week: iso(new Date(monday.getTime() - (7 - i) * 7 * DAY)), count: i + 2 })),
    },
    visits: { today: 31, week: 277, month: 1234, days: Array.from({ length: 14 }, (_, i) => ({ day: iso(new Date(Date.now() - (13 - i) * DAY)), count: 10 + i * 3 })) },
    now: { open: 7, live_sessions: 1, live_people: 3 },
    plans: { free: total - 6, supporter: 2, pro: 3, team: 1, ai: 2, cancelling: 1, past_due: 1, new_month: 4, cancelled_month: 1, counted_since: iso(today) },
    health: { database_bytes: 380 * 1024 * 1024, storage_bytes: 12 * 1024 * 1024, feedback_week: 6, reports_week: 8 },
  };
}

/** Sign-in as in e2e/preview-password.mjs, signing in as `user`; admin_stats answered as the migration does. */
function fakeService(user) {
  const svc = { user, calls: [], codes: new Map(), live: new Set(), tokens: new Map(), n: 0, missing: false, down: false, total: 42, owners: new Set([OZ.id]) };
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "apikey, authorization, content-type, prefer", "access-control-allow-methods": "POST, GET, PATCH, OPTIONS" };
  const json = (route, status, body) => route.fulfill({ status, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify(body) });
  svc.handle = async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (url.pathname === "/rest/v1/rpc/admin_stats" && svc.down) return route.abort("internetdisconnected");
    svc.calls.push(`${req.method()} ${url.pathname}`);
    if (url.pathname === "/auth/v1/authorize") {
      const back = new URL(url.searchParams.get("redirect_to"));
      const code = `code-${++svc.n}`;
      svc.codes.set(code, url.searchParams.get("code_challenge"));
      back.searchParams.set("code", code);
      return route.fulfill({ status: 302, headers: { location: back.href } });
    }
    if (req.headers().apikey !== KEY) return json(route, 401, { error: "no key" });
    const body = req.postDataJSON() ?? {};
    if (url.pathname.startsWith("/rest/v1/")) {
      const what = url.pathname.slice("/rest/v1/".length) + url.search;
      const auth = (req.headers().authorization ?? "").replace("Bearer ", "");
      const me = svc.tokens.get(auth) ?? null;
      if (me === null) return json(route, 401, { message: "JWT invalid" });
      if (what === "rpc/admin_stats") {
        if (svc.missing) return json(route, 404, { message: "Could not find the function public.admin_stats" });
        if (!svc.owners.has(me)) return json(route, 403, { code: "42501", message: "not allowed" });
        return json(route, 200, answer(svc.total));
      }
      if (what === "profiles?select=email_opt_in") return json(route, 200, [{ email_opt_in: false }]);
      if (what === "profiles?select=keep_designs") return json(route, 200, [{ keep_designs: false }]);
      return json(route, 404, {});
    }
    const issue = () => {
      const refresh = `refresh-${++svc.n}`;
      svc.live.add(refresh);
      svc.tokens.set(`access-${svc.n}`, svc.user.id);
      const u = svc.user;
      return json(route, 200, { access_token: `access-${svc.n}`, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: refresh, user: { id: u.id, email: u.email, user_metadata: { full_name: u.name } } });
    };
    if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "pkce") {
      const challenge = svc.codes.get(body.auth_code);
      svc.codes.delete(body.auth_code);
      const hashed = createHash("sha256").update(String(body.code_verifier)).digest("base64url");
      return challenge !== undefined && hashed === challenge ? issue() : json(route, 400, { error: "invalid_grant" });
    }
    if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "refresh_token") return svc.live.delete(body.refresh_token) ? issue() : json(route, 400, { error: "invalid_grant" });
    if (url.pathname === "/auth/v1/logout") return route.fulfill({ status: 204, headers: cors });
    return json(route, 404, {});
  };
  return svc;
}

const until = (page, fn, arg, what, timeout = 20000) => page.waitForFunction(fn, arg, { timeout }).catch(() => assert.fail(`${what}: timed out`));
const asked = (svc) => svc.calls.filter((c) => c.endsWith("/rpc/admin_stats")).length;

async function device(svc, width = 1280, phone = false) {
  const context = await browser.newContext({ viewport: { width, height: phone ? 852 : 800 }, hasTouch: phone, isMobile: phone, colorScheme: "dark" });
  await context.route(`${SERVICE}/**`, svc.handle);
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource|internetdisconnected|ERR_INTERNET_DISCONNECTED/.test(m.text()) && errors.push(m.text()));
  await page.goto(URL_);
  await page.waitForSelector("#account-open", { state: "attached" });
  return { page, context };
}

async function signIn(page, first, tap = false) {
  await until(page, () => !!document.getElementById("start-hint"), undefined, "the app started");
  if (tap) {
    await page.tap("#menu-toggle");
    await page.tap("#account-open");
    await page.tap("#account .account-google");
  } else {
    await page.click("#account-open");
    await page.click("#account .account-google");
  }
  await until(page, (n) => document.getElementById("account-open")?.textContent === n, first, "signed in");
  await page.waitForTimeout(300);
  if (await page.evaluate(() => document.getElementById("my-designs")?.open)) await page.click("#my-designs-close");
}

/** Opens ?admin in the signed-in page and waits until it is shown or the page has gone back to the plain app. */
async function openAdmin(page) {
  await page.goto(URL_ + "?admin");
  await page.waitForSelector("#account-open", { state: "attached" });
  await until(page, () => document.getElementById("admin")?.open === true || !location.search.includes("admin"), undefined, "shown or sent away");
  await page.waitForTimeout(500);
}

const cardText = (page, id) => page.textContent(`#${id}`);

try {
  await check("the owner sees every card with the service's numbers; Refresh asks again; Back closes and cleans the address", async () => {
    const svc = fakeService(OZ);
    const x = await device(svc);
    await signIn(x.page, "Oz");
    await openAdmin(x.page);
    assert.equal(await x.page.evaluate(() => document.getElementById("admin")?.open), true, "the dashboard is open");
    assert.equal(new URL(x.page.url()).search, "?admin", "the owner stays");
    const now = await cardText(x.page, "admin-now");
    assert.match(now, /7app open now/);
    assert.match(now, /1live sessions/);
    assert.match(now, /3people in them/);
    const users = await cardText(x.page, "admin-users");
    for (const re of [/42accounts/, /2new today/, /9new this week/, /15new this month/, /5active today/, /12active this week/, /30active this month/]) assert.match(users, re);
    assert.equal(await x.page.locator("#admin-users .admin-column").count(), 14 + 8, "14 day columns and 8 week columns");
    // The tallest day (5) fills the chart; a day of 0 is a hairline; the 3 is three fifths.
    const heights = await x.page.$$eval("#admin-users .admin-chart:first-of-type .admin-column-bar", (bars) => bars.map((b) => b.getBoundingClientRect().height));
    assert.ok(Math.abs(heights[5] - 96) <= 1, `the 5 is full height: ${heights[5]}`);
    assert.ok(Math.abs(heights[2] - 96 * 0.6) <= 1, `the 3 is 3/5: ${heights[2]}`);
    assert.ok(heights[0] >= 1 && heights[0] <= 1.5, `the 0 is a hairline: ${heights[0]}`);
    const subs = await cardText(x.page, "admin-subs");
    for (const re of [/3Pro/, /2Supporter/, /2AI allowance/, /1Team/, /4new this month/, /1cancelled this month/, /1ending at period end/, /1card being retried/]) assert.match(subs, re);
    // 3 × 9 + 40 = US$67 (the AI is inside Pro and Team); 2 × 5 = A$10 (worked by hand).
    assert.match(subs, /About US\$67 \+ A\$10 a month/);
    const health = await cardText(x.page, "admin-health");
    assert.match(health, /380 MB of 500 MB \(76%\)/);
    assert.match(health, /12\.0 MB of 1\.00 GB \(2%\)/);
    assert.match(health, /30 of 50,000 \(1%\)/);
    assert.match(health, /6feedback this week/);
    assert.match(health, /8latest reports/);
    assert.equal(await x.page.locator("#admin-health .admin-meter-warn").count(), 1, "the database at 76% is marked");
    assert.match(await cardText(x.page, "admin-visits"), /31app opened today/);
    assert.match(await x.page.textContent(".admin-when"), /^Updated \d{1,2}:\d{2}\s[ap]m, \d{1,2} [A-Z][a-z]{2} \(Perth\)$/);
    const all = await x.page.textContent("#admin");
    assert.ok(!/@|example\.com|Oz Owner/.test(all), "nothing about one person");
    if (shots) await x.page.screenshot({ path: `${shots}/admin-1280.png`, fullPage: true });
    // Refresh asks again and shows the new total.
    const before = asked(svc);
    svc.total = 43;
    await x.page.click("#admin-refresh");
    await until(x.page, () => /43accounts/.test(document.getElementById("admin-users")?.textContent ?? ""), undefined, "refreshed");
    assert.equal(asked(svc), before + 1);
    // Back to the app: closed, gone from the page, ?admin off the address, the app under it.
    await x.page.click("#admin-close");
    assert.equal(await x.page.evaluate(() => document.getElementById("admin")), null);
    assert.equal(new URL(x.page.url()).search, "");
    assert.ok(await x.page.isVisible("#start-hint"), "the app is there");
    // Escape closes it too.
    await openAdmin(x.page);
    await x.page.keyboard.press("Escape");
    assert.equal(await x.page.evaluate(() => document.getElementById("admin")), null);
    await x.context.close();
  });

  await check("someone signed in who isn't the owner is sent to the plain app with nothing shown", async () => {
    const svc = fakeService(ADA);
    const x = await device(svc);
    await signIn(x.page, "Ada");
    await openAdmin(x.page);
    assert.equal(new URL(x.page.url()).search, "", "?admin is gone");
    assert.equal(await x.page.evaluate(() => document.getElementById("admin")), null, "no dashboard");
    assert.equal(asked(svc), 1, "asked once and refused");
    await x.context.close();
  });

  await check("signed out, the page goes to the plain app and asks the service nothing", async () => {
    const svc = fakeService(OZ);
    const x = await device(svc);
    await openAdmin(x.page);
    assert.equal(new URL(x.page.url()).search, "");
    assert.equal(await x.page.evaluate(() => document.getElementById("admin")), null);
    assert.equal(asked(svc), 0);
    await x.context.close();
  });

  await check("the owner on a service without the function yet (404) is sent to the app too", async () => {
    const svc = fakeService(OZ);
    svc.missing = true;
    const x = await device(svc);
    await signIn(x.page, "Oz");
    await openAdmin(x.page);
    assert.equal(new URL(x.page.url()).search, "");
    assert.equal(await x.page.evaluate(() => document.getElementById("admin")), null);
    await x.context.close();
  });

  await check("the service unreachable: said in words, and Refresh shows the numbers once it answers", async () => {
    const svc = fakeService(OZ);
    const x = await device(svc);
    await signIn(x.page, "Oz");
    svc.down = true;
    await openAdmin(x.page);
    assert.equal(await x.page.evaluate(() => document.getElementById("admin")?.open), true);
    assert.match(await x.page.textContent(".admin-status"), /Couldn't reach the account service/);
    assert.equal(await x.page.locator(".admin-card").count(), 0, "no numbers");
    svc.down = false;
    await x.page.click("#admin-refresh");
    await until(x.page, () => document.querySelectorAll(".admin-card").length === 5, undefined, "numbers after Refresh");
    assert.equal(await x.page.isVisible(".admin-status"), false, "the words are gone");
    await x.context.close();
  });

  await check("at 375 px with taps every card fits, nothing scrolls sideways, buttons are 44 px, and Back works", async () => {
    const svc = fakeService(OZ);
    const x = await device(svc, 375, true);
    await signIn(x.page, "Oz", true);
    await openAdmin(x.page);
    assert.equal(await x.page.evaluate(() => document.getElementById("admin")?.open), true);
    const fit = await x.page.evaluate(() => {
      const body = document.querySelector(".admin-body");
      const cards = [...document.querySelectorAll(".admin-card")].map((c) => c.getBoundingClientRect());
      const dialog = document.getElementById("admin").getBoundingClientRect();
      return { sideways: body.scrollWidth - body.clientWidth, cards: cards.map((r) => [r.left, r.right]), width: dialog.width, buttons: [...document.querySelectorAll(".admin-button")].map((b) => b.getBoundingClientRect().height) };
    });
    assert.equal(fit.sideways, 0, "nothing sideways");
    assert.equal(fit.width, 375);
    for (const [l, r] of fit.cards) assert.ok(l >= 0 && r <= 375, `a card within the screen: ${l}-${r}`);
    for (const h of fit.buttons) assert.ok(h >= 44, `button ${h} px`);
    if (shots) await x.page.screenshot({ path: `${shots}/admin-375.png`, fullPage: false });
    if (shots) {
      await x.page.evaluate(() => document.querySelector(".admin-body").scrollTo(0, 99999));
      await x.page.screenshot({ path: `${shots}/admin-375-end.png` });
    }
    await x.page.tap("#admin-close");
    assert.equal(await x.page.evaluate(() => document.getElementById("admin")), null);
    assert.ok(await x.page.isVisible("#start-hint"), "the app is there");
    await x.context.close();
  });
} finally {
  await browser.close();
  await server.close();
}
if (errors.length) {
  failed = true;
  console.log(`FAIL page errors:\n  ${errors.join("\n  ")}`);
}
if (failed) process.exit(1);
