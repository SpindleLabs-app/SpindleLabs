// File ▾ Export 3MF or OBJ… (step 77): one menu item that asks which, so
// File ▾ still fits a 375 × 667 phone. The shared frame (dialog-shell.ts),
// with a row for each format saying what it is for; choosing one saves it.
// Styles: styles/export-choice.css.

import { dialogButton, dialogShell } from "@fission/ui";
import { DOWNLOAD_3MF, DOWNLOAD_OBJ } from "./mesh-export.ts";

/** The formats offered, in order: the action each runs and the words under its name. */
export const EXPORT_CHOICES = [
  { id: "export-choice-3mf", action: DOWNLOAD_3MF, name: "3MF", words: "For a slicer: sizes in millimetres, each body its own object." },
  { id: "export-choice-obj", action: DOWNLOAD_OBJ, name: "OBJ", words: "For another 3D program: each body its own object (OBJ has no units; the numbers are millimetres)." },
] as const;

export const EXPORT_CHOICE_ID = "file-export-mesh";
export const EXPORT_CHOICE_LABEL = "Export 3MF or OBJ…";

export interface ExportChoice {
  ask(): void;
  readonly open: boolean;
}

/** The dialog, in `slot`'s page; `choose` runs with the chosen format after it closes. */
export function exportChoice(slot: HTMLElement, choose: (format: (typeof EXPORT_CHOICES)[number]) => void): ExportChoice {
  const document = slot.ownerDocument;
  const box = dialogShell(document, { id: "export-choice-dialog", title: "Export every body shown as", className: "export-choice", size: "question", into: slot });
  box.title.id = "export-choice-heading";
  box.dialog.setAttribute("aria-labelledby", box.title.id);
  const list = document.createElement("div");
  list.className = "export-choice-list";
  for (const c of EXPORT_CHOICES) {
    const b = document.createElement("button");
    b.type = "button";
    b.id = c.id;
    const name = document.createElement("strong");
    name.textContent = c.name;
    const words = document.createElement("span");
    words.textContent = c.words;
    b.append(name, words);
    b.addEventListener("click", () => {
      box.finish();
      choose(c);
    });
    list.append(b);
  }
  box.body.append(list);
  const cancel = dialogButton(document, "Cancel", "plain", "export-choice-cancel");
  cancel.addEventListener("click", () => box.finish());
  box.foot.append(cancel);
  return {
    ask() {
      box.show(cancel);
    },
    get open() {
      return box.open;
    },
  };
}
