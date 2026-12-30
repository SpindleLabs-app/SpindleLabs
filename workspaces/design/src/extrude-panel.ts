// The Extrude panel (step 21d), at the top of the properties: the profile,
// picked by clicking a closed sketch in the view, with Pick several beside
// it and ✕ to let it go; what the extrude does, as four pictures (only with
// Combine shown, combine-flag.ts), and the bodies it does it to; the
// distance, kept in step with the arrow in the view, negative going the
// other way from the sketch's plane, with Flip turning its sign; Ends, how
// it ends (extrude-rows.ts); then one message slot and OK. OK is off, saying
// why, until the kernel finds the outline closed, a body is ticked and there
// is a distance. The workspace drives it; the panel only shows what it is
// given and reports what was typed and clicked.
// Styles: src/styles/tool-panel.css and extrude.css.

import { wordsInUnit } from "@fission/core";
import { currentUnit } from "@fission/ui";
import type { SizeBox } from "./properties.ts";
import type { BodyChoice, ExtrudeOperation } from "./extrude-operation.ts";
import { operationOfKey, operationPictures, type OperationPictures } from "./operation-pictures.ts";
import { ZERO_OK } from "./extrude.ts";
import type { EndKind } from "./extrude-end.ts";
import { bodyTicks, distanceRow, endsRows, type Ends, type EndsRows } from "./extrude-rows.ts";
import { lengthBox, toolFoot, type ToolFoot } from "./tool-panel.ts";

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
  /** Why OK did nothing, or why the preview can't be built (a distance the kernel refused); empty hides it. `boxWrong` false when the distance isn't what's wrong. */
  showError(message: string, boxWrong?: boolean): void;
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

/** What the panel says of a separate piece on a body's face, where people take a circle pushed in for a hole (5 of 16 beginner runs, 22 Dec 2026). */
export const FACE_NEW_BODY_NOTE = "This adds a separate piece. Pick Cut away to make a hole.";
/** The same while there is no Cut away to pick (Combine hidden). */
export const FACE_ONLY_NEW_BODY_NOTE = "This makes a separate piece. Cutting and joining are coming.";
/** A click on a face while a sketch is the profile: nothing changes, and this says why. */
export const stillUsing = (sketch: string) => `Still using ${sketch}. Press ✕ to pick something else.`;

/** Pick several's tooltip: what it does, and the keys that do the same with a mouse. */
export const SEVERAL_TITLE = "Pick several profiles: each click or tap adds a profile, or takes one away. With a mouse, hold Ctrl (⌘ on a Mac) or Shift while clicking to do the same.";

/** What Pick several says while it is on: the mouse's quicker way too. */
export const SEVERAL_HINT = "Click each shape to add it or take it away. Holding Ctrl (⌘) does the same.";
/** The same on a touch screen, which has no Ctrl. */
export const SEVERAL_HINT_TOUCH = "Tap each shape to add it or take it away.";

/** Flip's tooltip. */
const FLIP_TITLE = "Go the other way from the sketch";

/** What the profile row says while none is chosen. */
export const PICK_PROFILE = "Nothing picked yet";

/** Whether a typed distance can go straight into the box as Extrude opens: a mouse or trackpad (it hovers, it points finely), not a finger. */
export function typesStraightAway(document: Document): boolean {
  return document.defaultView?.matchMedia?.("(hover: hover) and (pointer: fine)").matches ?? false;
}

export function extrudePanel(slot: HTMLElement, on: ExtrudePanelEvents): ExtrudePanel {
  const document = slot.ownerDocument;
  const box = document.createElement("section");
  box.className = "tool-panel extrude";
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
  /** The distance is millimetres everywhere outside the box (`field.value`); the box shows the unit chosen in Settings (U2c3). `onUnit` is held here: the page holds it only weakly. */
  let parts: { status: HTMLElement; foot: ToolFoot; input: HTMLInputElement; field: SizeBox; profile: HTMLElement; clear: HTMLButtonElement; onUnit: () => boolean; note: HTMLElement; pictures: OperationPictures | null; bodies: HTMLElement; ends: EndsRows; operationShown(): Ends | null } | null = null;
  // OK needs all: the kernel's closed outline, (Join, Cut, Intersect) a body ticked, and a length.
  let closed = false;
  let bodiesReady = true;
  const operationOf = () => parts?.pictures?.value ?? "new";
  /** Whether the profile chosen lies on a body's face (`showProfile`). */
  let onFace = false;
  const say = (line: HTMLElement, words: string) => {
    line.textContent = words;
    line.hidden = words === "";
  };
  const newBodyNote = () => (!onFace ? "" : parts?.pictures ? FACE_NEW_BODY_NOTE : FACE_ONLY_NEW_BODY_NOTE);
  /** At 0 mm, or with nothing typed, there is nothing to make; words that are no number are judged by OK. */
  const noDistance = () => {
    if (parts === null || (parts.ends.value !== "distance" && parts.ends.value !== "symmetric")) return false;
    const typed = parts.field.value.trim();
    return typed === "" || Number(typed) === 0;
  };
  const okNow = () => {
    if (!parts) return;
    const none = noDistance();
    parts.foot.ok.disabled = !(closed && (operationOf() === "new" || bodiesReady) && !none && !parts.ends.waiting);
    parts.foot.wait(closed && none ? ZERO_OK : ""); // a face still to pick is said by its own box, lit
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
      const profile = el("span", "extrude-profile", "tool-value");
      const clear = el("button", "extrude-clear", "tool-drop", "✕");
      clear.type = "button";
      clear.title = "Let it go and pick something else";
      clear.setAttribute("aria-label", "Clear the profile");
      clear.addEventListener("click", () => on.clear());
      // Pick several (version 18): Ctrl, Cmd or Shift with a click does the same; a phone has only this.
      const several = el("button", "extrude-several", "extrude-several-pick", "Pick several");
      several.type = "button";
      several.title = SEVERAL_TITLE;
      several.setAttribute("aria-pressed", "false");
      // A mouse reads the keys; a touch screen, with neither, reads to tap (extrude.css shows one of them).
      const hint = el("p", "", "tool-note extrude-several-hint");
      hint.append(el("span", "", "extrude-several-keys", SEVERAL_HINT), el("span", "", "extrude-several-tap", SEVERAL_HINT_TOUCH));
      hint.hidden = true;
      several.addEventListener("click", () => {
        const pressed = several.getAttribute("aria-pressed") !== "true";
        several.setAttribute("aria-pressed", String(pressed));
        hint.hidden = !pressed;
        on.several?.(pressed);
      });
      const profileBox = el("div", "", "extrude-picked");
      profileBox.append(el("span", "", "tool-name", "Profile"), several, profile, clear);
      const { input, field, unit, onUnit } = lengthBox(document, "extrude-distance", "Distance");
      field.value = distance;
      field.addEventListener("input", () => {
        okNow();
        on.distance(field.value);
      });
      // Enter in the box is OK, as in any dialog.
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && parts?.foot.ok.disabled === false) on.ok(field.value);
        // The pictures' letters are in no size, so they pick from here too.
        if (!e.ctrlKey && !e.metaKey && !e.altKey && pickKey(e.key)) e.preventDefault();
      });
      const flip = el("button", "extrude-flip", "", "Flip");
      flip.type = "button";
      flip.title = FLIP_TITLE;
      flip.addEventListener("click", () => {
        const n = Number(field.value);
        if (field.value.trim() === "" || !Number.isFinite(n) || n === 0) return;
        field.value = String(-n);
        on.flip(field.value);
      });
      const distances = distanceRow(document, input, unit, flip);
      /** The rows follow the end chosen. A box at 0 becomes 1 for an end that finds its own length, so Flip has a sign to turn; Half each way has no side, so its distance is positive. */
      const endShown = (end: Ends) => {
        distances.follow(end);
        const n = Number(field.value);
        const none = field.value.trim() === "" || !Number.isFinite(n) || n === 0;
        if (none && (end === "through" || end === "wall" || end === "to")) field.value = "1";
        if (!none && end === "symmetric" && n < 0) field.value = String(-n);
        okNow();
      };
      // Each end is let go before the next is taken up, as the workspace keeps the face and the way each one goes.
      const letGo = (was: Ends) => {
        if (was === "through" || was === "wall" || was === "to") on[was]?.(false, field.value);
      };
      const ends = endsRows(document, "extrude-ends", "extrude-to-face", "distance", {
        pick(now, was) {
          ends.showTo(null); // picked afresh each time
          endShown(now);
          const found = now === "through" || now === "wall" || now === "to";
          if (!found) letGo(was);
          if (found) on[now]?.(true, field.value);
          else if (now === "symmetric" || was === "symmetric") on.symmetric?.(now === "symmetric", field.value);
        },
        again: () => on.toAgain?.(),
      });
      const status = el("p", "extrude-status", "tool-next");
      status.setAttribute("role", "status");
      status.hidden = true;
      const note = el("p", "extrude-what", "tool-note");
      note.hidden = true;
      const foot = toolFoot(document, "extrude", "Make the solid (Enter)", { ok: () => on.ok(field.value), cancel: () => on.cancel() });
      foot.parts[0].append(note);
      foot.waiting.className = "tool-next"; // what to do now stands first, under the title: pick a shape, then pull it
      input.setAttribute("aria-describedby", foot.error.id);
      // The Operation row (Fusion's), only while Combine is shown: hidden, an extrude is always a new body, as before.
      let pictures: OperationPictures | null = null;
      const bodies = el("fieldset", "extrude-bodies", "extrude-bodies");
      bodies.hidden = true;
      /** The rows follow the operation in its row; the end that had to be let go, as a separate piece has nothing to go through. */
      const operationShown = (): Ends | null => {
        const op = pictures?.value ?? "new";
        bodies.hidden = op === "new";
        if (op === "new") say(note, newBodyNote());
        const gone = ends.offer(op);
        endShown(ends.value);
        return gone;
      };
      if (operations)
        pictures = operationPictures(document, "extrude-operation", "new", (op) => {
          const gone = operationShown();
          on.operation?.(op);
          if (gone !== null) letGo(gone);
        });
      box.replaceChildren(el("h2", "", "", "Extrude"), status, foot.waiting, profileBox, hint, ...(pictures ? [pictures.element, bodies] : []), distances.row, ...ends.parts, ...foot.parts);
      closed = false;
      bodiesReady = true;
      box.dataset.closed = "false"; // read by the tests
      parts = { status, foot, input, field, profile, clear, onUnit, note, pictures, bodies, ends, operationShown };
      operationShown();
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
      if (operationOf() === "new") say(parts.note, newBodyNote());
      parts.profile.textContent = chosen ?? PICK_PROFILE;
      parts.profile.classList.toggle("tool-empty", chosen === null);
      parts.clear.hidden = chosen === null;
    },
    dragging(on) {
      parts?.input.classList.toggle("tool-dragged", on);
    },
    showDistance(typed) {
      if (parts) parts.field.value = typed;
      okNow();
    },
    showStatus(text, isClosed) {
      if (!parts) return;
      say(parts.status, text);
      closed = isClosed;
      box.dataset.closed = String(isClosed);
      okNow();
    },
    showBodies(list, words, ready) {
      if (!parts) return;
      parts.bodies.replaceChildren(...bodyTicks(document, list, (body, ticked) => on.tick?.(body, ticked)));
      if (operationOf() !== "new") say(parts.note, words);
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
    showError(message, boxWrong = true) {
      if (!parts) return;
      say(parts.foot.error, wordsInUnit(message, currentUnit(document)));
      if (message !== "" && boxWrong) parts.input.setAttribute("aria-invalid", "true");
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
      return parts !== null && !parts.foot.ok.disabled;
    },
    get typed() {
      return parts?.field.value ?? "";
    },
    get symmetric() {
      return parts?.ends.value === "symmetric";
    },
    get through() {
      return parts?.ends.value === "through";
    },
    get end() {
      const end = parts?.ends.value ?? "distance";
      return end === "symmetric" ? "distance" : end;
    },
    showTo(label) {
      parts?.ends.showTo(label);
      okNow();
    },
  };
}
