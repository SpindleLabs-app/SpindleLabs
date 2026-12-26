// The Edit feature panel (step 25a2, feature-edit.ts), at the top of the
// properties: the item's name and a box for each size its shape uses, with
// the value it has now. An extrude of a sketch has the same rows as
// Extrude's own panel, in the same order: what it does and the bodies it
// does it to (with Combine shown), Distance with its Flip, and Ends
// (extrude-rows.ts). Then one message slot (the refusal, what the preview
// shows, which part of the sketch is used) and OK or Cancel. Enter in a box
// is OK; Escape is Cancel (workspace.ts `shortcut`). The workspace drives
// it; the panel only shows what it is given and reports what was typed and
// clicked. Styles: src/styles/tool-panel.css and extrude.css.

import { wordsInUnit } from "@fission/core";
import { currentUnit } from "@fission/ui";
import type { EditableFeature } from "./feature-edit.ts";
import type { BodyChoice, ExtrudeOperation } from "./extrude-operation.ts";
import { operationPictures, type OperationPictures } from "./operation-pictures.ts";
import { bodyTicks, distanceRow, endsRows, type DistanceRow, type Ends, type EndsRows } from "./extrude-rows.ts";
import { parameterRows, type SizeBox, type SizeKey } from "./properties.ts";
import { lengthBox, toolFoot, toolRow, type LengthBox, type ToolFoot } from "./tool-panel.ts";

export interface FeatureEditEvents {
  /** OK (or Enter), with each shown box as typed and, for an extrude, whether Flip is ticked. */
  ok(typed: Partial<Record<SizeKey, string>>, flip?: boolean, symmetric?: boolean): void;
  cancel(): void;
  /** The Operation row changed (an extrude of a sketch, with Combine shown). */
  operation?(operation: ExtrudeOperation): void;
  /** A body in its list ticked or unticked. */
  tick?(body: string, on: boolean): void;
  /** Up to a face ticked or let go (version 37), before `sizes` says so: ticked with no face yet, the next click in the view picks it. */
  to?(on: boolean): void;
  /** The face it goes up to pressed: the next click in the view picks another. */
  toAgain?(): void;
  /** A size typed or Flip changed (each shown box as typed, and Flip), so the bodies an extrude reaches can be found again. */
  sizes?(typed: Partial<Record<SizeKey, string>>, flip?: boolean, symmetric?: boolean): void;
}

export interface FeatureEditPanel {
  /** Opens the panel on this item, its boxes filled with its sizes now, the first box focused. */
  show(f: EditableFeature): void;
  /** Why OK recorded nothing ("" hides it). */
  showError(message: string): void;
  /** An extrude of a sketch (48d4): what the panel says about its region, shaded in the view to pick another (null: no line). */
  showRegion(words: string | null): void;
  /** What the live preview of the typed sizes shows (Ben, 16 Dec: every edit previews its end result), or null: no line. */
  showPreview(words: string | null): void;
  /** An extrude of a sketch with Combine shown: its Operation row, set to `operation` (the bodies list shown for Join, Cut, Intersect). */
  showOperation(operation: ExtrudeOperation): void;
  /** An operation extrude with Combine hidden (#507): no row to change, just a line saying what it does, kept as saved. */
  showOperationWords(words: string): void;
  /** The bodies the extrude's operation can work on, and the words under them; `ready` says whether OK can use them. */
  showBodies(list: readonly BodyChoice[], note: string, ready: boolean): void;
  /** The operation chosen now; null without an Operation row. */
  readonly operation: ExtrudeOperation | null;
  /** Whether Through all is ticked (version 23; null without the tick box, on anything but an extrude of a sketch). */
  readonly through: boolean | null;
  /** The same of Through this wall only, and of Up to a face (version 37). */
  readonly wall: boolean | null;
  readonly to: boolean | null;
  /** The face Up to a face goes to, in words; null while the next click in the view picks it (OK waits for it). */
  showTo(label: string | null): void;
  /** Flip ticked or not, as a face picked on that side of the sketch needs it. */
  showFlip(on: boolean): void;
  /** OK off while the kernel checks the sizes, so a second press can't record twice. */
  busy(on: boolean): void;
  hide(): void;
  /** The item open in the panel, or null when it is closed. */
  readonly editing: string | null;
  /** Each shown box as typed now, and Flip and Symmetric, as `sizes` passes them (the live preview of an Operation changed). */
  readonly typedNow: { typed: Partial<Record<SizeKey, string>>; flip?: boolean; symmetric?: boolean };
}

export function featureEditPanel(slot: HTMLElement, on: FeatureEditEvents): FeatureEditPanel {
  const document = slot.ownerDocument;
  const box = document.createElement("section");
  box.className = "tool-panel extrude";
  box.id = "feature-edit"; // the ids are read by the e2e test
  box.setAttribute("aria-label", "Edit feature");
  box.hidden = true;
  slot.prepend(box);
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, id = "", className = "", text = ""): HTMLElementTagNameMap[K] => {
    const e = document.createElement(tag);
    if (id) e.id = id;
    if (className) e.className = className;
    if (text) e.textContent = text;
    return e;
  };
  const say = (line: HTMLElement, words: string) => {
    line.textContent = words;
    line.hidden = words === "";
  };
  let editing: string | null = null;
  /** The open item's parts; `boxes` also hold each length's follower of the unit, which the page holds only weakly. */
  let parts: { foot: ToolFoot; boxes: LengthBox[]; region: HTMLElement; preview: HTMLElement; bodies: HTMLElement; note: HTMLElement; operationSlot: HTMLElement } | null = null;
  let inputs: [SizeKey, SizeBox][] = [];
  let flip: HTMLInputElement | null = null;
  let select: OperationPictures | null = null;
  /** How an extrude of a sketch ends (null for any other item), and its Distance row, which follows it. */
  let ends: EndsRows | null = null;
  let distances: DistanceRow | null = null;
  let checking = false;
  let bodiesReady = true;
  const symmetric = (): boolean | undefined => (ends === null ? undefined : ends.value === "symmetric");
  const typed = () => Object.fromEntries(inputs.map(([k, i]) => [k, i.value])) as Partial<Record<SizeKey, string>>;
  const sizes = () => on.sizes?.(typed(), flip?.checked, symmetric());
  const press = () => on.ok(typed(), flip?.checked, symmetric());
  const okNow = () => {
    if (parts) parts.foot.ok.disabled = checking || (select !== null && select.value !== "new" && !bodiesReady) || ends?.waiting === true;
  };
  const endShown = () => {
    if (ends) distances?.follow(ends.value);
    if (flip) flip.disabled = symmetric() === true; // it goes both ways: there is no side to turn to
    okNow();
  };
  return {
    show(f) {
      editing = f.id;
      inputs = [];
      flip = null;
      ends = null;
      distances = null;
      select = null;
      checking = false;
      bodiesReady = true;
      const boxes: LengthBox[] = [];
      const rows = parameterRows(f.shape)
        .filter((r) => r.shown)
        .map((r) => {
          const length = lengthBox(document, `edit-${r.key}`);
          boxes.push(length);
          length.field.value = String(f.sizes[r.key] ?? "");
          // Enter in a box is OK, as in any dialog.
          length.input.addEventListener("keydown", (e) => {
            if (e.key === "Enter" && parts?.foot.ok.disabled === false) press();
          });
          length.field.addEventListener("input", sizes);
          inputs.push([r.key, length.field]);
          if (f.flip === undefined) return toolRow(document, "", r.label, [length.input, length.unit]);
          // An extrude of a sketch: its one size is its distance, with Flip beside it (a tick box that looks like Extrude's button).
          flip = el("input", "edit-flip");
          flip.type = "checkbox";
          flip.checked = f.flip;
          flip.addEventListener("change", sizes);
          const turn = el("label", "", "extrude-flip");
          turn.title = "Go the other way from the sketch";
          turn.append(flip, "Flip");
          distances = distanceRow(document, length.input, length.unit, turn);
          return distances.row;
        });
      if (f.symmetric !== undefined) {
        const saved: Ends = f.symmetric ? "symmetric" : f.upTo !== undefined ? "to" : f.wall === true ? "wall" : f.through === true ? "through" : "distance";
        ends = endsRows(
          document,
          "edit-ends",
          "edit-to-face",
          saved,
          {
            pick(now, was) {
              endShown();
              if (now === "to" || was === "to") on.to?.(now === "to");
              sizes();
            },
            again: () => on.toAgain?.(),
          },
          saved,
        );
        if (f.upTo !== undefined) ends.showTo(f.upTo);
        rows.push(...ends.parts);
      }
      const region = el("p", "edit-region", "tool-note");
      const note = el("p", "edit-operation-note", "tool-note");
      const preview = el("p", "feature-edit-preview", "tool-note");
      preview.setAttribute("aria-live", "polite");
      for (const line of [region, note, preview]) line.hidden = true;
      const bodies = el("fieldset", "edit-bodies", "extrude-bodies");
      bodies.hidden = true;
      // The Operation row's place (`showOperation` fills it), as in Extrude's panel.
      const operationSlot = el("div");
      operationSlot.hidden = true;
      const foot = toolFoot(document, "feature-edit", "Use these sizes (Enter)", { ok: press, cancel: () => on.cancel() }, [preview]);
      foot.parts[0].append(note, region);
      box.replaceChildren(el("h2", "feature-edit-title", "", `Edit ${f.name}`), operationSlot, bodies, ...rows, ...foot.parts);
      parts = { foot, boxes, region, preview, bodies, note, operationSlot };
      endShown();
      box.hidden = false;
      inputs[0]?.[1].el.focus();
      inputs[0]?.[1].el.select();
    },
    showError(message) {
      if (parts) say(parts.foot.error, wordsInUnit(message, currentUnit(document)));
    },
    showPreview(words) {
      if (parts) say(parts.preview, words ?? "");
    },
    showRegion(words) {
      if (parts) say(parts.region, words ?? "");
    },
    showOperation(operation) {
      if (!parts) return;
      const { bodies, note, operationSlot } = parts;
      const follow = (op: ExtrudeOperation) => {
        bodies.hidden = op === "new";
        if (op === "new") say(note, "");
        ends?.offer(op); // a separate piece or a Join has nothing to go through, so that end lets go
        endShown();
      };
      select = operationPictures(document, "edit-operation", operation, (op) => {
        follow(op);
        on.operation?.(op);
      });
      operationSlot.replaceChildren(select.element);
      operationSlot.hidden = false;
      follow(operation);
    },
    showOperationWords(words) {
      if (!parts) return;
      parts.operationSlot.replaceChildren(el("p", "edit-operation-words", "tool-note", words));
      parts.operationSlot.hidden = false;
    },
    showBodies(choices, words, ready) {
      if (!parts) return;
      parts.bodies.replaceChildren(...bodyTicks(document, choices, (body, ticked) => on.tick?.(body, ticked)));
      say(parts.note, select === null || select.value === "new" ? "" : words);
      bodiesReady = ready;
      okNow();
    },
    get operation() {
      return select?.value ?? null;
    },
    get through() {
      return ends === null ? null : ends.value === "through";
    },
    get wall() {
      return ends === null ? null : ends.value === "wall";
    },
    get to() {
      return ends === null ? null : ends.value === "to";
    },
    showTo(label) {
      ends?.showTo(label);
      okNow();
    },
    showFlip(on) {
      if (flip) flip.checked = on;
    },
    busy(on) {
      checking = on;
      okNow();
    },
    hide() {
      editing = null;
      // Emptied while still drawn, then hidden: a button under the pointer taken out of a panel already hidden leaves Chromium
      // holding the panel as hovered, and then in memory once a new design replaces it (e2e/closed-panels.mjs).
      box.replaceChildren();
      box.hidden = true;
      parts = flip = select = ends = distances = null;
      inputs = [];
    },
    get typedNow() {
      return { typed: typed(), flip: flip?.checked, symmetric: symmetric() };
    },
    get editing() {
      return editing;
    },
  };
}
