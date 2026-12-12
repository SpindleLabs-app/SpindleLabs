import { test } from "node:test";
import assert from "node:assert/strict";
import { CROWDED, FOLDED_AT_START, HANDLE_ID, PIN_KEY, concealed, propertiesFold, panelShown, pressed, readPinned, revealed, toolOpened, withReasons, writePinned, type FoldState, type PinStorage } from "../src/properties-fold.ts";

const at = (s: Partial<FoldState>): FoldState => ({ ...FOLDED_AT_START, ...s });

test("hand-worked: when the panel shows, for every set of reasons", () => {
  // Shown = pinned, or revealed, or (selected or tool) and not dismissed. All 32 states, written out from that rule.
  const rows: [Partial<FoldState>, boolean][] = [];
  for (const pinned of [false, true])
    for (const revealedNow of [false, true])
      for (const selected of [false, true])
        for (const tool of [false, true])
          for (const dismissed of [false, true]) {
            const want = pinned || revealedNow || ((selected || tool) && !dismissed);
            rows.push([{ pinned, revealed: revealedNow, selected, tool, dismissed }, want]);
          }
  assert.equal(rows.length, 32);
  for (const [s, want] of rows) assert.equal(panelShown(at(s)), want, JSON.stringify(s));
  // The four that matter most, by hand: a new project shows nothing; a selection shows it; folded by the user, it stays folded; pinned, always shown.
  assert.equal(panelShown(FOLDED_AT_START), false);
  assert.equal(panelShown(at({ selected: true })), true);
  assert.equal(panelShown(at({ selected: true, dismissed: true })), false);
  assert.equal(panelShown(at({ pinned: true, dismissed: true })), true);
});

test("a session: select, fold it away, select something else, clear", () => {
  let s = FOLDED_AT_START;
  s = withReasons(s, { selected: true });
  assert.equal(panelShown(s), true, "a click on a face opens it");
  s = pressed(s);
  assert.equal(panelShown(s), false, "Fold folds it, though the face is still selected");
  s = withReasons(s, { selected: true });
  assert.equal(s.dismissed, true, "the same reasons again change nothing (a rebuild redraws the selection)");
  s = withReasons(s, { selected: false });
  assert.equal(panelShown(s), false, "cleared: folded, and the dismissal is over");
  assert.equal(s.dismissed, false);
  s = withReasons(s, { selected: true });
  assert.equal(panelShown(s), true, "the next selection opens it again");
});

test("a session: a tool opens it and folds it after; the button pins it through both", () => {
  let s = withReasons(FOLDED_AT_START, { tool: true });
  assert.equal(panelShown(s), true, "Create sketch's box opens it");
  s = withReasons(s, { tool: false });
  assert.equal(panelShown(s), false, "Finish sketch folds it");
  s = pressed(s);
  assert.deepEqual(s, at({ pinned: true }), "the button on a folded panel pins it");
  s = withReasons(withReasons(s, { tool: true }), { tool: false });
  assert.equal(panelShown(s), true, "pinned, a tool's end keeps it shown");
  s = pressed(s);
  assert.equal(panelShown(s), false, "the button on a shown panel folds it and ends the pin");
  assert.equal(s.pinned, false);
});

test("words the user must see open a folded panel until the user moves on", () => {
  let s = revealed(FOLDED_AT_START);
  assert.equal(panelShown(s), true, "an action's note opens it");
  assert.equal(revealed(s), s, "more words change nothing");
  s = withReasons(s, { selected: true });
  s = withReasons(s, { selected: false });
  assert.equal(panelShown(s), false, "a selection made and cleared ends the reveal");
  s = pressed(revealed(FOLDED_AT_START));
  assert.equal(panelShown(s), false, "Fold folds a revealed panel");
  assert.equal(s.pinned, false, "and does not pin it");
  const shown = at({ selected: true });
  assert.equal(revealed(shown), shown, "a shown panel needs no reveal");
});

test("hand-worked: Body facts pressed again folds what it opened, but never unpins (button toggles, Ben 2026-11-11)", () => {
  // Folded at the start; Body facts reveals it: shown by the reveal alone. Pressed again: the reveal ends, nothing else held it, folded.
  const shownByFacts = revealed(FOLDED_AT_START);
  assert.equal(panelShown(concealed(shownByFacts)), false, "the reveal ended folds the panel");
  // A body still selected from the Move Body facts put away holds the panel open: pressed again it is dismissed, as Fold does.
  const selected = at({ selected: true });
  assert.equal(panelShown(concealed(selected)), false, "a selection holding it is dismissed");
  assert.equal(concealed(selected).selected, true, "the selection itself is kept");
  assert.equal(panelShown(withReasons(concealed(selected), { selected: false })), false, "and a later change of selection follows the reasons again");
  // Pinned: the pin holds it and Body facts never unpins, so the same state.
  const pinned = at({ pinned: true, revealed: true });
  assert.equal(concealed(pinned), pinned, "a pinned panel is left alone");
  // Folded already: nothing to fold.
  assert.equal(concealed(FOLDED_AT_START), FOLDED_AT_START);
});

test("breaking the rule fails: a rule that ignores the dismissal differs on a folded selection", () => {
  const broken = (s: FoldState) => s.pinned || s.revealed || s.selected || s.tool;
  const s = pressed(withReasons(FOLDED_AT_START, { selected: true }));
  assert.notEqual(broken(s), panelShown(s));
});

test("the pin is kept for the next visit, and storage that throws only loses the pin", () => {
  const kept = new Map<string, string>();
  const storage: PinStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v), removeItem: (k) => void kept.delete(k) };
  assert.equal(readPinned(storage), false, "nothing kept: folded");
  writePinned(true, storage);
  assert.deepEqual([...kept], [[PIN_KEY, "true"]]);
  assert.equal(readPinned(storage), true);
  writePinned(false, storage);
  assert.equal(kept.size, 0, "unpinned removes the key");
  // A value some other code wrote is not a pin.
  kept.set(PIN_KEY, "yes");
  assert.equal(readPinned(storage), false);
  const refusing: PinStorage = {
    getItem: () => {
      throw new Error("SecurityError");
    },
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
    removeItem: () => {
      throw new Error("SecurityError");
    },
  };
  assert.equal(readPinned(refusing), false);
  assert.doesNotThrow(() => writePinned(true, refusing));
  assert.equal(readPinned(null), false, "no storage at all");
});

const { Window } = await import("happy-dom");
/** A tick for the MutationObserver's records to be delivered. */
const settle = () => new Promise((r) => setTimeout(r, 0));

test("in a real DOM: folded at the start, a tool's box opens it, the button pins it and the pin is kept", async () => {
  const doc = new Window().document as unknown as Document;
  const slot = doc.createElement("aside");
  slot.id = "properties";
  const boxes = ["sketch-panel", "extrude-panel", "feature-edit"].map((id) => {
    const b = doc.createElement("section");
    b.id = id;
    b.hidden = true;
    slot.append(b);
    return b;
  });
  doc.body.append(slot);
  const kept = new Map<string, string>();
  const storage: PinStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v), removeItem: (k) => void kept.delete(k) };
  const fold = propertiesFold(slot, boxes, FOLDED_AT_START, storage);
  const handle = slot.querySelector<HTMLButtonElement>(`#${HANDLE_ID}`)!;
  assert.equal(slot.firstElementChild, handle, "the button comes first, above the tool boxes");
  assert.equal(slot.hasAttribute("data-folded"), true);
  assert.equal(handle.getAttribute("aria-expanded"), "false");
  assert.equal(handle.textContent, "Properties ‹");
  boxes[1].hidden = false; // the Extrude panel opens
  await settle();
  assert.equal(slot.hasAttribute("data-folded"), false, "a tool's box shown opens the panel");
  assert.equal(handle.textContent, "Fold ›");
  boxes[1].hidden = true;
  await settle();
  assert.equal(slot.hasAttribute("data-folded"), true, "and its end folds it");
  fold.update({ selected: true });
  assert.equal(slot.hasAttribute("data-folded"), false, "a selection opens it");
  fold.update({ selected: false });
  handle.click();
  assert.equal(slot.hasAttribute("data-folded"), false, "the button opens it with nothing selected");
  assert.equal(kept.get(PIN_KEY), "true", "and the pin is kept for the next visit");
  slot.dispatchEvent(new (doc.defaultView as unknown as { Event: typeof Event }).Event("properties-words"));
  handle.click();
  assert.equal(slot.hasAttribute("data-folded"), true, "the button folds it");
  assert.equal(kept.has(PIN_KEY), false);
  slot.dispatchEvent(new (doc.defaultView as unknown as { Event: typeof Event }).Event("properties-words"));
  assert.equal(slot.hasAttribute("data-folded"), false, "new words open a folded panel");
  fold.close();
  boxes[0].hidden = false;
  await settle();
  assert.equal(fold.state.tool, false, "closed, it watches nothing");
});

test("regression (full e2e run, image.mjs): closed when Design is put away, the slot is left as it was found, so the next workspace's panel isn't folded", () => {
  // The slot is shared: Image mounts its own page in the same #properties after Design's unmount.
  const doc = new Window().document as unknown as Document;
  const slot = doc.createElement("aside");
  slot.id = "properties";
  doc.body.append(slot);
  slot.dataset.problem = ""; // a failed rebuild's words were showing
  const fold = propertiesFold(slot, [], FOLDED_AT_START, null);
  assert.equal(slot.hasAttribute("data-folded"), true);
  fold.close();
  assert.equal(slot.classList.contains("properties-fold"), false);
  assert.equal(slot.hasAttribute("data-folded"), false, "folded is Design's: the next workspace shows its page");
  assert.equal(slot.hasAttribute("data-problem"), false, "and no ⚠ of Design's stays");
  assert.equal(slot.querySelector(`#${HANDLE_ID}`), null, "the button goes too");
});

test("issue #522: on a crowded screen (sideways phone, touch tablet in portrait) only a needed tool or asked-for words open the card", async () => {
  // By hand from the rule: crowded, a selection alone is not a reason; a tool's box still is; pinned or revealed still show.
  assert.equal(panelShown(at({ selected: true }), true), false, "a selection leaves it folded");
  assert.equal(panelShown(at({ tool: true }), true), true, "a tool's boxes open it");
  assert.equal(panelShown(at({ selected: true, pinned: true }), true), true);
  assert.equal(pressed(at({ selected: true }), true).pinned, true, "the button on the folded card (selected, crowded) opens and pins it");
  const window = new Window();
  const doc = window.document as unknown as Document;
  // The screen's answer to CROWDED, changed by hand as a phone turning would.
  const listeners: (() => void)[] = [];
  const screen = { matches: true, addEventListener: (_: string, f: () => void) => void listeners.push(f), removeEventListener() {} };
  const asked: string[] = [];
  (window as unknown as { matchMedia: (q: string) => unknown }).matchMedia = (q: string) => (asked.push(q), screen);
  const slot = doc.createElement("aside");
  slot.id = "properties";
  const boxes = ["sketch-panel", "move-panel"].map((id) => {
    const b = doc.createElement("section");
    b.id = id;
    b.hidden = true;
    slot.append(b);
    return b;
  });
  doc.body.append(slot);
  const fold = propertiesFold(slot, boxes, FOLDED_AT_START, null);
  assert.deepEqual(asked, [CROWDED]);
  const folded = () => slot.hasAttribute("data-folded");
  fold.update({ selected: true });
  assert.equal(folded(), true, "a selection (the inserted box, picked) leaves the card folded");
  fold.reveal(true);
  assert.equal(folded(), true, "an inserted body's sizes leave it folded");
  boxes[1].hidden = false; // Move opens: its boxes are needed
  await settle();
  assert.equal(folded(), false, "a tool's boxes open it");
  boxes[1].hidden = true; // Move cancelled
  await settle();
  fold.reveal(true);
  assert.equal(folded(), true, "after the Move's Cancel the card is folded, though the box is selected");
  fold.update({ selected: false });
  // Create sketch: the plane picker is needed; once drawing, the sketch's notes and grid wait behind the button.
  boxes[0].replaceChildren(Object.assign(doc.createElement("div"), { className: "sketch-planes" }));
  boxes[0].hidden = false;
  await settle();
  assert.equal(folded(), false, "the plane picker opens it");
  boxes[0].replaceChildren(doc.createElement("h2"));
  await settle();
  assert.equal(folded(), true, "drawing on the plane leaves the drawing area clear");
  slot.querySelector<HTMLButtonElement>(`#${HANDLE_ID}`)!.click();
  assert.equal(folded(), false, "one tap on its button opens it");
  slot.querySelector<HTMLButtonElement>(`#${HANDLE_ID}`)!.click();
  assert.equal(folded(), true);
  fold.reveal();
  assert.equal(folded(), false, "words the user must see still open it");
  // Turned to a roomy screen: the sketch's panel is a reason again.
  screen.matches = false;
  for (const f of listeners) f();
  assert.equal(fold.state.tool, true, "the sketch's panel opens it on a roomy screen");
  fold.close();
});

test("in a real DOM: conceal folds a revealed panel, and onChange hears every change", () => {
  const doc = new Window().document as unknown as Document;
  const slot = doc.createElement("aside");
  slot.id = "properties";
  doc.body.append(slot);
  const fold = propertiesFold(slot, [], FOLDED_AT_START, null);
  const heard: boolean[] = [];
  fold.onChange((s) => heard.push(s.revealed));
  fold.reveal();
  assert.equal(slot.hasAttribute("data-folded"), false, "revealed");
  fold.conceal();
  assert.equal(slot.hasAttribute("data-folded"), true, "concealed folds it");
  fold.conceal();
  assert.deepEqual(heard, [true, false], "two changes heard; a conceal that changes nothing is not one");
});

test("issue #586: another tool opening while one is open ends the user's fold, so the new tool's boxes are on screen", async () => {
  // Pure rule: folded by the user while Extrude held it open (dismissed), then Combine opens in Extrude's place. The
  // tool reason stays true, so `withReasons` alone sees no change; `toolOpened` is that change.
  const folded = pressed(withReasons(FOLDED_AT_START, { tool: true }));
  assert.equal(panelShown(folded), false, "Fold folds it over Extrude");
  assert.equal(withReasons(folded, { tool: true }), folded, "the same reasons again change nothing");
  const next = toolOpened(folded);
  assert.equal(panelShown(next), true, "Combine opening shows it");
  assert.deepEqual(next, at({ tool: true }), "the dismissal and any reveal end, the pin is untouched");
  assert.deepEqual(toolOpened(at({ pinned: true, tool: true, revealed: true })), at({ pinned: true, tool: true }));
  // In a real DOM (the monkey's seed 202612050 at 820 × 600): Extrude open, folded by its button, then Combine opens
  // as Extrude's box hides, in one change.
  const doc = new Window().document as unknown as Document;
  const slot = doc.createElement("aside");
  slot.id = "properties";
  const boxes = ["extrude-panel", "combine-panel"].map((id) => {
    const b = doc.createElement("section");
    b.id = id;
    b.hidden = true;
    slot.append(b);
    return b;
  });
  doc.body.append(slot);
  const fold = propertiesFold(slot, boxes, FOLDED_AT_START, null);
  const handle = slot.querySelector<HTMLButtonElement>(`#${HANDLE_ID}`)!;
  boxes[0].hidden = false;
  await settle();
  assert.equal(slot.hasAttribute("data-folded"), false, "Extrude opens it");
  handle.click();
  assert.equal(slot.hasAttribute("data-folded"), true, "Fold folds it over Extrude");
  boxes[0].hidden = true;
  boxes[1].hidden = false;
  await settle();
  assert.equal(slot.hasAttribute("data-folded"), false, "Combine opening in Extrude's place shows it");
  // A box that was already shown changing (its contents redrawn) is not a tool opening: the fold stays.
  handle.click();
  assert.equal(slot.hasAttribute("data-folded"), true);
  boxes[1].append(doc.createElement("p"));
  await settle();
  assert.equal(slot.hasAttribute("data-folded"), true, "Combine's box redrawn keeps the user's fold");
  fold.close();
});
