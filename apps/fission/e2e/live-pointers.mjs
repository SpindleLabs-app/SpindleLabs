// Browser check of live pointers and "look here" (LV1f), in real Chromium: Ada and Sam, each their own browser context
// and account, against the fake live server (e2e/live-fake.ts: the SQL functions' answers and Realtime's wire protocol,
// through the page's real @supabase/realtime-js). Each has the same 40 × 30 × 20 mm box on screen (steps are LV1d's).
//   - alone in a session: no Show button, no pointer layer content, nothing sent on the air topic for a moving mouse;
//   - Ada's mouse on the box: Sam sees one pointer in Ada's colour with her name, where Ada's mouse is (same window
//     size, same home view), gliding there through many frames between the 4-a-second sends (no jumps), and gone
//     about 3.6 s after Ada stops;
//   - the Free plan's message count: a still mouse sends nothing, and nor does a mouse moving off the 3D view;
//   - Ada presses Show: Sam's camera glides to what Ada looks at (the same orbit point to a tenth of a millimetre, from
//     Sam's own direction), the chip says so, Back glides back to exactly where Sam was;
//   - Sam dragging his view as Ada shows: his camera stays, the chip offers Look; Look glides there;
//   - LV7 B3: Kim, a third member, poses as Ada from her own connection (a link claiming Ada's member id, then her
//     own link saying "Ada" in its messages): Sam sees no pointer, no look and no extra Ada, only Kim herself;
//   - 375 px with touch, both themes: the Show button 44 px, the chip clear of the toolbar, cube and bottom bar,
//     nothing scrolls sideways; a finger held on the box shows Ada's pointer to Sam.
// SHOTS=dir saves screenshots and a side-by-side clip (live-pointers.webm).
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
import { LiveLink } from "../../../packages/live/src/link.ts";
import { realtimeSocket } from "../../../packages/live/src/realtime.ts";
import { startWithBox } from "./start.mjs";

const SERVICE = "https://test-accounts.supabase.co";
const KEY = "test-anon-key";
const USERS = {
  ada: { id: "7f3c2a10-0000-4000-8000-000000000001", name: "Ada Maker", email: "ada@example.com" },
  sam: { id: "7f3c2a10-0000-4000-8000-000000000002", name: "Sam Hill", email: "sam@example.com" },
  kim: { id: "7f3c2a10-0000-4000-8000-000000000003", name: "Kim Lee", email: "kim@example.com" },
};
const shots = process.env.SHOTS;
const root = fileURLToPath(new URL("..", import.meta.url));
const dist = mkdtempSync(join(tmpdir(), "live-pointers-e2e-"));
const videos = shots ? mkdtempSync(join(tmpdir(), "live-pointers-video-")) : null;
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
const server = await preview({ root, build: { outDir: dist }, preview: { port: 4938, strictPort: true }, logLevel: "error" });
const URL_ = "http://localhost:4938/";
const browser = await launch();
const live = new FakeLiveServer();
for (const u of Object.values(USERS)) live.testers.add(u.id);

/** The account service for one person: sign-in (as e2e/live.mjs), their profile, and the live functions. */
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

/** A browser for `user` at `address`, counting what its page sends on the air topic; phone: 375 px with touch. */
async function device(user, address, { phone = false, scheme = "dark", video = false } = {}) {
  const svc = service(user);
  const context = await browser.newContext({
    viewport: { width: phone ? 375 : 1280, height: phone ? 740 : 800 }, hasTouch: phone, colorScheme: scheme,
    ...(video && videos ? { recordVideo: { dir: videos, size: { width: 640, height: 400 } } } : {}),
  });
  await context.route(`${SERVICE}/**`, svc.handle);
  await context.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) => live.bridge(ws));
  const page = await context.newPage();
  // SLOW=n runs every page's CPU n times slower (Chrome's throttling), to show a check holds on a slow CI machine.
  if (process.env.SLOW) await (await context.newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: Number(process.env.SLOW) });
  const started = Date.now();
  page.on("pageerror", (e) => errors.push(`${user.name}: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(`${user.name}: ${m.text()}`));
  await page.goto(URL_ + address);
  await page.waitForSelector("#account-open", { state: "attached" });
  return { page, context, svc, user, started, phone };
}
/** How many messages of `type` the fake Realtime server has heard on any member's air topic so far (sent or refused). */
const airHeard = (type) => live.realtime.heard.filter((h) => /:air:[0-9a-f-]{36}$/.test(h.topic) && h.payload?.type === type).length;
const until = (page, fn, arg, what, timeout = 15000) => page.waitForFunction(fn, arg, { timeout }).catch(() => assert.fail(`${what}: timed out`));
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
const rowIs = (page, faces, what) => until(page, (want) => {
  const el = document.getElementById("live-people");
  return !!el && !el.hidden && el.dataset.dot === "live" && [...el.querySelectorAll(".live-faces > .live-avatar")].map((f) => f.textContent).join(",") === want;
}, faces.join(","), what);
/** A link asks "Join or Not now" before joining (security hunt 2026-12-11 C1): Join. */
async function pressJoin(x) {
  await until(x.page, () => document.querySelector('#app-update[data-kind="live-invite"]') !== null, undefined, "asked to join");
  await (x.phone ? x.page.tap("#app-update-reload") : x.page.click("#app-update-reload"));
}
/** Starts a session on `x` (its design already has the box) and gives the join link. */
async function startSession(x) {
  const press = (sel) => (x.phone ? x.page.tap(sel) : x.page.click(sel));
  await press("#file-menu");
  await press("#file-live");
  await until(x.page, () => document.getElementById("live")?.open, undefined, "panel open");
  await press("#live-start");
  await until(x.page, () => /^http/.test(document.getElementById("live-link")?.value ?? ""), undefined, "link shown");
  const link = await x.page.inputValue("#live-link");
  await press("#live-close");
  return link;
}
/**
 * Signing in comes back to the page's address without its query (the live switch is kept by the tab): load it again
 * with ?test-hooks (the camera is read through window.fissionTest); a session the tab is in is joined again.
 */
async function hooksBack(x) {
  await x.page.goto(URL_ + "?live&test-hooks");
  await x.page.waitForSelector("#account-open", { state: "attached" });
  await until(x.page, () => !!window.fissionTest, undefined, "test hooks");
  await until(x.page, (n) => document.getElementById("account-open")?.textContent === n, first(x.user), "still signed in");
}
/** Since live design follows the design (LV1d2), a joiner gets the starter's box from the session (not their own). */
const sessionBox = (page) => until(page, () => document.querySelector("#volume")?.textContent === "24,000 mm³", undefined, "the session's box", 30000);
/** Stops the session `x` started (the fake allows a few at once per person). */
async function stopSession(x) {
  const press = (sel) => (x.phone ? x.page.tap(sel) : x.page.click(sel));
  await press("#live-people-open");
  await press("#live-end");
  await press("#live-ask-yes");
  await until(x.page, () => document.getElementById("live-people")?.hidden !== false, undefined, "stopped");
}
/** The middle of the 3D view in client pixels (the box is there in the home view). */
const middle = (page) => page.evaluate(() => {
  const r = document.querySelector("#viewport canvas").getBoundingClientRect();
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
});
/** The pointers drawn: who, where (client pixels of the arrow's tip), how strongly, the name shown. */
const pointers = (page) => page.evaluate(() => [...document.querySelectorAll("#live-pointers .live-pointer")].map((e) => {
  const m = /translate3d\(([-\d.]+)px, ([-\d.]+)px/.exec(e.style.transform);
  const box = document.getElementById("live-pointers").getBoundingClientRect();
  return { person: e.dataset.person, x: box.left + Number(m[1]), y: box.top + Number(m[2]), opacity: Number(e.style.opacity), name: e.querySelector(".live-pointer-name").textContent, colour: e.style.getPropertyValue("--live-colour") };
}));
const camera = (page) => page.evaluate(() => window.fissionTest.camera());
const near = (a, b, eps) => a.every((v, i) => Math.abs(v - b[i]) <= eps);
/** Records the camera's orbit point every frame from now on (window.__cams), so a glide is judged by what was drawn, not by a moment picked with a timer. */
const recordCamera = (page) => page.evaluate(() => {
  window.__cams = [];
  const rec = () => {
    window.__cams.push(window.fissionTest.camera().target);
    if (window.__cams.length < 2000) window.__camFrame = requestAnimationFrame(rec);
  };
  rec();
});
/** Waits until the camera stays the same over two frames (a zoom or glide over). */
const settled = (page, what) => until(page, () => new Promise((r) => {
  const a = JSON.stringify(window.fissionTest.camera());
  requestAnimationFrame(() => requestAnimationFrame(() => r(JSON.stringify(window.fissionTest.camera()) === a)));
}), undefined, what);
/** Waits until the camera's orbit point and place are within `eps` of `pose`'s. */
const cameraAt = (page, pose, eps, what) => until(page, ([p, e]) => {
  const c = window.fissionTest.camera();
  return [0, 1, 2].every((k) => Math.abs(c.target[k] - p.target[k]) <= e && (!p.position || Math.abs(c.position[k] - p.position[k]) <= e));
}, [pose, eps], what);

let ada = null;
let sam = null;
try {
  ada = await device(USERS.ada, "?live&test-hooks", { video: true });
  await signIn(ada);
  await hooksBack(ada);
  await startWithBox(ada.page);
  const link = await startSession(ada);

  await check("alone in a session: no Show button, no pointers, nothing sent for a moving mouse", async () => {
    await rowIs(ada.page, ["AM"], "Ada's row");
    assert.equal(await ada.page.isVisible("#live-show"), false);
    const m = await middle(ada.page);
    const before = airHeard("pointer");
    for (let i = 0; i < 10; i++) await ada.page.mouse.move(m.x + i * 3, m.y, { steps: 2 });
    await ada.page.waitForTimeout(300);
    assert.equal(airHeard("pointer") - before, 0, "no pointer sent with nobody to see it");
    assert.equal(await ada.page.locator("#live-pointers .live-pointer").count(), 0, "nothing drawn");
  });

  sam = await device(USERS.sam, "?live&test-hooks" + link.slice(link.indexOf("#")), { video: true });
  await signIn(sam, true);
  await pressJoin(sam);
  await rowIs(sam.page, ["AM", "SH"], "Sam in");
  await hooksBack(sam);
  await rowIs(sam.page, ["AM", "SH"], "Sam back in after the reload");
  await rowIs(ada.page, ["AM", "SH"], "Ada sees Sam");
  await sessionBox(sam.page);

  await check("Ada's pointer: Sam sees it in her colour with her name, where her mouse is, gliding, then fading away", async () => {
    await until(ada.page, () => !document.getElementById("live-show").hidden, undefined, "Show there with Sam in");
    const m = await middle(ada.page);
    // Sam records his drawn pointer every frame while Ada sweeps across the box for about a second.
    await sam.page.evaluate(() => {
      window.__trail = [];
      const rec = () => {
        const e = document.querySelector("#live-pointers .live-pointer");
        if (e) window.__trail.push(e.style.transform);
        if (window.__trail.length < 400) requestAnimationFrame(rec);
      };
      requestAnimationFrame(rec);
    });
    const sentBefore = airHeard("pointer");
    const t0 = Date.now();
    for (let i = 0; i <= 40; i++) {
      await ada.page.mouse.move(m.x - 80 + i * 4, m.y - 20 + i, { steps: 1 });
      await ada.page.waitForTimeout(25);
    }
    const lastMove = Date.now();
    const end = { x: m.x - 80 + 160, y: m.y + 20 };
    const span = (Date.now() - t0) / 1000;
    await ada.page.waitForTimeout(300); // the last pointer (sent up to 250 ms after the last move) reaches the server
    const sends = { length: airHeard("pointer") - sentBefore };
    assert.ok(sends.length >= 3, `${sends.length} sends`);
    assert.ok(sends.length <= Math.ceil((span + 0.3) * 4) + 1, `at most 4 a second: ${sends.length} in ${span.toFixed(2)} s`);
    await sam.page.waitForTimeout(500); // the last send arrives and the ease settles
    const [p] = await pointers(sam.page);
    assert.ok(p, "Sam sees a pointer");
    assert.equal(p.name, "Ada Maker");
    const circle = await sam.page.evaluate((id) => {
      const c = document.querySelector(`#live-people .live-avatar[data-person="${id}"]`);
      return c ? { initials: c.firstChild.textContent, colour: c.style.getPropertyValue("--live-colour") } : null;
    }, p.person);
    assert.deepEqual(circle, { initials: "AM", colour: p.colour }, "the same person and colour as her circle");
    assert.ok(Math.abs(p.x - end.x) <= 2 && Math.abs(p.y - end.y) <= 2, `drawn at ${p.x},${p.y}, Ada's mouse at ${end.x},${end.y}`);
    assert.equal(p.opacity, 1);
    // Smooth: many more drawn places than sends, and no single frame jumps more than a third of the sweep.
    const trail = await sam.page.evaluate(() => window.__trail);
    const xs = trail.map((t) => Number(/translate3d\(([-\d.]+)px/.exec(t)[1]));
    const distinct = new Set(xs.map((x) => x.toFixed(0))).size;
    const jump = Math.max(...xs.slice(1).map((x, i) => Math.abs(x - xs[i])));
    console.log(`  ${sends.length} sends in ${span.toFixed(2)} s; ${distinct} distinct drawn places; biggest frame step ${jump.toFixed(1)} px of 160`);
    assert.ok(distinct >= 2 * sends.length, `${distinct} drawn places for ${sends.length} sends`);
    assert.ok(jump < 160 / 3, `a frame jumped ${jump} px`);
    if (shots) {
      await sam.page.screenshot({ path: `${shots}/pointer-sam-1280.png` });
      await ada.page.screenshot({ path: `${shots}/pointer-ada-1280.png` });
    }
    // Still: gone about 3.6 s after the last move (3 s still, 0.6 s fading).
    const still = lastMove;
    await until(sam.page, () => document.getElementById("live-pointers").dataset.pointers === "0", undefined, "faded out", 8000);
    const gone = (Date.now() - still) / 1000;
    console.log(`  faded out ${gone.toFixed(2)} s after Ada stopped`);
    assert.ok(gone >= 2.9 && gone <= 4.6, `gone after ${gone} s`);
  });

  await check("Free plan: Ada's still mouse sends nothing, and nor does her mouse moving off the 3D view", async () => {
    const m = await middle(ada.page);
    await ada.page.mouse.move(m.x - 30, m.y);
    await ada.page.mouse.move(m.x + 30, m.y, { steps: 6 });
    await ada.page.waitForTimeout(400); // anything still waiting for its gap goes
    const before = airHeard("pointer");
    assert.ok(before > 0);
    await ada.page.waitForTimeout(1500); // still on the box
    assert.equal(airHeard("pointer"), before, "a still mouse: nothing");
    // Off the view (over the page above it) and moving about there for a second: nothing.
    const top = await ada.page.evaluate(() => document.getElementById("viewport").getBoundingClientRect().top);
    assert.ok(top >= 20, `the view starts ${top} px down`);
    await ada.page.mouse.move(m.x + 30, m.y);
    await ada.page.mouse.move(m.x + 30, top - 10); // one move: the frame waiting for the box's place is let go
    for (let i = 0; i < 20; i++) {
      await ada.page.mouse.move(m.x - 100 + i * 10, top - 10);
      await ada.page.waitForTimeout(50);
    }
    await ada.page.waitForTimeout(300);
    const after = airHeard("pointer") - before;
    console.log(`  ${after} sends for a still mouse then a second off the view`);
    assert.ok(after <= 1, `${after} sends (at most the box place the last move on it left waiting)`);
  });

  await check("Ada shows: Sam's camera glides to what she looks at, the chip says so, Back glides back exactly", async () => {
    // Ada zooms in on a corner of the box, so her view differs from Sam's.
    const m = await middle(ada.page);
    await ada.page.mouse.move(m.x + 60, m.y - 40);
    for (let i = 0; i < 5; i++) await ada.page.mouse.wheel(0, -200);
    await settled(ada.page, "Ada's zoom settled");
    const adaCam = await camera(ada.page);
    const samBefore = await camera(sam.page);
    assert.ok(!near(adaCam.target, samBefore.target, 1), "different views to start with");
    const t0 = Date.now();
    await recordCamera(sam.page);
    await ada.page.click("#live-show");
    assert.equal(await ada.page.getAttribute("#live-show", "aria-label"), "Shown to everyone");
    await until(sam.page, () => document.getElementById("live-look")?.hidden === false, undefined, "Sam's chip");
    assert.equal(await sam.page.textContent("#live-look .live-look-words"), "Ada Maker showed you this");
    assert.equal(await sam.page.textContent("#live-look-act"), "Back");
    await cameraAt(sam.page, { target: adaCam.target }, 0.051, "Sam's camera arrives");
    console.log(`  look seen and glided there in ${Date.now() - t0} ms`);
    // Gliding, not a jump: frames drawn part way, neither where Sam was nor where Ada looks.
    const cams = await sam.page.evaluate(() => (cancelAnimationFrame(window.__camFrame), window.__cams));
    const between = cams.filter((t) => !near(t, samBefore.target, 0.05) && !near(t, adaCam.target, 0.05));
    console.log(`  ${between.length} frames drawn part way`);
    assert.ok(between.length >= 2, `${between.length} frames part way: a jump, not a glide`);
    await settled(sam.page, "Sam's glide over");
    const after = await camera(sam.page);
    assert.ok(near(after.target, adaCam.target, 0.051), `Sam looks at ${after.target}, Ada at ${adaCam.target}`);
    // From Sam's own direction (not Ada's), at Ada's distance give or take the views' shapes (both 1280 × 800 here).
    const dir = (c) => { const d = c.position.map((p, i) => p - c.target[i]); const l = Math.hypot(...d); return d.map((v) => v / l); };
    assert.ok(near(dir(after), dir(samBefore), 1e-6), "Sam's direction kept");
    const dist = (c) => Math.hypot(...c.position.map((p, i) => p - c.target[i]));
    assert.ok(Math.abs(dist(after) / dist(adaCam) - 1) < 0.01, `distance ${dist(after)} vs Ada's ${dist(adaCam)}`);
    if (shots) {
      await sam.page.screenshot({ path: `${shots}/look-sam-1280.png` });
      await ada.page.screenshot({ path: `${shots}/look-ada-1280.png` });
    }
    await sam.page.click("#live-look-act");
    await cameraAt(sam.page, samBefore, 1e-6, "back exactly where Sam was");
    assert.equal(await sam.page.isVisible("#live-look"), false);
  });

  await check("Sam dragging his view as Ada shows: his camera stays, the chip offers Look, and Look glides there", async () => {
    await ada.page.waitForTimeout(1100); // Show at most once a second
    const m = await middle(sam.page);
    await sam.page.mouse.move(m.x, m.y);
    await sam.page.mouse.down();
    await sam.page.mouse.move(m.x + 20, m.y, { steps: 4 });
    const held = await camera(sam.page);
    await ada.page.click("#live-show");
    await until(sam.page, () => document.getElementById("live-look")?.dataset.kind === "asked", undefined, "Sam asked");
    assert.equal(await sam.page.textContent("#live-look .live-look-words"), "Ada Maker wants to show you something");
    assert.ok(near((await camera(sam.page)).target, held.target, 1e-6), "not moved while dragging");
    if (shots) await sam.page.screenshot({ path: `${shots}/look-asked-1280.png` });
    await sam.page.mouse.up();
    await sam.page.click("#live-look-act");
    await cameraAt(sam.page, { target: (await camera(ada.page)).target }, 0.051, "Look glided there");
    assert.equal(await sam.page.textContent("#live-look-act"), "Back");
    // The chip goes by itself after 5 s.
    await until(sam.page, () => document.getElementById("live-look")?.hidden, undefined, "chip gone", 7000);
  });

  await check("LV7 B3: a member posing as Ada from her own connection shows Sam no pointer, no look and no extra Ada", async () => {
    // Kim joins with the session's link from outside any page (her own sign-in, the real Realtime library).
    const kimToken = "access-kim-spoof";
    live.tokens.set(kimToken, USERS.kim.id);
    const joined = live.rpc({ id: USERS.kim.id, name: USERS.kim.name, email: USERS.kim.email }, "live_join", { p_token: link.slice(link.indexOf("#live=") + 6), p_tab: "kim-tab" });
    assert.equal(joined.status, "joined");
    const state = live.rpc({ id: USERS.ada.id, name: USERS.ada.name, email: USERS.ada.email }, "live_state", { p_session: joined.session, p_tab: null });
    const adaId = state.members.find((m) => m.name === USERS.ada.name).id;
    const socket = () => realtimeSocket({ url: SERVICE, anonKey: KEY, accessToken: () => Promise.resolve(kimToken), transport: live.realtime.transport() });
    const calls = { since: async () => ({ kind: "error" }), sync: async () => ({ kind: "error" }), sendStep: async () => ({ kind: "error" }), pen: async () => ({ kind: "error" }), state: async () => ({ kind: "error" }) };
    const opts = { session: joined.session, topic: joined.topic, name: USERS.ada.name, kernel: "k1", calls };
    // 1. A link claiming Ada's member id: it joins Ada's air topic (members may listen) but may not track or send there.
    const posing = new LiveLink({ ...opts, me: adaId, socket: socket() });
    // 2. Kim's own link (her own topic, where she may send), its messages saying they're Ada's.
    const own = new LiveLink({ ...opts, me: joined.me, name: USERS.kim.name, socket: socket() });
    const refusedBefore = live.realtime.heard.filter((h) => h.topic.endsWith(`:air:${adaId}`) && h.payload?.type === "look").length;
    try {
      const t0 = Date.now();
      while ((posing.status() !== "open" || own.status() !== "open") && Date.now() - t0 < 10000) await new Promise((r) => setTimeout(r, 50));
      assert.equal(posing.status(), "open");
      await ada.page.waitForTimeout(1100); // Ada's own look gap since the last check
      await rowIs(sam.page, ["AM", "SH", "KL"], "Kim here as herself");
      for (const l of [posing, own]) {
        l.send({ type: "look", session: joined.session, user: adaId, x: 500, y: 500, z: 500, size: 10 });
        l.send({ type: "pointer", session: joined.session, user: adaId, x: 1, y: 2, z: 3 });
      }
      await sam.page.waitForTimeout(1500);
      assert.equal(await sam.page.isVisible("#live-look"), false, "no look as Ada");
      assert.equal(await sam.page.locator("#live-pointers .live-pointer").count(), 0, "no pointer as Ada");
      await rowIs(sam.page, ["AM", "SH", "KL"], "still one Ada");
      const tried = live.realtime.heard.filter((h) => h.topic.endsWith(`:air:${adaId}`) && h.payload?.type === "look").length - refusedBefore;
      assert.equal(tried, 1, "the posing link did send on Ada's topic: the server refused it");
      if (shots) await sam.page.screenshot({ path: `${shots}/spoof-refused-sam-1280.png` });
    } finally {
      posing.close();
      own.close();
    }
    await rowIs(sam.page, ["AM", "SH"], "Kim gone");
  });

  await check("375 px with touch, both themes: 44 px Show, the chip clear of the bars and cube; a held finger points", async () => {
    for (const scheme of ["dark", "light"]) {
      const a = await device(USERS.ada, "?live&test-hooks", { phone: true, scheme });
      await signIn(a);
      await hooksBack(a);
      await startWithBox(a.page, true);
      const phoneLink = await startSession(a);
      const s = await device(USERS.sam, "?live&test-hooks" + phoneLink.slice(phoneLink.indexOf("#")), { phone: true, scheme });
      await signIn(s, true);
      await pressJoin(s);
      await rowIs(s.page, ["AM", "SH"], "Sam in on a phone");
      await hooksBack(s);
      await rowIs(s.page, ["AM", "SH"], "Sam back in on a phone");
      await sessionBox(s.page);
      await until(a.page, () => !document.getElementById("live-show").hidden, undefined, "Show there");
      const show = await a.page.evaluate(() => document.getElementById("live-show").getBoundingClientRect().height);
      assert.ok(show >= 44, `Show ${show} px tall`);
      // A finger held on the box points.
      const m = await middle(a.page);
      await a.page.touchscreen.tap(m.x, m.y);
      await until(s.page, () => document.getElementById("live-pointers").dataset.pointers === "1", undefined, "Sam sees Ada's finger");
      await a.page.tap("#live-show");
      await until(s.page, () => document.getElementById("live-look")?.hidden === false, undefined, "chip on the phone");
      await s.page.waitForTimeout(700);
      const place = await s.page.evaluate(() => {
        const box = (el) => (el ? el.getBoundingClientRect() : null);
        const r = box(document.getElementById("live-look"));
        const overlaps = (a, b) => !!a && !!b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        const others = ["#toolbar", ".view-cube", "#live-people", "#panel-toggles", "#browser-toggle", "#properties-toggle", "#timeline", ".view-controls", "#undo-redo"].map((sel) => [sel, box(document.querySelector(sel))]);
        return { act: box(document.getElementById("live-look-act")).height, right: r.right, hits: others.filter(([, b]) => overlaps(r, b)).map(([sel]) => sel), wide: document.documentElement.scrollWidth };
      });
      assert.ok(place.act >= 44, `Back ${place.act} px tall`);
      assert.deepEqual(place.hits, [], "the chip clear of the toolbar, cube, people row, panel toggles and bottom bar");
      assert.ok(place.right <= 375);
      assert.equal(place.wide, 375, "nothing scrolls sideways");
      if (shots) {
        await s.page.screenshot({ path: `${shots}/look-375-${scheme}.png` });
        await a.page.screenshot({ path: `${shots}/show-375-${scheme}.png` });
      }
      await stopSession(a);
      await a.context.close();
      await s.context.close();
    }
  });

  await check("light theme at 1280: a pointer and the chip (screenshots)", async () => {
    const a = await device(USERS.ada, "?live&test-hooks", { scheme: "light" });
    await signIn(a);
    await hooksBack(a);
    await startWithBox(a.page);
    const l = await startSession(a);
    const s = await device(USERS.sam, "?live&test-hooks" + l.slice(l.indexOf("#")), { scheme: "light" });
    await signIn(s, true);
    await pressJoin(s);
    await rowIs(s.page, ["AM", "SH"], "Sam in");
    await hooksBack(s);
    await rowIs(s.page, ["AM", "SH"], "Sam back in");
    await sessionBox(s.page);
    await until(a.page, () => !document.getElementById("live-show").hidden, undefined, "Show there");
    const m = await middle(a.page);
    await a.page.mouse.move(m.x + 30, m.y + 10, { steps: 5 });
    await until(s.page, () => document.getElementById("live-pointers").dataset.pointers === "1", undefined, "pointer");
    await a.page.click("#live-show");
    await until(s.page, () => document.getElementById("live-look")?.hidden === false, undefined, "chip");
    await s.page.waitForTimeout(700);
    const ink = await s.page.evaluate(() => getComputedStyle(document.querySelector(".live-pointer-name")).color);
    assert.equal(ink, "rgb(255, 255, 255)", "white name on the person's colour in both themes");
    if (shots) await s.page.screenshot({ path: `${shots}/look-light-1280.png` });
    await stopSession(a);
    await a.context.close();
    await s.context.close();
  });

  assert.deepEqual(errors, [], "no page errors");
  for (const x of [ada, sam]) await x.context.close();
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
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", skip, "-i", a, "-i", b, "-filter_complex", "hstack=inputs=2", "-shortest", `${shots}/live-pointers.webm`]);
  } catch (e) {
    console.log(`no clip: ${e.message}`);
  }
}
if (errors.length) console.log(errors.join("\n"));
process.exit(failed ? 1 : 0);
