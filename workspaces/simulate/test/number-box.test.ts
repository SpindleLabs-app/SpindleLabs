import { test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { numberBox, numberBoxRefusal, numberBoxValue } from "../src/number-box.ts";

// bug-reports #33 (A4-3): what the hunt typed and what a browser's number box made of it, against what is read now.
test("number boxes read a decimal comma as a decimal and refuse in words what isn't a plain number, never another number", () => {
  // By hand: "1,5" is one and a half (a de-DE keyboard's decimal comma), not 15; "0,5" a half; "36,5" thirty-six and a half.
  assert.equal(numberBoxValue("1,5"), 1.5);
  assert.equal(numberBoxValue("0,5"), 0.5);
  assert.equal(numberBoxValue("36,5"), 36.5);
  assert.equal(numberBoxValue("22,5"), 22.5);
  assert.equal(numberBoxValue(" 90 "), 90);
  assert.equal(numberBoxValue("-12.25"), -12.25);
  assert.ok(Number.isNaN(numberBoxValue("")!), "empty is NaN, for the set-up's own refusal");
  // Never another number: each of these was read as 5, 23, 98.6 or 1000 by a number box.
  for (const t of ["5 kg", "2*3", "98.6F", "1,000", "1.000,5", "abc", "0x10", "Infinity"]) assert.equal(numberBoxValue(t), null, t);
  assert.match(numberBoxRefusal("5 kg")!, /^"5 kg" isn't a number: type the number alone/);
  assert.match(numberBoxRefusal("2*3")!, /^"2\*3" isn't a number/);
  assert.match(numberBoxRefusal("1,000")!, /^"1,000" could mean thousands or a decimal/);
  assert.equal(numberBoxRefusal("1,5"), null);
  assert.equal(numberBoxRefusal(""), null);
});

test("a number box hands on the number read, or the words why not, and keeps the text typed", () => {
  const doc = new Window().document as unknown as Document;
  const got: (number | string)[] = [];
  const box = numberBox(doc, { name: "amount", value: 10, label: "Load 1 amount", change: (x) => got.push(x), refuse: (w) => got.push(w) });
  assert.equal(box.type, "text");
  assert.equal(box.inputMode, "decimal");
  assert.equal(box.value, "10");
  assert.equal(box.getAttribute("aria-label"), "Load 1 amount");
  const type = (t: string) => {
    box.value = t;
    box.dispatchEvent(new (doc.defaultView as unknown as { Event: typeof Event }).Event("change"));
  };
  type("1,5");
  type("5 kg");
  assert.deepEqual(got[0], 1.5);
  assert.match(String(got[1]), /^"5 kg" isn't a number/);
  assert.equal(box.value, "5 kg", "the text stays to be put right");
});
