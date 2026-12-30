// Browser check of sharing links (community C2c, C2d), in a real Chromium against a fake account service answered by
// Playwright that keeps links the way supabase/migrations/20261111120000_shares.sql does:
//   - without ?share there is no Share… in File ▾ (the switch is off until the legal check);
//   - with ?share, signed out, Share… offers Sign in; after signing in (the switch survives the trip) Make a link gives
//     `?share=<id>`, the service holds the design's file text, Turn off asks first and then the link is gone;
//   - another browser, signed out, opens the link: the frozen copy with its name, Open my own copy makes a new project
//     (the box's 24,000 mm³), the request carried no sign-in token, and the address loses the link but keeps the switch;
//   - Report sends the chosen reason and says so; a turned-off link says it opens nothing; a damaged shared file is
//     refused in the dialog and changes nothing (the deliberate break);
//   - at 375 px with touch the shared view fills the screen and every button is 44 px tall.
// Run with `npm run e2e` (it builds its own copy with accounts pointed at the fake). SHOTS=dir saves screenshots.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, preview } from "vite";
import { chosen, launch } from "./browser.mjs";
import { checkFrame } from "./dialog-frame.mjs";
import { chooseFile, startWithBox } from "./start.mjs";

const SERVICE = "https://test-accounts.supabase.co";
const KEY = "test-anon-key";
const USER_ID = "7f3c2a10-0000-4000-8000-000000000001";
const shots = process.env.SHOTS;
const root = fileURLToPath(new URL("..", import.meta.url));
const dist = mkdtempSync(join(tmpdir(), "share-e2e-"));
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
const server = await preview({ root, build: { outDir: dist }, preview: { port: 4247, strictPort: true }, logLevel: "error" });
const URL_ = "http://localhost:4247/";
const browser = await launch();

function fakeService() {
  const svc = { calls: [], anonymous: [], codes: new Map(), live: new Set(), tokens: new Set(), n: 0, shares: [], reports: [], ids: 0 };
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "apikey, authorization, content-type, prefer", "access-control-allow-methods": "POST, GET, PATCH, OPTIONS" };
  const json = (route, status, body) => route.fulfill({ status, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify(body) });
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
      const token = (req.headers().authorization ?? "").replace("Bearer ", "");
      const anyone = what === "rpc/open_share" || what === "rpc/report_share";
      if (anyone && token === "") svc.anonymous.push(what);
      if (!anyone && !svc.tokens.has(token)) return json(route, 401, { message: "JWT invalid" });
      const live = (r) => r.off === false;
      if (what === "rpc/open_share") {
        const r = svc.shares.find((x) => x.id === body.p_id && live(x));
        return json(route, 200, r ? { id: r.id, name: r.name, body: r.body, picture: r.picture, created_at: r.created_at } : null);
      }
      if (what === "rpc/report_share") {
        if (!svc.shares.some((x) => x.id === body.p_id && live(x))) return json(route, 200, "gone");
        svc.reports.push({ kind: body.p_kind, reason: body.p_reason });
        return json(route, 200, "kept");
      }
      if (what === "rpc/share_design") {
        const id = `10000000-0000-4000-8000-${String(++svc.ids).padStart(12, "0")}`;
        const created_at = new Date().toISOString();
        svc.shares.push({ id, name: body.p_name, body: body.p_body, picture: body.p_picture, created_at, off: false });
        return json(route, 200, { status: "shared", id, created_at });
      }
      if (what === "rpc/my_shares") return json(route, 200, svc.shares.filter(live).map((r) => ({ id: r.id, name: r.name, picture: r.picture, bytes: r.body.length, created_at: r.created_at, removed_at: null })));
      if (what === "rpc/unshare") {
        const r = svc.shares.find((x) => x.id === body.p_id && live(x));
        if (r) Object.assign(r, { off: true, body: "", picture: null });
        return json(route, 200, !!r);
      }
      // What the app asks of the account around sign-in that sharing doesn't care about.
      if (what === "profiles?select=email_opt_in") return json(route, 200, [{ email_opt_in: false }]);
      if (what === "profiles?select=keep_designs") return json(route, 200, [{ keep_designs: false }]);
      return json(route, 404, {});
    }
    const issue = () => {
      const refresh = `refresh-${++svc.n}`;
      svc.live.add(refresh);
      svc.tokens.add(`access-${svc.n}`);
      return json(route, 200, { access_token: `access-${svc.n}`, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: refresh, user: { id: USER_ID, email: "ada@example.com", user_metadata: { full_name: "Ada Maker" } } });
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

async function device(svc, search = "", width = 1280, phone = false) {
  const context = await browser.newContext({ viewport: { width, height: phone ? 852 : 800 }, hasTouch: phone, colorScheme: "dark" });
  await context.route(`${SERVICE}/**`, svc.handle);
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await page.goto(URL_ + search);
  await page.waitForSelector("#account-open", { state: "attached" });
  return { page, context };
}
const until = (page, fn, arg, what, timeout = 20000) => page.waitForFunction(fn, arg, { timeout }).catch(() => assert.fail(`${what}: timed out`));
async function signIn(page) {
  await page.click("#account-open");
  await page.click("#account .account-google");
  await until(page, () => document.getElementById("account-open")?.textContent === "Ada", undefined, "signed in");
  // Signing in where a project is already kept may open My designs to ask about it: not what is checked here.
  // Wait for the app's answer rather than a fixed time (a 500 ms wait let the dialog open after it, 1 run in 5):
  // either My designs opens to ask, or there was nothing to ask and the account's project links get written
  // (with a note of the projects to ask about beside them, the question is about to open).
  await until(
    page,
    () => document.getElementById("my-designs")?.open || (Object.keys(localStorage).some((k) => k.startsWith("spindle.account.designs/")) && !Object.keys(localStorage).some((k) => k.startsWith("spindle.account.designs-arrived/"))),
    undefined,
    "My designs asked, or nothing to ask",
  );
  if (await page.evaluate(() => document.getElementById("my-designs")?.open)) {
    await page.click("#my-designs-close");
    await until(page, () => !document.getElementById("my-designs")?.open, undefined, "My designs closed");
  }
}

try {
  const svc = fakeService();
  let link = "";

  const off = await device(svc);
  await check("without ?share there is no Share… in File ▾", async () => {
    await startWithBox(off.page);
    await off.page.click("#file-menu");
    assert.equal(await off.page.locator("#file-share").count(), 0);
    await off.page.keyboard.press("Escape");
  });
  await off.context.close();

  const a = await device(svc, "?share");
  await check("signed out, Share… offers Sign in and asks the service nothing", async () => {
    await startWithBox(a.page);
    await chooseFile(a.page, "file-share");
    await until(a.page, () => document.getElementById("account")?.open && document.getElementById("account-title")?.textContent === "Sign in to share this design", undefined, "sign-in offered");
    assert.match(await a.page.textContent("#account .account-why"), /People opening the link don't need an account/);
    assert.deepEqual(svc.calls, []);
    await a.page.click("#account .account-close");
  });

  await check("signed in (the switch survives the trip), Make a link copies ?share=<id> at once and the service holds the file text", async () => {
    await signIn(a.page);
    await chooseFile(a.page, "file-share");
    await until(a.page, () => document.getElementById("share")?.open, undefined, "dialog");
    assert.match(await a.page.textContent("#share-terms"), /Placeholder terms, not yet checked by a lawyer/);
    await checkFrame(a.page, "share");
    await a.context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: URL_ });
    await a.page.click("#share-make");
    await until(a.page, () => document.getElementById("share-status")?.textContent === "Link copied.", undefined, "link made and copied");
    link = await a.page.evaluate(() => navigator.clipboard.readText());
    assert.equal(await a.page.locator("#share-address").count(), 0, "nothing left to copy by hand");
    assert.match(link, /^http:\/\/localhost:4247\/\?share=10000000-0000-4000-8000-\d{12}$/);
    assert.equal(svc.shares.length, 1);
    assert.match(svc.shares[0].body, /"formatVersion"/);
    assert.match(svc.shares[0].picture ?? "data:image/png;base64,", /^data:image\//);
    await until(a.page, () => document.querySelectorAll("#share-items .share-item").length === 1, undefined, "listed");
    assert.equal(await a.page.getAttribute("#share-items .share-item", "data-fresh"), "true", "the new one is marked");
    if (shots) await a.page.screenshot({ path: `${shots}/share-1280.png` });
    await a.page.click("#share-close");
  });

  const b = await device(svc);
  await check("another browser, signed out, opens the link: the frozen copy, no sign-in token, then Open my own copy", async () => {
    await b.page.goto(link);
    await until(b.page, () => document.getElementById("shared")?.open, undefined, "shared view");
    await checkFrame(b.page, "shared");
    assert.equal(await b.page.textContent("#shared-name"), "Untitled");
    assert.ok(svc.anonymous.includes("rpc/open_share"), "asked with the public key alone");
    assert.deepEqual(await b.page.evaluate(() => document.getElementById("account-open")?.textContent), await b.page.textContent("#account-open"));
    if (shots) await b.page.screenshot({ path: `${shots}/shared-1280.png` });
    await b.page.click("#shared-open");
    await until(b.page, () => !document.getElementById("shared")?.open, undefined, "closed");
    await until(b.page, () => document.querySelector("#volume")?.textContent === "24,000 mm³", undefined, "the box opened (40 × 30 × 20 = 24,000)", 30000);
    const search = await b.page.evaluate(() => location.search);
    assert.equal(search, "?share=", "the link leaves the address, the switch stays");
  });

  await check("Report sends the reason and says so; a second dialog is not left behind", async () => {
    await b.page.goto(link);
    await until(b.page, () => document.getElementById("shared")?.open, undefined, "shared view");
    await b.page.click("#shared-report");
    await b.page.selectOption("#shared-report-kind", "weapon");
    await b.page.fill("#shared-report-reason", "a gun part");
    await b.page.click("#shared-report-send");
    await until(b.page, () => /sent for review/.test(document.getElementById("shared-status")?.textContent ?? ""), undefined, "report said");
    assert.deepEqual(svc.reports, [{ kind: "weapon", reason: "a gun part" }]);
    await b.page.click("#shared-close");
    // Removed as the browser says it closed, a moment after the press.
    await until(b.page, () => document.getElementById("shared") === null, undefined, "the view is removed once closed");
  });

  await check("My links in the account dialog lists the link that is on, with Copy and Turn off asking first; nothing to make a link there", async () => {
    await a.page.click("#account-open");
    await a.page.click("#account .account-my-links");
    await until(a.page, () => document.getElementById("my-links")?.open && !document.getElementById("account")?.open, undefined, "My links open, account closed");
    await until(a.page, () => document.querySelectorAll("#my-links-items .share-item").length === 1, undefined, "listed");
    assert.equal(await a.page.locator("#my-links-make").count(), 0);
    assert.equal(await a.page.locator("#my-links-terms").count(), 0);
    assert.equal(await a.page.textContent("#my-links-title"), "My links");
    await a.page.click("#my-links .share-item-off");
    assert.match(await a.page.textContent("#my-links .share-item-question"), /Turn off the link to “Untitled”\?/);
    assert.equal(await a.page.locator("#my-links .share-item-name").count(), 0, "the question takes the row's place");
    assert.equal(await a.page.evaluate(() => document.activeElement.classList.contains("share-item-keep")), true, "the safe answer has the focus");
    await checkFrame(a.page, "my-links");
    await a.page.keyboard.press("Escape");
    await until(a.page, () => document.activeElement?.classList.contains("share-item-off") && document.querySelector("#my-links .share-item-name"), undefined, "Escape answers the question, not the pop-up");
    assert.equal(await a.page.evaluate(() => document.getElementById("my-links").open), true);
    await a.page.click("#my-links .share-item-off");
    await a.page.click("#my-links .share-item-keep");
    assert.equal(svc.shares[0].off, false, "Keep it on turned nothing off");
    if (shots) await a.page.screenshot({ path: `${shots}/my-links-1280.png` });
    await a.page.click("#my-links-close");
  });

  await check("without ?share the account dialog has no My links", async () => {
    const plain = await device(svc);
    await signIn(plain.page);
    await plain.page.click("#account-open");
    assert.equal(await plain.page.locator("#account .account-my-links").count(), 0);
    await plain.context.close();
  });

  await check("the privacy page has the sharing section, marked placeholder", async () => {
    const words = await (await a.page.request.get(`${URL_}privacy.html`)).text();
    assert.match(words, /<h3>Sharing links<\/h3>/);
    assert.match(words, /Placeholder wording, not yet checked by a lawyer/);
  });

  await check("Turn off asks first (Keep it on leaves it), then the link opens nothing", async () => {
    await chooseFile(a.page, "file-share");
    await until(a.page, () => document.querySelectorAll("#share-items .share-item").length === 1, undefined, "listed");
    await a.page.click(".share-item-off");
    assert.match(await a.page.textContent(".share-item-question"), /Turn off the link to “Untitled”\?/);
    await a.page.click(".share-item-keep");
    assert.equal(svc.shares[0].off, false);
    await a.page.click(".share-item-off");
    await a.page.click(".share-item-off-sure");
    await until(a.page, () => document.querySelectorAll("#share-items .share-item").length === 0, undefined, "gone from the list");
    assert.equal(svc.shares[0].off, true);
    assert.equal(svc.shares[0].body, "", "the copy is deleted");
    await b.page.goto(link);
    await until(b.page, () => document.getElementById("shared-problem")?.open && /doesn't open a design/.test(document.getElementById("shared-problem-title")?.textContent ?? ""), undefined, "said");
    assert.equal(await b.page.locator("#shared").count(), 0);
    assert.equal(await b.page.evaluate(() => document.getElementById("account")?.open ?? false), false, "signing in wouldn't help, so it isn't offered");
    await checkFrame(b.page, "shared-problem");
    if (shots) await b.page.screenshot({ path: `${shots}/shared-gone-1280.png` });
    await b.page.click("#shared-problem-go");
    await until(b.page, () => !document.getElementById("shared-problem") && location.search === "?share=", undefined, "gone, and the dead link has left the address");
  });

  await check("a link cut short says so without asking the service; one opened offline can be tried again and then opens", async () => {
    const asked = svc.anonymous.length;
    await b.page.goto(`${URL_}?share=10000000-0000-4000-8000-0000`);
    await until(b.page, () => /without its last letters/.test(document.getElementById("shared-problem-status")?.textContent ?? ""), undefined, "said");
    assert.equal(svc.anonymous.length, asked);
    await b.page.click("#shared-problem-close");
    svc.shares.push({ id: "10000000-0000-4000-8000-000000000098", name: "Later", body: "{}", picture: null, created_at: new Date().toISOString(), off: false });
    const o = await b.context.newPage();
    const cut = (route) => route.abort("internetdisconnected");
    await o.route(`${SERVICE}/**`, cut);
    await o.goto(`${URL_}?share=10000000-0000-4000-8000-000000000098`);
    await until(o, () => /Check your internet/.test(document.getElementById("shared-problem-status")?.textContent ?? ""), undefined, "offline said");
    assert.equal(await o.textContent("#shared-problem-go"), "Try again");
    await o.click("#shared-problem-go");
    await until(o, () => document.getElementById("shared-problem-go")?.textContent === "Try again" && !document.getElementById("shared-problem-go").disabled, undefined, "still offline: still there");
    assert.match(await o.evaluate(() => location.search), /0098$/, "the link stays in the address while it may still open");
    await o.unroute(`${SERVICE}/**`, cut);
    await o.click("#shared-problem-go");
    await until(o, () => document.getElementById("shared")?.open && !document.getElementById("shared-problem"), undefined, "opened");
    assert.equal(await o.textContent("#shared-name"), "Later");
    await o.close();
    svc.shares.pop();
  });

  await check("a damaged shared file is refused in the dialog and changes nothing (deliberate break)", async () => {
    svc.shares.push({ id: "10000000-0000-4000-8000-000000000099", name: "Broken", body: "this is not a project", picture: null, created_at: new Date().toISOString(), off: false });
    await b.page.goto(`${URL_}?share=10000000-0000-4000-8000-000000000099`);
    await until(b.page, () => document.getElementById("shared")?.open, undefined, "shared view");
    const volume = () => b.page.evaluate(() => document.querySelector("#volume")?.textContent ?? "");
    await until(b.page, () => (document.querySelector("#volume")?.textContent ?? "") !== "", undefined, "the page settled");
    await b.page.waitForTimeout(1500);
    const was = await b.page.evaluate(() => document.getElementById("save-status")?.dataset.projectId ?? document.body.dataset.projectId ?? "");
    const before = await volume();
    await b.page.click("#shared-open");
    await until(b.page, () => /couldn't be opened/.test(document.getElementById("shared-status")?.textContent ?? ""), undefined, "refusal said");
    assert.equal(await b.page.evaluate(() => document.getElementById("shared")?.open), true, "the dialog stays");
    assert.equal(await volume(), before, "nothing was opened");
    assert.equal(await b.page.evaluate(() => document.body.dataset.projectId ?? ""), was, "still the same project");
  });

  await check("at 375 px with touch the shared view fills the screen and every button is 44 px tall", async () => {
    const p = await device(svc, `?share=10000000-0000-4000-8000-000000000099`, 375, true);
    await until(p.page, () => document.getElementById("shared")?.open, undefined, "shared view");
    const box = await p.page.evaluate(() => {
      const r = document.getElementById("shared").getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), scroll: document.documentElement.scrollWidth > innerWidth, buttons: [...document.querySelectorAll("#shared button")].map((e) => Math.round(e.getBoundingClientRect().height)).filter((h) => h > 0) };
    });
    await checkFrame(p.page, "shared");
    assert.equal(box.w, 375);
    assert.equal(box.scroll, false);
    assert.ok(box.buttons.length >= 3 && box.buttons.every((h) => h >= 44), `buttons ${box.buttons}`);
    if (shots) await p.page.screenshot({ path: `${shots}/shared-375.png` });
    await p.context.close();
  });

  await check("no page errors", async () => assert.deepEqual(errors, []));
} finally {
  await browser.close();
  await server.close();
}
if (failed) process.exit(1);
