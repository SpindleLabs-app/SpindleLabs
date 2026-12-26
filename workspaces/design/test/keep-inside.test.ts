// The typed-size boxes and the pointer hint keep inside the view (hunt 3f,
// e2e/regressions/monkey-typed-box-edge.json): drawing near the view's right
// edge, the boxes stuck 4 px out past the window and the page scrolled
// sideways. happy-dom lays nothing out, so each element's drawn box is
// given here the way Chromium measured it: the boxes are 186 px wide and
// drawn 18 px right of and 14 px below the point they are placed at (their
// CSS transform), the hint 18 px right and 30 px up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { typedBoxes } from "../src/typed-boxes.ts";
import { keepClear, keepInside, pointerHint } from "../src/pointer-hint.ts";

const { Window } = await import("happy-dom");

interface Rect { left: number; top: number; right: number; bottom: number; width: number; height: number; x: number; y: number }
const rect = (left: number, top: number, width: number, height: number): Rect => ({ left, top, right: left + width, bottom: top + height, width, height, x: left, y: top });

/** A host at (hx, hy) of size w × h; `drawn` gives the element's box from its style's left/top (in host pixels). */
function setup(hx: number, hy: number, w: number, h: number) {
  const window = new Window();
  const document = window.document as unknown as Document;
  (globalThis as { document?: Document }).document = document;
  const host = document.createElement("div");
  document.body.append(host);
  host.getBoundingClientRect = () => rect(hx, hy, w, h) as DOMRect;
  const draw = (el: HTMLElement, dx: number, dy: number, ew: number, eh: number) => {
    el.getBoundingClientRect = () => rect(hx + parseFloat(el.style.left) + dx, hy + parseFloat(el.style.top) + dy, ew, eh) as DOMRect;
  };
  return { host, draw };
}

test("the typed boxes by the right edge come back inside: the monkey's 4 px worked by hand", () => {
  // The view 1280 px wide at the window's left. The pointer at x 1183 is
  // clamped by the caller to 1280 - 200 = 1080; drawn 18 px further right
  // and 186 px wide, the boxes end at 1080 + 18 + 186 = 1284, 4 px past the
  // view. Moved back 4 px: left 1076, right edge exactly 1280.
  const { host, draw } = setup(0, 0, 1280, 720);
  const boxes = typedBoxes(host, { locks: () => {}, enter: () => {}, escape: () => {} });
  draw(boxes.element, 18, 14, 186, 52);
  boxes.show(["length", "angle"], {}, 1080, 300);
  assert.equal(boxes.element.style.left, "1076px");
  assert.equal(boxes.element.style.top, "300px", "nothing below the view: top unchanged");
  assert.equal(boxes.element.getBoundingClientRect().right, 1280);
});

test("the typed boxes by the bottom edge come back up inside the view", () => {
  // The view 720 px high from y 40 (under a top bar). The pointer at 700 in
  // the view: drawn 14 px lower and 52 px high, the boxes end at
  // 40 + 700 + 14 + 52 = 806, 46 px past the view's bottom (40 + 720 = 760).
  // Moved up 46: top 654, drawn bottom exactly 760.
  const { host, draw } = setup(0, 40, 1280, 720);
  const boxes = typedBoxes(host, { locks: () => {}, enter: () => {}, escape: () => {} });
  draw(boxes.element, 18, 14, 186, 52);
  boxes.show(["length", "angle"], {}, 500, 700);
  assert.equal(boxes.element.style.top, "654px");
  assert.equal(boxes.element.style.left, "500px");
  assert.equal(boxes.element.getBoundingClientRect().bottom, 760);
});

test("inside already: left alone, including exactly touching the edges", () => {
  const { host, draw } = setup(0, 0, 1280, 720);
  const boxes = typedBoxes(host, { locks: () => {}, enter: () => {}, escape: () => {} });
  draw(boxes.element, 18, 14, 186, 52);
  // Right edge 1076 + 18 + 186 = 1280 and bottom 654 + 14 + 52 = 720: on the edges, not past.
  boxes.show(["length"], {}, 1076, 654);
  assert.equal(boxes.element.style.left, "1076px");
  assert.equal(boxes.element.style.top, "654px");
});

test("phone width: boxes centred on a pointer at the left edge come back right", () => {
  // At 375 px the boxes are drawn centred under the point (translate -50%):
  // at x 20 and 186 px wide they start at 20 - 93 = -73. Moved right 73: left 93.
  const { host, draw } = setup(0, 0, 375, 600);
  const boxes = typedBoxes(host, { locks: () => {}, enter: () => {}, escape: () => {} });
  draw(boxes.element, -93, 28, 186, 52);
  boxes.show(["length"], {}, 20, 100);
  assert.equal(boxes.element.style.left, "93px");
  assert.equal(boxes.element.getBoundingClientRect().left, 0);
});

test("fractional overflow rounds outwards, so the box never ends up a part pixel past", () => {
  // Drawn right edge 1280.4: 0.4 px out. Moving 0 (rounding to nearest) would leave it out;
  // it moves a whole 1 px: left 1079, drawn right 1279.4.
  const { host, draw } = setup(0, 0, 1280, 720);
  const boxes = typedBoxes(host, { locks: () => {}, enter: () => {}, escape: () => {} });
  draw(boxes.element, 18.4, 14, 182, 52);
  boxes.show(["length"], {}, 1080, 100);
  assert.equal(boxes.element.style.left, "1079px");
  assert.ok(boxes.element.getBoundingClientRect().right <= 1280);
});

test("an element wider than the view keeps its left edge in (the start of the text shows)", () => {
  const { host, draw } = setup(0, 0, 300, 600);
  const el = host.ownerDocument.createElement("div");
  host.append(el);
  el.style.left = "250px";
  el.style.top = "10px";
  draw(el, 18, 0, 400, 20);
  keepInside(el, host);
  assert.equal(el.style.left, "-18px", "drawn from 0, its right end past the view");
  assert.equal(el.getBoundingClientRect().left, 0);
});

test("the pointer hint by the right edge comes back inside too", () => {
  // A long hint, 260 px, at 1080 drawn from 1098: ends at 1358, 78 px past. Moved back: left 1002.
  const { host, draw } = setup(0, 0, 1280, 720);
  const hint = pointerHint(host);
  draw(hint.element, 18, -30, 260, 20);
  hint.show("Click the line's end, or type its length and angle", 1080, 200);
  assert.equal(hint.element.style.left, "1002px");
  assert.equal(hint.element.getBoundingClientRect().right, 1280);
  // At the top: drawn 30 px above y 10, so from -20; moved down 20.
  hint.show("Click the line's end, or type its length and angle", 400, 10);
  assert.equal(hint.element.style.top, "30px");
  assert.equal(hint.element.style.left, "400px");
});

test("a phone held sideways: the size boxes stay above the view's bottom bar (B3-3), worked by hand; a taller view leaves them beside it", () => {
  // The view 852 × 300 px, its bar's top at y 240. The boxes placed at 220 are drawn from 220 + 14 = 234 to
  // 234 + 52 = 286, past the 236 that is 4 px above the bar. So they go over the point with the same 14 px gap: drawn
  // from 220 - 14 - 52 = 154 to 206, which is top 154 - 14 = 140. Pushed up only as far as the bar they covered the point.
  const { host, draw } = setup(0, 0, 852, 300);
  const view = host.ownerDocument.defaultView as unknown as { matchMedia: (q: string) => { matches: boolean } };
  let short = true;
  view.matchMedia = (q) => (assert.equal(q, "(max-height: 500px)"), { matches: short });
  const bar = host.ownerDocument.createElement("div");
  bar.className = "view-controls";
  bar.getBoundingClientRect = () => rect(300, 240, 250, 48) as DOMRect;
  host.append(bar);
  const boxes = typedBoxes(host, { locks: () => {}, enter: () => {}, escape: () => {} });
  draw(boxes.element, 18, 14, 186, 52);
  boxes.show(["length"], {}, 300, 220);
  assert.equal(boxes.element.style.top, "140px");
  // Ending exactly 4 px above it (170 + 14 + 52 = 236) is left alone; 1 px lower goes over: 171 - 28 - 52 = 91.
  boxes.show(["length"], {}, 300, 170);
  assert.equal(boxes.element.style.top, "170px");
  boxes.show(["length"], {}, 300, 171);
  assert.equal(boxes.element.style.top, "91px");
  // No room over the point: boxes 120 px tall at 130 would start at 130 - 14 - 120 = -4, off the view. Drawn from 144 to
  // 264 they go up the 28 px to 236 instead: top 102. At 134 they just fit over it, from 0: top -14.
  draw(boxes.element, 18, 14, 186, 120);
  boxes.show(["length"], {}, 300, 130);
  assert.equal(boxes.element.style.top, "102px");
  boxes.show(["length"], {}, 300, 134);
  assert.equal(boxes.element.style.top, "-14px");
  draw(boxes.element, 18, 14, 186, 52);
  // Not a short view: only the view's own edge counts. 220 + 14 + 52 = 286 is inside 300.
  short = false;
  boxes.show(["length"], {}, 300, 220);
  assert.equal(boxes.element.style.top, "220px");
  // A short view whose bar is at its top (y 0 to 48) is no floor.
  short = true;
  bar.getBoundingClientRect = () => rect(300, 0, 250, 48) as DOMRect;
  boxes.show(["length"], {}, 300, 220);
  assert.equal(boxes.element.style.top, "220px");
});

test("a wall keeps the hint off the panel that floats over the view's right side", () => {
  // The view is 1280 wide, the panel starts at 972, so the wall is 964. Drawn from 900 to 1000 the hint is 36 px over it:
  // left 900 - 36 = 864, its right edge exactly on the wall. At 864 it touches the wall and stays.
  const { host, draw } = setup(0, 0, 1280, 720);
  const el = document.createElement("div");
  host.append(el);
  draw(el, 0, 0, 100, 30);
  for (const [from, to] of [[900, 864], [864, 864], [865, 864]]) {
    el.style.left = `${from}px`;
    el.style.top = "300px";
    keepInside(el, host, Infinity, 964);
    assert.equal(el.style.left, `${to}px`, `from ${from}`);
  }
});

test("the hint moves clear of the box typed in: up over it, or under it with no room above", () => {
  const { host, draw } = setup(0, 0, 1280, 720);
  const el = document.createElement("div");
  const other = document.createElement("div");
  host.append(el, other);
  draw(el, 0, 0, 100, 30);
  const at = (top: number, box: Rect) => {
    other.getBoundingClientRect = () => box as DOMRect;
    el.style.left = "200px";
    el.style.top = `${top}px`;
    keepClear(el, host, [other]);
    return el.style.top;
  };
  // The hint 300 to 330, the box from 320: its bottom goes to 320 - 6 = 314, so its top to 284.
  assert.equal(at(300, rect(210, 320, 80, 40)), "284px");
  // Over a box from 20 to 60 it would start at 20 - 6 - 30 = -16, off the view: under it instead, at 60 + 6.
  assert.equal(at(30, rect(210, 20, 80, 40)), "66px");
  // Only touching (the box from 330), or beside it (from x 300): left alone.
  assert.equal(at(300, rect(210, 330, 80, 40)), "300px");
  assert.equal(at(300, rect(300, 300, 80, 40)), "300px");
});

test("the typed boxes stop 8 px short of the open Properties panel, and go on to the view's edge once it is folded", () => {
  // The panel's left edge is at 972, so 964 is as far as they go. Placed at 900 they are drawn from 918 to 1104, 140 px
  // over it: left 900 - 140 = 760. Folded, 1104 is well inside the 1280 px view.
  const { host, draw } = setup(0, 0, 1280, 720);
  const panel = document.createElement("aside");
  panel.id = "properties";
  panel.getBoundingClientRect = () => rect(972, 112, 300, 400) as DOMRect;
  document.body.append(panel);
  const boxes = typedBoxes(host, { locks: () => {}, enter: () => {}, escape: () => {} });
  draw(boxes.element, 18, 14, 186, 52);
  boxes.show(["length", "angle"], {}, 900, 300);
  assert.equal(boxes.element.style.left, "760px");
  panel.dataset.folded = "true";
  boxes.show(["length", "angle"], {}, 900, 300);
  assert.equal(boxes.element.style.left, "900px");
});

test("the typed boxes never lie over the Browser list: 8 px to its right, unless they are below it", () => {
  // The list covers x 10 to 246, y 112 to 340. Placed at 100, 200 the boxes are drawn from 118 to 304 and 214 to 266, over
  // it: their left edge goes to 246 + 8 = 254, so left 254 - 18 = 236. At y 326 they are drawn from 340, just below: left alone.
  const { host, draw } = setup(0, 0, 1280, 720);
  const tree = document.createElement("aside");
  tree.id = "browser";
  tree.getBoundingClientRect = () => rect(10, 112, 236, 228) as DOMRect;
  document.body.append(tree);
  const boxes = typedBoxes(host, { locks: () => {}, enter: () => {}, escape: () => {} });
  draw(boxes.element, 18, 14, 186, 52);
  boxes.show(["length", "angle"], {}, 100, 200);
  assert.equal(boxes.element.style.left, "236px");
  boxes.show(["length", "angle"], {}, 100, 326);
  assert.equal(boxes.element.style.left, "100px");
  // Beside it (drawn from 246 at left 228): not over it, left alone. A closed list on a phone has no size.
  boxes.show(["length", "angle"], {}, 228, 200);
  assert.equal(boxes.element.style.left, "228px");
  tree.getBoundingClientRect = () => rect(0, 0, 0, 0) as DOMRect;
  boxes.show(["length", "angle"], {}, 100, 200);
  assert.equal(boxes.element.style.left, "100px");
});
