// The live people row (live-people.ts, LV1e) in a real DOM (happy-dom): hidden unless a session is on or joining;
// one circle per person with initials and colour, the pen holder's badge, the dot's state, at most four circles and a
// "+N" (the pen holder always among them), circles kept by person so a newcomer alone animates in, Reload only when
// watching; the words for a screen reader; and the 32 colours each carrying white initials at 4.8 : 1 or better.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CATCH_UP_SHOWN_MS, colourOf, DOT_SHORT, DOT_WORDS, JOINING_WORDS, LIVE_COLOURS, livePeople, PEOPLE_SHOWN, personLabel, rowLabel, type LivePeopleView, type LivePersonView } from "../src/live-people.ts";

const { Window } = await import("happy-dom");
const doc = () => new Window().document as unknown as Document;
const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const person = (n: number, o: Partial<LivePersonView> = {}): LivePersonView => ({ id: id(n), name: `P${n}`, initials: `P${n}`, colour: n, me: false, owner: false, pen: false, ...o });
const view = (people: LivePersonView[], o: Partial<LivePeopleView> = {}): LivePeopleView => ({ phase: "on", people, dot: "live", ...o });

function rig() {
  const d = doc();
  const pressed: string[] = [];
  const row = livePeople(d, { open: () => pressed.push("open"), reload: () => pressed.push("reload") });
  d.body.append(row.element);
  const faces = () => [...row.element.querySelectorAll(".live-faces > .live-avatar")] as HTMLElement[];
  return { d, row, pressed, faces };
}

/** WCAG relative luminance and contrast, worked from the sRGB formula. */
function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const onWhite = (hex: string) => 1.05 / (luminance(hex) + 0.05);

test("32 colours, all different, each with white initials at 4.8 : 1 or better", () => {
  assert.equal(LIVE_COLOURS.length, 32);
  assert.equal(new Set(LIVE_COLOURS).size, 32);
  for (const c of LIVE_COLOURS) {
    assert.match(c, /^#[0-9a-f]{6}$/);
    assert.ok(onWhite(c) >= 4.8, `${c}: ${onWhite(c).toFixed(2)}`);
  }
  // By hand, the first: #d72f2f = (215, 47, 47). 215/255 = 0.8431 -> ((0.8431+0.055)/1.055)^2.4 = 0.6795;
  // 47/255 = 0.1843 -> 0.0284. L = 0.2126*0.6795 + 0.7152*0.0284 + 0.0722*0.0284 = 0.1445 + 0.0203 + 0.0021 = 0.1668.
  // White 1.05 / (0.1668 + 0.05) = 4.84.
  assert.ok(Math.abs(onWhite("#d72f2f") - 4.84) < 0.01);
});

test("neighbouring colours are far apart in hue (the first eight people never look alike)", () => {
  const hue = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return (h * 60 + 360) % 360;
  };
  for (let i = 0; i < 8; i++)
    for (let j = i + 1; j < 8; j++) {
      const a = Math.abs(hue(LIVE_COLOURS[i]) - hue(LIVE_COLOURS[j]));
      assert.ok(Math.min(a, 360 - a) >= 20, `${i} and ${j}: ${Math.min(a, 360 - a).toFixed(0)} degrees`);
    }
});

test("colourOf: in range as given, anything else the first", () => {
  assert.equal(colourOf(0), LIVE_COLOURS[0]);
  assert.equal(colourOf(31), LIVE_COLOURS[31]);
  assert.equal(colourOf(32), LIVE_COLOURS[0]);
  assert.equal(colourOf(-1), LIVE_COLOURS[0]);
  assert.equal(colourOf(1.5), LIVE_COLOURS[0]);
});

test("labels, by hand", () => {
  assert.equal(personLabel(person(1)), "P1");
  assert.equal(personLabel(person(1, { me: true, owner: true, pen: true })), "P1 (you, started it, has the pen)");
  assert.equal(personLabel(person(1, { pen: true })), "P1 (has the pen)");
  assert.equal(rowLabel(view([person(1, { me: true, pen: true })])), "Just you designing live. Live You have the pen. Open the live session.");
  assert.equal(rowLabel(view([person(1, { me: true }), person(2, { name: "Sam", pen: true })], { dot: "catching-up" })), "2 people designing live. Catching up… Sam has the pen. Open the live session.");
  assert.equal(rowLabel(view([person(1), person(2)])), "2 people designing live. Live Open the live session.");
  assert.equal(rowLabel(view([], { phase: "joining" })), JOINING_WORDS);
  assert.equal(rowLabel(view([], { phase: "starting" })), JOINING_WORDS);
});

test("hidden while off or starting; shown joining (no circles) and on", () => {
  const r = rig();
  assert.equal(r.row.element.hidden, true, "nothing at first");
  r.row.render(view([person(1)], { phase: "off" }));
  assert.equal(r.row.element.hidden, true);
  r.row.render(view([person(1)], { phase: "starting" }));
  assert.equal(r.row.element.hidden, true, "the panel says starting");
  r.row.render(view([person(1)], { phase: "joining" }));
  assert.equal(r.row.element.hidden, false);
  assert.equal(r.faces().length, 0);
  assert.equal((r.row.element.querySelector(".live-joining") as HTMLElement).hidden, false);
  assert.equal(r.row.element.dataset.dot, "connecting");
  r.row.render(view([person(1, { me: true })]));
  assert.equal(r.row.element.hidden, false);
  assert.equal((r.row.element.querySelector(".live-joining") as HTMLElement).hidden, true);
  assert.equal(r.faces().length, 1);
});

test("a circle per person: initials, colour, pen badge, me ring, tooltip; the dot's state", () => {
  const r = rig();
  r.row.render(view([person(1, { me: true, owner: true, initials: "AL", name: "Ada" }), person(2, { initials: "S", name: "Sam", pen: true })], { dot: "catching-up" }));
  const [a, s] = r.faces();
  assert.equal(a.textContent, "AL");
  assert.equal(a.style.getPropertyValue("--live-colour"), LIVE_COLOURS[1]);
  assert.equal(a.title, "Ada (you, started it)");
  assert.ok(a.classList.contains("live-me"));
  assert.ok(!a.classList.contains("live-has-pen"));
  assert.ok(s.classList.contains("live-has-pen"));
  assert.ok(!s.classList.contains("live-me"));
  assert.equal(r.row.element.dataset.dot, "catching-up");
  assert.equal(r.row.element.querySelector("#live-people-open")!.getAttribute("aria-label"), `2 people designing live. ${DOT_WORDS["catching-up"]} Sam has the pen. Open the live session.`);
});

test("circles are kept by person: only a newcomer is new; someone leaving is taken out; order follows the view", () => {
  const r = rig();
  r.row.render(view([person(1), person(2)]));
  const [one, two] = r.faces();
  assert.ok(one.classList.contains("live-arrive"));
  r.row.render(view([person(1), person(2, { pen: true }), person(3)]));
  const after = r.faces();
  assert.equal(after[0], one);
  assert.equal(after[1], two, "the same element: no animation again when the pen moves");
  assert.ok(after[2].classList.contains("live-arrive"));
  r.row.render(view([person(1), person(3)]));
  assert.deepEqual(r.faces().map((f) => f.dataset.person), [id(1), id(3)]);
  assert.ok(!two.isConnected);
  r.row.render(view([person(3), person(1)]));
  assert.deepEqual(r.faces().map((f) => f.dataset.person), [id(3), id(1)]);
});

test(`at most ${PEOPLE_SHOWN} circles and a +N; the pen holder is always shown`, () => {
  const r = rig();
  r.row.render(view([1, 2, 3, 4].map((n) => person(n))));
  assert.equal(r.faces().length, 4);
  assert.equal(r.row.element.querySelector(".live-more"), null);
  r.row.render(view([1, 2, 3, 4, 5, 6].map((n) => person(n))));
  assert.deepEqual(r.faces().map((f) => f.textContent), ["P1", "P2", "P3", "P4", "+2"]);
  r.row.render(view([1, 2, 3, 4, 5, 6].map((n) => person(n, { pen: n === 6 }))));
  assert.deepEqual(r.faces().map((f) => f.textContent), ["P1", "P2", "P3", "P6", "+2"], "the holder takes the last place");
  r.row.render(view([1, 2, 3].map((n) => person(n))));
  assert.deepEqual(r.faces().map((f) => f.textContent), ["P1", "P2", "P3"], "the +N goes");
  r.row.render(view([], { phase: "off" }));
  assert.equal(r.faces().length, 0);
});

test("press opens the panel; Reload shows only when watching, and reloads", () => {
  const r = rig();
  r.row.render(view([person(1)]));
  const reload = r.row.element.querySelector("#live-reload") as HTMLButtonElement;
  assert.equal(reload.hidden, true);
  (r.row.element.querySelector("#live-people-open") as HTMLElement).click();
  r.row.render(view([person(1)], { dot: "watch-only" }));
  assert.equal(reload.hidden, false);
  reload.click();
  assert.deepEqual(r.pressed, ["open", "reload"]);
  r.row.render(view([person(1)], { phase: "joining", dot: "watch-only" }));
  assert.equal(reload.hidden, true, "not while joining");
});

/** A row with a hand-run timer: each wait is kept with its length and whether it was cancelled. */
function timedRig() {
  const d = doc();
  const waits: { ms: number; run: () => void; cancelled: boolean }[] = [];
  const row = livePeople(d, {
    open: () => {},
    reload: () => {},
    later: (ms, run) => {
      const w = { ms, run, cancelled: false };
      waits.push(w);
      return () => void (w.cancelled = true);
    },
  });
  d.body.append(row.element);
  const fire = () => waits.filter((w) => !w.cancelled).forEach((w) => ((w.cancelled = true), w.run()));
  const words = row.element.querySelector("#live-dot-words") as HTMLElement;
  const open = row.element.querySelector("#live-people-open") as HTMLElement;
  return { row, waits, fire, words, open, dot: () => row.element.dataset.dot };
}
const two = [person(1, { me: true }), person(2, { pen: true, name: "Sam" })];

test("LV2d: the wait before amber is 600 ms, and amber says Catching up… in short words", () => {
  assert.equal(CATCH_UP_SHOWN_MS, 600);
  assert.equal(DOT_SHORT["catching-up"], "Catching up…");
  assert.equal(DOT_SHORT.connecting, "Connecting…");
  assert.equal(DOT_SHORT.live, undefined, "green says nothing: the circles are enough");
  assert.equal(DOT_SHORT["watch-only"], undefined, "watch-only has its Reload button instead");
  // Phone width (375 px): the words beside the dot stay short, at most 12 characters.
  for (const w of Object.values(DOT_SHORT)) assert.ok(w!.length <= 12, w);
});

test("LV2d: the words beside the dot are styled as such, and with the real timer amber comes after 600 ms, not before", async () => {
  const d = doc();
  const row = livePeople(d, { open: () => {}, reload: () => {} });
  d.body.append(row.element);
  const words = row.element.querySelector("#live-dot-words") as HTMLElement;
  assert.equal(words.className, "live-dot-words");
  row.render(view(two));
  row.render(view(two, { dot: "catching-up" }));
  await new Promise((r) => setTimeout(r, 450)); // 0.75 of the wait: still green
  assert.equal(row.element.dataset.dot, "live");
  await new Promise((r) => setTimeout(r, 250)); // 700 ms in, past 600: amber
  assert.equal(row.element.dataset.dot, "catching-up");
  assert.equal(words.textContent, "Catching up…");
  // Caught up; a short catch-up that ends in time cancels its real timer: a second catch-up 300 ms later still waits
  // its own full 600 ms (an uncancelled first timer would turn the dot amber at 600 ms, only 300 ms into the second).
  row.render(view(two));
  row.render(view(two, { dot: "catching-up" }));
  row.render(view(two));
  await new Promise((r) => setTimeout(r, 300));
  row.render(view(two, { dot: "catching-up" }));
  await new Promise((r) => setTimeout(r, 400)); // 700 ms after the first, 400 after the second
  assert.equal(row.element.dataset.dot, "live");
  await new Promise((r) => setTimeout(r, 300)); // 700 after the second
  assert.equal(row.element.dataset.dot, "catching-up");
});

test("LV2d: a short catch-up after green keeps the dot green: no amber flicker on each change", () => {
  const r = timedRig();
  r.row.render(view(two));
  assert.equal(r.dot(), "live");
  assert.equal(r.words.hidden, true);
  r.row.render(view(two, { dot: "catching-up" }));
  assert.equal(r.dot(), "live", "still green while the catch-up is young");
  assert.equal(r.words.hidden, true);
  assert.match(r.open.getAttribute("aria-label")!, / Live /, "the label says what the dot shows");
  assert.deepEqual(r.waits.map((w) => [w.ms, w.cancelled]), [[600, false]]);
  r.row.render(view(two, { dot: "catching-up" }));
  assert.equal(r.waits.length, 1, "one wait however many renders");
  r.row.render(view(two));
  assert.equal(r.dot(), "live");
  assert.equal(r.waits[0].cancelled, true, "caught up in time: the wait is cancelled");
  r.fire();
  assert.equal(r.dot(), "live");
});

test("LV2d: a catch-up lasting 600 ms turns the dot amber, with its words, label and tooltip", () => {
  const r = timedRig();
  r.row.render(view(two));
  r.row.render(view(two, { dot: "catching-up" }));
  r.fire();
  assert.equal(r.dot(), "catching-up");
  assert.equal(r.words.hidden, false);
  assert.equal(r.words.textContent, "Catching up…");
  const said = `2 people designing live. ${DOT_WORDS["catching-up"]} Sam has the pen. Open the live session.`;
  assert.equal(r.open.getAttribute("aria-label"), said);
  assert.equal(r.open.title, said, "the tooltip says it for a mouse");
  // Amber stays amber on the next render (no new wait), and goes green at once when caught up.
  r.row.render(view(two, { dot: "catching-up" }));
  assert.equal(r.dot(), "catching-up");
  assert.equal(r.waits.length, 1);
  r.row.render(view(two));
  assert.equal(r.dot(), "live");
  assert.equal(r.words.hidden, true);
  assert.equal(r.words.textContent, "");
  // A new catch-up waits again.
  r.row.render(view(two, { dot: "catching-up" }));
  assert.equal(r.dot(), "live");
  assert.equal(r.waits.length, 2);
});

test("LV2d: the wait ending after the session left or went another way shows no amber", () => {
  const r = timedRig();
  r.row.render(view(two));
  r.row.render(view(two, { dot: "catching-up" }));
  const wait = r.waits[0];
  r.row.render(view(two, { dot: "watch-only" }));
  assert.equal(wait.cancelled, true);
  assert.equal(r.dot(), "watch-only");
  assert.equal(r.words.hidden, true, "watch-only has Reload, no words");
  wait.run(); // even if a timer fired anyway
  assert.equal(r.dot(), "watch-only");
  const s = timedRig();
  s.row.render(view(two));
  s.row.render(view(two, { dot: "catching-up" }));
  const w2 = s.waits[0];
  s.row.render(view([], { phase: "off", dot: "catching-up" }));
  assert.equal(w2.cancelled, true, "the session went: the wait goes (whatever the last dot said)");
  w2.run();
  assert.equal(s.row.element.hidden, true, "nothing comes back after the session ended");
  assert.equal(s.dot(), "connecting");
});

test("LV2d: no green first: joining straight into a catch-up, or connecting, says so at once", () => {
  const r = timedRig();
  r.row.render(view([], { phase: "joining" }));
  assert.equal(r.words.hidden, true, "Joining… says it while joining");
  r.row.render(view(two, { dot: "catching-up" }));
  assert.equal(r.dot(), "catching-up");
  assert.equal(r.words.textContent, "Catching up…");
  assert.equal(r.waits.length, 0);
  r.row.render(view(two, { dot: "connecting" }));
  assert.equal(r.dot(), "connecting");
  assert.equal(r.words.textContent, "Connecting…");
  r.row.render(view(two, { dot: "catching-up" }));
  assert.equal(r.dot(), "catching-up", "from connecting, amber stays amber");
  assert.equal(r.waits.length, 0);
  r.row.render(view(two, { dot: "watch-only" }));
  r.row.render(view(two, { dot: "catching-up" }));
  assert.equal(r.dot(), "catching-up", "from watch-only, no wait either");
  assert.equal(r.waits.length, 0);
});
