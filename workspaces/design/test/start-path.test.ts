// Start here (start-path.ts, Ben 2026-12-10): which steps are ticked, worked out by hand over each state of the
// design; the words and the button to light for each step and tool; who is offered it; then seeded random designs
// against the rule's own promises (ticks run from the first step, the step now is the first not ticked, a fact
// learnt never takes a tick away); and the card in a real DOM (happy-dom): offered, ticking, ringing the toolbar's
// button, remembered over a reload, closed for good, finished for good.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DesignDocument } from "../src/document.ts";
import { partDocument } from "../src/document.ts";
import { extrudeSketch } from "../src/extrude.ts";
import { addSketch } from "../src/sketch.ts";
import { freshDesign } from "../src/start-fresh.ts";
import { DONE_MS, PATH_KEY, PATH_SKETCHED_KEY, PATH_STEPS, pageVisit, pathOffered, pathProgress, pathWords, RING_CLASS, startPath, type PathFacts, type PathProgress, type PathTool } from "../src/start-path.ts";

const none: ReadonlySet<string> = new Set();
const facts = (f: Partial<PathFacts> = {}): PathFacts => ({ closedSeen: false, exported: false, failed: none, ...f });
const ticks = (p: PathProgress) => PATH_STEPS.filter((s) => p.done[s]).join(",");

/** A design with Sketch 1 on XY and, when `extruded`, Extrude 1 of it by 10 mm. */
function sketched(extruded: boolean): { doc: DesignDocument; extrude: string | null } {
  const { doc } = addSketch(freshDesign());
  if (!extruded) return { doc, extrude: null };
  const sketch = doc.sketches[0].id;
  const made = extrudeSketch(doc, sketch, 10);
  return { doc: made.doc, extrude: made.id };
}

test("hand-worked: each state of a first design and what it ticks", () => {
  const empty = freshDesign();
  // Nothing yet: nothing ticked, Sketch a shape is the step now.
  assert.deepEqual(pathProgress(empty, facts()), { done: { sketch: false, extrude: false, export: false }, current: "sketch" });
  // A closed outline said by the kernel, with no sketch in the design (its sketch undone): not a sketch.
  assert.equal(ticks(pathProgress(empty, facts({ closedSeen: true }))), "");
  // Sketch 1 started, nothing closed yet.
  const open = sketched(false).doc;
  assert.equal(pathProgress(open, facts()).current, "sketch");
  // The kernel said it is closed: step 1 ticked, Extrude it now.
  assert.deepEqual(pathProgress(open, facts({ closedSeen: true })), { done: { sketch: true, extrude: false, export: false }, current: "extrude" });
  // An export before any extrude (nothing the path made): ticks nothing more.
  assert.equal(ticks(pathProgress(open, facts({ closedSeen: true, exported: true }))), "sketch");
  // Extruded: steps 1 and 2, even without the kernel's word (a reload, a file): an extrude needs a closed outline.
  const { doc: solid, extrude } = sketched(true);
  assert.deepEqual(pathProgress(solid, facts()), { done: { sketch: true, extrude: true, export: false }, current: "export" });
  // Exported: all three, no step now.
  assert.deepEqual(pathProgress(solid, facts({ exported: true })), { done: { sketch: true, extrude: true, export: true }, current: null });
  // The extrude failed in the last rebuild, or is suppressed: not extruded (and so not exported), the sketch by the kernel's word only.
  assert.equal(ticks(pathProgress(solid, facts({ exported: true, failed: new Set([extrude!]) }))), "");
  assert.equal(ticks(pathProgress(solid, facts({ closedSeen: true, exported: true, failed: new Set([extrude!]) }))), "sketch");
  const off = { ...solid, timeline: { ...solid.timeline, features: solid.timeline.features.map((f) => (f.id === extrude ? { ...f, suppressed: true } : f)) } };
  assert.equal(pathProgress(off, facts({ exported: true })).current, "sketch");
  // Another item failing doesn't count against it.
  assert.equal(pathProgress(solid, facts({ exported: true, failed: new Set(["feature-99"]) })).current, null);
  // A preset inserted (a box): no sketch, no sketch's extrude: nothing ticked.
  assert.equal(ticks(pathProgress(partDocument("box", 40, 30, 20), facts({ exported: true, closedSeen: true }))), "");
});

test("hand-worked: the words, the buttons and the ring for every step and tool", () => {
  const at = (current: PathProgress["current"]): PathProgress => {
    const i = current === null ? 3 : PATH_STEPS.indexOf(current);
    return { done: { sketch: i > 0, extrude: i > 1, export: i > 2 }, current };
  };
  const ids = (tool: PathTool, current: PathProgress["current"], narrow = false) => pathWords(at(current), tool, narrow).actions.map((a) => a.id).join(",");
  const ring = (tool: PathTool, current: PathProgress["current"], narrow = false) => pathWords(at(current), tool, narrow).ring;
  // Step 1: Create sketch offered and lit; picking a plane or drawing: no button, nothing lit, what to do in words.
  for (const tool of ["none", "other"] as const) {
    assert.equal(ids(tool, "sketch"), "sketch");
    assert.equal(ring(tool, "sketch"), "sketch");
  }
  assert.equal(pathWords(at("sketch"), "none").actions[0].label, "Create sketch");
  assert.equal(ids("plane", "sketch") + (ring("plane", "sketch") ?? ""), "");
  assert.match(pathWords(at("sketch"), "plane").how, /^Pick a plane/);
  assert.equal(ids("sketch", "sketch") + (ring("sketch", "sketch") ?? ""), "");
  assert.match(pathWords(at("sketch"), "sketch").how, /closed outline/);
  // Step 2: Extrude offered and lit, from the sketch or after it; with Extrude open, its OK lit (phone: Finish Extrude).
  for (const tool of ["none", "sketch", "other"] as const) {
    assert.equal(ids(tool, "extrude"), "extrude");
    assert.equal(ring(tool, "extrude"), "extrude");
  }
  assert.match(pathWords(at("extrude"), "sketch").how, /^Your outline is closed/);
  assert.equal(ids("extrude", "extrude"), "");
  assert.equal(ring("extrude", "extrude"), "extrudeOk");
  assert.equal(ring("extrude", "extrude", true), "finish");
  assert.match(pathWords(at("extrude"), "extrude", true).how, /Finish Extrude\.$/);
  assert.match(pathWords(at("extrude"), "extrude").how, /press OK\.$/);
  // Step 3: Export STL (lit) and Slice it.
  assert.equal(ids("none", "export"), "export,slice");
  assert.deepEqual(pathWords(at("export"), "none").actions.map((a) => a.label), ["Export STL", "Slice it"]);
  assert.equal(ring("none", "export"), "export");
  // Done: Close, nothing lit, whatever is open.
  for (const tool of ["none", "plane", "sketch", "extrude", "other"] as const) {
    assert.equal(ids(tool, null), "close");
    assert.equal(ring(tool, null), null);
    assert.equal(pathWords(at(null), tool, true).brief, "You made a part", "a phone's one line says so too");
  }
});

test("hand-worked: who is offered it", () => {
  const visit = { fresh: true, search: "", pending: null };
  assert.equal(pathOffered("", visit), true, "a fresh browser at the plain address");
  assert.equal(pathOffered("", { ...visit, search: "?welcome" }), true, "the landing page asked for again");
  for (const search of ["?demo", "?all", "?open=x"]) assert.equal(pathOffered("", { ...visit, search }), false, search);
  assert.equal(pathOffered("", { ...visit, pending: "example" }), false, "the robot arm goes in instead");
  assert.equal(pathOffered("", { ...visit, fresh: false }), false, "a browser that had been here before Start here existed");
  // Once on in this browser: on, whatever the visit. Done or closed: never again.
  for (const v of [visit, { fresh: false, search: "?demo", pending: "example" }]) {
    assert.equal(pathOffered("on", v), true);
    assert.equal(pathOffered("done", v), false);
    assert.equal(pathOffered("closed", v), false);
  }
});

/** A small seeded generator (mulberry32). */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("seeded: 2,000 random designs keep the rule's promises", () => {
  for (const seed of [1, 42, 20261210]) {
    const r = seeded(seed);
    for (let n = 0; n < 2000 / 3; n++) {
      // A design from random steps: sketches added, some extruded, some extrudes suppressed or failed, a preset maybe.
      let doc = r() < 0.2 ? partDocument("box", 40, 30, 20) : freshDesign();
      const extrudes: string[] = [];
      const steps = Math.floor(r() * 6);
      for (let i = 0; i < steps; i++) {
        if (r() < 0.5 || doc.sketches.length === 0) doc = addSketch(doc).doc;
        else {
          const made = extrudeSketch(doc, doc.sketches[Math.floor(r() * doc.sketches.length)].id, 1 + Math.floor(r() * 20));
          doc = made.doc;
          extrudes.push(made.id);
        }
      }
      const suppressed = new Set(extrudes.filter(() => r() < 0.2));
      doc = { ...doc, timeline: { ...doc.timeline, features: doc.timeline.features.map((f) => (suppressed.has(f.id) ? { ...f, suppressed: true } : f)) } };
      const failed = new Set(extrudes.filter(() => r() < 0.2));
      const f = facts({ closedSeen: r() < 0.5, exported: r() < 0.5, failed });
      const p = pathProgress(doc, f);
      const what = `seed ${seed} #${n}`;
      // The simple model: an extrude that builds, a sketch closed or extruded, a file after it.
      const builds = extrudes.some((id) => !suppressed.has(id) && !failed.has(id));
      assert.equal(p.done.extrude, builds, what);
      assert.equal(p.done.sketch, builds || (f.closedSeen && doc.sketches.length > 0), what);
      assert.equal(p.done.export, builds && f.exported, what);
      // Ticks run from the first step; the step now is the first not ticked.
      const flags = PATH_STEPS.map((s) => p.done[s]);
      assert.ok(flags.every((d, i) => !d || flags.slice(0, i).every(Boolean)), `${what}: ${flags}`);
      assert.equal(p.current, PATH_STEPS.find((s) => !p.done[s]) ?? null, what);
      // A fact learnt never takes a tick away.
      const more = pathProgress(doc, { ...f, closedSeen: true, exported: true });
      for (const s of PATH_STEPS) assert.ok(!p.done[s] || more.done[s], `${what}: ${s}`);
    }
  }
});

const { Window } = await import("happy-dom");

/** Web Storage held in a map, shared between "reloads". */
function storage(map = new Map<string, string>()) {
  return { map, getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
}
const stored = (s: ReturnType<typeof storage>) => JSON.parse(s.map.get("spindlelabs-settings") ?? "{}");

function made(store = storage(), visit = { fresh: true, search: "", pending: null as string | null }, width = 1280, Watch?: unknown) {
  const window = new Window({ width, height: 800 });
  if (Watch) (window as unknown as { ResizeObserver: unknown }).ResizeObserver = Watch;
  const doc = window.document as unknown as Document;
  // The toolbar's own buttons the path lights.
  doc.body.innerHTML = `<button id="create-sketch">Create sketch</button><button id="extrude">Extrude</button><button id="tool-export_stl">STL</button>`;
  const host = doc.createElement("div");
  doc.body.append(host);
  const ran: string[] = [];
  const told: string[] = [];
  let ready: (() => void) | null = null;
  const path = startPath(
    host,
    { sketch: () => ran.push("sketch"), extrude: () => ran.push("extrude"), export: () => ran.push("export"), slice: () => ran.push("slice") },
    store,
    visit,
    (go) => (ready = go),
    (showing, closed) => told.push(`${showing}/${closed}`),
  );
  const $ = (id: string) => doc.getElementById(id) as HTMLElement;
  const states = () => [...path.element.querySelectorAll("li")].map((li) => (li as HTMLElement).dataset.state).join(",");
  const ringed = () => [...doc.querySelectorAll(`.${RING_CLASS}`)].map((e) => e.id).join(",");
  // Closing the window takes the card out first, as Design's unmount does, so its ring's look ends.
  const close = window.close.bind(window);
  window.close = () => {
    path.remove();
    close();
  };
  return { window, doc, path, ran, told, store, $, states, ringed, landingGone: () => ready!() };
}

test("the card: offered once the landing page has gone, ticking, lighting the button, its buttons doing what they say", () => {
  const t = made();
  t.path.update(freshDesign(), "none", none);
  assert.equal(t.path.element.hidden, true, "not while the landing page is up");
  assert.deepEqual(stored(t.store), {}, "nothing written yet");
  t.landingGone();
  assert.equal(t.path.showing, true);
  assert.deepEqual(t.told, ["true/false"]);
  assert.equal(stored(t.store)[PATH_KEY], "on", "on in this browser from now");
  assert.equal(t.states(), "now,later,later");
  assert.equal(t.$("start-path-count").textContent, "1 of 3");
  assert.equal(t.$("start-path-toggle").getAttribute("aria-expanded"), "true", "open at a wide screen");
  assert.equal(t.ringed(), "create-sketch");
  t.$("start-path-sketch").click();
  assert.deepEqual(t.ran, ["sketch"]);
  // Picking a plane: the ring goes, no button. Drawing; the kernel says closed: ticked, Extrude offered and lit.
  t.path.update(freshDesign(), "plane", none);
  assert.equal(t.ringed(), "");
  assert.equal(t.path.element.querySelectorAll(".start-path-actions button").length, 0);
  const open = sketched(false).doc;
  t.path.update(open, "sketch", none);
  t.path.outline(true);
  assert.equal(t.states(), "ticked,now,later");
  assert.equal(stored(t.store)[PATH_SKETCHED_KEY], true, "kept for a reload before the extrude");
  assert.equal(t.ringed(), "extrude");
  // Exported before the extrude: counts for nothing.
  t.path.exported();
  t.$("start-path-extrude").click();
  assert.deepEqual(t.ran, ["sketch", "extrude"]);
  // An outline opened again (a line deleted): unticked.
  t.path.outline(false);
  assert.equal(t.states(), "now,later,later");
  t.path.outline(true);
  // Extruded: step 3, Export STL lit; its two buttons.
  const solid = sketched(true).doc;
  t.path.update(solid, "none", none);
  assert.equal(t.states(), "ticked,ticked,now");
  assert.equal(t.ringed(), "tool-export_stl");
  t.$("start-path-export").click();
  t.$("start-path-slice").click();
  assert.deepEqual(t.ran.slice(2), ["export", "slice"]);
  // A file saved: done, remembered at once; the card stays with Close, which puts it away for good.
  t.path.exported();
  assert.equal(t.states(), "ticked,ticked,ticked");
  assert.equal(t.path.element.dataset.current, "done");
  assert.equal(stored(t.store)[PATH_KEY], "done");
  assert.equal(t.ringed(), "");
  t.$("start-path-close").click();
  assert.equal(t.path.showing, false);
  assert.deepEqual(t.told, ["true/false", "false/false"], "gone, not closed: the start card may come back");
  t.window.close();
});

test("the card after the landing page's robot arm pick: not offered, even once landing.ts has taken the pick (website bug hunt 2026-12-11)", () => {
  // The real order: Design starts behind the landing page (no pick yet, so the visit says pending: null); the person
  // picks "Open the robot arm"; the page closes and src/landing.ts takes `pending` (sets it to null) before the path's
  // own listener runs. landing-init.js keeps the pick in `picked` for this.
  for (const [pick, shown] of [["example", false], ["start", true]] as const) {
    const t = made(storage(), { fresh: true, search: "", pending: null });
    (t.window as unknown as { spindleLanding: unknown }).spindleLanding = { fresh: true, pending: null, picked: pick };
    try {
      t.landingGone();
      t.path.update(freshDesign(), "none", none);
      assert.equal(t.path.showing, shown, pick);
      assert.deepEqual(stored(t.store), shown ? { [PATH_KEY]: "on" } : {}, pick);
    } finally {
      t.window.close();
    }
  }
  // pageVisit itself: pending first, then the kept pick, then none.
  const win = (landing: unknown) => ({ location: { search: "" }, spindleLanding: landing }) as unknown as Window;
  assert.equal(pageVisit(win({ fresh: true, pending: "example", picked: "example" })).pending, "example");
  assert.equal(pageVisit(win({ fresh: true, pending: null, picked: "example" })).pending, "example");
  assert.equal(pageVisit(win({ fresh: true, pending: null })).pending, null);
  assert.equal(pageVisit(null).pending, null);
});

test("the card: the done card goes by itself after a while", async () => {
  const t = made();
  t.landingGone();
  const { setTimeout: wait } = await import("node:timers/promises");
  const realSet = globalThis.setTimeout;
  let fired: (() => void) | null = null;
  globalThis.setTimeout = ((fn: () => void, ms: number) => {
    assert.equal(ms, DONE_MS);
    fired = fn;
    return 0;
  }) as unknown as typeof setTimeout;
  try {
    t.path.update(sketched(true).doc, "none", none);
    t.path.exported();
  } finally {
    globalThis.setTimeout = realSet;
  }
  assert.equal(t.path.showing, true);
  (fired as unknown as () => void)();
  await wait(0);
  assert.equal(t.path.showing, false);
  t.window.close();
});

test("the card: on over a reload, ✕ closes it for good, done never comes back, and who isn't offered it", () => {
  const store = storage();
  const first = made(store);
  first.landingGone();
  first.path.update(sketched(false).doc, "sketch", none);
  first.path.outline(true);
  first.window.close();
  // Reloaded: the browser isn't fresh any more (its settings key), but the path is on; the closed outline kept.
  const again = made(store, { fresh: false, search: "", pending: null });
  again.landingGone();
  again.path.update(sketched(false).doc, "none", none);
  assert.equal(again.path.showing, true);
  assert.equal(again.states(), "ticked,now,later");
  again.$("start-path-close").click();
  assert.equal(again.path.showing, false);
  assert.equal(stored(store)[PATH_KEY], "closed");
  assert.deepEqual(again.told, ["true/false", "false/true"], "✕: the start card is closed with it");
  again.window.close();
  const after = made(store);
  after.landingGone();
  after.path.update(freshDesign(), "none", none);
  assert.equal(after.path.showing, false, "closed for good, even on a fresh-looking visit");
  after.window.close();
  // Done is for good too.
  const doneStore = storage(new Map([["spindlelabs-settings", JSON.stringify({ [PATH_KEY]: "done" })]]));
  const done = made(doneStore);
  done.landingGone();
  done.path.update(freshDesign(), "none", none);
  assert.equal(done.path.showing, false);
  done.window.close();
  // Not offered: a browser that had been here, ?demo, the robot arm pick; and nothing written for any of them.
  for (const visit of [{ fresh: false, search: "", pending: null }, { fresh: true, search: "?demo", pending: null }, { fresh: true, search: "", pending: "example" }]) {
    const t = made(storage(), visit);
    t.landingGone();
    t.path.update(freshDesign(), "none", none);
    assert.equal(t.path.showing, false, JSON.stringify(visit));
    assert.deepEqual(stored(t.store), {});
    t.window.close();
  }
  // Design asleep (no design given): hidden, its ring off.
  const t = made();
  t.landingGone();
  t.path.update(freshDesign(), "none", none);
  assert.equal(t.ringed(), "create-sketch");
  t.path.update(undefined, "none", none);
  assert.equal(t.path.showing, false);
  assert.equal(t.ringed(), "");
  t.window.close();
});

test("the card at phone width: folded to one line while a tool is worked on, the step's button kept on that line", () => {
  const t = made(storage(), { fresh: true, search: "", pending: null }, 375);
  t.landingGone();
  t.path.update(freshDesign(), "none", none);
  assert.equal(t.path.element.dataset.open, "false", "it never opens itself (A8)");
  assert.equal(t.$("start-path-quick").textContent, "Create sketch", "its button on the line");
  t.path.update(freshDesign(), "plane", none);
  assert.equal(t.path.element.dataset.open, "false", "picking a plane: one line");
  assert.equal(t.path.element.dataset.tool, "plane");
  assert.equal(t.$("start-path-quick").hidden, true, "nothing to press");
  t.path.update(sketched(false).doc, "sketch", none);
  t.path.outline(true);
  assert.equal(t.path.element.dataset.open, "false");
  assert.equal(t.$("start-path-quick").textContent, "Extrude");
  t.$("start-path-quick").click();
  assert.deepEqual(t.ran, ["extrude"]);
  // A tap on the head opens it, and it stays open while nothing changes.
  t.$("start-path-toggle").click();
  assert.equal(t.path.element.dataset.open, "true");
  t.path.update(sketched(false).doc, "sketch", none);
  assert.equal(t.path.element.dataset.open, "true");
  // The next tool folds it: it never lies over the drawing. The line says what to do there.
  t.path.update(sketched(false).doc, "extrude", none);
  assert.equal(t.path.element.dataset.open, "false");
  assert.equal(t.path.element.querySelector(".start-path-now")!.textContent, "Drag the arrow, then Finish Extrude.");
  t.window.close();
});

test("the card at phone width: its one line in each tool, and on a wide screen a fold is remembered", () => {
  const t = made(storage(), { fresh: true, search: "", pending: null }, 375);
  t.landingGone();
  const line = () => t.path.element.querySelector(".start-path-now")!.textContent;
  t.path.update(freshDesign(), "plane", none);
  assert.equal(line(), "Pick a plane: XY is the ground.");
  t.path.update(freshDesign(), "sketch", none);
  assert.equal(line(), "Draw a closed shape.");
  t.window.close();
  const store = storage();
  const wide = made(store);
  wide.landingGone();
  wide.path.update(freshDesign(), "none", none);
  assert.equal(wide.path.element.dataset.open, "true");
  assert.equal(wide.path.element.querySelector(".start-path-now")!.textContent, "Sketch a shape");
  wide.$("start-path-toggle").click();
  wide.window.close();
  const again = made(store);
  again.landingGone();
  again.path.update(freshDesign(), "none", none);
  assert.equal(again.path.element.dataset.open, "false", "still folded after a reload");
  again.window.close();
});

test("the card at phone width steps aside while more is built on the part", () => {
  const t = made(storage(), { fresh: true, search: "", pending: null }, 375);
  t.landingGone();
  t.path.update(sketched(false).doc, "extrude", none);
  assert.equal(t.path.element.dataset.aside, "false", "the first part's own steps are said");
  const doc = sketched(true).doc;
  t.path.update(doc, "none", none);
  assert.equal(t.path.element.dataset.aside, "false");
  t.path.update(doc, "sketch", none);
  assert.equal(t.path.element.dataset.aside, "true");
  t.path.update(doc, "none", none);
  assert.equal(t.path.element.dataset.aside, "false", "back once the tool is closed");
  t.window.close();
});

test("the card on a wide screen: folded to one line once more is built on the part, and open again only by its head", () => {
  const t = made();
  t.landingGone();
  t.path.update(sketched(false).doc, "extrude", none);
  assert.equal(t.path.element.dataset.open, "true", "the first part's steps stay in full");
  const doc = sketched(true).doc;
  t.path.update(doc, "none", none);
  assert.equal(t.path.element.dataset.open, "true", "the part made: what to do with it, in full");
  t.path.update(doc, "plane", none);
  assert.equal(t.path.element.dataset.open, "false", "another sketch started");
  assert.equal(t.path.element.querySelector(".start-path-now")!.textContent, "Export it");
  t.path.update(doc, "none", none);
  assert.equal(t.path.element.dataset.open, "false", "it doesn't jump open over the part when the tool closes");
  // Opened by the person, it stays open in the next tool too.
  t.$("start-path-toggle").click();
  assert.equal(t.path.element.dataset.open, "true");
  t.path.update(doc, "extrude", none);
  assert.equal(t.path.element.dataset.open, "true");
  t.window.close();
});

test("the card: a lit button drawn again (the phone's bar over the view) is lit again within a moment", async () => {
  const t = made();
  t.landingGone();
  t.path.update(sketched(false).doc, "sketch", none);
  t.path.outline(true);
  assert.equal(t.ringed(), "extrude");
  const old = t.$("extrude");
  const fresh = t.doc.createElement("button");
  fresh.id = "extrude";
  old.replaceWith(fresh);
  assert.equal(t.ringed(), "", "the old one went with its ring");
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(t.ringed(), "extrude");
  assert.equal(fresh.classList.contains("start-ring"), true, "the new one");
  t.window.close();
});

test("regression: the watch on the view's size ends with the card (each design closed stayed in memory)", () => {
  // Counted by hand: nothing watched before the card shows; the view watched while it does; nothing once it is
  // hidden or taken off, and a landing page closed after that starts no new watch.
  const watched = new Set<Element>();
  class Counted {
    private mine: Element[] = [];
    observe(el: Element) { this.mine.push(el); watched.add(el); }
    unobserve() {}
    disconnect() { for (const el of this.mine) watched.delete(el); this.mine = []; }
  }
  const t = made(storage(), { fresh: true, search: "", pending: null }, 375, Counted);
  assert.equal(watched.size, 0, "not shown yet");
  t.landingGone();
  t.path.update(freshDesign(), "none", none);
  assert.equal(watched.has(t.path.element.parentElement!), true, "the view, while the card shows");
  t.path.update(undefined, "none", none);
  assert.equal(watched.size, 0, "Design asleep");
  t.path.update(freshDesign(), "none", none);
  assert.ok(watched.size > 0, "back again");
  t.path.remove();
  assert.equal(watched.size, 0, "taken off with its view");
  assert.equal(t.path.element.isConnected, false);
  t.path.update(freshDesign(), "none", none);
  assert.equal(watched.size, 0, "nothing after that starts it again");
  t.window.close();
  const early = made(storage(), { fresh: true, search: "", pending: null }, 375, Counted);
  early.path.update(freshDesign(), "none", none);
  early.path.remove();
  early.landingGone();
  assert.equal(watched.size, 0, "the landing page closed after the view went");
  early.window.close();
});
