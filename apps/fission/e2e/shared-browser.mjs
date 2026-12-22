// Browser check of two people using one browser in turn, in a real Chromium against a fake account service answered by
// Playwright that knows both (ada and ben):
//   - when the service ends ada's session, the browser keeps of ada's what Sign out keeps, no more: ben, next to sign
//     in, changes a setting, and ada's account doesn't get it when ada is back;
//   - a setting ada changed before the session ended still reaches ada's account the next time ada signs in;
//   - ada's My designs and My links close when ben signs in in another tab, and stay open when only ada's token is new;
//   - a Share dialog opened for ada (its tab not yet told) makes no link once ben is signed in.
// Run with `npm run e2e` (it builds its own copy with accounts pointed at the fake). E2E_DIST=dir uses a built one.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, preview } from "vite";
import { chosen, launch, listenErrors } from "./browser.mjs";
import { chooseFile, startWithBox } from "./start.mjs";

const SERVICE = "https://test-accounts.supabase.co";
const KEY = "test-anon-key";
const PEOPLE = {
  ada: { id: "7f3c2a10-0000-4000-8000-000000000001", name: "Ada Maker", email: "ada@example.com" },
  ben: { id: "7f3c2a10-0000-4000-8000-000000000002", name: "Ben Turner", email: "ben@example.com" },
};
const root = fileURLToPath(new URL("..", import.meta.url));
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

let dist = process.env.E2E_DIST;
if (!dist) {
  dist = mkdtempSync(join(tmpdir(), "shared-browser-e2e-"));
  Object.assign(process.env, { SPINDLE_ACCOUNTS: "1", SPINDLE_ACCOUNT_URL: SERVICE, SPINDLE_ACCOUNT_KEY: KEY });
  await build({ root, logLevel: "error", build: { outDir: dist, emptyOutDir: true } });
  for (const k of ["SPINDLE_ACCOUNTS", "SPINDLE_ACCOUNT_URL", "SPINDLE_ACCOUNT_KEY"]) delete process.env[k];
}
const server = await preview({ root, build: { outDir: dist }, preview: { port: 4271, strictPort: true }, logLevel: "error" });
const URL_ = "http://localhost:4271/";
const browser = await launch();

/** The account service for both people; `next` is who signs in at the sign-in page. */
function fakeService() {
  const svc = { next: "ada", n: 0, codes: new Map(), tokens: new Map(), refresh: new Map(), designs: [], settings: new Map(), shares: [] };
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "apikey, authorization, content-type, prefer", "access-control-allow-methods": "POST, GET, PATCH, OPTIONS" };
  const json = (route, status, body) => route.fulfill({ status, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify(body) });
  /** The service ends every session of `who`. */
  svc.end = (who) => {
    for (const m of [svc.tokens, svc.refresh]) for (const [k, v] of [...m]) if (v === who) m.delete(k);
  };
  svc.handle = async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (url.pathname === "/auth/v1/authorize") {
      const back = new URL(url.searchParams.get("redirect_to"));
      const code = `code-${++svc.n}`;
      svc.codes.set(code, { challenge: url.searchParams.get("code_challenge"), who: svc.next });
      back.searchParams.set("code", code);
      return route.fulfill({ status: 302, headers: { location: back.href } });
    }
    const body = req.postDataJSON() ?? {};
    const issue = (who) => {
      const n = ++svc.n;
      const p = PEOPLE[who];
      svc.tokens.set(`access-${n}`, who);
      svc.refresh.set(`refresh-${n}`, who);
      return json(route, 200, { access_token: `access-${n}`, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: `refresh-${n}`, user: { id: p.id, email: p.email, user_metadata: { full_name: p.name } } });
    };
    if (url.pathname === "/auth/v1/token") {
      if (url.searchParams.get("grant_type") === "pkce") {
        const c = svc.codes.get(body.auth_code);
        svc.codes.delete(body.auth_code);
        const hashed = createHash("sha256").update(String(body.code_verifier)).digest("base64url");
        return c && hashed === c.challenge ? issue(c.who) : json(route, 400, { error: "invalid_grant" });
      }
      const who = svc.refresh.get(body.refresh_token);
      svc.refresh.delete(body.refresh_token);
      return who ? issue(who) : json(route, 400, { error: "invalid_grant" });
    }
    if (url.pathname === "/auth/v1/logout") return route.fulfill({ status: 204, headers: cors });
    const who = svc.tokens.get((req.headers().authorization ?? "").replace("Bearer ", ""));
    if (!who) return json(route, 401, { message: "JWT invalid" });
    const what = url.pathname.replace("/rest/v1/", "") + url.search;
    const now = new Date().toISOString();
    const mine = svc.designs.filter((d) => d.who === who);
    switch (what) {
      case "profiles?select=email_opt_in":
        return json(route, 200, [{ email_opt_in: true }]);
      case "profiles?select=keep_designs":
        return json(route, 200, [{ keep_designs: true }]);
      case "rpc/my_designs":
        return json(route, 200, mine.map((d) => ({ id: d.id, name: d.name, source: d.source, picture: null, bytes: d.body.length, saved_at: d.saved_at, updated_at: d.updated_at, revision: 1 })));
      case "rpc/my_design_space":
        return json(route, 200, { designs: mine.length, bytes: 1, max_designs: 200, max_bytes: 20971520 });
      case "rpc/save_design": {
        const id = body.p_id ?? `00000000-0000-4000-8000-${String(++svc.n).padStart(12, "0")}`;
        svc.designs.push({ who, id, name: body.p_name, source: body.p_source, body: body.p_body, saved_at: body.p_saved_at, updated_at: now });
        return json(route, 200, { status: "saved", id, revision: 1, updated_at: now });
      }
      case "rpc/my_settings":
        return json(route, 200, { keep: true, revision: 0, settings: {}, ...svc.settings.get(who) });
      case "rpc/save_settings": {
        const revision = (svc.settings.get(who)?.revision ?? 0) + 1;
        svc.settings.set(who, { revision, settings: body.p_settings });
        return json(route, 200, { status: "saved", revision });
      }
      case "rpc/my_shares":
        return json(route, 200, svc.shares.filter((s) => s.who === who).map((s) => ({ id: s.id, name: s.name, picture: null, bytes: 1, created_at: s.at, removed_at: null })));
      case "rpc/share_design": {
        const id = `10000000-0000-4000-8000-${String(++svc.n).padStart(12, "0")}`;
        svc.shares.push({ who, id, name: body.p_name, at: now });
        return json(route, 200, { status: "shared", id, created_at: now });
      }
      default:
        return json(route, 404, {});
    }
  };
  /** The settings kept in `who`'s account, as text. */
  svc.settingsOf = (who) => JSON.stringify(svc.settings.get(who)?.settings ?? {});
  return svc;
}

async function openPage(svc, search = "") {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.route(`${SERVICE}/**`, svc.handle);
  return { context, page: await newTab(context, search) };
}

async function newTab(context, search = "") {
  const page = await context.newPage();
  listenErrors(page, errors);
  await page.goto(URL_ + search);
  await page.waitForSelector("#account-open", { state: "attached" });
  return page;
}

const until = (page, fn, arg, what, timeout = 20_000) =>
  page.waitForFunction(fn, arg, { timeout }).catch(() => {
    throw new Error(`${what}: not within ${timeout / 1000} s`);
  });
const buttonSays = (page, words) => until(page, (w) => document.getElementById("account-open")?.textContent === w, words, `the account button says ${words}`);
const isOpen = (page, id) => page.evaluate((i) => document.getElementById(i)?.open === true, id);
const closeAll = (page) => page.evaluate(() => document.querySelectorAll("dialog[open]").forEach((d) => d.close()));

async function signIn(page, svc, who) {
  svc.next = who;
  await closeAll(page);
  await page.click("#account-open");
  await page.click("#account .account-google");
  await buttonSays(page, PEOPLE[who].name.split(" ")[0]);
}

async function signOut(page) {
  await closeAll(page);
  await page.click("#account-open");
  await page.click("#account .account-action:text('Sign out')");
  await buttonSays(page, "Sign in");
  await closeAll(page);
}

/** The service ends ada's session, and the page finds out by asking it something. */
async function sessionEnds(page, svc) {
  svc.end("ada");
  await page.evaluate(() => dispatchEvent(new Event("online")));
  await buttonSays(page, "Sign in");
}

const PRESETS = "spindlelabs.slice.presets";
const setPreset = (page, name) =>
  page.evaluate(([key, n]) => localStorage.setItem(key, JSON.stringify({ version: 1, presets: [{ id: n, name: n, updatedAt: "2026-12-21T00:00:00Z", settings: {} }] })), [PRESETS, name]);
const settingsReach = async (svc, who, name) => {
  for (const end = Date.now() + 25_000; Date.now() < end; await new Promise((r) => setTimeout(r, 200))) if (svc.settingsOf(who).includes(name)) return;
  assert.fail(`${who}'s account never got ${name}: ${svc.settingsOf(who)}`);
};
/** What this browser keeps for whoever is signed in, without the ids. */
const keptHere = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => /^spindle\.account\./.test(k)).map((k) => k.replace(/[0-9a-f-]{36}/, "<id>")).sort());

await check("a session the service ended leaves what Sign out leaves, and the next person's settings stay theirs", async () => {
  const left = {};
  for (const how of ["sign out", "ended"]) {
    const svc = fakeService();
    const { context, page } = await openPage(svc);
    await signIn(page, svc, "ada");
    await setPreset(page, "ADA-1");
    await settingsReach(svc, "ada", "ADA-1");
    if (how === "ended") await sessionEnds(page, svc);
    else await signOut(page);
    // The note of which projects were here is written a moment after the button changes.
    await until(page, () => Object.keys(localStorage).some((k) => k.startsWith("spindle.account.designs-away/")), null, "the projects here are noted");
    left[how] = await keptHere(page);
    if (how === "ended") {
      await signIn(page, svc, "ben");
      // Once ben's first look at the account is done: what was here before it counts as someone else's and stays here.
      await until(page, (id) => Object.keys(localStorage).some((k) => k.startsWith("spindle.account.settings") && k.endsWith(id)), PEOPLE.ben.id, "ben's settings looked at");
      await setPreset(page, "BENS-OWN");
      await settingsReach(svc, "ben", "BENS-OWN");
      await signOut(page);
      await signIn(page, svc, "ada");
      await page.waitForTimeout(6000); // past the settings' own look (5 s), so a wrong send has had its chance
      assert.ok(!svc.settingsOf("ada").includes("BENS-OWN"), `ada's account: ${svc.settingsOf("ada")}`);
    }
    await context.close();
  }
  assert.deepEqual(left["ended"], left["sign out"]);
});

await check("a setting changed just before the session ended reaches the account at the next sign-in", async () => {
  const svc = fakeService();
  const { context, page } = await openPage(svc);
  await signIn(page, svc, "ada");
  await setPreset(page, "ADA-1");
  await settingsReach(svc, "ada", "ADA-1");
  svc.end("ada");
  await setPreset(page, "ADA-2");
  await sessionEnds(page, svc);
  assert.ok(!svc.settingsOf("ada").includes("ADA-2"));
  await signIn(page, svc, "ada");
  await settingsReach(svc, "ada", "ADA-2");
  await context.close();
});

for (const [name, id, open] of [
  ["My designs", "my-designs", (page) => chooseFile(page, "file-my-designs")],
  ["My links", "my-links", async (page) => (await page.click("#account-open"), await page.click("#account .account-my-links"))],
]) {
  await check(`${name} closes when someone else signs in in another tab, not when the token is new`, async () => {
    const svc = fakeService();
    const { context, page } = await openPage(svc, "?share");
    await signIn(page, svc, "ada");
    await startWithBox(page);
    await closeAll(page);
    await open(page);
    await until(page, (i) => document.getElementById(i)?.open === true, id, `${name} opens`);
    const other = await newTab(context, "?share");
    // A renewed sign-in for the same person: the stored session changes, the person doesn't.
    await other.evaluate(() => {
      const s = JSON.parse(localStorage.getItem("spindle.account.session"));
      localStorage.setItem("spindle.account.session", JSON.stringify({ ...s, expiresAt: s.expiresAt - 1 }));
    });
    await page.waitForTimeout(500);
    assert.equal(await isOpen(page, id), true, "still ada: still open");
    await signOut(other);
    await signIn(other, svc, "ben");
    await buttonSays(page, "Ben");
    assert.equal(await isOpen(page, id), false, "ada's list is closed");
    await context.close();
  });
}

await check("a Share dialog opened for one person makes no link for the next", async () => {
  const svc = fakeService();
  const { context, page } = await openPage(svc, "?share");
  await signIn(page, svc, "ada");
  await startWithBox(page);
  await closeAll(page);
  await chooseFile(page, "file-share");
  await page.waitForSelector("#share-make", { state: "visible" });
  const other = await newTab(context, "?share");
  // Held open whatever closes it, as when this tab hears of the other tab's sign-in late.
  await page.evaluate(() => document.getElementById("share").addEventListener("close", (e) => e.target.showModal()));
  await signOut(other);
  await signIn(other, svc, "ben");
  await until(page, () => document.getElementById("share").open, null, "the dialog is held open");
  await page.click("#share-make");
  await until(page, () => /someone else is signed in/i.test(document.getElementById("share-status").textContent), null, "the dialog says why");
  assert.deepEqual(svc.shares, []);
  await context.close();
});

await check("no page errors", async () => assert.deepEqual(errors, []));

await browser.close();
await new Promise((r) => server.httpServer.close(r));
process.exit(failed ? 1 : 0);
