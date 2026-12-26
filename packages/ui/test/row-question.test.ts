// A question asked in a list row (row-question.ts), in a real DOM (happy-dom): it takes the row's place with the focus
// on the safe answer; Keep and Escape put the row back, its buttons still working; yes does it once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { askInRow } from "../src/row-question.ts";

const { Window } = await import("happy-dom");

function rig() {
  const w = new Window();
  const d = w.document as unknown as Document;
  const row = d.createElement("li");
  const name = d.createElement("span");
  name.textContent = "Bracket";
  const del = d.createElement("button");
  const log: string[] = [];
  const ask = () => askInRow(row, del, { words: "Delete it?", no: "Keep it", yes: "Delete", noClass: "mine-no", yesClass: "mine-yes", wordsClass: "mine-words", sure: () => void log.push("sure") });
  del.addEventListener("click", ask);
  row.append(name, del);
  d.body.append(row);
  const press = (key: string) => {
    const e = new w.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    d.activeElement!.dispatchEvent(e as unknown as Event);
    return e.defaultPrevented;
  };
  return { d, row, name, del, log, press };
}

test("the question takes the row's place: words, the safe answer first and focused, the danger one last", () => {
  const { d, row, del } = rig();
  del.click();
  assert.deepEqual([...row.children].map((c) => c.className), ["row-question"]);
  assert.equal(row.firstElementChild!.getAttribute("role"), "group");
  assert.equal(row.firstElementChild!.getAttribute("aria-label"), "Delete it?");
  assert.equal(row.querySelector(".mine-words")!.textContent, "Delete it?");
  assert.deepEqual([...row.querySelectorAll("button")].map((b) => [b.textContent, b.classList.contains("dialog-shell-danger")]), [["Keep it", false], ["Delete", true]]);
  assert.equal(d.activeElement, row.querySelector(".mine-no"));
});

test("Keep and Escape put the same row back with the focus where it was; other keys leave the question", () => {
  const { d, row, name, del, log, press } = rig();
  del.click();
  row.querySelector<HTMLElement>(".mine-no")!.click();
  assert.deepEqual([...row.children], [name, del]);
  assert.equal(d.activeElement, del);
  del.click(); // the row's own buttons still work
  assert.equal(press("a"), false);
  assert.ok(row.querySelector(".row-question"));
  assert.equal(press("Escape"), true, "Escape answers the question, not the pop-up around it");
  assert.deepEqual([...row.children], [name, del]);
  assert.deepEqual(log, []);
});

test("yes does it", () => {
  const { row, del, log } = rig();
  del.click();
  row.querySelector<HTMLElement>(".mine-yes")!.click();
  assert.deepEqual(log, ["sure"]);
});
