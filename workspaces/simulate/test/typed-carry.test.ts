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
