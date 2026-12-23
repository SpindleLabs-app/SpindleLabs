// The app's own code that can't start, in the browser (engines hunt 2026-12-22): a start file refused, on the app's page
// and behind the landing page, at 1280 px and at 375 px with taps. The loading shapes used to stay for good; now words
// and a Reload button are there, on screen and pressable, and Reload opens the app once the file can be had. A served
// script this browser can't read says the browser is too old. Control: untouched, the app starts with none of it.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { preview } from "vite";
import { assertNoErrors, launch, watchErrors } from "./browser.mjs";

const DIST = process.env.E2E_DIST ? process.env.E2E_DIST.replace(/\/?$/, "/") : fileURLToPath(new URL("../dist/", import.meta.url));
const PORT = 4986;
const server = await preview({ build: { outDir: DIST }, preview: { port: PORT, strictPort: true }, logLevel: "error" });
const url = `http://localhost:${PORT}/`;
const shots = process.env.E2E_SHOTS;
const browser = await launch();
let failed = 0;
async function check(name, fn) {
  try {
    await fn();
    assertNoErrors();
    console.log(`ok - ${name}`);
  } catch (e) {
    failed++;
    try {
      assertNoErrors(); // this check's own, never left for the next
    } catch (seen) {
      console.log(`  ${seen.message}`);
    }
    console.log(`not ok - ${name}\n  ${String(e.stack ?? e).split("\n").slice(0, 5).join("\n  ")}`);
  }
}
/** What refusing the start file causes on purpose: the refused request and the console's line for it. */
const REFUSED = [/net::ERR_INTERNET_DISCONNECTED/, /index-[^/]*\.js/];
const ENTRY = /\/assets\/index-[^/]*\.js$/;
const started = (page) => page.waitForSelector("#app-skeleton", { state: "detached", timeout: 30000 });

for (const [width, height] of [[1280, 800], [375, 667]]) {
  const tap = width === 375;
  for (const landing of [false, true]) {
    await check(`${width} px, ${landing ? "from the landing page" : "the app's page"}: a start file that didn't download says so; Reload opens the app`, async () => {
      const context = await browser.newContext({ landing, viewport: { width, height }, hasTouch: tap, isMobile: tap });
      const page = await context.newPage();
      watchErrors(page, REFUSED);
      await page.route(ENTRY, (route) => route.abort("internetdisconnected"));
      await page.goto(landing ? url : `${url}#design`);
      const press = (selector) => (tap ? page.tap(selector) : page.click(selector));
      if (landing) await press('#landing a[data-landing="start"]');
      const words = page.locator("#app-skeleton.start-lost[role=alert]");
      await words.waitFor({ timeout: 10000 });
      assert.match(await words.innerText(), /couldn't finish loading/);
      assert.equal(await words.evaluate((e) => getComputedStyle(e).opacity), "1", "seen, not only there");
      if (shots) await page.screenshot({ path: `${shots}/start-lost-${width}${landing ? "-landing" : ""}.png` });
      await page.unroute(ENTRY);
      await Promise.all([page.waitForNavigation(), press("#app-skeleton button")]);
      await started(page);
      await context.close();
    });
  }
}

await check("code this browser can't read says the browser is too old", async () => {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  watchErrors(page, [/SyntaxError|Unexpected|expected|keyword|let is disallowed/i]); // the unreadable script's own
  await page.route(ENTRY, (route) => route.fulfill({ contentType: "text/javascript", body: "let = = ;" }));
  await page.goto(`${url}#design`);
  await page.locator("#app-skeleton.start-lost").waitFor({ timeout: 10000 });
  assert.match(await page.locator("#app-skeleton").innerText(), /too old to open SpindleLabs/);
});

await check("control: untouched, the app starts and says none of it", async () => {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  watchErrors(page);
  await page.goto(`${url}#design`);
  await started(page);
  assert.equal(await page.locator(".start-lost").count(), 0);
});

await browser.close();
await server.close();
process.exit(failed ? 1 : 0);
