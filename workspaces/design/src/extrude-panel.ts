// The Extrude panel (step 21d; UX1b Fusion's feel), at the top of the
// properties: the profile, picked by clicking a closed sketch in the view
// (its name, or how to pick one, and ✕ to clear it, like Fusion's "1
// selected ×"); the distance, typeable and kept in step with the arrow
// dragged in the view, negative going the other way from the sketch's
// plane; Flip, which turns the distance's sign (26c: the start still on
// the plane); Symmetric (step 53a1), half the distance each way from the
// plane, the distance the whole thickness, Flip off meanwhile; whether the
// profile makes a closed outline or the kernel's
// reason it doesn't; and OK or Cancel. OK stays off until the kernel says
// the outline is closed. The workspace drives it; the panel only shows what
// it is given and reports what was typed and clicked.
// With Combine shown (`?combine`, combine-flag.ts), the Operation row:
// Separate piece (the default), Add to it, Cut away (operation-pictures.ts)
// or Intersect, and for the last three the bodies the extrude reaches, each to tick or untick
// (extrude-operation.ts); OK stays off until one is ticked.
// Styles: src/styles/extrude.css.

import { wordsInUnit } from "@fission/core";
import { currentUnit } from "@fission/ui";
import { followUnit, sizeBox, type SizeBox } from "./properties.ts";
import type { BodyChoice, ExtrudeOperation } from "./extrude-operation.ts";
import { operationOfKey, operationPictures, type OperationPictures } from "./operation-pictures.ts";
import { THROUGH_ONLY_CUT, THROUGH_TITLE, THROUGH_WORDS } from "./extrude-through.ts";
import { TO_PICK, TO_TITLE, TO_WORDS, WALL_ONLY_CUT, WALL_TITLE, WALL_WORDS, type EndKind } from "./extrude-end.ts";

export interface ExtrudePanelEvents {
  /** The distance box changed as typed (every keystroke), so the preview and arrow follow it. */
  distance(typed: string): void;
  /** Flip: the distance's sign turned (the box already shows it). */
  flip(typed: string): void;
  /** Symmetric pressed (step 53a1): `on` whether it now is, with the distance as typed (made positive when it turned on). */
  symmetric?(on: boolean, typed: string): void;
  /** Through all pressed or let go (version 23, a Cut or Intersect only), with the distance as typed (kept for when it is let go). */
  through?(on: boolean, typed: string): void;
  /** Through this wall only pressed or let go (version 37, a Cut only), as `through`. */
  wall?(on: boolean, typed: string): void;
  /** Up to a face pressed or let go (version 37): on, the next click in the view picks the face. */
  to?(on: boolean, typed: string): void;
  /** The face picked pressed: the next click in the view picks another. */
  toAgain?(): void;
  /** ✕: no profile chosen. */
  clear(): void;
  /** OK (or Enter in the distance box), with the distance as typed. */
  ok(typed: string): void;
  cancel(): void;
  /** The Operation row changed (only shown with Combine). */
  operation?(operation: ExtrudeOperation): void;
  /** A body in the list ticked or unticked. */
  tick?(body: string, on: boolean): void;
  /** Pick several turned on or off (a phone's Ctrl: each tap adds or takes away a profile). */
  several?(on: boolean): void;
}

export interface ExtrudePanel {
  /** Opens the panel with the profile chosen (its name; null for none yet) and the distance as typed; `operations` adds the Operation row (New body chosen). */
  show(chosen: string | null, distance: string, operations?: boolean, onFace?: boolean): void;
  /** The bodies Join, Cut or Intersect would work on, and the words under them; `ready` says whether OK can work on them. */
  showBodies(list: readonly BodyChoice[], note: string, ready: boolean): void;
  /** The operation chosen now: "new" unless the Operation row says otherwise. */
  readonly operation: ExtrudeOperation;
  /** Letter `key` pressed: picks its operation as a press on its picture does; false when there is no Operation row or no such letter. */
  pickKey(key: string): boolean;
  /** The Operation row set to what Extrude chose by itself (extrude-auto.ts); nothing is reported back. */
  showOperation(operation: ExtrudeOperation): void;
  /** The profile chosen now (its name; null for none), as a click in the view or ✕ left it. */
  showProfile(chosen: string | null, onFace?: boolean): void;
  /** The distance box set to `typed` (an arrow drag); the caret and focus are left alone. */
  showDistance(typed: string): void;
  /** The distance box glows softly while the view's arrow is dragged (Ben, 2026-10-28), so it is clear which value changes. */
  dragging(on: boolean): void;
  /** Whether the chosen profile can be extruded, in words; OK follows it. */
  showStatus(text: string, closed: boolean): void;
  /** Why OK did nothing, or why the preview can't be built (a distance the kernel refused); empty hides it. */
  showError(message: string): void;
  hide(): void;
  readonly shown: boolean;
  /** Whether OK can be pressed now (Enter outside the box presses it too). */
  readonly ready: boolean;
  /** The distance as typed now. */
  readonly typed: string;
  /** Whether Symmetric is pressed (53a1): half the distance each way from the sketch's plane. */
  readonly symmetric: boolean;
  /** Whether Through all is pressed (version 23): the extrude goes through every body ticked, however thick. */
  readonly through: boolean;
  /** How the extrude ends: the distance typed, or the one of Through all, Through this wall only and Up to a face that is pressed. */
  readonly end: EndKind;
  /** The face Up to a face goes to, in words; null while the next click in the view picks it (OK waits for it). */
  showTo(label: string | null): void;
}

/** Symmetric's tooltip (53a1): what it makes, and that the distance is the whole thickness. */
export const SYMMETRIC_TITLE = "Extrude half the distance each way from the sketch's plane: the distance is the whole thickness, with the sketch in its middle";

/** What the panel says an extrude makes with New body chosen (or no Operation row). */
export const NEW_BODY_NOTE = "The extrude is a new body, put in the timeline at the marker.";
/** The same for a profile on a body's face, where people take a circle pushed in for a hole (5 of 16 beginner runs, 22 Dec 2026). */
export const FACE_NEW_BODY_NOTE = "This adds a separate piece. It does not cut a hole.";

/** Pick several's tooltip: what it does, and the keys that do the same with a mouse. */
export const SEVERAL_TITLE = "Pick several profiles: each click or tap adds a profile, or takes one away. With a mouse, hold Ctrl (⌘ on a Mac) or Shift while clicking to do the same.";

/** The words beside Pick several: the mouse's way of doing the same (Fusion's "Hold Ctrl to modify selection"). */
export const SEVERAL_HINT = "or hold Ctrl (⌘) or Shift as you click";

/** The same on a touch screen, which has no Ctrl or Shift: tap each profile. */
export const SEVERAL_HINT_TOUCH = "then tap each profile";

/** Flip's tooltip. */
const FLIP_TITLE = "Extrude the other way from the sketch's plane (the distance turns negative); the body still starts on it";

/** What the profile row says while none is chosen. */
export const PICK_PROFILE = "Click a closed sketch or a flat face in the view";

/** Whether a typed distance can go straight into the box as Extrude opens: a mouse or trackpad (it hovers, it points finely), not a finger. */
export function typesStraightAway(document: Document): boolean {
  return document.defaultView?.matchMedia?.("(hover: hover) and (pointer: fine)").matches ?? false;
}

export function extrudePanel(slot: HTMLElement, on: ExtrudePanelEvents): ExtrudePanel {
  const document = slot.ownerDocument;
  const box = document.createElement("section");
  box.className = "extrude";
  box.id = "extrude-panel"; // the ids are read by the e2e test
  box.setAttribute("aria-label", "Extrude");
  box.hidden = true;
  slot.prepend(box);
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, id = "", className = "", text = ""): HTMLElementTagNameMap[K] => {
    const e = document.createElement(tag);
    if (id) e.id = id;
    if (className) e.className = className;
    if (text) e.textContent = text;
    return e;
  };
  /** The distance is millimetres everywhere outside the box (`field.value`); the box shows the unit chosen in Settings (U2c3). */
  let parts: { status: HTMLElement; error: HTMLElement; ok: HTMLButtonElement; input: HTMLInputElement; field: SizeBox; profile: HTMLElement; clear: HTMLButtonElement; onUnit: () => boolean; note: HTMLElement; pictures: OperationPictures | null; bodies: HTMLElement; both: HTMLButtonElement; ends: { readonly value: EndKind; showTo(label: string | null): void }; operationShown: () => unknown } | null = null;
  // OK needs both: the kernel's closed outline, and (Join, Cut, Intersect) a body ticked.
  let closed = false;
  let bodiesReady = true;
  /** Up to a face has its face. */
  let toPicked = false;
  const operationOf = () => parts?.pictures?.value ?? "new";
  /** Whether the profile chosen lies on a body's face (`showProfile`). */
  let onFace = false;
  const newBodyNote = () => (onFace ? FACE_NEW_BODY_NOTE : NEW_BODY_NOTE);
  const okNow = () => {
    if (parts) parts.ok.disabled = !(closed && (operationOf() === "new" || bodiesReady) && !(parts.ends.value === "to" && !toPicked));
  };
  const pickKey = (key: string): boolean => {
    const op = parts?.pictures ? operationOfKey(key) : null;
    if (op === null) return false;
    parts!.pictures!.element.querySelector<HTMLInputElement>(`input[value="${op}"]`)!.click();
    return true;
  };
  return {
    pickKey,
    show(chosen, distance, operations = false, face = false) {
      const profile = el("span", "extrude-profile", "extrude-profile");
      const clear = el("button", "extrude-clear", "extrude-clear", "✕");
      clear.type = "button";
      clear.title = "Clear the profile: click another closed sketch in the view";
      clear.setAttribute("aria-label", "Clear the profile");
      clear.addEventListener("click", () => on.clear());
      // Pick several (version 18): Ctrl, Cmd or Shift with a click does the same; a phone has only this.
      const several = el("button", "extrude-several", "extrude-several-pick", "Pick several");
      several.type = "button";
      several.title = SEVERAL_TITLE;
      several.setAttribute("aria-pressed", "false");
      several.addEventListener("click", () => {
        const pressed = several.getAttribute("aria-pressed") !== "true";
        several.setAttribute("aria-pressed", String(pressed));
        on.several?.(pressed);
      });
      const profileRow = el("div", "", "extrude-row extrude-profile-row");
      profileRow.append(el("span", "", "extrude-label", "Profile"), profile, clear);
      const severalRow = el("div", "", "extrude-several");
      // A mouse reads the keys; a touch screen, with neither, reads to tap (extrude-several.css shows one of them).
      const hint = el("span", "", "extrude-several-hint");
      hint.append(el("span", "", "extrude-several-keys", SEVERAL_HINT), el("span", "", "extrude-several-tap", SEVERAL_HINT_TOUCH));
      severalRow.append(several, hint);
      const input = el("input", "extrude-distance");
      Object.assign(input, { type: "text", inputMode: "decimal", autocomplete: "off", spellcheck: false }); // sizeBox reads units and commas (issue #518)
      const field = sizeBox(input, () => currentUnit(document));
      field.value = distance;
      input.setAttribute("aria-label", `Distance in ${currentUnit(document)}`);
      field.addEventListener("input", () => on.distance(field.value));
      // Enter in the box is OK, as in any dialog.
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !ok.disabled) on.ok(field.value);
        // The pictures' letters are in no size, so they pick from here too.
        if (!e.ctrlKey && !e.metaKey && !e.altKey && pickKey(e.key)) e.preventDefault();
      });
      const flip = el("button", "extrude-flip", "extrude-flip", "Flip");
      flip.type = "button";
      flip.title = FLIP_TITLE;
      flip.addEventListener("click", () => {
        const n = Number(field.value);
        if (field.value.trim() === "" || !Number.isFinite(n) || n === 0) return;
        field.value = String(-n);
        on.flip(field.value);
      });
      // Symmetric (53a1): a toggle, as Fusion's Direction is a choice; Flip has nothing to turn while it is on.
      const both = el("button", "extrude-symmetric", "extrude-symmetric", "Symmetric");
      both.type = "button";
      both.title = SYMMETRIC_TITLE;
      both.setAttribute("aria-pressed", "false");
      both.addEventListener("click", () => {
        const pressed = both.getAttribute("aria-pressed") !== "true";
        both.setAttribute("aria-pressed", String(pressed));
        flip.disabled = pressed;
        flip.title = pressed ? "A symmetric extrude goes both ways from the sketch's plane: there is nothing to flip" : FLIP_TITLE;
        const n = Number(field.value);
        if (pressed && field.value.trim() !== "" && Number.isFinite(n) && n < 0) field.value = String(-n);
        throughNow();
        on.symmetric?.(pressed, field.value);
      });
      // Through all (version 23, Fusion's All extent): only with the Operation row, pressable for a Cut or Intersect. While
      // pressed the box steps aside for its words (the distance typed is kept, for when it is let go) and Symmetric is off.
      // The Operation row is this panel's own `pictures` (made below; read only once it is): `parts` is still the last panel's.
      const cuts = () => pictures !== null && (pictures.value === "cut" || pictures.value === "intersect");
      const through = el("button", "extrude-through", "extrude-through", THROUGH_WORDS);
      through.type = "button";
      through.dataset.part = "button"; // styles/extrude-through.css: every selector starts with .extrude-through
      through.setAttribute("aria-pressed", "false");
      const throughWords = el("span", "extrude-through-words", "extrude-through", "through every body ticked");
      throughWords.dataset.part = "words";
      throughWords.hidden = true;
      // Through this wall only, and Up to a face (version 37), the same way: at most one of the three is pressed. Up to a face
      // is for a separate piece too, so it is there without the Operation row; the face it goes to stands where the box was.
      const wall = el("button", "extrude-wall", "extrude-end", WALL_WORDS);
      const upTo = el("button", "extrude-to", "extrude-end", TO_WORDS);
      upTo.title = TO_TITLE;
      for (const b of [wall, upTo]) {
        b.type = "button";
        b.dataset.part = "button"; // styles/extrude-end.css
        b.setAttribute("aria-pressed", "false");
      }
      wall.hidden = !operations;
      const toFace = el("button", "extrude-to-face", "extrude-end");
      toFace.type = "button";
      toFace.dataset.part = "face";
      toFace.title = "Pick another face";
      toFace.hidden = true;
      toFace.addEventListener("click", () => on.toAgain?.());
      const showTo = (label: string | null) => {
        toPicked = label !== null;
        toFace.textContent = label ?? TO_PICK;
        toFace.toggleAttribute("data-wait", label === null); // read by the phone's floating bar (phone-float.ts)
        okNow();
      };
      const buttonOf = { through, wall, to: upTo };
      const endNow = (): EndKind => (["through", "wall", "to"] as const).find((k) => buttonOf[k].getAttribute("aria-pressed") === "true") ?? "distance";
      const setEnd = (end: EndKind) => {
        const pressed = end !== "distance";
        for (const k of ["through", "wall", "to"] as const) buttonOf[k].setAttribute("aria-pressed", String(k === end));
        input.hidden = pressed;
        unitName.hidden = pressed;
        throughWords.hidden = end !== "through" && end !== "wall";
        throughWords.textContent = end === "wall" ? "through the first wall only" : "through every body ticked";
        toFace.hidden = end !== "to";
        showTo(null);
        both.disabled = pressed;
        // The side the face lies on is the way it goes.
        flip.disabled = end === "to";
        flip.title = end === "to" ? "The extrude goes towards the face picked: there is nothing to flip" : FLIP_TITLE;
        // Flip turns the box's sign: a box at 0 (where Extrude starts) is 1 mm, so Flip has a way to turn.
        const n = Number(field.value);
        if (pressed && (field.value.trim() === "" || !Number.isFinite(n) || n === 0)) field.value = "1";
      };
      const throughNow = () => {
        const symmetric = both.getAttribute("aria-pressed") === "true";
        through.disabled = !cuts() || symmetric;
        through.title = cuts() ? THROUGH_TITLE : THROUGH_ONLY_CUT;
        wall.disabled = pictures?.value !== "cut" || symmetric;
        wall.title = pictures?.value === "cut" ? WALL_TITLE : WALL_ONLY_CUT;
        upTo.disabled = symmetric;
      };
      for (const k of ["through", "wall", "to"] as const)
        buttonOf[k].addEventListener("click", () => {
          const pressed = endNow() !== k;
          setEnd(pressed ? k : "distance");
          on[k]?.(pressed, field.value);
        });
      through.hidden = !operations;
      const distanceRow = el("label", "", "extrude-row");
      const unitName = el("span", "", "unit-name", currentUnit(document));
      distanceRow.append(el("span", "", "extrude-label", "Distance"), input, throughWords, toFace, " ", unitName, " ", flip, " ", both, " ", upTo, " ", through, " ", wall);
      const status = el("p", "extrude-status", "extrude-status");
      status.setAttribute("role", "status");
      const error = el("p", "extrude-error", "bad");
      error.hidden = true;
      error.setAttribute("role", "alert");
      input.setAttribute("aria-describedby", "extrude-error");
      const ok = el("button", "extrude-ok", "", "OK");
      ok.type = "button";
      ok.title = "Make the solid (Enter)";
      ok.disabled = true; // until the kernel says the outline is closed
      ok.addEventListener("click", () => on.ok(field.value));
      const cancel = el("button", "extrude-cancel", "", "Cancel");
      cancel.type = "button";
      cancel.addEventListener("click", () => on.cancel());
      // With the Operation row the panel is longer than a laptop's screen: OK and Cancel stay in view at its foot.
      const buttons = el("div", "", operations ? "extrude-buttons extrude-buttons-kept" : "extrude-buttons");
      buttons.append(ok, cancel);
      const note = el("p", "extrude-what", "extrude-note", NEW_BODY_NOTE);
      // The Operation row (Fusion's), only while Combine is shown: hidden, an extrude is always a new body, as before.
      let pictures: OperationPictures | null = null;
      /** The panel follows the operation in its row; which of Through all and Through this wall only let go, if one did. */
      let operationShown = (): "through" | "wall" | null => null;
      const rows: HTMLElement[] = [];
      const bodies = el("fieldset", "extrude-bodies", "extrude-bodies");
      bodies.hidden = true;
      if (operations) {
        operationShown = () => {
          const op = pictures!.value;
          bodies.hidden = op === "new";
          if (op === "new") note.textContent = newBodyNote();
          // A new body or a Join has nothing to go through: Through all lets go, and says why it is off.
          const end = endNow();
          const let_go = (end === "through" && !cuts()) || (end === "wall" && op !== "cut") ? end : null;
          if (let_go !== null) setEnd("distance");
          throughNow();
          okNow();
          return let_go;
        };
        pictures = operationPictures(document, "extrude-operation", "new", (op) => {
          const let_go = operationShown();
          on.operation?.(op);
          if (let_go !== null) on[let_go]?.(false, field.value);
        });
        rows.push(pictures.element, bodies);
      }
      throughNow();
      box.replaceChildren(
        el("h2", "", "", "Extrude"),
        profileRow,
        distanceRow,
        status, // "3 regions: tap the one to extrude" right after the distance: at the panel's foot it was cut off
        severalRow,
        el("p", "", "extrude-note", `Drag the arrow in the view or type the distance; a negative one goes the other way. Symmetric goes half each way. Up to a face stops at a flat face you click.${operations ? " Through all cuts right through, however thick the part gets; Through this wall only leaves what is behind it." : ""}`),
        ...rows,
        error,
        note,
        buttons,
      );
      closed = false;
      bodiesReady = true;
      toPicked = false;
      /** Shows the unit now chosen; false once this panel was closed or opened again, and it is no longer wanted. */
      const onUnit = (): boolean => {
        if (parts?.input !== input) return false;
        field.reshow();
        unitName.textContent = currentUnit(document);
        input.setAttribute("aria-label", `Distance in ${currentUnit(document)}`);
        return true;
      };
      parts = { status, error, ok, input, field, profile, clear, onUnit, note, pictures, bodies, both, ends: { get value() { return endNow(); }, showTo }, operationShown }; // `onUnit` is held here: the page's listener holds it only weakly
      followUnit(document, onUnit);
      this.showProfile(chosen, face);
      box.hidden = false;
      // With a mouse the cursor waits in the Distance box, its number selected, so typing a distance and Enter make the
      // extrude with no click on the box first (UI audit 2026-11-12, Fusion's feel). Never on a touch screen: its keyboard
      // would cover the view the moment Extrude opens (Ben's phone rule, 10-28).
      if (typesStraightAway(document)) {
        input.focus({ preventScroll: true });
        input.select();
      }
    },
    showProfile(chosen, face = false) {
      if (!parts) return;
      onFace = face;
      if (operationOf() === "new") parts.note.textContent = newBodyNote();
      parts.profile.textContent = chosen ?? PICK_PROFILE;
      parts.profile.classList.toggle("extrude-unpicked", chosen === null);
      parts.clear.hidden = chosen === null;
    },
    dragging(on) {
      parts?.input.classList.toggle("extrude-dragged", on);
    },
    showDistance(typed) {
      if (parts) parts.field.value = typed;
    },
    showStatus(text, isClosed) {
      if (!parts) return;
      parts.status.textContent = text;
      closed = isClosed;
      okNow();
    },
    showBodies(list, words, ready) {
      if (!parts) return;
      const document = box.ownerDocument;
      const legend = el("legend", "", "extrude-label", "Bodies");
      const items = list.map((b) => {
        const row = el("label", "", "extrude-body");
        const tick = document.createElement("input");
        tick.type = "checkbox";
        tick.checked = b.ticked;
        tick.dataset.body = b.body; // read by the e2e test
        tick.addEventListener("change", () => on.tick?.(b.body, tick.checked));
        row.append(tick, " ", b.label);
        return row;
      });
      parts.bodies.replaceChildren(legend, ...items);
      if (operationOf() !== "new") parts.note.textContent = words;
      bodiesReady = ready;
      okNow();
    },
    get operation() {
      return operationOf();
    },
    showOperation(op) {
      if (!parts?.pictures || parts.pictures.value === op) return;
      parts.pictures.value = op;
      parts.operationShown();
    },
    showError(message) {
      if (!parts) return;
      parts.error.textContent = wordsInUnit(message, currentUnit(document));
      parts.error.hidden = message === "";
      if (message !== "") parts.input.setAttribute("aria-invalid", "true");
      else parts.input.removeAttribute("aria-invalid");
    },
    hide() {
      // Emptied while still drawn, then hidden: a button under the pointer taken out of a panel already hidden leaves Chromium
      // holding the panel as hovered, and then in memory once a new design replaces it (e2e/closed-panels.mjs).
      box.replaceChildren();
      box.hidden = true;
      parts = null;
    },
    get shown() {
      return !box.hidden;
    },
    get ready() {
      return parts !== null && !parts.ok.disabled;
    },
    get typed() {
      return parts?.field.value ?? "";
    },
    get symmetric() {
      return parts?.both.getAttribute("aria-pressed") === "true";
    },
    get through() {
      return parts?.ends.value === "through";
    },
    get end() {
      return parts?.ends.value ?? "distance";
    },
    showTo(label) {
      parts?.ends.showTo(label);
    },
  };
}
