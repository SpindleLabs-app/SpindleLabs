// H5g1: "Choose from a list", the fallback for a face too small or too hidden to tap (a 1 mm face on a phone, a face
// behind another): every face of the part by its name while faces are picked, each row a button that does exactly
// what a tap on that face does (the page sends it through the same pick), and a Show button that turns the view to
// it and lights it, so two faces with the same name can be told apart. Names repeated on the part are numbered in the
// list only ("Side face, 2 of 3"); what is kept is the face's own name, as a tap keeps it.

import type { BodyFaces } from "@fission/core";
import type { HeldFace } from "./picks.ts";

/** The list's own summary line, closed. */
export const FACE_LIST_WORDS = "Choose from a list";

/** Under the summary, open: what a row does. */
export const FACE_LIST_ABOUT = "For a face too small or hidden to tap: each name does what a tap on that face does.";

/** One face of the part as the list shows it. */
export interface FaceChoice {
  /** The face's place in the part's faces, as a tap's pick gives it. */
  index: number;
  /** The words on its button: its name, numbered when the part has others of the same name. */
  words: string;
  /** Whether the group being picked has it now. */
  chosen: boolean;
  /** Why it can't be picked (no name of its own after the last edit), or null. */
  refused: string | null;
}

/**
 * Every face of the part in its own order: `chosen` from the faces the group being picked has (by stable id), names
 * shared by several faces numbered "k of n" in that order, a face with no stable name refused in the words a tap gets
 * (`whyNot`, page.ts pickedFace). Pure.
 */
export function faceChoices(faces: Pick<BodyFaces, "faces" | "labels">, picked: readonly HeldFace[], whyNot: (index: number) => string | null): FaceChoice[] {
  const has = new Set(picked.map((f) => f.ref.id));
  const total = new Map<string, number>();
  for (const l of faces.labels) total.set(l, (total.get(l) ?? 0) + 1);
  const seen = new Map<string, number>();
  return faces.faces.map((ref, index) => {
    const label = faces.labels[index] ?? `Face ${index + 1}`;
    const k = (seen.get(label) ?? 0) + 1;
    seen.set(label, k);
    const n = total.get(label) ?? 1;
    return { index, words: n > 1 ? `${label}, ${k} of ${n}` : label, chosen: ref !== null && has.has(ref.id), refused: whyNot(index) };
  });
}

/** What the list does: a row's tap (as a tap on the face), Show (the view turned to it), and whether it is open. */
export interface FaceListUi {
  choices: readonly FaceChoice[];
  open: boolean;
  toggle: (open: boolean) => void;
  tap: (index: number) => void;
  show: (index: number) => void;
}

/** The list under a group's Done picking button: closed to one summary line, open to a row a face. */
export function faceListSection(doc: Document, ui: FaceListUi): HTMLElement {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const box = el("details", "fold testlab-face-list");
  box.open = ui.open;
  box.append(el("summary", undefined, FACE_LIST_WORDS));
  box.addEventListener("toggle", () => {
    if (box.open !== ui.open) ui.toggle(box.open);
  });
  box.append(el("p", "testlab-face-list-about", FACE_LIST_ABOUT));
  const list = el("ul", "testlab-face-list-rows");
  for (const c of ui.choices) {
    const li = el("li");
    li.dataset.face = String(c.index);
    const pick = el("button", "testlab-face-list-pick", c.words);
    pick.type = "button";
    pick.dataset.testlab = "face-list-pick";
    pick.setAttribute("aria-pressed", String(c.chosen));
    if (c.refused !== null) {
      pick.disabled = true;
      pick.title = c.refused;
    }
    pick.addEventListener("click", () => ui.tap(c.index));
    const show = el("button", "testlab-face-list-show", "Show");
    show.type = "button";
    show.dataset.testlab = "face-list-show";
    show.setAttribute("aria-label", `Show ${c.words}`);
    show.addEventListener("click", () => ui.show(c.index));
    li.append(pick, show);
    list.append(li);
  }
  box.append(list);
  return box;
}
