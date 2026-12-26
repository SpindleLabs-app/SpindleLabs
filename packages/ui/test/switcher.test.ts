// DESIGN ▾ (switcher.ts, U0f2b): the button's words for each page, the
// ten items listed by hand with their notes, data and marks, and choosing
// in a real DOM (happy-dom).
import { test } from "node:test";
import assert from "node:assert/strict";
import { comingNote, LATER_ID, switcherLabel, workspaceSwitcher, type SwitcherEntry } from "../src/switcher.ts";

const { Window } = await import("happy-dom");

const ENTRIES: SwitcherEntry[] = [
  { id: "design", title: "Design", summary: "Parametric CAD", placeholder: false },
  { id: "render", title: "Render", summary: "Pictures of the part", placeholder: true },
  { id: "image", title: "Image", summary: "Edit pictures", placeholder: false },
];

test("hand-worked: the button names a workspace by its title, a workspace not listed by the name given, anything else by its id", () => {
  assert.equal(switcherLabel(ENTRIES, "design"), "Design");
  assert.equal(switcherLabel(ENTRIES, "render"), "Render");
  assert.equal(switcherLabel(ENTRIES, "video", { video: "Video" }), "Video");
  assert.equal(switcherLabel(ENTRIES, "elsewhere"), "elsewhere");
});

function made() {
  const window = new Window();
  const doc = window.document as unknown as Document;
  const bar = doc.createElement("nav");
  doc.body.append(bar);
  const chosen: string[] = [];
  const mark = workspaceSwitcher(bar, ENTRIES, (id) => chosen.push(id), { video: "Video" });
  const items = () => [...doc.querySelectorAll<HTMLButtonElement>("#workspace-menu-menu [role=menuitem]")];
  return { window, doc, bar, mark, chosen, items };
}

test("one button in place of the tabs, named for the first workspace until marked; its menu lists the ones that work in order, each with what it is for, then Coming later with the rest, closed", () => {
  const { bar, mark, items, doc, window } = made();
  assert.deepEqual([...bar.children].map((c) => c.className), ["menu-button workspace-menu"], "one button, no tabs");
  assert.equal(bar.querySelectorAll("[role=tab]").length, 0);
  assert.equal(mark.menu.button.textContent, "Design ▾");
  assert.equal(mark.menu.button.dataset.active, "design");
  mark.menu.button.click();
  // Each item: its words, its data-workspace, its window (and data-soon) for one not built yet, the one on screen current.
  const text = (b: Element, sel: string) => b.querySelector(sel)?.textContent ?? null;
  const rows = items().map((b) => [b.id, b.dataset.workspace, text(b, ".menu-button-name"), text(b, ".menu-button-detail"), text(b, ".menu-button-note"), "soon" in b.dataset, b.getAttribute("aria-current")]);
  assert.deepEqual(rows, [
    ["workspace-design", "design", "Design", "Draw and build parts", null, false, "true"],
    ["workspace-image", "image", "Image", "Edit photos and pictures", null, false, null],
    [LATER_ID, undefined, "Coming later", null, null, false, null],
    ["workspace-render", "render", "Render", "Make realistic pictures", "Late 2027", true, null],
  ]);
  assert.equal(items()[3].title, "Pictures of the part (expected late 2027)");
  assert.equal(items()[1].title, "Edit pictures");
  assert.equal(items()[3].getAttribute("aria-disabled"), null, "a placeholder is still chosen: its page says what it will do");
  // Closed until its row is pressed; open from the start when the one on screen is in it.
  const later = () => doc.getElementById(`${LATER_ID}-items`)!;
  assert.equal(later().hidden, true);
  items()[2].click();
  assert.equal(later().hidden, false);
  assert.equal(mark.menu.isOpen, true, "the menu stays open");
  mark.menu.close();
  mark("render");
  mark.menu.button.click();
  assert.equal(later().hidden, false, "the one on screen is in sight");
  assert.equal(items()[2].getAttribute("aria-expanded"), "true");
  window.happyDOM.close();
});

test("with every workspace working there is no Coming later row", () => {
  const window = new Window();
  const doc = window.document as unknown as Document;
  const bar = doc.createElement("nav");
  doc.body.append(bar);
  workspaceSwitcher(bar, ENTRIES.filter((e) => !e.placeholder), () => {}).menu.open();
  assert.equal(doc.getElementById(LATER_ID), null);
  assert.equal(doc.querySelectorAll("#workspace-menu-menu [role=menuitem]").length, 2);
  window.happyDOM.close();
});

test("choosing an item calls choose with its id and closes the menu; marking renames the button and moves the mark", () => {
  const { mark, chosen, items, window } = made();
  mark.menu.button.click();
  items()[1].click();
  assert.deepEqual(chosen, ["image"]);
  assert.equal(mark.menu.isOpen, false);
  // The shell marks the page it then shows.
  mark("image");
  assert.equal(mark.menu.button.textContent, "Image ▾");
  assert.equal(mark.menu.button.dataset.active, "image");
  assert.equal(mark.menu.button.title, "Go to another workspace", "what it does; which one is on screen is its label");
  assert.equal(mark.menu.menu.getAttribute("aria-label"), "Image");
  mark.menu.button.click();
  assert.deepEqual(items().filter((b) => b.getAttribute("aria-current") === "true").map((b) => b.dataset.workspace), ["image"]);
  mark.menu.close();
  // Video isn't listed (opened by its link): named on the button, nothing in the list current.
  mark("video");
  assert.equal(mark.menu.button.textContent, "Video ▾");
  mark.menu.button.click();
  assert.equal(items().filter((b) => b.getAttribute("aria-current") === "true").length, 0);
  window.happyDOM.close();
});
