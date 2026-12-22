// Checks a deployed copy of the app in a real browser, by its address:
//   node .github/cloudflare/check-site.mjs https://spindlelabs.app/
// Run against the live site (https://spindlelabs.app/), and against
// `wrangler dev` while changing _headers, _redirects, wrangler.jsonc or missing.js. It is not one of the app's browser
// checks (those serve the build themselves); it checks what the host does:
// - the plain address, ?demo and ?all open with no error and the kernel starts,
//   at 1280 px with a mouse and 375 px with taps; a box is modelled (24,000 mm³);
// - the root, index.html and privacy.html are answered at once, never redirected
//   (the offline worker can't use a redirected answer for a page load);
// - the kernel's .wasm comes as application/wasm, kept a year; index.html and the
//   offline worker are asked about on every load; a missing file is a real 404,
//   kept by nobody and with the same security headers;
// - _headers and _redirects are never served;
// - every page carries the security headers (hunt 2026-12-11 E4; the same list as
//   .github/scripts/test_cloudflare.py SECURITY): no framing, opener cut off,
//   cross-origin isolated (COOP same-origin + COEP require-corp: the page's
//   crossOriginIsolated is true, so the kernel can share memory between cores),
//   camera/microphone/location/payments refused, HTTPS kept;
// - ?offline installs the offline worker, every file it keeps is in its cache,
//   and with no network a reload opens the app, the kernel starts, a box is
//   modelled, and the privacy page opens.
import assert from "node:assert/strict";
import { assertNoErrors, launch, watchErrors } from "../../apps/fission/e2e/browser.mjs";
import { startWithBox } from "../../apps/fission/e2e/start.mjs";

const site = new URL(process.argv[2] ?? "http://127.0.0.1:8788/").href;
const kernelUp = (page) => page.waitForFunction(() => /kernel v/.test(document.querySelector("#version")?.textContent ?? ""), null, { timeout: 30000 });
const failures = [];
async function check(name, fn) {
  try {
    await fn();
    console.log(`PASS ${name}`);
  } catch (e) {
    failures.push(name);
    console.log(`FAIL ${name}\n  ${e.message.split("\n").join("\n  ")}`);
  }
}

// Behind an HTTPS proxy (a cloud sandbox), the browser goes through it too; Node's fetch needs NODE_USE_ENV_PROXY=1.
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
const browser = await launch(proxy ? [`--proxy-server=${proxy}`] : []);
const viewports = { 1280: { width: 1280, height: 800 }, 375: { width: 375, height: 740, hasTouch: true, isMobile: true } };
async function fresh(width) {
  const context = watchErrors(await browser.newContext({ viewport: viewports[width], hasTouch: width === 375, isMobile: width === 375, serviceWorkers: "allow" }));
  return { context, page: await context.newPage() };
}

await check("the host's answers: no redirects, types, caching, 404s, rules files hidden", async () => {
  const head = async (path) => {
    const r = await fetch(new URL(path, site), { redirect: "manual" });
    await r.arrayBuffer();
    return r;
  };
  for (const path of ["", "index.html", "privacy.html", "?demo", "offline-sw.js", ".well-known/security.txt"]) {
    const r = await head(path);
    assert.equal(r.status, 200, `/${path} answered ${r.status}${r.headers.get("location") ? ` to ${r.headers.get("location")}` : ""}`);
  }
  const sw = await (await fetch(new URL("offline-sw.js", site))).text();
  const build = JSON.parse(sw.match(/__SPINDLELABS_BUILD__ = (.*);\n/)[1]);
  const wasmPath = build.precache.find((p) => p.endsWith(".wasm"));
  assert.ok(wasmPath, "the offline worker lists the kernel's .wasm");
  const w = await head(wasmPath);
  assert.equal(w.status, 200);
  assert.equal(w.headers.get("content-type"), "application/wasm");
  assert.match(w.headers.get("cache-control") ?? "", /max-age=31536000/);
  assert.match(w.headers.get("cache-control") ?? "", /immutable/);
  for (const path of ["", "index.html", "offline-sw.js"]) {
    const cc = (await head(path)).headers.get("cache-control") ?? "";
    assert.match(cc, /max-age=0|no-cache/, `/${path} is asked about on every load (${cc || "no Cache-Control"})`);
  }
  for (const path of ["assets/no-such-file.js", "no-such-page", "_headers", "_redirects"]) {
    const r = await head(path);
    assert.equal(r.status, 404, `/${path} answered ${r.status}`);
    assert.equal(r.headers.get("cache-control"), "no-store", `/${path} is kept by nobody`);
  }
  const security = {
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    "content-security-policy": "frame-ancestors 'none'",
    "x-frame-options": "DENY",
    "cross-origin-opener-policy": "same-origin",
    "cross-origin-embedder-policy": "require-corp",
    "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), browsing-topics=()",
    "strict-transport-security": "max-age=31536000",
  };
  for (const path of ["", "index.html", "privacy.html", "offline-sw.js", "assets/no-such-file.js"]) {
    const h = (await head(path)).headers;
    for (const [name, value] of Object.entries(security)) assert.equal(h.get(name), value, `/${path} ${name}`);
  }
});

for (const width of [1280, 375]) {
  const tap = width === 375;
  await check(`${width} px: the plain address opens, the kernel starts, a box is 24,000 mm³`, async () => {
    const { context, page } = await fresh(width);
    try {
      await page.goto(site);
      await kernelUp(page);
      assert.equal(await page.evaluate(() => self.crossOriginIsolated), true, "the page is cross-origin isolated");
      await startWithBox(page, tap);
    } finally {
      await context.close();
    }
  });
  await check(`${width} px: ?demo offers the drone tour`, async () => {
    const { context, page } = await fresh(width);
    try {
      await page.goto(`${site}?demo`);
      await kernelUp(page);
      assert.equal(await page.textContent("#demo-tour-offer .demo-tour-title", { timeout: 30000 }), "A racing drone frame, built in SpindleLabs");
    } finally {
      await context.close();
    }
  });
  await check(`${width} px: ?all opens with every preview switch and the kernel starts`, async () => {
    const { context, page } = await fresh(width);
    try {
      await page.goto(`${site}?all`);
      await kernelUp(page);
      await page.waitForTimeout(1500); // anything that fails just after start is heard
    } finally {
      await context.close();
    }
  });
}

await check("?offline: the worker installs, keeps every file, and with no network a reload opens the app and models a box", async () => {
  const { context, page } = await fresh(1280);
  try {
    await page.goto(`${site}?offline`);
    await kernelUp(page);
    // The address only asks; Keep, pressed as a person would, keeps the app.
    await page.waitForSelector('#app-update[data-kind="ask-keep"]', { timeout: 30000 });
    await page.click("#app-update-reload");
    const ok = await page.evaluate(() => Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise((done) => setTimeout(() => done(false), 30000))]));
    assert.ok(ok, "the offline worker installed and is active");
    const sw = await (await fetch(new URL("offline-sw.js", site))).text();
    const build = JSON.parse(sw.match(/__SPINDLELABS_BUILD__ = (.*);\n/)[1]);
    const keptPaths = await page.evaluate(async (v) => (await (await caches.open(`spindlelabs-${v}`)).keys()).map((r) => new URL(r.url).pathname.slice(new URL(".", location.href).pathname.length)).sort(), build.version);
    assert.deepEqual(keptPaths, [...build.precache].sort(), "every file the build keeps is in the cache");
    // With no network, opened at the plain address (as an installed app opens): the app and its kernel come from this device.
    await context.setOffline(true);
    await page.goto(site);
    await kernelUp(page);
    assert.equal(await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL.endsWith("/offline-sw.js")), true, "the page came from the offline worker");
    assert.equal(await page.evaluate(() => navigator.onLine), false);
    assert.equal(await page.evaluate(() => self.crossOriginIsolated), true, "the page the offline worker gave is cross-origin isolated too");
    await startWithBox(page);
    const privacy = await context.newPage();
    await privacy.goto(`${site}privacy.html`);
    assert.match(await privacy.title(), /privacy/i);
  } finally {
    await context.setOffline(false);
    await context.close();
  }
});

await check("no page errors, console errors or failed requests in any of the above", async () => {
  // Offline, a request to the network is refused by the browser on purpose.
  assertNoErrors();
});

await browser.close();
console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
process.exit(failures.length ? 1 : 0);
