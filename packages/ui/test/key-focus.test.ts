// key-focus.ts: arrows in a menu and a row of choices, and where Tab goes once what had the keys is gone (private
// bug-reports #50). Hand-worked: with the list A, B, C the focus after each key is counted out in the test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { focusQuietly, startKeyFocus } from "../src/key-focus.ts";

function page(html: string) {
  const window = new Window();
  const doc = window.document as unknown as Document;
  doc.body.innerHTML = html;
  startKeyFocus(doc);
  const $ = (id: string) => doc.getElementById(id)!;
  /** A key pressed where the focus is; whether the page took it from the browser. */
  const key = (k: string, more: object = {}): boolean => {
    const e = new window.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...more }) as unknown as Event;
    (doc.activeElement ?? doc.body).dispatchEvent(e);
    return e.defaultPrevented;
  };
  return { window, doc, $, key, on: () => doc.activeElement?.id ?? "" };
}

test("the right-click menu: Down, Up, Home and End go round its entries, past a greyed one, and press none", () => {
  const p = page(`<dialog open role="menu"><button role="menuitem" id="a">A</button><button role="menuitem" id="b" disabled>B</button><button role="menuitem" id="c">C</button><button role="menuitem" id="d">D</button></dialog>`);
  let pressed = 0;
  p.doc.addEventListener("click", () => pressed++);
  p.$("a").focus();
  const went = ["ArrowDown", "ArrowDown", "ArrowDown", "ArrowUp", "Home", "End"].map((k) => (assert.equal(p.key(k), true), p.on()));
  assert.deepEqual(went, ["c", "d", "a", "d", "a", "d"]);
  assert.equal(pressed, 0);
});

test("a row of choices: Right and Left choose the next one as they go; other keys and other boxes are left alone", () => {
  const p = page(`<div role="radiogroup"><button role="radio" id="x">X</button><button role="radio" id="y">Y</button><input id="hex"></div><input id="box">`);
  const chosen: string[] = [];
  for (const id of ["x", "y"]) p.$(id).addEventListener("click", () => chosen.push(id));
  p.$("x").focus();
  p.key("ArrowRight");
  p.key("ArrowRight");
  p.key("ArrowUp");
  assert.deepEqual(chosen, ["y", "x", "y"]);
  assert.equal(p.key("ArrowRight", { ctrlKey: true }), false);
  p.$("hex").focus();
  assert.equal(p.key("ArrowLeft"), false, "the caret's own key in a text box");
  p.$("box").focus();
  assert.equal(p.key("Home"), false);
  assert.deepEqual(chosen, ["y", "x", "y"]);
});

const TOOLS = `<button id="top">Top</button><button id="move">Move</button><div id="panel"><input id="size"><button id="ok">OK</button></div>`;

test("Tab after a tool's panel closes goes back to the tool's button, whether the panel is hidden or taken out", () => {
  for (const close of ["hide", "remove"]) {
    const p = page(TOOLS);
    p.$("move").focus();
    p.$("size").focus();
    p.$("ok").focus();
    if (close === "hide") {
      p.$("panel").hidden = true;
      p.doc.body.focus();
      (p.doc.activeElement as HTMLElement | null)?.blur();
    } else p.$("panel").remove();
    assert.equal(p.key("Tab"), true, close);
    assert.equal(p.on(), "move", close);
    assert.equal(p.key("Tab"), false, "the next Tab is the browser's again");
  }
});

test("Tab finds the button again by its name when Undo has put the panels there afresh", () => {
  const p = page(`<main id="w">${TOOLS}</main>`);
  p.$("move").focus();
  p.$("ok").focus();
  p.$("w").innerHTML = `<button id="top">Top</button><button id="move">Move</button>`;
  p.key("Tab");
  assert.equal(p.on(), "move");
});

test("Tab is the browser's while what had the keys is still there, after a press of the mouse, going back, and in a dialog", () => {
  const p = page(TOOLS);
  p.$("move").focus();
  p.$("move").blur();
  assert.equal(p.key("Tab"), false, "left on purpose");
  p.$("ok").focus();
  p.$("panel").remove();
  assert.equal(p.key("Tab", { shiftKey: true }), false);
  const dialog = p.doc.createElement("dialog");
  dialog.setAttribute("open", "");
  p.doc.body.append(dialog);
  assert.equal(p.key("Tab"), false);
  dialog.remove();
  p.doc.body.dispatchEvent(new p.window.Event("pointerdown", { bubbles: true }) as unknown as Event);
  assert.equal(p.key("Tab"), false);
});

test("Tab goes first into a list just offered, once", () => {
  const p = page(`<button id="create">Create sketch</button><button id="other">Other</button>`);
  p.$("create").focus();
  const list = p.doc.createElement("div");
  list.dataset.tabFirst = "";
  list.innerHTML = `<button id="xy">XY</button><button id="xz">XZ</button>`;
  p.doc.body.append(list);
  assert.equal(p.key("Tab"), true);
  assert.equal(p.on(), "xy");
  p.$("other").focus();
  assert.equal(p.key("Tab"), false);
});

test("opened by a press, a pop-up's first button wears no ring until a key is pressed in it; opened from the keys it always does", () => {
  const p = page(`<button id="opener">Open</button><section id="box"><button id="ok">OK</button></section>`);
  const box = p.$("box");
  const opener = (keys: boolean) => {
    const b = p.$("opener");
    b.focus();
    b.matches = ((s: string) => s === ":focus-visible" && keys) as typeof b.matches; // happy-dom doesn't tell a mouse from keys
    return b;
  };
  focusQuietly(box, p.$("ok"), opener(false));
  assert.equal(p.on(), "ok");
  assert.equal(box.dataset.quiet, "");
  p.key("Tab");
  assert.equal(box.dataset.quiet, undefined, "the keys are in use: the ring is back");
  focusQuietly(box, p.$("ok"), p.doc.body);
  assert.equal(box.dataset.quiet, "", "opened by itself");
  focusQuietly(box, p.$("ok"), opener(true));
  assert.equal(box.dataset.quiet, undefined, "opened from the keyboard, straight after a mouse did");
});
