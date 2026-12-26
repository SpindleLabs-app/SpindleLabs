// Browser check of TestLab's locked extras (workspaces/simulate/src/pro.ts and page.ts, apps/fission/src/plan-pass.ts),
// on the real kernel against a stand-in account service that signs plan passes with a key made here, at 1280 px with a
// mouse and 375 px with taps.
// - Without the testers' ?payments switch nothing says Pro and the service is never asked for a pass.
// - Signed in on the free plan: the 40 × 30 × 20 box in PLA, held on its front face, 10 N down on its top, Runs and
//   shows its result; a tap on the result reads nothing; Check the mesh says it comes with Pro, under the result; Fine
//   says so above Run and a press runs nothing. See Pro opens the account window. Nothing runs off the side.
// - The plan turns to Pro: seen in the account window, the page opens where it stands, with no reload. The same Run
//   gives the same card word for word, so no warning was held back from the Free person; a tap reads the spot; Fine runs.
// - Reloaded with the service out of reach, Pro still works; signed out, it is locked again.
// Screenshots: E2E_SHOTS=<dir> saves testlab-pro-{fine,check,pro}-{1280,375}.png.
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, preview } from "vite";
import { launch, listenErrors } from "./browser.mjs";
import { openPanel, startWithBox } from "./start.mjs";
import { settled, stepsFollow } from "./testlab-step.mjs";
import { screenOf } from "./view-point.mjs";

const SERVICE = "https://test-accounts.supabase.co";
const ADA = "7f3c2a10-0000-4000-8000-000000000001";
const PORT = 5047;
const root = fileURLToPath(new URL("..", import.meta.url));
const dist = mkdtempSync(join(tmpdir(), "testlab-pro-e2e-"));
const shots = process.env.E2E_SHOTS;
const pair = generateKeyPairSync("ec", { namedCurve: "P-256" });
const { x, y } = pair.publicKey.export({ format: "jwk" });
const KID = "aaaaaaaaaaaaaaaa";
Object.assign(process.env, { SPINDLE_ACCOUNTS: "1", SPINDLE_ACCOUNT_URL: SERVICE, SPINDLE_ACCOUNT_KEY: "test-anon-key", SPINDLE_PASS_KEYS: JSON.stringify([{ kid: KID, x, y }]) });
await build({ root, logLevel: "error", build: { outDir: dist, emptyOutDir: true } });
const server = await preview({ root, build: { outDir: dist }, preview: { port: PORT, strictPort: true }, logLevel: "error" });
const browser = await launch();
const errors = [];
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`ok - ${name}`);
  } catch (e) {
    failed++;
    console.log(`not ok - ${name}\n  ${(e.stack ?? String(e)).split("\n").join("\n  ")}`);
  }
}

/** A pass as the service signs one, good for 30 days. */
function passFor(plan) {
  const iat = Math.floor(Date.now() / 1000);
  const payload = `SP1.${Buffer.from(JSON.stringify({ kid: KID, user: ADA, plan, iat, exp: iat + 30 * 86_400 })).toString("base64url")}`;
  return `${payload}.${sign("sha256", Buffer.from(payload), { key: pair.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
}

const text = (page, sel) => page.evaluate((s) => document.querySelector(s)?.textContent ?? "", sel);
const until = (page, fn, arg, what, timeout = 20000) => page.waitForFunction(fn, arg, { timeout }).catch(async () => assert.fail(`${what}: timed out (panel: ${(await text(page, "section[aria-label='TestLab study']")).slice(0, 600)})`));

/** A page signed in as Ada, over the stand-in service. */
async function open(width, query) {
  const phone = width < 640;
  const context = await browser.newContext({ viewport: { width, height: phone ? 760 : 800 }, ...(phone && { hasTouch: true, isMobile: true }) });
  const svc = { plan: "free", down: false, passes: 0 };
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*, authorization, apikey, content-type, prefer", "access-control-allow-methods": "*" };
  await context.route(`${SERVICE}/**`, (route) => {
    const json = (status, body) => route.fulfill({ status, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify(body) });
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (svc.down) return route.abort("internetdisconnected");
    const { pathname } = new URL(route.request().url());
    if (pathname === "/functions/v1/plan-pass") {
      svc.passes++;
      return json(200, { pass: svc.plan === "free" ? null : passFor(svc.plan), plan: svc.plan });
    }
    if (pathname === "/rest/v1/plans") return json(200, [{ plan: svc.plan, renews_at: null, cancels_at_period_end: false }]);
    if (pathname === "/auth/v1/logout") return route.fulfill({ status: 204, headers: cors });
    return json(404, {});
  });
  const page = await context.newPage();
  stepsFollow(page);
  await page.addInitScript((id) => {
    if (sessionStorage.getItem("e2e-started")) return;
    sessionStorage.setItem("e2e-started", "1");
    localStorage.setItem("spindle.account.session", JSON.stringify({ v: 1, accessToken: "a", refreshToken: "r", expiresAt: Math.floor(Date.now() / 1000) + 86_400, user: { id, email: "ada@example.com", name: "Ada Maker" } }));
  }, ADA);
  listenErrors(page, errors);
  await page.goto(`http://localhost:${PORT}/?testlab&heat&test-hooks${query}#design`);
  await until(page, () => document.getElementById("account-open")?.textContent === "Ada", null, "signed in");
  /** `force`: a Run that looks off still answers a press; Playwright would wait for it to look on. */
  const press = async (sel, force = false) => {
    await openPanel(page, "properties", phone);
    await (phone ? page.tap(sel, { force }) : page.click(sel, { force }));
  };
  /** Clicks or taps world point `p` on the view's canvas. */
  const at = async (p) => {
    if (phone) await page.waitForTimeout(300); // the sheet sliding away
    const s = await screenOf(page, p);
    const canvas = await page.evaluate(([a, b]) => document.elementFromPoint(a, b)?.closest("#viewport") !== null, [s.x, s.y]);
    assert.ok(canvas, `[${p}] is on the view`);
    await (phone ? page.touchscreen.tap(s.x, s.y) : page.mouse.click(s.x, s.y));
  };
  const detail = async (value) => {
    await openPanel(page, "properties", phone);
    await page.selectOption(".testlab-page select[name=mesh]", value);
    await settled(page);
  };
  const shot = async (name, sel) => {
    await openPanel(page, "properties", phone);
    await page.locator(sel).scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    if (shots) await page.screenshot({ path: `${shots}/testlab-pro-${name}-${width}.png` });
    const r = await page.evaluate((s) => {
      const b = document.querySelector(s).getBoundingClientRect();
      const small = innerWidth < 640 ? [...document.querySelectorAll(".testlab-pro button")].filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.textContent) : [];
      return { left: b.left, right: b.right, inner: innerWidth, wide: document.documentElement.scrollWidth, small };
    }, sel);
    assert.ok(r.left >= 0 && r.right <= r.inner && r.wide <= r.inner, `${name}: nothing runs off the side: ${JSON.stringify(r)}`);
    assert.deepEqual(r.small, [], `${name}: a button under 44 px on a phone`);
  };
  /** Presses Run and waits for a new result; its card's words. */
  const run = async () => {
    await press("[data-testlab=run]");
    await until(page, () => document.querySelector(".testlab-results-card") !== null && document.querySelector(".testlab-page-state")?.textContent.startsWith("Up to date"), null, "the result", 180000);
    return text(page, ".testlab-results-card");
  };
  return { context, page, svc, phone, press, at, detail, shot, run };
}

/** The box from Design as a strength study: PLA, held on its front face, 10 N square into its top. */
async function setUp(p) {
  const { page, phone, press, at } = p;
  await startWithBox(page, phone);
  await page.evaluate(() => (location.hash = "#simulate"));
  await until(page, () => document.querySelector("[data-testlab=situation-skip]") !== null, null, "What is it for? offered");
  await press("[data-testlab=situation-skip]");
  await openPanel(page, "properties", phone);
  await page.selectOption(".testlab-page select[name=material]", "pla");
  await press("[data-testlab=pick-held]");
  await at([20, 0, 10]);
  await openPanel(page, "properties", phone);
  await until(page, () => document.querySelector(".testlab-page-held li")?.textContent?.startsWith("Front face"), null, "the front held");
  await press("[data-testlab=pick-held]");
  await press("[data-testlab=add-load]");
  await at([20, 15, 20]);
  await openPanel(page, "properties", phone);
  await until(page, () => document.querySelector(".testlab-page-load li")?.textContent?.startsWith("Top face"), null, "the top pushed");
  await press("[data-testlab=pick-load][aria-pressed=true]");
}
const extras = (page) => page.evaluate(() => [...document.querySelectorAll(".testlab-pro [data-extra]")].map((e) => e.dataset.extra));
const pins = (page) => page.evaluate(() => document.querySelectorAll(".testlab-probe-value").length);
const saysPro = (page) => page.evaluate(() => document.querySelector("section[aria-label='TestLab study']").textContent.includes("(Pro)"));

async function freeThenPro(width) {
  const p = await open(width, "&payments");
  const { page, svc, phone, press, at, detail, shot, run } = p;
  await setUp(p);
  const free = await run();
  assert.deepEqual(await extras(page), [], "the free study has no note");
  assert.match(free, /estimate/i);
  await at([20, 15, 20]);
  await page.waitForTimeout(300);
  assert.equal(await pins(page), 0, "a tap on the result reads nothing");
  await press("[data-testlab=check-mesh]");
  await until(page, () => document.querySelector(".testlab-pro [data-extra=mesh-check]") !== null, null, "the note under the result");
  assert.equal(await text(page, ".testlab-results-card"), free);
  await shot("check", ".testlab-pro");

  await detail("fine");
  await press("[data-testlab=run]", true);
  await until(page, () => document.querySelector(".testlab-page-status").textContent.includes("Not run: part of this set-up comes with Pro"), null, "a locked Run says why");
  assert.deepEqual(await extras(page), ["fine"]);
  assert.equal(await page.locator(".testlab-results-card").count(), 0);
  await shot("fine", ".testlab-pro");

  // See Pro opens the account window; the plan is Pro by the time it answers, and the page behind opens as it stands.
  svc.plan = "pro";
  await press("[data-testlab=see-pro]");
  await until(page, () => document.querySelector("#account")?.open && document.querySelector("#account .account-pro-badge")?.textContent === "Pro", null, "the account window shows the plan");
  await until(page, () => document.querySelector(".testlab-pro") === null, null, "the page opened with the plan");
  assert.equal(await saysPro(page), false);
  await page.click("#account .account-close");
  await run(); // Fine
  await shot("pro", ".testlab-results-card");
  await detail("normal");
  assert.equal(await run(), free, "the card on Pro is the Free person's, word for word");
  assert.equal(svc.passes, 2, "asked once at the start and once when the plan changed");

  // No connection: Pro still works after a reload.
  svc.down = true;
  await page.reload();
  await until(page, () => document.querySelector("section[aria-label='TestLab study'] select[name=material]") !== null || document.querySelector(".testlab-steps") !== null, null, "TestLab again");
  await until(page, () => document.getElementById("account-open")?.textContent === "Ada", null, "still signed in");
  await page.waitForTimeout(500);
  assert.equal(await saysPro(page), false, "open with no connection");
  svc.down = false;
  await page.evaluate(() => document.getElementById("account-open").click());
  await page.locator("#account button", { hasText: "Sign out" }).click();
  await until(page, () => document.querySelector("[data-testlab=kind-heat]")?.textContent === "Heat (Pro)", null, "signed out: locked again");
  await p.context.close();
}

try {
  await check("without the testers' switch nothing says Pro and no pass is asked for", async () => {
    const p = await open(1280, "");
    await setUp(p);
    await p.run();
    assert.equal(await saysPro(p.page), false);
    assert.equal(p.svc.passes, 0);
    await p.context.close();
  });
  await check("1280 px: free, then Pro, then no connection, then signed out", () => freeThenPro(1280));
  await check("375 px, taps: the same", () => freeThenPro(375));
  await check("no page errors", async () => assert.deepEqual(errors, []));
} finally {
  await browser.close();
  await server.close();
  rmSync(dist, { recursive: true, force: true });
}
if (failed > 0) process.exit(1);
