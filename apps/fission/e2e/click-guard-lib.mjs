// The hands and eyes of the click-count guard (click-guard-expert.mjs, click-guard-jobs.mjs; the limits and the known
// faults: packages/testing/src/click-guard.ts). `Walker` presses, points and types as a person would, on the real page
// with real mouse, touch and key events, and counts each one itself: a press is one click (a double-click is two), a
// key one key (Ctrl+A is one); moving the mouse and scrolling the wheel are free. It counts what it sends, not what the
// page hears, as a list the browser opens itself (Extrude's Operation) swallows the letters typed into it.
// After each step it looks at the screen: buttons lying under something else, targets too small for a finger, a card over the shape.
import { readFileSync } from "node:fs";
import { bounds } from "./browser.mjs";
import { screenOf, settledView } from "./view-point.mjs";

/** What a person opened themselves and so may cover other things: a menu, a question, a list, the phone's sheets. */
const OPENED = "dialog, [role=menu], .menu-button-menu, #command-search, #properties, #browser";
/** The app's own furniture round the view: a shape may run under it. Anything else over the shape is a card in the way. */
const FURNITURE = "header, #toolbar, .toolbar, #view-controls, .view-controls, .view-cube, #timeline, #undo-redo, #undo, #redo, #history, #properties-toggle, #browser-toggle, #properties-handle, .phone-float, #typed-entry, .sketch-hint, #split-toggle";

/** Runs in the page. `at`: the shape's points on screen; `finger`: judge target sizes. The faults, each a plain string. */
function look({ at, finger, OPENED, FURNITURE }) {
  const seen = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().height > 0;
  /** An element by its nearest id (Start here and the typed size boxes as one thing each) or class. */
  const named = (e) => {
    if (e.closest("#start-path")) return "#start-path";
    if (e.closest("#typed-entry")) return "#typed-entry";
    for (let n = e; n && n !== document.body; n = n.parentElement) {
      if (n.id) return `#${n.id}`;
      const c = [...n.classList].find((x) => x !== "menu-button-toggle");
      if (c) return `.${c}`;
    }
    return "the page";
  };
  /** The part of the window an element can show in: what its scrolling ancestors leave. */
  const clip = (e) => {
    const r = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
    for (let n = e.parentElement; n; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.overflowX === "visible" && s.overflowY === "visible") continue;
      const b = n.getBoundingClientRect();
      r.left = Math.max(r.left, b.left), r.top = Math.max(r.top, b.top), r.right = Math.min(r.right, b.right), r.bottom = Math.min(r.bottom, b.bottom);
    }
    return r;
  };
  const faults = new Set();
  for (const e of document.querySelectorAll("button, input, select, textarea, a[href]")) {
    if (!seen(e) || e.disabled || e.getAttribute("aria-disabled") === "true" || e.closest("[inert]") || getComputedStyle(e).pointerEvents === "none") continue;
    const b = e.getBoundingClientRect(), c = clip(e);
    if (b.left < c.left - 1 || b.top < c.top - 1 || b.right > c.right + 1 || b.bottom > c.bottom + 1) continue; // scrolled out of its row: not on offer now
    const x = b.left + b.width / 2, y = b.top + b.height / 2;
    const mine = (h) => h !== null && (h === e || e.contains(h) || [...(e.labels ?? [])].some((l) => l.contains(h)));
    const hit = document.elementFromPoint(x, y);
    if (!mine(hit)) {
      if (hit?.closest(OPENED) && !e.closest(OPENED)) continue;
      if (hit && named(hit) === named(e)) continue;
      if (hit?.closest("#toolbar") && e.closest("#toolbar")) continue; // the toolbar swiped along: its group names stay put over the tools
      faults.add(`covered: ${named(e)} under ${hit ? named(hit) : "nothing"}`);
    } else if (finger) {
      // Drawn under 44 px one way and, 21 px out from its middle that way, not reached by a tap area drawn wider than it looks either.
      const reaches = (dx, dy) => mine(document.elementFromPoint(x + dx, y + dy)) && mine(document.elementFromPoint(x - dx, y - dy));
      if ((b.width < 43.5 && !reaches(21, 0)) || (b.height < 43.5 && !reaches(0, 21))) faults.add(`small: ${named(e)}`);
    }
  }
  for (const [x, y] of at) {
    const hit = document.elementFromPoint(x, y);
    if (hit && hit.tagName !== "CANVAS" && !hit.closest(OPENED) && !hit.closest(FURNITURE)) faults.add(`over the shape: ${named(hit)}`);
  }
  return [...faults];
}

export class Walker {
  clicks = 0;
  keys = 0;
  /** Each fault seen, with the step it was first seen after. */
  faults = new Map();
  /** World points of the shape being made, looked at after each step. */
  shape = []; // one point is enough: each waits for the view to stand still
  steps = [];

  constructor(page, { tap = false, finger = tap, shots = null } = {}) {
    this.page = page;
    this.tap = tap;
    this.finger = finger;
    this.shots = shots;
  }

  async look(what) {
    this.steps.push(`${this.clicks}/${this.keys} ${what}`);
    await this.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const canvas = await this.page.locator("#viewport canvas").boundingBox();
    const at = [];
    if (this.shape.length === 0) await settledView(this.page);
    for (const p of this.shape) {
      const s = await screenOf(this.page, p);
      if (s.x > canvas.x && s.x < canvas.x + canvas.width && s.y > canvas.y && s.y < canvas.y + canvas.height) at.push([s.x, s.y]);
    }
    for (const f of await this.page.evaluate(look, { at, finger: this.finger, OPENED, FURNITURE })) if (!this.faults.has(f)) this.faults.set(f, what);
    if (this.shots) await this.page.screenshot({ path: `${this.shots}-${String(this.steps.length).padStart(2, "0")}.png` });
  }

  /** Presses the first of `sels` on screen. Fails when something lies over it: a person couldn't press it either. */
  async press(...sels) {
    const target = this.page.locator(sels.map((s) => `${s}:visible`).join(", ")).first();
    // Start here lying over it is put away first with its ✕, as a person must.
    const under = await target.evaluate((e) => {
      const b = e.getBoundingClientRect();
      return !e.closest("#start-path") && !!document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)?.closest("#start-path");
    }, null, { timeout: 8000 }).catch(() => false);
    if (under) await this.press("#start-path-close");
    const why = (e) => { throw new Error(`can't press ${sels.join(" or ")}: ${e.message.split("\n").filter((l) => /intercepts|not enabled|Timeout/.test(l)).join(" ").slice(0, 300)}`); };
    await (this.tap ? target.tap({ timeout: 8000 }) : target.click({ timeout: 8000 })).catch(why);
    this.clicks++;
    await this.look(`press ${sels[0]}`);
  }
  async doublePress(sel) {
    await this.page.locator(sel).first().dblclick({ timeout: 8000 });
    this.clicks += 2;
    await this.look(`double-click ${sel}`);
  }
  /** Where world point `p` is on screen, and what lies over the drawing there (null: nothing). */
  async spot(p) {
    const s = await screenOf(this.page, p);
    const over = await this.page.evaluate(([x, y]) => {
      const e = document.elementFromPoint(x, y);
      return e?.tagName === "CANVAS" ? null : (e?.closest("[id]")?.id ?? "nothing");
    }, [s.x, s.y]);
    return { ...s, over };
  }
  /** Clicks or taps world point `p` on the drawing. Start here lying over it is put away first with its ✕, as a person must. A key held down for the click (`hold`) counts as one key. */
  async at(p, { hold = null } = {}) {
    let s = await this.spot(p);
    if (s.over?.startsWith("start-path")) {
      this.faults.set("over the shape: #start-path", `about to press [${p}]`);
      await this.press("#start-path-close");
      s = await this.spot(p);
    }
    if (s.over !== null) throw new Error(`can't press [${p}] (${Math.round(s.x)}, ${Math.round(s.y)}): ${s.over} lies over it`);
    if (hold !== null) await this.page.keyboard.down(hold), this.keys++;
    await (this.tap ? this.page.touchscreen.tap(s.x, s.y) : this.page.mouse.click(s.x, s.y));
    if (hold !== null) await this.page.keyboard.up(hold);
    this.clicks++;
    await this.look(`${hold === null ? "" : `${hold}-`}press the drawing at [${p}]`);
  }
  /** Points the mouse at `p` without pressing: free. */
  async aim(p) {
    const s = await this.spot(p);
    if (s.over !== null) throw new Error(`can't point at [${p}]: ${s.over} lies over it`);
    await this.page.mouse.move(s.x, s.y);
    await this.page.waitForTimeout(150);
  }
  /** The wheel over the middle of the view: free. */
  async wheel(px) {
    const c = await this.page.locator("#viewport canvas").boundingBox();
    await this.page.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
    await this.page.mouse.wheel(0, px);
    await screenOf(this.page, [0, 0, 0]); // stands still
  }
  async key(k) {
    await this.page.keyboard.press(k);
    this.keys++;
    await this.look(`key ${k}`);
  }
  async type(text) {
    await this.page.keyboard.type(text, { delay: 25 });
    this.keys += text.length;
    await this.look(`type ${text}`);
  }
  async until(what, fn, arg = null) {
    await this.page.waitForFunction(fn, arg, { timeout: 20000 }).catch(() => { throw new Error(`${what}: never came`); });
  }
  sketching = () => this.until("the sketch open", () => document.querySelector("#viewport").dataset.sketching === "true");
  /** The timeline holds `n` steps and the kernel has built them. */
  built = (n) => this.until(`${n} steps built`, (n) => document.querySelectorAll("#timeline li[data-item]").length === n && document.querySelector("#viewport").dataset.rebuilding === "false" && !document.querySelector("#timeline li[data-item][data-status=failed]"), n);
  extrudeReady = () => this.until("Extrude's OK on", () => document.getElementById("extrude-ok")?.disabled === false);
  /** The file the steps in `make` save, measured. */
  async saves(make) {
    const got = this.page.waitForEvent("download", { timeout: 20000 });
    got.catch(() => {});
    await make();
    return measure(readFileSync(await (await got).path()));
  }
}

/** A binary STL's enclosed volume (Σ a·(b×c)/6), bounds and corner points. */
export function measure(bytes) {
  const pts = [];
  let volume = 0;
  for (let t = 0; t < bytes.readUInt32LE(80); t++) {
    const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((i) => bytes.readFloatLE(96 + 50 * t + 12 * k + 4 * i)));
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    pts.push(a, b, c);
  }
  return { volume, bounds: bounds(pts), has: (p) => pts.some((q) => q.every((x, i) => Math.abs(x - p[i]) < 1e-3)) };
}
