// Browser check of the preview password (Ben, 2026-12-02: friends who know it get into ?all), in a real Chromium
// against a fake account service answered by Playwright the way supabase/migrations/20261202120000_preview_password.sql
// does (the SQL itself is checked on PostgreSQL by supabase/test/test_preview_password.py). Oz is the owner, Ada a
// friend.
//   - without ?all nothing about the password is asked or shown;
//   - the owner's first visit with ?all asks them to choose it: a short one and two that differ are said without
//     asking the service, then it is saved; their account dialog then has Preview password, whose dialog turns it off
//     and takes everyone it let in off again;
//   - a friend signed out sends nothing to the service, and the account dialog says to sign in first; signed in they are asked: a wrong password is said, the
//     right one lets them in, and a reload asks nothing more; five wrong tries say to wait an hour;
//   - Not now stops asking for the tab;
//   - a service without the functions (migration not applied: a 404) shows nothing and breaks nothing;
//   - at 375 px with taps the question fits, its buttons are 44 px tall and nothing scrolls sideways.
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
const PASSWORD = "printer-goblin-42";
const shots = process.env.SHOTS;
const root = fileURLToPath(new URL("..", import.meta.url));
const dist = mkdtempSync(join(tmpdir(), "preview-password-e2e-"));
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
const server = await preview({ root, build: { outDir: dist }, preview: { port: 4998, strictPort: true }, logLevel: "error" });
const URL_ = "http://localhost:4998/";
const browser = await launch();

/**
 * Sign-in as in e2e/friends.mjs, signing in as `svc.user`; the preview functions answered as the migration does (the
 * fake keeps the password itself: the real one keeps only its bcrypt hash).
 */
function fakeService(user) {
  const svc = { user, calls: [], codes: new Map(), live: new Set(), tokens: new Map(), n: 0, missing: false, owners: new Set([OZ.id]), testers: new Map(), password: null, wrong: new Map() };
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "apikey, authorization, content-type, prefer", "access-control-allow-methods": "POST, GET, PATCH, OPTIONS" };
  const json = (route, status, body) => route.fulfill({ status, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify(body) });
  const preview = (me, what, body) => {
    const owner = me !== null && svc.owners.has(me);
    if (what === "rpc/preview_access") {
      if (me === null) return "signed-out";
      if (owner) return svc.password === null ? "set-password" : "owner";
      if (svc.testers.has(me)) return "in";
      return svc.password === null ? "not-open" : "password";
    }
    if (me === null) return undefined;
    if (what === "rpc/set_preview_password") {
      if (!owner) return "not-owner";
      const p = body.p_password;
      if (p === null) return (svc.password = null), "off";
      if ([...p].length < 10) return "short";
      if ([...p].length > 64 || Buffer.byteLength(p) > 72) return "long";
      svc.password = p;
      svc.wrong.clear();
      svc.testers.set(me, false);
      return "saved";
    }
    if (what === "rpc/enter_preview_password") {
      if (owner || svc.testers.has(me)) return "already";
      if (svc.password === null) return "not-open";
      if ((svc.wrong.get(me) ?? 0) >= 5) return "wait";
      if (body.p_password === svc.password) return svc.testers.set(me, true), "in";
      svc.wrong.set(me, (svc.wrong.get(me) ?? 0) + 1);
      return "wrong";
    }
    if (what === "rpc/remove_preview_guests") {
      if (!owner) return null;
      let n = 0;
      for (const [id, guest] of svc.testers) if (guest && id !== me) (svc.testers.delete(id), n++);
      return n;
    }
  };
  svc.handle = async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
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
      if (/^rpc\/(preview_access|set_preview_password|enter_preview_password|remove_preview_guests)$/.test(what)) {
        if (svc.missing) return json(route, 404, { message: "not found" });
        // The data API without a person's token: only preview_access is open to anyone.
        if (me === null && auth !== KEY && auth !== "") return json(route, 401, { message: "JWT invalid" });
        const answer = preview(me, what, body);
        return answer === undefined ? json(route, 400, { message: "not signed in" }) : json(route, 200, answer);
      }
      if (me === null) return json(route, 401, { message: "JWT invalid" });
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

async function device(svc, address, width = 1280, phone = false) {
  const context = await browser.newContext({ viewport: { width, height: phone ? 852 : 800 }, hasTouch: phone, colorScheme: "dark" });
  await context.route(`${SERVICE}/**`, svc.handle);
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await page.goto(URL_ + address);
  await page.waitForSelector("#account-open", { state: "attached" });
  await homeAway(page, phone);
  return { page, context };
}
/** ?all shows the home screen over the app (as preview-switches.mjs): closed once the app has started, unless the gate's question is open over it. */
async function homeAway(page, tap = false) {
  await until(page, () => !!document.getElementById("start-hint") || document.getElementById("home")?.hidden === false, undefined, "the app started");
  if (await page.evaluate(() => document.getElementById("home")?.hidden === false && !document.getElementById("preview-gate")?.open)) {
    await page.locator("#home-close").waitFor({ state: "visible" });
    await (tap ? page.tap("#home-close") : page.click("#home-close"));
  }
}
const until = (page, fn, arg, what, timeout = 20000) => page.waitForFunction(fn, arg, { timeout }).catch(() => assert.fail(`${what}: timed out`));
const gateOpen = (page, what) => until(page, () => document.getElementById("preview-gate")?.open === true, undefined, what);
const noteIs = (page, re, what) => until(page, (src) => new RegExp(src).test(document.querySelector("#preview-gate .preview-gate-note:not([hidden])")?.textContent ?? ""), re.source, what);
const asked = (svc, fn) => svc.calls.filter((c) => c.endsWith(`/rpc/${fn}`)).length;

async function signIn(page, first, tap = false) {
  // The owner's first visit opens the gate over the page as soon as they are back; close any gate so the button is free.
  if (await page.evaluate(() => document.getElementById("preview-gate")?.open)) await page.click("#preview-gate .account-close");
  await homeAway(page, tap);
  if (tap) {
    await page.tap("#menu-toggle");
    await page.tap("#account-open");
    await page.tap("#account .account-google");
  } else {
    await page.click("#account-open");
    await page.click("#account .account-google");
  }
  await until(page, (n) => document.getElementById("account-open")?.textContent === n, first, "signed in");
  await page.waitForTimeout(500);
  if (await page.evaluate(() => document.getElementById("my-designs")?.open)) await page.click("#my-designs-close");
}

try {
  await check("without ?all nothing about the password is asked or shown", async () => {
    const svc = fakeService(ADA);
    svc.password = PASSWORD;
    const x = await device(svc, "");
    await signIn(x.page, "Ada");
    await x.page.waitForTimeout(800);
    assert.equal(asked(svc, "preview_access"), 0);
    assert.equal(await x.page.evaluate(() => document.getElementById("preview-gate")), null);
    await x.context.close();
  });

  await check("the owner's first visit with ?all asks for a password: short and different ones said here, then saved", async () => {
    const svc = fakeService(OZ);
    const x = await device(svc, "?all");
    await signIn(x.page, "Oz");
    await gateOpen(x.page, "asked to choose");
    assert.match(await x.page.textContent("#preview-gate"), /Choose the preview password/);
    if (shots) await x.page.screenshot({ path: `${shots}/preview-set-1280.png` });
    const sets = () => asked(svc, "set_preview_password");
    await x.page.fill("#preview-gate-new", "short-one");
    await x.page.fill("#preview-gate-again", "short-one");
    await x.page.click("#preview-gate .preview-gate-save");
    await noteIs(x.page, /at least 10 characters/, "9 characters refused here");
    await x.page.fill("#preview-gate-new", PASSWORD);
    await x.page.fill("#preview-gate-again", PASSWORD + "x");
    await x.page.keyboard.press("Enter");
    await noteIs(x.page, /aren't the same/, "different refused here");
    assert.equal(sets(), 0, "neither was sent");
    await x.page.fill("#preview-gate-again", PASSWORD);
    await x.page.keyboard.press("Enter");
    await noteIs(x.page, /Saved/, "saved");
    assert.equal(svc.password, PASSWORD);
    assert.equal(await x.page.inputValue("#preview-gate-new"), "", "the boxes are emptied");
    // The owner's account dialog now has Preview password; its dialog turns it off and removes guests.
    svc.testers.set(ADA.id, true);
    await x.page.click("#preview-gate .account-close");
    await homeAway(x.page);
    await x.page.click("#account-open");
    await x.page.click("#account .account-preview-password");
    await gateOpen(x.page, "owner's dialog");
    await x.page.click("#preview-gate .preview-gate-remove");
    await noteIs(x.page, /^1 person taken off/, "guests removed");
    assert.equal(svc.testers.has(ADA.id), false);
    await x.page.click("#preview-gate .preview-gate-off");
    await noteIs(x.page, /password is off/, "turned off");
    assert.equal(svc.password, null);
    // Nothing typed is kept by the page.
    const kept = await x.page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
    assert.ok(!kept.includes(PASSWORD), "the password is in no storage");
    await x.context.close();
  });

  await check("a friend signed out sends nothing and is told to sign in first; signed in, a wrong password is said, the right one lets them in", async () => {
    const svc = fakeService(ADA);
    svc.password = PASSWORD;
    const x = await device(svc, "?all");
    await x.page.waitForTimeout(800);
    assert.equal(asked(svc, "preview_access"), 0, "signed out, nothing is sent to the service");
    assert.equal(await x.page.evaluate(() => document.getElementById("preview-gate")?.open ?? false), false);
    await x.page.click("#account-open");
    assert.match(await x.page.textContent("#account .account-preview-hint"), /sign in first, then you'll be asked for the preview password/);
    await x.page.click("#account .account-google");
    await gateOpen(x.page, "asked for the password");
    if (shots) await x.page.screenshot({ path: `${shots}/preview-ask-1280.png` });
    await x.page.fill("#preview-gate-password", "printer-goblin-43");
    await x.page.keyboard.press("Enter");
    await noteIs(x.page, /isn't the password/, "wrong");
    assert.equal(svc.testers.has(ADA.id), false);
    await x.page.fill("#preview-gate-password", PASSWORD);
    await x.page.click("#preview-gate .preview-gate-enter");
    await noteIs(x.page, /You're in/, "in");
    assert.equal(svc.testers.get(ADA.id), true);
    await x.page.reload();
    await x.page.waitForSelector("#account-open", { state: "attached" });
    await until(x.page, () => document.getElementById("account-open")?.textContent === "Ada", undefined, "still signed in");
    await x.page.waitForTimeout(800);
    assert.equal(await x.page.evaluate(() => document.getElementById("preview-gate")?.open ?? false), false, "not asked again");
    assert.equal(await x.page.locator("#account .account-preview-password").count(), 0, "no owner button for a friend");
    await x.context.close();
  });

  await check("five wrong tries say to wait an hour; Not now stops asking for the tab", async () => {
    const svc = fakeService(ADA);
    svc.password = PASSWORD;
    const x = await device(svc, "?all");
    await signIn(x.page, "Ada");
    await gateOpen(x.page, "asked");
    for (let i = 0; i < 5; i++) {
      await x.page.fill("#preview-gate-password", `wrong-guess-${i}`);
      await x.page.keyboard.press("Enter");
      for (let t = 0; (svc.wrong.get(ADA.id) ?? 0) < i + 1; t++) {
        assert.ok(t < 200, `wrong try ${i + 1} answered`);
        await x.page.waitForTimeout(50);
      }
      await until(x.page, () => document.querySelector("#preview-gate .preview-gate-enter")?.disabled === false, undefined, "buttons back");
    }
    await x.page.fill("#preview-gate-password", PASSWORD);
    await x.page.keyboard.press("Enter");
    await noteIs(x.page, /Try again in an hour/, "wait");
    assert.equal(svc.testers.has(ADA.id), false);
    await x.page.click("#preview-gate .preview-gate-later");
    await x.page.reload();
    await until(x.page, () => document.getElementById("account-open")?.textContent === "Ada", undefined, "signed in again");
    await x.page.waitForTimeout(800);
    assert.equal(await x.page.evaluate(() => document.getElementById("preview-gate")?.open ?? false), false, "Not now holds for the tab");
    await x.context.close();
  });

  await check("a service without the password functions shows nothing and breaks nothing", async () => {
    const svc = fakeService(ADA);
    svc.missing = true;
    const x = await device(svc, "?all");
    await signIn(x.page, "Ada");
    await x.page.waitForTimeout(800);
    assert.ok(asked(svc, "preview_access") >= 1);
    assert.equal(await x.page.evaluate(() => document.getElementById("preview-gate")?.open ?? false), false);
    await x.context.close();
  });

  // Ben, 2026-12-09: on the live site the owner, already signed in, opened ?all and couldn't type in either box. The home
  // screen comes up with the app and marks everything else on the page inert, the gate's dialog included when it was
  // already there; an inert box takes no focus and no keys. Typed key by key (fill() would set the value regardless).
  for (const [width, phone] of [[1280, false], [375, true]]) {
    await check(`signed in already, the owner reopening ?all can type both boxes key by key and save (${width} px)`, async () => {
      const svc = fakeService(OZ);
      const x = await device(svc, "", width, phone);
      await signIn(x.page, "Oz", phone);
      await x.page.goto(URL_ + "?all");
      await gateOpen(x.page, "asked to choose on the way in");
      await x.page.waitForTimeout(800); // the home screen settles too
      assert.equal(await x.page.evaluate(() => document.getElementById("preview-gate").closest("[inert]") === null), true, "the gate is not inert");
      for (const [sel, text] of [["#preview-gate-new", PASSWORD], ["#preview-gate-again", PASSWORD]]) {
        await (phone ? x.page.tap(sel) : x.page.click(sel));
        await x.page.keyboard.type(text);
        assert.equal(await x.page.inputValue(sel), text, `${sel} took the keys`);
      }
      if (shots) await x.page.screenshot({ path: `${shots}/preview-set-typed-${width}.png` });
      await (phone ? x.page.tap("#preview-gate .preview-gate-save") : x.page.click("#preview-gate .preview-gate-save"));
      await noteIs(x.page, /Saved/, "saved");
      assert.equal(svc.password, PASSWORD);
      // The home screen is still usable once the gate is closed.
      await (phone ? x.page.tap("#preview-gate .account-close") : x.page.click("#preview-gate .account-close"));
      assert.equal(await x.page.evaluate(() => document.getElementById("preview-gate").open), false);
      await x.context.close();
    });
  }

  await check("at 375 px with taps the question fits, its buttons are 44 px tall and nothing scrolls sideways", async () => {
    const svc = fakeService(ADA);
    svc.password = PASSWORD;
    const x = await device(svc, "?all", 375, true);
    await signIn(x.page, "Ada", true);
    await gateOpen(x.page, "asked at 375");
    const box = await x.page.locator("#preview-gate").boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 375, `dialog inside the screen: ${JSON.stringify(box)}`);
    for (const sel of ["#preview-gate-password", "#preview-gate .preview-gate-enter", "#preview-gate .preview-gate-later", "#preview-gate .account-close"]) {
      const b = await x.page.locator(sel).boundingBox();
      assert.ok(b.height >= 44, `${sel} is ${b.height} px tall`);
      assert.ok(b.x >= 0 && b.x + b.width <= 375, `${sel} on screen`);
    }
    assert.equal(await x.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "no sideways scroll");
    if (shots) await x.page.screenshot({ path: `${shots}/preview-ask-375.png` });
    await x.page.tap("#preview-gate-password");
    await x.page.keyboard.type(PASSWORD);
    await x.page.tap("#preview-gate .preview-gate-enter");
    await noteIs(x.page, /You're in/, "in at 375");
    await x.context.close();
  });

  await check("no page errors", async () => assert.deepEqual(errors, []));
} finally {
  await browser.close();
  await server.close();
}
if (failed) process.exit(1);
