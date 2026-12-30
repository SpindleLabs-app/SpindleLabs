// The landing page (index.html #landing, public/landing-init.js): who sees it, worked by hand over every kind of
// address, and its words held to the same honesty rules as public/llms.txt and the meta tags (e2e/public-claims.mjs):
// no prices, no other companies' products, unreleased tools and workspaces named only in its "Being built" list.
// Its pictures are the app's own screenshots, kept small. Run by `npm test`; the browser check is e2e/landing.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import vm from "node:vm";
import { UNRELEASED, PRICE, OTHER_PRODUCTS } from "./public-claims.mjs";

const HTML = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const INIT = readFileSync(new URL("../public/landing-init.js", import.meta.url), "utf8");

/** Runs landing-init.js on a made-up page; what it decided and the counts it sent. */
function run({ search = "", hash = "", keys = [], standalone = false, storage = true, framed = false } = {}) {
  const classes = new Set();
  const sent = [];
  const listeners = [];
  const handlers = {};
  const events = [];
  const timers = [];
  const listen = (type, fn) => {
    listeners.push(type);
    (handlers[type] ??= []).push(fn);
  };
  const stored = new Map(keys.map((k) => [k, "x"]));
  const localStorage = {
    get length() {
      return stored.size;
    },
    key: (i) => [...stored.keys()][i] ?? null,
    setItem: (k, v) => stored.set(k, v),
  };
  const window = {
    location: { search, hash },
    matchMedia: () => ({ matches: standalone }),
    navigator: {},
    get top() {
      if (framed === "other-site") throw new Error("SecurityError");
      return framed ? {} : window;
    },
    get self() {
      return window;
    },
    addEventListener: listen,
    dispatchEvent: (e) => {
      sent.push(e.detail);
      events.push({ type: e.type, detail: e.detail });
    },
  };
  Object.defineProperty(window, "localStorage", {
    get() {
      if (!storage) throw new Error("SecurityError");
      return localStorage;
    },
  });
  const attributes = new Map();
  const card = { hidden: true, focused: false, focus: () => (card.focused = true) };
  const page = { setAttribute: (k, v) => attributes.set(k, v), contains: () => false };
  const document = {
    documentElement: { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) } },
    addEventListener: listen,
    getElementById: (id) => ({ landing: page, "landing-opening": card })[id] ?? null,
    activeElement: null,
  };
  class CustomEvent {
    constructor(type, init) {
      this.type = type;
      this.detail = init?.detail;
    }
  }
  const setTimeout = (fn, ms) => timers.push({ fn, ms });
  vm.runInNewContext(INIT, { window, document, CustomEvent, Event: CustomEvent, Object, Date, setTimeout });
  /** A plain left click on the page's link for `pick`; whether its default (following the link) was stopped. */
  const click = (pick) => {
    let stopped = false;
    const link = { getAttribute: (k) => (k === "data-landing" ? pick : null) };
    const target = { closest: (sel) => (sel === "#landing a[data-landing]" ? link : null) };
    for (const fn of handlers.click ?? []) fn({ button: 0, target, preventDefault: () => (stopped = true) });
    return stopped;
  };
  return { shown: classes.has("landing"), sent, listeners, api: window.spindleLanding, classes, events, timers, card, attributes, click };
}

test("a plain first visit gets the landing page, counted once, with its click and key listeners", () => {
  const r = run();
  assert.equal(r.shown, true);
  assert.deepEqual(r.sent, ["landing-shown"]);
  assert.deepEqual([...r.api.counted], ["landing-shown"], "kept for a counter that starts later");
  assert.deepEqual(r.listeners.sort(), ["click", "keydown"]);
});

test("every link and switch opens the app as before: any ?… or #…", () => {
  for (const [search, hash] of [["?demo", ""], ["?all", ""], ["?guide", ""], ["?test-hooks", ""], ["", "#design"], ["", "#slice"], ["?demo", "#design"], ["?welcome", "#design"].reverse()]) {
    const r = run({ search, hash });
    assert.equal(r.shown, false, `${search}${hash}`);
    assert.deepEqual(r.sent, [], `${search}${hash}: nothing counted`);
    assert.deepEqual(r.listeners, [], `${search}${hash}: nothing listening`);
  }
});

test("a browser that has been here, the installed app, a frame, and storage turned off: the app", () => {
  assert.equal(run({ keys: ["spindle-landed"] }).shown, false);
  assert.equal(run({ keys: ["spindlelabs-settings"] }).shown, false, "the app's own settings");
  assert.equal(run({ keys: ["spindle.account.designs/x"] }).shown, false);
  assert.equal(run({ keys: ["other-site-key", "fission.ai.key:x"] }).shown, true, "keys that aren't SpindleLabs' don't count");
  assert.equal(run({ standalone: true }).shown, false);
  assert.equal(run({ storage: false }).shown, false);
  assert.equal(run({ framed: true }).shown, false, "in a frame: frame-guard.ts's refusal, not the page");
  assert.equal(run({ framed: "other-site" }).shown, false, "in another site's frame");
  assert.equal(run({ search: "?welcome", framed: true }).shown, false, "not even ?welcome in a frame");
});

test("?welcome shows it on purpose, even to a browser that has been here", () => {
  assert.equal(run({ search: "?welcome", keys: ["spindle-landed"] }).shown, true);
  assert.equal(run({ search: "?welcome&x", keys: [] }).shown, false, "only ?welcome alone");
});

test("the gate's rule, as the page's own `wanted` gives it", () => {
  const { api } = run();
  assert.equal(api.wanted("", "", [], false), true);
  assert.equal(api.wanted("", "", null, false), false);
  assert.equal(api.wanted("", "#x", [], false), false);
  assert.equal(api.wanted("?welcome", "", null, true), true);
  assert.deepEqual({ ...api.PICKS }, { start: "landing-start", tour: "landing-tour", example: "landing-example" });
});

/** The landing page's markup, and its words with tags and comments gone. */
const PAGE = HTML.slice(HTML.indexOf('<div id="landing"'), HTML.indexOf("<header id=\"topbar\">"));
const words = (html) => html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const ALT = [...PAGE.matchAll(/alt="([^"]*)"/g)].map((m) => m[1]).join(" ");
const BEING_BUILT = PAGE.slice(PAGE.indexOf("<h3>Being built</h3>"), PAGE.indexOf("</ul>", PAGE.indexOf("<h3>Being built</h3>")));
/** The places a workspace still in preview or being built may be named (Ben, 2026-12-12: previews shown, tagged as
 * previews): Being built, the In preview list, and the cards marked data-preview, each of which says Preview. */
const PREVIEW_LIST = PAGE.slice(PAGE.indexOf('<ul class="landing-status-preview-list">'), PAGE.indexOf("</ul>", PAGE.indexOf('<ul class="landing-status-preview-list">')));
const PREVIEW_CARDS = [...PAGE.matchAll(/<article [^>]*data-preview=""[^>]*>[\s\S]*?<\/article>/g)].map((m) => m[0]);
export const outsidePreview = (page) => words([BEING_BUILT, PREVIEW_LIST, ...PREVIEW_CARDS].reduce((p, b) => p.replace(b, ""), page)) + " " + ALT;
const OUTSIDE_BEING_BUILT = outsidePreview(PAGE);

test("the page is in index.html before the app, with all three picks, each also a real link", () => {
  assert.ok(PAGE.length > 1000, "the page's markup");
  assert.ok(HTML.indexOf('src="./landing-init.js"') < HTML.indexOf("<body"), "the gate runs in <head>");
  assert.ok(HTML.indexOf('src="./landing-init.js"') > HTML.indexOf('src="./theme-init.js"'), "after the theme, so the page knows it");
  const picks = [...PAGE.matchAll(/<a [^>]*href="([^"]+)"[^>]*data-landing="(\w+)"/g)].map((m) => [m[2], m[1]]);
  assert.deepEqual([...new Set(picks.map(([p]) => p))].sort(), ["example", "start", "tour"]);
  for (const [pick, href] of picks) assert.equal(href, pick === "tour" ? "./?demo" : "#design", `${pick}'s link`);
  assert.equal((PAGE.match(/<h1/g) ?? []).length, 1, "one heading for the page");
});

test("its words: no prices, no other products, nothing unreleased outside Being built", () => {
  const all = words(PAGE) + " " + ALT;
  assert.doesNotMatch(all, PRICE);
  assert.doesNotMatch(all, OTHER_PRODUCTS);
  for (const word of UNRELEASED) assert.doesNotMatch(all, word, `${word} anywhere on the page`);
  for (const word of [/TestLab|stress|strength/i, /laser/i, /render/i, /\bCNC\b/i, /circuit|\bPCB\b/i]) assert.doesNotMatch(OUTSIDE_BEING_BUILT, word, `${word} outside Being built and the previews`);
  assert.equal(PREVIEW_CARDS.length, 2, "the TestLab and LaserLab cards");
  for (const card of PREVIEW_CARDS) assert.match(words(card), /\bPreview\b/, "a preview card says Preview");
  assert.match(words(PREVIEW_LIST), /TestLab/);
  assert.match(words(PREVIEW_LIST), /LaserLab/);
  // The break: a strength claim in an untagged card is caught.
  assert.match(outsidePreview(PAGE.replace("Built for real parts.</h2>", "Built for real parts, strength tested.</h2>")), /strength tested/);
  assert.doesNotMatch(all, /open[- ](source|core)/i, "the code is source-available, not open source; licence words belong in the README");
});

test("its pictures are the app's own screenshots, each with words for a screen reader and a size, and small", () => {
  const imgs = [...PAGE.matchAll(/<img ([^>]+)>/g)].map((m) => m[1]);
  assert.equal(imgs.length, 8, "the arm, the frame before and after, tested, three print layers, the arm apart");
  for (const img of imgs) {
    assert.match(img, /alt="[^"]{30,}"/, "alt words");
    assert.match(img, /width="\d+" height="\d+"/, "a size, so nothing jumps as it loads");
    for (const src of [...img.matchAll(/\.\/(landing\/[\w-]+\.webp)/g)].map((m) => m[1])) {
      const bytes = statSync(new URL(`../public/${src}`, import.meta.url)).size;
      assert.ok(bytes < 60_000, `${src}: ${bytes} bytes`);
    }
  }
  assert.match(imgs[0], /fetchpriority="high"/, "the first picture first");
  for (const img of imgs.slice(1)) assert.match(img, /loading="lazy"/, "the rest when scrolled to");
});

test("fresh (read by Start here, workspaces/design start-path.ts): no SpindleLabs key when the page loaded, whatever the address", () => {
  assert.equal(run().api.fresh, true);
  assert.equal(run({ search: "?demo" }).api.fresh, true, "the address doesn't change what the browser holds (start-path.ts asks for a plain one)");
  assert.equal(run({ keys: ["other-site-key"] }).api.fresh, true, "keys that aren't SpindleLabs' don't count");
  for (const keys of [["spindle-landed"], ["spindlelabs-settings"], ["other", "spindle.account.designs/x"]]) assert.equal(run({ keys }).api.fresh, false, keys.join());
  assert.equal(run({ storage: false }).api.fresh, false, "storage off: nothing could remember it was offered");
  assert.equal(run({ framed: true }).api.fresh, true, "set before the frame's refusal returns");
});

const ARM = readFileSync(new URL("../public/landing-arm.js", import.meta.url), "utf8");

test("the robot arm's story (public/landing-arm.js), worked by hand: together, apart, drifting, together, the locking light", () => {
  // Run with no landing page shown: it only exposes its story and draws nothing.
  const window = {};
  vm.runInNewContext(ARM, { window, document: { documentElement: { classList: { contains: () => false } } }, Math });
  const { story, STORY } = window.spindleLandingArm;
  assert.equal(STORY, 18);
  const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} vs ${b}`);
  // 0-6 s together; 6-8.5 s coming apart (eased: halfway at 7.25 s); 8.5-12 s apart; 12-14.5 s back; 14.5-15.7 s the light.
  for (const [t, apart, light] of [[0, 0, -1], [5.99, 0, -1], [6, 0, -1], [7.25, 0.5, -1], [8.5, 1, -1], [10, 1, -1], [12, 1, -1], [13.25, 0.5, -1], [14.5, 0, 0], [15.1, 0, 0.5], [15.7, 0, -1], [17.9, 0, -1]]) {
    const s = story(t, false);
    near(s.apart, apart, `apart at ${t} s`);
    near(s.light, light, `light at ${t} s`);
  }
  // Eased: slow at both ends of a move (a quarter of the way in is well under a quarter apart).
  assert.ok(story(6 + 2.5 / 4, false).apart < 0.1);
  // A story repeats, before 0 too.
  for (const t of [3, 7, 9.5, 13, 15]) {
    near(story(t + STORY, false).apart, story(t, false).apart, `${t} + a story`);
    near(story(t - STORY, false).apart, story(t, false).apart, `${t} - a story`);
  }
  // Gentle (reduced motion): it never comes apart and never flashes.
  for (let t = 0; t < 40; t += 0.25) assert.deepEqual({ ...story(t, true) }, { apart: 0, light: -1 });
});

test("the robot arm's mesh: arm.bin as scripts/landing-arm.mjs writes it, small enough for a first visit", () => {
  const buf = readFileSync(new URL("../public/landing/arm.bin", import.meta.url));
  assert.equal(buf.toString("ascii", 0, 4), "ARM1");
  const bodies = buf.readUInt16LE(4);
  assert.equal(bodies, 91, "the arm's 91 bodies (the shader's move/spin arrays hold 91)");
  let corners = 0;
  let tris = 0;
  for (let i = 0; i < bodies; i++) {
    corners += buf.readUInt16LE(24 + 4 * i);
    tris += buf.readUInt16LE(26 + 4 * i);
  }
  const cornerBytes = Math.ceil((corners * 6) / 4) * 4;
  assert.equal(buf.length, 24 + 4 * bodies + cornerBytes + tris * 6 + 3 * bodies, "its length is what its counts say");
  assert.ok(buf.length < 400_000, `${buf.length} bytes`);
  // Last, each body's own colour: the design's first body is its near-black base plate, and most of the rest its orange #f28c28.
  const colours = Array.from({ length: bodies }, (_, i) => buf.toString("hex", buf.length - 3 * (bodies - i), buf.length - 3 * (bodies - i) + 3));
  assert.ok(colours.filter((c) => c === "f28c28").length >= 10, colours.join(" "));
  // Every triangle names corners of its own body.
  let at = 24 + 4 * bodies + cornerBytes;
  for (let i = 0; i < bodies; i++) {
    const n = buf.readUInt16LE(24 + 4 * i);
    for (let k = 0; k < buf.readUInt16LE(26 + 4 * i) * 3; k++, at += 2) assert.ok(buf.readUInt16LE(at) < n, `body ${i}`);
  }
});

test("every place to start is a link that works now: no greyed card, no \"Soon\"", () => {
  const list = HTML.match(/<ol class="landing-actions"[\s\S]*?<\/ol>/);
  assert.ok(list, "the places to start");
  const cards = list[0].match(/<li>[\s\S]*?<\/li>/g);
  assert.equal(cards.length, 3);
  for (const card of cards) assert.match(card, /<a class="landing-action[^>]* href="[^"]+" data-landing="(start|tour|example)"/);
  assert.doesNotMatch(list[0], /aria-disabled|soon|community/i);
});

test("Open the robot arm (Ben, 2026-12-11): the page stays up saying so at once, until the app has drawn the arm", () => {
  const r = run({ search: "?welcome", keys: ["spindle-project"] });
  assert.equal(r.shown, true);
  assert.equal(r.click("example"), true, "the link's #design not followed");
  assert.equal(r.classes.has("landing"), true, "the page still up");
  assert.equal(r.classes.has("landing-opening"), true, "saying the arm is opening");
  assert.equal(r.card.hidden, false, "its card shown");
  assert.equal(r.card.focused, true, "and focused, so a screen reader hears it");
  assert.equal(r.attributes.get("aria-busy"), "true");
  assert.equal(r.api.pending, "example");
  assert.equal(r.api.picked, "example");
  assert.deepEqual(r.events.map((e) => e.type), ["spindle-count", "spindle-count", "spindle-landing-opening"], "counted, then the app told");
  // A second pick while it opens does nothing: not counted, the page stays.
  assert.equal(r.click("start"), true);
  assert.equal(r.classes.has("landing"), true, "Start pressed while opening: still opening");
  assert.deepEqual([...r.api.counted], ["landing-shown", "landing-example"]);
  // The app's close (src/landing.ts, once the arm is drawn) takes both classes away.
  r.api.taken = true;
  r.api.close();
  assert.equal(r.classes.has("landing"), false);
  assert.equal(r.classes.has("landing-opening"), false);
  assert.equal(r.events.at(-1).type, "spindle-landing-closed");
});

test("Open the robot arm: an app that never takes the pick (its bundle failed) leaves the page after 45 s; one that took it is left to finish", () => {
  const never = run({ search: "?welcome" });
  never.click("example");
  assert.equal(never.timers.length, 1);
  assert.equal(never.timers[0].ms, 45000);
  never.timers[0].fn();
  assert.equal(never.classes.has("landing"), false, "gone after the wait");
  const took = run({ search: "?welcome" });
  took.click("example");
  took.api.taken = true;
  took.timers[0].fn();
  assert.equal(took.classes.has("landing"), true, "the app is on it: the page stays");
  assert.equal(took.classes.has("landing-opening"), true);
});

test("Start a blank design still closes the page at once, with no opening card", () => {
  const r = run();
  assert.equal(r.click("start"), true);
  assert.equal(r.classes.has("landing"), false);
  assert.equal(r.classes.has("landing-opening"), false);
  assert.equal(r.card.hidden, true);
  assert.equal(r.timers.length, 0);
});

test("the opening card is in the page, a status, hidden until the pick", () => {
  const card = HTML.match(/<div id="landing-opening"[^>]*>/)?.[0] ?? "";
  assert.match(card, /role="status"/);
  assert.match(card, /aria-live="polite"/);
  assert.match(card, / hidden/);
  assert.match(HTML, /<p class="landing-opening-name">Opening the robot arm…<\/p>/);
  assert.ok(HTML.indexOf('id="landing-opening"') < HTML.indexOf('<header id="topbar"'), "inside the landing page, before the app");
});
