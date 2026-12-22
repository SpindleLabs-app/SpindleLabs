import { test } from "node:test";
import assert from "node:assert/strict";
import { closeOnBackdrop } from "../src/backdrop.ts";
import { REPEAT_MS } from "../src/press-guard.ts";

const { Window } = await import("happy-dom");

/** A box drawn from (100, 100) to (300, 200) on a clock set by hand, opened at 0; `kind` div is a layer with a form in it. */
async function setup(kind: "dialog" | "div") {
  const window = new Window();
  const document = window.document as unknown as Document;
  const box = document.createElement(kind);
  const input = document.createElement("input");
  box.append(input);
  document.body.append(box);
  box.getBoundingClientRect = () => ({ left: 100, top: 100, right: 300, bottom: 200 }) as DOMRect;
  let t = 0;
  let closed = 0;
  closeOnBackdrop(box, () => void closed++, { now: () => t });
  if (kind === "dialog") box.setAttribute("open", "");
  const settle = () => new Promise((r) => setTimeout(r, 0)); // the watch on `open` is told a moment later
  await settle();
  const Mouse = (window as unknown as { MouseEvent: new (type: string, init: object) => Event }).MouseEvent;
  const send = (type: string, on: Element, x: number, y: number) => on.dispatchEvent(new Mouse(type, { bubbles: true, clientX: x, clientY: y }));
  return {
    box, input, settle,
    at: (ms: number) => void (t = ms),
    send,
    press: (on: Element, x: number, y: number) => send("pointerdown", on, x, y),
    click: (on: Element, x: number, y: number) => send("click", on, x, y),
    closed: () => closed,
  };
}

test("after a drag of picked text the next press counts though only its mousedown comes (WebKit); a mousedown never does otherwise", async () => {
  const b = await setup("dialog");
  b.at(0.9 * REPEAT_MS);
  b.press(b.box, 50, 50); // the tail of the press that opened it
  b.at(2 * REPEAT_MS);
  b.send("mousedown", b.box, 50, 50); // a finger's mousedown comes only as it lifts: the press began too soon
  b.click(b.box, 50, 50);
  assert.equal(b.closed(), 0);
  b.press(b.input, 150, 150);
  b.send("dragstart", b.input, 150, 150); // and no click after it
  b.send("mousedown", b.box, 50, 50);
  b.click(b.box, 50, 50);
  assert.equal(b.closed(), 1);
});

for (const kind of ["dialog", "div"] as const) {
  test(`${kind}: a press and release on the backdrop closes it, on the click and not before`, async () => {
    const b = await setup(kind);
    b.at(1000);
    b.press(b.box, 50, 50);
    assert.equal(b.closed(), 0, "still there while the finger is down, so the tap's click lands on it");
    b.click(b.box, 50, 50);
    assert.equal(b.closed(), 1);
  });

  test(`${kind}: the second press of a double-click, up to REPEAT_MS after it opened, is not heard`, async () => {
    const b = await setup(kind);
    b.at(0.9 * REPEAT_MS); // 450 ms
    b.press(b.box, 50, 50);
    b.at(2 * REPEAT_MS); // let go late: when it was pressed is what counts
    b.click(b.box, 50, 50);
    assert.equal(b.closed(), 0);
    b.at(1.1 * REPEAT_MS); // 550 ms
    b.press(b.box, 50, 50);
    b.click(b.box, 50, 50);
    assert.equal(b.closed(), 1);
  });

  test(`${kind}: a drag from its text let go outside keeps it, and so does one let go inside`, async () => {
    const b = await setup(kind);
    b.at(1000);
    b.press(b.input, 150, 150);
    b.click(b.box, 50, 50); // the browser clicks what both ends share: the box
    b.press(b.box, 50, 50);
    b.click(b.input, 150, 150);
    b.click(b.box, 50, 50); // a click with no press of its own
    assert.equal(b.closed(), 0);
  });
}

test("dialog: a press on its own padding is not the backdrop; its edge is the box's (boundary, worked by hand)", async () => {
  const b = await setup("dialog");
  b.at(1000);
  // The box ends at x 300: 300 is on it, 301 is past it.
  b.press(b.box, 300, 150);
  b.click(b.box, 300, 150);
  assert.equal(b.closed(), 0);
  b.press(b.box, 301, 150);
  b.click(b.box, 301, 150);
  assert.equal(b.closed(), 1);
});

test("dialog: opened again, it waits again", async () => {
  const b = await setup("dialog");
  b.at(5000);
  b.box.removeAttribute("open");
  await b.settle();
  b.box.setAttribute("open", "");
  await b.settle();
  b.at(5400); // 400 ms after the second opening
  b.press(b.box, 50, 50);
  b.click(b.box, 50, 50);
  assert.equal(b.closed(), 0);
  b.at(5600);
  b.press(b.box, 50, 50);
  b.click(b.box, 50, 50);
  assert.equal(b.closed(), 1);
});

test("a hundred boxes on a page, made and thrown away, take one watch between them, and each still hears its own opening (SL #1118)", async () => {
  const window = new Window();
  const document = window.document as unknown as Document;
  let watches = 0;
  const Real = window.MutationObserver;
  (window as unknown as { MutationObserver: unknown }).MutationObserver = class extends Real {
    constructor(run: ConstructorParameters<typeof Real>[0]) {
      super(run);
      watches++;
    }
  };
  let t = 0;
  const closed: number[] = [];
  const boxes = Array.from({ length: 100 }, (_, i) => {
    const box = document.createElement("dialog");
    document.body.append(box);
    box.getBoundingClientRect = () => ({ left: 100, top: 100, right: 300, bottom: 200 }) as DOMRect;
    closeOnBackdrop(box, () => void closed.push(i), { now: () => t });
    return box;
  });
  assert.equal(watches, 1);
  const Mouse = (window as unknown as { MouseEvent: new (type: string, init: object) => Event }).MouseEvent;
  const tap = (box: Element) => ["pointerdown", "click"].forEach((type) => box.dispatchEvent(new Mouse(type, { bubbles: true, clientX: 50, clientY: 50 })));
  t = 5000;
  boxes[7].setAttribute("open", "");
  await new Promise((r) => setTimeout(r, 0));
  tap(boxes[7]); // it opened just now
  tap(boxes[8]); // made 5 s ago, and the other's opening is nothing to it
  assert.deepEqual(closed, [8]);
  t += 1.1 * REPEAT_MS;
  tap(boxes[7]);
  assert.deepEqual(closed, [8, 7]);
});
