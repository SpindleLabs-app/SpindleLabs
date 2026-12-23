import { test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { navBar } from "../src/nav-bar.ts";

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
