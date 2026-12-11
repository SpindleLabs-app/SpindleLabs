// The landing page's "Its own exact geometry engine" section in the browser (index.html .landing-kernel,
// src/styles/landing-kernel.css; Ben 2026-12-11; its words in landing-kernel.test.mjs). On a first visit, scrolled to:
// at 1280 px its plain paragraph and its technical one sit side by side under the heading, the technical one quieter
// (smaller, the muted colour); at 375 px they stack; the section lines up with Where it is today, nothing spills
// sideways, and its link is a real one to the README's About the kernel. Deliberate break: the section's own
// style rules taken out (the paragraphs then stack at 1280 px and the check must fail). Screenshots to E2E_SHOTS. Port 4899.
import assert from "node:assert/strict";
import { preview } from "vite";
import { chosen, launch, listenErrors } from "./browser.mjs";

const server = await preview({ preview: { port: 4899, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4899/";
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;

/** A first visit (the landing page), optionally with the section's styles served empty. */
async function firstVisit(width, height, tap, emptyStyles = false) {
  const context = await browser.newContext({ landing: true, viewport: { width, height }, hasTouch: tap, isMobile: tap });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  listenErrors(page, errors);
  await page.goto(url);
  await page.waitForFunction(() => document.documentElement.classList.contains("landing"), null, { timeout: 10000 });
  if (emptyStyles) {
    // The build bundles every stylesheet into one file, so the break takes out the section's own rules there.
    const gone = await page.evaluate(() => {
      let n = 0;
      const strip = (list) => {
        for (let i = list.cssRules.length - 1; i >= 0; i--) {
          const r = list.cssRules[i];
          if (r.cssRules && !r.selectorText) strip(r);
          else if (/landing-kernel/.test(r.selectorText ?? "")) (list.deleteRule(i), n++);
        }
      };
      for (const sheet of document.styleSheets) strip(sheet);
      return n;
    });
    assert.ok(gone >= 6, `the break took out the section's rules (${gone})`);
  }
  return page;
}

/** The section scrolled to, and where its pieces sit. */
async function laidOut(page) {
  await page.locator("#landing .landing-kernel").scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  return page.evaluate(() => {
    const box = (el) => el.getBoundingClientRect().toJSON();
    const s = document.querySelector("#landing .landing-kernel");
    const [plain, detail] = [...s.querySelectorAll(".landing-kernel-cols p")];
    const status = document.querySelector("#landing .landing-status");
    const landing = document.getElementById("landing");
    const link = s.querySelector("a");
    const style = (el) => getComputedStyle(el);
    return {
      section: box(s),
      heading: box(s.querySelector("h2")),
      plain: box(plain),
      detail: box(detail),
      status: box(status),
      plainSize: parseFloat(style(plain).fontSize),
      detailSize: parseFloat(style(detail).fontSize),
      plainColour: style(plain).color,
      detailColour: style(detail).color,
      link: { href: link.href, ...box(link) },
      spill: landing.scrollWidth - landing.clientWidth,
    };
  });
}

/** Side by side (wide) or stacked (narrow), quieter detail, lined up with Where it is today, nothing sideways. */
function looksRight(l, width, wide, what) {
  assert.ok(l.spill <= 0, `${what}: nothing spills sideways (${l.spill} px)`);
  assert.ok(Math.abs(l.section.left - l.status.left) < 1 && Math.abs(l.section.width - l.status.width) < 1, `${what}: lined up with Where it is today`);
  assert.ok(l.section.left >= 0 && l.section.right <= width, `${what}: inside the window`);
  assert.ok(l.plain.top > l.heading.bottom, `${what}: the words under the heading`);
  if (wide) {
    assert.ok(Math.abs(l.plain.top - l.detail.top) < 1 && l.detail.left >= l.plain.right, `${what}: the two paragraphs side by side (${l.plain.top}/${l.detail.top}, ${l.plain.right}..${l.detail.left})`);
  } else {
    assert.ok(l.detail.top >= l.plain.bottom, `${what}: the two paragraphs stacked`);
    assert.ok(l.plain.width > width - 60, `${what}: each the full width (${l.plain.width})`);
  }
  assert.ok(l.detailSize < l.plainSize, `${what}: the detail smaller (${l.detailSize} < ${l.plainSize})`);
  assert.notEqual(l.detailColour, l.plainColour, `${what}: the detail in the quieter colour`);
  assert.equal(l.link.href, "https://github.com/SpindleLabs-app/SpindleLabs#about-the-kernel", `${what}: the link`);
  assert.ok(l.link.height >= 20 && l.link.top > Math.max(l.plain.bottom, l.detail.bottom), `${what}: the link under the words`);
}

let failed = 0;
async function check(name, fn) {
  if (!chosen(name)) return;
  try {
    await fn();
    console.log(`ok - ${name}`);
  } catch (e) {
    failed++;
    console.log(`not ok - ${name}\n  ${e.message.split("\n").join("\n  ")}`);
  }
}

try {
  await check("1280 px with a mouse: the engine section, its two paragraphs side by side, the link to the README", async () => {
    const page = await firstVisit(1280, 800, false);
    try {
      looksRight(await laidOut(page), 1280, true, "1280 px");
      if (shots) await page.locator("#landing .landing-kernel").screenshot({ path: `${shots}/landing-kernel-1280.png` });
    } finally {
      await page.context().close();
    }
  });

  await check("375 px with taps: the engine section stacked, nothing sideways", async () => {
    const page = await firstVisit(375, 812, true);
    try {
      looksRight(await laidOut(page), 375, false, "375 px");
      if (shots) await page.locator("#landing .landing-kernel").screenshot({ path: `${shots}/landing-kernel-375.png` });
    } finally {
      await page.context().close();
    }
  });

  await check("deliberate break: the section's own style rules taken out, so its paragraphs stack at 1280 px and the check fails", async () => {
    const page = await firstVisit(1280, 800, false, true);
    try {
      await assert.rejects(async () => looksRight(await laidOut(page), 1280, true, "unstyled"), /side by side|lined up/);
    } finally {
      await page.context().close();
    }
  });

  assert.deepEqual(errors, [], "no page or console errors");
} finally {
  await browser.close();
  await server.close();
}
if (failed) process.exit(1);
