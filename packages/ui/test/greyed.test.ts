import { test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { greyOut, isGreyed } from "../src/greyed.ts";

test("greyed out, a button says it is off and can still be reached; put back, nothing is left on it (bug-reports #52)", () => {
  const button = new Window().document.createElement("button") as unknown as HTMLButtonElement;
  const now = () => [isGreyed(button), button.getAttribute("aria-disabled"), button.disabled];
  greyOut(button, false);
  assert.deepEqual(now(), [false, null, false]);
  greyOut(button, true), greyOut(button, true);
  assert.deepEqual(now(), [true, "true", false], "never `disabled`, which Tab passes over");
  greyOut(button, false);
  assert.deepEqual(now(), [false, null, false]);
  assert.deepEqual(button.getAttributeNames(), []);
});
