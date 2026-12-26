// typed-carry.ts: a box typed in and not yet entered keeps its text across a redraw (merge review C4).
import { test } from "node:test";
import assert from "node:assert/strict";
import { boxKey, carryTyped, typedIn, watchTyping } from "../src/typed-carry.ts";

const { Window } = await import("happy-dom");

/** A panel drawn from `stored`: two angle boxes, a tick box, and two boxes sharing one name and label. */
function setUp() {
  const win = new Window();
  const doc = win.document as unknown as Document;
  const panel = doc.createElement("section");
  doc.body.append(panel);
  const stored: Record<string, string> = { around: "30", up: "45", twin: "1" };
  const draw = () => {
    panel.replaceChildren();
    for (const name of ["around", "up"]) {
      const i = doc.createElement("input");
      i.type = "number";
      i.name = name;
      i.value = stored[name]!;
      i.setAttribute("aria-label", `Load 1: ${name}`);
      i.addEventListener("change", () => {
        stored[name] = i.value;
        redraw(); // as the page: entering a box stores it and draws the panel again
      });
      panel.append(i);
    }
    const tick = doc.createElement("input");
    tick.type = "checkbox";
    tick.name = "tick";
    panel.append(tick);
    for (let k = 0; k < 2; k++) {
      const t = doc.createElement("input");
      t.name = "twin";
      t.value = stored.twin!;
      panel.append(t);
    }
  };
  const redraw = () => {
    const typed = typedIn(panel);
    draw();
    carryTyped(panel, typed);
  };
  draw();
  const off = watchTyping(panel);
  const Event = win.Event as unknown as typeof globalThis.Event;
  const type = (box: HTMLInputElement, value: string) => {
    box.value = value;
    box.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const enter = (box: HTMLInputElement) => box.dispatchEvent(new Event("change", { bubbles: true }));
  const box = (name: string, k = 0) => panel.querySelectorAll<HTMLInputElement>(`input[name=${name}]`)[k]!;
  return { panel, stored, redraw, type, enter, box, off };
}

test("hand-worked: '-45' typed in the up box survives a redraw, Enter stores it, and then the stored value shows", () => {
  const t = setUp();
  t.type(t.box("up"), "-45");
  t.box("up").focus();
  t.redraw();
  // A new box (the old one was thrown away), showing what was typed, still with the focus.
  assert.equal(t.box("up").value, "-45");
  assert.equal(t.panel.ownerDocument.activeElement, t.box("up"));
  assert.equal(t.stored.up, "45", "nothing stored until Enter");
  t.enter(t.box("up"));
  assert.equal(t.stored.up, "-45");
  // Entered: a later redraw shows the stored value, never the typed text over it.
  t.stored.up = "10"; // as if undone
  t.redraw();
  assert.equal(t.box("up").value, "10");
});

test("only boxes typed in are carried: the other box shows what is stored", () => {
  const t = setUp();
  t.type(t.box("around"), "12");
  t.stored.up = "50";
  t.redraw();
  assert.equal(t.box("around").value, "12");
  assert.equal(t.box("up").value, "50");
});

test("hand-worked: the cursor put in a box with nothing typed yet stays through a redraw, its text still selected", () => {
  const t = setUp();
  const up = t.box("up");
  up.type = "text"; // a number box says nothing about its caret
  up.focus();
  up.setSelectionRange(0, 2); // all of "45", as a tap in a name box to type over it
  const seen = typedIn(t.panel);
  assert.deepEqual([...seen], [[boxKey(up), { value: null, focused: true, start: 0, end: 2 }]]);
  t.stored.up = "50"; // the redraw brings a new stored value: nothing was typed, so it shows
  t.redraw();
  assert.notEqual(t.box("up"), up, "a new box");
  assert.equal(t.panel.ownerDocument.activeElement, t.box("up"));
  assert.equal(t.box("up").value, "50");
  assert.equal(typedIn(t.panel).get(boxKey(t.box("up")))!.value, null, "still not marked typed");
});

test("a box just entered gives the cursor up, as before; typed in again, it is carried again", () => {
  const t = setUp();
  t.box("up").focus();
  t.type(t.box("up"), "7");
  t.enter(t.box("up")); // stores and draws from inside the change
  assert.equal(t.stored.up, "7");
  assert.notEqual(t.panel.ownerDocument.activeElement, t.box("up"));
  // A change that draws nothing (a refused one) leaves the box there: typing on in it is carried.
  const around = t.box("around");
  around.focus();
  around.addEventListener("change", (e) => e.stopImmediatePropagation(), { capture: true });
  t.enter(around);
  assert.equal(typedIn(t.panel).size, 0);
  t.type(around, "31");
  t.redraw();
  assert.equal(t.box("around").value, "31");
  assert.equal(t.panel.ownerDocument.activeElement, t.box("around"));
});

test("a key two boxes share is carried by neither, and the watch can be taken off", () => {
  const t = setUp();
  assert.equal(boxKey(t.box("twin", 0)), boxKey(t.box("twin", 1)));
  t.type(t.box("twin", 1), "7");
  t.redraw();
  assert.deepEqual([t.box("twin", 0).value, t.box("twin", 1).value], ["1", "1"]);
  t.off();
  t.type(t.box("up"), "-5");
  t.redraw();
  assert.equal(t.box("up").value, "45", "no longer watched: typing isn't marked");
});

test("the carry can fail: without it the redraw throws the typed angle away", () => {
  const t = setUp();
  t.type(t.box("up"), "-45");
  t.panel.replaceChildren(); // a redraw that skips typedIn/carryTyped
  const doc = t.panel.ownerDocument;
  const i = doc.createElement("input");
  i.name = "up";
  i.value = t.stored.up!;
  t.panel.append(i);
  assert.equal(t.box("up").value, "45");
});

test("a list or a button the keyboard is on keeps the focus across a redraw; a button just pressed, or one of a different number, doesn't (bug-reports #67, T1-2)", () => {
  const win = new Window();
  const doc = win.document as unknown as Document;
  const panel = doc.createElement("section");
  doc.body.append(panel);
  let loads = 2;
  const draw = () => {
    panel.replaceChildren();
    for (let i = 1; i <= loads; i++) {
      const unit = doc.createElement("select");
      unit.name = "unit";
      unit.setAttribute("aria-label", `Load ${i} unit`);
      const pick = doc.createElement("button");
      pick.dataset.testlab = "pick-load";
      pick.textContent = "Pick faces to push";
      panel.append(unit, pick);
    }
  };
  const redraw = () => {
    const kept = typedIn(panel);
    draw();
    carryTyped(panel, kept);
  };
  draw();
  const off = watchTyping(panel);
  const second = (sel: string) => panel.querySelectorAll<HTMLElement>(sel)[1]!;
  second("select").focus();
  redraw();
  assert.ok(doc.activeElement === second("select"), "Load 2's unit, by its name");
  second("button").focus();
  redraw();
  assert.ok(doc.activeElement === second("button"), "the second of two buttons alike");
  second("button").focus();
  loads = 3;
  redraw();
  assert.notEqual(doc.activeElement?.tagName, "BUTTON", "one load more: which button it was can't be told");
  second("button").focus();
  second("button").click(); // pressed: a held Enter must not press the new one again
  redraw();
  assert.notEqual(doc.activeElement?.tagName, "BUTTON");
  off();
});
