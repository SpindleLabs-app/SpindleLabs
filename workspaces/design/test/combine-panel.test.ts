// Step 35f1c: the Combine panel in a real DOM (happy-dom), and the flag that
// shows it. Every expected word and state is worked out by hand from what
// the panel was given: which field is lit, what each field says, when OK is
// on, and what the address and the tab's store say about the flag.
import { test } from "node:test";
import assert from "node:assert/strict";
import { combinePanel, EDIT_NOTE, SHOW_TIME_AFTER_MS, SLOW_AFTER_MS, SLOW_WORDS, TARGET_EMPTY, TARGET_EMPTY_TOUCH, TOOLS_EMPTY, TOOLS_EMPTY_TOUCH, type CombineField } from "../src/combine-panel.ts";
import { COMBINE_KEY, readCombineFlag } from "../src/combine-flag.ts";

const { Window } = await import("happy-dom");

function setup() {
  const window = new Window({ width: 1280, height: 800 });
  const doc = window.document as unknown as Document;
  const slot = doc.createElement("div");
  doc.body.append(slot);
  const heard: string[] = [];
  const panel = combinePanel(slot, {
    field: (w: CombineField) => heard.push(`field ${w}`),
    changed: () => heard.push("changed"),
    ok: () => heard.push("ok"),
    cancel: () => heard.push("cancel"),
    stop: () => heard.push("stop"),
  });
  const $ = <T extends HTMLElement>(id: string) => doc.getElementById(id) as T;
  const pressed = () => ["target", "tools"].filter((w) => $(`combine-${w}`).getAttribute("aria-pressed") === "true");
  return { window, doc, panel, heard, $, pressed };
}

test("on a touch screen (pointer: coarse) the empty fields say Tap, with a mouse Click (#583 item 4)", () => {
  for (const [coarse, target, tools] of [[true, "Tap the body to change", "Tap the bodies to use as tools"], [false, TARGET_EMPTY, TOOLS_EMPTY]] as const) {
    const { window, panel, $ } = setup();
    // happy-dom's matchMedia is a stub; answer only the pointer query, as a phone or a desktop would.
    (window as unknown as { matchMedia: (q: string) => { matches: boolean } }).matchMedia = (q) => ({ matches: coarse && q === "(pointer: coarse)" });
    panel.show({ id: null, name: "Combine", target: null, tools: [], operation: "join", keepTools: false });
    assert.equal($("combine-target-names").textContent, target);
    assert.equal($("combine-tools-names").textContent, tools);
  }
  assert.equal(TARGET_EMPTY_TOUCH, "Tap the body to change");
  assert.equal(TOOLS_EMPTY_TOUCH, "Tap the bodies to use as tools");
});

test("hand-worked: a new Combine picks its target, then its tools, and OK is on only with both", () => {
  const { panel, $, pressed } = setup();
  // Opened with nothing picked: both fields say what to click, the target field lit, Join and Keep tools off, OK off.
  panel.show({ id: null, name: "Combine", target: null, tools: [], operation: "join", keepTools: false });
  assert.equal($("combine-panel").hidden, false);
  assert.equal($("combine-title").textContent, "Combine");
  assert.equal($("combine-target-names").textContent, TARGET_EMPTY);
  assert.equal($("combine-tools-names").textContent, TOOLS_EMPTY);
  assert.deepEqual(pressed(), ["target"]);
  assert.equal(panel.field, "target");
  assert.equal(panel.operation, "join");
  assert.equal(panel.keepTools, false);
  assert.equal(panel.ready, false);
  assert.equal($("combine-note").hidden, true);
  // The target picked: still no tool, so OK stays off.
  panel.setBodies("Body 1", []);
  assert.equal($("combine-target-names").textContent, "Body 1");
  assert.ok(!$("combine-target-names").classList.contains("combine-panel-empty"));
  assert.ok($("combine-tools-names").classList.contains("combine-panel-empty"));
  assert.equal(panel.ready, false);
  // Two tools, in the order picked: OK on.
  panel.setField("tools");
  panel.setBodies("Body 1", ["Body 3", "Body 2"]);
  assert.deepEqual(pressed(), ["tools"]);
  assert.equal($("combine-tools-names").textContent, "Body 3, Body 2");
  assert.equal(panel.ready, true);
  // Busy while the kernel checks: OK off, then on again.
  panel.busy(true);
  assert.equal(panel.ready, false);
  panel.busy(false);
  assert.equal(panel.ready, true);
  // The tools taken out again: OK off.
  panel.setBodies("Body 1", []);
  assert.equal(panel.ready, false);
  // Opened with bodies already selected (the target and a tool): the tools field picks next.
  panel.show({ id: null, name: "Combine", target: "Body 2", tools: ["Body 1"], operation: "join", keepTools: false });
  assert.deepEqual(pressed(), ["tools"]);
  assert.equal(panel.ready, true);
});

test("the panel reports what was clicked and changed, and Enter is OK only off its buttons", () => {
  const { window, panel, heard, $ } = setup();
  panel.show({ id: null, name: "Combine", target: "Body 1", tools: ["Body 2"], operation: "join", keepTools: false });
  $("combine-target").click();
  $("combine-tools").click();
  const op = $<HTMLSelectElement>("combine-operation");
  op.value = "cut";
  op.dispatchEvent(new window.Event("change") as unknown as Event);
  assert.equal(panel.operation, "cut");
  const keep = $<HTMLInputElement>("combine-keep");
  keep.click();
  assert.equal(panel.keepTools, true);
  $("combine-ok").click();
  $("combine-cancel").click();
  assert.deepEqual(heard, ["field target", "field tools", "changed", "changed", "ok", "cancel"]);
  // Enter on the operation list is OK; on a button it is the button's own (no second OK).
  heard.length = 0;
  op.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }) as unknown as Event);
  $("combine-cancel").dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }) as unknown as Event);
  assert.deepEqual(heard, ["ok"]);
  // Enter with OK off does nothing.
  heard.length = 0;
  panel.setBodies("Body 1", []);
  op.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }) as unknown as Event);
  assert.deepEqual(heard, []);
});

test("an edited Combine shows its bodies, operation and Keep tools; its fields are off, with the note saying why", () => {
  const { panel, $, pressed } = setup();
  panel.show({ id: "feature-3", name: "Combine 1", target: "Body 1", tools: ["Body 2"], operation: "intersect", keepTools: true });
  assert.equal($("combine-title").textContent, "Edit Combine 1");
  assert.equal(panel.editing, "feature-3");
  assert.equal(panel.operation, "intersect");
  assert.equal(panel.keepTools, true);
  assert.equal($<HTMLButtonElement>("combine-target").disabled, true);
  assert.equal($<HTMLButtonElement>("combine-tools").disabled, true);
  assert.deepEqual(pressed(), []);
  assert.equal($("combine-note").hidden, false);
  assert.equal($("combine-note").textContent, EDIT_NOTE);
  assert.equal(panel.ready, true);
  // An error shows, and goes with "".
  panel.showError("Combine 1 can't be made: the bodies don't overlap");
  assert.equal($("combine-error").hidden, false);
  panel.showError("");
  assert.equal($("combine-error").hidden, true);
  // Closed: hidden, nothing being edited; opened new again, the fields are back on and the note gone.
  panel.hide();
  assert.equal(panel.shown, false);
  assert.equal(panel.editing, null);
  assert.equal($("combine-panel").hidden, true);
  panel.show({ id: null, name: "Combine", target: null, tools: [], operation: "join", keepTools: false });
  assert.equal($<HTMLButtonElement>("combine-target").disabled, false);
  assert.equal($("combine-note").hidden, true);
  assert.equal($<HTMLInputElement>("combine-keep").checked, false);
});

/** A tab's store, as a map, that can be made to throw. */
function store(start: Record<string, string> = {}, throws = false) {
  const m = new Map(Object.entries(start));
  const no = () => {
    if (throws) throw new Error("blocked");
  };
  return {
    m,
    getItem: (k: string) => (no(), m.get(k) ?? null),
    setItem: (k: string, v: string) => (no(), void m.set(k, v)),
    removeItem: (k: string) => (no(), void m.delete(k)),
  };
}

test("hand-worked: the flag is on with ?combine, kept for the tab, and off again with ?combine=off", () => {
  // Nothing in the address or the store: off.
  const s = store();
  assert.equal(readCombineFlag("", s), false);
  assert.equal(s.m.size, 0);
  // ?combine alone (and its other spellings): on, remembered.
  for (const q of ["?combine", "?combine=", "?combine=on", "?combine=1", "?combine=true", "?x=1&combine"]) {
    const t = store();
    assert.equal(readCombineFlag(q, t), true, q);
    assert.equal(t.m.get(COMBINE_KEY), "on", q);
  }
  // Reloaded without it: still on, from the store.
  s.setItem(COMBINE_KEY, "on");
  assert.equal(readCombineFlag("", s), true);
  assert.equal(readCombineFlag("?other=2", s), true);
  // A value that is neither: ignored, the store decides.
  assert.equal(readCombineFlag("?combine=maybe", s), true);
  assert.equal(readCombineFlag("?combine=maybe", store()), false);
  // After the "#" (spindlelabs.app/#design?combine, Ben 11-08): the same, and the part before the "#" wins when both say.
  for (const [q, h, want] of [["", "#design?combine", true], ["", "#design?x=1&combine=on", true], ["", "#design?combine=off", false], ["", "#design", false], ["", "#combine", false], ["?combine=off", "#design?combine", false], ["?combine", "#design?combine=off", true]] as const) {
    const t = store();
    assert.equal(readCombineFlag(q, t, h), want, `${q} ${h}`);
    assert.equal(t.m.get(COMBINE_KEY) === "on", want, `${q} ${h} remembered`);
  }
  // Typed with a slash, spaces or capitals (spindlelabs.app/?combine/#design, Ben 11-09, still "coming soon"): the same
  // word, so the same answer; "combines" or "comb" is another word and says nothing.
  for (const [q, h, want] of [["?combine/", "", true], ["?combine//", "", true], ["?Combine", "", true], ["?COMBINE=ON", "", true], ["?combine=on/", "", true], ["?combine%20", "", true], ["?combine=off/", "", false], ["", "#design?combine/", true], ["?x=1/&combine/", "", true]] as const) {
    const t = store();
    assert.equal(readCombineFlag(q, t, h), want, `${q} ${h}`);
    assert.equal(t.m.get(COMBINE_KEY) === "on", want, `${q} ${h} remembered`);
  }
  for (const q of ["?combines", "?comb", "?combine=onn", "?/combine=off"]) assert.equal(readCombineFlag(q, store({ [COMBINE_KEY]: "on" })), q !== "?/combine=off", q);
  // ?combine=off: off, and forgotten, so the next load without it is off.
  for (const q of ["?combine=off", "?combine=0", "?combine=false"]) {
    s.setItem(COMBINE_KEY, "on");
    assert.equal(readCombineFlag(q, s), false, q);
    assert.equal(s.m.has(COMBINE_KEY), false, q);
    assert.equal(readCombineFlag("", s), false, q);
  }
  // A store holding anything but "on" is off.
  assert.equal(readCombineFlag("", store({ [COMBINE_KEY]: "yes" })), false);
  // A store that throws (a private window): the address alone decides, and nothing throws.
  assert.equal(readCombineFlag("?combine", store({}, true)), true);
  assert.equal(readCombineFlag("", store({}, true)), false);
  assert.equal(readCombineFlag("?combine=off", store({}, true)), false);
  // No store at all (outside a browser): the address alone.
  assert.equal(readCombineFlag("?combine", null), true);
  assert.equal(readCombineFlag("", null), false);
});

// #505: the Edit Combine panel opened from a failed row says why it failed, as visible text.
test("an edited Combine that failed says why; a new one and a good one say nothing", () => {
  const { panel, $ } = setup();
  const base = { name: "Combine 1", target: "Body 1", tools: ["Body 2"], operation: "cut", keepTools: false } as const;
  panel.show({ ...base, id: "feature-9", failed: "Body 2 doesn't reach Body 1." });
  assert.equal($("combine-why").hidden, false);
  assert.equal($("combine-why").textContent, "Couldn't be made: Body 2 doesn't reach Body 1.");
  panel.show({ ...base, id: "feature-9" });
  assert.equal($("combine-why").hidden, true);
  panel.show({ ...base, id: null });
  assert.equal($("combine-why").hidden, true);
});

// Robot arm join (Ben, 2026-12-11): 91 bodies took minutes with OK greyed out and no word. While the kernel checks,
// the panel says what it checks over the shared progress bar (packages/ui progress-bar.ts, as TestLab's Run) and the
// time so far under it, Cancel reads Stop (and stops) once the seconds show, and once slow it says so calmly.
/** The panel on a page whose clock and timers are run by hand (as packages/ui test/progress-bar.test.ts). */
function clocked() {
  const window = new Window({ width: 1280, height: 800 });
  const view = window as unknown as Record<string, unknown>;
  let t = 5000;
  const timers = new Map<number, () => void>();
  let next = 1;
  view.performance = { now: () => t };
  view.setTimeout = (f: () => void) => (timers.set(next, f), next++);
  view.clearTimeout = (id: number) => timers.delete(id);
  const doc = window.document as unknown as Document;
  const slot = doc.createElement("div");
  doc.body.append(slot);
  const heard: string[] = [];
  const panel = combinePanel(slot, { field: () => {}, changed: () => {}, ok: () => heard.push("ok"), cancel: () => heard.push("cancel"), stop: () => heard.push("stop") });
  const $ = <T extends HTMLElement>(id: string) => doc.getElementById(id) as T;
  /** `ms` pass, then every timer due runs (the bar counts once a second). */
  const advance = (ms: number) => {
    t += ms;
    const due = [...timers.values()];
    timers.clear();
    for (const f of due) f();
  };
  /** What a person sees: the words, the time under the bar (null while hidden), the note, and the Cancel button. */
  const seen = () => {
    const under = $("combine-working-time").parentElement!;
    return [$("combine-working-line").textContent, under.hidden ? null : $("combine-working-time").textContent, $("combine-working-slow").textContent, $("combine-cancel").textContent];
  };
  return { panel, heard, $, advance, seen, timers: () => timers.size };
}

test("busy: the shared bar with what is checked; from 2 s the time and Stop together; slow past SLOW_AFTER_MS; idle again it all goes", () => {
  assert.equal(SHOW_TIME_AFTER_MS, 2000);
  assert.equal(SLOW_AFTER_MS, 15000);
  const { panel, heard, $, advance, seen, timers } = clocked();
  panel.show({ id: null, name: "Combine", target: "Body 1", tools: ["Body 2"], operation: "join", keepTools: false });
  assert.equal($("combine-working").hidden, true);
  assert.equal($("combine-cancel").textContent, "Cancel");
  panel.busy(true, "Checking the Join of 2 bodies");
  const working = $("combine-working");
  assert.equal(working.hidden, false);
  assert.ok(working.classList.contains("progress-bar") && working.classList.contains("combine-working"), "the shared bar, with the panel's own class");
  // Nothing is known of how far a Combine has got: the whole track shimmers and no value is claimed.
  assert.equal(working.dataset.known, "false");
  const track = working.querySelector(".progress-bar-track")!;
  assert.equal(track.getAttribute("role"), "progressbar");
  assert.equal(track.getAttribute("aria-label"), "How far the Combine check has got");
  assert.equal(track.hasAttribute("aria-valuenow"), false);
  assert.equal($("combine-working-line").getAttribute("aria-live"), "polite");
  assert.equal(($("combine-ok") as HTMLButtonElement).disabled, true);
  assert.deepEqual(seen(), ["Checking the Join of 2 bodies…", null, "", "Cancel"]);
  // A quick check keeps Cancel as it was: it calls the Combine off (Combine's OK then Cancel at once, as before).
  $("combine-cancel").click();
  assert.deepEqual(heard.slice(-1), ["cancel"]);
  // 1.999 s: still nothing under the bar and still Cancel (the edge, by hand).
  advance(1000);
  advance(999);
  assert.deepEqual(seen(), ["Checking the Join of 2 bodies…", null, "", "Cancel"]);
  // 2 s: the time shows and Cancel reads Stop in the same count, and stops.
  advance(1);
  assert.deepEqual(seen(), ["Checking the Join of 2 bodies…", "2 s so far", "", "Stop"]);
  $("combine-cancel").click();
  assert.deepEqual(heard.slice(-1), ["stop"]);
  // 14.999 s: not slow yet. 15 s: the slow note beside the time, in its words.
  advance(12_999);
  assert.deepEqual(seen(), ["Checking the Join of 2 bodies…", "14 s so far", "", "Stop"]);
  advance(1);
  assert.deepEqual(seen(), ["Checking the Join of 2 bodies…", "15 s so far", SLOW_WORDS, "Stop"]);
  // The seconds count on; the note stays; one timer only.
  advance(156_000);
  assert.deepEqual(seen(), ["Checking the Join of 2 bodies…", "2 min 51 s so far", SLOW_WORDS, "Stop"]);
  assert.equal(timers(), 1);
  panel.busy(false);
  assert.equal(working.hidden, true);
  assert.equal($("combine-cancel").textContent, "Cancel");
  // The clock stopped: no timer left behind, and nothing comes back.
  advance(1000);
  assert.equal(timers(), 0);
  assert.equal($("combine-cancel").textContent, "Cancel");
  $("combine-cancel").click();
  assert.deepEqual(heard.slice(-1), ["cancel"]);
  // A second check starts afresh: no time, no note, Cancel again.
  panel.busy(true, "Checking the Join of 3 bodies");
  assert.deepEqual(seen(), ["Checking the Join of 3 bodies…", null, "", "Cancel"]);
  advance(2000);
  assert.deepEqual(seen(), ["Checking the Join of 3 bodies…", "2 s so far", "", "Stop"]);
  advance(13_000);
  assert.deepEqual(seen(), ["Checking the Join of 3 bodies…", "15 s so far", SLOW_WORDS, "Stop"], "the slow note again on a second slow check");
  panel.hide();
  assert.equal(working.hidden, true);
  assert.equal(timers(), 0);
});

test("a refusal's Leave out button: shown with its words, runs once pressed, gone with the words or the panel", () => {
  const { panel, $ } = setup();
  panel.show({ id: null, name: "Combine", target: "Body 1", tools: ["Body 2", "Body 3"], operation: "join", keepTools: false });
  assert.equal($("combine-leave-out").hidden, true);
  let ran = 0;
  panel.showError("This Join can't be made: …", { words: "Leave out Body 3 and try again", run: () => ran++ });
  assert.equal($("combine-leave-out").hidden, false);
  assert.equal($("combine-leave-out").textContent, "Leave out Body 3 and try again");
  $("combine-leave-out").click();
  assert.equal(ran, 1);
  // Words without an offer, no words, a busy check and a fresh show each take it away.
  panel.showError("This Join can't be made: …");
  assert.equal($("combine-leave-out").hidden, true);
  panel.showError("x", { words: "w", run: () => ran++ });
  panel.showError("");
  assert.equal($("combine-leave-out").hidden, true);
  panel.showError("x", { words: "w", run: () => ran++ });
  panel.busy(true);
  assert.equal($("combine-leave-out").hidden, true);
  panel.busy(false);
  panel.showError("x", { words: "w", run: () => ran++ });
  panel.show({ id: null, name: "Combine", target: null, tools: [], operation: "join", keepTools: false });
  assert.equal($("combine-leave-out").hidden, true);
  $("combine-leave-out").click();
  assert.equal(ran, 1, "a hidden offer runs nothing");
});
