// Pointers and "look here" parts (live-look.ts, LV1f) in a real DOM (happy-dom): the pointer layer keeps one element per
// person, placed by transform, faint and nameless where the model hides it, taken away when not listed; the Show button
// there only with someone else in an on session, saying "Shown" for SHOWN_MS; the look chip's words and button for a
// look and an ask, gone after LOOK_CHIP_MS but waiting while the pointer rests on it, Back and Look each pressed once.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  askedWords, BACK_LABEL, HIDDEN_FAINT, LOOK_CHIP_MS, LOOK_LABEL, lookControls, lookedWords, pointerLayer, SHOW_LABEL, SHOWN_LABEL, SHOWN_MS, type DrawnPointer,
} from "../src/live-look.ts";
import { LIVE_COLOURS } from "../src/live-people.ts";

const { Window } = await import("happy-dom");
const doc = () => new Window().document as unknown as Document;
const ptr = (id: string, o: Partial<DrawnPointer> = {}): DrawnPointer => ({ id, name: `N${id}`, colour: 2, x: 10, y: 20, opacity: 1, hidden: false, ...o });

test("the words and times, by hand", () => {
  assert.equal(SHOW_LABEL, "Show everyone what you're looking at");
  assert.equal(SHOWN_LABEL, "Shown to everyone");
  assert.equal(BACK_LABEL, "Back");
  assert.equal(LOOK_LABEL, "Look");
  assert.equal(lookedWords("Sam"), "Sam showed you this");
  assert.equal(askedWords("Sam"), "Sam wants to show you something");
  assert.equal(LOOK_CHIP_MS, 5000);
  assert.equal(SHOWN_MS, 1500);
  assert.equal(HIDDEN_FAINT, 0.4);
});

test("the pointer layer: one element per person, placed by transform, in their colour, taken away when not listed", () => {
  const d = doc();
  const l = pointerLayer(d);
  d.body.append(l.element);
  assert.equal(l.element.id, "live-pointers");
  assert.equal(l.element.className, "live-pointers");
  assert.equal(l.element.getAttribute("aria-hidden"), "true");
  l.draw([ptr("a", { x: 12.345, y: -3.04, colour: 5 }), ptr("b", { opacity: 0.5 })]);
  const els = () => [...l.element.querySelectorAll(".live-pointer")] as HTMLElement[];
  assert.equal(els().length, 2);
  assert.equal(l.element.dataset.pointers, "2");
  const [a, b] = els();
  assert.equal(a.dataset.person, "a");
  assert.equal(a.style.transform, "translate3d(12.3px, -3.0px, 0)");
  assert.equal(a.style.getPropertyValue("--live-colour"), LIVE_COLOURS[5]);
  assert.equal(a.style.opacity, "1.000");
  assert.equal(b.style.opacity, "0.500");
  assert.equal(a.querySelector(".live-pointer-arrow") !== null, true);
  const nameText = a.querySelector(".live-pointer-name")!.firstChild;
  assert.equal(nameText!.textContent, "Na");
  l.draw([ptr("a", { x: 12.345, y: -3.04, colour: 5 }), ptr("b", { opacity: 0.5 })]);
  assert.equal(a.querySelector(".live-pointer-name")!.firstChild, nameText, "the same name is not written again each frame");
  // Moved, renamed, hidden by the model: the same element, faint, marked.
  l.draw([ptr("a", { x: 1, y: 2, name: "Ada", hidden: true, opacity: 0.5 })]);
  assert.equal(els().length, 1);
  assert.equal(els()[0], a, "kept by person");
  assert.equal(a.style.transform, "translate3d(1.0px, 2.0px, 0)");
  assert.equal(a.style.opacity, "0.200");
  assert.ok(a.classList.contains("live-pointer-hidden"));
  assert.equal(a.querySelector(".live-pointer-name")!.textContent, "Ada");
  assert.equal(b.isConnected, false);
  l.draw([ptr("a", { hidden: false })]);
  assert.ok(!a.classList.contains("live-pointer-hidden"));
  // Not drawn: no strength, or a place that is not a number.
  l.draw([ptr("a", { opacity: 0 }), ptr("c", { x: NaN }), ptr("d", { y: Infinity })]);
  assert.equal(els().length, 0);
  assert.equal(l.element.dataset.pointers, "0");
  // An out-of-range colour falls back to the first.
  l.draw([ptr("e", { colour: 99 })]);
  assert.equal(els()[0].style.getPropertyValue("--live-colour"), LIVE_COLOURS[0]);
});

function rig() {
  const d = doc();
  const said: string[] = [];
  const timers: { ms: number; run: () => void; cancelled: boolean }[] = [];
  const c = lookControls(d, {
    show: () => said.push("show"),
    back: () => said.push("back"),
    look: () => said.push("look"),
    later: (ms, run) => {
      const t = { ms, run, cancelled: false };
      timers.push(t);
      return () => void (t.cancelled = true);
    },
  });
  d.body.append(c.show, c.chip);
  const live = () => timers.filter((t) => !t.cancelled);
  const fire = (ms: number) => {
    for (const t of live().filter((t) => t.ms === ms)) (t.cancelled = true, t.run());
  };
  const act = d.getElementById("live-look-act") as HTMLButtonElement;
  const words = () => c.chip.querySelector(".live-look-words")!.textContent;
  return { d, c, said, timers, live, fire, act, words };
}

test("Show: there only with someone else in an on session; a press shows and says so for a moment", () => {
  const { c, said, live, fire } = rig();
  assert.equal(c.show.id, "live-show");
  assert.equal(c.show.className, "live-show");
  assert.equal(c.show.type, "button");
  assert.equal(c.show.getAttribute("aria-label"), SHOW_LABEL);
  assert.equal(c.show.title, SHOW_LABEL);
  assert.ok(c.show.querySelector("svg"), "the eye icon");
  assert.equal(c.show.hidden, true);
  c.render({ on: true, others: 0 });
  assert.equal(c.show.hidden, true);
  c.render({ on: false, others: 2 });
  assert.equal(c.show.hidden, true);
  c.render({ on: true, others: 1 });
  assert.equal(c.show.hidden, false);
  c.show.click();
  assert.deepEqual(said, ["show"]);
  assert.ok(c.show.classList.contains("live-shown"));
  assert.equal(c.show.getAttribute("aria-label"), SHOWN_LABEL);
  assert.equal(c.show.title, SHOWN_LABEL);
  // A second press restarts the "Shown" time rather than stacking two.
  c.show.click();
  assert.equal(live().filter((t) => t.ms === SHOWN_MS).length, 1);
  fire(SHOWN_MS);
  assert.ok(!c.show.classList.contains("live-shown"));
  assert.equal(c.show.getAttribute("aria-label"), SHOW_LABEL);
  assert.equal(c.show.title, SHOW_LABEL);
  assert.deepEqual(said, ["show", "show"]);
});

test("the chip: a look offers Back, an ask offers Look, each pressed once; it goes by itself after 5 s", () => {
  const { c, said, live, fire, act, words } = rig();
  assert.equal(c.chip.id, "live-look");
  assert.equal(c.chip.className, "live-look");
  assert.equal(act.type, "button");
  assert.equal(act.className, "live-look-act");
  assert.equal(c.chip.getAttribute("role"), "status");
  assert.equal(c.chip.hidden, true);
  assert.equal(c.kind, null);
  c.looked("Sam");
  assert.equal(c.chip.hidden, false);
  assert.equal(c.chip.dataset.kind, "looked");
  assert.equal(words(), "Sam showed you this");
  assert.equal(act.textContent, "Back");
  assert.equal(c.kind, "looked");
  assert.ok(c.chip.classList.contains("live-look-in"));
  act.click();
  assert.deepEqual(said, ["back"]);
  assert.equal(c.chip.hidden, true);
  assert.equal(c.kind, null);
  assert.equal(c.chip.dataset.kind, undefined);
  assert.equal(live().length, 0, "its timer cancelled");
  act.click(); // hidden: a stray press does nothing
  assert.deepEqual(said, ["back"]);
  c.asked("Kim");
  assert.equal(words(), "Kim wants to show you something");
  assert.equal(act.textContent, "Look");
  act.click();
  assert.deepEqual(said, ["back", "look"]);
  // Gone by itself.
  c.looked("Sam");
  assert.equal(live().filter((t) => t.ms === LOOK_CHIP_MS).length, 1);
  fire(LOOK_CHIP_MS);
  assert.equal(c.chip.hidden, true);
  assert.equal(c.kind, null);
  // A second look while shown: new words, one timer, started again.
  c.looked("Sam");
  c.asked("Kim");
  assert.equal(live().filter((t) => t.ms === LOOK_CHIP_MS).length, 1);
  assert.equal(c.kind, "asked");
  // The session ending takes it away.
  c.render({ on: false, others: 0 });
  assert.equal(c.chip.hidden, true);
  assert.equal(live().length, 0);
  c.looked("Sam");
  c.render({ on: true, others: 1 });
  assert.equal(c.chip.hidden, false, "a render while on leaves the chip");
  c.hide();
  assert.equal(c.chip.hidden, true);
});

test("the chip waits while the pointer rests on it, and its 5 s start again when it leaves", () => {
  const { d, c, live, fire } = rig();
  const Ev = d.defaultView!.Event;
  const thrown: unknown[] = [];
  d.defaultView!.addEventListener("error", (e) => thrown.push((e as ErrorEvent).error ?? e));
  // The pointer resting on a chip never shown (no timer yet) is no fault.
  c.chip.dispatchEvent(new Ev("pointerenter"));
  c.chip.dispatchEvent(new Ev("pointerleave"));
  assert.deepEqual(thrown, []);
  c.looked("Sam");
  c.chip.dispatchEvent(new Ev("pointerenter"));
  assert.equal(live().length, 0);
  fire(LOOK_CHIP_MS);
  assert.equal(c.chip.hidden, false);
  c.asked("Kim"); // shown again while resting: still no timer
  assert.equal(live().length, 0);
  c.chip.dispatchEvent(new Ev("pointerleave"));
  assert.equal(live().filter((t) => t.ms === LOOK_CHIP_MS).length, 1);
  fire(LOOK_CHIP_MS);
  assert.equal(c.chip.hidden, true);
  // Leaving a hidden chip starts nothing.
  c.chip.dispatchEvent(new Ev("pointerenter"));
  c.chip.dispatchEvent(new Ev("pointerleave"));
  assert.equal(live().length, 0);
});
