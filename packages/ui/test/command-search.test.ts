// The command search box (command-search.ts, the S key): the matching worked
// by hand, and the box in a real DOM (happy-dom): typing narrows, the arrows
// move, Enter runs the marked command, an off one never runs, Escape and a
// press outside close it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { commandSays, commandSearch, matchCommands, shellCommands, type Command } from "../src/command-search.ts";

const { Window } = await import("happy-dom");

const ran: string[] = [];
const cmd = (id: string, label: string, off?: string): Command => ({ id, label, off, run: () => void ran.push(id) });
const COMMANDS = [cmd("sketch", "Create sketch"), cmd("extrude", "Extrude"), cmd("move", "Move"), cmd("fillet", "Fillet", "Fillet is coming soon"), cmd("remove", "Remove body")];

test("matching by hand: every word somewhere in the name, any case; names starting with the query first", () => {
  const ids = (q: string) => matchCommands(COMMANDS, q).map((c) => c.id);
  assert.deepEqual(ids(""), ["sketch", "extrude", "move", "remove", "fillet"], "nothing typed: those that can run, in order, then the off one");
  assert.deepEqual(ids("   "), ["sketch", "extrude", "move", "remove", "fillet"]);
  // "mo": in "Move" (at the start) and "Remove body" (inside): Move first.
  assert.deepEqual(ids("mo"), ["move", "remove"]);
  assert.deepEqual(ids("MO"), ["move", "remove"], "any case");
  // Two words, both needed, in any order: "body re" is only "Remove body".
  assert.deepEqual(ids("body re"), ["remove"]);
  assert.deepEqual(ids("ske crea"), ["sketch"]);
  assert.deepEqual(ids("zzz"), []);
  // "e": in every name but "Fillet"? No: Fillet has an e too. All five, "Extrude" (starting so) first.
  assert.deepEqual(ids("e"), ["extrude", "sketch", "move", "fillet", "remove"]);
});

function page() {
  const window = new Window({ url: "https://example.org/" });
  const doc = window.document as unknown as Document;
  const key = (k: string) => doc.getElementById("command-search-input")!.dispatchEvent(new window.KeyboardEvent("keydown", { key: k, bubbles: true }) as unknown as Event);
  const type = (t: string) => {
    const input = doc.getElementById("command-search-input") as HTMLInputElement;
    input.value = t;
    input.dispatchEvent(new window.Event("input") as unknown as Event);
  };
  const rows = () => [...doc.querySelectorAll("#command-search-list li")].map((li) => `${li.textContent}${li.getAttribute("aria-selected") === "true" ? " *" : ""}`);
  return { doc, window, key, type, rows };
}

test("the box: opens focused with every command, narrows as typed, the arrows move, Enter runs the marked one and closes", () => {
  ran.length = 0;
  const { doc, key, type, rows } = page();
  const box = commandSearch(doc, () => COMMANDS);
  box.open();
  assert.equal(box.isOpen, true);
  assert.equal(doc.activeElement?.id, "command-search-input");
  assert.deepEqual(rows(), ["Create sketch *", "Extrude", "Move", "Remove body", "FilletFillet is coming soon"]);
  type("mo");
  assert.deepEqual(rows(), ["Move *", "Remove body"]);
  key("ArrowDown");
  assert.deepEqual(rows(), ["Move", "Remove body *"]);
  key("ArrowDown"); // wraps round
  assert.deepEqual(rows(), ["Move *", "Remove body"]);
  key("ArrowUp");
  key("Enter");
  assert.deepEqual(ran, ["remove"]);
  assert.equal(box.isOpen, false);
  assert.equal(doc.querySelector(".command-search"), null);
});

test("an off command is listed but never runs (the first runnable one is marked); nothing matching says so", () => {
  ran.length = 0;
  const { doc, key, type, rows } = page();
  const box = commandSearch(doc, () => COMMANDS);
  box.open();
  type("fil");
  assert.deepEqual(rows(), ["FilletFillet is coming soon *"]);
  key("Enter");
  assert.deepEqual(ran, [], "an off command never runs");
  assert.equal(box.isOpen, true);
  (doc.querySelector("#command-search-list li") as HTMLElement).click();
  assert.deepEqual(ran, [], "nor by a click");
  type("e");
  assert.equal(rows()[0], "Extrude *", "the first that can run is marked");
  type("nothing like it");
  assert.deepEqual(rows(), []);
  assert.equal(doc.querySelector(".command-search-none")!.textContent, "Nothing found for “nothing like it”. Try a simpler word, like move, copy or box.");
});

test("Escape and a press outside close it, running nothing; the commands are read afresh at each open", (t) => {
  let clock = 0;
  t.mock.method(performance, "now", () => clock);
  ran.length = 0;
  const { doc, window, key } = page();
  let list = COMMANDS.slice(0, 1);
  const box = commandSearch(doc, () => list);
  box.open();
  key("Escape");
  assert.equal(box.isOpen, false);
  list = COMMANDS;
  box.open();
  assert.equal(doc.querySelectorAll("#command-search-list li").length, 5);
  clock += 1000; // past the tail of the press that opened it (backdrop.ts)
  const layer = doc.querySelector(".command-search")!;
  layer.dispatchEvent(new window.PointerEvent("pointerdown", { bubbles: true }) as unknown as Event);
  assert.equal(box.isOpen, true, "still there while the finger is down, or the tap's click would land on what is behind (C5-2)");
  layer.dispatchEvent(new window.MouseEvent("click", { bubbles: true }) as unknown as Event);
  assert.equal(box.isOpen, false);
  assert.deepEqual(ran, []);
});

test("issue #523: a press on a dimmed row keeps the focus in the box, so Escape still closes it", () => {
  ran.length = 0;
  const { doc, window, key, type } = page();
  const box = commandSearch(doc, () => COMMANDS);
  box.open();
  type("fillet");
  const row = doc.querySelector("#command-search-list li") as HTMLElement;
  // The browser moves the focus on a mousedown unless it is prevented: a row must prevent it.
  const down = new window.MouseEvent("mousedown", { bubbles: true, cancelable: true }) as unknown as Event;
  row.dispatchEvent(down);
  assert.equal(down.defaultPrevented, true, "a press on a row would take the focus out of the box");
  // Should the focus have gone anyway (a touch), the click on the off row puts it back.
  (doc.activeElement as HTMLElement).blur();
  row.click();
  assert.deepEqual(ran, []);
  assert.equal(doc.activeElement?.id, "command-search-input");
  key("Escape");
  assert.equal(box.isOpen, false);
});

test("issue #523: the shell's commands (Undo, Save…) are listed after the workspace's, read at each open", () => {
  ran.length = 0;
  const { doc, type, rows } = page();
  let undoOff: string | undefined = "Nothing to undo";
  shellCommands(doc, () => [cmd("undo", "Undo", undoOff), cmd("save", "Save")]);
  const box = commandSearch(doc, () => COMMANDS.slice(0, 2));
  box.open();
  assert.deepEqual(rows(), ["Create sketch *", "Extrude", "Save", "UndoNothing to undo"]);
  box.close();
  undoOff = undefined;
  box.open();
  type("und");
  assert.deepEqual(rows(), ["Undo *"]);
  box.close();
});

test("the box is modal (accessibility pass 2026-11-11): Tab never leaves it for the page behind, and the list is named", () => {
  const { doc, window } = page();
  const box = commandSearch(doc, () => COMMANDS);
  box.open();
  const tab = new window.KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }) as unknown as Event;
  doc.getElementById("command-search-input")!.dispatchEvent(tab);
  // A browser moves the focus on a Tab only when nothing prevented it: here the box prevents it, so the focus stays put.
  assert.equal(tab.defaultPrevented, true, "Tab is kept in the box");
  assert.equal(box.isOpen, true);
  assert.equal(doc.getElementById("command-search-list")!.getAttribute("aria-label"), "Commands");
  box.close();
});

test("a command runs as the workspace has it when it is run, not as it was when the box opened: an Open that remounts Design under the open box never runs the old Design's closure (SL #891)", () => {
  const { doc } = page();
  const calls: string[] = [];
  // The first Design's Rotate, then the Design mounted afresh by an Open while the box stays open: same id, a new closure.
  let mount = "old";
  const rotateOf = (m: string): Command => ({ id: "rotate", label: "Rotate", run: () => void calls.push(`rotate on ${m}`) });
  let gone = false;
  const box = commandSearch(doc, () => [rotateOf(mount), ...(gone ? [] : [{ id: "extrude", label: "Extrude", run: () => void calls.push(`extrude on ${mount}`) }])]);
  box.open();
  mount = "new";
  (doc.getElementById("command-search-rotate") as HTMLElement).click();
  assert.deepEqual(calls, ["rotate on new"], "the new Design's Rotate, never the old one's");
  // A command the workspace no longer has runs nothing; the box shows the list as it is now.
  box.open();
  gone = true;
  (doc.getElementById("command-search-extrude") as HTMLElement).click();
  assert.deepEqual(calls, ["rotate on new"]);
  assert.equal(box.isOpen, true, "the box stays, showing what can be run now");
  assert.equal(doc.getElementById("command-search-extrude"), null);
  box.close();
});

test("nothing matching is heard: the line is a status that is there from the start, its words coming and going (bug-reports #52)", () => {
  const { doc, type } = page();
  commandSearch(doc, () => COMMANDS).open();
  const line = doc.querySelector<HTMLElement>(".command-search-none")!;
  assert.deepEqual([line.getAttribute("role"), line.hidden, line.textContent], ["status", false, ""]);
  type("zzz");
  assert.equal(line.textContent, "Nothing found for “zzz”. Try a simpler word, like move, copy or box.");
  type("mo");
  assert.equal(line.textContent, "");
});

test("other words by hand: found by a word's start from two letters on, after the names, the ones that can run first, saying what to do", () => {
  const LIST: Command[] = [
    { ...cmd("hole", "Hole", "Hole is expected late 2027"), note: "Late 2027", also: [{ words: "drill" }] },
    { ...cmd("fillet", "Fillet", "Fillet is expected mid 2027"), note: "Mid 2027", also: [{ words: "round smooth" }] },
    { ...cmd("sketch", "Create sketch"), also: [{ words: "hole drill", says: "Draw a circle." }, { words: "draw line" }] },
    { ...cmd("ball", "Sphere"), also: [{ words: "round ball" }] },
    { ...cmd("text", "Text", "No text tool yet"), also: [{ words: "letters" }], onlySearched: true },
  ];
  const ids = (q: string) => matchCommands(LIST, q).map((c) => c.id);
  assert.deepEqual(ids("hole"), ["sketch", "hole"], "what does the job now, then the tool not made yet");
  assert.deepEqual(ids("drill"), ["sketch", "hole"], "by other words: the one that can run first");
  assert.deepEqual(ids("round"), ["ball", "fillet"]);
  assert.deepEqual(ids("Rou"), ["ball", "fillet"], "a word's start, any case");
  assert.deepEqual(ids("ound"), [], "never the middle of an other word");
  assert.deepEqual(ids("draw a hole"), ["sketch"], "every word needed, the little ones aside");
  assert.deepEqual(ids("make a hole"), ["sketch", "hole"]);
  assert.deepEqual(ids("a"), ["sketch"], "one letter: names only (Create)");
  assert.deepEqual(ids("fil"), ["fillet"], "a tool not made yet is found by its name");
  assert.deepEqual(ids(""), ["sketch", "ball"], "neither an answer nor a tool not made yet is in the whole list");
  // Off for now, not for good: its own name still comes first.
  const NOW: Command[] = [{ ...cmd("spin", "Rotate"), also: [{ words: "move" }] }, cmd("move", "Move", "Pick a body first")];
  assert.deepEqual(matchCommands(NOW, "move").map((c) => c.id), ["move", "spin"]);
  assert.deepEqual(ids("letters"), ["text"]);
  // What it says: the entry's own words for the word typed, nothing when its name was typed.
  assert.equal(commandSays(LIST[2], "hole"), "Draw a circle.");
  assert.equal(commandSays(LIST[2], "make a hole"), "Draw a circle.");
  assert.equal(commandSays(LIST[2], "line"), "");
  assert.equal(commandSays(LIST[2], "sketch"), "");
});

test("a row's words: a tool not made yet waits to be typed for, then says why whole under its name and when at its right", () => {
  const { doc, type } = page();
  const box = commandSearch(doc, () => [{ ...cmd("fillet", "Fillet", "Fillet is expected mid 2027: it will round edges."), note: "Mid 2027" }, { ...cmd("sketch", "Create sketch"), icon: "sketch", also: [{ words: "hole", says: "Draw a circle." }] }]);
  box.open();
  const rows = () => [...doc.querySelectorAll("#command-search-list li")];
  assert.deepEqual(rows().map((r) => r.textContent), ["Create sketch"]);
  assert.deepEqual(rows().map((r) => r.querySelectorAll(".command-search-icon svg").length), [1]);
  type("fillet");
  assert.deepEqual(rows().map((r) => r.textContent), ["FilletFillet is expected mid 2027: it will round edges.Mid 2027"]);
  assert.equal(rows()[0].hasAttribute("title"), false, "no tip over the words that are already there");
  type("hole");
  assert.deepEqual(rows().map((r) => r.textContent), ["Create sketchDraw a circle."]);
  box.close();
});
