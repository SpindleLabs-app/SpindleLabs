// What an extrude does, as three small pictures with their words: Separate
// piece, Add to it, Cut away (Fusion's New body, Join and Cut, which each
// picture's tooltip still says), and Intersect, the rare one, as a word
// beside them. One press each, and one key each for the three: letters no
// typed size uses, so they work with the cursor in the Distance box too.
// Radio buttons underneath, so a screen reader and the arrow keys know them.
// Shown by the Extrude panel and Edit feature. Styles: src/styles/operation-pictures.css.

import { iconSvg, type IconName } from "@fission/ui";
import { EXTRUDE_OPERATION_WORDS, EXTRUDE_OPERATIONS, type ExtrudeOperation } from "./extrude-operation.ts";

/** Each picture, its key, and what it does in words, with the name other CAD programs give it. */
const PICTURES: Record<ExtrudeOperation, { icon?: IconName; key?: string; title: string }> = {
  new: { icon: "piece-separate", key: "P", title: "Separate piece (P): a body of its own, touching or not. Other programs call it New body" },
  join: { icon: "piece-add", key: "A", title: "Add to it (A): becomes one piece with the bodies ticked. Other programs call it Join" },
  cut: { icon: "piece-cut", key: "X", title: "Cut away (X): takes its shape out of the bodies ticked, as a hole or a pocket" },
  intersect: { title: "Intersect: keeps only what the extrude shares with each body ticked" },
};

/** The operation letter `key` picks (either case), or null. */
export function operationOfKey(key: string): ExtrudeOperation | null {
  return EXTRUDE_OPERATIONS.find((op) => PICTURES[op].key === key.toUpperCase()) ?? null;
}

export interface OperationPictures {
  readonly element: HTMLElement;
  /** The operation picked; setting it reports nothing. */
  value: ExtrudeOperation;
}

/** The pictures, `id` on their group and each radio button's `value` its operation; `on` hears every press, of the one shown too, never `value` being set. */
export function operationPictures(document: Document, id: string, first: ExtrudeOperation, on: (operation: ExtrudeOperation) => void): OperationPictures {
  const element = document.createElement("div");
  element.id = id;
  element.className = "operation-pictures";
  element.setAttribute("role", "radiogroup");
  element.setAttribute("aria-label", "What the extrude does");
  const radios = new Map<ExtrudeOperation, HTMLInputElement>();
  for (const op of EXTRUDE_OPERATIONS) {
    const { icon, key, title } = PICTURES[op];
    const label = document.createElement("label");
    label.className = "operation-pictures-one";
    label.title = title;
    const radio = document.createElement("input");
    Object.assign(radio, { type: "radio", name: id, value: op });
    radio.checked = op === first;
    if (key) radio.setAttribute("aria-keyshortcuts", key);
    radio.addEventListener("click", () => on(op)); // the arrow keys and a letter click it too; the one shown pressed again is a pick by hand
    const words = document.createElement("span");
    words.textContent = EXTRUDE_OPERATION_WORDS[op];
    label.append(radio, ...(icon ? [iconSvg(document, icon, 24)] : []), words);
    radios.set(op, radio);
    element.append(label);
  }
  return {
    element,
    get value() {
      return EXTRUDE_OPERATIONS.find((op) => radios.get(op)!.checked) ?? "new";
    },
    set value(op) {
      radios.get(op)!.checked = true;
    },
  };
}
