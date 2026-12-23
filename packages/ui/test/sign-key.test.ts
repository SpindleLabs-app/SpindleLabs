// The +/- key (sign-key.ts; bug-reports #49 B3-1: an iPhone's keypad has no minus).
import { test } from "node:test";
import assert from "node:assert/strict";
import { signKey, turnSign } from "../src/sign-key.ts";

const { Window } = await import("happy-dom");

test("hand-worked: the sign turned, whatever else is typed kept", () => {
  for (const [from, to] of [["20", "-20"], ["-20", "20"], ["+20", "-20"], ["12,5", "-12,5"], ["1 in", "-1 in"], ["\u22125", "5"], [" 7 ", "-7"], ["", "-0"], ["0", "-0"], ["-0", "0"]]) {
    assert.equal(turnSign(from), to, JSON.stringify(from));
  }
});

function setup(type = "text") {
  const window = new Window();
  const doc = window.document as unknown as Document;
  const heard: string[] = [];
  const boxes = ["X", "Y"].map((name) => {
    const b = doc.createElement("input");
    b.type = type;
    b.value = "0";
    b.setAttribute("aria-label", `Distance ${name}`);
    for (const e of ["input", "change"]) b.addEventListener(e, () => heard.push(`${e} ${name} ${b.value}`));
    doc.body.append(b);
    return b;
  });
  const key = signKey(boxes);
  doc.body.append(key);
  return { doc, boxes, key, heard };
}

test("hand-worked: move it 20 mm left: the key first, then 20 typed over the 0", () => {
  const { doc, boxes, key, heard } = setup();
  boxes[1].focus();
  assert.equal(key.title, "Turn the sign of Distance Y");
  key.click();
  assert.equal(boxes[1].value, "-0");
  assert.equal(doc.activeElement, boxes[1], "the typing stays in the box");
  // What the next digit replaces is the 0 alone: characters 1 to 2 of "-0".
  assert.deepEqual([boxes[1].selectionStart, boxes[1].selectionEnd], [1, 2]);
  assert.deepEqual(heard, ["input Y -0"]);
  assert.equal(boxes[0].value, "0", "the other box is left alone");
});

test("the box used last is the one turned after the keypad was put away; with none used, the first on show", () => {
  const { boxes, key } = setup();
  boxes[0].hidden = true;
  key.click();
  assert.equal(boxes[1].value, "-0", "X is hidden, so Y");
  boxes[0].hidden = false;
  boxes[0].focus();
  boxes[0].value = "20";
  boxes[0].blur();
  key.click();
  assert.equal(boxes[0].value, "-20");
});

test("a box that is taken when it is left (LaserLab's) hears one change after its sign was turned", () => {
  const { boxes, key, heard } = setup("number");
  boxes[0].focus();
  boxes[0].value = "20";
  key.click();
  boxes[0].blur();
  assert.deepEqual(heard, ["input X -20", "change X -20"]);
  boxes[0].focus();
  boxes[0].blur();
  assert.equal(heard.length, 2, "nothing more once it was said");
});
