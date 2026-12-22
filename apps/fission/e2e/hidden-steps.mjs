// Browser check of two silences first-time users met (beginner runs, 22 Dec 2026): a step back in the timeline, or a step
// suppressed, took bodies off the view with no word, and a size refused said why at the foot of Properties, out of sight.
// At 1366 × 700 with a mouse (dark, then light) and 375 × 667 with taps, a cylinder, then a 40 × 30 × 20 box:
// 1. A step back: the line "1 later step is not shown." over the view, on the screen, over no other control; its button
//    ("Go to the end") is what lies under its own middle, and brings the box back.
// 2. The box suppressed: the line names it, and Unsuppress brings it back.
// 3. Width typed as 0: the reason stands right under the Width box, on the screen without scrolling, read out as the box's
//    description; a width that is fine takes it away.
// Screenshots go to E2E_SHOTS when set. Port 4892. Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { launch, listenErrors, untilBodies } from "./browser.mjs";
import { preview } from "vite";
import { closePanels, insertPreset, openPanel } from "./start.mjs";
import { pinProperties } from "./properties.mjs";

const server = await preview({ preview: { port: 4892, strictPort: true }, logLevel: "error" });
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;

const until = (page, fn, arg, what, timeout = 30000) => page.waitForFunction(fn, arg, { timeout }).catch(() => assert.fail(`${what}: timed out`));
const volume = (page, want) => until(page, (v) => document.querySelector("#volume")?.textContent === v, want, `volume ${want}`);
const line = (page) => page.evaluate(() => {
  const e = document.getElementById("hidden-steps");
  return e.hidden ? null : [e.querySelector("span").textContent, e.querySelector("button").textContent];
});
const lineIs = (page, want) => until(page, (w) => {
  const e = document.getElementById("hidden-steps");
  return JSON.stringify(e.hidden ? null : [e.querySelector("span").textContent, e.querySelector("button").textContent]) === w;
}, JSON.stringify(want), `the line reads ${JSON.stringify(want)}`);
/** The line is whole on the screen, over no control that is shown, and its button is what a press at its middle meets. */
async function placed(page, width) {
  const bad = await page.evaluate(() => {
    const line = document.getElementById("hidden-steps");
    const r = line.getBoundingClientRect();
    const b = document.getElementById("hidden-steps-go").getBoundingClientRect();
    const out = [];
    if (r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) out.push("off the screen");
    if (line.scrollWidth > line.clientWidth) out.push("cut off");
    if (document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.id !== "hidden-steps-go") out.push("its button is covered");
    for (const e of document.querySelectorAll("button, input, select, a, [role=button]")) {
      if (line.contains(e) || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const o = e.getBoundingClientRect();
      if (o.width === 0 || o.right <= r.left || o.left >= r.right || o.bottom <= r.top || o.top >= r.bottom) continue;
      const [x, y] = [(Math.max(o.left, r.left) + Math.min(o.right, r.right)) / 2, (Math.max(o.top, r.top) + Math.min(o.bottom, r.bottom)) / 2];
      const top = document.elementFromPoint(x, y);
      if (top === e || e.contains(top) || line.contains(top)) out.push(`over ${e.id || e.className || e.textContent}`);
    }
    return out;
  });
  assert.deepEqual(bad, [], `the line at ${width} px`);
}

try {
  for (const [name, width, height, tap, colorScheme] of [["dark", 1366, 700, false, "dark"], ["light", 1366, 700, false, "light"], ["phone", 375, 667, true, "light"]]) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: tap, isMobile: tap, colorScheme });
    const page = await context.newPage();
    await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
    listenErrors(page, errors);
    const press = (sel) => (tap ? page.tap(sel) : page.click(sel));
    const shot = async (what) => shots && (await page.screenshot({ path: `${shots}/hidden-steps-${name}-${what}.png` }));
    await page.goto("http://localhost:4892/?test-hooks#design");
    await page.locator("#start-hint").waitFor();
    await insertPreset(page, "cylinder", tap);
    await insertPreset(page, "box", tap); // another shape: two alike are one body in the kernel
    await untilBodies(page, 2);
    await closePanels(page, tap);
    assert.equal(await line(page), null, "nothing hidden, nothing said");

    // 1. Stepped back.
    await press('.timeline-marker-button[data-button="back"]');
    await lineIs(page, ["1 later step is not shown.", "Go to the end"]);
    await untilBodies(page, 1);
    await placed(page, width);
    await shot("back");
    await press("#hidden-steps-go");
    await untilBodies(page, 2);
    await lineIs(page, null);

    // 2. The box suppressed from the timeline bar.
    const last = page.locator("#timeline li[data-item]").last();
    await last.scrollIntoViewIfNeeded();
    const label = await last.evaluate((e) => e.title.split("\n")[0]);
    if (tap) {
      await last.tap(); // its ⋯ shows once it is picked
      await page.locator("#timeline [data-more]").last().tap();
    } else await last.click({ button: "right" });
    await until(page, () => document.getElementById("row-menu").open, null, `${label}'s menu`);
    await press("#row-menu-suppress");
    await until(page, () => /^.+ is suppressed, not deleted\.$/.test(document.querySelector("#hidden-steps span").textContent) && !document.getElementById("hidden-steps").hidden, null, "the suppressed step is named");
    await untilBodies(page, 1);
    await placed(page, width);
    await shot("suppressed");
    await press("#hidden-steps-go");
    await untilBodies(page, 2);
    await lineIs(page, null);

    // 3. A size refused.
    await pinProperties(page);
    await openPanel(page, "properties", tap);
    await page.locator("#width").waitFor();
    await page.fill("#width", "0");
    await until(page, () => document.getElementById("error").textContent !== "", null, "the size is refused");
    const [box, why] = [await page.locator("#width").boundingBox(), await page.locator("#error").boundingBox()];
    assert.ok(why.y >= box.y + box.height - 1 && why.y - (box.y + box.height) < 24, `the reason is right under the box: ${JSON.stringify({ box, why })}`);
    assert.ok(why.y + why.height <= height && why.x >= 0 && why.x + why.width <= width, `on the screen: ${JSON.stringify(why)}`);
    assert.equal(await page.evaluate(() => document.elementFromPoint(...(({ x, y, width: w, height: h }) => [x + w / 2, y + h / 2])(document.getElementById("error").getBoundingClientRect())).id), "error", "nothing over it");
    assert.match(await page.getAttribute("#width", "aria-describedby"), /\berror\b/);
    await shot("refused");
    await page.fill("#width", "50");
    await until(page, () => document.getElementById("error").textContent === "", null, "a fine width takes the words away");
    await volume(page, "30,000 mm³"); // 50 × 30 × 20
    await context.close();
    console.log(`ok - ${name}, ${width} px`);
  }
  assert.deepEqual(errors, []);
  console.log("hidden-steps: ok");
} finally {
  await browser.close();
  await server.close();
}
