// The Slice page's print panel (Slice as its own page, step 4b1): the beginner's choices (quality, walls, infill, supports),
// and a Slice button that slices the plate's bodies with them and says what it came to (layers, filament, time), the way
// Design's Slice for printing dialog does. The bodies' exact STL files come through the representation registry (Design
// hands them out as data), never from Design's code; the engine calls are @fission/print's. Styles: src/styles/slice-page.css.

import { announcer, GCODE_KIND, repeatGuard } from "@fission/ui";
import type { BuildPlate, FilamentType, KernelCalls, SliceProgress, SupportStyle, ListedObject, RepresentationRegistry } from "@fission/core";
import {
  costWords,
  fileCrawl,
  fitCalibration,
  fitsLine,
  FILE_DEFAULTS,
  FORMAT_OPTIONS,
  gcodeName,
  GRIP_KEY,
  INFILL_OPTIONS,
  NOZZLE_KEY,
  NOZZLE_OPTIONS,
  type NozzleType,
  P1S_KIND,
  type PrintFacts,
  type PrintFormat,
  progressWords,
  type PrintMade,
  presetBar,
  presetSettingsOf,
  PRICE_KEY,
  readPrice,
  rememberedPrice,
  settingsLine,
  settingsWords,
  rememberedSettingsOpen,
  SETTINGS_OPEN_KEY,
  WARM_UP_KEY,
  PLATE_OPTIONS,
  printFileName,
  gcodeOfPackage,
  printFileOfStls,
  printMovesOf,
  PRINT_DEFAULTS,
  QUALITY_OPTIONS,
  refusalOf,
  rememberedBetterGrip,
  rememberedNozzle,
  rememberedWarmUp,
  rememberedFilament,
  filamentFor,
  FILAMENT_KEY,
  FILAMENT_OPTIONS,
  SliceDropped,
  sliceStls,
  stopSlices,
  SUPPORT_OPTIONS,
  unprintedWords,
  WALL_OPTIONS,
  printWords,
  supportsHint,
  type PrintChoices,
} from "@fission/print";
import { liveResult } from "./live-result.ts";

/** The exact STL file of every listed body, in order, read through the registry as data; a body that gives none stops the slice, in words. */
export async function plateFiles(registry: RepresentationRegistry, objects: readonly ListedObject[]): Promise<Uint8Array[]> {
  const files: Uint8Array[] = [];
  for (const o of objects) {
    const { representation } = await registry.deliver(o, ["data"]);
    const values = representation.kind === "data" ? representation.values : null;
    if (!values || values.format !== "stl" || !(values.bytes instanceof Uint8Array)) throw new Error(`${o.label} could not be turned into a print file`);
    files.push(values.bytes);
  }
  return files;
}

/** Said while the file is written, with the seconds so far. */
const STILL_WRITING = "Still writing the file";
/** How often a screen reader is told so. */
const STILL_WRITING_SAID_MS = 30_000;

/** Said after a saved file goes into the print log. */
export const PRINT_LOGGED_WORDS = "Added to your print log.";

/** What a finished slice says: its layers, filament and time, a warning for plastic left out and the note on how the bodies sit. */
export function sliceWords(done: Parameters<typeof printWords>[0], filament?: FilamentType): string {
  return [printWords(done, filament), unprintedWords(done), done.levelNote].filter((x) => x).join(" ");
}

/**
 * The print preview's words: the slice (layers, filament, time, the levelling note) for its one-line heading, and the
 * thin-walls warning apart, for the preview's warning line that is never cut short (website bug hunt 2026-12-11, Ben:
 * "the print preview text runs off the screen": in the heading the warning was the part cut to "…").
 */
export function previewWords(done: Parameters<typeof printWords>[0], filament?: FilamentType): { words: string; warning?: string } {
  const words = [printWords(done, filament), done.levelNote].filter((x) => x).join(" ");
  const warning = unprintedWords(done);
  return warning ? { words, warning } : { words };
}

interface Choice<T> {
  label: string;
  options: readonly { label: string; value: T }[];
  current: T;
  /** What the state says now (read again when a preset is put in). */
  read(): T;
  pick(v: T): void;
}

/** The choices the page keeps for a panel made afresh on the same project (Undo mounts every page again). */
export interface PanelKept {
  choices: PrintChoices;
  format: PrintFormat;
  plate: BuildPlate;
  nozzle: NozzleType;
}

/** What the panel needs of the page: where it is, how to read the plate and what the kernel is. */
export interface PrintPanelParts {
  kernel: KernelCalls;
  registry: RepresentationRegistry;
  /** The bodies on the plate now. */
  objects(): ListedObject[];
  storage: Pick<Storage, "getItem"> | null;
  /** The choices a panel before this one had on the same project (`keep`), put back in place of the defaults (bug-reports #39: Undo reset them). */
  kept?: PanelKept;
  /** Hears the choices after every change of one, to hand to the next panel as `kept`. */
  keep?(state: PanelKept): void;
  /** Saves the print file the way the app saves files (the page passes `saveFile`): where the user picks, or a download. */
  save?(request: { suggestedName: string; kind: { description: string; mime: string; extension: string }; bytes: Uint8Array<ArrayBuffer> }): Promise<{ status: "saved"; name: string } | { status: "cancelled" } | { status: "failed"; message: string }>;
  /** Shows the print preview of a slice: its G-code and the words about it (the page passes the shared preview, over the view). */
  openPreview?(gcode: string, words: string, warning?: string): void;
  /** Adds a saved print file to the print log; true when it is kept (the page passes `logPrint`). */
  log?(made: PrintMade): boolean;
  /** Makes and saves the printer-fit test piece's print file for the choices (the page passes `testPieceFile` and `saveFile`); saved false when the save box was closed. `alive()` turns false once the panel is closed. */
  testPiece?(choices: PrintChoices, file: { format: PrintFormat; plate: BuildPlate; nozzle: NozzleType }, alive: () => boolean): Promise<{ saved: boolean; name: string }>;
  /** The slicing engine's reports while it works (the page passes the kernel's); returns the way to stop listening. */
  onProgress?(listener: (p: SliceProgress) => void): () => void;
  /** The design's name for the file's name (null: the default). */
  projectName?(): string | undefined;
  /** The read of the plate under way now, or null when the plate is read: a press waits for it, so a result kept from before a design change is never shown for the new design (bug-reports #37, A5-9). */
  reading?(): Promise<void> | null;
  /** The pause after a changed setting before the panel slices again by itself (live-result.ts); 400 ms unless a test says. */
  liveDelayMs?: number;
}

export interface PrintPanel {
  element: HTMLElement;
  /** The choices as they stand. */
  choices(): PrintChoices;
  /** The file chosen: the P1S's print file or plain G-code, and for the P1S the build plate and nozzle. */
  file(): { format: PrintFormat; plate: BuildPlate; nozzle: NozzleType };
  /** Slices the plate with the choices; resolves when its words are on screen. */
  slice(): Promise<void>;
  /** Slices the plate as the P1S's file would be and opens the print preview of it; resolves once it is open (or its refusal is said). */
  preview(): Promise<void>;
  /** Slices the plate into the P1S's print file and saves it; resolves when its words are on screen. */
  download(): Promise<void>;
  /** Stops a slice under way and drops its file (nothing is saved or previewed); the panel is ready again at once. */
  stop(): void;
  /** The plate's design changed: a result on screen is cleared and the words say to slice again (never shown stale unmarked). */
  designChanged(): void;
  destroy(): void;
}

/** Said in place of a result once the design it was sliced from has changed, while it is sliced again by itself. */
export const DESIGN_CHANGED_WORDS = "The design changed since the last slice: working out its layers, plastic and time again…";

/** Said while the panel slices again by itself for changed settings (live-result.ts), in place of the old result. */
export const LIVE_WORKING_WORDS = "Working out the layers, plastic and time for these settings…";

/** The live line at the top of the panel while the result is being worked out, and when the settings can't be printed. */
export const LIVE_LINE_WORKING = "Working out the result…";
export const LIVE_LINE_REFUSED = "These settings can't be printed: the reason is below.";

/** The pause after the last change before the live slice starts: long enough that stepping through a list slices once. */
export const LIVE_DELAY_MS = 400;

export function printPanel(doc: Document, parts: PrintPanelParts): PrintPanel {
  let choices: PrintChoices = { ...PRINT_DEFAULTS, warmUp: rememberedWarmUp(parts.storage), betterGrip: rememberedBetterGrip(parts.storage), filament: rememberedFilament(parts.storage) };
  let format: PrintFormat = FILE_DEFAULTS.format;
  let plate: BuildPlate = FILE_DEFAULTS.plate;
  let nozzle: NozzleType = rememberedNozzle(parts.storage);
  let live = true;
  let running = false;
  const element = doc.createElement("section");
  element.className = "slice-page slice-page-print";
  element.setAttribute("aria-label", "Print choices");
  const heading = doc.createElement("h2");
  heading.textContent = "Print";
  element.append(heading);

  // First version, not test-printed (placeholders never pretend to work): the page says so until a real test print passes (H3a).
  const untested = doc.createElement("p");
  untested.id = "slice-page-untested";
  untested.className = "slice-page-untested";
  untested.textContent = "First version: these files haven't been test-printed yet, so open one in your printer's slicer or a G-code viewer to check it before printing it.";
  // The printer's settings (file, plate, nozzle, quality, walls, infill, fits) fold into one section, closed to a line of
  // words unless left open (remembered); Supports, Warm-up loop and Better grip are per print, so they stay outside it
  // and out of the presets (Ben, 2026-11-16, as the dialog).
  const settings = doc.createElement("details");
  settings.id = "slice-page-settings";
  settings.className = "slice-page-settings";
  const settingsSummary = doc.createElement("summary");
  const settingsName = doc.createElement("span");
  settingsName.textContent = "Printer settings";
  const settingsWordsEl = doc.createElement("span");
  settingsWordsEl.className = "slice-page-settings-words";
  settingsSummary.append(settingsName, settingsWordsEl);
  const choicesBox = doc.createElement("div");
  choicesBox.className = "slice-page-settings-choices";
  settings.append(settingsSummary, choicesBox);
  settings.open = rememberedSettingsOpen(parts.storage);
  settings.addEventListener("toggle", () => {
    try {
      (parts.storage as Storage | null)?.setItem?.(SETTINGS_OPEN_KEY, settings.open ? "open" : "closed");
    } catch {
      // storage blocked: it still stays as left for this page
    }
  });
  const showSettings = () => {
    settingsWordsEl.textContent = settingsLine({ layerHeight: choices.layerHeight, walls: choices.walls, infill: choices.infill, format, plate, nozzle });
  };
  element.append(untested, settings);

  const controls: HTMLSelectElement[] = [];
  /** Puts every control back to what the state says (a preset was picked); each choice and tick adds its own. */
  const syncs: (() => void)[] = [];
  /** Marks the preset picked as changed (set once the presets bar exists). */
  let presetsChanged = () => {};
  /** A result stays next to choices it no longer matches: any change clears the words, the cost line and the hint (as the dialog did). */
  // Presses that come too quickly to be meant (a double-click, a held Enter) save or preview once; a changed choice lets the next through.
  const downloadRepeats = repeatGuard();
  const previewRepeats = repeatGuard();
  let clearResult = () => {};
  /** A setting changed: the old result goes and the live slice is asked for (set once the result's parts exist). */
  let settingsChanged = (words?: string) => void words;
  const addChoice = <T>(c: Choice<T>, id: string, into: HTMLElement = element): HTMLSelectElement => {
    const label = doc.createElement("label");
    label.className = "slice-page-choice";
    label.append(doc.createTextNode(c.label));
    const select = doc.createElement("select");
    select.className = "dark-select";
    select.id = id;
    c.options.forEach((o, i) => {
      const opt = doc.createElement("option");
      opt.value = String(i);
      opt.textContent = o.label;
      select.append(opt);
    });
    select.value = String(Math.max(0, c.options.findIndex((o) => o.value === c.current)));
    select.addEventListener("change", () => {
      c.pick(c.options[Number(select.value)].value);
      presetsChanged();
      showSettings();
      settingsChanged(); // the result goes and comes back for the new settings by itself (Supports too: it changes the file)
    });
    syncs.push(() => {
      select.value = String(Math.max(0, c.options.findIndex((o) => o.value === c.read())));
      showSettings();
    });
    label.append(select);
    controls.push(select);
    into.append(label);
    return select;
  };
  // The filament: Bambu PLA Basic or Generic PLA. Until one is picked it follows the file (Bambu PLA Basic for the P1S's, Generic PLA for plain G-code); a pick holds and is remembered.
  const filamentSelect: { el: HTMLSelectElement | null } = { el: null };
  filamentSelect.el = addChoice({
    label: "Filament",
    options: FILAMENT_OPTIONS,
    current: filamentFor(choices.filament, format),
    read: () => filamentFor(choices.filament, format),
    pick: (v: FilamentType) => {
      choices = { ...choices, filament: v };
      try {
        (parts.storage as Storage | null)?.setItem?.(FILAMENT_KEY, v);
      } catch {
        // storage blocked: the choice still holds for this page
      }
    },
  }, "slice-page-filament");
  /** The choices with the filament as the file will use it, so the plain slice and the file agree on one profile. */
  const asSliced = (): PrintChoices => ({ ...choices, filament: filamentFor(choices.filament, format) });
  /**
   * Every setting as it stands at a press, read once: the slice, the file's name, the words and the print log all use
   * these, never the settings on screen by the time the slice is done (bug-reports #66, D2-1: a preset picked while it
   * sliced put its own walls and infill in the name and the log of a file made without them).
   */
  const settingsNow = () => ({ choices: asSliced(), filament: filamentFor(choices.filament, format), format, plate, nozzle });
  let showHint: () => void = () => undefined;
  const numbers = (list: readonly number[], unit: string) => list.map((v) => ({ label: `${v}${unit}`, value: v }));
  addChoice({ label: "Supports", options: SUPPORT_OPTIONS, current: choices.supports, read: () => choices.supports, pick: (v: PrintChoices["supports"]) => {
      choices = { ...choices, supports: v };
    } }, "slice-page-supports");

  // The file: the P1S's own print file (plate and nozzle matter to it only) or plain G-code for another printer.
  const plateSelect: { el: HTMLSelectElement | null } = { el: null };
  const nozzleSelect: { el: HTMLSelectElement | null } = { el: null };
  const plateAndNozzleMatter = () => {
    if (plateSelect.el) plateSelect.el.disabled = running || format !== "p1s";
    if (nozzleSelect.el) nozzleSelect.el.disabled = running || format !== "p1s";
  };
  addChoice({
    label: "File",
    options: FORMAT_OPTIONS,
    current: format,
    read: () => format,
    pick: (v: PrintFormat) => {
      format = v;
      plateAndNozzleMatter();
      if (filamentSelect.el) filamentSelect.el.value = String(Math.max(0, FILAMENT_OPTIONS.findIndex((o) => o.value === filamentFor(choices.filament, format)))); // an unpicked filament follows the file
    },
  }, "slice-page-format", choicesBox);
  plateSelect.el = addChoice({ label: "Build plate", options: PLATE_OPTIONS, current: plate, read: () => plate, pick: (v: BuildPlate) => (plate = v) }, "slice-page-plate", choicesBox);
  nozzleSelect.el = addChoice({
    label: "Nozzle",
    options: NOZZLE_OPTIONS,
    current: nozzle,
    read: () => nozzle,
    pick: (v: NozzleType) => {
      nozzle = v;
      try {
        (parts.storage as Storage | null)?.setItem?.(NOZZLE_KEY, v); // remembered like the dialog's
      } catch {
        // storage blocked: the choice still holds for this page
      }
    },
  }, "slice-page-nozzle", choicesBox);
  addChoice({ label: "Quality", options: QUALITY_OPTIONS, current: choices.layerHeight, read: () => choices.layerHeight, pick: (v: number) => (choices = { ...choices, layerHeight: v }) }, "slice-page-quality", choicesBox);
  addChoice({ label: "Walls", options: numbers(WALL_OPTIONS, ""), current: choices.walls, read: () => choices.walls, pick: (v: number) => (choices = { ...choices, walls: v }) }, "slice-page-walls", choicesBox);
  addChoice({ label: "Infill", options: numbers(INFILL_OPTIONS, " %"), current: choices.infill, read: () => choices.infill, pick: (v: number) => (choices = { ...choices, infill: v }) }, "slice-page-infill", choicesBox);

  const button = doc.createElement("button");
  button.type = "button";
  button.id = "slice-page-slice";
  button.className = "slice-page-slice";
  button.textContent = "Slice";
  const download = doc.createElement("button");
  download.type = "button";
  download.id = "slice-page-download";
  download.className = "slice-page-slice slice-page-download";
  download.textContent = "Slice and download";
  download.title = "Slices the plate into a print file for a Bambu Lab P1S (0.4 mm nozzle, PLA) and saves it.";
  const previewButton = doc.createElement("button");
  previewButton.type = "button";
  previewButton.id = "slice-page-preview";
  previewButton.className = "slice-page-slice slice-page-preview";
  previewButton.textContent = "Preview";
  previewButton.title = "Watch it print: the slice in 3D, layer by layer, with a time-lapse of the nozzle laying it down.";
  // The warm-up loop and Better grip, ticked as remembered; they change the file, so they are part of the choices.
  const addCheck = (id: string, label: string, title: string, key: string, on: boolean, read: () => boolean, pick: (v: boolean) => void) => {
    const wrap = doc.createElement("label");
    wrap.className = "slice-page-choice slice-page-check";
    wrap.title = title;
    const box = doc.createElement("input");
    box.type = "checkbox";
    box.id = id;
    box.checked = on;
    syncs.push(() => (box.checked = read()));
    box.addEventListener("change", () => {
      pick(box.checked);
      presetsChanged();
      settingsChanged();
      try {
        (parts.storage as Storage | null)?.setItem?.(key, box.checked ? "on" : "off"); // remembered like the dialog's
      } catch {
        // storage blocked: the choice still holds for this page
      }
    });
    wrap.append(box, doc.createTextNode(label));
    controls.push(box as unknown as HTMLSelectElement);
    element.append(wrap);
  };
  addCheck("slice-page-warm-up", "Warm-up loop", "Prints two loops round the part's first layer before the part, so the nozzle's first, uneven plastic goes on a line you peel off afterwards instead of on the part. Helps when the start of the first layer doesn't stick. Your choice is remembered.", WARM_UP_KEY, choices.warmUp, () => choices.warmUp, (v) => (choices = { ...choices, warmUp: v }));
  addCheck("slice-page-grip", "Better grip", "Prints a 5 mm brim round the part's first layer, and prints that layer slower and 5 °C hotter, so parts whose first layer lifts or comes loose hold on to the plate. Peel the brim off afterwards. Your choice is remembered.", GRIP_KEY, choices.betterGrip, () => choices.betterGrip, (v) => (choices = { ...choices, betterGrip: v }));
  const status = doc.createElement("p");
  status.id = "slice-page-status";
  status.className = "slice-page-slice-words";
  status.setAttribute("role", "status");
  // The weight and cost line after a slice (print-cost.ts): plastic, money and time, with the price per kg the user's to change.
  const cost = doc.createElement("div");
  cost.id = "slice-page-cost";
  cost.className = "slice-page-cost";
  cost.hidden = true;
  const costText = doc.createElement("span");
  costText.id = "slice-page-cost-words";
  costText.className = "slice-page-cost-words";
  const priceWrap = doc.createElement("label");
  priceWrap.className = "slice-page-price";
  priceWrap.title = "What a 1 kg spool of your filament costs, in Australian dollars. Your price is remembered.";
  const price = doc.createElement("input");
  price.id = "slice-page-price";
  price.type = "text";
  price.inputMode = "decimal";
  price.autocomplete = "off";
  let pricePerKg = rememberedPrice(parts.storage);
  price.value = String(pricePerKg);
  priceWrap.append(doc.createTextNode("A$ per kg"), price);
  cost.append(costText, priceWrap);
  // The supports hint after a slice (the dialog's, Ben 2026-11-04): recommended or not by the overhangs, and one button that
  // flips the Supports choice when it disagrees. It shows with the cost line and goes with it.
  const hint = doc.createElement("div");
  hint.id = "slice-page-supports-hint";
  hint.className = "slice-page-supports-hint";
  hint.hidden = true;
  const hintWords = doc.createElement("span");
  hintWords.id = "slice-page-supports-hint-words";
  hintWords.className = "slice-page-supports-hint-words";
  const flip = doc.createElement("button");
  flip.id = "slice-page-supports-flip";
  flip.className = "slice-page-supports-flip";
  flip.type = "button";
  hint.append(hintWords, flip);
  let flipTo: SupportStyle | null = null;
  let costOf: PrintFacts | null = null;
  showHint = () => {
    const h = costOf?.overhangMm2 === undefined ? null : supportsHint(costOf.overhangMm2, choices.supports !== "off");
    hint.hidden = h === null;
    hint.dataset.recommended = String(h?.recommended ?? false);
    hintWords.textContent = h?.words ?? "";
    flipTo = h?.flip?.to ?? null;
    flip.hidden = h?.flip == null;
    flip.textContent = h?.flip?.label ?? "";
  };
  // The live line (Ben, 16 Dec 2026): the result in one short line at the top of the panel, kept in sight (sticky) while
  // the settings below it change, since the words under the buttons are out of view while a setting is picked.
  const liveLine = doc.createElement("p");
  liveLine.id = "slice-page-live";
  liveLine.className = "slice-live";
  liveLine.hidden = true;
  let refused = false;
  const showLive = () => {
    const working = element.getAttribute("aria-busy") === "true";
    const text = working ? LIVE_LINE_WORKING : costOf ? costWords(costOf, pricePerKg) : refused ? LIVE_LINE_REFUSED : "";
    liveLine.hidden = text === "";
    liveLine.textContent = text;
    liveLine.dataset.state = working ? "working" : costOf ? "result" : refused ? "refused" : "";
  };
  const showCost = (print: PrintFacts | null) => {
    costOf = print;
    if (print) refused = false;
    showHint();
    const words = print === null ? null : costWords(print, pricePerKg);
    cost.hidden = words === null;
    costText.textContent = words ?? "";
    showLive();
  };
  clearResult = () => {
    status.textContent = "";
    refused = false;
    showCost(null);
  };
  price.addEventListener("input", () => {
    const p = readPrice(price.value);
    price.setAttribute("aria-invalid", String(p === null));
    if (p === null) return; // the line keeps the last price that read
    pricePerKg = p;
    try {
      (parts.storage as Storage | null)?.setItem?.(PRICE_KEY, String(p));
    } catch {
      // storage blocked: the price still holds for this page
    }
    showCost(costOf);
  });
  // The bar while a slice runs: how far the engine has got from its own reports (no value until the first), and while it
  // writes the file, which it reports nothing of, it creeps on by itself (fileCrawl) saying how long it has been.
  const bar = doc.createElement("div");
  bar.className = "slice-page-progress";
  bar.hidden = true;
  const meter = doc.createElement("progress");
  meter.className = "slice-page-meter";
  meter.max = 1;
  const stage = doc.createElement("span");
  stage.className = "slice-page-stage";
  // Its layer and second counts change many times a second, so it is no live region (bug-reports #52): each stage is said once,
  // without its counts, and a long file write now and then.
  const say = announcer(doc);
  let stageSaid = "";
  const showStage = (words: string) => {
    stage.textContent = words;
    const plain = words.replace(/(: layer \d+ of \d+|…( \d+ s so far)?)$/, "…");
    if (plain !== stageSaid && !plain.startsWith(STILL_WRITING)) say((stageSaid = plain));
  };
  bar.append(meter, stage);
  element.append(button, previewButton, download, bar, status, hint, cost);
  // Printer presets: the settings saved under a name in this browser (slice-presets.ts, shared with the dialog), picked
  // in the heading's line; picking one puts its settings in, and any change marks it changed.
  let fitsShown = false; // the bar applies the preset picked last time while it is made, before the fits line below exists
  const applyPreset = (v: Parameters<typeof presetSettingsOf>[0] & object) => {
    const x = presetSettingsOf(v);
    if (!x) return;
    downloadRepeats.reset(); // other settings: the next press asks for something new
    previewRepeats.reset();
    choices = { ...choices, layerHeight: x.layerHeight, walls: x.walls, infill: x.infill }; // supports, warm-up loop and Better grip are per print: a preset leaves them
    format = x.format;
    plate = x.plate;
    nozzle = x.nozzle;
    try {
      (parts.storage as Storage | null)?.setItem?.(NOZZLE_KEY, x.nozzle);
    } catch {
      // storage blocked
    }
    for (const sync of syncs) sync();
    plateAndNozzleMatter();
    if (fitsShown) showFits();
    settingsChanged(); // the words too, not only the cost line: a result never sits beside a preset's other settings (bug sweep 2026-11-28, A2-2)
  };
  /** What the presets last said (saved, refused, deleted): gone with the next change of a setting, as a result's words go. */
  const presetWords = doc.createElement("p");
  presetWords.id = "slice-presets-words";
  presetWords.className = "slice-presets-words";
  presetWords.setAttribute("role", "status");
  presetWords.hidden = true;
  const sayPreset = (text: string) => {
    presetWords.textContent = text;
    presetWords.hidden = text === "";
  };
  const presets = presetBar(doc, parts.storage as Storage | null, {
    current: () => ({ layerHeight: choices.layerHeight, walls: choices.walls, infill: choices.infill, format, plate, nozzle }),
    apply: (settings) => applyPreset(settings),
    // Their own line, not the slice's: a live result landing never writes over a refused name (main red, 16 Dec 2026).
    say: (text) => sayPreset(text),
    settingsOf: presetSettingsOf,
  });
  presetsChanged = () => presets.changed();
  heading.after(liveLine, presets.element, presetWords);
  // Printer fits (P13): what the fits are for this nozzle, and the button that measures them (fit-calibration.ts).
  const fitsRow = doc.createElement("p");
  fitsRow.className = "slice-page-fits";
  const fitsWords = doc.createElement("span");
  fitsWords.id = "slice-page-fits-words";
  fitsWords.className = "slice-page-fits-words";
  const fitsOpen = doc.createElement("button");
  fitsOpen.type = "button";
  fitsOpen.id = "slice-page-fits-open";
  fitsOpen.textContent = "Printer fits…";
  fitsOpen.title = "Print a small test piece, measure it, and holes and pegs come out the size you meant on your printer.";
  fitsRow.append(fitsWords, fitsOpen);
  function showFits() {
    fitsWords.textContent = fitsLine(parts.storage, nozzle);
  }
  showFits();
  fitsShown = true;
  if (parts.kept) {
    // After the presets bar, which put the preset picked last in: the choices as they were left win, a preset changed since marked so.
    ({ choices, format, plate, nozzle } = parts.kept);
    for (const sync of syncs) sync();
    plateAndNozzleMatter();
    showFits();
    presets.changed();
  }
  nozzleSelect.el?.addEventListener("change", showFits);
  const fits = parts.testPiece
    ? fitCalibration(element, parts.storage as Storage | null, {
        nozzle: () => nozzle,
        testPiece: (alive) => parts.testPiece!(choices, { format, plate, nozzle }, alive),
        changed: showFits,
      })
    : null;
  fitsRow.hidden = fits === null;
  fitsOpen.addEventListener("click", () => fits?.ask());
  settings.append(fitsRow);
  showSettings();
  const showProgress = (): (() => void) => {
    meter.removeAttribute("value");
    stageSaid = "";
    showStage(progressWords(null));
    bar.hidden = false;
    let best = 0;
    const win = doc.defaultView;
    const now = () => win?.performance?.now() ?? Date.now();
    const started = now();
    let creep: ReturnType<typeof setInterval> | null = null;
    const stopCreep = () => {
      if (creep !== null) win?.clearInterval(creep);
      creep = null;
    };
    const startCreep = () => {
      const fileAt = now();
      const from = best;
      let told = 0;
      creep =
        win?.setInterval(() => {
          const inFile = now() - fileAt;
          meter.value = Math.max(meter.value, fileCrawl(from, fileAt - started, inFile));
          if (inFile >= 1000) showStage(`${STILL_WRITING}… ${Math.floor(inFile / 1000)} s so far`);
          const due = Math.floor(inFile / STILL_WRITING_SAID_MS);
          if (due > told) {
            told = due;
            say(`${STILL_WRITING}, ${Math.floor(inFile / 1000)} seconds so far`);
          }
        }, 250) ?? null;
    };
    const stop = parts.onProgress?.((p) => {
      // Forward only: two calls (the plain slice after the file) each start from 0.
      if (!(p.fraction >= best)) return;
      best = p.fraction;
      meter.value = Math.max(creep === null ? 0 : meter.value, Math.min(1, Math.max(0, p.fraction)));
      if (creep === null || p.stage !== "file" || p.fraction >= 1) showStage(progressWords(p));
      if (p.fraction >= 1) stopCreep();
      else if (p.stage === "file" && creep === null) startCreep();
    });
    return () => {
      stopCreep();
      stop?.();
      bar.hidden = true;
    };
  };

  let endProgress: (() => void) | null = null;
  /** Set by stop(): the slice under way is dropped, whatever it comes back with. */
  let stopped = false;
  const busy = (on: boolean) => {
    running = on;
    if (on) stopped = false;
    if (on) endProgress = showProgress();
    else {
      endProgress?.();
      endProgress = null;
    }
    button.disabled = on;
    download.disabled = on;
    previewButton.disabled = on;
    for (const c of controls) c.disabled = on;
    presets.lock(on); // a preset is a change of the settings like any other
    plateAndNozzleMatter();
    button.textContent = on ? "Slicing…" : "Slice";
  };
  /** A design change heard while a press waited for the plate (`plateRead`) or a slice ran: the old result still has to go. */
  let changedWhileReading = false;
  /**
   * Waits for the plate's read under way, if any (the page has just come back on screen), as busy as a slice is; false
   * when the panel was closed or stopped meanwhile, so the press is dropped.
   */
  const plateRead = async (): Promise<boolean> => {
    const reading = parts.reading?.() ?? null;
    if (reading === null) return true;
    busy(true);
    try {
      await reading;
    } catch {
      // A plate that can't be read is said by the page; the slice then says what is wrong in its own words.
    }
    if (!live) return false;
    busy(false);
    if (changedWhileReading) settingsChanged(DESIGN_CHANGED_WORDS);
    changedWhileReading = false;
    return !stopped;
  };
  /** A slice ended: ready again, and a design that changed while it ran (split view) is said and sliced again, its old result never left as this design's. */
  const sliced = () => {
    busy(false);
    if (changedWhileReading && !stopped) settingsChanged(DESIGN_CHANGED_WORDS);
    changedWhileReading = false;
  };
  const previewPrint = async () => {
    if (previewRepeats() || running || !live || !(await plateRead())) return;
    // The live result is for these very settings and design: the preview opens on it at once, with no second slice.
    const ready = kept !== null && kept.key === resultKey() && !liveSlice.pending() ? kept.done : null;
    takeOver();
    const asked = settingsNow();
    const objects = parts.objects();
    if (objects.length === 0) {
      status.textContent = "Nothing to slice: make or show a body in Design first.";
      return;
    }
    if (!parts.openPreview) {
      status.textContent = "The preview is not available here.";
      return;
    }
    busy(true);
    status.textContent = "";
    showCost(null); // the last slice's cost goes with its words (A2-1)
    try {
      // The file the download would save: the P1S's own G-code (its time, filament and start routine), else the plain slice.
      const files = () => plateFiles(parts.registry, objects);
      const keptFile = ready && "package" in ready ? ready : null;
      const file = asked.format === "p1s" ? (keptFile ?? (await printFileOfStls(parts.kernel, files, asked.choices, asked.plate, asked.nozzle))) : null;
      const moves = file ? printMovesOf(gcodeOfPackage(file.package) ?? "") : null;
      const done = file && moves !== null ? { ...file, gcode: moves } : ready && !("package" in ready) ? ready : await sliceStls(parts.kernel, files, asked.choices);
      if (!live || stopped) return;
      status.textContent = "";
      const said = previewWords(done, asked.filament);
      parts.openPreview(done.gcode, said.words, said.warning);
    } catch (e) {
      if (live && !stopped && !(e instanceof SliceDropped)) {
        status.textContent = refusalOf(e);
        refused = true;
        showLive();
      }
    } finally {
      if (live) sliced();
      previewRepeats();
    }
  };
  const downloadFile = async () => {
    if (downloadRepeats() || running || !live || !(await plateRead())) return;
    takeOver();
    const asked = settingsNow();
    const objects = parts.objects();
    if (objects.length === 0) {
      status.textContent = "Nothing to slice: make or show a body in Design first.";
      return;
    }
    if (!parts.save) {
      status.textContent = "Saving files is not available here.";
      return;
    }
    busy(true);
    status.textContent = "";
    showCost(null);
    try {
      const files = () => plateFiles(parts.registry, objects);
      const p1s = asked.format === "p1s";
      const key = resultKey();
      const project = parts.projectName?.();
      const done = p1s ? await printFileOfStls(parts.kernel, files, asked.choices, asked.plate, asked.nozzle) : await sliceStls(parts.kernel, files, asked.choices);
      if (!live || stopped) return;
      kept = { key, done };
      const suggestedName = p1s ? printFileName(asked.choices, asked.plate, asked.nozzle, project) : gcodeName(asked.choices, project);
      const bytes = p1s ? (done as { package: Uint8Array<ArrayBuffer> }).package : (new TextEncoder().encode((done as { gcode: string }).gcode) as Uint8Array<ArrayBuffer>);
      const r = await parts.save({ suggestedName, kind: p1s ? P1S_KIND : GCODE_KIND, bytes });
      if (!live || stopped) return;
      const saved = r.status === "saved" ? `Saved ${r.name}:` : r.status === "failed" ? `Sliced, but not saved (${r.message}):` : "Sliced, but not saved:";
      const logged = r.status === "saved" && parts.log?.({ name: project ?? "", settings: settingsWords(asked.choices, asked.nozzle), grams: done.filamentG, seconds: done.printTimeS });
      status.textContent = [saved, sliceWords(done, asked.filament), ...(logged ? [PRINT_LOGGED_WORDS] : [])].join(" ");
      showCost(done);
    } catch (e) {
      if (live && !stopped && !(e instanceof SliceDropped)) {
        status.textContent = refusalOf(e);
        refused = true;
        showLive();
      }
    } finally {
      if (live) sliced();
      downloadRepeats();
    }
  };
  // The live result (Ben, 16 Dec 2026: every change previews its end result): a changed setting slices again by itself
  // after a short pause, exactly as Slice would (the P1S's file's own slice for it, the plain slice for plain G-code),
  // so the words, cost line and supports hint on screen are always the real result for the settings shown, never a guess.
  // One slice at a time; the newest settings win; the engine is never stopped for a change (live-result.ts).
  type Sliced = Awaited<ReturnType<typeof sliceStls>> | Awaited<ReturnType<typeof printFileOfStls>>;
  /** Counts design changes, so a result kept from before one is never reused. */
  let designVersion = 0;
  /** What the slice is asked for: every setting that reaches the engine or the file, and the design's version. */
  const resultKey = () => JSON.stringify([asSliced(), format, plate, nozzle, designVersion]);
  /** The last result on screen and what it was for, so Preview opens at once while the settings still match it. */
  let kept: { key: string; done: Sliced } | null = null;
  const sliceNow = (objects: readonly ListedObject[]): Promise<Sliced> => {
    const files = () => plateFiles(parts.registry, objects);
    return format === "p1s" ? printFileOfStls(parts.kernel, files, asSliced(), plate, nozzle) : sliceStls(parts.kernel, files, asSliced());
  };
  const showResult = (done: Sliced, filament = filamentFor(choices.filament, format)) => {
    status.textContent = sliceWords(done, filament);
    showCost(done);
  };
  const win = doc.defaultView;
  const liveSlice = liveResult<Sliced>({
    delayMs: parts.liveDelayMs ?? LIVE_DELAY_MS,
    timers: { set: (fn, ms) => (win ?? globalThis).setTimeout(fn, ms), clear: (h) => (win ?? globalThis).clearTimeout(h as number) },
    run: () => sliceNow(parts.objects()),
    show: (key, outcome) => {
      element.removeAttribute("aria-busy");
      if (!live || running) return;
      if (outcome.ok) {
        kept = { key, done: outcome.value };
        showResult(outcome.value);
      } else {
        refused = !(outcome.error instanceof SliceDropped);
        status.textContent = refused ? refusalOf(outcome.error) : "";
      }
      showLive();
    },
  });
  /** Asks for the live result of the settings on screen (nothing to ask with no body on the plate). */
  const askLive = (words: string) => {
    if (parts.objects().length === 0) {
      liveSlice.cancel();
      element.removeAttribute("aria-busy");
      showLive();
      return;
    }
    status.textContent = words;
    element.setAttribute("aria-busy", "true");
    showLive();
    liveSlice.request(resultKey());
  };
  settingsChanged = (words = LIVE_WORKING_WORDS) => {
    parts.keep?.({ choices, format, plate, nozzle });
    sayPreset("");
    downloadRepeats.reset();
    previewRepeats.reset();
    clearResult();
    askLive(words);
  };
  /** A press of Slice, Preview or Slice and download takes over from the live slice: its result is not shown over theirs. */
  const takeOver = () => {
    liveSlice.cancel();
    element.removeAttribute("aria-busy");
    showLive();
  };
  const slice = async () => {
    if (running || !live || !(await plateRead())) return;
    takeOver();
    const asked = settingsNow();
    const objects = parts.objects();
    if (objects.length === 0) {
      status.textContent = "Nothing to slice: make or show a body in Design first.";
      return;
    }
    busy(true);
    status.textContent = "";
    showCost(null);
    try {
      // For the P1S's file, the file's own slice (its height limit, start routine and filament), so Slice refuses what Slice
      // and download refuses and says the same numbers (bug sweep 2026-11-28, A2-3); plain G-code, the plain slice.
      const key = resultKey();
      const done = await sliceNow(objects);
      if (live && !stopped) {
        kept = { key, done };
        showResult(done, asked.filament);
      }
    } catch (e) {
      if (live && !stopped && !(e instanceof SliceDropped)) {
        status.textContent = refusalOf(e);
        refused = true;
        showLive();
      }
    } finally {
      if (live) sliced();
    }
  };
  // One tap switches Supports to what the hint says; the next slice uses it.
  flip.addEventListener("click", () => {
    if (running || flipTo === null) return;
    const to = flipTo;
    choices = { ...choices, supports: to };
    for (const sync of syncs) sync();
    presetsChanged();
    // The old result's hint goes with its words (the file made before the switch is not the one it was about), and the
    // result comes back by itself for the switched supports.
    settingsChanged(`${to !== "off" ? "Supports turned on (Normal)." : "Supports turned off."} ${LIVE_WORKING_WORDS}`);
  });
  button.addEventListener("click", () => void slice());
  download.addEventListener("click", () => void downloadFile());
  previewButton.addEventListener("click", () => void previewPrint());
  return {
    element,
    choices: () => choices,
    file: () => ({ format, plate, nozzle }),
    slice,
    preview: previewPrint,
    download: downloadFile,
    designChanged() {
      designVersion++; // a kept result is never reused for the new design
      changedWhileReading = running;
      if (running || (status.textContent === "" && cost.hidden && !liveSlice.pending())) return;
      settingsChanged(DESIGN_CHANGED_WORDS);
    },
    stop() {
      const liveRunning = liveSlice.running();
      const owed = liveSlice.pending();
      takeOver();
      if (owed && !running) status.textContent = ""; // its words would wait for a result that is not coming
      if (!running && !liveRunning) return;
      stopped = running;
      stopSlices(); // the engine is let go at once, so Design is not kept waiting behind a slice nobody will see
    },
    destroy() {
      live = false;
      takeOver();
      endProgress?.();
      endProgress = null;
      stopSlices(); // Close never leaves the engine working on a slice nobody will see
      element.remove();
    },
  };
}
