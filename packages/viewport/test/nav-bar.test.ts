import { test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { markRowStarts, navBar } from "../src/nav-bar.ts";

test("Look at with no sketch open is off but still reached with Tab, and its press does nothing; with one it looks (bug-reports #52)", () => {
  const window = new Window();
  const had = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = window.document;
  try {
    let looked = 0;
    const bar = navBar(new Proxy({}, { get: (_, name) => (name === "lookAt" ? () => void looked++ : () => undefined) }) as never);
    const look = bar.element.querySelector<HTMLButtonElement>("[data-view=look-at]")!;
    const now = () => (look.click(), [look.disabled, look.getAttribute("aria-disabled"), looked]);
    assert.deepEqual(now(), [false, "true", 0]);
    bar.canLookAt(true);
    assert.deepEqual(now(), [false, null, 1]);
    bar.canLookAt(false);
    assert.deepEqual(now(), [false, "true", 1]);
  } finally {
    (globalThis as { document?: unknown }).document = had;
  }
});

test("a group that starts a row when the bar wraps is marked, so no line is drawn before it (Ben's iPhone, 27 Dec 2026)", () => {
  const window = new Window();
  const bar = window.document.createElement("div") as unknown as HTMLElement;
  const groups = [0, 1, 2, 3].map(() => bar.appendChild(window.document.createElement("span") as unknown as HTMLElement));
  const lay = (tops: (number | null)[]) => groups.forEach((g, i) => {
    g.classList.add("nav-group");
    Object.defineProperty(g, "offsetTop", { value: tops[i] ?? 0, configurable: true });
    Object.defineProperty(g, "offsetWidth", { value: tops[i] === null ? 0 : 90, configurable: true });
  });
  const marked = () => (markRowStarts(bar), groups.map((g) => g.classList.contains("nav-group-starts-row")));
  // By hand: two groups on the row at 3, two on the row at 49. Only the third starts a row with a group before it.
  lay([3, 3, 49, 49]);
  assert.deepEqual(marked(), [false, false, true, false]);
  // One row again: every line back. A group put away (no width) is passed over, so the last one starts the second row.
  lay([3, 3, 3, 3]);
  assert.deepEqual(marked(), [false, false, false, false]);
  lay([3, 3, null, 49]);
  assert.deepEqual(marked(), [false, false, false, true]);
});
