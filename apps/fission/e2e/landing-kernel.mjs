// The landing page's "Its own exact geometry engine" section in the browser (index.html .landing-kernel,
// src/styles/landing-kernel.css; Ben 2026-12-11; its words in landing-kernel.test.mjs). On a first visit, scrolled to:
// at 1280 px its plain paragraph and its technical one sit side by side under the heading, the technical one quieter
// (smaller, the muted colour); at 375 px they stack; the section lines up with Where it is today, nothing spills
// sideways, and its link opens the guide in place at "How the kernel is built and tested" (Ben, 2026-12-12), whose
// More shows the technical side and the link to the README's numbers; Escape closes the panel, then the guide, and the
// landing page is still there. The nav's small GitHub mark links to the repository and stays on a phone. Deliberate
// breaks: the section's own style rules taken out (the paragraphs then stack at 1280 px and the check must fail); the
// guide link's data-guide taken off (it then leaves the page for ?guide=testing, and the in-place check must fail). Screenshots to E2E_SHOTS. Port 4899.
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
    const plain = s.querySelector(".landing-kernel-top p"), detail = s.querySelector(".landing-kernel-detail");
    const status = document.querySelector("#landing .landing-status");
    const landing = document.getElementById("landing");
    const link = s.querySelector("a");
    const style = (el) => getComputedStyle(el);
    return {
      section: box(s),
      heading: box(s.querySelector("h2")),
      plain: box(plain),
      detail: box(detail),
      art: box(s.querySelector(".landing-kernel-art")),
      measured: box(s.querySelector(".landing-measured")),
      specs: box(s.querySelector(".landing-specs")),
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
    assert.ok(l.art.left >= l.plain.right && l.art.top < l.plain.bottom && l.art.bottom > l.heading.top, `${what}: the drawing side by side with the words (${l.plain.right}..${l.art.left})`);
  } else {
    assert.ok(l.art.top >= l.plain.bottom, `${what}: the drawing stacked under the words`);
    assert.ok(l.plain.width > width - 60, `${what}: the words the full width (${l.plain.width})`);
  }
  // Then what was measured and the numbers, and the detail last.
  assert.ok(l.measured.top >= Math.max(l.link.bottom, l.art.bottom) && l.detail.top >= Math.max(l.measured.bottom, l.specs.bottom), `${what}: the words, what was measured, then the detail`);
  assert.ok(l.detailSize < l.plainSize, `${what}: the detail smaller (${l.detailSize} < ${l.plainSize})`);
  assert.notEqual(l.detailColour, l.plainColour, `${what}: the detail in the quieter colour`);
  assert.ok(l.link.href.endsWith("/?guide=testing"), `${what}: the link (${l.link.href})`);
  assert.ok(l.link.height >= 20 && l.link.top >= l.plain.bottom, `${what}: the link under the words`);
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

/** Presses How it's built and tested; where that leaves the page, the guide and its More panel. */
async function throughTheLink(page, tap) {
  const link = page.locator("#landing .landing-kernel a");
  await link.scrollIntoViewIfNeeded();
  await (tap ? link.tap() : link.click());
  await page.waitForSelector("dialog.guide[open]", { timeout: 10000 });
  await page.waitForFunction(() => document.querySelector("dialog.guide")?.dataset.chapter === "testing", null, { timeout: 5000 });
  await page.waitForTimeout(400);
  const card = await page.evaluate(() => {
    const c = document.querySelector('.guide-chapter[data-id="testing"] .guide-card').getBoundingClientRect();
    return { top: c.top, bottom: c.bottom, left: c.left, right: c.right, title: document.querySelector('.guide-chapter[data-id="testing"] h2').textContent };
  });
  const more = page.locator('.guide-chapter[data-id="testing"] .guide-more-open');
  await (tap ? more.tap() : more.click());
  await page.waitForSelector(".guide-more:not([hidden])");
  const panel = await page.evaluate(() => {
    const p = document.querySelector(".guide-more");
    const b = p.getBoundingClientRect();
    const a = p.querySelector(".guide-more-link a");
    return { box: { top: b.top, bottom: b.bottom, left: b.left, right: b.right }, text: p.textContent, href: a?.href, target: a?.target, focused: p.contains(document.activeElement) || document.activeElement === p };
  });
  return { url: page.url(), landing: await page.evaluate(() => document.documentElement.classList.contains("landing")), card, panel };
}

/** What the link did is right: in place, at the chapter, its card on screen, More's panel on screen with the facts and the README link. */
function linkRight(r, width, height, what) {
  assert.equal(new URL(r.url).search, "", `${what}: the page stayed (${r.url})`);
  assert.equal(r.landing, true, `${what}: the landing page is still behind the guide`);
  assert.equal(r.card.title, "How the kernel is built and tested");
  assert.ok(r.card.top >= 0 && r.card.bottom <= height && r.card.left >= 0 && r.card.right <= width, `${what}: the card on screen ${JSON.stringify(r.card)}`);
  const p = r.panel.box;
  assert.ok(p.top >= 0 && p.bottom <= height && p.left >= 0 && p.right <= width, `${what}: More's panel on screen ${JSON.stringify(p)}`);
  for (const said of ["For the technical", "Over 5,000 automated tests", "708 planted bugs", "Words in this chapter", "mutation testing"]) assert.ok(r.panel.text.includes(said), `${what}: More says ${said}`);
  assert.equal(r.panel.href, "https://github.com/SpindleLabs-app/SpindleLabs#measured-reliability");
  assert.equal(r.panel.target, "_blank");
  assert.ok(r.panel.focused, `${what}: focus moved into the panel`);
}

/** Escape closes More, then the guide; the landing page is still there with focus back on the link. */
async function escapeBack(page) {
  await page.keyboard.press("Escape");
  await page.waitForTimeout(100);
  assert.equal(await page.isVisible(".guide-more"), false, "Escape closed More");
  assert.ok(await page.$("dialog.guide[open]"), "the first Escape closes only the panel");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector("dialog.guide"), null, { timeout: 3000 });
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains("landing")), true, "back on the landing page");
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "How it's built and tested", "focus back on the link");
}

/** The nav's GitHub mark: there, a real link with a name, one plain colour, inside the window. */
async function githubMark(page, width) {
  const g = await page.evaluate(() => {
    const a = document.querySelector("#landing .landing-github");
    const b = a.getBoundingClientRect();
    const fills = [...a.querySelectorAll("path")].map((p) => getComputedStyle(p).fill);
    return { href: a.href, label: a.getAttribute("aria-label"), box: { left: b.left, right: b.right, top: b.top, width: b.width, height: b.height }, fills, colour: getComputedStyle(a).color, visible: getComputedStyle(a).display !== "none" };
  });
  assert.equal(g.href, "https://github.com/SpindleLabs-app/SpindleLabs");
  assert.equal(g.label, "SpindleLabs on GitHub");
  assert.ok(g.visible && g.box.width >= 24 && g.box.height >= 24, `the mark shows, big enough to press ${JSON.stringify(g.box)}`);
  assert.ok(g.box.left >= 0 && g.box.right <= width && g.box.top >= 0 && g.box.top < 80, `in the nav, inside the window ${JSON.stringify(g.box)}`);
  assert.equal(new Set(g.fills).size, 1, "one colour");
  assert.equal(g.fills[0], g.colour, "the nav's own colour");
}

try {
  await check("1280 px with a mouse: the engine section, its words and drawing side by side, the link to the README", async () => {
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

  for (const [width, height, tap] of [
    [1280, 800, false],
    [375, 812, true],
  ]) {
    await check(`${width} px: How it's built and tested opens the guide in place at its chapter; More has the technical side; Escape twice returns`, async () => {
      const page = await firstVisit(width, height, tap);
      try {
        await githubMark(page, width);
        if (shots) await page.screenshot({ path: `${shots}/landing-nav-${width}.png`, clip: { x: 0, y: 0, width, height: 90 } });
        const r = await throughTheLink(page, tap);
        if (shots) await page.screenshot({ path: `${shots}/guide-testing-more-${width}.png` });
        linkRight(r, width, height, `${width} px`);
        await escapeBack(page);
      } finally {
        await page.context().close();
      }
    });
  }

  await check("deliberate break: the link's data-guide taken off, so it leaves the page and the in-place check fails", async () => {
    const page = await firstVisit(1280, 800, false);
    try {
      await page.evaluate(() => document.querySelector("#landing .landing-kernel a").removeAttribute("data-guide"));
      await assert.rejects(async () => linkRight(await throughTheLink(page, false), 1280, 800, "no data-guide"), /the page stayed|landing page is still/);
    } finally {
      await page.context().close();
    }
  });

  await check("deliberate break: the section's own style rules taken out, so its drawing falls under the words at 1280 px and the check fails", async () => {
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
