// The print preview and its time-lapse: SliceLab's Preview button opens this full-screen view of the print in 3D (orbit,
// pan, zoom), every line coloured by what it is. The Layer slider shows the print up to a layer; Play lays it down move by
// move with the nozzle, at 1× to 1,000× the clock, and the Time slider scrubs. All three share one clock, the G-code
// played through the replayer (core's print/playback.ts), so what plays is what the printer gets. The Show card turns each
// kind of line on and off (walls, infill, supports, the prime line, and the moves without plastic between them); a print
// with supports also has "All", "No supports" and "Only supports" one tap away. Hiding a kind never changes the
// clock. Nothing is saved into the project. Styles: src/styles/print-preview.css.

import { layerDone, type LeftOutSupport, momentAt, PRINT_KINDS, type Playback, type PrintKind } from "@fission/core";
import { layerNearest, leftOutPreviewWords } from "./left-out-supports.ts";

/** The 3D view the preview draws into (the viewport's printView; tests pass a stand-in). */
export interface PreviewView {
  setTime(t: number): void;
  /** Draws only the plastic of `kinds`, and the travel moves when `travel`. */
  setShown(kinds: ReadonlySet<PrintKind>, travel: boolean): void;
  frame(): void;
  /** Outlines each box, over everything (where supports were left out), number `current` thicker. */
  outline(boxes: readonly LeftOutSupport[], current?: number): void;
  /** Moves the camera to one of them, from the side it already looks from, in the middle of `free`, the part of the view (px) no card covers. */
  lookAt(box: LeftOutSupport, free?: FreeArea): void;
  resize(): void;
  dispose(): void;
}

/** A part of the view, in CSS pixels from its top left corner. */
export interface FreeArea {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The time-lapse speeds offered: times the clock. */
export const SPEEDS: readonly number[] = [1, 10, 100, 1000];

/** How long the default speed's time-lapse may take at most (s): the slowest speed that plays the whole print within it. */
export const TARGET_SECONDS = 40;

/**
 * The most real time (ms) one frame of the time-lapse moves the clock on by: a slow computer (a frame every few
 * seconds) plays slower rather than skipping layers and running to the end before Pause can be pressed, and a tab
 * hidden for a minute carries on from where it was when it comes back.
 */
export const MAX_FRAME_MS = 100;

/** The default speed: the slowest offered that plays `seconds` of clock in TARGET_SECONDS or less, else the fastest. */
export function defaultSpeed(seconds: number): number {
  return SPEEDS.find((s) => seconds / s <= TARGET_SECONDS) ?? SPEEDS[SPEEDS.length - 1];
}

/** The kinds' names in the legend. */
export const KIND_NAMES: Record<PrintKind, string> = {
  "outer-wall": "Outer wall",
  "inner-wall": "Inner wall",
  "solid-infill": "Solid layers",
  "sparse-infill": "Infill",
  support: "Support",
  prime: "Prime line, warm-up loop and brim",
  other: "Other",
};
export const TRAVEL_NAME = "Moves without plastic";

/** The kinds this print has, in the legend's order. */
export function kindsIn(p: Playback): PrintKind[] {
  const has = new Set<PrintKind>();
  for (let i = 0; i < p.count; i++) if (p.plastic[i]) has.add(p.kind[i]);
  return PRINT_KINDS.filter((k) => has.has(k));
}

/** The Show card's one-tap choices. */
export type ShowPreset = "all" | "no-supports" | "only-supports";

export const PRESET_NAMES: Record<ShowPreset, string> = { all: "All", "no-supports": "No supports", "only-supports": "Only supports" };

/** The kinds a choice shows, of those the print has (`present`). */
export function presetKinds(preset: ShowPreset, present: readonly PrintKind[]): Set<PrintKind> {
  if (preset === "only-supports") return new Set(present.filter((k) => k === "support"));
  if (preset === "no-supports") return new Set(present.filter((k) => k !== "support"));
  return new Set(present);
}

/** The words when the slice has no supports to show. */
export const NO_SUPPORTS = "No supports in this print.";

/** The layer readout: "Layer 12 of 100 · 2.40 mm". */
export function layerWords(p: Playback, layer: number): string {
  if (p.layers.length === 0) return "No layers";
  const k = Math.min(Math.max(layer, 0), p.layers.length - 1);
  return `Layer ${k + 1} of ${p.layers.length} · ${p.layers[k].z.toFixed(2)} mm`;
}

export interface PrintPreview {
  /** Whether the preview is open. */
  readonly open: boolean;
  /** The clock's second shown. */
  readonly time: number;
  readonly playing: boolean;
  /** The kinds whose plastic is drawn, and whether travel moves are. */
  readonly shown: ReadonlySet<PrintKind>;
  readonly travel: boolean;
  /** Moves the clock on by `ms` of real time at the chosen speed (what each animation frame does while playing). */
  advance(ms: number): void;
  close(): void;
}

/**
 * Opens the preview of `p` over the page, in `slot`'s document: a modal
 * <dialog> filling the window, its 3D view made by `makeView` in its
 * middle. `words` is what the slice came to (layers, filament); `warning`, when given (a slice of earlier choices, walls too thin to print), is said on a line of its own over
 * the time-lapse. It opens
 * showing the finished print; Play starts the time-lapse from the first
 * layer (or carries on from where the scrubber is). Close or Escape close
 * it and free the view. `short` is the time and the plastic alone ("14 min, 8.3 g"): on a phone it stands in the heading,
 * and a tap on it shows `words`. `leftOut` is where supports were left out: each is outlined, and a line of its own over
 * the time-lapse says so, with a button that goes to the layer at the top of each in turn.
 */
export function openPrintPreview(slot: HTMLElement, p: Playback, words: string, makeView: (host: HTMLElement, p: Playback) => PreviewView, warning?: string, returnTo?: () => HTMLElement | null, short?: string, leftOut: readonly LeftOutSupport[] = []): PrintPreview {
  const document = slot.ownerDocument;
  const window = document.defaultView!;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, id: string, text = "") => {
    const e = document.createElement(tag);
    if (id) e.id = id;
    if (text) e.textContent = text;
    return e;
  };
  const dialog = el("dialog", "print-preview");
  dialog.className = "print-preview";
  dialog.dataset.scene = "dark"; // a scene of its own: dark in both themes (theme.css)
  dialog.setAttribute("aria-labelledby", "print-preview-heading");
  const head = el("div", "", "");
  head.className = "print-preview-head";
  const heading = el("h2", "print-preview-heading", "Print preview");
  const summary = el("p", "print-preview-words", words);
  summary.title = words; // whole on hover where a narrow window cuts the line short
  const close = el("button", "print-preview-close", "✕");
  close.type = "button";
  close.setAttribute("aria-label", "Close the preview");
  close.title = "Close (Esc)";
  if (short) {
    const more = el("button", "print-preview-short", short);
    more.type = "button";
    more.setAttribute("aria-expanded", "false");
    more.setAttribute("aria-controls", summary.id);
    more.addEventListener("click", () => more.setAttribute("aria-expanded", String(head.classList.toggle("print-preview-told"))));
    head.classList.add("print-preview-brief");
    head.append(heading, more, summary, close);
  } else head.append(heading, summary, close);
  const host = el("div", "print-preview-view");
  const present = kindsIn(p);
  const hasSupports = present.includes("support");
  const shown = new Set<PrintKind>(present);
  let travel = false;
  const card = el("section", "print-preview-show");
  card.setAttribute("aria-label", "Show");
  const presets = el("div", "print-preview-presets");
  const presetButtons = new Map<ShowPreset, HTMLButtonElement>();
  for (const preset of Object.keys(PRESET_NAMES) as ShowPreset[]) {
    const b = el("button", `print-preview-preset-${preset}`, PRESET_NAMES[preset]);
    b.type = "button";
    b.className = "print-preview-preset";
    presets.append(b);
    presetButtons.set(preset, b);
  }
  const legend = el("ul", "print-preview-legend");
  legend.setAttribute("aria-label", "Lines shown");
  const chips = new Map<PrintKind | "travel", HTMLButtonElement>();
  const chip = (key: PrintKind | "travel", name: string) => {
    const item = el("li", "");
    const b = el("button", `print-preview-show-${key}`, name);
    b.type = "button";
    b.className = `print-preview-kind print-preview-${key}`;
    item.append(b);
    legend.append(item);
    chips.set(key, b);
    return b;
  };
  for (const k of present) chip(k, KIND_NAMES[k]);
  chip("travel", TRAVEL_NAME);
  // The one-tap choices are all about supports: with none in the print there is nothing for them to choose.
  if (hasSupports) card.append(presets, legend);
  else card.append(legend, el("p", "print-preview-no-supports", NO_SUPPORTS));
  const bar = el("div", "", "");
  bar.className = "print-preview-bar";
  const play = el("button", "print-preview-play", "Play");
  play.type = "button";
  const speed = el("select", "print-preview-speed");
  speed.classList.add("dark-select"); // styles/dark-select.css (packages/ui)
  speed.setAttribute("aria-label", "Time-lapse speed");
  for (const s of SPEEDS) {
    const o = document.createElement("option");
    o.value = String(s);
    o.textContent = `${s.toLocaleString("en")}×`;
    speed.append(o);
  }
  speed.value = String(defaultSpeed(p.seconds));
  const scrub = el("input", "print-preview-scrub");
  scrub.type = "range";
  scrub.min = "0";
  scrub.max = "1000";
  scrub.step = "1";
  const label = (id: string, text: string) => {
    const l = el("label", "", text);
    l.className = `print-preview-label ${id}-label`;
    l.setAttribute("for", id);
    return l;
  };
  const layerSlider = el("input", "print-preview-layers");
  layerSlider.type = "range";
  layerSlider.min = "1";
  layerSlider.max = String(Math.max(1, p.layers.length));
  layerSlider.step = "1";
  layerSlider.title = "Shows the print up to a layer.";
  const layerText = el("span", "print-preview-layer-words");
  layerText.setAttribute("aria-live", "polite");
  bar.append(play, label("print-preview-scrub", "Time"), scrub, speed, label("print-preview-layers", "Layer"), layerSlider, layerText);
  // A warning (the slice is of earlier choices) is a line of its own over the time-lapse, never cut short as the
  // heading's words are (slicer hunt 2026-11-04 leftover).
  if (warning) {
    const note = el("p", "print-preview-warning", warning);
    note.setAttribute("role", "status");
    bar.classList.add("print-preview-noted");
    bar.prepend(note);
  }
  const where = el("button", "print-preview-left-out-show", "Show where");
  where.type = "button";
  const leftOutSays = el("p", "print-preview-left-out-words");
  if (leftOut.length > 0) {
    const note = el("div", "print-preview-left-out");
    leftOutSays.setAttribute("role", "status");
    where.setAttribute("aria-describedby", leftOutSays.id);
    note.append(leftOutSays, where);
    bar.classList.add("print-preview-bare");
    bar.insertBefore(note, play); // after the other warning, as it stands on screen
  }
  dialog.append(host, head, card, bar);
  slot.append(dialog);
  dialog.showModal();

  let view: PreviewView | null = null;
  try {
    view = makeView(host, p);
  } catch (e) {
    host.textContent = "The 3D preview needs WebGL (your browser's 3D drawing), and this browser didn't turn it on. Try another browser, or switch on hardware acceleration in its settings.";
    host.classList.add("print-preview-bad");
  }
  let time = p.seconds;
  let playing = false;
  let frame = 0;
  let last = 0;

  const show = () => {
    view?.setTime(time);
    scrub.value = String(p.seconds > 0 ? Math.round((time / p.seconds) * 1000) : 1000);
    scrub.style.setProperty("--pp-done", `${Number(scrub.value) / 10}%`); // how much of the bar is filled (Chrome and Safari draw no progress of their own)
    const at = momentAt(p, time);
    const layer = at ? Math.max(at.layer, 0) : 0;
    layerSlider.value = String(layer + 1);
    layerText.textContent = layerWords(p, layer);
    layerSlider.setAttribute("aria-valuetext", layerWords(p, layer));
    scrub.setAttribute("aria-valuetext", `${p.seconds > 0 ? Math.round((time / p.seconds) * 100) : 100} % of the print`);
  };
  const stop = () => {
    playing = false;
    play.textContent = "Play";
    delete play.dataset.playing;
    layerText.setAttribute("aria-live", "polite");
    if (frame) window.cancelAnimationFrame(frame);
    frame = 0;
  };
  const tick = (now: number) => {
    if (!playing) return;
    if (last) api.advance(Math.min(now - last, MAX_FRAME_MS));
    last = now;
    if (playing) frame = window.requestAnimationFrame(tick);
  };
  const start = () => {
    if (p.seconds <= 0) return;
    if (time >= p.seconds) time = 0;
    playing = true;
    play.textContent = "Pause";
    // Its name says what a press does ("Pause"); a pressed state beside it read as paused. The layers going by are not read out one after another.
    play.dataset.playing = "true";
    layerText.setAttribute("aria-live", "off");
    last = 0;
    show();
    frame = window.requestAnimationFrame(tick);
  };
  const onResize = () => view?.resize();
  const showKinds = () => {
    for (const [key, b] of chips) b.setAttribute("aria-pressed", String(key === "travel" ? travel : shown.has(key)));
    for (const [preset, b] of presetButtons) {
      const want = presetKinds(preset, present);
      b.setAttribute("aria-pressed", String(want.size === shown.size && [...want].every((k) => shown.has(k))));
    }
    view?.setShown(shown, travel);
  };
  for (const [key, b] of chips)
    b.addEventListener("click", () => {
      if (key === "travel") travel = !travel;
      else if (shown.has(key)) shown.delete(key);
      else shown.add(key);
      showKinds();
    });
  for (const [preset, b] of presetButtons)
    b.addEventListener("click", () => {
      shown.clear();
      for (const k of presetKinds(preset, present)) shown.add(k);
      showKinds();
    });

  play.addEventListener("click", () => (playing ? stop() : start()));
  scrub.addEventListener("input", () => {
    time = (Number(scrub.value) / 1000) * p.seconds;
    show();
  });
  layerSlider.addEventListener("input", () => {
    stop();
    time = layerDone(p, Number(layerSlider.value) - 1);
    show();
  });
  close.addEventListener("click", () => dialog.close());
  // Its keys stay in it: a sketch tool key can't act behind the preview. Space plays and pauses.
  dialog.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === " " && !(e.target instanceof HTMLSelectElement || e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      play.click();
    }
  });
  dialog.addEventListener("close", () => {
    stop();
    window.removeEventListener("resize", onResize);
    view?.dispose();
    view = null;
    dialog.remove();
    // Back to what opened it: `returnTo` names SliceLab's Preview button.
    (returnTo?.() ?? slot.ownerDocument.getElementById("file-menu"))?.focus();
  });
  /** The view between the heading, the Show card (a column on the left, or a strip across a small screen) and the dock. */
  const freeArea = (): FreeArea => {
    const [all, top, show, dock] = [host, head, card, bar].map((e) => e.getBoundingClientRect());
    const column = show.height > show.width;
    const left = column ? show.right - all.left : 0;
    const from = (column ? top.bottom : show.bottom) - all.top;
    return { left, top: from, width: all.width - left, height: dock.top - all.top - from };
  };
  // Each place in turn, on the layer its support would have ended at: what it should have held isn't printed over it yet.
  let next = 0;
  where.addEventListener("click", () => {
    const at = next;
    const box = leftOut[at];
    next = (next + 1) % leftOut.length;
    stop();
    time = layerDone(p, layerNearest(p, box.max[2]));
    show();
    view?.outline(leftOut, at);
    if (leftOut.length > 1) {
      leftOutSays.textContent = leftOutPreviewWords(leftOut.length, view !== null, at);
      where.textContent = "Show next";
    }
    view?.lookAt(box, freeArea());
  });
  window.addEventListener("resize", onResize);
  if (leftOut.length > 0) {
    leftOutSays.textContent = leftOutPreviewWords(leftOut.length, view !== null);
    view?.outline(leftOut);
  }
  showKinds();
  show();

  const api: PrintPreview = {
    get open() {
      return dialog.open;
    },
    get time() {
      return time;
    },
    get playing() {
      return playing;
    },
    get shown() {
      return shown;
    },
    get travel() {
      return travel;
    },
    advance(ms) {
      if (!(ms > 0)) return;
      time = Math.min(p.seconds, time + (ms / 1000) * Number(speed.value));
      if (time >= p.seconds) stop();
      show();
    },
    close() {
      dialog.close();
    },
  };
  return api;
}
