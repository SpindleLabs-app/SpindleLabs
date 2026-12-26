// The Chamfer panel (step 44a-app2, chamfer-tool.ts), at the top of the
// properties as Combine's is: how many edges are picked (or how to pick
// them), the chamfer's type (Equal distance, Two distances, Distance and
// angle, as Fusion offers them), its distance, the second distance or the
// angle, Flip (which face the first size is measured along; nothing to flip
// for an equal chamfer, so hidden then), the refusal, OK and Cancel. With a
// mouse the Distance box takes the typing as the panel opens, its number
// selected, so "2" and Enter make the chamfer (Extrude's
// `typesStraightAway`); never on a touch screen, whose keyboard would cover
// the view. Enter anywhere in the panel but on a button is OK; Escape is
// Cancel. The workspace drives it. Styles: src/styles/tool-panel.css.

import { wordsInUnit } from "@fission/core";
import { currentUnit } from "@fission/ui";
import { CHAMFER_KINDS, DEFAULT_ANGLE, DEFAULT_CHAMFER, edgesWords, KIND_WORDS, type ChamferKind } from "./chamfer-tool.ts";
import { EDIT_EDGES_NOTE, type EditableChamfer } from "./chamfer.ts";
import { typesStraightAway } from "./extrude-panel.ts";
import { lengthBox, numberInput, tickRow, toolFoot, toolRow } from "./tool-panel.ts";

export interface ChamferEvents {
  /** A box, the type or Flip changed: the error put away. */
  changed(): void;
  ok(): void;
  cancel(): void;
}

/** What the boxes hold: the type, the distance (mm, as text), the second distance (mm) or the angle (degrees), and Flip. */
export interface ChamferTyped {
  kind: ChamferKind;
  first: string;
  second: string;
  flip: boolean;
}

export interface ChamferPanel {
  /** Opens a new Chamfer with `edges` picked, its boxes at the defaults; or Edit feature on a Chamfer (44a-app3), its boxes holding its size and Flip, its edges as they are. */
  show(edges: number, edit?: EditableChamfer): void;
  /** The Chamfer being edited (its id), or null for a new one. */
  readonly editing: string | null;
  /** The live preview's state (44a-app3): the volume drawn (read by the e2e test), or null with why there is none ("" says nothing); `refused` says it in red as the kernel's refusal of the size and edges now (the red wedge in the view). */
  showPreview(volume: number | null, why?: string, refused?: boolean): void;
  /** The first distance set by the arrow's drag (mm), shown in Settings' unit; the box glows while the arrow is held (`dragging`). */
  setFirst(mm: number): void;
  dragging(on: boolean): void;
  /** The number of edges picked, as the picks change. */
  setEdges(count: number): void;
  readonly typed: ChamferTyped;
  /** Why OK recorded nothing ("" hides it), in the unit chosen in Settings. */
  showError(message: string): void;
  /** OK off while the kernel checks the chamfer, so a second press can't record twice. */
  busy(on: boolean): void;
  readonly ready: boolean;
  hide(): void;
  readonly shown: boolean;
}

/** Flip's tooltip. */
export const FLIP_TITLE = "Flip: measure the first size along the other face";

/** The modeller's refusal of a size that leaves no room beside the edge, in plain words; any other as it is. */
export const plainRefusal = (words: string): string => (/chamfer is too big here/.test(words) ? "Too big for this edge. Try a smaller size." : words);

export function chamferPanel(slot: HTMLElement, on: ChamferEvents): ChamferPanel {
  const document = slot.ownerDocument;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, id = "", className = "", text = ""): HTMLElementTagNameMap[K] => {
    const e = document.createElement(tag);
    if (id) e.id = id;
    if (className) e.className = className;
    if (text) e.textContent = text;
    return e;
  };
  const box = el("section", "chamfer-panel", "tool-panel chamfer-panel"); // the ids are read by the e2e test
  box.setAttribute("aria-label", "Chamfer");
  box.hidden = true;
  slot.prepend(box);
  const title = el("h2", "chamfer-title", "", "Chamfer");
  const edges = el("p", "chamfer-edges", "tool-picked");
  const kind = el("select", "chamfer-kind", "dark-select"); // styles/dark-select.css (packages/ui)
  kind.setAttribute("aria-label", "Type");
  for (const k of CHAMFER_KINDS) {
    const o = el("option", "", "", KIND_WORDS[k]);
    o.value = k;
    kind.append(o);
  }
  const kindRow = toolRow(document, "", "Type", [kind]);
  const first = lengthBox(document, "chamfer-distance");
  const firstInput = first.input;
  const firstRow = toolRow(document, "", "Distance", [firstInput, first.unit]);
  const firstLabel = firstRow.querySelector<HTMLElement>(".tool-name")!;
  firstLabel.id = "chamfer-distance-label";
  const second = lengthBox(document, "chamfer-second");
  const secondRow = toolRow(document, "chamfer-second-row", "Distance 2", [second.input, second.unit]);
  const angle = numberInput(document, "chamfer-angle");
  const angleRow = toolRow(document, "chamfer-angle-row", "Angle", [angle], "°");
  const flip = el("input", "chamfer-flip");
  const flipRow = tickRow(document, "chamfer-flip-row", flip, "Flip");
  flipRow.title = FLIP_TITLE;
  const note = el("p", "chamfer-edit-note", "tool-note", EDIT_EDGES_NOTE);
  note.hidden = true;
  const previewWhy = el("p", "chamfer-preview-why", "tool-note");
  previewWhy.hidden = true;
  const foot = toolFoot(document, "chamfer", "Make the chamfer (Enter)", on, [previewWhy]);
  const { ok, error } = foot;
  box.append(title, edges, note, kindRow, firstRow, secondRow, angleRow, flipRow, ...foot.parts);

  let open = false;
  let editing: string | null = null;
  let count = 0;
  const showKind = () => {
    const k = kind.value as ChamferKind;
    secondRow.hidden = k !== "two";
    angleRow.hidden = k !== "angle";
    flipRow.hidden = k === "equal";
    firstLabel.textContent = k === "two" ? "Distance 1" : "Distance";
  };
  /** The kernel refused the size and edges as they are now (the preview's red words): OK would only say it again. */
  let refusedNow = false;
  const okState = () => {
    ok.disabled = ok.dataset.busy === "1" || count === 0 || refusedNow;
    foot.wait(count === 0 ? "Pick an edge first." : "");
  };
  const changed = () => {
    refusedNow = false; // not known of the new size yet, so "2" and a quick Enter still make it
    okState();
    on.changed();
  };
  kind.addEventListener("change", () => (showKind(), changed()));
  for (const input of [firstInput, second.input, angle]) input.addEventListener("input", changed);
  flip.addEventListener("change", changed);
  box.addEventListener("keydown", (e) => {
    const target = e.target as Element | null;
    // A button's own Enter clicks it; anywhere else in the panel (a box, the type, Flip) Enter is OK.
    if (e.key === "Enter" && target?.tagName !== "BUTTON") {
      e.preventDefault();
      if (!ok.disabled) on.ok();
    }
    if (e.key === "Escape") on.cancel();
  });
  return {
    show(n, edit) {
      open = true;
      editing = edit?.id ?? null;
      const size = edit?.size;
      kind.value = size === undefined || "equal" in size ? "equal" : "two" in size ? "two" : "angle";
      first.field.value = String(size === undefined ? DEFAULT_CHAMFER : "equal" in size ? size.equal : "two" in size ? size.two[0] : size.angle[0]);
      second.field.value = String(size !== undefined && "two" in size ? size.two[1] : DEFAULT_CHAMFER);
      angle.value = String(size !== undefined && "angle" in size ? size.angle[1] : DEFAULT_ANGLE);
      flip.checked = edit?.flip === true && kind.value !== "equal";
      title.textContent = edit === undefined ? "Chamfer" : `Edit ${edit.name}`;
      note.hidden = edit === undefined;
      box.dataset.editing = editing ?? "";
      this.showPreview(null);
      error.hidden = true;
      delete ok.dataset.busy;
      showKind();
      this.setEdges(n);
      box.dataset.shows = String(Number(box.dataset.shows ?? 0) + 1); // the phone's sheet opens again for a Chamfer started over an open one
      box.hidden = false;
      // With a mouse the cursor waits in the Distance box, its number selected (Extrude's feel); never on a touch screen.
      if (typesStraightAway(document)) {
        firstInput.focus({ preventScroll: true });
        firstInput.select();
      }
    },
    setEdges(n) {
      if (count !== n) refusedNow = false;
      count = n;
      const touch = document.defaultView?.matchMedia?.("(pointer: coarse)").matches === true;
      edges.textContent = edgesWords(n, touch);
      edges.classList.toggle("tool-empty", n === 0);
      okState();
    },
    get typed() {
      const k = kind.value as ChamferKind;
      return { kind: k, first: first.field.value, second: k === "angle" ? angle.value : second.field.value, flip: k !== "equal" && flip.checked };
    },
    showError(message) {
      error.textContent = wordsInUnit(plainRefusal(message), currentUnit(document));
      error.hidden = message === "";
    },
    busy(b) {
      if (b) ok.dataset.busy = "1";
      else delete ok.dataset.busy;
      okState();
    },
    get ready() {
      return !ok.disabled;
    },
    get editing() {
      return editing;
    },
    showPreview(volume, why = "", refused = false) {
      box.dataset.previewVolume = volume === null ? "" : volume.toFixed(3);
      box.dataset.previewRefused = String(refused);
      previewWhy.textContent = refused ? wordsInUnit(plainRefusal(why), currentUnit(document)) : why;
      previewWhy.classList.toggle("bad", refused);
      previewWhy.hidden = why === "";
      refusedNow = refused;
      okState();
    },
    setFirst(mm) {
      first.field.value = String(mm);
    },
    dragging(on) {
      firstInput.classList.toggle("tool-dragged", on);
    },
    hide() {
      open = false;
      editing = null;
      this.showPreview(null);
      box.hidden = true;
      error.hidden = true;
      if (box.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    },
    get shown() {
      return open;
    },
  };
}
