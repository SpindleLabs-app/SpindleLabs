// Typing goes where the person is looking (tool-typing.ts, beginner rework A7 and A10), in a real DOM (happy-dom), each
// case worked by hand. The whole app, mouse and taps: apps/fission/e2e/typing-reaches.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { firstPressSelects, TOOL_PANELS, toolTyping } from "../src/tool-typing.ts";

const { Window } = await import("happy-dom");

function setup(html: string) {
  const window = new Window({ width: 1280, height: 800 });
  const doc = window.document as unknown as Document;
  doc.body.innerHTML = `<div id="view"></div><div id="properties">${html}</div>`;
  const $ = <T extends HTMLElement = HTMLInputElement>(id: string) => doc.getElementById(id) as T;
  const stop = new AbortController();
  firstPressSelects($("properties"), stop.signal);
  const typing = toolTyping($("properties"), $("view"), stop.signal);
  const view = window as unknown as { Event: typeof Event; KeyboardEvent: typeof KeyboardEvent };
  const send = (id: string, type: string) => $(id).dispatchEvent(new view.Event(type, { bubbles: true }));
  return {
    doc, $, stop, typing, send,
    /** A press as a browser makes it: down, the focus, the cursor put in the text at `at`, then the click. */
    press(id: string, at = 0) {
      send(id, "pointerdown");
      $(id).focus();
      if ($(id).tagName === "INPUT" && $(id).type === "text") $(id).setSelectionRange(at, at);
      send(id, "click");
    },
    tab(from: string, to: string) {
      $(from).dispatchEvent(new view.KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
      $(to).focus();
    },
    picked: (id: string) => `${$(id).selectionStart}-${$(id).selectionEnd}`,
    focus: () => doc.activeElement?.id ?? "",
  };
}
const EXTRUDE = `<section id="extrude-panel"><input id="distance" type="text" inputmode="decimal" value="0"><button id="flip">Flip</button><button id="more" aria-expanded="false">More</button>
  <input id="tick" type="checkbox"><button id="extrude-ok">OK</button></section>`;

test("a number box: the first press selects it all, the second puts the cursor there, and leaving starts again", () => {
  const t = setup(`<input id="a" type="text" inputmode="decimal" value="107"><input id="b" type="text" inputmode="numeric" value="12">`);
  t.press("a", 2);
  assert.equal(t.picked("a"), "0-3");
  t.press("a", 2);
  assert.equal(t.picked("a"), "2-2");
  t.press("b", 1);
  assert.equal(t.picked("b"), "0-2");
  t.press("a", 1);
  assert.equal(t.picked("a"), "0-3", "come back to");
  t.stop.abort();
  t.press("b", 1);
  assert.equal(t.picked("b"), "1-1", "put away with the workspace");
});

test("a number box: digits dragged over stay picked, a box typed in keeps its cursor, a name is never selected whole", () => {
  const t = setup(`<input id="a" type="text" inputmode="decimal" value="107"><input id="name" type="text" value="Lid">`);
  t.send("a", "pointerdown");
  t.$("a").focus();
  t.$("a").setSelectionRange(1, 3);
  t.send("a", "click");
  assert.equal(t.picked("a"), "1-3");
  t.$("a").blur();
  t.$("a").focus(); // by Tab, or the tool's own focus
  t.$("a").value = "25";
  t.send("a", "input");
  t.press("a", 1);
  assert.equal(t.picked("a"), "1-1");
  t.press("name", 2);
  assert.equal(t.picked("name"), "2-2");
});

test("digits typed away from the box: the first replaces its number, the next follow it, each told to the panel", () => {
  const t = setup(EXTRUDE);
  const heard: string[] = [];
  t.$("distance").addEventListener("input", () => heard.push(t.$("distance").value));
  for (const k of "-5.2") assert.equal(t.typing.type(k), true);
  assert.deepEqual(heard, ["-", "-5", "-5.", "-5.2"]);
  assert.equal(t.focus(), "distance");
  // In the middle of what is there, as the cursor stands.
  t.$("distance").setSelectionRange(2, 2);
  t.typing.type("7");
  assert.equal(t.$("distance").value, "-57.2");
});

test("digits go to the box typed in last, never to a hidden, folded or switched-off one, and nowhere with no tool open", () => {
  const t = setup(`<section id="extrude-panel" hidden><input id="other" type="text" inputmode="decimal" value="1"></section>
    <section id="move-panel"><label hidden><input id="gone" type="text" inputmode="decimal" value="1"></label><input id="off" type="text" inputmode="decimal" value="1" disabled>
    <input id="x" type="text" inputmode="decimal" value="1"><input id="y" type="text" inputmode="decimal" value="1"><details><input id="pivot" type="text" inputmode="decimal" value="1"></details></section>`);
  t.typing.type("3");
  assert.equal(t.$("x").value, "3");
  t.$("y").focus();
  t.$("y").blur();
  t.typing.type("4");
  assert.equal(t.$("y").value, "4");
  t.$("pivot").focus();
  t.$("pivot").blur();
  t.typing.type("8");
  assert.equal(t.$("x").value, "8", "the folded one is passed over");
  for (const id of ["gone", "off", "other", "pivot"]) assert.equal(t.$(id).value, "1", id);
  t.$("move-panel").hidden = true;
  assert.equal(t.typing.type("5"), false);
  assert.equal(t.typing.panel(), null);
});

test("a control pressed gives the keys back; one reached with Tab, or that opens something, keeps them", () => {
  const t = setup(EXTRUDE);
  for (const id of ["flip", "tick"]) {
    t.press(id);
    assert.notEqual(t.focus(), id, `${id} pressed`);
  }
  // A list chosen from does too: checked in the browser, as happy-dom hands out a list as two different objects.
  t.press("more");
  assert.equal(t.focus(), "more", "what it opened needs the keys");
  t.tab("distance", "flip");
  t.send("flip", "click"); // Space or Enter
  assert.equal(t.focus(), "flip");
  t.send("view", "pointerdown");
  assert.notEqual(t.focus(), "flip", "a press on the view");
  t.$("distance").focus();
  t.send("view", "pointerdown");
  assert.equal(t.focus(), "distance", "the number box is left to the browser");
});

test("OK by name: pressed when it can be, for every tool's panel", () => {
  for (const id of TOOL_PANELS) {
    const t = setup(`<section id="${id}"><button id="${id.replace("-panel", "")}-ok">OK</button></section>`);
    const ok = t.$<HTMLButtonElement>(`${id.replace("-panel", "")}-ok`);
    let n = 0;
    ok.addEventListener("click", () => n++);
    t.typing.ok(id);
    ok.disabled = true;
    t.typing.ok(id);
    assert.equal(n, 1, id);
  }
});
