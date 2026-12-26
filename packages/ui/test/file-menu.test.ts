// File ▾ (file-menu.ts, U0f2a): the sections listed by hand for Design and
// for a workspace with no entries, the entries' state read each time the
// menu opens, and the menu itself in a real DOM (happy-dom).
import { test } from "node:test";
import assert from "node:assert/strict";
import { EXPORT_STL_ID, fileMenu, fileSections, MORE_ID, NEW_ID, noExport, noNew, type FileMenuEntry, type FileMenuParts } from "../src/file-menu.ts";

const { Window } = await import("happy-dom");

/** The parts File ▾ is built from, logging each run; `entries` is what the workspace on screen offers. */
function parts(entries: FileMenuParts["entries"], where = "Design") {
  const ran: string[] = [];
  const entry = (id: string, label: string, off?: string): FileMenuEntry => ({ id, label, title: `${label}: tooltip`, off, run: () => ran.push(id) });
  return { ran, entry, parts: { open: entry("open", "Open…"), save: entry("file-save", "Save"), where: () => where, entries } satisfies FileMenuParts };
}

/** Each section as [id, label, icon, off] rows. */
const rows = (p: FileMenuParts) => fileSections(p).map((s) => s.items.map((i) => [i.id, i.label, i.icon, i.off ?? null]));

test("hand-listed: Design's File ▾ is New and Open…, then Save, then Export STL, each group its own and each entry with its icon", () => {
  const { entry, parts: p } = parts(() => ({ new: entry("start-fresh", "New"), exports: [entry("file-export-stl", "Export STL")] }));
  assert.deepEqual(rows(p), [
    [
      ["start-fresh", "New", "new", null],
      ["open", "Open…", "open", null],
    ],
    [["file-save", "Save", "save", null]],
    [["file-export-stl", "Export STL", "mesh", null]],
  ]);
  // The workspace's tooltip and off state pass through as they are.
  const { entry: e2, parts: p2 } = parts(() => ({ new: e2("start-fresh", "New", "New: nothing to clear, the design is already empty."), exports: [e2("file-export-stl", "Export STL", "There is no body to download.")] }));
  const [first, , second] = fileSections(p2);
  assert.equal(first.items[0].off, "New: nothing to clear, the design is already empty.");
  assert.equal(first.items[0].title, "New: tooltip");
  assert.equal(second.items[0].off, "There is no body to download.");
});

test("hand-listed: on a phone the exports come first, then New, Open…, Save (SL #648: the sheet's fold)", () => {
  const { entry, parts: p } = parts(() => ({ new: entry("start-fresh", "New"), exports: [entry("file-export-stl", "Export STL"), entry("slice-for-printing", "Slice for printing")] }));
  const phoneRows = fileSections(p, true).map((s) => s.items.map((i) => i.id));
  assert.deepEqual(phoneRows, [["file-export-stl", "slice-for-printing"], ["start-fresh", "open", "file-save"]]);
  // Wide, the order is as ever: the project's items, then the exports.
  assert.deepEqual(fileSections(p, false).map((s) => s.items.map((i) => i.id)), [["start-fresh", "open"], ["file-save"], ["file-export-stl", "slice-for-printing"]]);
});

test("a workspace with no entries still lists New and Export STL, off and saying why, by its name", () => {
  const { parts: p } = parts(() => null, "Slice");
  assert.deepEqual(rows(p), [
    [
      [NEW_ID, "New", "new", "New: Slice has nothing to clear yet. New clears the design in DesignLab."],
      ["open", "Open…", "open", null],
    ],
    [["file-save", "Save", "save", null]],
    [[EXPORT_STL_ID, "Export STL", "mesh", "Export STL: Slice has nothing to export yet. DesignLab exports its bodies as STL."]],
  ]);
  // So do entries that leave one out, or list no exports.
  const { entry, parts: q } = parts(() => ({ exports: [] }), "VideoLab");
  assert.equal(fileSections(q)[0].items[0].off, noNew("VideoLab"));
  assert.equal(fileSections(q)[2].items[0].off, noExport("VideoLab"));
  assert.equal(entry("x", "X").off, undefined);
});

test("in a real DOM: each opening reads the entries afresh, an entry runs once, an off one never", () => {
  const window = new Window();
  const doc = window.document as unknown as Document;
  let fresh = true;
  const { ran, entry, parts: p } = parts(() => ({ new: entry("start-fresh", "New", fresh ? "New: nothing to clear." : undefined), exports: [entry("file-export-stl", "Export STL")] }));
  const m = fileMenu(doc, p);
  doc.body.append(m.element);
  assert.equal(m.button.id, "file-menu");
  assert.equal(m.button.textContent, "File ▾");
  assert.match(m.button.title, /^File: /, "the tooltip starts with its words");
  m.button.click();
  const item = (id: string) => doc.getElementById(id)!;
  assert.deepEqual([...m.menu.querySelectorAll("[role=menuitem]")].map((b) => b.id), ["start-fresh", "open", "file-save", "file-export-stl"]);
  assert.equal(item("start-fresh").getAttribute("aria-disabled"), "true");
  assert.equal(item("start-fresh").title, "New: nothing to clear.");
  item("start-fresh").click();
  assert.deepEqual(ran, [], "off: nothing runs");
  m.close();
  fresh = false; // something drawn meanwhile
  m.button.click();
  assert.equal(item("start-fresh").getAttribute("aria-disabled"), null, "read again on opening");
  item("start-fresh").click();
  assert.deepEqual(ran, ["start-fresh"]);
  assert.equal(m.isOpen, false, "a choice closes it");
  for (const id of ["open", "file-save", "file-export-stl"]) {
    m.button.click();
    item(id).click();
  }
  assert.deepEqual(ran, ["start-fresh", "open", "file-save", "file-export-stl"]);
  // Every item has its icon before its words.
  m.button.click();
  assert.deepEqual([...m.menu.querySelectorAll("[role=menuitem] svg.icon")].map((s) => s.getAttribute("data-icon")), ["new", "open", "save", "mesh"]);
  window.happyDOM.close();
});

test("an item runs the entry on screen when it is chosen, not the one there when the menu opened (issue #323)", () => {
  // The monkey opened File ▾, then a project file (every workspace mounted
  // afresh), then chose New: the menu still ran the old mount's New, whose
  // dialog had left the page, and showModal threw.
  const window = new Window();
  const doc = window.document as unknown as Document;
  const now = { mount: "old", sketching: false, design: true };
  const { ran, entry, parts: base } = parts(() => null);
  // Each mount's entries keep Design's ids but run their own mount's code.
  const mine = (id: string, label: string, off?: string): FileMenuEntry => ({ ...entry(id, label, off), run: () => ran.push(`${now.mount} ${id}`) });
  const p: FileMenuParts = {
    ...base,
    entries: () =>
      now.design ? { new: mine("start-fresh", "New", now.sketching ? "New: finish or cancel the sketch first." : undefined), exports: [mine("file-export-stl", "Export STL")] } : null,
  };
  const m = fileMenu(doc, p);
  doc.body.append(m.element);
  const choose = (id: string, meanwhile: () => void) => {
    m.button.click();
    meanwhile();
    doc.getElementById(id)!.click();
  };
  choose("start-fresh", () => (now.mount = "new")); // a project opened while the menu was open
  assert.deepEqual(ran, ["new start-fresh"], "the new mount's New runs");
  choose("file-export-stl", () => (now.mount = "newer"));
  assert.deepEqual(ran, ["new start-fresh", "newer file-export-stl"], "and its Export STL");
  // Off by the time it is chosen (a sketch started meanwhile): nothing runs.
  choose("start-fresh", () => (now.sketching = true));
  // Gone by the time it is chosen (a workspace with no entries on screen): nothing runs.
  now.sketching = false;
  choose("file-export-stl", () => (now.design = false));
  assert.deepEqual(ran, ["new start-fresh", "newer file-export-stl"]);
  // Open and Save are the shell's and run as ever.
  choose("open", () => (now.mount = "last"));
  assert.deepEqual(ran.at(-1), "open");
  window.happyDOM.close();
});

/** The section holding item `id`. */
const groupOf = (p: FileMenuParts, id: string, phone = false) => fileSections(p, phone).find((s) => s.items.some((i) => i.id === id));

test("Save As… is listed after Save when the shell gives it, runs as the shell's own, and is left out when it isn't given", () => {
  const { ran, entry, parts: p } = parts(() => null);
  assert.deepEqual(groupOf(p, "file-save")!.items.map((i) => i.id), ["file-save"]); // alone without it
  const items = groupOf({ ...p, saveAs: entry("file-save-as", "Save As…") }, "file-save")!.items;
  assert.deepEqual(items.map((i) => [i.id, i.label, i.icon]), [["file-save", "Save", "save"], ["file-save-as", "Save As…", "save-as"]]);
  items[1].run();
  assert.deepEqual(ran, ["file-save-as"]);
});

test("Save as plain JSON… and Print log… are under More, run as the shell's own, and More is left out when neither is given", () => {
  const { ran, entry, parts: p } = parts(() => null);
  assert.equal(fileSections(p).some((s) => s.fold), false, "nothing to fold: no More");
  const rare = { ...p, saveAs: entry("file-save-as", "Save As…"), printLog: entry("file-print-log", "Print log…"), savePlain: entry("file-save-plain", "Save as plain JSON…") };
  const more = fileSections(rare).at(-1)!;
  assert.equal(more.fold?.id, MORE_ID);
  assert.deepEqual(more.items.map((i) => [i.id, i.icon]), [["file-print-log", "log"], ["file-save-plain", "code"]]);
  for (const i of more.items) i.run();
  assert.deepEqual(ran, ["file-print-log", "file-save-plain"]);
  assert.deepEqual(fileSections({ ...rare, printLog: undefined }).at(-1)!.items.map((i) => i.id), ["file-save-plain"]);
});

/** Every entry the shell can give, with Design's four exports. */
function full() {
  const made = parts(() => null);
  const e = made.entry;
  const p: FileMenuParts = {
    ...made.parts,
    projects: e("file-projects", "Projects in this browser…"),
    myDesigns: e("file-my-designs", "My designs in my account…"),
    versions: e("file-versions", "Earlier versions…"),
    printLog: e("file-print-log", "Print log…"),
    share: e("file-share", "Share a link…"),
    publish: e("file-publish", "Publish to the library…"),
    live: e("file-live", "Design live with others…"),
    saveAs: e("file-save-as", "Save As…"),
    savePlain: e("file-save-plain", "Save as plain JSON…"),
    entries: () => ({ new: e("start-fresh", "New"), exports: [e("file-export-stl", "Export STL"), e("file-export-mesh", "Export 3MF or OBJ…"), e("file-save-picture", "Save picture (PNG)"), e("file-slice-print", "Slice for printing")] }),
  };
  return { ...made, parts: p };
}

test("hand-listed: the whole menu in its groups, wide and on a phone, each group named; no two entries share an icon", () => {
  const { entry, parts: p } = full();
  const groups = (phone: boolean) => fileSections(p, phone).map((s) => [s.fold?.label ?? s.label, ...s.items.map((i) => i.id)]);
  const exports = ["Export", "file-export-stl", "file-export-mesh", "file-save-picture", "file-slice-print"];
  const share = ["Share", "file-share", "file-publish", "file-live"];
  const more = ["More", "file-print-log", "file-save-plain"];
  assert.deepEqual(groups(false), [["Open", "start-fresh", "open", "file-projects", "file-my-designs", "file-versions"], ["Save", "file-save", "file-save-as"], exports, share, more]);
  assert.deepEqual(groups(true), [exports, ["Open and save", "start-fresh", "open", "file-save", "file-save-as"], ["Your projects", "file-projects", "file-my-designs", "file-versions"], share, more]);
  const icons = fileSections(p).flatMap((s) => s.items.map((i) => i.icon));
  assert.equal(new Set(icons).size, icons.length, `every entry its own icon: ${icons.join(", ")}`);
  // The home screen lists the same projects and more: shown in the list's place, never a second way in beside it.
  const withHome = fileSections({ ...p, home: entry("file-home", "Projects in this browser…") }).flatMap((s) => s.items.map((i) => i.id));
  assert.ok(withHome.includes("file-home") && !withHome.includes("file-projects"));
});

test("More in a real DOM: closed as the menu opens, its items out of the arrows' way; a click, Enter's click and the arrow keys open and close it in place", () => {
  const window = new Window();
  const doc = window.document as unknown as Document;
  const { ran, parts: p } = full();
  const m = fileMenu(doc, p);
  doc.body.append(m.element);
  const key = (k: string) => (doc.activeElement ?? m.button).dispatchEvent(new window.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }) as unknown as Event);
  const at = () => (doc.activeElement as HTMLElement).id;
  const hidden = () => (doc.getElementById("file-print-log")!.closest("[hidden]") !== null);
  m.open(true);
  const more = () => doc.getElementById(MORE_ID)!;
  assert.deepEqual([more().getAttribute("aria-expanded"), hidden()], ["false", true]);
  key("End");
  assert.equal(at(), MORE_ID, "End is the last row that shows");
  more().click();
  assert.deepEqual([more().getAttribute("aria-expanded"), hidden(), m.isOpen], ["true", false, true], "a click opens it and the menu stays");
  key("ArrowDown");
  assert.equal(at(), "file-print-log");
  key("ArrowLeft");
  assert.deepEqual([at(), hidden()], [MORE_ID, true], "ArrowLeft closes it, back on its row");
  key("ArrowRight");
  assert.deepEqual([at(), hidden()], ["file-print-log", false], "ArrowRight opens it onto its first item");
  key("End");
  assert.equal(at(), "file-save-plain");
  (doc.activeElement as HTMLElement).click();
  assert.deepEqual(ran, ["file-save-plain"]);
  assert.equal(m.isOpen, false, "a choice closes the menu");
  m.open();
  assert.equal(hidden(), true, "closed again the next time");
  window.happyDOM.close();
});

test("an entry's key shows at its item's right; an entry without one has none (missing-basics audit: Ctrl+S, Ctrl+O)", () => {
  const { entry, parts: p } = parts(() => null);
  const keyed = { ...p, open: { ...entry("open", "Open…"), key: "Ctrl+O" }, save: { ...entry("file-save", "Save"), key: "Ctrl+S" } };
  assert.deepEqual(fileSections(keyed).slice(0, 2).flatMap((s) => s.items).map((i) => [i.id, i.key ?? null]), [[NEW_ID, null], ["open", "Ctrl+O"], ["file-save", "Ctrl+S"]]);
  // Without keys nothing is shown: the field is left out, not set to an empty word.
  assert.deepEqual(fileSections(p).slice(0, 2).flatMap((s) => s.items).map((i) => "key" in i), [false, false, false]);
});

test("the open project's name is at the menu's head, as it is each time it opens; no name given, no head", () => {
  const window = new Window();
  const doc = window.document as unknown as Document;
  let name = "Bracket";
  const menu = fileMenu(doc, { ...parts(() => null).parts, project: () => name });
  doc.body.append(menu.element);
  menu.open();
  const head = () => menu.menu.querySelector(".menu-button-title");
  assert.equal(menu.menu.firstElementChild, head());
  assert.equal(head()!.textContent, "Bracket");
  assert.equal(head()!.getAttribute("role"), null, "words, not something to choose");
  menu.close();
  name = "Bracket v2";
  menu.open();
  assert.equal(head()!.textContent, "Bracket v2");
  const plain = fileMenu(doc, parts(() => null).parts);
  doc.body.append(plain.element);
  plain.open();
  assert.equal(plain.menu.querySelector(".menu-button-title"), null);
  window.happyDOM.close();
});
