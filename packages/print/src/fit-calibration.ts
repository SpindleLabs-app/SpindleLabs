// Printer fits: the pop-up, opened from SliceLab's Printer settings, that measures the printer for fits.ts. Step 1
// downloads the test piece's print file (fit-piece.ts, sliced by the engine like any body); step 2 takes the seven caliper
// numbers, says at once what they mean or why they can't be right, and keeps them in this browser for the nozzle chosen
// (no account, works offline). Sizes in the design never change: the examples show the size typed, the size it should come
// out and the size the printer is asked for, side by side. The pop-up's frame is passed in (@fission/ui's dialogShell), so
// this package needs no user interface of its own. Styles: src/styles/fit-cal.css.

import { FIT_CELL, FIT_CELLS } from "./fit-piece.ts";
import { fitSizes, forgetMeasures, keepMeasures, keptMeasures, PIECE, profileFor, profileOf, profileWords, sizesWords, type Fit, type FitMeasures, type FitProfile } from "./fits.ts";
import type { NozzleType } from "./choices.ts";

export interface FitCalibrationEvents {
  /** The nozzle the fits are for: SliceLab's choice. */
  nozzle(): NozzleType;
  /** Makes and saves the test piece's print file; saved false when the save box was closed. `alive()` turns false once the dialog is closed. */
  testPiece(alive: () => boolean): Promise<{ saved: boolean; name: string }>;
  /** Called when the fits kept change (saved or forgotten), so SliceLab's line can say so. */
  changed?(): void;
  /** Today, for when a piece was measured (the tests' own); left out, new Date(). */
  now?(): Date;
}

export interface FitCalibration {
  ask(): void;
  readonly open: boolean;
}

/** The pop-up's frame as it is used here (@fission/ui's DialogShell). */
export interface FitFrame {
  readonly dialog: HTMLDialogElement;
  readonly title: HTMLElement;
  readonly close: HTMLButtonElement;
  readonly body: HTMLElement;
  readonly foot: HTMLElement;
  show(focus?: HTMLElement | null): void;
  readonly open: boolean;
}

/** The examples shown under a result: what three common fits print at. */
export const FIT_EXAMPLES: readonly (readonly [Fit, number])[] = [
  [{ role: "hole", kind: "bolt-normal" }, 3],
  [{ role: "hole", kind: "slide", partner: "bought" }, 6],
  [{ role: "peg", kind: "slide", partner: "printed" }, 8],
];

/** The seven boxes in order: what each is, and where its number goes in FitMeasures. */
export const FIT_BOXES: readonly { id: string; label: string; size: number; put: (m: { length: number; pegs: number[]; holes: number[] }, v: number) => void; get: (m: FitMeasures) => number }[] = [
  { id: "fit-cal-length", label: "Plate length", size: PIECE.length, put: (m, v) => (m.length = v), get: (m) => m.length },
  ...PIECE.sizes.map((d, i) => ({ id: `fit-cal-peg-${d}`, label: `${d} mm peg`, size: d, put: (m: { pegs: number[] }, v: number) => void (m.pegs[i] = v), get: (m: FitMeasures) => m.pegs[i]! })),
  ...PIECE.sizes.map((d, i) => ({ id: `fit-cal-hole-${d}`, label: `${d} mm hole`, size: d, put: (m: { holes: number[] }, v: number) => void (m.holes[i] = v), get: (m: FitMeasures) => m.holes[i]! })),
];

/** A typed number: "15.18", " 15,18 " (a comma for the point, as many keyboards type it); anything else NaN. */
export function typedMm(text: string): number {
  const t = text.trim().replace(",", ".");
  return /^\d+(\.\d+)?$|^\.\d+$/.test(t) ? Number(t) : NaN;
}

/** The fits line in SliceLab's Printer settings: measured (and when) or typical, for `nozzle`. */
export function fitsLine(storage: Pick<Storage, "getItem"> | null, nozzle: NozzleType): string {
  const kept = keptMeasures(storage, nozzle);
  const which = nozzle === "high-flow" ? "High Flow" : "Standard";
  if (!kept) return `Fits: typical sizes for the ${which} nozzle (not measured yet).`;
  const day = new Date(kept.at);
  const when = Number.isNaN(day.getTime()) ? "" : ` on ${day.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: "Australia/Perth" })}`;
  return `Fits: measured on your printer${when} (${which} nozzle).`;
}

/** The piece from above, as a small drawing: holes as rings, pegs filled, each named under it. */
function pieceDrawing(document: Document): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg") as SVGSVGElement;
  svg.setAttribute("viewBox", `-1 -7 ${PIECE.length + 2} ${FIT_CELL + 15}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `The test piece from above: a ${PIECE.length} mm plate with 5, 10 and 15 mm holes and 15, 10 and 5 mm pegs`);
  svg.classList.add("fit-cal-drawing");
  const add = (tag: string, attrs: Record<string, string | number>, text?: string) => {
    const e = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    if (text) e.textContent = text;
    svg.append(e);
  };
  add("rect", { x: 0, y: 0, width: PIECE.length, height: FIT_CELL, rx: 0.5, class: "fit-cal-plate" });
  add("text", { x: PIECE.length / 2, y: -2, "text-anchor": "middle", class: "fit-cal-note" }, `plate length ${PIECE.length} mm`);
  FIT_CELLS.forEach(([d, kind], i) => {
    const cx = FIT_CELL / 2 + i * FIT_CELL;
    add("circle", { cx, cy: FIT_CELL / 2, r: d / 2, class: kind === "hole" ? "fit-cal-hole" : "fit-cal-peg" });
    add("text", { x: cx, y: FIT_CELL + 5.5, "text-anchor": "middle", class: "fit-cal-note" }, `${d} ${kind}`);
  });
  return svg;
}

/** Fills `frame` and answers its buttons. `ask` opens it; closed, the focus goes back to the button that opened it. */
export function fitCalibration(frame: FitFrame, storage: Storage | null, events: FitCalibrationEvents): FitCalibration {
  const { dialog } = frame;
  const document = dialog.ownerDocument;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, id: string, text = "", className = "") => {
    const e = document.createElement(tag);
    if (id) e.id = id;
    if (text) e.textContent = text;
    if (className) e.className = className;
    return e;
  };
  const button = (id: string, text: string, main = false) => {
    const b = el("button", id, text, `dialog-shell-button${main ? " dialog-shell-main" : ""}`);
    b.type = "button";
    return b;
  };
  frame.title.id = "fit-cal-heading";
  dialog.setAttribute("aria-labelledby", "fit-cal-heading");
  frame.close.id = "fit-cal-close";
  const intro = el(
    "p",
    "fit-cal-intro",
    "Every printer prints holes a little small and outsides a little big. Print this test piece once, measure it, and SpindleLabs knows by how much. The sizes in your design never change; only the size sent to the printer does.",
  );
  // Placeholders never pretend to work: tagging a hole with its fit comes next (P10), so this says so.
  const soon = el("p", "fit-cal-soon", "Coming next: holes and pegs you tag with + Fit under a circle's Diameter (an M3 bolt, a 6 mm pin) print at the size that fits. For now this measures your printer and shows what those sizes would be.", "dialog-shell-note");
  const step1 = el("h3", "fit-cal-step1", "1. Print the test piece");
  const step1Words = el("p", "fit-cal-step1-words", "A plate 120 × 20 × 2 mm with three holes and three pegs, 10 to 20 minutes in PLA plus heating up, with the quality and walls chosen in SliceLab.");
  const download = button("fit-cal-download", "Download test piece");
  /** What came of the download, beside its button; what the numbers mean is under theirs. */
  const piece = el("p", "fit-cal-piece");
  piece.setAttribute("role", "status");
  const step2 = el("h3", "fit-cal-step2", "2. Measure it with calipers");
  const step2Words = el("p", "fit-cal-step2-words", "Let it cool first. Measure each peg halfway up and each hole across its widest, to 0.01 mm.");
  const boxes = el("div", "fit-cal-boxes");
  boxes.className = "fit-cal-boxes";
  const inputs = FIT_BOXES.map((b) => {
    const wrap = document.createElement("label");
    wrap.className = "fit-cal-box";
    wrap.append(el("span", "", b.label));
    const input = el("input", b.id);
    input.type = "text";
    input.inputMode = "decimal";
    input.autocomplete = "off";
    input.placeholder = b.size.toFixed(2);
    input.setAttribute("aria-label", `${b.label} in mm, as measured (meant to be ${b.size} mm)`);
    wrap.append(input, el("span", "", "mm"));
    boxes.append(wrap);
    return input;
  });
  const result = el("p", "fit-cal-result");
  result.setAttribute("role", "status");
  const examples = el("ul", "fit-cal-examples");
  const forget = button("fit-cal-forget", "Use typical");
  forget.title = "Forgets the measured test piece for this nozzle, so the typical sizes are used again.";
  const save = button("fit-cal-save", "Save my fits", true);
  frame.body.append(intro, soon, step1, step1Words, pieceDrawing(document), download, piece, step2, step2Words, boxes, result, examples);
  frame.foot.append(forget, save);

  const measures = (): FitMeasures => {
    const m = { length: NaN, pegs: [NaN, NaN, NaN], holes: [NaN, NaN, NaN] };
    FIT_BOXES.forEach((b, i) => b.put(m, typedMm(inputs[i]!.value)));
    return { length: m.length, pegs: m.pegs as [number, number, number], holes: m.holes as [number, number, number] };
  };
  const say = (text: string, bad: boolean, at = result) => {
    at.textContent = text;
    at.classList.toggle("fit-cal-bad", bad);
  };
  const showExamples = (p: FitProfile | null) => {
    examples.replaceChildren();
    if (!p) return;
    for (const [fit, d] of FIT_EXAMPLES) {
      const s = fitSizes(p, fit, d);
      if ("refused" in s) continue;
      const li = document.createElement("li");
      li.textContent = sizesWords(fit, s);
      examples.append(li);
    }
  };
  /** What the boxes say now: nothing typed shows the profile in use; all seven typed shows what they mean; some typed says what's missing. */
  const refresh = () => {
    const typed = inputs.filter((i) => i.value.trim() !== "").length;
    const inUse = profileFor(storage, events.nozzle());
    forget.disabled = keptMeasures(storage, events.nozzle()) === null;
    if (typed === 0) {
      save.disabled = true;
      say(profileWords(inUse), false);
      showExamples(inUse);
      return;
    }
    const p = profileOf(measures());
    if ("refused" in p) {
      save.disabled = true;
      say(typed < inputs.length ? `Type all seven numbers (${typed} of ${inputs.length} so far). ${p.refused}` : p.refused, typed === inputs.length);
      showExamples(null);
      return;
    }
    save.disabled = false;
    say(`${profileWords(p)} Not saved yet.`, false);
    showExamples(p);
  };
  for (const input of inputs) input.addEventListener("input", refresh);
  const fill = () => {
    const kept = keptMeasures(storage, events.nozzle());
    FIT_BOXES.forEach((b, i) => (inputs[i]!.value = kept ? String(Number(b.get(kept.measured).toFixed(3))) : ""));
  };
  save.addEventListener("click", () => {
    const r = keepMeasures(storage, events.nozzle(), measures(), events.now?.() ?? new Date());
    if ("refused" in r) {
      say(r.refused, true);
      return;
    }
    events.changed?.();
    refresh();
    say(`Saved. ${profileWords(r)}`, false);
    save.disabled = true;
  });
  forget.addEventListener("click", () => {
    forgetMeasures(storage, events.nozzle());
    events.changed?.();
    fill();
    refresh();
  });
  let generation = 0;
  let busy = false;
  download.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    download.disabled = true;
    const mine = generation;
    const alive = () => mine === generation && dialog.open;
    say("Slicing the test piece…", false, piece);
    try {
      const r = await events.testPiece(alive);
      if (alive()) say(r.saved ? `Saved ${r.name}. Print it, then type what you measure below.` : "Not saved.", false, piece);
    } catch (e) {
      if (alive()) say(e instanceof Error ? e.message : String(e), true, piece);
    } finally {
      busy = false;
      download.disabled = false;
    }
  });
  dialog.addEventListener("close", () => {
    generation++;
    document.getElementById("slice-page-fits-open")?.focus();
  });
  return {
    ask() {
      if (frame.open) return;
      fill();
      refresh();
      if (!busy) say("", false, piece);
      frame.show(download); // the first step; the frame opens at its top
    },
    get open() {
      return frame.open;
    },
  };
}
