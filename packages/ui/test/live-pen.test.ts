// The pen's parts (live-pen.ts and live-people.ts' flight, LV2a) in a real DOM (happy-dom): the pen button does what
// the offer says with one tap, pressed while asking, waiting while a request is on its way, hidden with nothing to
// offer or outside a session; the chip shows the offer's words and its one button, a note in its place (no button),
// drops in only for something new; the pen flies from the last holder's badge to the new holder's in PEN_FLIGHT_MS,
// and not with reduced motion, an off-screen circle, nobody holding or the same holder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { penControls, type LivePenView, type PenTapView } from "../src/live-pen.ts";
import { livePeople, PEN_FLIGHT_MS, type LivePeopleView } from "../src/live-people.ts";

const { Window } = await import("happy-dom");
const win = () => new Window();
const doc = () => win().document as unknown as Document;

const ask: PenTapView = { action: "ask" };
const give: PenTapView = { action: "give", to: "s" };
const view = (o: Partial<LivePenView> = {}): LivePenView => ({ phase: "on", pen: { button: { tap: ask, label: "Ask Ada for the pen", pressed: false }, chip: null }, penNote: null, penBusy: false, ...o });

function rig() {
  const d = doc();
  const taps: PenTapView[] = [];
  const errors: unknown[] = [];
  (d.defaultView as unknown as Window).addEventListener("error", (e: { error?: unknown }) => errors.push(e.error));
  const p = penControls(d, { tap: (t) => taps.push(t) });
  d.body.append(p.button, p.chip);
  return { d, p, taps, errors };
}

test("the pen button: one tap does what the offer says; its label, tooltip, pressed state and action", () => {
  const { p, taps, errors } = rig();
  assert.equal(p.button.id, "live-pen");
  assert.equal(p.button.className, "live-pen");
  assert.equal(p.chip.className, "live-pen-chip");
  assert.equal(p.chip.hidden, true, "the chip too");
  const act = p.chip.querySelector("#live-pen-act") as HTMLButtonElement;
  assert.equal(act.className, "live-pen-act");
  assert.equal(act.type, "button");
  assert.equal(p.button.type, "button");
  assert.equal(p.button.hidden, true, "nothing until told");
  assert.equal(p.button.querySelector(".live-pen-glyph")?.getAttribute("aria-hidden"), "true");
  p.render(view());
  assert.equal(p.button.hidden, false);
  assert.equal(p.button.getAttribute("aria-label"), "Ask Ada for the pen");
  assert.equal(p.button.title, "Ask Ada for the pen");
  assert.equal(p.button.getAttribute("aria-pressed"), "false");
  assert.equal(p.button.dataset.action, "ask");
  p.button.click();
  assert.deepEqual(taps, [ask]);
  p.render(view({ pen: { button: { tap: { action: "cancel" }, label: "Stop asking for the pen", pressed: true }, chip: null } }));
  assert.equal(p.button.getAttribute("aria-pressed"), "true");
  assert.equal(p.button.dataset.action, "cancel");
  p.button.click();
  assert.deepEqual(taps.at(-1), { action: "cancel" });
  assert.deepEqual(errors, []);
});

test("the pen button waits while a request is on its way, and hides with nothing to offer or outside a session", () => {
  const { p, taps } = rig();
  p.render(view({ penBusy: true }));
  assert.equal(p.button.disabled, true);
  p.button.click();
  p.button.dispatchEvent(new (p.button.ownerDocument.defaultView as unknown as { Event: typeof Event }).Event("click"));
  assert.equal(taps.length, 0, "a busy button does nothing even if a click gets through");
  p.render(view());
  assert.equal(p.button.disabled, false);
  p.render(view({ pen: { button: null, chip: null } }));
  assert.equal(p.button.hidden, true);
  p.button.click();
  assert.equal(taps.length, 0, "a hidden button's old action is gone");
  for (const phase of ["off", "starting", "joining"] as const) {
    p.render(view({ phase, penNote: { id: 9, words: "You have the pen" }, pen: { button: { tap: ask, label: "x", pressed: false }, chip: { kind: "idle", words: "w", act: null } } }));
    assert.equal(p.button.hidden, true, phase);
    assert.equal(p.chip.hidden, true, phase);
  }
  p.render(view({ pen: null }));
  assert.equal(p.button.hidden, true);
});

test("the chip: the offer's words and one button; a note takes its place with no button; a busy chip waits", () => {
  const { p, taps, errors } = rig();
  assert.equal(p.chip.id, "live-pen-chip");
  assert.equal(p.chip.getAttribute("role"), "status");
  const act = p.chip.querySelector("#live-pen-act") as HTMLButtonElement;
  const words = p.chip.querySelector(".live-pen-words") as HTMLElement;
  p.render(view({ pen: { button: null, chip: { kind: "asked-me", words: "Sam asks for the pen", act: { tap: give, label: "Hand over" } } } }));
  assert.equal(p.chip.hidden, false);
  assert.equal(p.chip.dataset.kind, "asked-me");
  assert.equal(words.textContent, "Sam asks for the pen");
  assert.equal(act.hidden, false);
  assert.equal(act.textContent, "Hand over");
  act.click();
  assert.deepEqual(taps, [give]);
  // A note shows instead, with no button, and the old button's action is gone.
  p.render(view({ pen: { button: null, chip: { kind: "asked-me", words: "Sam asks for the pen", act: { tap: give, label: "Hand over" } } }, penNote: { id: 1, words: "You have the pen" } }));
  assert.equal(p.chip.dataset.kind, "note");
  assert.equal(words.textContent, "You have the pen");
  assert.equal(act.hidden, true);
  act.click();
  assert.equal(taps.length, 1);
  // Busy: the chip's button waits.
  p.render(view({ penBusy: true, pen: { button: null, chip: { kind: "idle", words: "Ada hasn't edited for a minute", act: { tap: { action: "take" }, label: "Take the pen" } } } }));
  assert.equal(act.disabled, true);
  act.click();
  assert.equal(taps.length, 1);
  // Nothing to say: hidden, its kind gone.
  p.render(view({ pen: { button: null, chip: null } }));
  assert.equal(p.chip.hidden, true);
  assert.equal(p.chip.dataset.kind, undefined);
  assert.deepEqual(errors, []);
});

test("the asker's name is highlighted; pressing it shows their email, again hides it; no email: highlighted, not pressable (Ben, 12 Dec)", () => {
  const { p, taps, errors } = rig();
  const words = p.chip.querySelector(".live-pen-words") as HTMLElement;
  const email = p.chip.querySelector(".live-pen-email") as HTMLElement;
  const chip = { kind: "asked-me", words: "Chris and 1 more ask for the pen", act: { tap: give, label: "Hand over" }, who: { id: "s", name: "Chris" } };
  const people = [{ id: "s", email: "chris@example.com" }, { id: "a", email: "ada@example.com" }];
  p.render(view({ pen: { button: null, chip }, people }));
  const who = words.querySelector("button.live-pen-who") as HTMLButtonElement;
  assert.ok(who, "the name is a button");
  assert.equal(who.textContent, "Chris");
  assert.equal(words.textContent, "Chris and 1 more ask for the pen", "the words read as before");
  assert.equal(who.getAttribute("aria-expanded"), "false");
  assert.equal(who.title, "Show Chris's email");
  assert.equal(email.hidden, true);
  who.click();
  assert.equal(email.hidden, false);
  assert.equal(email.textContent, "chris@example.com");
  assert.equal(who.getAttribute("aria-expanded"), "true");
  assert.deepEqual(taps, [], "pressing the name hands nothing over");
  // A re-render (same asker) keeps it open; pressing again hides it.
  p.render(view({ pen: { button: null, chip }, people }));
  assert.equal(email.hidden, false);
  (words.querySelector("button.live-pen-who") as HTMLButtonElement).click();
  assert.equal(email.hidden, true);
  // Open, then a different asker: closed again, their own email when pressed.
  (words.querySelector("button.live-pen-who") as HTMLButtonElement).click();
  p.render(view({ pen: { button: null, chip: { ...chip, words: "Ada asks for the pen", who: { id: "a", name: "Ada" } } }, people }));
  assert.equal(email.hidden, true);
  (words.querySelector("button.live-pen-who") as HTMLButtonElement).click();
  assert.equal(email.textContent, "ada@example.com");
  // No email known (an older server): the name highlighted but not a button; nothing to show.
  p.render(view({ pen: { button: null, chip }, people: [{ id: "s", email: null }] }));
  assert.equal(words.querySelector("button"), null);
  assert.equal(words.querySelector(".live-pen-who")?.textContent, "Chris");
  assert.equal(email.hidden, true);
  // A note or a chip with nobody named: plain words, the email hidden.
  p.render(view({ pen: { button: null, chip }, people, penNote: { id: 2, words: "You have the pen" } }));
  assert.equal(words.querySelector(".live-pen-who"), null);
  assert.equal(words.textContent, "You have the pen");
  assert.equal(email.hidden, true);
  assert.deepEqual(errors, []);
});

test("the chip drops in for something new only: a re-render with the same words doesn't start it again; a new note does", () => {
  const { p } = rig();
  // The animation starts afresh: the class is off while the layout is read in between (a real browser restarts it then).
  const classAtLayout: boolean[] = [];
  Object.defineProperty(p.chip, "offsetWidth", { get: () => (classAtLayout.push(p.chip.classList.contains("live-pen-in")), 0) });
  const c = (words: string) => view({ pen: { button: null, chip: { kind: "waiting", words, act: null } } });
  p.render(c("Asked Ada for the pen"));
  assert.ok(p.chip.classList.contains("live-pen-in"));
  p.chip.classList.remove("live-pen-in"); // as if its animation ended
  p.render(c("Asked Ada for the pen"));
  assert.ok(!p.chip.classList.contains("live-pen-in"), "the same words: left still");
  p.render(c("Asked Kim for the pen"));
  assert.ok(p.chip.classList.contains("live-pen-in"), "new words drop in");
  p.chip.classList.remove("live-pen-in");
  p.render(view({ penNote: { id: 4, words: "Ada took the pen back" } }));
  assert.ok(p.chip.classList.contains("live-pen-in"));
  p.chip.classList.remove("live-pen-in");
  p.render(view({ penNote: { id: 5, words: "Ada took the pen back" } }));
  assert.ok(p.chip.classList.contains("live-pen-in"), "the same words said again (a new note) drop in again");
  p.chip.classList.remove("live-pen-in");
  p.render(view({ pen: { button: null, chip: null } }));
  p.render(c("Asked Kim for the pen"));
  assert.ok(p.chip.classList.contains("live-pen-in"), "back after being gone: drops in");
  assert.ok(classAtLayout.length >= 5 && classAtLayout.every((c) => !c), JSON.stringify(classAtLayout));
  // A new note straight after another, while the first is still dropping in: off, read, on again.
  classAtLayout.length = 0;
  p.render(view({ penNote: { id: 6, words: "A" } }));
  p.render(view({ penNote: { id: 7, words: "A" } }));
  assert.deepEqual(classAtLayout, [false, false]);
});

// ---- the pen's flight ----

const person = (id: string, pen: boolean) => ({ id, name: id, initials: id.toUpperCase(), colour: id === "a" ? 0 : 1, me: id === "a", owner: id === "a", pen });
const row = (holder: string | null, phase: LivePeopleView["phase"] = "on"): LivePeopleView => ({ phase, people: [person("a", holder === "a"), person("b", holder === "b")], dot: "live" });
const rect = (left: number, top: number, w = 28) => ({ left, top, width: w, height: w, right: left + w, bottom: top + w, x: left, y: top, toJSON() {} });

function flightRig({ reduced = false } = {}) {
  const w = win();
  const d = w.document as unknown as Document;
  (w as unknown as { matchMedia: (q: string) => { matches: boolean } }).matchMedia = (q: string) => ({ matches: reduced && q === "(prefers-reduced-motion: reduce)" });
  const r = livePeople(d, { open() {}, reload() {} });
  d.body.append(r.element);
  const flights: { keyframes: Keyframe[]; options: KeyframeAnimationOptions; anim: { onfinish: (() => void) | null; oncancel: (() => void) | null } }[] = [];
  const places: Record<string, ReturnType<typeof rect>> = { a: rect(110, 4), b: rect(132, 10) };
  const placeAll = () => {
    (r.element as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = () => rect(100, 2, 200);
    for (const c of r.element.querySelectorAll<HTMLElement>(".live-faces > .live-avatar")) {
      (c as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = () => places[c.dataset.person!] ?? rect(0, 0, 0);
    }
  };
  const proto = (w as unknown as { HTMLElement: { prototype: Record<string, unknown> } }).HTMLElement.prototype;
  proto.animate = function (keyframes: Keyframe[], options: KeyframeAnimationOptions) {
    const anim = { onfinish: null, oncancel: null };
    flights.push({ keyframes, options, anim });
    return anim;
  };
  return { d, r, flights, places, placeAll };
}

test("the pen flies from Ada's badge to Sam's circle in PEN_FLIGHT_MS; Sam's own badge waits under it until it lands", () => {
  assert.equal(PEN_FLIGHT_MS, 200);
  const { r, flights, placeAll } = flightRig();
  r.render(row("a"));
  placeAll();
  r.render(row("b"));
  assert.equal(flights.length, 1);
  const pen = r.element.querySelector(".live-pen-fly") as HTMLElement;
  assert.ok(pen, "the flying pen");
  assert.equal(pen.getAttribute("aria-hidden"), "true");
  // Badges overhang by 3 px: the 14 px badge's corner is 11 px in from the circle's lower right. Row left 100, top 0.
  assert.equal(pen.style.left, `${132 - 100 + 28 - 11}px`);
  assert.equal(pen.style.top, `${10 - 2 + 28 - 11}px`);
  assert.equal(flights[0].options.duration, PEN_FLIGHT_MS);
  assert.equal(flights[0].keyframes[0].transform, "translate(-22px, -6px) scale(1)", "from Ada's badge, 22 px left and 6 px up");
  assert.equal(flights[0].keyframes.at(-1)!.transform, "translate(0, 0) scale(1)");
  assert.equal(flights[0].keyframes[1].offset, 0.5);
  assert.equal(flights[0].keyframes[1].transform, "translate(-11px, -11px) scale(1.3)", "half way, lifted 8 px and a little bigger");
  assert.equal(flights[0].options.easing, "cubic-bezier(0.2, 0.8, 0.2, 1)");
  const sam = r.element.querySelector('[data-person="b"]') as HTMLElement;
  assert.ok(sam.classList.contains("live-pen-landing"));
  assert.ok(sam.classList.contains("live-has-pen"));
  assert.equal(pen.style.getPropertyValue("--live-colour"), sam.style.getPropertyValue("--live-colour"), "in Sam's colour");
  flights[0].anim.onfinish!();
  assert.equal(r.element.querySelector(".live-pen-fly"), null, "landed: gone");
  assert.ok(!sam.classList.contains("live-pen-landing"));
});

test("a second hand-over mid-flight ends the first at once; a cancelled flight cleans up too", () => {
  const { r, flights, placeAll } = flightRig();
  r.render(row("a"));
  placeAll();
  r.render(row("b"));
  placeAll();
  r.render(row("a"));
  assert.equal(flights.length, 2);
  assert.equal(r.element.querySelectorAll(".live-pen-fly").length, 1, "one pen in the air");
  assert.ok(!(r.element.querySelector('[data-person="b"]') as HTMLElement).classList.contains("live-pen-landing"));
  flights[1].anim.oncancel!();
  assert.equal(r.element.querySelectorAll(".live-pen-fly").length, 0);
  assert.ok(!(r.element.querySelector('[data-person="a"]') as HTMLElement).classList.contains("live-pen-landing"));
  // The first flight's late finish after the second took over changes nothing.
  flights[0].anim.onfinish!();
  assert.equal(r.element.querySelectorAll(".live-pen-fly").length, 0);
});

test("no flight: reduced motion, a circle not on screen, the pen let go or picked up from nobody, the same holder, outside a session", () => {
  const still = flightRig({ reduced: true });
  still.r.render(row("a"));
  still.placeAll();
  still.r.render(row("b"));
  assert.equal(still.flights.length, 0);
  assert.equal(still.r.element.querySelector(".live-pen-fly"), null);
  assert.ok(!(still.r.element.querySelector('[data-person="b"]') as HTMLElement).classList.contains("live-pen-landing"), "the badge just shows");

  const off = flightRig();
  off.r.render(row("a"));
  off.places.a = rect(0, 0, 0); // Ada's circle not laid out (row hidden)
  off.placeAll();
  off.r.render(row("b"));
  assert.equal(off.flights.length, 0);
  const offTo = flightRig();
  offTo.r.render(row("a"));
  offTo.places.b = rect(0, 0, 0); // Sam's circle not laid out
  offTo.placeAll();
  offTo.r.render(row("b"));
  assert.equal(offTo.flights.length, 0);
  assert.equal(offTo.r.element.querySelector(".live-pen-fly"), null);

  const f = flightRig();
  f.r.render(row("a"));
  f.placeAll();
  f.r.render(row("a"));
  assert.equal(f.flights.length, 0, "same holder");
  f.r.render(row(null));
  f.placeAll();
  f.r.render(row("b"));
  assert.equal(f.flights.length, 0, "from nobody: the badge just appears");
  f.placeAll();
  f.r.render(row("b", "off"));
  f.r.render(row("a"));
  f.placeAll();
  assert.equal(f.flights.length, 0, "a new session: nothing flies in");
});

test("no animate in this browser: the pen just shows on the new holder", () => {
  const { r, placeAll, d } = flightRig();
  ((d.defaultView as unknown as { HTMLElement: { prototype: Record<string, unknown> } }).HTMLElement.prototype as Record<string, unknown>).animate = undefined;
  r.render(row("a"));
  placeAll();
  r.render(row("b"));
  assert.equal(r.element.querySelector(".live-pen-fly"), null);
  assert.ok(!(r.element.querySelector('[data-person="b"]') as HTMLElement).classList.contains("live-pen-landing"));
});

test("a browser with no matchMedia still flies the pen; a document with no window draws the row without one", () => {
  const { r, flights, placeAll, d } = flightRig();
  (d.defaultView as unknown as { matchMedia?: unknown }).matchMedia = undefined;
  r.render(row("a"));
  placeAll();
  r.render(row("b"));
  assert.equal(flights.length, 1);
  const bare = win().document.implementation.createHTMLDocument("") as unknown as Document;
  assert.equal(bare.defaultView, null);
  const lone = livePeople(bare, { open() {}, reload() {} });
  lone.render(row("a"));
  lone.render(row("b"));
  assert.ok((lone.element.querySelector('[data-person="b"]') as HTMLElement).classList.contains("live-has-pen"));
});
