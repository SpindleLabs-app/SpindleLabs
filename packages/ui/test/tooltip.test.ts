import { test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { TIP_REST_MAX, TIP_SHORT_MAX, hoverWords, quickInfoFor, startTooltips, tipWords } from "../src/tooltip.ts";
import { greyOut } from "../src/greyed.ts";

const page = () => {
  const window = new Window();
  return { window, doc: window.document as unknown as Document };
};
const fire = (window: Window, el: Element, type: string, init: Record<string, unknown> = {}) => {
  const e = new window.MouseEvent(type, { bubbles: true, cancelable: true, ...init });
  for (const [k, v] of Object.entries(init)) if (!(k in e)) Object.defineProperty(e, k, { value: v }); // pointerType is not a MouseEvent field
  el.dispatchEvent(e as unknown as Event);
  return e;
};

test("tipWords: the name before the first colon is the hover box, the whole title the quick info", () => {
  // "Extrude: make a solid ..." — the colon ends the name "Extrude" (7 letters), the rest is how to use it.
  const w = tipWords("Extrude: make a solid from a closed sketch.");
  assert.equal(w.short, "Extrude");
  assert.equal(w.full, "Extrude: make a solid from a closed sketch.");
});

test("tipWords: no colon, so the first sentence; a short single sentence is kept whole", () => {
  assert.equal(tipWords("Snaps to the grid. Hold Alt to turn it off.").short, "Snaps to the grid.");
  assert.equal(tipWords("Close (Esc)").short, "Close (Esc)");
});

test("tipWords: the hover box is at most 80 characters, cut at a word with an ellipsis", () => {
  const exactly = "a".repeat(TIP_SHORT_MAX); // 80 characters: kept
  assert.equal(tipWords(exactly).short, exactly);
  const words = "word ".repeat(20).trim(); // 99 characters: cut
  const cut = tipWords(words).short;
  assert.ok(cut.length <= TIP_SHORT_MAX, `${cut.length}`);
  assert.ok(cut.endsWith("…"));
  // the first 79 characters are 15 "word " (75) and "word" (4); the last space is at index 74, so the cut keeps the 74 characters before it: 15 words
  assert.equal(cut, `${"word ".repeat(15).trim()}…`);
});

test("hoverWords: under a word the button shows, what comes after it; nothing when the title says no more", () => {
  const extrude = "Extrude: make a solid from a sketch. A new body in the timeline.";
  assert.deepEqual(hoverWords(extrude), { words: "Extrude", more: true }, "an icon alone: its name");
  assert.deepEqual(hoverWords(extrude, "Extrude"), { words: "Make a solid from a sketch.", more: true });
  assert.deepEqual(hoverWords("File: New, Open, Save and Export", "File ▾"), { words: "New, Open, Save and Export", more: false });
  assert.equal(hoverWords("Saved", "Saved"), null);
  assert.equal(hoverWords("Settings", " settings "), null);
  assert.deepEqual(hoverWords("Line (L)", "Line"), { words: "Line (L)", more: false }, "the key is something more");
  assert.deepEqual(hoverWords("Go to another workspace", "DesignLab ▾"), { words: "Go to another workspace", more: false });
  // Cut at a whole word: 24 "word " are 120 characters, so 119 keep 23 of them and "word" (the last space at 114).
  assert.equal(TIP_REST_MAX, 120);
  assert.deepEqual(hoverWords(`Name: ${"word ".repeat(40).trim()}`, "Name"), { words: `W${"word ".repeat(23).trim().slice(1)}…`, more: true });
});

test("hoverWords: a greyed button's own line saying why comes first", () => {
  const title = "Exploded view: draw the bodies apart.\nIt needs two bodies on screen.";
  assert.deepEqual(hoverWords(title, "Exploded view", true), { words: "It needs two bodies on screen.", more: true });
  assert.deepEqual(hoverWords(title, "Exploded view"), { words: "Draw the bodies apart.", more: true });
  assert.deepEqual(hoverWords("Delete: pick a curve first", "Delete", true), { words: "Pick a curve first", more: false });
});

test("hover: something that is no button says all of its title, with no right-click offered", () => {
  const { window, doc } = page();
  doc.body.innerHTML = `<span id="s" title="Kept in this browser. Nothing is sent.">Kept</span>`;
  const t = startTooltips(doc);
  fire(window, doc.getElementById("s")!, "pointerover");
  const box = doc.getElementById("tooltip")!;
  assert.equal(box.querySelector(".words")!.textContent, "Kept in this browser. Nothing is sent.");
  assert.equal((box.querySelector(".hint") as HTMLElement).hidden, true);
  t.stop();
});

test("quickInfoFor: a button with words yes; a field, a canvas, plain text or a button without words no", () => {
  const { doc } = page();
  doc.body.innerHTML = `<button id="b" title="Undo">U</button><button id="n">N</button><input id="i" title="x"><canvas id="c" title="x"></canvas><p id="p" title="x">t</p>`;
  const q = (id: string) => quickInfoFor(doc.getElementById(id));
  assert.equal(q("b")?.id, "b");
  assert.equal(q("n"), null);
  assert.equal(q("i"), null);
  assert.equal(q("c"), null);
  assert.equal(q("p"), null);
});

test("hover: the box shows at once, the title is held back from the browser, and is put back on leaving", () => {
  const { window, doc } = page();
  doc.body.innerHTML = `<button id="b" title="Extrude: make a solid from a sketch.">E</button>`;
  const t = startTooltips(doc);
  const b = doc.getElementById("b")!;
  const box = doc.getElementById("tooltip")!;
  assert.equal(box.hidden, true);
  fire(window, b, "pointerover");
  assert.equal(box.hidden, false);
  assert.equal(b.matches("[title]"), false); // no real title attribute, or the browser's own box would show too
  assert.equal(b.title, "Extrude: make a solid from a sketch."); // but the element still answers for it
  assert.equal(b.getAttribute("title"), "Extrude: make a solid from a sketch.");
  assert.equal(box.querySelector(".words")!.textContent, "Extrude");
  assert.equal(b.getAttribute("aria-describedby"), "tooltip");
  fire(window, b, "pointerout", { relatedTarget: doc.body });
  assert.equal(box.hidden, true);
  assert.equal(b.getAttribute("title"), "Extrude: make a solid from a sketch.");
  assert.equal(b.hasAttribute("aria-describedby"), false);
  t.stop();
});

test("hover: a touch pointer shows nothing", () => {
  const { window, doc } = page();
  doc.body.innerHTML = `<button id="b" title="Undo">U</button>`;
  const t = startTooltips(doc);
  fire(window, doc.getElementById("b")!, "pointerover", { pointerType: "touch" });
  assert.equal(doc.getElementById("tooltip")!.hidden, true);
  t.stop();
});

test("a finger's tap on a greyed button says why it is off, until the next touch; a swipe over it and a button that works say nothing", () => {
  const { window, doc } = page();
  doc.body.innerHTML = `<button id="off" title="Delete: pick a curve first" disabled>D</button><button id="on" title="Undo">U</button>`;
  const t = startTooltips(doc);
  const touch = (id: string, type: string, x: number) => fire(window, doc.getElementById(id)!, type, { changedTouches: [{ clientX: x, clientY: 5 }] });
  const box = doc.getElementById("tooltip")!;
  touch("on", "touchstart", 5), touch("on", "touchend", 5);
  assert.equal(box.hidden, true);
  touch("off", "touchstart", 5), touch("off", "touchend", 40);
  assert.equal(box.hidden, true, "swiped");
  touch("off", "touchstart", 5), touch("off", "touchend", 8);
  assert.equal(box.hidden, false);
  assert.equal(box.querySelector(".words")!.textContent, "Delete: pick a curve first");
  fire(window, doc.body, "pointerdown", {});
  assert.equal(box.hidden, true);
  assert.equal(doc.getElementById("off")!.getAttribute("title"), "Delete: pick a curve first");
  // One greyed out but still reached with Tab (greyed.ts) says why too, and nothing once it is back on.
  const on = doc.getElementById("on") as HTMLButtonElement;
  greyOut(on, true);
  touch("on", "touchstart", 5), touch("on", "touchend", 5);
  assert.equal(box.hidden, false);
  assert.equal(box.querySelector(".words")!.textContent, "Undo");
  fire(window, doc.body, "pointerdown", {});
  greyOut(on, false);
  touch("on", "touchstart", 5), touch("on", "touchend", 5);
  assert.equal(box.hidden, true);
  t.stop();
});

test("right-click on a button: quick info with the whole title and its key; the browser's menu is suppressed", () => {
  const { window, doc } = page();
  doc.body.innerHTML = `<button id="b" title="Extrude: make a solid from a sketch." data-key="E">E</button>`;
  const t = startTooltips(doc);
  const e = fire(window, doc.getElementById("b")!, "contextmenu");
  const box = doc.getElementById("tooltip")!;
  assert.equal(e.defaultPrevented, true);
  assert.equal(box.hidden, false);
  assert.equal(box.querySelector(".words")!.textContent, "Extrude: make a solid from a sketch.");
  assert.equal((box.querySelector(".key") as HTMLElement).textContent, "E");
  assert.ok(box.classList.contains("pinned"));
  // Escape closes it and puts the title back, and is not stopped for anyone else.
  const esc = new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  doc.body.dispatchEvent(esc as unknown as Event);
  assert.equal(box.hidden, true);
  assert.equal(doc.getElementById("b")!.getAttribute("title"), "Extrude: make a solid from a sketch.");
  t.stop();
});

test("closed with Escape, a box stays closed while the pointer rests there, however often the page says it is over; leaving and coming back shows it", () => {
  const { window, doc } = page();
  doc.body.innerHTML = `<button id="b" title="Extrude: make a solid from a sketch."><i>E</i></button>`;
  const t = startTooltips(doc);
  const b = doc.getElementById("b")!, box = doc.getElementById("tooltip")!;
  fire(window, b, "pointerover");
  assert.equal(box.hidden, false);
  doc.body.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }) as unknown as Event);
  assert.equal(box.hidden, true);
  // A tool's picture moving under a still pointer (a hover's lift, a redraw) is "over" again, on a child this time.
  fire(window, b.querySelector("i")!, "pointerover");
  assert.equal(box.hidden, true);
  fire(window, b, "pointerout");
  fire(window, b, "pointerover");
  assert.equal(box.hidden, false);
  t.stop();
});

test("right-click that something else already took (a menu of its own), or on a field, is left alone", () => {
  const { window, doc } = page();
  doc.body.innerHTML = `<div id="row"><button id="b" title="Row: more">⋯</button></div><input id="i" title="Name">`;
  const t = startTooltips(doc);
  const box = doc.getElementById("tooltip")!;
  // The row's own handler runs first (at the target) and prevents the default.
  doc.getElementById("b")!.addEventListener("contextmenu", (e) => e.preventDefault());
  fire(window, doc.getElementById("b")!, "contextmenu");
  assert.equal(box.hidden, true);
  const e = fire(window, doc.getElementById("i")!, "contextmenu");
  assert.equal(e.defaultPrevented, false); // the browser's own menu (paste, spelling) stays
  assert.equal(box.hidden, true);
  t.stop();
});

test("a title the app changes while the box is up is not overwritten with the old words when the pointer leaves (Undo's words follow the last step)", () => {
  const { window, doc } = page();
  doc.body.innerHTML = `<button id="u" title="Undo Show Sketch 1 (Ctrl+Z)">U</button>`;
  const t = startTooltips(doc);
  const b = doc.getElementById("u")!;
  fire(window, b, "pointerover");
  assert.equal(b.matches("[title]"), false);
  b.title = ""; // the app: nothing left to undo
  assert.equal(b.title, "", "the app's own write is what it reads back");
  fire(window, b, "pointerout", { relatedTarget: doc.body });
  assert.equal(b.title, "", "the app's empty title stays, not the stale one");
  // And a new title is kept the same way.
  fire(window, b, "pointerover"); // an empty title shows nothing
  assert.equal(doc.getElementById("tooltip")!.hidden, true);
  b.title = "Undo Move (Ctrl+Z)";
  fire(window, b, "pointerover");
  b.title = "Undo Rotate (Ctrl+Z)";
  assert.equal(doc.getElementById("tooltip")!.querySelector(".words")!.textContent, "Undo Rotate (Ctrl+Z)", "the box follows the new words");
  fire(window, b, "pointerout", { relatedTarget: doc.body });
  assert.equal(b.getAttribute("title"), "Undo Rotate (Ctrl+Z)");
  t.stop();
});

test("while held, the title's setters and removal work as on any element, and a leave puts the real attribute back", () => {
  const { window, doc } = page();
  doc.body.innerHTML = `<button id="b" title="Move: slide a body">M</button>`;
  const t = startTooltips(doc);
  const b = doc.getElementById("b")!;
  fire(window, b, "pointerover");
  b.setAttribute("title", "Rotate: turn a body");
  assert.equal(b.getAttribute("title"), "Rotate: turn a body");
  assert.equal(b.hasAttribute("title"), true);
  b.setAttribute("data-x", "1"); // other attributes are untouched
  assert.equal(b.getAttribute("data-x"), "1");
  fire(window, b, "pointerout", { relatedTarget: doc.body });
  assert.equal(b.matches("[title]"), true, "the real attribute is back");
  assert.equal(b.getAttribute("title"), "Rotate: turn a body");
  fire(window, b, "pointerover");
  b.removeAttribute("title"); // the app took it away
  fire(window, b, "pointerout", { relatedTarget: doc.body });
  assert.equal(b.matches("[title]"), false, "nothing is put back over a removal");
  assert.equal(b.hasAttribute("title"), false);
  t.stop();
});

test("hover: an element that draws its own card (data-own-tip, the timeline's items) keeps its title from the browser but gets no box", () => {
  const { window, doc } = page();
  doc.body.innerHTML = `<li id="i" data-own-tip="" title="1. Box 1\nBox: 40 × 30 × 20 mm">x</li>`;
  const t = startTooltips(doc);
  const i = doc.getElementById("i")!;
  fire(window, i, "pointerover");
  assert.equal(doc.getElementById("tooltip")!.hidden, true, "no box: its card says it");
  assert.equal(i.matches("[title]"), false, "held back, or the browser's own box would show over the card");
  assert.equal(i.title, "1. Box 1\nBox: 40 × 30 × 20 mm");
  fire(window, i, "pointerout", { relatedTarget: doc.body });
  assert.equal(i.getAttribute("title"), "1. Box 1\nBox: 40 × 30 × 20 mm", "put back on leaving");
  assert.equal(i.matches("[title]"), true);
  t.stop();
});

test("the box goes when its element leaves the page, or with what holds it: no pointerout ever comes for it", async () => {
  const { window, doc } = page();
  doc.body.innerHTML = `<ul><li id="row" title="Fillet: round the edges you pick.">Fillet</li><li id="other">x</li></ul>`;
  const tips = startTooltips(doc);
  const box = doc.getElementById("tooltip")!;
  const later = () => new Promise((r) => setTimeout(r, 5));
  const row = doc.getElementById("row")!;
  fire(window, row, "pointerover", { pointerType: "mouse" });
  doc.getElementById("other")!.remove();
  await later();
  assert.equal(box.hidden, false, "another row going leaves it");
  row.remove();
  await later();
  assert.equal(box.hidden, true);
  assert.equal(row.getAttribute("title"), "Fillet: round the edges you pick.", "its title is back");
  doc.body.querySelector("ul")!.append(row);
  fire(window, row, "pointerover", { pointerType: "mouse" });
  assert.equal(box.hidden, false);
  doc.body.querySelector("ul")!.remove();
  await later();
  assert.equal(box.hidden, true);
  tips.stop();
});
