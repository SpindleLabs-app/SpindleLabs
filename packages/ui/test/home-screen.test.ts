// The home screen (home-screen.ts, U6b): search, filter and the card worked out by hand, then the screen in a real DOM
// (happy-dom). The real app in Chromium: apps/fission/e2e/home.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { carryOnRow, filterRows, homeRows, homeScreen, listedRows, SHAPE_WAIT_MS, workspacesIn, type HomeParts, type HomeProject } from "../src/home-screen.ts";

const { Window } = await import("happy-dom");
const NOW = new Date(Date.UTC(2026, 10, 6, 12, 0, 0));
const MIN = 60_000;
const ago = (ms: number) => new Date(NOW.getTime() - ms);

// Four projects. Used last first by `touched`: Gear (5 min ago), Bracket (2 h), Lid (3 h, saved long before it was last opened),
// the unreadable one (store order only).
const kept: HomeProject[] = [
  { id: "b", name: "Bracket", modified: ago(10 * 60 * MIN), touched: ago(120 * MIN), works: ["design"] },
  { id: "g", name: "Gear Box", modified: ago(5 * MIN), touched: ago(5 * MIN), works: ["design", "slice"] },
  { id: "l", name: "Lid", modified: ago(30 * 60 * MIN), touched: ago(180 * MIN), works: [] },
  { id: "x", name: "x", modified: new Date(0), problem: "can't be read" },
];

test("hand-worked: rows come most recently used first, and the card offers the first readable one", () => {
  const rows = homeRows(kept, "b", NOW);
  // Used times: Gear 5 min, Bracket 120 min, Lid 180 min ago, the unreadable one at 1970: so g, b, l, x.
  assert.deepEqual(rows.map((r) => r.id), ["g", "b", "l", "x"]);
  assert.equal(rows[0].when, "Last used 5 minutes ago");
  assert.equal(rows[1].when, "Last used 2 hours ago"); // 120 min = 2 whole hours
  assert.equal(rows[1].open, true);
  assert.equal(carryOnRow(rows)?.id, "g");
  assert.equal(carryOnRow(rows.filter((r) => r.problem)), null);
  assert.equal(carryOnRow([]), null);
});

test("hand-worked: search is by name, ignoring case and spaces round it; the workspace filter keeps only projects with work in it", () => {
  const rows = homeRows(kept, null, NOW);
  assert.deepEqual(filterRows(rows, "", null).map((r) => r.id), ["g", "b", "l", "x"]);
  // "gear" is inside "Gear Box" only; " BOX " trims to "box", which is inside "Gear Box" only.
  assert.deepEqual(filterRows(rows, "gear", null).map((r) => r.id), ["g"]);
  assert.deepEqual(filterRows(rows, " BOX ", null).map((r) => r.id), ["g"]);
  assert.deepEqual(filterRows(rows, "zzz", null), []);
  // Design has work in Gear Box and Bracket; Slice only in Gear Box; Lid has none, so it is in no filter.
  assert.deepEqual(filterRows(rows, "", "design").map((r) => r.id), ["g", "b"]);
  assert.deepEqual(filterRows(rows, "", "slice").map((r) => r.id), ["g"]);
  assert.deepEqual(filterRows(rows, "b", "design").map((r) => r.id), ["g", "b"]); // "b" is in "Gear Box" and "Bracket"
  assert.deepEqual(filterRows(rows, "bra", "slice"), []);
  // The unreadable project's name is unknown, so no search matches it, even with its id's letter.
  assert.deepEqual(filterRows(rows, "x", null).map((r) => r.id), ["g"]);
  assert.deepEqual(workspacesIn(rows), ["design", "slice"]);
});

function setup(over: Partial<HomeParts> = {}) {
  const window = new Window();
  const doc = window.document as unknown as Document;
  const calls: string[] = [];
  let list = kept.map((p) => ({ ...p }));
  const parts: HomeParts = {
    list: async () => list,
    openId: () => "g",
    open: async (id) => void calls.push(`open ${id}`),
    remove: async (id) => (calls.push(`remove ${id}`), void (list = list.filter((p) => p.id !== id))),
    rename: async (id, name) => (calls.push(`rename ${id} ${name}`), void (list = list.map((p) => (p.id === id ? { ...p, name } : p)))),
    newProject: async () => void calls.push("new"),
    chooseFile: () => void calls.push("choose"),
    showGuide: () => void calls.push("guide"),
    workspaceTitle: (id) => id.toUpperCase(),
    now: () => NOW,
    ...over,
  };
  const home = homeScreen(doc, parts);
  const q = <T extends Element>(s: string) => doc.querySelector(s) as unknown as T;
  const click = (s: string) => (q<HTMLElement>(s).click(), new Promise((r) => setTimeout(r, 0)));
  /** Presses Rename or Delete in project `id`'s "…" menu. */
  const menu = async (id: string, act: "rename" | "delete") => {
    await click(`[data-id="${id}"] .home-more`);
    assert.deepEqual([...doc.querySelectorAll(`[data-id="${id}"] [role=menuitem]`)].map((b) => b.textContent), ["Rename", "Delete"]);
    await click(`[data-id="${id}"] [data-act="${act}"]`);
  };
  return { home, doc, calls, q, click, menu, parts, setList: (l: HomeProject[]) => (list = l) };
}
const names = (doc: Document) => [...doc.querySelectorAll(".home-row-name")].map((n) => n.textContent);

test("the screen shows the card, the list and the filter; search and filter narrow the list", async () => {
  const { home, doc, q } = setup();
  await home.show();
  assert.equal(home.shown, true);
  assert.match(q("#home-card").textContent!, /Carry on with.*Gear Box/);
  // Gear Box is open and on the card, so the list doesn't repeat it (clutter audit 2026-12-11: listed twice).
  assert.deepEqual(names(doc), ["Bracket", "Lid", "A project whose name can't be read"]);
  const search = q<HTMLInputElement>("#home-search");
  search.value = "lid";
  search.dispatchEvent(new (doc.defaultView as any).Event("input"));
  assert.deepEqual(names(doc), ["Lid"]);
  // Searched for by name, the open project is found like any other: a search that answers "No project matches" for it would mislead.
  search.value = "gear";
  search.dispatchEvent(new (doc.defaultView as any).Event("input"));
  assert.deepEqual(names(doc), ["Gear Box"]);
  assert.equal(q("#home-status").textContent, "");
  search.value = "nothing";
  search.dispatchEvent(new (doc.defaultView as any).Event("input"));
  assert.match(q("#home-status").textContent!, /No project matches/);
});

test("the card on the open project just goes back; New, Open file and the guide each do their one thing", async () => {
  const s = setup();
  await s.home.show();
  await s.click("#home-carry-on");
  assert.deepEqual(s.calls, []); // the open project: nothing to open
  assert.equal(s.home.shown, false);
  await s.home.show();
  await s.click("#home-new");
  assert.deepEqual(s.calls, ["new"]);
  assert.equal(s.home.shown, false);
  await s.home.show();
  await s.click("#home-open-file");
  await s.home.show();
  await s.home.show();
  // Upload STL is not offered: STL files can't be opened yet, and a button that opens the file picker only to refuse the file would pretend.
  assert.equal(s.doc.querySelector("#home-upload-stl"), null);
  await s.click("#home-guide");
  assert.deepEqual(s.calls, ["new", "choose", "guide"]);
});

test("Back is there only with something to go back to, by its name; New project is the one main button", async () => {
  // Nothing open, or an untouched empty design: no Back.
  const none = setup({ openId: () => null });
  await none.home.show();
  assert.equal(none.q<HTMLElement>("#home-close").hidden, true);
  const blank = setup({ openId: () => null, openName: () => null, list: async () => [] });
  await blank.home.show();
  assert.equal(blank.q<HTMLElement>("#home-close").hidden, true);
  assert.deepEqual([...blank.doc.querySelectorAll("#home .home-main")].map((b) => b.id), ["home-new"]);
  // The open project's name from the list, or from the shell for one not kept yet.
  const open = setup();
  await open.home.show();
  assert.equal(open.q("#home-close").textContent, "Back to Gear Box");
  let name = "New bracket";
  const fresh = setup({ openId: () => null, openName: () => name });
  await fresh.home.show();
  assert.equal(fresh.q("#home-close").textContent, "Back to New bracket");
  assert.equal(fresh.q<HTMLElement>("#home-close").hidden, false);
  await fresh.click("#home-close");
  assert.deepEqual([fresh.calls, fresh.home.shown], [[], false]);
  name = "";
  await fresh.home.show();
  assert.equal(fresh.q("#home-close").textContent, "Back to Untitled");
});

test("the open project is listed once: on the card, not again in the list; a project only on the card that isn't open keeps its row (Rename, Delete)", async () => {
  // Only the open project, on the card: an empty list says nothing (not "No project matches") and the card still offers it.
  const only = setup({ list: async () => kept.filter((p) => p.id === "g") });
  await only.home.show();
  assert.match(only.q("#home-card").textContent!, /Gear Box/);
  assert.deepEqual(names(only.doc), []);
  assert.equal(only.q("#home-status").textContent, "");
  // Nothing open (a fresh tab): the card offers Gear Box to open, and its row stays for Rename and Delete.
  const none = setup({ openId: () => null });
  await none.home.show();
  assert.match(none.q("#home-carry-on").textContent!, /Open and carry on/);
  assert.deepEqual(names(none.doc), ["Gear Box", "Bracket", "Lid", "A project whose name can't be read"]);
  assert.equal(none.doc.querySelector('[data-id="g"] .home-more') !== null, true, "Gear Box's row keeps its menu (Rename, Delete)");
  // Bracket open but Gear Box used last: the card is Gear Box's, so Bracket's row stays (open now) and nothing is hidden.
  const other = setup({ openId: () => "b" });
  await other.home.show();
  assert.deepEqual(names(other.doc), ["Gear Box", "Bracket", "Lid", "A project whose name can't be read"]);
});

test("hand-worked: listedRows drops only the open project the card shows, and only with no search or filter", () => {
  const rows = homeRows(kept, "g", NOW);
  // g is most recent and readable, so it is the card's; open, so it leaves the list.
  assert.deepEqual(listedRows(rows, "", null).map((r) => r.id), ["b", "l", "x"]);
  assert.deepEqual(listedRows(rows, "gear", null).map((r) => r.id), ["g"]);
  assert.deepEqual(listedRows(rows, "", "slice").map((r) => r.id), ["g"]);
  // b open: the card is still g's (most recent), not open, so every row stays.
  assert.deepEqual(listedRows(homeRows(kept, "b", NOW), "", null).map((r) => r.id), ["g", "b", "l", "x"]);
  assert.deepEqual(listedRows(homeRows(kept, null, NOW), "", null).map((r) => r.id), ["g", "b", "l", "x"]);
});

test("Open on another project opens it and closes the screen; a refusal says why and stays", async () => {
  let refuse = false;
  const s = setup({ open: async (id) => (refuse ? Promise.reject(new Error("it can't be read")) : void s.calls.push(`open ${id}`)) });
  await s.home.show();
  refuse = true;
  await s.click('[data-id="b"] .home-open');
  assert.equal(s.home.shown, true);
  assert.match(s.q("#home-status").textContent!, /It can't be read/);
  refuse = false;
  await s.click('[data-id="b"] .home-open');
  assert.deepEqual(s.calls, ["open b"]);
  assert.equal(s.home.shown, false);
});

test("Delete asks first and Keep it deletes nothing; the open project and an unreadable one get no Rename or Delete", async () => {
  const s = setup();
  await s.home.show();
  // The open project leaves the list while on the card; found by a search, its row still has no Rename or Delete.
  const search = s.q<HTMLInputElement>("#home-search");
  search.value = "gear";
  search.dispatchEvent(new (s.doc.defaultView as any).Event("input"));
  assert.equal(s.doc.querySelector('[data-id="g"] .home-open') !== null, true, "Gear Box found");
  assert.equal(s.doc.querySelector('[data-id="g"] .home-more'), null);
  search.value = "";
  search.dispatchEvent(new (s.doc.defaultView as any).Event("input"));
  assert.equal(s.doc.querySelector('[data-id="x"] .home-more'), null);
  assert.notEqual(s.doc.querySelector('[data-id="x"] .home-open'), null, "it may still open");
  await s.menu("b", "delete");
  assert.match(s.q('[data-id="b"] .home-row-question').textContent!, /Delete “Bracket” from this browser\? This can't be undone\./);
  assert.equal(s.doc.querySelector('[data-id="b"] .home-open'), null, "the question takes the row's place");
  assert.ok(s.doc.activeElement?.classList.contains("home-keep"), "the safe answer has the focus");
  await s.click('[data-id="b"] .home-keep');
  assert.deepEqual(s.calls, []);
  assert.ok(s.doc.activeElement?.classList.contains("home-more"), "the row is back, the focus on its menu");
  await s.menu("b", "delete");
  s.doc.activeElement!.dispatchEvent(new (s.doc.defaultView as any).KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  assert.equal(s.home.shown, true, "Escape answers the question, not the screen");
  assert.notEqual(s.doc.querySelector('[data-id="b"] .home-open'), null);
  await s.menu("b", "delete");
  await s.click('[data-id="b"] .home-delete-sure');
  assert.deepEqual(s.calls, ["remove b"]);
  assert.deepEqual(names(s.doc), ["Lid", "A project whose name can't be read"]); // Gear Box is on the card
});

test("Rename saves the typed name; a refusal says why and the old name stays", async () => {
  let refuse = true;
  const s = setup({ rename: async (id, name) => (refuse ? Promise.reject(new Error("a project needs a name")) : void s.calls.push(`rename ${id} ${name}`)) });
  await s.home.show();
  await s.menu("l", "rename");
  const box = s.q<HTMLInputElement>('[data-id="l"] .home-rename-box');
  assert.equal(box.value, "Lid");
  assert.equal(box.maxLength, 100);
  box.value = "";
  await s.click('[data-id="l"] .home-rename-ok');
  assert.match(s.q("#home-status").textContent!, /needs a name/);
  assert.equal(s.q("#home-status").classList.contains("bad"), true);
  refuse = false;
  await s.menu("l", "rename");
  const again = s.q<HTMLInputElement>('[data-id="l"] .home-rename-box');
  again.value = "Lid 2";
  // The Enter that takes a Japanese word is not the name's (private bug-reports #50).
  again.dispatchEvent(new (s.doc.defaultView as unknown as typeof globalThis).KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true }));
  assert.deepEqual(s.calls, []);
  await s.click('[data-id="l"] .home-rename-ok');
  assert.deepEqual(s.calls, ["rename l Lid 2"]);
});

test("a list that can't be read says so, still offers New and Open file; no projects says that", async () => {
  const bad = setup({ list: async () => Promise.reject(new Error("storage is off")) });
  await bad.home.show();
  assert.match(bad.q("#home-status").textContent!, /can't be listed \(storage is off\)/);
  assert.equal(bad.q("#home-card").hidden, true);
  await bad.click("#home-new");
  assert.deepEqual(bad.calls, ["new"]);
  const none = setup({ list: async () => [] });
  await none.home.show();
  assert.match(none.q("#home-status").textContent!, /Nothing is kept/);
  assert.equal(none.q("#home-filter").hidden, true);
});

test("Escape goes back to the project and the key never reaches the app's shortcuts", async () => {
  const s = setup();
  await s.home.show();
  let reached = false;
  s.doc.addEventListener("keydown", () => (reached = true));
  const Event = (s.doc.defaultView as any).KeyboardEvent;
  s.q("#home-search").dispatchEvent(new Event("keydown", { key: "e", bubbles: true }));
  assert.equal(reached, false);
  s.q("#home-search").dispatchEvent(new Event("keydown", { key: "Escape", bubbles: true }));
  assert.equal(s.home.shown, false);
});

test("a key typed after a press on an empty part of the screen (the focus on the page's body) never reaches the design behind it", async () => {
  // Bug hunt 2026-11-18 D-1: a press on the picture or empty space moves the focus to <body>, so Ctrl+Z, Delete or E went to
  // the app's document shortcuts behind the screen (a step undone or a body deleted unseen, and autosaved).
  const s = setup();
  const app = s.doc.createElement("main");
  s.doc.body.prepend(app);
  await s.home.show();
  const reached: string[] = [];
  s.doc.addEventListener("keydown", (e) => reached.push((e as KeyboardEvent).key));
  const Event = (s.doc.defaultView as any).KeyboardEvent;
  for (const key of ["z", "Delete", "e"]) s.doc.body.dispatchEvent(new Event("keydown", { key, ctrlKey: key === "z", bubbles: true }));
  app.dispatchEvent(new Event("keydown", { key: "Delete", bubbles: true })); // aimed at the inert page itself: stopped too
  assert.deepEqual(reached, [], "no key reached the app's shortcuts");
  assert.equal(s.home.shown, true);
  s.doc.body.dispatchEvent(new Event("keydown", { key: "Escape", bubbles: true })); // Escape still goes back to the project
  assert.equal(s.home.shown, false);
  // Control: once the screen is gone, keys reach the app again.
  s.doc.body.dispatchEvent(new Event("keydown", { key: "z", ctrlKey: true, bubbles: true }));
  assert.deepEqual(reached, ["z"]);
});

test("while the screen is shown the rest of the page can't be reached by Tab (inert), and is again once it goes", async () => {
  const s = setup();
  const app = s.doc.createElement("main");
  s.doc.body.prepend(app);
  const dialog = s.doc.createElement("dialog"); // something already inert-free and unrelated stays as it was
  s.doc.body.append(dialog);
  await s.home.show();
  assert.equal(app.hasAttribute("inert"), true, "the app is inert behind the screen");
  assert.equal(s.home.element.hasAttribute("inert"), false, "the screen itself is not");
  await s.home.show(); // shown twice (File > Home while it is up): still restores cleanly
  s.home.hide();
  assert.equal(app.hasAttribute("inert"), false);
  assert.equal(dialog.hasAttribute("inert"), false);
  assert.equal(s.home.element.getAttribute("aria-modal"), "true");
  // An element that was inert before stays inert after.
  const already = s.doc.createElement("div");
  already.setAttribute("inert", "");
  s.doc.body.append(already);
  await s.home.show();
  s.home.hide();
  assert.equal(already.hasAttribute("inert"), true);
});

test("a dialog on the page is never made inert by the screen, so one opened over it (or before it) can be typed in", async () => {
  // Ben, 2026-12-09: the preview password's dialog opened with the screen on ?all and neither box took a key. The screen
  // marked every other child of <body> inert, the dialog too, and an inert box takes no focus and no typing. A dialog
  // keeps the page behind it out of reach by itself when it is opened modal, so the screen leaves dialogs alone.
  const s = setup();
  const app = s.doc.createElement("main");
  s.doc.body.prepend(app);
  const gate = s.doc.createElement("dialog");
  gate.append(s.doc.createElement("input"));
  s.doc.body.append(gate);
  await s.home.show();
  assert.equal(app.hasAttribute("inert"), true, "the app behind is still inert");
  assert.equal(gate.hasAttribute("inert"), false, "the dialog is not");
  assert.equal(gate.closest("[inert]"), null, "nor inside anything inert");
  s.home.hide();
  assert.equal(gate.hasAttribute("inert"), false);
  // A dialog someone else made inert stays so (the screen neither adds nor takes away that mark).
  gate.setAttribute("inert", "");
  await s.home.show();
  s.home.hide();
  assert.equal(gate.hasAttribute("inert"), true);
});

test("the picture behind waits for the open project to be shown, then appears once, in place (Ben: no jump a second later)", async () => {
  // Ben, 2026-11-16: the picture loaded bigger and shrank a second later. It now waits for the list and for the open
  // project's body, and only then is marked ready (the page fades it in).
  let shown!: () => void;
  let outlines = 0;
  const s = setup({ shown: () => new Promise<void>((r) => (shown = r)), outline: () => (outlines++, [0, 0, 0, 1, 1, 1]), surface: () => null });
  await s.home.show();
  const canvas = s.q<HTMLCanvasElement>(".home-backdrop");
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(canvas.dataset.ready, undefined); // the list is up, the body not yet: nothing shown
  assert.equal(outlines, 0);
  shown();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(canvas.dataset.ready, "yes");
  assert.ok(outlines > 0); // read once it was there
  s.home.hide();
  assert.equal(canvas.dataset.ready, undefined);
  // The card on another project (not the open one): no body to wait for, so ready as soon as the list is painted.
  const other = setup({ openId: () => "b", shown: () => new Promise<void>(() => {}) });
  await other.home.show();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(other.q<HTMLCanvasElement>(".home-backdrop").dataset.ready, "yes");
});

test("a project that never finishes showing holds the picture back SHAPE_WAIT_MS at most", async () => {
  assert.equal(SHAPE_WAIT_MS, 4000);
  const s = setup({ shown: () => new Promise<void>(() => {}) });
  await s.home.show();
  const canvas = s.q<HTMLCanvasElement>(".home-backdrop");
  await new Promise((r) => setTimeout(r, SHAPE_WAIT_MS * 0.9));
  assert.equal(canvas.dataset.ready, undefined);
  await new Promise((r) => setTimeout(r, SHAPE_WAIT_MS * 0.2));
  assert.equal(canvas.dataset.ready, "yes");
  s.home.hide();
});
