import { test } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { shortcutList, shortcutsDialog } from "../src/shortcut-list.ts";

test("hand-worked: one section per group, the on-screen one marked, each key in a kbd", () => {
  const html = shortcutList([
    { title: "Design", onScreen: true, rows: [{ keys: "Esc", label: "Clear the selection" }] },
    { title: "Everywhere", onScreen: false, rows: [{ keys: "?", label: "Show the keyboard shortcuts" }] },
  ]);
  assert.equal(
    html,
    '<section data-on-screen=""><h3>Design <span class="here">on screen</span></h3><dl><div><dt><kbd>Esc</kbd></dt><dd>Clear the selection</dd></div></dl></section>' +
      '<section><h3>Everywhere</h3><dl><div><dt><kbd>?</kbd></dt><dd>Show the keyboard shortcuts</dd></div></dl></section>',
  );
});

test("labels and keys are escaped, never read as HTML", () => {
  const html = shortcutList([{ title: "<b>x</b>", onScreen: false, rows: [{ keys: "Ctrl+<", label: 'Say "hi" & go' }] }]);
  assert.ok(!html.includes("<b>"));
  assert.match(html, /<kbd>Ctrl\+&lt;<\/kbd><\/dt><dd>Say &quot;hi&quot; &amp; go<\/dd>/);
});

test("hand-worked: one job's ten digits are one key, 0-9; a digit missing, they stay as they are", () => {
  const of = (keys: string[]) => [...shortcutList([{ title: "D", onScreen: false, rows: keys.map((k) => ({ keys: k, label: "Type a length" })) }]).matchAll(/<kbd>([^<]*)<\/kbd>/g)].map((m) => m[1]);
  // The sketch's twelve: the digits, the point and the minus. The ten digits become one key where the first of them was.
  assert.deepEqual(of(["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "-"]), ["0-9", ".", "-"]);
  assert.deepEqual(of(["-", "9", "8", "7", "6", "5", "4", "3", "2", "1", "0"]), ["-", "0-9"]);
  assert.deepEqual(of(["1", "2", "3", "4", "5", "6", "7", "8", "9"]), ["1", "2", "3", "4", "5", "6", "7", "8", "9"], "no 0: not the ten digits");
});

test("the pop-up keeps its frame while it is filled again, and `back` runs once it closes", () => {
  const doc = new Window().document as unknown as Document;
  const list = shortcutsDialog(doc);
  const d = doc.getElementById("shortcuts") as HTMLDialogElement;
  let back = 0;
  list.show([{ title: "Everywhere", onScreen: false, rows: [{ keys: "?", label: "Show the keyboard shortcuts" }] }], () => back++);
  assert.equal(d.querySelector("h2")!.textContent, "Keyboard shortcuts");
  assert.equal(d.querySelectorAll("dl > div").length, 1);
  d.querySelector<HTMLButtonElement>(".close")!.click();
  assert.equal(d.open, false);
  assert.equal(back, 1);
  list.show([]);
  assert.equal(d.querySelectorAll("dl > div").length, 0, "filled again, not added to");
  assert.equal(d.querySelectorAll("h2, .close").length, 2, "one title, one Close");
  d.querySelector<HTMLButtonElement>(".close")!.click();
  assert.equal(back, 1, "opened by itself, it goes nowhere else");
});

test("rows next to each other with one label become one row of keys; apart, they stay apart", () => {
  const html = shortcutList([
    {
      title: "Design",
      onScreen: true,
      rows: [
        { keys: "1", label: "Type a size" },
        { keys: "2", label: "Type a size" },
        { keys: "L", label: "Line tool" },
        { keys: "3", label: "Type a size" },
      ],
    },
  ]);
  // Three rows: "1 2", "L", then "3" on its own (not next to the others).
  assert.equal(
    html,
    '<section data-on-screen=""><h3>Design <span class="here">on screen</span></h3><dl>' +
      "<div><dt><kbd>1</kbd> <kbd>2</kbd></dt><dd>Type a size</dd></div>" +
      "<div><dt><kbd>L</kbd></dt><dd>Line tool</dd></div>" +
      "<div><dt><kbd>3</kbd></dt><dd>Type a size</dd></div>" +
      "</dl></section>",
  );
});
