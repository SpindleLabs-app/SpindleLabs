// Browser check of live design's way in (LV1e), in real Chromium: two and three people, each their own browser
// context and account, against a fake live server (e2e/live-fake.ts: the SQL functions' answers and Realtime's own
// wire protocol, through the page's real @supabase/realtime-js). Steps (the design itself) are LV1d's and not here.
//   - without ?live: no File entry, no people row, nothing about live asked;
//   - ?live signed out: File > Design live with others… asks to sign in;
//   - Ada starts a session: the panel shows the link, Copy link copies it, the people row appears with her pen;
//   - Sam opens the link signed out: asked to sign in once, the token taken out of the address; back from signing in
//     he is asked "Join or Not now" and is in nowhere until he presses Join (the address alone never joins anyone:
//     security hunt 2026-12-11 C1), then sees Ada and himself; Ada's row shows Sam within a moment;
//   - a reload keeps Ada in as the starter (her link again);
//   - Ada removes Sam (asked once, in place): Sam is told in plain words and his row goes; his link is refused after;
//   - Kim, signed in, opens the link: Not now leaves her out (Ada never sees her, a reload asks nothing); opened again,
//     Join; Ada stops it for everyone: Kim is told it ended; both rows go;
//   - a refusal to start (the testers gate) is said on the panel; ?all turns the switch on;
//   - 375 px with touch: 44 px targets, the row under the view cube clear of the toolbar and the bottom bar, the panel
//     a sheet from the bottom, nothing scrolls sideways.
// Run with `npm run e2e` (it builds its own copy with accounts pointed at the fake). SHOTS=dir saves screenshots in
// both themes and a side-by-side clip of a two-person session (live-two-people.webm).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, preview } from "vite";
import { chosen, launch } from "./browser.mjs";
import { FakeLiveServer } from "./live-fake.ts";

const SERVICE = "https://test-accounts.supabase.co";
const KEY = "test-anon-key";
const USERS = {
  ada: { id: "7f3c2a10-0000-4000-8000-000000000001", name: "Ada Maker", email: "ada@example.com" },
  sam: { id: "7f3c2a10-0000-4000-8000-000000000002", name: "Sam Hill", email: "sam@example.com" },
  kim: { id: "7f3c2a10-0000-4000-8000-000000000003", name: "Kim", email: "kim@example.com" },
};
const shots = process.env.SHOTS;
const root = fileURLToPath(new URL("..", import.meta.url));
const dist = mkdtempSync(join(tmpdir(), "live-e2e-"));
const videos = shots ? mkdtempSync(join(tmpdir(), "live-video-")) : null;
const errors = [];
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
const server = await preview({ root, build: { outDir: dist }, preview: { port: 4936, strictPort: true }, logLevel: "error" });
const URL_ = "http://localhost:4936/";
const browser = await launch();
const live = new FakeLiveServer();
for (const u of Object.values(USERS)) live.testers.add(u.id);

/** The account service for one person: sign-in (as in e2e/friends.mjs), their profile, and the live functions. */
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

/** A browser for `user` at `address`; phone: 375 px with touch. */
async function device(user, address, { phone = false, scheme = "dark", video = false } = {}) {
  const svc = service(user);
  const context = await browser.newContext({
    viewport: { width: phone ? 375 : 1280, height: phone ? 740 : 800 }, hasTouch: phone, colorScheme: scheme,
    ...(video && videos ? { recordVideo: { dir: videos, size: { width: 640, height: 400 } } } : {}),
  });
  if (!phone) await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: URL_ });
  await context.route(`${SERVICE}/**`, svc.handle);
  await context.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) => live.bridge(ws));
  const page = await context.newPage();
  const started = Date.now();
  page.on("pageerror", (e) => errors.push(`${user.name}: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(`${user.name}: ${m.text()}`));
  await page.goto(URL_ + address);
  await page.waitForSelector("#account-open", { state: "attached" });
  return { page, context, svc, user, started };
}
/** What the page shows of live design, said with a timeout so a failure on CI tells why (the row, the panel's words, the notice). */
const liveState = (page) =>
  page.evaluate(() => {
    const el = document.getElementById("live-people");
    const faces = [...(el?.querySelectorAll(".live-faces > .live-avatar") ?? [])].map((f) => f.textContent);
    return JSON.stringify({ row: el ? (el.hidden ? "hidden" : `${el.dataset.dot} ${faces.join(",")}`) : "none", panel: document.getElementById("live-status")?.textContent ?? "", notice: document.querySelector("#app-update")?.textContent ?? "" });
  }).catch((e) => String(e));
const until = (page, fn, arg, what, timeout = 15000) => page.waitForFunction(fn, arg, { timeout }).catch(async () => assert.fail(`${what}: timed out; the page shows ${await liveState(page)}`));
const first = (u) => u.name.split(" ")[0];
async function signIn(x, alreadyOpen = false) {
  const tap = x.phone;
  if (!alreadyOpen) {
    if (tap) await x.page.tap("#menu-toggle");
    await (tap ? x.page.tap("#account-open") : x.page.click("#account-open"));
  }
  await (tap ? x.page.tap("#account .account-google") : x.page.click("#account .account-google"));
  await until(x.page, (n) => document.getElementById("account-open")?.textContent === n, first(x.user), "signed in");
  await x.page.waitForTimeout(300);
  if (await x.page.evaluate(() => document.getElementById("my-designs")?.open)) await x.page.click("#my-designs-close");
}
/** The "Join or Not now" question a link asks (no row yet: not joined), answered with `button` (Join, or Not now). */
async function answerInvite(x, button = "Join") {
  await until(x.page, () => document.querySelector('#app-update[data-kind="live-invite"]') !== null, undefined, "asked to join");
  assert.match(await x.page.textContent("#app-update"), /You were invited to design live with someone\. Join their session\? They will see your name and sign-in email\. Your own designs stay as they are\./);
  assert.equal(await x.page.textContent("#app-update-reload"), "Join");
  assert.equal(await x.page.textContent("#app-update-other"), "Not now");
  assert.equal(await row(x.page), null, "not in any session before the press");
  const sel = button === "Join" ? "#app-update-reload" : "#app-update-other";
  await (x.phone ? x.page.tap(sel) : x.page.click(sel));
}
/** File > Design live with others… */
async function openLive(page, tap = false) {
  await (tap ? page.tap("#file-menu") : page.click("#file-menu"));
  await (tap ? page.tap("#file-live") : page.click("#file-live"));
}
/** The people row as the page shows it: initials in order, who has the pen, the dot. */
const row = (page) =>
  page.evaluate(() => {
    const el = document.getElementById("live-people");
    if (!el || el.hidden) return null;
    const faces = [...el.querySelectorAll(".live-faces > .live-avatar")];
    return { faces: faces.map((f) => f.textContent), pen: faces.filter((f) => f.classList.contains("live-has-pen")).map((f) => f.textContent), dot: el.dataset.dot };
  });
const rowIs = (page, faces, what) => until(page, (want) => {
  const el = document.getElementById("live-people");
  return !!el && !el.hidden && el.dataset.dot === "live" && [...el.querySelectorAll(".live-faces > .live-avatar")].map((f) => f.textContent).join(",") === want;
}, faces.join(","), what);
const rowGone = (page, what) => until(page, () => document.getElementById("live-people")?.hidden !== false, undefined, what);
const notice = (page) => page.evaluate(() => (document.querySelector('#app-update[data-kind="live"]')?.textContent ?? ""));

let ada = null;
let sam = null;
try {
  await check("without ?live: no File entry, no people row, nothing about live asked", async () => {
    const x = await device(USERS.ada, "");
    await signIn(x);
    await x.page.click("#file-menu");
    assert.equal(await x.page.locator("#file-live").count(), 0);
    await x.page.keyboard.press("Escape");
    assert.equal(await x.page.locator("#live-people").count(), 0);
    assert.equal(x.svc.calls.filter((c) => c.includes("live_")).length, 0);
    await x.context.close();
  });

  await check("?all turns the switch on: the File entry is there", async () => {
    const x = await device(USERS.ada, "?all");
    // ?all also opens the home screen: start a project first.
    await x.page.getByRole("button", { name: "New project" }).first().click();
    await x.page.click("#file-menu");
    assert.equal(await x.page.locator("#file-live").count(), 1);
    await x.context.close();
  });

  await check("?live signed out: Design live with others… asks to sign in, and asks nothing else", async () => {
    const x = await device(USERS.ada, "?live");
    await openLive(x.page);
    await until(x.page, () => document.getElementById("account")?.open, undefined, "sign-in dialog");
    assert.match(await x.page.textContent("#account"), /Sign in to design live with others/);
    assert.equal(x.svc.calls.filter((c) => c.includes("live_")).length, 0);
    await x.context.close();
  });

  ada = await device(USERS.ada, "?live", { video: true });
  await signIn(ada);
  let link = "";
  let oldLink = "";

  await check("Ada starts a session: the link, Copy link, and the people row with her pen", async () => {
    assert.equal(await row(ada.page), null, "nothing before a session");
    await openLive(ada.page);
    await until(ada.page, () => document.getElementById("live")?.open, undefined, "panel open");
    assert.match(await ada.page.textContent("#live"), /Start a live session and send its link/);
    if (shots) await ada.page.screenshot({ path: `${shots}/live-start-1280.png` });
    await ada.page.click("#live-start");
    await until(ada.page, () => /^http/.test(document.getElementById("live-link")?.value ?? ""), undefined, "link shown");
    link = await ada.page.inputValue("#live-link");
    assert.match(link, /^http:\/\/localhost:4936\/\?live#live=[0-9a-f]{64}$/);
    assert.equal(await ada.page.textContent("#live-title"), "Live: Untitled");
    await ada.page.click("#live-copy");
    await until(ada.page, () => document.getElementById("live-copy")?.textContent === "Copied", undefined, "Copied");
    assert.equal(await ada.page.evaluate(() => navigator.clipboard.readText()), link);
    await rowIs(ada.page, ["AM"], "Ada's row");
    assert.deepEqual((await row(ada.page)).pen, ["AM"]);
    if (shots) await ada.page.screenshot({ path: `${shots}/live-started-1280.png` });
    await ada.page.click("#live-close");
  });

  sam = await device(USERS.sam, link.slice(URL_.length), { video: true });
  sam.phone = false;

  await check("Sam opens the link signed out: asked to sign in once, the token out of the address; then asked, and in only on Join", async () => {
    await until(sam.page, () => document.getElementById("account")?.open, undefined, "sign-in dialog");
    assert.match(await sam.page.textContent("#account"), /You were invited to design live/);
    assert.doesNotMatch(sam.page.url(), /live=[0-9a-f]/, "the token is out of the address");
    assert.equal(new URL(sam.page.url()).search, "?live", "the switch stays");
    if (shots) await sam.page.screenshot({ path: `${shots}/live-join-sign-in-1280.png` });
    await signIn(sam, true);
    // Signed in, he is asked first; Ada sees nobody new meanwhile.
    await until(sam.page, () => document.querySelector('#app-update[data-kind="live-invite"]') !== null, undefined, "asked to join");
    await sam.page.waitForTimeout(500);
    await rowIs(ada.page, ["AM"], "Ada still alone before Sam presses Join");
    if (shots) await sam.page.screenshot({ path: `${shots}/live-join-ask-1280.png` });
    const t0 = Date.now();
    await answerInvite(sam);
    await rowIs(sam.page, ["AM", "SH"], "Sam's row");
    console.log(`  joined ${Date.now() - t0} ms after the Join tap (fake service, same machine)`);
    assert.deepEqual((await row(sam.page)).pen, ["AM"]);
    await rowIs(ada.page, ["AM", "SH"], "Ada sees Sam");
    if (shots) {
      await ada.page.screenshot({ path: `${shots}/live-two-ada-1280.png` });
      await sam.page.screenshot({ path: `${shots}/live-two-sam-1280.png` });
    }
  });

  await check("Sam's panel: no link, no Remove, Leave session; Ada's: Sam with Remove", async () => {
    await sam.page.click("#live-people-open");
    await until(sam.page, () => document.getElementById("live")?.open, undefined, "Sam's panel");
    assert.equal(await sam.page.isVisible("#live-link"), false);
    assert.equal(await sam.page.locator("#live .live-remove").count(), 0);
    assert.equal(await sam.page.textContent("#live-end"), "Leave session");
    assert.match(await sam.page.textContent("#live-list"), /Ada Maker \(started it, has the pen\)/);
    assert.match(await sam.page.textContent("#live-list"), /Sam Hill \(you\)/);
    await sam.page.click("#live-close");
    await ada.page.click("#live-people-open");
    assert.equal(await ada.page.textContent("#live-here"), "Here now (2)");
    assert.equal(await ada.page.locator("#live .live-remove").count(), 1);
    await ada.page.click("#live-close");
  });

  await check("a reload keeps Ada in as the starter, with her link", async () => {
    await ada.page.reload();
    await rowIs(ada.page, ["AM", "SH"], "Ada back");
    await ada.page.click("#live-people-open");
    assert.equal(await ada.page.inputValue("#live-link"), link);
    await ada.page.click("#live-close");
  });

  await check("Ada removes Sam (asked once, in place): Sam is told, his row goes, and the link refuses him", async () => {
    await ada.page.click("#live-people-open");
    await ada.page.click("#live .live-remove");
    assert.match(await ada.page.textContent("#live-ask"), /Remove Sam Hill\? They can't join again with this link\./);
    if (shots) await ada.page.screenshot({ path: `${shots}/live-remove-ask-1280.png` });
    await ada.page.click("#live-ask-yes");
    await until(ada.page, () => document.getElementById("live-here")?.textContent === "Here now (1)", undefined, "Sam gone from Ada's list");
    await rowGone(sam.page, "Sam's row gone");
    await until(sam.page, () => /You were removed from this session\./.test(document.querySelector('#app-update[data-kind="live"]')?.textContent ?? ""), undefined, "Sam told");
    await rowIs(ada.page, ["AM"], "Ada alone");
    await ada.page.click("#live-close");
    await sam.page.click('#app-update[data-kind="live"] button');
    assert.equal(await notice(sam.page), "", "the notice gone");
    await sam.page.goto(link); // the same page with a new fragment: no reload, asked in place
    await answerInvite(sam);
    await until(sam.page, () => /You were removed from this session\./.test(document.querySelector('#app-update[data-kind="live"]')?.textContent ?? ""), undefined, "refused again");
    assert.equal(await row(sam.page), null);
    // The session has a new link now (security hunt 2026-12-11): Ada's panel shows it, and the old one lets in nobody new.
    await ada.page.click("#live-people-open");
    const fresh = await ada.page.inputValue("#live-link");
    assert.notEqual(fresh, link, "a new link after a removal");
    assert.match(fresh, /#live=[0-9a-f]{64}$/);
    await ada.page.click("#live-close");
    oldLink = link;
    link = fresh;
  });

  const kim = await device(USERS.kim, "?live");
  await signIn(kim);

  await check("Kim opens the old link: asked, then refused (it lets in nobody new since Sam was removed)", async () => {
    await kim.page.goto(oldLink);
    await answerInvite(kim);
    await until(kim.page, () => /This live session has ended, or the link isn't complete\./.test(document.querySelector('#app-update[data-kind="live"]')?.textContent ?? ""), undefined, "the old link refused");
    assert.equal(await row(kim.page), null);
    await rowIs(ada.page, ["AM"], "Ada never sees Kim");
    await kim.page.click('#app-update[data-kind="live"] button');
  });

  await check("Kim opens the link signed in: Not now leaves her out, a reload asks nothing; opened again, Join", async () => {
    await kim.page.goto(link);
    await answerInvite(kim, "Not now");
    assert.equal(await kim.page.locator('#app-update[data-kind="live-invite"]').count(), 0, "the question gone");
    await kim.page.waitForTimeout(800);
    assert.equal(await row(kim.page), null, "Kim in no session");
    await rowIs(ada.page, ["AM"], "Ada never sees Kim");
    await kim.page.reload();
    await until(kim.page, (n) => document.getElementById("account-open")?.textContent === n, first(kim.user), "still signed in");
    await kim.page.waitForTimeout(800);
    assert.equal(await kim.page.locator('#app-update[data-kind="live-invite"]').count(), 0, "nothing asked after a reload");
    assert.equal(await row(kim.page), null, "and nothing joined");
    await kim.page.goto(link);
    await answerInvite(kim);
    await rowIs(kim.page, ["AM", "K"], "Kim in");
  });

  await check("Kim in by the link, Ada stops it for everyone: Kim is told it ended; both rows go", async () => {
    await rowIs(kim.page, ["AM", "K"], "Kim in");
    await rowIs(ada.page, ["AM", "K"], "Ada sees Kim");
    await ada.page.click("#live-people-open");
    await ada.page.click("#live-end");
    assert.match(await ada.page.textContent("#live-ask"), /Stop the live session for everyone\?/);
    await ada.page.click("#live-ask-yes");
    await until(ada.page, () => document.getElementById("live-title")?.textContent === "Design live with others", undefined, "Ada's panel back to the start");
    await rowGone(ada.page, "Ada's row gone");
    await rowGone(kim.page, "Kim's row gone");
    await until(kim.page, () => /This live session has ended\./.test(document.querySelector('#app-update[data-kind="live"]')?.textContent ?? ""), undefined, "Kim told");
    await ada.page.click("#live-close");
  });

  await check("Kim signs out while in a session: out of it at once, told why; Ada sees Kim go", async () => {
    await openLive(ada.page);
    await ada.page.click("#live-start");
    // The new session's own link, never the last one's: an old link read here sent Kim to a session already stopped
    // ("Kim in again: timed out" on CI under load). The panel now empties the field between sessions too.
    await until(ada.page, (old) => {
      const v = document.getElementById("live-link")?.value ?? "";
      return (/^https?:/.test(v) && v !== old) || document.getElementById("live-status")?.textContent;
    }, link, "a new link");
    assert.equal(await ada.page.textContent("#live-status"), "", "no refusal");
    const again = await ada.page.inputValue("#live-link");
    assert.notEqual(again, link, "the new session's link");
    await ada.page.click("#live-close");
    await kim.page.goto(again);
    await answerInvite(kim);
    await rowIs(kim.page, ["AM", "K"], "Kim in again");
    await rowIs(ada.page, ["AM", "K"], "Ada sees Kim again");
    await kim.page.click("#account-open");
    await kim.page.click("#account .account-action:text-is('Sign out')");
    await rowGone(kim.page, "Kim's row gone");
    await until(kim.page, () => /You signed out, so you left the live session\./.test(document.querySelector('#app-update[data-kind="live"]')?.textContent ?? ""), undefined, "Kim told");
    await rowIs(ada.page, ["AM"], "Ada alone again");
    await ada.page.click("#live-people-open");
    await ada.page.click("#live-end");
    await ada.page.click("#live-ask-yes");
    await rowGone(ada.page, "Ada's row gone");
    await ada.page.click("#live-close");
  });

  await check("a refusal to start is said on the panel (the testers gate)", async () => {
    live.startAnswer = "off";
    await openLive(ada.page);
    await ada.page.click("#live-start");
    await until(ada.page, () => /isn't switched on for your account yet/.test(document.getElementById("live-status")?.textContent ?? ""), undefined, "refusal said");
    assert.equal(await row(ada.page), null);
    await ada.page.click("#live-close");
    assert.equal(await notice(ada.page), "", "said once, on the panel");
  });

  await check("light theme: the panel and the row (screenshots)", async () => {
    const x = await device(USERS.ada, "?live", { scheme: "light" });
    await signIn(x);
    await openLive(x.page);
    await x.page.click("#live-start");
    await rowIs(x.page, ["AM"], "row");
    if (shots) await x.page.screenshot({ path: `${shots}/live-started-light-1280.png` });
    const ink = await x.page.evaluate(() => getComputedStyle(document.querySelector("#live-people .live-avatar")).color);
    assert.equal(ink, "rgb(255, 255, 255)", "white initials in both themes");
    await x.page.click("#live-end");
    await x.page.click("#live-ask-yes");
    await x.context.close();
  });

  await check("375 px with touch: 44 px targets, the row clear of the toolbar, cube and bottom bar (amber words too), the panel a bottom sheet saying just you", async () => {
    for (const scheme of ["dark", "light"]) {
      const x = await device(USERS.ada, "?live", { phone: true, scheme });
      x.phone = true;
      await signIn(x);
      await openLive(x.page, true);
      await until(x.page, () => document.getElementById("live")?.open, undefined, "panel");
      if (shots) await x.page.screenshot({ path: `${shots}/live-start-375-${scheme}.png` });
      await x.page.tap("#live-start");
      await until(x.page, () => /^http/.test(document.getElementById("live-link")?.value ?? ""), undefined, "link");
      // Measured once the panel's 200 ms rise has ended: a fast answer read it mid-rise, 4 px low (744, merge queue 11 Dec).
      await x.page.evaluate(() => Promise.all(document.getElementById("live").getAnimations().map((a) => a.finished)));
      const sheet = await x.page.evaluate(() => {
        const r = document.getElementById("live").getBoundingClientRect();
        const small = [...document.querySelectorAll("#live button:not([hidden]), #live input")].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 44).map((b) => b.id || b.className);
        return { bottom: Math.round(r.bottom), left: r.left, width: r.width, small, wide: document.documentElement.scrollWidth };
      });
      assert.equal(sheet.bottom, 740, "a sheet on the bottom edge");
      assert.equal(sheet.width, 375);
      assert.deepEqual(sheet.small, [], "every target 44 px tall");
      assert.equal(sheet.wide, 375, "nothing scrolls sideways");
      // Alone in the session (LV2d): the panel says what to do next, in full on the sheet.
      const alone = await x.page.evaluate(() => {
        const a = document.getElementById("live-alone"), r = a.getBoundingClientRect();
        return { words: a.textContent, shown: !a.hidden && r.height > 0, inside: r.right <= 375 && r.left >= 0 };
      });
      assert.deepEqual(alone, { words: "Just you so far. Copy the link and send it to someone to design together.", shown: true, inside: true });
      if (shots) await x.page.screenshot({ path: `${shots}/live-started-375-${scheme}.png` });
      await x.page.tap("#live-close");
      await rowIs(x.page, ["AM"], "row");
      const place = await x.page.evaluate(() => {
        const box = (el) => (el ? el.getBoundingClientRect() : null);
        const r = box(document.getElementById("live-people"));
        const overlaps = (a, b) => !!a && !!b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        const others = ["#toolbar", ".view-cube", "#panel-toggles", "#browser-toggle", "#properties-toggle", "#start-hint", "#timeline", ".view-controls", "#undo-redo"].map((s) => [s, box(document.querySelector(s))]);
        return { h: r.height, right: Math.round(375 - r.right), hits: others.filter(([, b]) => overlaps(r, b)).map(([s]) => s), wide: document.documentElement.scrollWidth };
      });
      // The widest the row gets (LV2d): an amber dot's words, "Catching up…", beside it. The fake service never falls
      // behind, so the words are put in by hand here (packages/ui live-people.test.ts tests when they show).
      const amber = await x.page.evaluate(() => {
        const w = document.getElementById("live-dot-words");
        const [text, hidden] = [w.textContent, w.hidden];
        Object.assign(w, { textContent: "Catching up…", hidden: false });
        const r = document.getElementById("live-people").getBoundingClientRect();
        const others = ["#toolbar", ".view-cube", "#panel-toggles", "#browser-toggle", "#properties-toggle", "#start-hint"].map((s) => [s, document.querySelector(s)?.getBoundingClientRect()]);
        const hits = others.filter(([, b]) => b && b.width > 0 && r.left < b.right && b.left < r.right && r.top < b.bottom && b.top < r.bottom).map(([s]) => s);
        const out = { left: Math.round(r.left), right: Math.round(r.right), oneLine: r.height < 60, hits, wide: document.documentElement.scrollWidth };
        Object.assign(w, { textContent: text, hidden });
        return out;
      });
      assert.ok(amber.left >= 0 && amber.oneLine, `the row with its words fits on one line: ${JSON.stringify(amber)}`);
      assert.deepEqual(amber.hits, [], `the row with its words clear of the toolbar, cube, toggles and start card: ${JSON.stringify(amber)}`);
      assert.equal(amber.wide, 375);
      assert.ok(place.h >= 44, `row ${place.h} px tall`);
      assert.deepEqual(place.hits, [], "clear of the toolbar, cube, panel toggles, start card and bottom bar");
      assert.equal(place.wide, 375);
      if (shots) await x.page.screenshot({ path: `${shots}/live-row-375-${scheme}.png` });
      await x.page.tap("#live-people-open");
      await x.page.tap("#live-end");
      await x.page.tap("#live-ask-yes");
      await rowGone(x.page, "stopped");
      await x.context.close();
    }
  });

  assert.deepEqual(errors, [], "no page errors");
  for (const x of [ada, sam, kim]) await x.context.close();
} catch (e) {
  failed = true;
  console.log(`FAIL ${(e.stack ?? String(e)).split("\n").join("\n  ")}`);
} finally {
  await browser.close();
  server.httpServer.close();
}

// The clip: Ada's and Sam's windows side by side, from when Sam's window opened.
if (videos && !failed) {
  try {
    const [a, b] = await Promise.all([ada.page.video().path(), sam.page.video().path()]);
    const skip = ((sam.started - ada.started) / 1000).toFixed(2);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", skip, "-i", a, "-i", b, "-filter_complex", "hstack=inputs=2", "-shortest", `${shots}/live-two-people.webm`]);
  } catch (e) {
    console.log(`no clip: ${e.message}`);
  }
}
if (errors.length) console.log(errors.join("\n"));
process.exit(failed ? 1 : 0);
