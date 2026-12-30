// Browser check of the window's layout: on a wide window everything floats over
// one 3D picture that fills it (viewport bleed.ts). The browser is a card down
// the right, the properties under it in the same column (they fold to a strip), the timeline a thin
// card along the bottom, clear of the view's own buttons (each item in build
// order, the rollback marker between two, rolled-back items greyed, a
// suppressed one crossed out), the browser is one rounded card (UX2; its
// rows were compact blocks with the view between them, SF3d) whose words
// stay readable over a white or black view, the browser folds away, and the view bar's
// Full screen button goes in and out of full screen. Each layout check is
// also run on the page with the old layout forced back by a style, and must
// fail there. Split view keeps its browser columns; a workspace with no
// timeline (Image) gives the row back; at 375 px the timeline stays under the view,
// and the opened browser is a bottom sheet over the view (U5) with nothing wider than the screen. Screenshots
// at 1280 and 375 px go to E2E_SHOTS when set. From U0a the rows are slim
// single lines like Fusion's (a long label ends in "…" with the whole of it
// in the tooltip), the Timeline and Origin groups start folded, a row's ⋯
// shows only under the mouse, and a five-item design needs no scroll bar.
// Loading the page (fresh, or reopening a saved part, at 1280, 1920 and 375 px)
// never makes the window scroll, so no scroll bar flashes while it settles.
// Run with `npm run e2e` (after `npm run build`).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { launch } from "./browser.mjs";
import { preview } from "vite";
import { closePanels, reloadEmpty, startWithBox, switchTo } from "./start.mjs";

const server = await preview({ preview: { port: 4198, strictPort: true }, logLevel: "error" });
const url = "http://localhost:4198/?all-workspaces"; // Split and every workspace listed (src/listed-workspaces.ts)
const browser = await launch();
const errors = [];
const shots = process.env.E2E_SHOTS;

async function fresh(width = 1280) {
  const context = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: width < 700 });
  const page = await context.newPage();
  await page.addInitScript(() => indexedDB.deleteDatabase("fission"));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto(url);
  await startWithBox(page); // a new project starts empty (U0c): the 40 × 30 × 20 box, inserted
  return page;
}

/** The boxes the checks read, in page pixels, and what is on top at a few points. */
const measure = (page) =>
  page.evaluate(() => {
    const box = (sel) => {
      const el = document.querySelector(sel);
      if (!el || getComputedStyle(el).display === "none") return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
    };
    const browser = box("#browser");
    const onTop = (x, y) => {
      const el = document.elementFromPoint(x, y);
      return el?.closest("#browser") ? "browser" : el?.tagName === "CANVAS" ? "canvas" : (el?.id || el?.className || el?.tagName);
    };
    return {
      window: { w: innerWidth, h: innerHeight },
      viewport: box("#viewport"),
      browser,
      properties: box("#properties"),
      timeline: box("#timeline"),
      bar: box("#view-controls"),
      toolbar: box("#toolbar"),
      canvas: box("#viewport > canvas"),
      // A browser row's middle, and a point 20 px left of its column, below the view cube.
      atBrowser: browser && onTop(browser.x + 30, browser.y + 12),
      besideBrowser: browser && onTop(browser.x - 20, browser.y + 160),
    };
  });

/** The room between the cards and round the window, px (tool-dock.css), and how wide the right-hand cards are at 1280 px. */
const GAP = 10;
const CARD = 300;
/** The labs down the left side: 8 px in and 80 px wide. */
const RAIL = 88;
const about = (got, want, what) => assert.ok(Math.abs(got - want) <= 1, `${what}: ${got}, want ${want}`);

/** The floating browser at 1280 px: a card at the top of the right-hand column, over a picture that fills the window. */
function checkFloating(m) {
  about(m.browser.right, m.window.w - GAP, "the browser is the right-hand card, a gap in from the window's side");
  about(m.browser.w, CARD, "the browser's width");
  about(m.browser.y, m.viewport.y, "the browser's top is level with the view's");
  about(m.browser.x - m.viewport.right, GAP, "a gap between the view and the browser: the part is framed clear of it");
  assert.deepEqual([m.canvas.x, m.canvas.y, m.canvas.w, m.canvas.h].map(Math.round), [0, 0, m.window.w, m.window.h], "the picture fills the window, on under the cards");
  assert.equal(m.atBrowser, "browser", "the browser is on top of the view");
  assert.equal(m.besideBrowser, "canvas", "the part shows right beside it");
}

/** WCAG's relative luminance of an sRGB colour [r, g, b], channels 0 to 255. */
function luminance(rgb) {
  const [r, g, b] = rgb.map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** WCAG's contrast ratio of two opaque colours, 1 to 21. */
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
/** A colour with alpha [r, g, b, a] laid over an opaque one, channel by channel, as the page composites it. */
const over = ([r, g, b, a], [R, G, B]) => [r * a + R * (1 - a), g * a + G * (1 - a), b * a + B * (1 - a)];
/** "rgb(1, 2, 3)", "rgba(1, 2, 3, 0.5)" or a mixed colour's "color(srgb 0.1 0.2 0.3 / 0.5)" (channels 0 to 1) as [r, g, b, a]. */
const rgba = (css) => {
  const [r, g, b, a = 1] = css.match(/[\d.]+/g).map(Number);
  return css.startsWith("color(") ? [r * 255, g * 255, b * 255, a] : [r, g, b, a];
};
/** WCAG AA for normal text: the least contrast a row's words may have over the view behind them. */
const READABLE = 4.5;
const WHITE = [255, 255, 255];
const BLACK = [0, 0, 0];

/** The floating browser's title, group and row blocks: their words, colours and boxes, and the panel's own backdrop. */
const browserBlocks = (page) =>
  page.evaluate(() => {
    const panel = document.querySelector("#browser");
    const blocks = [...panel.querySelectorAll(".browser-fold > summary, .tree summary, .tree-row, .delete-ask-more")].map((el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return { text: el.textContent, leaf: el.classList.contains("tree-row"), color: s.color, background: s.backgroundColor, events: s.pointerEvents, x: r.x, y: r.y, w: r.width, h: r.height, right: r.right };
    });
    const p = panel.getBoundingClientRect();
    const ps = getComputedStyle(panel);
    return { panel: { background: ps.backgroundColor, radius: parseFloat(ps.borderTopLeftRadius), shadow: ps.boxShadow, events: ps.pointerEvents, x: p.x, y: p.y, w: p.width, h: p.height, right: p.right }, blocks };
  });

/** What a block's words sit on: its own backdrop over the card's over the view. */
const behind = (b, panel, view) => over(rgba(b.background), over(rgba(panel.background), view));

/** Every block's words readable over a white and over a black view (the part and the background can be either, in time). */
function checkReadable({ panel, blocks }) {
  for (const b of blocks)
    for (const [name, view] of [["white", WHITE], ["black", BLACK]]) {
      const c = contrast(rgba(b.color).slice(0, 3), behind(b, panel, view));
      assert.ok(c >= READABLE, `"${b.text}" over a ${name} view: contrast ${c.toFixed(2)} is under ${READABLE}`);
    }
}

/** The card (UX2, the owner's ask 2026-10-28): one rounded panel with a near-opaque backdrop and a shadow, taking the clicks over its box; its rows run its width. */
async function checkCard(page, { panel, blocks }) {
  assert.ok(rgba(panel.background)[3] >= 0.9, `the card has a near-opaque backdrop of its own (${panel.background})`);
  assert.ok(panel.radius >= 12, `the card's corners are rounded (${panel.radius} px)`);
  assert.notEqual(panel.shadow, "none", "the card casts a shadow");
  for (const b of blocks) assert.equal(b.events, "auto", `"${b.text}" takes clicks`);
  const body = blocks.find((b) => b.text === "Body 1");
  assert.ok(body.w >= panel.w / 2, `the Body 1 row runs across the card (${body.w} of ${panel.w} px)`);
  // Inside the card under its last row the card takes the click, not the view.
  const last = Math.max(...blocks.map((b) => b.y + b.h));
  const spot = { x: panel.x + panel.w / 2, y: Math.min(last + 3, panel.y + panel.h - 2) };
  assert.equal(await page.evaluate(({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest("#browser")), spot), true, "inside the card, the card takes the click");
}

/** The timeline: a thin card along the bottom of the window, under the view and its buttons (on a phone the same card, 6 px in). */
function checkTimelineRow(m) {
  assert.ok(m.timeline, "the timeline row is shown");
  if (m.window.w <= 640) {
    assert.ok(Math.abs(m.timeline.bottom - (m.window.h - 6)) <= 1, `the timeline is the window's last row (bottom ${m.timeline.bottom} of ${m.window.h})`);
    assert.ok(Math.abs(m.timeline.x - 6) <= 1 && Math.abs(m.timeline.right - (m.window.w - 6)) <= 1, "the timeline runs the full width");
    assert.ok(m.timeline.h <= 41, `the timeline is a thin row (${m.timeline.h} px)`);
  } else {
    assert.ok(Math.abs(m.timeline.bottom - (m.window.h - GAP)) <= 1, `the timeline is the window's last row, a gap up (bottom ${m.timeline.bottom} of ${m.window.h})`);
    about(m.timeline.x, m.toolbar.x, "the timeline starts level with the tools");
    assert.ok(m.timeline.right <= m.window.w - GAP + 1, `the timeline ends inside the window (${m.timeline.right})`);
    assert.ok(m.timeline.h <= 48, `the timeline is a thin row (${m.timeline.h} px)`);
  }
  assert.ok(m.timeline.y >= m.viewport.bottom - 1 && m.timeline.y >= m.bar.bottom, "the timeline is under the view and its buttons");
}

/** What the bar shows: [item id, icon, rolled back, suppressed] in order, "|" for the marker. */
const barItems = (page) =>
  page.$$eval("#timeline .timeline-bar > li", (lis) =>
    lis.map((li) => (li.classList.contains("timeline-bar-marker") ? "|" : [li.dataset.item, li.dataset.icon, li.dataset.rolledBack === "true", li.dataset.suppressed === "true"])),
  );

/** A version 3 Design: Box 1, Sketch 1, then a cylinder that is suppressed, the marker after the box. Written by hand as docs/project-format.md describes. */
const rolledBack = {
  formatVersion: 2,
  name: "Rolled back",
  units: { length: "mm" },
  materials: [],
  links: [],
  workspaces: {
    design: {
      version: 3,
      nextId: 4,
      profiles: [],
      sketches: [{ id: "sketch-2", points: [], curves: [], constraints: [] }],
      timeline: {
        marker: "feature-1",
        features: [
          {
            id: "feature-1",
            intent: { type: "box", parameters: { width: 40, depth: 30, height: 20 }, summary: "Box: 40 × 30 × 20 mm" },
            provenance: { self: { workspace: "design", id: "feature-1", label: "Feature 1 (box)" }, from: [] },
            dependsOn: [],
            suppressed: false,
          },
          {
            id: "sketch-2",
            intent: { type: "sketch", parameters: { plane: "XY" }, summary: "Sketch 1 on the XY plane" },
            provenance: { self: { workspace: "design", id: "sketch-2", label: "Sketch 1" }, from: [] },
            dependsOn: [],
            suppressed: false,
          },
          {
            id: "feature-3",
            intent: { type: "cylinder", parameters: { diameter: 10, height: 5 }, summary: "Cylinder: ⌀10 × 5 mm" },
            provenance: { self: { workspace: "design", id: "feature-3", label: "Feature 3 (cylinder)" }, from: [] },
            dependsOn: [],
            suppressed: true,
          },
        ],
      },
    },
  },
};

/**
 * A real design: the golden stepped boss (box, two face sketches, two
 * extrudes), its first sketch given a name of 40 characters, the longest a
 * name may be (U0e), so its row is cut.
 */
const LONG_NAME = "Boss outline on the top face of the base";
const steppedBoss = (() => {
  const file = JSON.parse(readFileSync(new URL("../../../tests/golden/stepped-boss.panosolid.json", import.meta.url), "utf8"));
  file.workspaces.design.timeline.features.find((f) => f.id === "sketch-2").provenance.self.label = LONG_NAME;
  return Buffer.from(JSON.stringify(file));
})();
/** The tallest a slim row may be: an 18 px line, 4 px padding and a 1 px border above and below. */
const SLIM_ROW = 28;
/** The shortest a row may be, so it is easy to hit with the mouse. */
const EASY_ROW = 28;

/** The browser's groups (open or not) and every shown row: its height, whether its words are cut, how they end, its tooltip. */
const slimRows = (page) =>
  page.evaluate(() => {
    const panel = document.querySelector("#browser");
    const groups = Object.fromEntries([...panel.querySelectorAll(".tree details[data-node]")].map((d) => [d.dataset.node, d.open]));
    const shown = (el) => el.getClientRects().length > 0;
    const rows = [...panel.querySelectorAll(".tree summary, .tree-row")].filter(shown).map((el) => {
      const r = el.getBoundingClientRect();
      return { text: el.textContent, node: el.dataset.node, h: r.height, right: r.right, cut: el.scrollWidth > el.clientWidth, ending: getComputedStyle(el).textOverflow, title: el.getAttribute("title") };
    });
    return { groups, rows, panelRight: panel.getBoundingClientRect().right, scrolls: panel.scrollHeight > panel.clientHeight };
  });

/** Slim rows: every shown row one line at most SLIM_ROW tall inside the panel; a cut label ends in "…" with its whole label as the tooltip's first line. */
function checkSlim({ rows, panelRight }) {
  for (const r of rows) {
    assert.ok(r.h <= SLIM_ROW + 0.5, `"${r.text}" is one slim line (${r.h} px, at most ${SLIM_ROW})`);
    assert.ok(r.h >= EASY_ROW - 0.5, `"${r.text}" is easy to hit (${r.h} px, at least ${EASY_ROW})`);
    assert.ok(r.right <= panelRight + 0.5, `"${r.text}" stays inside the panel`);
    if (r.cut) {
      assert.equal(r.ending, "ellipsis", `"${r.text}" is cut with "…"`);
      assert.equal(r.title.split("\n")[0], r.text, `"${r.text}": the tooltip has the whole label`);
    }
  }
}

/** The ⋯ of a row: its opacity with the mouse away from its row and then on the row. */
async function moreShows(page, node) {
  await page.mouse.move(640, 400);
  const away = await page.$eval(`#browser [data-more="${node}"]`, (el) => getComputedStyle(el).opacity);
  await page.hover(`#browser .tree-row[data-node="${node}"]`);
  const on = await page.$eval(`#browser [data-more="${node}"]`, (el) => getComputedStyle(el).opacity);
  return { away, on };
}

/** The properties at 1280 px (U0b): folded or not, the button's words and box, the panel's box, the view's width, the view cube's box. */
const fold = (page) =>
  page.evaluate(() => {
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
    };
    const panel = document.querySelector("#properties");
    const handle = document.querySelector("#properties-handle");
    const shown = (el) => el && getComputedStyle(el).display !== "none";
    return {
      folded: panel.hasAttribute("data-folded"),
      expanded: handle?.getAttribute("aria-expanded"),
      words: handle && shown(handle) ? handle.textContent + getComputedStyle(handle, "::after").content.replace(/^none$/, "") : null,
      handle: handle && shown(handle) ? box(handle) : null,
      panel: box(panel),
      // What a person sees of the panel: the selection's words, the size boxes.
      sizesShown: shown(document.querySelector("#width")) && document.querySelector("#width").getClientRects().length > 0,
      view: box(document.querySelector("#viewport")),
      canvas: box(document.querySelector("#viewport > canvas")),
      browser: box(document.querySelector("#browser")),
      cube: box(document.querySelector("#viewport .view-cube")),
    };
  });

/** The view's own width at `width` px: what the labs' rail, the tools and the right-hand column leave it, whatever the properties do. */
const viewWidth = (width) => width - 292 - CARD - 2 * GAP;

/** Folded: a strip of one row under the browser's card, nothing else of the panel, the view as it was. */
function checkFolded(f, width) {
  assert.equal(f.folded, true, "the panel is folded");
  assert.equal(f.expanded, "false");
  assert.ok(f.handle && f.handle.h <= 42 && f.panel.h <= 44, `only one row shows (${JSON.stringify(f.handle)})`);
  assert.equal(f.sizesShown, false, "the size boxes are folded away");
  about(f.view.w, viewWidth(width), "the view keeps its width");
  about(f.canvas.w, width, "the picture fills the window");
  assert.ok(Math.abs(f.panel.y - (f.browser.bottom + GAP)) <= 1 && Math.abs(f.panel.right - f.browser.right) <= 1 && Math.abs(f.panel.x - f.browser.x) <= 1, `the strip sits under the browser's card, in its column (${JSON.stringify(f.panel)})`);
  assert.ok(f.cube.right <= f.panel.x, "clear of the view cube");
}

/** Shown: a card under the browser's, as wide, the view exactly as it was. */
function checkShown(f, width) {
  assert.equal(f.folded, false, "the panel shows");
  assert.equal(f.expanded, "true");
  assert.equal(f.sizesShown, true, "the size boxes show");
  assert.ok(Math.abs(f.panel.w - CARD) <= 1 && Math.abs(f.panel.right - f.browser.right) <= 1 && Math.abs(f.panel.y - (f.browser.bottom + GAP)) <= 1, `${CARD} px wide, under the browser's card (${JSON.stringify(f.panel)})`);
  about(f.view.w, viewWidth(width), "opening it resized nothing: the view keeps its width");
  about(f.canvas.w, width, "the picture fills the window");
}

/** A Design whose one extrude fails: its sketch has nothing drawn. Written by hand as docs/project-format.md describes. */
const failing = {
  formatVersion: 2,
  name: "Failing",
  units: { length: "mm" },
  materials: [],
  links: [],
  workspaces: {
    design: {
      version: 3,
      nextId: 4,
      profiles: [],
      sketches: [{ id: "sketch-2", points: [], curves: [], constraints: [] }],
      timeline: {
        features: [
          {
            id: "feature-1",
            intent: { type: "box", parameters: { width: 40, depth: 30, height: 20 }, summary: "Box: 40 × 30 × 20 mm" },
            provenance: { self: { workspace: "design", id: "feature-1", label: "Feature 1 (box)" }, from: [] },
            dependsOn: [],
            suppressed: false,
          },
          {
            id: "sketch-2",
            intent: { type: "sketch", parameters: { plane: "XY" }, summary: "Sketch 1 on the XY plane" },
            provenance: { self: { workspace: "design", id: "sketch-2", label: "Sketch 1" }, from: [] },
            dependsOn: [],
            suppressed: false,
          },
          {
            id: "feature-3",
            intent: { type: "extrude", parameters: { sketch: "sketch-2", distance: 5 }, summary: "Extrude Sketch 1 by 5 mm" },
            provenance: { self: { workspace: "design", id: "feature-3", label: "Extrude 1" }, from: [{ workspace: "design", id: "sketch-2", label: "Sketch 1" }] },
            dependsOn: ["sketch-2"],
            suppressed: false,
          },
        ],
      },
    },
  },
};

let failed = 0;
const check = async (name, fn) => {
  try {
    await fn();
    console.log(`ok - ${name}`);
  } catch (e) {
    failed++;
    console.log(`not ok - ${name}\n  ${e.message.split("\n").join("\n  ")}`);
  }
};

/**
 * Loading the page never makes the window scroll (Ben 2026-11-04: on a
 * refresh the right and bottom scroll bars flashed in and out until the page
 * settled). The 3D view's canvas, sized in pixels before the toolbar and the
 * timeline filled in, stuck out of the window until its next resize, and on
 * Windows, whose scroll bars take room, each bar shown resized the view again.
 * Watched from before the page's first script: at every frame, and at every
 * resize of the view (this observer is made before the view's own, so it runs
 * first, while a canvas that lags is still the old size), the page's content
 * must fit the window. `breakIt` puts the canvas back in the page's flow at
 * its drawing size, the old way, before the page loads.
 */
async function loadOverflows(width, { project = false, breakIt = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: width < 700 });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  if (breakIt) {
    await page.addInitScript(() => {
      const style = () => document.head.append(Object.assign(document.createElement("style"), { textContent: "#viewport > canvas:not(#none) { position: static !important; width: auto !important; height: auto !important; }" }));
      if (document.head) style();
      else document.addEventListener("DOMContentLoaded", style);
    });
  }
  await page.addInitScript(() => {
    const seen = [];
    window.__overflows = seen;
    const look = (when) => {
      const d = document.documentElement;
      if (!d || !document.body) return;
      if (d.scrollWidth > d.clientWidth || d.scrollHeight > d.clientHeight) seen.push(`${when} at ${Math.round(performance.now())} ms: ${d.scrollWidth} × ${d.scrollHeight} in a ${d.clientWidth} × ${d.clientHeight} window`);
    };
    const resized = new ResizeObserver(() => look("a resize"));
    const found = new MutationObserver(() => {
      const view = document.getElementById("viewport");
      if (!view) return;
      resized.observe(view);
      found.disconnect();
    });
    found.observe(document, { childList: true, subtree: true });
    const frame = () => {
      look("a frame");
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  await page.goto(url);
  if (project) {
    await startWithBox(page);
    await page.waitForTimeout(1500); // autosaved, so the reload opens it
    await page.evaluate(() => (window.__overflows.length = 0));
    await page.reload();
  }
  await page.locator("#timeline .timeline-bar").waitFor();
  if (project) await page.waitForFunction(() => document.querySelector("#volume")?.textContent === "24,000 mm³");
  await page.waitForTimeout(1500); // settled
  const seen = await page.evaluate(() => window.__overflows);
  await context.close();
  return seen;
}

try {
  const page = await fresh(1280);

  await check("the browser floats over the view and the timeline is the bottom row (1280 px)", async () => {
    const m = await measure(page);
    checkFloating(m);
    checkTimelineRow(m);
    // The change notes over the view move right of the browser: 8 px in, 240 px wide, 8 px gap, 8 px in from the view.
    assert.equal(await page.$eval("#viewport > .notes-strip", (el) => getComputedStyle(el).left), "264px");
    if (shots) await page.screenshot({ path: `${shots}/layout-1280.png` });
  });

  await check("each check fails on the old layout", async () => {
    // The browser back in a column of its own, as before SF3d.
    const column = await page.addStyleTag({ content: "#workspace #browser:not(#none) { grid-column: 1 !important; margin: 0; }" });
    await assert.rejects(async () => checkFloating(await measure(page)), /the right-hand card/);
    await column.evaluate((el) => el.remove());
    // The timeline over the view instead of under it.
    const above = await page.addStyleTag({ content: "#workspace #timeline:not(#none) { grid-row: 1 !important; }" });
    await assert.rejects(async () => checkTimelineRow(await measure(page)), /the window's last row/);
    await above.evaluate((el) => el.remove());
    // The browser under the view instead of over it.
    const under = await page.addStyleTag({ content: "#workspace #browser:not(#none) { z-index: auto !important; } #workspace #viewport:not(#none) { z-index: 3 !important; }" });
    await assert.rejects(async () => checkFloating(await measure(page)), /on top of the view/);
    await under.evaluate((el) => el.remove());
    checkFloating(await measure(page));
  });

  await check("the timeline shows the new project's one item with the marker after it", async () => {
    assert.deepEqual(await barItems(page), [["feature-1", "box", false, false], "|"]);
    assert.equal(await page.getAttribute("#timeline [data-item=feature-1]", "title"), "1. Box 1\nBox: 40 × 30 × 20 mm");
  });

  await check("the browser's rows are slim single lines, the Timeline and Origin folded (U0a)", async () => {
    const start = await slimRows(page);
    // The bodies first; a folder with nothing in it (no sketch, no profile yet) is not there.
    assert.deepEqual(Object.entries(start.groups), [["bodies", true], ["timeline", false], ["origin", false]]);
    checkSlim(start);
    // The stepped boss at a laptop's height: its five items stay folded under Timeline, so nothing scrolls.
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.setInputFiles("#open-file", { name: "boss.panosolid.json", mimeType: "application/json", buffer: steppedBoss });
    await page.waitForFunction(() => document.querySelectorAll('#browser [data-node="bodies"] .tree-row').length === 3);
    const boss = await slimRows(page);
    assert.equal(boss.scrolls, false, "the browser needs no scroll bar");
    checkSlim(boss);
    await page.click('#browser details[data-node="timeline"] > summary');
    const open = await slimRows(page);
    checkSlim(open);
    // The 40-character name is about 260 px of 13 px words, wider than the 240 px panel less its ⋯: cut, its tooltip the
    // name and under it the description, which names the box by its short name (U0e: the file's "Feature 1 (box)" is Box 1).
    const long = open.rows.find((r) => r.node === "sketch-2");
    assert.equal(long.text, LONG_NAME);
    assert.equal(long.title, `${LONG_NAME}\nSketch 1 on a face of Box 1`);
    assert.ok(long.cut, "the long label is cut");
    // Every other item's name is short and whole: the box's is Box 1.
    assert.deepEqual(open.rows.filter((r) => r.node === "feature-1").map((r) => [r.text, r.cut]), [["Box 1", false]]);
    if (shots) await page.screenshot({ path: `${shots}/browser-slim-1280.png` });
  });

  await check("a row's ⋯ shows only under the mouse or the keyboard (U0a)", async () => {
    assert.deepEqual(await moreShows(page, "sketch-2"), { away: "0", on: "1" });
    await page.mouse.move(640, 400);
    await page.focus('#browser [data-more="sketch-2"]');
    assert.equal(await page.$eval('#browser [data-more="sketch-2"]', (el) => getComputedStyle(el).opacity), "1", "focused, it shows");
    await page.$eval('#browser [data-more="sketch-2"]', (el) => el.blur());
  });

  await check("the browser's scroll bar is thin and shows only under the pointer (U0a)", async () => {
    await page.mouse.move(640, 400);
    const away = await page.$eval("#browser", (el) => [getComputedStyle(el).scrollbarWidth, getComputedStyle(el).scrollbarColor]);
    assert.deepEqual(away, ["thin", "rgba(0, 0, 0, 0) rgba(0, 0, 0, 0)"], "away from the panel its scroll bar can't be seen");
    await page.hover('#browser .tree-row[data-node="body-1"]');
    const over = await page.$eval("#browser", (el) => getComputedStyle(el).scrollbarColor);
    assert.notEqual(over, "rgba(0, 0, 0, 0) rgba(0, 0, 0, 0)", "over the panel it shows");
  });

  await check("the slim-row checks fail on the old rows", async () => {
    // Rows wrapping onto two lines as before U0a: the long label takes two lines.
    const wrap = await page.addStyleTag({ content: "#workspace #browser .tree-row:not(#none) { white-space: normal !important; }" });
    await assert.rejects(async () => checkSlim(await slimRows(page)), /is one slim line/);
    await wrap.evaluate((el) => el.remove());
    // The old 1 px padding, 18 + 2 + 2 = 22 px rows, and a 6 px one, 18 + 12 + 2 = 32 px.
    const short = await page.addStyleTag({ content: "#workspace #browser .tree-row:not(#none) { padding: 1px 8px !important; min-height: 0 !important; }" });
    await assert.rejects(async () => checkSlim(await slimRows(page)), /is easy to hit/);
    await short.evaluate((el) => el.remove());
    const tall = await page.addStyleTag({ content: "#workspace #browser .tree-row:not(#none) { padding: 6px 8px !important; }" });
    await assert.rejects(async () => checkSlim(await slimRows(page)), /is one slim line/);
    await tall.evaluate((el) => el.remove());
    // A cut label with no "…".
    const clip = await page.addStyleTag({ content: "#workspace #browser .tree-row:not(#none) { text-overflow: clip !important; }" });
    await assert.rejects(async () => checkSlim(await slimRows(page)), /is cut with "…"/);
    await clip.evaluate((el) => el.remove());
    // The ⋯ always shown, as before.
    const always = await page.addStyleTag({ content: "#workspace #browser .delete-ask-more:not(#none) { opacity: 1 !important; }" });
    assert.notDeepEqual(await moreShows(page, "sketch-2"), { away: "0", on: "1" });
    await always.evaluate((el) => el.remove());
    // Every group open, as before, on a shorter window: the no-scroll-bar check can fail (22 rows of 24 px are 528 px; the panel gets about 440).
    await page.setViewportSize({ width: 1280, height: 620 });
    await page.click('#browser details[data-node="origin"] > summary');
    assert.equal((await slimRows(page)).scrolls, true, "with every group open the rows overflow at 620 px");
    for (const g of ["origin", "timeline"]) await page.click(`#browser details[data-node="${g}"] > summary`);
    checkSlim(await slimRows(page));
    await page.setViewportSize({ width: 1280, height: 800 });
  });

  await check("a rolled-back and a suppressed item, with the marker between", async () => {
    await page.setInputFiles("#open-file", { name: "rolled.fission.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(rolledBack)) });
    await page.waitForFunction(() => document.querySelector("#timeline [data-item=feature-3]"));
    // Worked from the file: the marker is on feature-1, so the sketch and the cylinder after it are rolled back; the cylinder is also suppressed.
    assert.deepEqual(await barItems(page), [["feature-1", "box", false, false], "|", ["sketch-2", "sketch", true, false], ["feature-3", "cylinder", true, true]]);
    const looks = await page.$$eval("#timeline .timeline-bar > li", (lis) =>
      lis.map((li) => ({ x: li.getBoundingClientRect().x, opacity: getComputedStyle(li).opacity, cross: getComputedStyle(li, "::after").content })),
    );
    assert.ok(looks[0].x < looks[1].x && looks[1].x < looks[2].x && looks[2].x < looks[3].x, "the items and the marker run left to right in that order");
    assert.deepEqual(looks.map((l) => l.opacity), ["1", "1", "0.4", "0.4"], "only the items after the marker are greyed");
    assert.equal(looks[3].cross, '""', "the suppressed item is crossed out");
    assert.equal(looks[2].cross, "none", "an item that isn't suppressed is not");
    assert.equal(await page.getAttribute("#timeline [data-item=feature-3]", "title"), "3. Cylinder 1\nCylinder: ⌀10 × 5 mm (turned off) (after the marker)");
    checkTimelineRow(await measure(page));
  });

  await check("the properties fold away until something is selected, without resizing the view (U0b)", async () => {
    await page.keyboard.press("Escape");
    await page.mouse.move(640, 400);
    checkFolded(await fold(page), 1280);
    assert.equal((await fold(page)).words, "Properties ‹");
    await page.click('#browser .tree-row[data-node="body-1"]');
    await page.waitForFunction(() => !document.querySelector("#properties").hasAttribute("data-folded"));
    checkShown(await fold(page), 1280);
    assert.equal((await fold(page)).words, "Fold ›");
    if (shots) await page.screenshot({ path: `${shots}/properties-shown-1280.png` });
    // Escape clears the selection: folded again.
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.querySelector("#properties").hasAttribute("data-folded"));
    checkFolded(await fold(page), 1280);
    if (shots) await page.screenshot({ path: `${shots}/properties-folded-1280.png` });
  });

  await check("Fold folds a selection's panel until the selection changes (U0b)", async () => {
    await page.click('#browser .tree-row[data-node="body-1"]');
    await page.waitForFunction(() => !document.querySelector("#properties").hasAttribute("data-folded"));
    await page.click("#properties-handle");
    checkFolded(await fold(page), 1280);
    assert.equal(await page.getAttribute('#browser .tree-row[data-node="body-1"]', "aria-current"), "true", "the body is still selected");
    await page.keyboard.press("Escape");
    await page.click('#browser .tree-row[data-node="body-1"]');
    await page.waitForFunction(() => !document.querySelector("#properties").hasAttribute("data-folded"));
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.querySelector("#properties").hasAttribute("data-folded"));
  });

  await check("a tool's box opens the panel and folds it after (U0b)", async () => {
    await page.click("#create-sketch");
    await page.waitForFunction(() => !document.querySelector("#properties").hasAttribute("data-folded"));
    assert.equal(await page.isVisible("#sketch-panel"), true, "Create sketch's plane choice shows");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.querySelector("#properties").hasAttribute("data-folded"));
    checkFolded(await fold(page), 1280);
  });

  await check("the button pins the panel open, kept after a reload, until folded (U0b)", async () => {
    await page.click("#properties-handle");
    checkShown(await fold(page), 1280);
    await reloadEmpty(page);
    await startWithBox(page); // each load starts a new, empty project (U0c)
    checkShown(await fold(page), 1280);
    await page.click("#properties-handle");
    checkFolded(await fold(page), 1280);
    await reloadEmpty(page); // left empty: an insert would open the panel for the new body's sizes, pinned or not
    checkFolded(await fold(page), 1280);
  });

  await check("a failed rebuild opens the folded panel with its words; folded, its button says there is a problem (U0b)", async () => {
    await page.setInputFiles("#open-file", { name: "failing.fission.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(failing)) });
    await page.waitForFunction(() => document.querySelector("#error")?.textContent !== "");
    const open = await fold(page);
    assert.equal(open.folded, false, "the error's words are shown");
    assert.equal(await page.isVisible("#error"), true);
    await page.click("#properties-handle");
    const f = await fold(page);
    assert.equal(f.folded, true);
    assert.equal(f.words, 'Properties ‹" ⚠"', "the folded button carries the warning mark");
    // In amber. The mouse still rests on the handle after the click, and a hovered button eases its colour in over
    // --motion-fast (110 ms, motion.css), so the colour is read once it has settled rather than straight away
    // (a single read caught rgb(230, 233, 238), the colour it fades from, in two merge-queue runs).
    const amber = await page.waitForFunction(() => getComputedStyle(document.querySelector("#properties-handle")).color === "rgb(245, 177, 76)", null, { timeout: 2000 }).then(() => true, () => false);
    assert.equal(amber, true, `in amber (got ${await page.$eval("#properties-handle", (el) => getComputedStyle(el).color)})`);
    // The design that builds again takes the mark away.
    await page.setInputFiles("#open-file", { name: "rolled.fission.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(rolledBack)) });
    await page.waitForFunction(() => document.querySelector("#error")?.textContent === "" && !document.querySelector("#properties").hasAttribute("data-problem"));
    assert.equal((await fold(page)).words, "Properties ‹");
  });

  await check("the fold checks fail on the old panel", async () => {
    // The panel back in a column of its own, always shown, as before U0b.
    const column = await page.addStyleTag({ content: "#workspace #properties.properties-fold:not(#none) { grid-column: 2 !important; margin: 0; } #workspace #properties[data-folded]:not(#none) > * { display: block !important; }" });
    await assert.rejects(async () => checkFolded(await fold(page), 1280), /only one row shows|the size boxes are folded away/);
    await column.evaluate((el) => el.remove());
    // A panel in the tools' column when shown.
    await page.click('#browser .tree-row[data-node="body-1"]');
    await page.waitForFunction(() => !document.querySelector("#properties").hasAttribute("data-folded"));
    const pushing = await page.addStyleTag({ content: "#workspace #properties.properties-fold:not(#none) { grid-column: 2 !important; margin: 0; }" });
    await assert.rejects(async () => checkShown(await fold(page), 1280), /under the browser's card|resized nothing/);
    await pushing.evaluate((el) => el.remove());
    checkShown(await fold(page), 1280);
    await page.keyboard.press("Escape");
  });

  await check("open and scrolled to the bottom, the panel's Fold button stays at its top right (Ben 2026-11-05)", async () => {
    // A shorter window, so the panel's words overflow it and it scrolls (over 500 px tall, the ordinary layout).
    await page.setViewportSize({ width: 1280, height: 560 });
    await page.click('#browser .tree-row[data-node="body-1"]');
    await page.waitForFunction(() => !document.querySelector("#properties").hasAttribute("data-folded"));
    const where = () =>
      page.evaluate(() => {
        const panel = document.querySelector("#properties");
        panel.scrollTop = panel.scrollHeight; // to the bottom
        const p = panel.getBoundingClientRect();
        const h = document.querySelector("#properties-handle").getBoundingClientRect();
        const top = document.elementFromPoint(h.x + h.width / 2, h.y + h.height / 2);
        return { scrolled: panel.scrollTop, overflow: panel.scrollHeight - panel.clientHeight, fromTop: h.y - p.y, fromRight: p.right - h.right, onTop: top?.id === "properties-handle" };
      });
    const w = await where();
    assert.ok(w.overflow > 40 && w.scrolled > 40, `the panel scrolls (${JSON.stringify(w)})`);
    // At the top: inside the border (1 px) and the panel's 12 px of padding at most; at the right: its 16 px of padding.
    assert.ok(w.fromTop >= 0 && w.fromTop <= 14, `the button at the panel's top, not scrolled away (${JSON.stringify(w)})`);
    assert.ok(Math.abs(w.fromRight - 17) <= 1, `at the panel's right (${JSON.stringify(w)})`);
    assert.equal(w.onTop, true, "nothing scrolled over it: it can be clicked");
    // It must fail: the button as it was, scrolling with the words.
    const old = await page.addStyleTag({ content: "#workspace #properties > #properties-handle.properties-fold-handle:not(#none) { position: static; }" });
    const was = await where();
    assert.ok(was.fromTop < -40, `the old button scrolled away (${JSON.stringify(was)})`);
    await old.evaluate((el) => el.remove());
    await page.click("#properties-handle"); // Fold, from the bottom of the scroll
    await page.waitForFunction(() => document.querySelector("#properties").hasAttribute("data-folded"));
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1280, height: 800 });
  });

  await check("the browser folds away and stays folded through an edit", async () => {
    const open = await measure(page);
    await page.click("#browser .browser-fold > summary");
    const folded = await measure(page);
    assert.ok(folded.browser.h < 40, `folded, the browser is one title row (${folded.browser.h} px)`);
    // Where a row was before folding, the part shows now.
    const spot = { x: open.browser.x + 30, y: open.browser.y + 120 };
    assert.ok(open.browser.h > 140, "the open browser covered that spot");
    assert.equal(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName, spot), "CANVAS");
    await page.click("#properties-handle"); // the size boxes are in the folded panel (U0b): pinned open
    await page.fill("#width", "41");
    await page.press("#width", "Tab");
    await page.waitForFunction(() => document.querySelector("#volume")?.textContent === "24,600 mm³");
    assert.equal(await page.$eval("#browser .browser-fold", (d) => d.open), false, "a rebuild keeps it folded");
    await page.click("#browser .browser-fold > summary");
    assert.equal(await page.$eval("#browser .browser-fold", (d) => d.open), true);
  });

  await check("the contrast sum is right, worked by hand", async () => {
    // #7e7e7e on white: 126/255 = 0.4941, linear ((0.4941 + 0.055) / 1.055)^2.4 = 0.2086;
    // (1 + 0.05) / (0.2086 + 0.05) = 4.06, about 0.9 × 4.5, so it must fail the bar.
    assert.ok(Math.abs(contrast([126, 126, 126], WHITE) - 4.06) < 0.01);
    assert.ok(contrast([126, 126, 126], WHITE) < READABLE);
    // #707070: 112/255 = 0.4392, linear 0.1620; 1.05 / 0.2120 = 4.95, about 1.1 × 4.5, so it passes.
    assert.ok(Math.abs(contrast([112, 112, 112], WHITE) - 4.95) < 0.01);
    assert.ok(contrast([112, 112, 112], WHITE) >= READABLE);
    // Laying over: half-opaque black over white is mid grey 127.5 in every channel.
    assert.deepEqual(over([0, 0, 0, 0.5], WHITE), [127.5, 127.5, 127.5]);
  });

  await check("the browser is one card over the view, its rows readable over white or black", async () => {
    const found = await browserBlocks(page);
    await checkCard(page, found);
    checkReadable(found);
    // Worked by hand for the Body 1 row (words #e6e9ee, the row see-through, on the card's
    // rgba(22, 29, 42, 0.9), look.css) over a white view: the backdrop is
    // 0.9 × (22, 29, 42) + 0.1 × 255 = (45.3, 51.6, 63.3), linear (0.02656, 0.03384, 0.05017),
    // luminance 0.2126 × 0.02656 + 0.7152 × 0.03384 + 0.0722 × 0.05017 = 0.03347; the words'
    // luminance is 0.2126 × 0.7913 + 0.7152 × 0.8150 + 0.0722 × 0.8550 = 0.8129;
    // (0.8129 + 0.05) / (0.03347 + 0.05) = 10.34.
    const body = found.blocks.find((b) => b.text === "Body 1");
    const c = contrast(rgba(body.color).slice(0, 3), behind(body, found.panel, WHITE));
    assert.ok(Math.abs(c - 10.34) < 0.02, `Body 1 over white: ${c.toFixed(3)}`);
    if (shots) await page.screenshot({ path: `${shots}/browser-rows-1280.png` });
  });

  await check("the card checks fail on a see-through card, on square corners and on the old floating blocks", async () => {
    // The card at 0.3: over white the words wash out.
    const faint = await page.addStyleTag({ content: "#workspace #browser:not(#none) { background: rgba(21, 27, 38, 0.3); }" });
    const washed = await browserBlocks(page);
    assert.throws(() => checkReadable(washed), /over a white view/);
    await faint.evaluate((el) => el.remove());
    const square = await page.addStyleTag({ content: "#workspace #browser:not(#none) { border-radius: 6px; }" });
    await assert.rejects(async () => checkCard(page, await browserBlocks(page)), /corners are rounded/);
    await square.evaluate((el) => el.remove());
    // The old floating blocks (SF3d): no card, each row sized to its words.
    const blocks = await page.addStyleTag({ content: "#workspace #browser:not(#none) { background: none; box-shadow: none; pointer-events: none; } #workspace #browser .tree-row:not(#none) { width: fit-content; }" });
    await assert.rejects(async () => checkCard(page, await browserBlocks(page)), /near-opaque backdrop of its own/);
    await blocks.evaluate((el) => el.remove());
    await checkCard(page, await browserBlocks(page));
  });

  await check("a long browser still scrolls with the wheel over its rows", async () => {
    await page.setViewportSize({ width: 1280, height: 400 });
    for (const g of ["timeline", "origin"]) await page.click(`#browser details[data-node="${g}"] > summary`); // folded at the start (U0a)
    assert.equal(await page.$eval("#browser", (el) => el.scrollHeight > el.clientHeight), true, "at 400 px tall the rows overflow the panel");
    await page.$eval("#browser", (el) => (el.scrollTop = 0));
    const first = await page.$eval("#browser [data-node=timeline] summary", (el) => el.getBoundingClientRect());
    await page.mouse.move(first.x + 10, first.y + first.height / 2);
    await page.mouse.wheel(0, 120);
    await page.waitForFunction(() => document.querySelector("#browser").scrollTop > 0);
    await page.setViewportSize({ width: 1280, height: 800 });
  });

  await check("Full screen goes in and out of full screen", async () => {
    const full = "#view-controls [data-view=full-screen]";
    assert.equal(await page.getAttribute(full, "data-on"), "false");
    assert.equal(await page.getAttribute(full, "aria-label"), "Full screen");
    await page.click(full);
    await page.waitForFunction(() => document.fullscreenElement === document.documentElement);
    await page.waitForFunction((s) => document.querySelector(s)?.dataset.on === "true", full, { timeout: 2000 }); // it follows the browser's own word, a moment after
    assert.equal(await page.getAttribute(full, "aria-label"), "Exit full screen");
    await page.click(full);
    await page.waitForFunction(() => document.fullscreenElement === null);
    await page.waitForFunction((s) => document.querySelector(s)?.dataset.on === "false", full, { timeout: 2000 });
    assert.equal(await page.getAttribute(full, "aria-label"), "Full screen");
  });

  await check("split view keeps the browser in its column and the timeline under its own pane", async () => {
    await page.click("#split-toggle");
    await page.waitForFunction(() => document.querySelector("#workspace").dataset.split === "on");
    const m = await measure(page);
    assert.equal(m.browser.x, RAIL, "the browser is back in its column, beside the labs");
    assert.ok(m.viewport.x >= m.browser.right - 1, "the view starts after it");
    assert.equal(rgba(await page.$eval("#browser", (el) => getComputedStyle(el).backgroundColor))[3], 1, "in its column the browser keeps its solid backdrop");
    assert.ok(m.timeline.x === RAIL && Math.abs(m.timeline.right - m.viewport.right) <= 1, "the timeline spans Design's own pane");
    assert.ok(Math.abs(m.timeline.bottom - m.window.h) <= 1, "still the bottom row");
    assert.equal(await page.$eval("#viewport > .notes-strip", (el) => getComputedStyle(el).left), "8px", "with no browser over it, the notes keep the corner");
    await page.click("#split-close");
    await page.waitForFunction(() => document.querySelector("#workspace").dataset.split !== "on");
    checkFloating(await measure(page));
  });

  await check("a workspace with no timeline gives the row back to the view", async () => {
    const withRow = await measure(page);
    await switchTo(page, "image");
    await page.waitForFunction(() => document.body.dataset.activeWorkspace === "image");
    const m = await measure(page);
    assert.equal(m.timeline, null, "no timeline row");
    assert.ok(m.viewport.bottom >= withRow.viewport.bottom + 40 && Math.abs(m.canvas.bottom - m.window.h) <= 1, `the view reaches on down (${m.viewport.bottom}, ${withRow.viewport.bottom} over a timeline)`);
    await switchTo(page, "design");
    await page.waitForFunction(() => document.querySelector("#timeline .timeline-bar"));
    checkTimelineRow(await measure(page));
  });
  await page.context().close();

  const phone = await fresh(375);
  await check("at 375 px the timeline is under the view and nothing is wider than the screen", async () => {
    const m = await measure(phone);
    assert.equal(m.browser, null, "the browser waits behind its toggle");
    assert.ok(Math.abs(m.timeline.y - m.viewport.bottom) <= 1, `the timeline is right under the view (${m.timeline.y} vs ${m.viewport.bottom})`);
    checkTimelineRow(m);
    // A row 2 px taller than its 40 px taps need fails the thin rule.
    const taller = await phone.addStyleTag({ content: "#timeline .timeline-bar:not(#none):not(#none), #timeline .timeline-marker-buttons:not(#none) { height: 42px; }" });
    await assert.rejects(async () => checkTimelineRow(await measure(phone)), /a thin row/);
    await taller.evaluate((el) => el.remove());
    assert.ok(m.bar.right <= m.viewport.right && m.bar.bottom <= m.viewport.bottom, "the view bar, Full screen and all, stays in the view");
    const undo = await phone.$eval("#undo-redo", (el) => el.getBoundingClientRect().left);
    assert.ok(m.bar.right <= undo, "and clear of Undo and Redo");
    assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth), 375, "nothing spills sideways");
    if (shots) await phone.screenshot({ path: `${shots}/layout-375.png`, fullPage: true });
    await phone.tap("#browser-toggle");
    const open = await measure(phone);
    const ws = await phone.$eval("#workspace", (el) => { const r = el.getBoundingClientRect(); return { bottom: r.bottom, height: r.height }; });
    const view0 = m.viewport;
    assert.ok(Math.abs(open.browser.bottom - ws.bottom) <= 1, `opened, the browser is a sheet on the workspace's bottom edge (${open.browser.bottom} vs ${ws.bottom})`);
    assert.ok(open.browser.h <= ws.height * 0.6 + 1, `and at most 60% of the workspace (${open.browser.h} of ${ws.height})`);
    assert.ok(Math.abs(open.viewport.h - view0.h) <= 1 && Math.abs(open.viewport.y - view0.y) <= 1, "over the view, which is not resized");
    assert.equal(rgba(await phone.$eval("#browser", (el) => getComputedStyle(el).backgroundColor))[3], 1, "as a sheet the browser keeps its solid backdrop");
    await closePanels(phone); // the sheet covers the view's buttons: a person closes it first
    await phone.tap("[data-view=full-screen]");
    await phone.waitForFunction(() => document.fullscreenElement === document.documentElement);
    await phone.evaluate(() => document.exitFullscreen());
  });
  await phone.context().close();

  await check("loading the page never makes the window scroll (no flashing scroll bars)", async () => {
    for (const [width, project] of [[1280, false], [1280, true], [1920, false], [375, false], [375, true]]) {
      const seen = await loadOverflows(width, { project });
      assert.deepEqual(seen, [], `at ${width} px${project ? ", reopening a saved part" : ""}, the page stuck out of the window while it loaded`);
    }
    // The old way (the canvas in the page's flow at its drawing size) must fail it.
    const old = await loadOverflows(1280, { breakIt: true });
    assert.ok(old.length > 0, "with the canvas in the page's flow, the load is seen sticking out of the window");
    console.log(`  the old way: ${old[0]}`);
  });

  assert.deepEqual(errors, [], "no page errors");
  if (failed) process.exitCode = 1;
  console.log(failed ? `layout: ${failed} check(s) failed` : "layout: all checks passed");
} finally {
  await browser.close();
  await server.close();
}
