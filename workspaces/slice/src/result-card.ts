// What a slice came to, first on the print panel: how long it prints and how much plastic it takes, big; what the
// plastic costs, at a price typed in place; whether supports are needed; anything to know before printing, never folded
// away; and the rest (layers, metres, the filament the time is for) in a fold. The same card says that it is being worked
// out, why it can't be printed, and what was saved. It only draws what the panel (print-panel.ts) tells it.
// Styles: src/styles/slice-result.css.

import type { FilamentType, SupportStyle } from "@fission/core";
import { filamentName, grams, leftOutSupportsWords, plasticCost, PRICE_KEY, type PrintFacts, readPrice, rememberedPrice, supportsHint, timeWords, unprintedWords } from "@fission/print";

/** The big line while the numbers are being worked out, and when the plate can't be printed with these settings. */
export const WORKING_WORDS = "Working out time and plastic…";
export const REFUSED_WORDS = "Can't be printed like this";
/** The button's words when nothing is worked out yet. */
export const SLICE_WORDS = "Work out time and plastic";
/** Why a big plate waits for that press. */
export const BIG_WORDS = "A plate this size takes a while to work out, so it waits for you.";
/** Said after the left-out supports' warning. */
export const LEFT_OUT_WHERE = "Preview shows where.";
/** Said after a saved file goes into the print log. */
export const PRINT_LOGGED_WORDS = "Added to your print log.";

/** What the card shows now. */
export interface CardState {
  /** A slice is under way for what is on screen. */
  working: boolean;
  /** The result for the very settings and design on screen, or null. */
  result: { facts: PrintFacts; filament: FilamentType } | null;
  /** Why the plate can't be printed with these settings, in words, or null. */
  refused: string | null;
  /** What just happened, in a few words ("The design changed."), or "". */
  note: string;
  /** Whether that is something that went wrong. */
  bad: boolean;
  /** The file just saved, and whether the print log has it. */
  saved: { name: string; logged: boolean } | null;
  /** Whether to offer the button that works it out, and whether to say that the plate is a big one. */
  offer: "no" | "yes" | "big";
  /** Whether Supports is on now. */
  supportsOn: boolean;
}

export interface ResultCard {
  readonly element: HTMLElement;
  show(state: CardState): void;
  /** Shows the progress bar (null: takes it away), 0 to 1, or undefined while the engine has said nothing yet. */
  progress(at: { value: number | undefined; words: string } | null): void;
}

/** "8.3 g of PLA", or nothing when the weight is no number of grams. */
const plasticWords = (facts: PrintFacts): string[] => (plasticCost(facts.filamentG, 1) === null ? [] : [`${grams(facts.filamentG)} g of PLA`]);

/** The result in one line for a screen reader: "14 min of printing, 8.3 g of PLA". */
export function resultWords(facts: PrintFacts): string {
  const time = timeWords(facts.printTimeS);
  return [...(time === null ? [] : [`${time} of printing`]), ...plasticWords(facts)].join(", ");
}

export function resultCard(doc: Document, storage: Pick<Storage, "getItem"> | null, on: { slice(): void; supports(to: SupportStyle): void }): ResultCard {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, id: string, className: string, text = "") => {
    const e = doc.createElement(tag);
    if (id) e.id = id;
    if (className) e.className = className;
    if (text) e.textContent = text;
    return e;
  };
  const element = el("div", "slice-page-result", "slice-result lab-panel-card");
  // The two numbers, or the one line in their place.
  const main = el("p", "slice-page-live", "slice-result-main");
  main.tabIndex = -1;
  const time = el("strong", "slice-page-time", "slice-result-time");
  const plastic = el("span", "slice-page-plastic", "slice-result-plastic");
  const bar = el("div", "", "slice-page-progress slice-result-progress");
  bar.hidden = true;
  const meter = el("progress", "", "slice-page-meter");
  meter.max = 1;
  const stage = el("span", "", "slice-page-stage");
  bar.append(meter, stage);
  const status = el("p", "slice-page-status", "slice-page-slice-words slice-result-status");
  status.setAttribute("role", "status");
  const button = el("button", "slice-page-slice", "slice-page-slice", SLICE_WORDS);
  button.type = "button";
  button.addEventListener("click", () => on.slice());

  // The money, with the price per kg the user's to change in place.
  const cost = el("p", "slice-page-cost", "slice-page-cost slice-result-cost");
  const costText = el("span", "slice-page-cost-words", "slice-page-cost-words");
  const priceWrap = el("label", "", "slice-page-price");
  priceWrap.title = "What a 1 kg spool of your filament costs, in Australian dollars. Your price is remembered.";
  const price = el("input", "slice-page-price", "");
  price.type = "text";
  price.inputMode = "decimal";
  price.autocomplete = "off";
  price.setAttribute("aria-label", "Your filament's price, A$ per kg");
  let pricePerKg = rememberedPrice(storage);
  price.value = String(pricePerKg);
  priceWrap.append(doc.createTextNode("at A$"), price, doc.createTextNode("per kg"));
  cost.append(costText, doc.createTextNode(" "), priceWrap);

  // Whether supports are needed, from the overhangs, and one button that switches them when the choice disagrees.
  const hint = el("div", "slice-page-supports-hint", "slice-page-supports-hint slice-result-supports");
  const hintWords = el("span", "slice-page-supports-hint-words", "slice-page-supports-hint-words");
  const flip = el("button", "slice-page-supports-flip", "slice-page-supports-flip");
  flip.type = "button";
  hint.append(hintWords, flip);
  let flipTo: SupportStyle | null = null;
  flip.addEventListener("click", () => {
    if (flipTo !== null) on.supports(flipTo);
  });

  // To know before printing: walls and supports left out, and bodies that don't start level.
  const unprinted = el("p", "slice-page-unprinted", "lab-panel-warn");
  const leftOut = el("p", "slice-page-left-out", "lab-panel-warn");
  const level = el("p", "slice-page-level", "lab-panel-warn");

  const details = el("details", "slice-page-details", "fold");
  const summary = doc.createElement("summary");
  summary.append(el("span", "", "", "Details"));
  const list = el("dl", "", "slice-result-details");
  const row = (label: string, id: string) => {
    const value = el("dd", id, "");
    list.append(el("dt", "", "", label), value);
    return value;
  };
  const layers = row("Layers", "slice-page-layers");
  const metres = row("Filament used", "slice-page-metres");
  const profile = row("Time is for", "slice-page-profile");
  const extra = el("p", "", "lab-panel-says", "Heating up and levelling the plate come on top of the time.");
  details.append(summary, list, extra);

  // The warnings right under the numbers, the shorter first: on a phone the sheet shows only a few lines under them.
  element.append(main, bar, status, button, leftOut, unprinted, level, cost, hint, details);

  let shown: CardState | null = null;
  const showCost = () => {
    const words = shown?.result ? plasticCost(shown.result.facts.filamentG, pricePerKg) : null;
    cost.hidden = words === null;
    costText.textContent = words ?? "";
  };
  price.addEventListener("input", () => {
    const p = readPrice(price.value);
    price.setAttribute("aria-invalid", String(p === null));
    if (p === null) return; // the line keeps the last price that read
    pricePerKg = p;
    try {
      (storage as Storage | null)?.setItem?.(PRICE_KEY, String(p));
    } catch {
      // storage blocked: the price still holds for this page
    }
    showCost();
  });

  const showStatus = (s: CardState) => {
    status.classList.toggle("lab-panel-bad", s.refused !== null || (s.bad && s.saved === null));
    status.classList.toggle("slice-result-saved", s.saved !== null);
    if (s.saved !== null) {
      status.replaceChildren(
        el("strong", "", "", "Saved"),
        doc.createTextNode(" "),
        el("span", "slice-page-saved-name", "slice-result-file", s.saved.name),
        ...(s.saved.logged ? [doc.createTextNode(" "), el("span", "", "lab-panel-says", PRINT_LOGGED_WORDS)] : []),
      );
      return;
    }
    const words = s.refused ?? (s.note || (s.offer === "big" ? BIG_WORDS : ""));
    if (status.textContent !== words) status.textContent = words;
  };

  return {
    element,
    show(s) {
      shown = s;
      const pressed = doc.activeElement === button || doc.activeElement === flip;
      const facts = s.result?.facts ?? null;
      element.dataset.state = facts ? "result" : s.working ? "working" : s.refused !== null ? "refused" : "none";
      if (facts) {
        const t = timeWords(facts.printTimeS);
        time.textContent = t ?? "";
        plastic.textContent = plasticWords(facts).join("");
        main.replaceChildren(...(t === null ? [] : [time, doc.createTextNode(" ")]), plastic);
      } else main.textContent = s.working ? WORKING_WORDS : s.refused !== null ? REFUSED_WORDS : "";
      main.hidden = main.textContent === "";
      showStatus(s);
      button.hidden = s.offer === "no";
      showCost();
      const warn = (e: HTMLElement, words: string | null | undefined) => {
        e.hidden = !words;
        e.textContent = words ?? "";
      };
      warn(unprinted, facts && unprintedWords(facts));
      const bare = facts && leftOutSupportsWords(facts);
      warn(leftOut, bare && `${bare} ${LEFT_OUT_WHERE}`);
      warn(level, facts?.levelNote);
      // A refusal that asks for supports ("Turn Supports on") gets the button that does it.
      const h = facts?.overhangMm2 !== undefined ? supportsHint(facts.overhangMm2, s.supportsOn) : null;
      const asked = s.refused !== null && !s.supportsOn && /Turn Supports on/.test(s.refused);
      // A support left out has said what matters: "Supports not needed" under it would say the opposite, "recommended" what is on already.
      hint.hidden = (h === null && !asked) || !!bare;
      hint.dataset.recommended = String(h?.recommended ?? asked);
      hintWords.textContent = h?.words ?? "";
      flipTo = asked ? "normal" : (h?.flip?.to ?? null);
      flip.hidden = flipTo === null;
      flip.textContent = asked ? "Turn supports on" : (h?.flip?.label ?? "");
      details.hidden = facts === null;
      // The button pressed is gone with what it asked for: the keyboard stays on the card, at what it brought.
      if (pressed && (button.hidden || flip.hidden || hint.hidden) && (doc.activeElement === null || doc.activeElement === doc.body || (doc.activeElement as HTMLElement).closest("[hidden]") !== null)) main.focus();
      if (facts && s.result) {
        layers.textContent = String(facts.layers);
        metres.textContent = `${(facts.filamentMm / 1000).toFixed(2)} m`;
        profile.textContent = filamentName(s.result.filament);
      }
    },
    progress(at) {
      bar.hidden = at === null;
      if (at === null) return;
      if (at.value === undefined) meter.removeAttribute("value");
      else meter.value = at.value;
      stage.textContent = at.words;
    },
  };
}
