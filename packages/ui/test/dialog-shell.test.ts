import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { dialogButton, dialogButtonLook, dialogShell, type DialogShellParts } from "../src/dialog-shell.ts";
import { REPEAT_MS } from "../src/press-guard.ts";

const { Window } = await import("happy-dom");

function setup(parts: Partial<DialogShellParts> = {}) {
  const window = new Window();
  const document = window.document as unknown as Document;
  const shell = dialogShell(document, { id: "thing", title: "A thing", ...parts });
  const Key = (window as unknown as { KeyboardEvent: new (type: string, init: object) => KeyboardEvent }).KeyboardEvent;
  const Ev = (window as unknown as { Event: new (type: string, init: object) => Event }).Event;
  const heard: string[] = [];
  document.addEventListener("keydown", (e) => heard.push((e as KeyboardEvent).key));
  return {
    shell, document, heard,
    key: (key: string, on: Element = shell.body, held: object = {}) => {
      const e = new Key("keydown", { key, bubbles: true, cancelable: true, ...held });
      on.dispatchEvent(e);
      return e;
    },
    event: (type: string, on: Element) => {
      const e = new Ev(type, { bubbles: true, cancelable: true });
      on.dispatchEvent(e);
      return e;
    },
  };
}

test("the frame: head (title, then Close), body, foot, with the ids the feature gave", () => {
  const { shell, document } = setup({ className: "thing extra", size: "question" });
  assert.equal(document.getElementById("thing"), shell.dialog);
  assert.deepEqual([...shell.dialog.classList], ["dialog-shell", "thing", "extra"]);
  assert.equal(shell.dialog.dataset.size, "question");
  assert.deepEqual([...shell.dialog.children], [shell.head, shell.body, shell.foot]);
  assert.deepEqual([...shell.head.children].map((e) => [e.localName, e.id, e.textContent]), [["h2", "thing-title", "A thing"], ["button", "thing-close", "Close"]]);
  assert.equal(shell.dialog.getAttribute("aria-labelledby"), "thing-title");
  assert.equal(setup().shell.dialog.dataset.size, "page", "a page unless said otherwise");
});

test("Close, Escape and the browser's cancel each leave it once; showing it again when open is harmless", () => {
  const { shell, key, event, document } = setup();
  shell.show();
  shell.show();
  assert.equal(shell.open, true);
  assert.equal(document.activeElement, shell.close);
  shell.close.click();
  assert.equal(shell.open, false);
  shell.show();
  assert.equal(key("Escape").defaultPrevented, true);
  assert.equal(shell.open, false);
  shell.show();
  assert.equal(event("cancel", shell.dialog).defaultPrevented, true);
  assert.equal(shell.open, false);
});

test("its own way out is used by all three, and closing is then up to it", () => {
  let left = 0;
  const { shell, key, event } = setup({ leave: () => void left++ });
  shell.show();
  shell.close.click();
  key("Escape");
  event("cancel", shell.dialog);
  assert.equal(left, 3);
  assert.equal(shell.open, true);
  shell.finish();
  assert.equal(shell.open, false);
  assert.equal(left, 3, "finish says nothing to leave");
});

test("an Escape something inside has used, and a file box's own cancel, leave it open", () => {
  const { shell, key, event, document } = setup();
  const box = shell.body.appendChild(document.createElement("input"));
  shell.show(box);
  assert.equal(document.activeElement, box);
  box.addEventListener("keydown", (e) => e.preventDefault(), { once: true });
  key("Escape", box);
  assert.equal(shell.open, true);
  event("cancel", box);
  assert.equal(shell.open, true);
});

test("keys pressed in it never reach the page, but for the browser's own Save, Open and Bookmark", () => {
  const { shell, key, heard, document } = setup();
  shell.show();
  key("e");
  key("Escape");
  assert.deepEqual(heard, []);
  key("z", shell.body, { ctrlKey: true });
  assert.deepEqual(heard, []);
  // The app runs nothing for these over a dialog, and stops Ctrl+S opening the browser's Save page.
  key("s", shell.body, { ctrlKey: true });
  key("o", shell.body, { metaKey: true });
  assert.deepEqual(heard, ["s", "o"]);
  key("e", document.body);
  assert.deepEqual(heard, ["s", "o", "e"], "the page's own keys are heard (the check can fail)");
});

test("the arrows choose along a row of choices in it, as they do on the page", () => {
  const { shell, key, document } = setup();
  shell.body.innerHTML = '<div role="radiogroup"><button role="radio" id="a">A</button><button role="radio" id="b">B</button></div>';
  const a = document.getElementById("a")!;
  const b = document.getElementById("b")!;
  let chosen = 0;
  b.addEventListener("click", () => chosen++);
  shell.show(a);
  assert.equal(key("ArrowRight", a).defaultPrevented, true);
  assert.equal(document.activeElement, b);
  assert.equal(chosen, 1);
});

test("a press on the dimmed page leaves it, not one inside it", async () => {
  const { shell, document } = setup();
  shell.dialog.getBoundingClientRect = () => ({ left: 100, top: 100, right: 300, bottom: 200 }) as DOMRect;
  shell.show();
  await new Promise((r) => setTimeout(r, REPEAT_MS * 1.1));
  const Mouse = (document.defaultView as unknown as { MouseEvent: new (type: string, init: object) => Event }).MouseEvent;
  const press = (x: number, y: number) => {
    for (const type of ["pointerdown", "click"]) shell.dialog.dispatchEvent(new Mouse(type, { bubbles: true, clientX: x, clientY: y }));
  };
  press(150, 150);
  assert.equal(shell.open, true);
  press(50, 50);
  assert.equal(shell.open, false);
});

test("a button wears one look at a time", () => {
  const { document } = setup();
  const b = dialogButton(document, "Delete", "danger", "sure");
  assert.deepEqual([b.type, b.id, b.textContent, b.className], ["button", "sure", "Delete", "dialog-shell-button dialog-shell-danger"]);
  dialogButtonLook(b, "main");
  assert.equal(b.className, "dialog-shell-button dialog-shell-main");
  dialogButtonLook(b, "plain");
  assert.equal(b.className, "dialog-shell-button");
});

test("the frame is solid and dims the page with the one shade", () => {
  const css = readFileSync(join(import.meta.dirname, "../src/styles/dialog-shell.css"), "utf8");
  assert.match(css, /^\.dialog-shell \{[^}]*background: var\(--surface\);/m);
  assert.match(css, /^\.dialog-shell::backdrop \{ background: var\(--shade-black-05\); \}$/m);
});
