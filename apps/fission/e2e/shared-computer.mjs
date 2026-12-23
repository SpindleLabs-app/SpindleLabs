// Browser check of two people taking turns on one computer (a school's, say), in a real Chromium, against a fake account
// service answered by Playwright that keeps each person's settings and prints the way the database does:
//   - the presets, printer fits and prints of the first are never sent to the second's account, and the second sees a
//     line about the prints instead of the prints;
//   - the second's own choices do reach their account, and leaving changes nothing of the first's;
//   - a preset saved and a print made while the account couldn't be reached reach the first's own account when they next
//     sign in here, and nothing of the second's comes with them;
//   - a preset saved while signed out on a computer others have used goes only when the person presses the button;
//   - a note still being typed when the page is reloaded is kept.
// Run with `npm run e2e` (it builds its own copy with accounts pointed at the fake). SHOTS=dir saves screenshots.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, preview } from "vite";
import { chosen, launch } from "./browser.mjs";
import { chooseFile } from "./start.mjs";

const SERVICE = "https://test-accounts.supabase.co";
const KEY = "test-anon-key";
const PEOPLE = {
  Ada: "7f3c2a10-0000-4000-8000-000000000001",
  Bo: "7f3c2a10-0000-4000-8000-000000000002",
};
const shots = process.env.SHOTS;
const root = fileURLToPath(new URL("..", import.meta.url));
const dist = mkdtempSync(join(tmpdir(), "shared-computer-e2e-"));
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
const server = await preview({ root, build: { outDir: dist }, preview: { port: 4929, strictPort: true }, logLevel: "error" });
const URL_ = "http://localhost:4929/";
const browser = await launch();

/** The account service: sign-in as in e2e/account.mjs (as `svc.next`), and one row of settings and prints per person. */
function fakeService() {
  const account = () => ({ row: null, prints: new Map() });
  const svc = { next: "Ada", down: false, n: 0, codes: new Map(), refresh: new Map(), access: new Map(), kept: { Ada: account(), Bo: account() }, rounds: [] };
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "apikey, authorization, content-type, prefer", "access-control-allow-methods": "POST, GET, PATCH, OPTIONS" };
  const json = (route, status, body) => route.fulfill({ status, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify(body) });
  svc.handle = async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (url.pathname === "/auth/v1/authorize") {
      const back = new URL(url.searchParams.get("redirect_to"));
      const code = `code-${++svc.n}`;
      svc.codes.set(code, { who: svc.next, challenge: url.searchParams.get("code_challenge") });
      back.searchParams.set("code", code);
      return route.fulfill({ status: 302, headers: { location: back.href } });
    }
    if (req.headers().apikey !== KEY) return json(route, 401, { error: "no key" });
    const body = req.postDataJSON() ?? {};
    if (url.pathname.startsWith("/rest/v1/")) {
      if (svc.down) return json(route, 503, { message: "down" });
      const who = svc.access.get((req.headers().authorization ?? "").replace("Bearer ", ""));
      if (!who) return json(route, 401, { message: "JWT invalid" });
      const mine = svc.kept[who];
      const what = url.pathname.slice("/rest/v1/".length) + url.search;
      if (what === "profiles?select=email_opt_in") return json(route, 200, [{ email_opt_in: false }]);
      if (what === "profiles?select=keep_designs") return json(route, 200, [{ keep_designs: false }]);
      if (what === "rpc/my_settings") return json(route, 200, { keep: true, revision: mine.row?.revision ?? 0, settings: mine.row?.settings ?? {} });
      if (what === "rpc/save_settings") {
        if ((mine.row?.revision ?? 0) !== body.p_expected) return json(route, 200, { status: "changed", revision: mine.row?.revision ?? 0 });
        mine.row = { settings: body.p_settings, revision: body.p_expected + 1 };
        return json(route, 200, { status: "saved", revision: mine.row.revision });
      }
      if (what === "rpc/my_print_log") {
        svc.rounds.push(who);
        return json(route, 200, { keep: true, since: "2026-11-13T00:00:00+00:00", prints: [...mine.prints.values()] });
      }
      if (what === "rpc/save_prints") {
        for (const p of body.p_prints) mine.prints.set(p.id, p);
        return json(route, 200, { status: "done", saved: body.p_prints.map((p) => p.id), older: [], full: [] });
      }
      if (what === "rpc/delete_prints") return json(route, 200, body.p_ids.filter((id) => mine.prints.delete(id)).length);
      return json(route, 404, {});
    }
    const issue = (who) => {
      const [access, refresh] = [`access-${++svc.n}`, `refresh-${svc.n}`];
      svc.access.set(access, who);
      svc.refresh.set(refresh, who);
      const email = `${who.toLowerCase()}@example.com`;
      return json(route, 200, { access_token: access, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: refresh, user: { id: PEOPLE[who], email, user_metadata: { full_name: `${who} Maker` } } });
    };
    if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "pkce") {
      const sent = svc.codes.get(body.auth_code);
      svc.codes.delete(body.auth_code);
      const hashed = createHash("sha256").update(String(body.code_verifier)).digest("base64url");
      return sent && hashed === sent.challenge ? issue(sent.who) : json(route, 400, { error: "invalid_grant" });
    }
    if (url.pathname === "/auth/v1/token") {
      const who = svc.refresh.get(body.refresh_token);
      svc.refresh.delete(body.refresh_token);
      return who ? issue(who) : json(route, 400, { error: "invalid_grant" });
    }
    if (url.pathname === "/auth/v1/logout") return route.fulfill({ status: 204, headers: cors });
    return json(route, 404, {});
  };
  return svc;
}

async function computer(svc) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.route(`${SERVICE}/**`, svc.handle);
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await page.goto(URL_);
  await page.waitForSelector("#account-open", { state: "attached" });
  return { page, context };
}
const until = (page, fn, arg, what, timeout = 25000) => page.waitForFunction(fn, arg, { timeout }).catch(() => assert.fail(`${what}: timed out`));
async function untilNode(fn, what, timeout = 25000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.fail(`${what}: timed out`);
}
async function signIn(page, svc, who) {
  svc.next = who;
  const before = svc.rounds.length;
  await page.click("#account-open");
  await page.click("#account .account-google");
  await until(page, (name) => document.getElementById("account-open")?.textContent === name, who, `${who} signed in`);
  // A project already kept here makes My designs open to ask (e2e/my-designs.mjs checks that): closed unanswered.
  const asked = await page.waitForFunction(() => document.getElementById("my-designs")?.open, undefined, { timeout: 3000 }).then(() => true, () => false);
  if (asked) await page.click("#my-designs-close");
  if (!svc.down) await untilNode(() => svc.rounds.slice(before).includes(who), `${who}'s first round`);
}
async function signOut(page) {
  await page.click("#account-open");
  await page.click('#account button:text-is("Sign out")');
  await until(page, () => !["Ada", "Bo"].includes(document.getElementById("account-open")?.textContent ?? ""), undefined, "signed out");
  if (await page.$eval("#account", (d) => d.open)) await page.click("#account .account-close");
}
/** A preset saved now, as the Slice page keeps it. */
const savePreset = (page, name) =>
  page.evaluate((name) => {
    const store = JSON.parse(localStorage.getItem("spindlelabs.slice.presets") ?? '{"version":1,"presets":[]}');
    store.presets.push({ id: crypto.randomUUID(), name, printer: "bambu-p1s", settings: {}, updatedAt: Date.now() });
    localStorage.setItem("spindlelabs.slice.presets", JSON.stringify(store));
  }, name);
/** A print saved now, as Slice for printing logs it (whose it is comes from the app's own mark). */
const makePrint = (page, name) =>
  page.evaluate((name) => {
    const log = JSON.parse(localStorage.getItem("spindlelabs.print-log") ?? '{"version":1,"prints":[]}');
    const t = new Date().toISOString();
    log.prints.push({ id: crypto.randomUUID(), madeAt: t, name, settings: "0.2 mm layers", grams: 9.5, minutes: 42, result: "waiting", problem: null, note: "", updatedAt: t, owner: localStorage.getItem("spindlelabs.print-log-owner") });
    localStorage.setItem("spindlelabs.print-log", JSON.stringify(log));
    document.dispatchEvent(new Event("spindlelabs-print-logged"));
  }, name);
const pull = (page) => page.evaluate(() => dispatchEvent(new Event("online")));
const presets = (svc, who) => JSON.parse(svc.kept[who].row?.settings["spindlelabs.slice.presets"] ?? '{"presets":[]}').presets.map((p) => p.name).sort();
const fit = (svc, who) => svc.kept[who].row?.settings["spindlelabs.fits.standard"];
const prints = (svc, who) => [...svc.kept[who].prints.values()].map((p) => p.name).sort();
const shown = (page) => page.$$eval("#print-log-items .print-log-item .print-log-name", (els) => els.map((e) => e.textContent).sort());
async function openLog(page) {
  await chooseFile(page, "file-print-log", false);
  await page.waitForSelector("#print-log[open]");
}

try {
  const svc = fakeService();
  const { page, context } = await computer(svc);

  await check("Ada's preset, printer fit and print reach her account", async () => {
    await signIn(page, svc, "Ada");
    await savePreset(page, "Ada's PETG");
    await page.evaluate(() => localStorage.setItem("spindlelabs.fits.standard", "0.11"));
    await makePrint(page, "Ada's bracket");
    await untilNode(() => presets(svc, "Ada").length === 1 && prints(svc, "Ada").length === 1, "sent");
    assert.equal(fit(svc, "Ada"), "0.11");
  });

  await check("a note still being typed is kept through a reload", async () => {
    await openLog(page);
    await page.click(".print-log-item .print-log-note-box");
    await page.keyboard.type("needs a brim");
    await page.reload();
    await page.waitForSelector("#account-open", { state: "attached" });
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("spindlelabs.print-log")).prints[0].note), "needs a brim");
  });

  await check("a preset and a print made while the account can't be reached stay Ada's as she signs out", async () => {
    svc.down = true;
    await page.reload();
    await until(page, () => document.getElementById("account-open")?.textContent === "Ada", undefined, "still signed in");
    await savePreset(page, "Ada's TPU");
    await makePrint(page, "Ada's hinge");
    await signOut(page);
    svc.down = false;
    const owners = await page.evaluate(() => JSON.parse(localStorage.getItem("spindlelabs.print-log")).prints.map((p) => p.owner));
    assert.deepEqual(owners, [PEOPLE.Ada, PEOPLE.Ada]);
    await openLog(page);
    assert.deepEqual(await shown(page), []);
    assert.equal(await page.textContent("#print-log-not-shown"), "2 prints made here while signed in are not shown. Sign in to see them.");
    await page.click("#print-log-close");
  });

  await check("Bo signs in: nothing of Ada's is sent to his account or shown in his print log", async () => {
    await signIn(page, svc, "Bo");
    await savePreset(page, "Bo's PLA");
    await makePrint(page, "Bo's gear");
    await untilNode(() => presets(svc, "Bo").length > 0 && prints(svc, "Bo").length > 0, "his own sent");
    await pull(page);
    await page.waitForTimeout(6000); // longer than a look and a send
    assert.deepEqual(presets(svc, "Bo"), ["Bo's PLA"]);
    assert.equal(fit(svc, "Bo"), undefined);
    assert.deepEqual(prints(svc, "Bo"), ["Bo's gear"]);
    await openLog(page);
    assert.deepEqual(await shown(page), ["Bo's gear"]);
    assert.equal(await page.textContent("#print-log-not-shown"), "2 prints made here with another account are kept for that account and not shown.");
    if (shots) await page.screenshot({ path: `${shots}/shared-computer-log.png` });
    await page.click("#print-log-close");
    await page.click("#account-open");
    await page.waitForSelector("#account-settings-others:not([hidden])");
    if (shots) await page.screenshot({ path: `${shots}/shared-computer-account.png` });
    await page.click("#account .account-close");
    await signOut(page);
  });

  await check("Ada signs in again: what she made while it was down reaches her account, and nothing of Bo's does", async () => {
    await signIn(page, svc, "Ada");
    await untilNode(() => presets(svc, "Ada").length > 1 && prints(svc, "Ada").length > 1, "sent");
    await pull(page);
    await page.waitForTimeout(6000);
    assert.deepEqual(presets(svc, "Ada"), ["Ada's PETG", "Ada's TPU"]);
    assert.equal(fit(svc, "Ada"), "0.11");
    assert.deepEqual(prints(svc, "Ada"), ["Ada's bracket", "Ada's hinge"]);
    assert.equal([...svc.kept.Ada.prints.values()].find((p) => p.name === "Ada's bracket").note, "needs a brim");
    await openLog(page);
    assert.deepEqual(await shown(page), ["Ada's bracket", "Ada's hinge"]);
    await page.click("#print-log-close");
    assert.deepEqual(presets(svc, "Bo"), ["Bo's PLA"], "Bo's account is as he left it");
    assert.deepEqual(prints(svc, "Bo"), ["Bo's gear"]);
  });
  await context.close();

  await check("a preset saved while signed out: the first person's here; after someone else it goes only on Keep these in my account", async () => {
    const fresh = fakeService();
    const c = await computer(fresh);
    await savePreset(c.page, "Before anyone");
    await signIn(c.page, fresh, "Ada"); // nobody ever signed in here before her
    await untilNode(() => presets(fresh, "Ada").length === 1, "the first person's sent");
    await signOut(c.page);
    await savePreset(c.page, "In between");
    await signIn(c.page, fresh, "Bo");
    await pull(c.page);
    await c.page.waitForTimeout(6000);
    assert.deepEqual(presets(fresh, "Bo"), [], "not sent without asking");
    await c.page.click("#account-open");
    await c.page.click("#account-settings-others button");
    await untilNode(() => presets(fresh, "Bo").includes("In between"), "sent once asked");
    await until(c.page, () => /^Saved/.test(document.getElementById("account-settings-others")?.textContent ?? ""), undefined, "says so");
    await c.context.close();
  });

  await check("no errors on the page", async () => assert.deepEqual(errors, []));
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
  rmSync(dist, { recursive: true, force: true });
}
if (failed) process.exit(1);
