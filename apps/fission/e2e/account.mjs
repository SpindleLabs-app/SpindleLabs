// Browser check of optional accounts (src/account.ts, accounts.config.mjs).
// - The normal build (`npm run build`, switch on since the privacy policy went
//   live) points at SpindleLabs' own account service, from accounts.config.mjs.
// - A build with the switch off (SPINDLE_ACCOUNTS=0, built here) has no account
//   code, no Sign in button and contacts no account service.
// - A build with the switch on (built here into a temporary folder, against a
//   fake service answered by Playwright) shows Sign in before Settings, sends
//   nothing to the service until the person signs in, signs in with Google
//   through the real redirect and RFC 7636 checks (the fake hashes the secret
//   with node:crypto), keeps the open design across the trip, takes the code
//   out of the address, stays signed in after a reload with no request,
//   signs out, and says in plain words when the person cancels or the
//   service can't be reached. At 375 px the button sits behind Menu and the
//   dialog fits the width.
// Run with `npm run e2e` (after `npm run build`). SHOTS=dir saves screenshots.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, preview } from "vite";
import { launch } from "./browser.mjs";
import { checkFrame } from "./dialog-frame.mjs";
import { startWithBox } from "./start.mjs";

const SERVICE = "https://test-accounts.supabase.co";
const KEY = "test-anon-key";
const shots = process.env.SHOTS;
const root = fileURLToPath(new URL("..", import.meta.url));
const shipped = join(root, "dist");
const offDist = mkdtempSync(join(tmpdir(), "account-e2e-off-"));
const onDist = mkdtempSync(join(tmpdir(), "account-e2e-"));
const errors = [];
let failed = false;

async function check(name, fn) {
  try {
    await fn();
    console.log(`PASS ${name}`);
  } catch (e) {
    failed = true;
    console.log(`FAIL ${name}\n  ${e.message.split("\n").join("\n  ")}`);
  }
}

// The build with accounts off.
process.env.SPINDLE_ACCOUNTS = "0";
await build({ root, logLevel: "error", build: { outDir: offDist, emptyOutDir: true } });
// The build with accounts on, pointed at the fake service.
Object.assign(process.env, { SPINDLE_ACCOUNTS: "1", SPINDLE_ACCOUNT_URL: SERVICE, SPINDLE_ACCOUNT_KEY: KEY });
await build({ root, logLevel: "error", build: { outDir: onDist, emptyOutDir: true } });
for (const k of ["SPINDLE_ACCOUNTS", "SPINDLE_ACCOUNT_URL", "SPINDLE_ACCOUNT_KEY"]) delete process.env[k];

const off = await preview({ root, build: { outDir: offDist }, preview: { port: 4244, strictPort: true }, logLevel: "error" });
const on = await preview({ root, build: { outDir: onDist }, preview: { port: 4245, strictPort: true }, logLevel: "error" });
const OFF_URL = "http://localhost:4244/";
const ON_URL = "http://localhost:4245/";
/** With the testers' switch for the test payment offers (src/payments-switch.ts), kept for the tab. */
const PAY_URL = `${ON_URL}?payments`;
const browser = await launch();

/** The fake account service: Supabase's four auth requests, checked as the real one checks them. */
function fakeService() {
  const svc = { calls: [], designCalls: [], codes: new Map(), live: new Set(), mode: "up", authorize: "approve", n: 0, loggedOut: [], fullName: "Ada Maker", profile: { email_opt_in: false }, tokens: new Set(), profileHeld: Promise.resolve(), plan: { plan: "free", renews_at: null, cancels_at_period_end: false }, billingFn: true, checkouts: [], downloads: 0 };
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "apikey, authorization, content-type, prefer", "access-control-allow-methods": "POST, GET, PATCH, OPTIONS" };
  const json = (route, status, body) => route.fulfill({ status, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify(body) });
  svc.handle = async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    // My designs', settings', the print log's and Friends' own requests (e2e/my-designs.mjs, e2e/settings-follow.mjs, e2e/print-log-sync.mjs and e2e/friends.mjs check them) are kept apart, so these checks see only the account's.
    const designsCall = /^\/rest\/v1\/rpc\/(my_designs|save_design|get_design|delete_design|my_design_space|my_settings|save_settings|set_keep_settings|my_print_log|save_prints|delete_prints|set_keep_print_log|my_friends|set_friends|new_friend_code|send_friend_request|accept_friend_request|decline_friend_request|cancel_friend_request|remove_friend|block_friend|unblock_friend)$/.test(url.pathname) || url.searchParams.get("select") === "keep_designs";
    (designsCall ? svc.designCalls : svc.calls).push(`${req.method()} ${url.pathname}${url.search.startsWith("?grant_type") || url.pathname.startsWith("/rest/") ? url.search : ""}`);
    if (url.pathname === "/auth/v1/authorize") {
      const back = new URL(url.searchParams.get("redirect_to"));
      assert.equal(url.searchParams.get("provider"), "google");
      assert.equal(url.searchParams.get("code_challenge_method"), "s256");
      if (svc.authorize === "cancel") back.searchParams.set("error", "access_denied");
      else {
        const code = `code-${++svc.n}`;
        svc.codes.set(code, url.searchParams.get("code_challenge"));
        back.searchParams.set("code", code);
      }
      return route.fulfill({ status: 302, headers: { location: back.href } });
    }
    if (svc.mode === "down") return route.abort("internetdisconnected");
    if (req.headers().apikey !== KEY) return json(route, 401, { error: "no key" });
    const body = req.postDataJSON() ?? {};
    if (url.pathname.startsWith("/rest/v1/")) {
      // The data API, as the database's rules allow it for the one signed-in person.
      if (!svc.profile || !svc.tokens.has((req.headers().authorization ?? "").replace("Bearer ", ""))) return json(route, 401, { message: "JWT invalid" });
      const what = url.pathname.slice("/rest/v1/".length);
      if (what === "rpc/my_designs") return json(route, 200, []);
      if (what === "rpc/my_design_space") return json(route, 200, { designs: 0, bytes: 0 });
      if (what === "rpc/save_design") return json(route, 200, { status: "saved", id: "00000000-0000-4000-8000-0000000000d1", revision: 1 });
      if (req.method() === "GET" && what === "profiles" && url.searchParams.get("select") === "keep_designs") return json(route, 200, [{ keep_designs: true }]);
      if (req.method() === "GET" && what === "profiles") {
        await svc.profileHeld; // a slow service, for the check that the last choice seen shows at once
        return json(route, 200, [{ email_opt_in: svc.profile.email_opt_in }]);
      }
      if (req.method() === "PATCH" && what === "profiles" && url.searchParams.get("id") === "eq.7f3c2a10-0000-4000-8000-000000000001") {
        svc.profile.email_opt_in = body.email_opt_in;
        return route.fulfill({ status: 204, headers: cors });
      }
      if (req.method() === "GET" && what === "plans") return json(route, 200, [svc.plan]);
      if (req.method() === "POST" && what === "rpc/founding_offer_now") return svc.founding ? json(route, 200, svc.founding) : json(route, 404, {});
      // Download my data, once a minute at most (security hunt 2026-11-13 A1): the second call in a check waits.
      if (req.method() === "POST" && what === "rpc/download_my_data") {
        if (svc.downloads++ > 0) return json(route, 200, { status: "wait", retry_at: "2026-11-13T10:01:00+00:00" });
        return json(route, 200, { account: { email: "ada@example.com" }, profile: svc.profile, plan: { plan: "free" }, data_downloads: [] });
      }
      if (req.method() === "POST" && what === "rpc/delete_my_account") {
        svc.profile = undefined;
        svc.live.clear();
        svc.tokens.clear();
        return route.fulfill({ status: 204, headers: cors });
      }
      return json(route, 404, {});
    }
    if (url.pathname.startsWith("/functions/v1/billing/")) {
      // The billing function (supabase/functions/billing), as it answers a signed-in person.
      if (!svc.billingFn) return json(route, 404, {});
      if (!svc.profile || !svc.tokens.has((req.headers().authorization ?? "").replace("Bearer ", ""))) return json(route, 401, { error: "signed-out" });
      const what = url.pathname.slice("/functions/v1/billing/".length);
      if (what === "checkout") {
        if (body.plan === "founding" && svc.soldOut) {
          svc.founding = { ...svc.founding, left: 0 };
          return json(route, 409, { error: "sold-out" });
        }
        svc.checkouts.push(body);
        return json(route, 200, { url: `https://checkout.stripe.com/c/pay/cs_test_${svc.checkouts.length}` });
      }
      if (what === "portal") return json(route, 200, { url: "https://billing.stripe.com/p/session/test_1" });
      if (what === "delete-account") {
        svc.calls.push("billing deleted the Stripe customer");
        svc.profile = undefined;
        svc.live.clear();
        svc.tokens.clear();
        return json(route, 200, { deleted: true });
      }
      return json(route, 404, {});
    }
    const issue = () => {
      const refresh = `refresh-${++svc.n}`;
      svc.live.add(refresh);
      svc.tokens.add(`access-${svc.n}`);
      return json(route, 200, { access_token: `access-${svc.n}`, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: refresh, user: { id: "7f3c2a10-0000-4000-8000-000000000001", email: "ada@example.com", user_metadata: { full_name: svc.fullName, avatar_url: "https://lh3.example/a.png" } } });
    };
    if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "pkce") {
      const challenge = svc.codes.get(body.auth_code);
      svc.codes.delete(body.auth_code);
      const hashed = createHash("sha256").update(String(body.code_verifier)).digest("base64url");
      return challenge !== undefined && hashed === challenge ? issue() : json(route, 400, { error: "invalid_grant" });
    }
    if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "refresh_token") {
      return svc.live.delete(body.refresh_token) ? issue() : json(route, 400, { error: "invalid_grant" });
    }
    if (url.pathname === "/auth/v1/logout") {
      svc.loggedOut.push(req.headers().authorization);
      return route.fulfill({ status: 204, headers: cors });
    }
    return json(route, 404, {});
  };
  return svc;
}

async function fresh(base, width = 1280, phone = false) {
  const context = await browser.newContext({ viewport: { width, height: phone ? 852 : 800 }, hasTouch: phone });
  const svc = fakeService();
  const elsewhere = [];
  await context.route(`${SERVICE}/**`, svc.handle);
  // This browser's projects count as Ada's, so My designs never stops these checks to ask (e2e/my-designs.mjs asks).
  await context.addInitScript(() => localStorage.getItem("spindle.account.designs/7f3c2a10-0000-4000-8000-000000000001") ?? localStorage.setItem("spindle.account.designs/7f3c2a10-0000-4000-8000-000000000001", "{}"));
  // Stripe's checkout page, faked: paying sends the person back with ?checkout=done, and Stripe's webhook makes them Pro a moment later.
  await context.route("https://checkout.stripe.com/**", (route) => {
    const back = new URL(svc.checkouts.at(-1).returnTo);
    const founding = svc.checkouts.at(-1).plan === "founding";
    back.searchParams.set("checkout", svc.payment === "cancel" ? "cancelled" : founding ? "founding" : "done");
    if (founding && svc.payment !== "cancel") {
      setTimeout(() => {
        svc.founding = { ...svc.founding, left: svc.founding.left - 1, yours: true };
        svc.plan = svc.plan.plan === "pro" ? { ...svc.plan, cancels_at_period_end: true } : { plan: "founding", renews_at: null, cancels_at_period_end: false };
      }, 1500);
      return route.fulfill({ status: 302, headers: { location: back.href } });
    }
    const bought = svc.checkouts.at(-1).plan === "supporter" ? "supporter" : "pro";
    if (svc.payment !== "cancel") setTimeout(() => (svc.plan = { plan: bought, renews_at: "2026-12-05T00:00:00Z", cancels_at_period_end: false }), 1500);
    return route.fulfill({ status: 302, headers: { location: back.href } });
  });
  // Stripe's own page to manage or cancel, faked as an empty page.
  await context.route("https://billing.stripe.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<title>Stripe portal</title>" }));
  const page = await context.newPage();
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.hostname.endsWith("supabase.co") && !u.hostname.startsWith("test-accounts")) elsewhere.push(r.url());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/net::ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await page.goto(base);
  await page.waitForSelector("#settings-open", { state: "attached" });
  return { page, svc, context, elsewhere };
}
/** The first two top-bar items that overlap by more than 1 px (as e2e/phone-short.mjs reads them), or null. */
const topBarOverlap = (page) =>
  page.evaluate(() => {
    const boxes = [...document.querySelectorAll("#topbar > *:not([hidden]), #topbar #topbar-actions > *, #topbar .app-bar > *, #topbar button")]
      .filter((e) => e.children.length === 0 || e.tagName === "BUTTON" || e.tagName === "H1")
      .map((e) => ({ id: e.id || e.textContent.trim().slice(0, 12), e, r: e.getBoundingClientRect() }))
      .filter((b) => b.r.width > 2 && b.r.height > 2);
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i].r, b = boxes[j].r;
        const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (w > 1 && h > 1 && !boxes[i].e.contains(boxes[j].e) && !boxes[j].e.contains(boxes[i].e)) return `${boxes[i].id} overlaps ${boxes[j].id}`;
      }
    return null;
  });
const accountText = (page) => page.locator("#account-open").textContent();

const scripts = (dist) => readdirSync(join(dist, "assets")).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(dist, "assets", f), "utf8")).join("");

try {
  await check("the shipped build has accounts on, pointed at SpindleLabs' own account service", async () => {
    const { ACCOUNT_SERVICE } = await import("../accounts.config.mjs");
    const code = scripts(shipped);
    assert.match(ACCOUNT_SERVICE.url, /^https:\/\/[a-z0-9]{20}\.supabase\.co$/);
    assert.ok(code.includes(ACCOUNT_SERVICE.url), "the service address is in the shipped build");
    assert.ok(code.includes(ACCOUNT_SERVICE.anonKey), "the public key is in the shipped build");
  });

  await check("switch off: no account code in the build, no Sign in button, no request to an account service", async () => {
    const code = scripts(offDist);
    assert.equal(code.includes("auth/v1"), false, "no sign-in requests in the switched-off build");
    assert.equal(code.includes("spindle.account"), false);
    const { page, svc, context } = await fresh(OFF_URL);
    await startWithBox(page);
    assert.equal(await page.locator("#account-open").count(), 0);
    assert.deepEqual(svc.calls, []);
    await context.close();
  });

  await check("switch on, 1280 px: Sign in sits before Settings and nothing is sent until it is used", async () => {
    const { page, svc, context } = await fresh(ON_URL);
    await page.locator("#account-open").waitFor();
    assert.equal(await accountText(page), "Sign in");
    assert.equal(await page.evaluate(() => document.getElementById("account-open").nextElementSibling?.id), "settings-open");
    await startWithBox(page);
    assert.deepEqual(svc.calls, [], "a visit with no account contacts nothing");
    await page.click("#account-open");
    assert.equal(await page.locator("#account-title").textContent(), "Sign in");
    assert.match(await page.locator("#account .account-why").textContent(), /^Optional: SpindleLabs works fully without an account, and your designs stay on this device either way\.$/);
    assert.equal(await page.isVisible("#account .account-gives"), false, "what it gives is folded away");
    await checkFrame(page, "account");
    await page.click("#account .account-more summary");
    assert.equal(await page.isVisible("#account .account-gives"), true);
    const gives = await page.$$eval("#account .account-gives li", (l) => l.map((x) => x.textContent));
    assert.equal(gives.length, 3);
    assert.match(gives[1], /^Your settings \(the theme, units and slicer presets\) the same on every device/);
    assert.equal(gives.some((g) => /\bPro\b/.test(g)), false, "nothing that isn't there yet is promised");
    assert.equal(await page.locator("#account-emails").count(), 0, "the emails choice waits until there is an account to email");
    assert.equal(await page.locator("#account .account-privacy").getAttribute("href"), "privacy.html", "the terms are beside the button");
    if (shots) await page.screenshot({ path: `${shots}/account-signed-out-1280.png` });
    assert.deepEqual(svc.calls, [], "opening the dialog contacts nothing");
    await context.close();
  });

  await check("switch on: signing in keeps the design, cleans the address, survives a reload, and signs out", async () => {
    const { page, svc, context, elsewhere } = await fresh(ON_URL);
    await page.locator("#account-open").waitFor();
    await startWithBox(page);
    await page.waitForTimeout(1500); // let autosave store the box before leaving for the sign-in page
    await page.click("#account-open");
    await page.click("#account .account-google");
    await page.waitForFunction(() => document.getElementById("account-open")?.textContent === "Ada");
    assert.equal(new URL(page.url()).search, "", "the code is gone from the address");
    await page.waitForFunction(() => document.querySelector("#volume")?.textContent === "24,000 mm³");
    assert.deepEqual(svc.calls, ["GET /auth/v1/authorize", "POST /auth/v1/token?grant_type=pkce"], "signing in sends no email choice");
    const stored = await page.evaluate(() => localStorage.getItem("spindle.account.session"));
    assert.equal(stored.includes("a.png"), false, "the picture address is not kept");
    await page.reload();
    await page.waitForFunction(() => document.getElementById("account-open")?.textContent === "Ada");
    assert.equal(svc.calls.length, 2, "a reload with a fresh session sends nothing");
    await page.click("#account-open");
    await page.waitForFunction(() => document.getElementById("account-emails")?.disabled === false);
    assert.equal(await page.isChecked("#account-emails"), false, "the email choice is no until ticked");
    assert.equal(await page.locator("#account-title").textContent(), "Your account");
    assert.match(await page.locator("#account .account-who").textContent(), /Ada Maker.*ada@example\.com/);
    await page.click("#account .account-action:text('Sign out')");
    await page.waitForFunction(() => document.getElementById("account-open")?.textContent === "Sign in");
    assert.deepEqual(svc.loggedOut, ["Bearer access-2"]);
    assert.match(await page.locator("#account .account-note").textContent(), /^Signed out\.$/);
    assert.equal(await page.evaluate(() => localStorage.getItem("spindle.account.session")), null);
    assert.deepEqual(elsewhere, []);
    await context.close();
  });

  await check("switch on: cancelling, and a service that can't be reached, each say so in plain words and sign nobody in", async () => {
    for (const [setup, words] of [
      [(svc) => (svc.authorize = "cancel"), /^Sign-in was cancelled\. You can carry on without an account\.$/],
      [(svc) => (svc.mode = "down"), /^Couldn't reach the sign-in service\. Check your internet connection and try again\.$/],
    ]) {
      const { page, svc, context } = await fresh(ON_URL);
      await page.locator("#account-open").waitFor();
      setup(svc);
      await page.click("#account-open");
      await page.click("#account .account-google");
      await page.waitForSelector("#account[open] .account-note");
      assert.match(await page.locator("#account .account-note").textContent(), words);
      assert.equal(await accountText(page), "Sign in");
      assert.equal(new URL(page.url()).search, "", "the address is clean");
      // The app still works.
      await page.keyboard.press("Escape");
      await startWithBox(page);
      await context.close();
    }
  });

  await check("switch on, 375 px: Sign in is behind Menu, the dialog fits, and the Google button is a 44 px target", async () => {
    const { page, context } = await fresh(ON_URL, 375, true);
    await page.locator("#account-open").waitFor({ state: "attached" });
    await page.tap("#menu-toggle");
    await page.tap("#account-open");
    const go = await page.locator("#account .account-google").boundingBox();
    assert.ok(go.height >= 44, `height ${go.height}`);
    assert.ok(go.x >= 0 && go.x + go.width <= 375);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "no sideways scroll");
    await checkFrame(page, "account");
    if (shots) await page.screenshot({ path: `${shots}/account-signed-out-375.png` });
    await context.close();
  });

  await check("switch on: the email box is asked only once signed in, starts unticked, and sends nothing until ticked; it can be changed later", async () => {
    const { page, svc, context } = await fresh(ON_URL);
    await page.locator("#account-open").waitFor();
    await page.click("#account-open");
    assert.equal(await page.locator("#account-emails").count(), 0, "not asked while signed out");
    await page.click("#account .account-google");
    await page.waitForFunction(() => document.getElementById("account-open")?.textContent === "Ada");
    await page.click("#account-open");
    await page.waitForFunction(() => document.getElementById("account-emails")?.disabled === false);
    assert.equal(await page.isChecked("#account-emails"), false, "never ticked for the person");
    assert.match(await page.locator("#account .account-emails").first().textContent(), /Optional\. Leave it unticked and we won't email you\./);
    assert.equal(svc.calls.some((c) => c.startsWith("PATCH")), false, "nothing is saved for them");
    await checkFrame(page, "account");
    await page.check("#account-emails");
    await page.waitForFunction(() => /you'll get emails/.test(document.querySelector("#account .account-emails .account-small")?.textContent ?? ""));
    assert.deepEqual(svc.profile, { email_opt_in: true });
    assert.ok(svc.calls.includes("PATCH /rest/v1/profiles?id=eq.7f3c2a10-0000-4000-8000-000000000001"));
    await page.click("#account-close");
    await page.click("#account-open");
    await page.waitForFunction(() => document.getElementById("account-emails")?.checked === true && !document.getElementById("account-emails").disabled);
    await page.uncheck("#account-emails");
    await page.waitForFunction(() => /no emails/.test(document.querySelector("#account .account-emails .account-small")?.textContent ?? ""));
    assert.deepEqual(svc.profile, { email_opt_in: false });
    if (shots) await page.screenshot({ path: `${shots}/account-signed-in-1280.png` });
    await context.close();
  });

  await check("switch on: reopened, the email box shows the last choice seen at once, then the service's answer puts it right", async () => {
    // Owner's report: the box showed unticked for a moment on every open until the service answered.
    const { page, svc, context } = await fresh(ON_URL);
    await page.locator("#account-open").waitFor();
    await page.click("#account-open");
    await page.click("#account .account-google");
    await page.waitForFunction(() => document.getElementById("account-open")?.textContent === "Ada");
    await page.click("#account-open");
    await page.waitForFunction(() => document.getElementById("account-emails")?.disabled === false);
    await page.check("#account-emails");
    await page.waitForFunction(() => /you'll get emails/.test(document.querySelector("#account .account-emails .account-small")?.textContent ?? ""));
    await page.click("#account .account-close");
    // The service now answers slowly. Reopening shows the yes straight away, before any answer.
    let release;
    svc.profileHeld = new Promise((r) => (release = r));
    await page.click("#account-open");
    assert.equal(await page.isChecked("#account-emails"), true, "the last choice seen shows at once");
    assert.equal(await page.isDisabled("#account-emails"), false, "and can be changed at once");
    // Changed to no on another device: when the answer comes, the box follows it.
    svc.profile.email_opt_in = false;
    release();
    await page.waitForFunction(() => document.getElementById("account-emails")?.checked === false);
    // Signing out forgets it, so the next person on this browser never sees it.
    await page.click("#account .account-action:text('Sign out')");
    await page.waitForFunction(() => document.getElementById("account-open")?.textContent === "Sign in");
    assert.equal(await page.evaluate(() => localStorage.getItem("spindle.account.email-seen")), null);
    await context.close();
  });

  // Regression: at 761 to 899 px Sign in pushed "Saving…" under DESIGN ▾ (CI's phone-short.mjs at 844 × 390).
  // 1059 and 1060: either side of the words coming back (account.css), with the wider Lab names (DESIGNLAB ▾ ran into "Saving…" at 1000 in CI's fonts).
  for (const width of [761, 844, 900, 999, 1000, 1059, 1060, 1100]) {
    await check(`switch on, ${width} px: signed out and signed in with a long name, the top bar is one row with nothing overlapping`, async () => {
      const { page, svc, context } = await fresh(ON_URL, width, width < 900);
      svc.fullName = "Maximilianus Wolfeschlegel";
      await page.locator("#account-open").waitFor();
      await startWithBox(page);
      await page.evaluate(() => { const s = document.getElementById("save-status"); if (s) s.textContent = "Saving…"; }); // the widest status
      assert.equal(await topBarOverlap(page), null, "signed out");
      assert.equal(await page.$eval("#topbar", (e) => Math.round(e.getBoundingClientRect().height)), width < 1000 ? 44 : 54, "signed out: one row");
      await page.click("#account-open");
      await page.click("#account .account-google");
      await page.waitForFunction(() => document.getElementById("account-open")?.textContent === "Maximilianus");
      await page.evaluate(() => { const s = document.getElementById("save-status"); if (s) s.textContent = "Saving…"; });
      assert.equal(await topBarOverlap(page), null, "signed in");
      assert.equal(await page.$eval("#topbar", (e) => Math.round(e.getBoundingClientRect().height)), width < 1000 ? 44 : 54, "signed in: one row");
      if (shots) await page.screenshot({ path: `${shots}/account-bar-${width}.png`, clip: { x: 0, y: 0, width, height: 60 } });
      await context.close();
    });
  }

  await check("switch on: Download my data saves the account's JSON; Delete asks once more, then deletes and signs out, keeping the design", async () => {
    const { page, svc, context } = await fresh(ON_URL);
    await page.locator("#account-open").waitFor();
    await page.click("#account-open");
    await page.click("#account .account-google");
    await page.waitForFunction(() => document.getElementById("account-open")?.textContent === "Ada");
    await startWithBox(page);
    await page.click("#account-open");
    const [download] = await Promise.all([page.waitForEvent("download"), page.click("text=Download my data")]);
    assert.equal(download.suggestedFilename(), "spindlelabs-account.json");
    const saved = JSON.parse(readFileSync(await download.path(), "utf8"));
    assert.equal(saved.account.email, "ada@example.com");
    // Again at once: the service says to wait, and the dialog says until when (nothing downloaded).
    let again = false;
    page.once("download", () => (again = true));
    await page.click("text=Download my data");
    await page.waitForFunction(() => /You downloaded your data a moment ago\. You can download it again from \S/.test(document.getElementById("account")?.textContent ?? ""));
    assert.equal(again, false, "no second file");
    await page.click("#account .account-danger");
    assert.equal(await page.locator("#account-title").textContent(), "Delete your account?");
    if (shots) await page.screenshot({ path: `${shots}/account-delete-1280.png` });
    await page.click("text=Keep my account");
    assert.equal(await page.locator("#account-title").textContent(), "Your account");
    assert.notEqual(svc.profile, undefined, "keeping it deletes nothing");
    await page.click("#account .account-danger");
    await page.click("#account .account-yours .account-danger");
    await page.waitForFunction(() => document.getElementById("account-open")?.textContent === "Sign in");
    assert.equal(svc.profile, undefined);
    assert.match(await page.locator("#account .account-note").textContent(), /^Your account was deleted\. Designs on this device are still here\.$/);
    assert.equal(await page.evaluate(() => localStorage.getItem("spindle.account.session")), null);
    assert.equal(await page.locator("#volume").textContent(), "24,000 mm³");
    await context.close();
  });

  await check("switch on: a delete the service can't reach keeps the account and says so", async () => {
    const { page, svc, context } = await fresh(ON_URL);
    await page.locator("#account-open").waitFor();
    await page.click("#account-open");
    await page.click("#account .account-google");
    await page.waitForFunction(() => document.getElementById("account-open")?.textContent === "Ada");
    await page.click("#account-open");
    svc.mode = "down";
    await page.click("#account .account-danger");
    await page.click("#account .account-yours .account-danger");
    await page.waitForSelector("#account .account-note");
    assert.match(await page.locator("#account .account-note").textContent(), /^Your account was not deleted\. Couldn't reach the sign-in service/);
    assert.equal(await accountText(page), "Ada");
    await context.close();
  });

  // 23 Dec 2026: everyone signed in on the free plan was offered test payments. ?demo is the public tour, which turns ?all on.
  for (const [asked, width, tap] of [["", 1280, false], ["", 375, true], ["?all", 1280, false], ["?demo", 1280, false], ["?payments=off", 1280, false]])
    await check(`switch on: a free plan with ${asked || "no switch"} at ${width} px is offered no test payment and shown no price`, async () => {
      const { page, svc, context } = await fresh(ON_URL + asked, width, tap);
      await page.locator("#account-open").waitFor({ state: "attached" });
      await page.evaluate(() => document.getElementById("account-open").click());
      await page.locator("#account .account-google").click();
      await page.waitForFunction(() => document.getElementById("account-open")?.textContent === "Ada");
      // The preview password (?all) may have its own dialog open over the page.
      await page.evaluate(() => { document.querySelectorAll("dialog[open]").forEach((d) => d.close()); document.getElementById("account-open").click(); });
      await page.locator("#account .account-plan", { hasText: "free plan" }).waitFor();
      assert.equal(await page.locator("#account .account-plan").textContent(), "You're on the free plan. There's nothing to pay for.");
      assert.equal(await page.locator("#account .account-upgrade, #account .account-support-go, #account .account-test-tag").count(), 0);
      assert.doesNotMatch(await page.locator("#account").textContent(), /US\$|A\$|4242|Test mode/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "no sideways scroll");
      if (shots && asked === "") await page.screenshot({ path: `${shots}/account-free-${width}.png` });
      assert.deepEqual(svc.checkouts, []);
      await context.close();
    });

  await check("switch on: someone already on Pro or Supporter keeps their plan and Manage without the switch", async () => {
    for (const [plan, badge, manage] of [["pro", "Pro", "Manage or cancel Pro"], ["supporter", "Supporter", "Manage or cancel support"]]) {
      const { page, svc, context } = await fresh(ON_URL);
      svc.plan = { plan, renews_at: "2027-01-05T00:00:00Z", cancels_at_period_end: false };
      await page.locator("#account-open").click();
      await page.click("#account .account-google");
      await page.waitForFunction(() => document.getElementById("account-open")?.textContent === "Ada");
      await page.click("#account-open");
      await page.locator("#account .account-plan strong", { hasText: badge }).waitFor();
      assert.equal(await page.locator("#account .account-plan-action", { hasText: manage }).count(), 1);
      await context.close();
    }
  });

  await check("switch on: Pro in test mode: Upgrade says test mode, pays through Stripe's page, comes back, and shows the Pro badge", async () => {
    const { page, svc, context } = await fresh(PAY_URL);
    await page.locator("#account-open").waitFor();
    await page.click("#account-open");
    await page.click("#account .account-google");
    await page.waitForFunction(() => document.getElementById("account-open")?.textContent === "Ada");
    await page.click("#account-open");
    await page.locator("#account .account-upgrade").first().waitFor();
    assert.match(await page.locator("#account .account-plan").textContent(), /Test mode.*US\$9 a month, or US\$90 a year\..*no real money is taken/);
    assert.deepEqual(await page.$$eval("#account .account-upgrade", (b) => b.map((x) => x.dataset.plan)), ["monthly", "yearly"]);
    assert.deepEqual(await page.$$eval("#account .account-upgrade", (b) => b.map((x) => x.textContent)), ["Upgrade: US$9 a month", "Upgrade: US$90 a year"]);
    if (shots) await page.screenshot({ path: `${shots}/account-upgrade-1280.png` });
    await page.click("#account .account-upgrade[data-plan=yearly]");
    await page.waitForSelector("#account[open] .account-note");
    assert.deepEqual(svc.checkouts, [{ plan: "yearly", returnTo: ON_URL }]);
    assert.match(await page.locator("#account .account-note").textContent(), /^Thanks! Stripe took the test payment\./);
    assert.equal(new URL(page.url()).search, "", "the checkout marker is gone from the address");
    await page.locator("#account .account-pro-badge", { hasText: /^Pro$/ }).waitFor({ timeout: 10000 });
    assert.match(await page.locator("#account .account-plan").textContent(), /Renews on .*2026/);
    assert.equal(await page.locator("#account .account-plan-action", { hasText: "Manage or cancel Pro" }).count(), 1);
    assert.equal(await page.locator("#account .account-upgrade").count(), 0, "no second Upgrade for someone on Pro");
    if (shots) await page.screenshot({ path: `${shots}/account-pro-1280.png` });
    await context.close();
  });

  await check("switch on: Supporter in test mode: the offer says it unlocks nothing, pays through Stripe's page, comes back with the badge and thanks, and hides Pro", async () => {
    const { page, svc, context } = await fresh(PAY_URL);
    await page.locator("#account-open").waitFor();
    await page.click("#account-open");
    await page.click("#account .account-google");
    await page.waitForFunction(() => document.getElementById("account-open")?.textContent === "Ada");
    await page.click("#account-open");
    await page.locator("#account .account-support-go").waitFor();
    const offer = await page.locator("#account .account-support").textContent();
    assert.match(offer, /^Support SpindleLabsTest modeA\$5 a month helps pay for SpindleLabs\. It unlocks nothing: you get a Supporter badge.*no real money is taken/);
    assert.equal(await page.locator("#account .account-supporter-badge").count(), 0, "no Supporter badge before paying");
    assert.equal(await page.locator("#account .account-support-go").textContent(), "Become a supporter: A$5 a month");
    assert.equal(await page.locator("#account .account-upgrade").count(), 2, "Pro's offer is still there beside it");
    if (shots) await page.screenshot({ path: `${shots}/account-support-1280.png` });
    await page.click("#account .account-support-go");
    await page.waitForSelector("#account[open] .account-note");
    assert.deepEqual(svc.checkouts, [{ plan: "supporter", returnTo: ON_URL }]);
    assert.match(await page.locator("#account .account-note").textContent(), /^Thanks! Stripe took the test payment\. Your plan shows here/);
    await page.locator("#account .account-supporter-badge", { hasText: /^Supporter$/ }).waitFor({ timeout: 10000 });
    const plan = await page.locator("#account .account-plan").textContent();
    assert.match(plan, /Thank you for supporting SpindleLabs!/);
    assert.match(plan, /A\$5 a month, renews on .*2026/);
    assert.equal(await page.locator("#account .account-pro-badge").count(), 0, "a supporter is never shown as Pro");
    assert.equal(await page.locator("#account .account-upgrade, #account .account-support-go").count(), 0, "no second subscription offered");
    assert.equal(await page.locator("#account-open.account-is-supporter").count(), 1);
    assert.equal(await page.locator("#account-open.account-is-pro").count(), 0);
    if (shots) await page.screenshot({ path: `${shots}/account-supporter-1280.png` });
    // Cancelled in Stripe's page: still a supporter to the end of the month, and says it won't renew.
    svc.plan = { ...svc.plan, cancels_at_period_end: true };
    await page.click("#account .account-plan-action:has-text('Manage or cancel support')");
    await page.waitForURL(/billing\.stripe\.com/);
    await page.goto(ON_URL);
    await page.locator("#account-open").waitFor();
    await page.click("#account-open");
    await page.locator("#account .account-plan", { hasText: /Your support ends on .*2026\. It won't renew\./ }).waitFor({ timeout: 10000 });
    await context.close();
  });

  await check("switch on: the Supporter offer fits at 375 px", async () => {
    const { page, context } = await fresh(PAY_URL, 375, true);
    await page.locator("#account-open").waitFor({ state: "attached" });
    await page.tap("#menu-toggle");
    await page.tap("#account-open");
    await page.tap("#account .account-google");
    await page.waitForFunction(() => document.getElementById("account-open")?.textContent === "Ada");
    await page.evaluate(() => document.getElementById("account-open").click());
    await page.locator("#account .account-support-go").waitFor();
    const go = await page.locator("#account .account-support-go").boundingBox();
    assert.ok(go.height >= 44 && go.x >= 0 && go.x + go.width <= 375, JSON.stringify(go));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "no sideways scroll");
    if (shots) await page.screenshot({ path: `${shots}/account-support-375.png` });
    await context.close();
  });

  const OFFER = { open: true, left: 7, price: "US$1 once", yours: false };
  const signedInOn = async (width, plan, founding, url = PAY_URL) => {
    const phone = width < 700;
    const made = await fresh(url, width, phone);
    const { page, svc } = made;
    if (plan) svc.plan = plan;
    svc.founding = founding;
    await page.locator("#account-open").waitFor({ state: "attached" });
    await page.evaluate(() => document.getElementById("account-open").click());
    await page.click("#account .account-google");
    await page.waitForFunction(() => document.getElementById("account-open")?.textContent === "Ada");
    await page.evaluate(() => document.getElementById("account-open").click());
    return made;
  };

  await check("switch on: the founding licence: the offer, Stripe's page, back with the badge, and deleting says it goes too (1280 and 375 px)", async () => {
    for (const width of [1280, 375]) {
      const { page, svc, context } = await signedInOn(width, null, OFFER);
      const go = page.locator("#account .account-founding-go");
      await go.waitFor();
      assert.equal(await go.textContent(), "Buy the founding licence: US$1 once");
      assert.match(await page.locator("#account .account-founding").textContent(), /^Founding licenceTest modeUS\$1 once, paid once, and it never runs out\. Everything in Pro except the hosted AI\.7 left\..*no real money is taken/);
      await go.scrollIntoViewIfNeeded();
      const box = await go.boundingBox();
      assert.ok(box.height >= 44 && box.x >= 0 && box.x + box.width <= width, JSON.stringify(box));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "no sideways scroll");
      if (shots) await page.screenshot({ path: `${shots}/founding-offer-${width}.png` });
      await go.click();
      await page.waitForSelector("#account[open] .account-note");
      assert.equal(new URL(page.url()).search, "", "the checkout marker is gone from the address");
      assert.deepEqual(svc.checkouts, [{ plan: "founding", returnTo: ON_URL }]);
      assert.match(await page.locator("#account .account-note").textContent(), /^Thanks! Stripe took the test payment\./);
      await page.locator("#account .account-pro-badge", { hasText: /^Founding licence$/ }).waitFor({ timeout: 10000 });
      assert.match(await page.locator("#account .account-plan").textContent(), /Paid once, yours to keep\. There is nothing to renew\./);
      assert.equal(await page.locator("#account .account-plan-action").count(), 0, "nothing more to buy or manage");
      if (shots) await page.screenshot({ path: `${shots}/founding-yours-${width}.png` });
      await page.click("#account .account-danger");
      assert.match(await page.locator("#account .account-body").textContent(), /Your founding licence belongs to this account and goes with it\./);
      await context.close();
    }
  });

  await check("switch on: someone paying for Pro is told it stops, buys the licence, and sees both", async () => {
    const { page, svc, context } = await signedInOn(1280, { plan: "pro", renews_at: "2027-01-05T00:00:00Z", cancels_at_period_end: false }, OFFER);
    await page.locator("#account .account-founding-go").waitFor();
    assert.match(await page.locator("#account .account-founding").textContent(), /Your Pro payments stop: you keep it until the end of the time you've paid for/);
    await page.click("#account .account-founding-go");
    await page.locator("#account .account-founding", { hasText: "It takes over when your paid Pro time ends." }).waitFor({ timeout: 15000 });
    // Stripe is told to stop Pro just after the licence is given, so its line can follow the licence's.
    await page.locator("#account .account-plan", { hasText: /Pro ends on .*2027\. It won't renew\./ }).waitFor({ timeout: 10000 });
    assert.equal(await page.locator("#account .account-founding-go").count(), 0);
    if (shots) await page.screenshot({ path: `${shots}/founding-with-pro-1280.png` });
    assert.equal(svc.checkouts.length, 1);
    await context.close();
  });

  await check("switch on: the last place gone while deciding says so, then the offer says every place is taken", async () => {
    const { page, svc, context } = await signedInOn(1280, null, { ...OFFER, left: 1 });
    svc.soldOut = true;
    await page.click("#account .account-founding-go");
    await page.waitForFunction(() => document.querySelector("#account .account-note")?.textContent === "Someone else just took the last place. Nothing was charged.");
    await page.locator("#account .account-founding", { hasText: "Every place is taken" }).waitFor();
    assert.equal(await page.locator("#account .account-founding-go").count(), 0);
    await context.close();
  });

  await check("switch on: without the testers' switch the founding licence is never offered, and never asked about for someone free", async () => {
    const { page, svc, context } = await signedInOn(1280, null, OFFER, ON_URL);
    await page.locator("#account .account-plan", { hasText: "You're on the free plan." }).waitFor();
    assert.doesNotMatch(await page.locator("#account").textContent(), /ounding|US\$/);
    assert.equal(svc.calls.filter((c) => c.includes("founding_offer_now")).length, 0);
    await context.close();
  });

  await check("switch on: a cancelled checkout says nothing was charged; payments not set up yet says so; 375 px fits", async () => {
    const { page, svc, context } = await fresh(PAY_URL, 375, true);
    await page.locator("#account-open").waitFor({ state: "attached" });
    await page.tap("#menu-toggle");
    await page.tap("#account-open");
    await page.tap("#account .account-google");
    await page.waitForFunction(() => document.getElementById("account-open")?.textContent === "Ada");
    svc.payment = "cancel";
    await page.evaluate(() => document.getElementById("account-open").click());
    await page.locator("#account .account-upgrade").first().waitFor();
    const up = await page.locator("#account .account-upgrade").first().boundingBox();
    assert.ok(up.height >= 44 && up.x >= 0 && up.x + up.width <= 375, JSON.stringify(up));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "no sideways scroll");
    if (shots) await page.screenshot({ path: `${shots}/account-upgrade-375.png` });
    await page.tap("#account .account-upgrade[data-plan=monthly]");
    await page.waitForSelector("#account[open] .account-note");
    assert.equal(await page.locator("#account .account-note").textContent(), "Checkout was cancelled. Nothing was charged.");
    assert.equal(svc.plan.plan, "free");
    svc.billingFn = false;
    await page.locator("#account .account-upgrade").first().waitFor();
    await page.tap("#account .account-upgrade[data-plan=monthly]");
    await page.waitForFunction(() => document.querySelector("#account .account-note")?.textContent === "Payments aren't ready yet. Please try again later.");
    await context.close();
  });

  await check("switch on: deleting goes through the billing function (which ends any subscription), or the database's own delete when it isn't there", async () => {
    for (const billingFn of [true, false]) {
      const { page, svc, context } = await fresh(ON_URL);
      svc.billingFn = billingFn;
      await page.locator("#account-open").waitFor();
      await page.click("#account-open");
      await page.click("#account .account-google");
      await page.waitForFunction(() => document.getElementById("account-open")?.textContent === "Ada");
      await page.click("#account-open");
      await page.click("#account .account-danger");
      assert.match(await page.locator("#account .account-body").textContent(), /If you have Pro or are a supporter, that is cancelled at Stripe first/);
      await page.click("#account .account-yours .account-danger");
      await page.waitForFunction(() => document.getElementById("account-open")?.textContent === "Sign in");
      assert.equal(svc.profile, undefined);
      assert.equal(svc.calls.includes("billing deleted the Stripe customer"), billingFn);
      assert.equal(svc.calls.includes("POST /rest/v1/rpc/delete_my_account"), !billingFn);
      await context.close();
    }
  });

  await check("no page errors", async () => assert.deepEqual(errors, []));
} finally {
  await browser.close();
  await off.httpServer.close();
  await on.httpServer.close();
  rmSync(onDist, { recursive: true, force: true });
  rmSync(offDist, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
