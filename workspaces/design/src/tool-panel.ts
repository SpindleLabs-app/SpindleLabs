// The parts every tool's panel is made of (Extrude, Edit, Move, Combine,
// Chamfer, Shell, Pattern, Construct, Measure, the sketch's), so the same
// job looks and works the same in each: a row (its name, its control, its
// unit), and the foot (one message slot straight above OK and Cancel, OK
// off with the reason beside it). A panel keeps its own ids; the look is
// src/styles/tool-panel.css alone.

import { currentUnit } from "@fission/ui";
import { followUnit, sizeBox, type SizeBox } from "./properties.ts";

/** One row: `name` on the left, `controls` beside it, `unit` ("mm", "°") last. */
export function toolRow(document: Document, id: string, name: string, controls: readonly HTMLElement[], unit = ""): HTMLLabelElement {
  const row = document.createElement("label");
  row.className = "tool-row";
  if (id) row.id = id;
  const legend = document.createElement("span");
  legend.className = "tool-name";
  legend.textContent = name;
  row.append(legend, ...controls);
  if (unit !== "") row.append(unitName(document, unit));
  return row;
}

/** The unit after a box; a length's (`unit-name`) is the one chosen in Settings. */
export function unitName(document: Document, unit = ""): HTMLElement {
  const span = document.createElement("span");
  span.className = unit === "" ? "tool-unit unit-name" : "tool-unit";
  span.textContent = unit === "" ? currentUnit(document) : unit;
  return span;
}

/** A length's box and its unit, both following the unit chosen in Settings while the panel is in the page. */
export interface LengthBox {
  input: HTMLInputElement;
  field: SizeBox;
  unit: HTMLElement;
  /** Shows the unit now chosen; false once the box left the page. Keep it: the page holds it only weakly. */
  onUnit(): boolean;
}

/** `name` is said with the unit to a screen reader ("Distance in mm"), when the box's row doesn't name it. */
export function lengthBox(document: Document, id: string, name = ""): LengthBox {
  const input = numberInput(document, id);
  const named = () => void (name !== "" && input.setAttribute("aria-label", `${name} in ${currentUnit(document)}`));
  named();
  const field = sizeBox(input, () => currentUnit(document));
  const unit = unitName(document);
  const onUnit = () => {
    if (!input.isConnected) return false;
    field.reshow();
    named();
    unit.textContent = currentUnit(document);
    return true;
  };
  followUnit(document, onUnit);
  return { input, field, unit, onUnit };
}

/** A box a number is typed in: text, as a number box loses a decimal comma (issue #518). */
export function numberInput(document: Document, id: string): HTMLInputElement {
  const input = document.createElement("input");
  input.id = id;
  Object.assign(input, { type: "text", inputMode: "decimal", autocomplete: "off", spellcheck: false });
  return input;
}

/** A tick box before its words, the whole row a target. */
export function tickRow(document: Document, id: string, input: HTMLInputElement, words: string): HTMLLabelElement {
  input.type = "checkbox";
  const row = document.createElement("label");
  row.className = "tool-tick";
  if (id) row.id = id;
  row.append(input, document.createTextNode(` ${words}`));
  return row;
}

export interface ToolFoot {
  /** The message slot, then the buttons: the panel's last parts. */
  parts: [HTMLElement, HTMLElement];
  ok: HTMLButtonElement;
  cancel: HTMLButtonElement;
  error: HTMLElement;
  /** The line `wait` fills, for a panel that says it first, under its title (Extrude's next step). */
  waiting: HTMLElement;
  /** Why OK is off, in the message slot ("" for nothing); an error on show is said instead. */
  wait(words: string): void;
}

/**
 * The foot of a tool's panel: `<name>-error`, `<name>-wait`, `<name>-ok` and
 * `<name>-cancel`. `lines` are the panel's own lines for the slot (its
 * preview's words), after the error. The slot shows the first with words.
 */
export function toolFoot(document: Document, name: string, okTitle: string, on: { ok(): void; cancel(): void }, lines: readonly HTMLElement[] = []): ToolFoot {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, id: string, className: string, text = ""): HTMLElementTagNameMap[K] => Object.assign(document.createElement(tag), { id, className, textContent: text });
  const slot = Object.assign(document.createElement("div"), { className: "tool-message" });
  const error = el("p", `${name}-error`, "bad");
  error.hidden = true;
  error.setAttribute("role", "alert");
  const why = el("p", `${name}-wait`, "tool-wait");
  why.hidden = true;
  slot.append(error, ...lines, why);
  const ok = el("button", `${name}-ok`, "tool-ok", "OK");
  ok.type = "button";
  if (okTitle) ok.title = okTitle;
  ok.setAttribute("aria-describedby", why.id);
  ok.addEventListener("click", () => on.ok());
  const cancel = el("button", `${name}-cancel`, "tool-cancel", "Cancel");
  cancel.type = "button";
  cancel.addEventListener("click", () => on.cancel());
  const buttons = Object.assign(document.createElement("div"), { className: "tool-buttons" });
  buttons.append(ok, cancel);
  return {
    parts: [slot, buttons],
    ok,
    cancel,
    error,
    waiting: why,
    wait(words) {
      if (why.textContent !== words) why.textContent = words;
      why.hidden = words === "";
    },
  };
}
