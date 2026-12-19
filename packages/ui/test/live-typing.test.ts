// Live while typing (live-typing.ts): a pause in typing hands the box's text on; Enter or leaving drops a pause still
// waiting. Hand-worked timings, then seeded random keystroke sequences against a plain model of the same rule.
import { test } from "node:test";
import assert from "node:assert/strict";
import { liveTyping, TYPING_PAUSE_MS, type TypingTimers } from "../src/live-typing.ts";

const { Window } = await import("happy-dom");

/** A clock the test moves: timers run, in order, when it passes their time. */
function clock() {
  let t = 0;
  let next = 1;
  const due = new Map<number, { at: number; run: () => void }>();
  const timers: TypingTimers = {
    set(run, ms) {
      const id = next++;
      due.set(id, { at: t + ms, run });
      return id;
    },
    clear(h) {
      due.delete(h as number);
    },
  };
  const to = (until: number) => {
    for (;;) {
      const first = [...due.entries()].filter(([, d]) => d.at <= until).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!first) break;
      due.delete(first[0]);
      t = first[1].at;
      first[1].run();
    }
    t = until;
  };
  return { timers, to, now: () => t, waiting: () => due.size };
}

function box() {
  const window = new Window({ url: "https://example.org/" });
  const doc = window.document as unknown as Document;
  const input = doc.createElement("input");
  input.type = "number";
  doc.body.append(input);
  const type = (text: string) => {
    input.value = text;
    input.dispatchEvent(new window.Event("input") as unknown as Event);
  };
  const fire = (name: "change" | "blur") => input.dispatchEvent(new window.Event(name) as unknown as Event);
  return { input, type, fire };
}

test("hand-worked: 2, 25, 250 typed 40 ms apart is one look at 250, 120 ms after the last key", () => {
  const c = clock();
  const b = box();
  const seen: [number, string][] = [];
  liveTyping(b.input, { typed: (x) => seen.push([c.now(), x]), timers: c.timers });
  b.type("2");
  c.to(40);
  b.type("25");
  c.to(80);
  b.type("250");
  c.to(199);
  assert.deepEqual(seen, [], "199 ms: 119 ms after the last key, still typing");
  c.to(200);
  assert.deepEqual(seen, [[200, "250"]], "80 + 120 = 200 ms");
  c.to(1000);
  assert.equal(seen.length, 1, "nothing more without a key");
});

test("hand-worked: keys 150 ms apart are each shown (the pause is 120 ms)", () => {
  const c = clock();
  const b = box();
  const seen: string[] = [];
  liveTyping(b.input, { typed: (x) => seen.push(x), timers: c.timers });
  b.type("4");
  c.to(150);
  b.type("45");
  c.to(300);
  assert.deepEqual(seen, ["4", "45"]);
});

test("Enter (change) or leaving (blur) before the pause drops it, and says left once per event", () => {
  for (const how of ["change", "blur"] as const) {
    const c = clock();
    const b = box();
    const seen: string[] = [];
    let left = 0;
    liveTyping(b.input, { typed: (x) => seen.push(x), left: () => left++, timers: c.timers });
    b.type("7");
    c.to(50);
    b.fire(how);
    c.to(1000);
    assert.deepEqual(seen, [], `${how}: the page's own handler has the last word`);
    assert.equal(left, 1);
    assert.equal(c.waiting(), 0);
  }
});

test("stop drops a waiting pause and hears nothing after", () => {
  const c = clock();
  const b = box();
  const seen: string[] = [];
  const stop = liveTyping(b.input, { typed: (x) => seen.push(x), timers: c.timers });
  b.type("1");
  stop();
  b.type("12");
  c.to(1000);
  assert.deepEqual(seen, []);
  assert.equal(c.waiting(), 0);
});

test("a box taken off the page before its pause comes due types for nothing (its panel was drawn anew)", () => {
  const c = clock();
  const b = box();
  const seen: string[] = [];
  liveTyping(b.input, { typed: (x) => seen.push(x), timers: c.timers });
  b.type("9");
  b.input.remove();
  c.to(1000);
  assert.deepEqual(seen, []);
});

test("a box in a panel not on the page (a sheet built before it is shown) still types; its row drawn away does not", () => {
  const window = new Window({ url: "https://example.org/" });
  const doc = window.document as unknown as Document;
  const panel = doc.createElement("div");
  const row = doc.createElement("fieldset");
  const input = doc.createElement("input");
  row.append(input);
  panel.append(row);
  const c = clock();
  const seen: string[] = [];
  liveTyping(input, { typed: (x) => seen.push(x), timers: c.timers });
  const type = (v: string) => {
    input.value = v;
    input.dispatchEvent(new window.Event("input") as unknown as Event);
  };
  type("5");
  c.to(200);
  assert.deepEqual(seen, ["5"]);
  type("50");
  panel.replaceChildren(); // the panel drawn anew: the row and its box are gone from it
  c.to(400);
  assert.deepEqual(seen, ["5"]);
});

test("a pause below 0 ms or not a number is refused; 0 ms still waits for the clock", () => {
  const b = box();
  assert.throws(() => liveTyping(b.input, { typed: () => {}, pauseMs: -1 }), /0 ms or more/);
  assert.throws(() => liveTyping(b.input, { typed: () => {}, pauseMs: NaN }), /0 ms or more/);
  const c = clock();
  const seen: string[] = [];
  liveTyping(b.input, { typed: (x) => seen.push(x), pauseMs: 0, timers: c.timers });
  b.type("3");
  assert.deepEqual(seen, [], "not inside the keystroke");
  c.to(0);
  assert.deepEqual(seen, ["3"]);
});

test("the default pause is 120 ms", () => assert.equal(TYPING_PAUSE_MS, 120));

/** mulberry32: a small seeded generator, so a failure names its seed. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("seeded: random keys, waits, Enters and leaves match a plain model of the rule (300 seeds)", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const r = rng(seed);
    const c = clock();
    const b = box();
    const seen: [number, string][] = [];
    let left = 0;
    liveTyping(b.input, { typed: (x) => seen.push([c.now(), x]), left: () => left++, timers: c.timers });
    // The model: the last key's time and text, still waiting or not.
    const want: [number, string][] = [];
    let wantLeft = 0;
    let pending: { at: number; text: string } | null = null;
    let t = 0;
    let text = "";
    for (let i = 0; i < 40; i++) {
      const step = Math.floor(r() * 250);
      // Model: a pause that comes due by t + step is shown at its own time.
      if (pending && pending.at <= t + step) {
        want.push([pending.at, pending.text]);
        pending = null;
      }
      t += step;
      c.to(t);
      const what = r();
      if (what < 0.75) {
        text += String(Math.floor(r() * 10));
        b.type(text);
        pending = { at: t + TYPING_PAUSE_MS, text };
      } else {
        b.fire(what < 0.88 ? "change" : "blur");
        pending = null;
        wantLeft++;
        text = "";
      }
    }
    if (pending) want.push([pending.at, pending.text]);
    c.to(t + 10_000);
    assert.deepEqual(seen, want, `seed ${seed}`);
    assert.equal(left, wantLeft, `seed ${seed}`);
  }
});
