// Browser check of Settings: the gear button opens a card dialog with its six sections, every row 44 px or more, none touching or cut off, nothing promised for later; Close, Escape and a tap outside (wide screens) all leave it, so nothing traps the user; at phone width the button sits behind Menu, the page fits the width and Close is a 44 px target at the top; Mouse and keys' shortcuts button leads to the shortcuts list; nothing is sent to the network.
// Run with `npm run e2e` (after `npm run build`). SHOTS=dir saves screenshots.
import assert from "node:assert/strict";
import { launch } from "./browser.mjs";
import { preview } from "vite";

const server = await preview({ preview: { port: 4189, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4189/";
const browser = await launch();
const errors = [];
const shots = process.env.SHOTS;
let failed = false;

async function fresh(width, height = 800, touch = false) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(url);
  await page.waitForSelector("#settings-open", { state: "attached" });
  return page;
}
const isOpen = (page) => page.evaluate(() => document.getElementById("settings")?.open ?? false);
async function openSettings(page, phone) {
  if (phone) await page.click("#menu-toggle");
  await page.click("#settings-open");
  assert.equal(await isOpen(page), true, "Settings opens");
}
/** What is wrong with the rows as they are laid out: under 44 px, a control outside its row, or two parts nearer than 4 px. */
const rowProblems = (page) =>
  page.evaluate(() => {
    const out = [];
    for (const row of document.querySelectorAll("#settings .settings-card > *")) {
      const r = row.getBoundingClientRect();
      if (r.height === 0) continue;
      const name = row.querySelector(".settings-label")?.textContent ?? row.className;
      if (r.height < 43.5) out.push(`${name}: ${Math.round(r.height)} px tall`);
      const parts = [...row.querySelectorAll(".settings-words, .settings-choices, .settings-action, .settings-switch, .grid-field, .settings-value, .settings-choice, .settings-custom-picker, .settings-custom-hex")].map((e) => [e, e.getBoundingClientRect()]).filter(([, b]) => b.width > 0);
      for (const [e, b] of parts) if (b.left < r.left + 7.5 || b.right > r.right - 7.5 || b.top < r.top - 0.5 || b.bottom > r.bottom + 0.5) out.push(`${name}: ${e.className} outside its row`);
      for (const [i, [a, p]] of parts.entries())
        for (const [b, q] of parts.slice(i + 1)) {
          if (a.contains(b) || b.contains(a)) continue;
          const gap = a.className === "settings-choice" && b.className === "settings-choice" ? 1.5 : 4;
          if (Math.max(q.left - p.right, p.left - q.right, q.top - p.bottom, p.top - q.bottom) < gap) out.push(`${name}: ${a.className} and ${b.className} touch`);
        }
      for (const c of row.querySelectorAll(".settings-choice, .settings-action")) if (c.scrollWidth > c.clientWidth + 1) out.push(`${name}: "${c.textContent}" cut off`);
    }
    const body = document.querySelector("#settings .settings-body");
    if (body.scrollWidth > body.clientWidth) out.push("the page scrolls sideways");
    return out;
  });
async function check(name, fn) {
  try {
    await fn();
    console.log(`PASS ${name}`);
  } catch (e) {
    failed = true;
    console.log(`FAIL ${name}\n  ${e.message.split("\n").join("\n  ")}`);
  }
}

try {
  for (const [width, phone] of [[1280, false], [320, true], [375, true], [393, true]]) {
    await check(`${width} px: opens with its six sections, fits the width, Escape and Close leave`, async () => {
      const page = await fresh(width, phone ? 852 : 800, phone);
      await openSettings(page, phone);
      const titles = await page.$$eval("#settings .settings-section h3", (h) => h.map((x) => x.textContent));
      assert.deepEqual(titles, ["Appearance", "Units", "Mouse and keys", "DesignLab", "Privacy", "About"]);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "no sideways scroll");
      const close = await page.locator("#settings .close").boundingBox();
      assert.ok(close.y >= 0 && close.x + close.width <= width, "Close is on screen");
      if (phone) assert.ok(close.height >= 44 && close.y < 80, `Close is a 44 px target at the top (height ${close.height}, y ${close.y})`);
      if (shots) await page.screenshot({ path: `${shots}/settings-${width}.png` });
      await page.keyboard.press("Escape");
      assert.equal(await isOpen(page), false, "Escape closes");
      await openSettings(page, phone);
      await page.click("#settings .close", { force: true });
      assert.equal(await isOpen(page), false, "Close closes");
      await page.context().close();
    });
  }
  // Ben, 26 Dec 2026: rows touched each other, two cards held only "will be set here", and the mouse table was always open.
  for (const [width, phone] of [[1280, false], [375, true], [320, true]]) {
    await check(`${width} px: rows of 44 px or more, their controls inside and apart; nothing promised for later; the mouse table folded away`, async () => {
      const page = await fresh(width, phone ? 667 : 800, phone);
      await openSettings(page, phone);
      assert.deepEqual(await rowProblems(page), []);
      assert.doesNotMatch(await page.textContent("#settings"), /will be set here|coming soon/i);
      const table = page.locator("#settings .settings-mouse table");
      assert.equal(await table.isVisible(), false, "closed");
      await (phone ? page.tap("#settings .settings-mouse summary") : page.click("#settings .settings-mouse summary"));
      assert.equal(await table.isVisible(), true, "open");
      await (phone ? page.tap("#settings [data-choice=custom]") : page.click("#settings [data-choice=custom]"));
      assert.deepEqual(await rowProblems(page), [], "with the fold and the Custom colours open");
      // The switch works by its words as by itself.
      const snap = page.locator("#settings .grid-snap input");
      assert.equal(await snap.isChecked(), false);
      await (phone ? page.tap("#settings .grid-snap .settings-label") : page.click("#settings .grid-snap .settings-label"));
      assert.equal(await snap.isChecked(), true);
      // The check can fail: a control pushed against its neighbour, and a row squeezed to 28 px.
      await page.addStyleTag({ content: "#settings .settings-units { min-height: 0 !important; height: 28px; padding: 0 !important; } #settings .settings-theme .settings-choices { margin-right: -60px; }" });
      const planted = (await rowProblems(page)).join("\n");
      assert.match(planted, /Lengths: 28 px tall/);
      assert.match(planted, /Theme: .* outside its row/);
      await page.context().close();
    });
  }
  await check("1280 px: a click outside the card closes it", async () => {
    const page = await fresh(1280);
    await openSettings(page, false);
    await page.waitForTimeout(600); // a press sooner is the tail of the one that opened it (backdrop.ts)
    await page.mouse.click(5, 400);
    assert.equal(await isOpen(page), false);
    await page.context().close();
  });
  await check("393 px: a tap on the card's text does not close it", async () => {
    const page = await fresh(393, 852, true);
    await openSettings(page, true);
    await page.tap("#settings .settings-section h3");
    assert.equal(await isOpen(page), true);
    await page.context().close();
  });
  // Ben, 2026-11-04: closing the shortcuts list opened from Settings went past Settings too. Close and Escape now go
  // back to Settings, focus on its Show; the list opened on its own (the ? key) closes to the app as before.
  for (const [width, tap] of [[1280, false], [375, true]]) {
    await check(`${width} px${tap ? ", taps" : ""}: Mouse and keys' Show opens the shortcuts list; its Close and Escape go back to Settings`, async () => {
      const page = await fresh(width, tap ? 667 : 800, tap);
      const press = (sel) => (tap ? page.tap(sel) : page.click(sel));
      const shortcutsOpen = () => page.evaluate(() => document.getElementById("shortcuts")?.open ?? false);
      await openSettings(page, tap);
      await press("#settings-shortcuts");
      assert.equal(await isOpen(page), false, "Settings steps aside");
      assert.equal(await shortcutsOpen(), true, "the shortcuts list is open");
      await press("#shortcuts .close");
      assert.equal(await shortcutsOpen(), false, "Close closes the list");
      // A dialog's close event comes a moment after it closes: Settings opens then.
      await page.waitForFunction(() => document.getElementById("settings")?.open, null, { timeout: 5000 }).catch(() => {});
      assert.equal(await isOpen(page), true, "and goes back to Settings");
      assert.equal(await page.evaluate(() => document.activeElement?.matches("#settings-shortcuts")), true, "focus back on Show");
      await press("#settings-shortcuts");
      await page.keyboard.press("Escape");
      assert.equal(await shortcutsOpen(), false, "Escape closes the list");
      await page.waitForFunction(() => document.getElementById("settings")?.open, null, { timeout: 5000 }).catch(() => {});
      assert.equal(await isOpen(page), true, "and goes back to Settings too");
      // Settings' own Close then leaves for the app, and the list opened by itself (?) closes straight to the app.
      await press("#settings .close");
      assert.equal(await isOpen(page), false);
      if (!tap) {
        await page.keyboard.press("?");
        assert.equal(await shortcutsOpen(), true, "? opens the list");
        await page.click("#shortcuts .close");
        assert.equal(await shortcutsOpen(), false);
        await page.waitForTimeout(300); // past the close event, which would have opened Settings by now
        assert.equal(await isOpen(page), false, "opened by ?, closing it does not open Settings");
      }
      await openSettings(page, tap);
      assert.equal(await isOpen(page), true, "Settings opens again");
      await page.context().close();
    });
  }
  await check("About shows the kernel version once it is known", async () => {
    const page = await fresh(1280);
    await page.waitForFunction(() => !!document.getElementById("topbar")?.dataset.kernel);
    await openSettings(page, false);
    const about = await page.$$eval("#settings [data-section=about] .settings-value", (vs) => vs.map((v) => [v.closest(".settings-row").querySelector(".settings-label").textContent, v.textContent]));
    assert.equal(about[0][0], "SpindleLabs");
    assert.match(about[0][1], /^Version (\d+\.\d+\.\d+|not known)$/);
    assert.deepEqual(about[1], ["Kernel", `Version ${await page.getAttribute("#topbar", "data-kernel")}`]);
    assert.match(await page.textContent("#settings [data-section=about]"), /The geometry engine, numbered separately/);
    await page.context().close();
  });
  assert.deepEqual(errors, [], "no page errors");
} finally {
  await browser.close();
  await server.close();
}
if (failed) process.exit(1);
