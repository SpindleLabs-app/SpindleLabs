// SliceLab's print panel: what the plate comes to, first and big (result-card.ts); the choices made for each print
// (filament, supports, the two ticks), the preset, and the printer's own settings in a fold; and Save print file and
// Preview, always in sight at the bottom. A changed setting slices again by itself (live-result.ts), and so does opening
// the page with a small plate (small-plate.ts). The bodies' exact STL files come through the representation registry
// (Design hands them out as data), never from Design's code; the engine calls are @fission/print's.
// Styles: src/styles/slice-page.css, src/styles/slice-result.css.

import { announcer, dialogShell, GCODE_KIND, repeatGuard } from "@fission/ui";
import type { BuildPlate, FilamentType, KernelCalls, LeftOutSupport, SliceProgress, SupportStyle, ListedObject, RepresentationRegistry } from "@fission/core";
import {
  fileCrawl,
  fitCalibration,
  fitsLine,
  FILE_DEFAULTS,
  FORMAT_OPTIONS,
  gcodeName,
  grams,
  GRIP_KEY,
  INFILL_OPTIONS,
  NOZZLE_KEY,
  NOZZLE_OPTIONS,
  type NozzleType,
  P1S_KIND,
  type PrintFormat,
  progressWords,
  type PrintMade,
  presetBar,
  presetSettingsOf,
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
  timeWords,
  SUPPORT_OPTIONS,
  leftOutSupportsOf,
  unprintedWords,
  WALL_OPTIONS,
  printWords,
  type PrintChoices,
} from "@fission/print";
import { liveResult } from "./live-result.ts";
import { resultCard, resultWords } from "./result-card.ts";
import { plateSize, smallPlate } from "./small-plate.ts";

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

/**
 * The print preview's words: the slice (layers, filament, time, the levelling note) for its heading, the time and plastic
 * alone for a phone's ("14 min, 8.3 g"), and the thin-walls warning apart, for the preview's line that is never cut short.
 */
export function previewWords(done: Parameters<typeof printWords>[0], filament?: FilamentType): { words: string; short: string; warning?: string } {
  const words = [printWords(done, filament), done.levelNote].filter((x) => x).join(" ");
  const short = [timeWords(done.printTimeS), `${grams(done.filamentG)} g`].filter((x) => x).join(", ");
  const warning = unprintedWords(done);
  return warning ? { words, short, warning } : { words, short };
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
  /** Shows the print preview of a slice: its G-code, the words about it and where supports were left out (the page passes the shared preview, over the view). */
  openPreview?(gcode: string, words: string, warning?: string, short?: string, leftOut?: readonly LeftOutSupport[]): void;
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
  /** Goes to DesignLab (the empty plate's button). */
  toDesign?(): void;
  /** The pause after a changed setting before the panel slices again by itself (live-result.ts); 400 ms unless a test says. */
  liveDelayMs?: number;
}

/** The plate as the page has just read it. */
export interface PlateRead {
  /** Whether there is no body to print. */
  empty: boolean;
  /** For an empty plate: what is left out and why ("Body 1 is hidden in Design, …"), or "". */
  why?: string;
  /** Whether the bodies are too big for the printer: the engine is asked for its reason whatever their size, since it refuses at once. */
  tooBig?: boolean;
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
  /** The page began (true) or gave up (false) reading a design that may have changed: no result is shown until `opened`. */
  checking(on: boolean): void;
  /** The plate is read and on screen: with nothing worked out for it yet, a small plate is sliced by itself and a bigger one offers the button. */
  opened(plate: PlateRead): void;
  /** The plate's design changed: a result on screen goes at once. The new one is asked for by `opened`, so never for a page that has been left. */
  designChanged(): void;
  destroy(): void;
}

/** Said on the card once the design a result was for has changed. */
export const DESIGN_CHANGED_WORDS = "The design changed.";
/** The empty plate, in words. */
export const EMPTY_WORDS = "Nothing to print yet.";
export const EMPTY_NEXT = "Make a body in DesignLab first.";
/** Beside Save print file until one of these files has been through a printer. */
export const UNTESTED_WORDS = "Not test-printed yet: open it in your printer's slicer or a G-code viewer and check it before printing.";
export const SAVE_WORDS = "Save print file";

/** A slice of an opened plate given up before the engine was asked: the plate is too big to work out unasked. */
class BigPlate extends Error {}

/** The pause after the last change before the live slice starts: long enough that stepping through a list slices once. */
export const LIVE_DELAY_MS = 400;
/** How long a slice that began by itself runs before the bar shows: most are over sooner, and a bar that flashes says nothing. */
const LIVE_BAR_MS = 600;

export function printPanel(doc: Document, parts: PrintPanelParts): PrintPanel {
  let choices: PrintChoices = { ...PRINT_DEFAULTS, warmUp: rememberedWarmUp(parts.storage), betterGrip: rememberedBetterGrip(parts.storage), filament: rememberedFilament(parts.storage) };
  let format: PrintFormat = FILE_DEFAULTS.format;
  let plate: BuildPlate = FILE_DEFAULTS.plate;
  let nozzle: NozzleType = rememberedNozzle(parts.storage);
  let live = true;
  let running = false;
  const win = doc.defaultView;
  const element = doc.createElement("section");
  element.className = "slice-page slice-page-print lab-panel";
  element.setAttribute("aria-label", "Print");
  const heading = doc.createElement("h2");
  heading.textContent = "Print";

  // No file has been test-printed yet: the page says so beside the button that saves one until a real print passes.
  const untested = doc.createElement("p");
  untested.id = "slice-page-untested";
  untested.className = "lab-panel-warn";
  untested.textContent = UNTESTED_WORDS;
  // The printer's settings (file, plate, nozzle, quality, walls, infill, fits) fold into one section, closed to a line of
  // words unless left open (remembered); Supports, Warm-up loop and Better grip are per print, so they stay outside it
  // and out of the presets (Ben, 2026-11-16, as the dialog).
  const settings = doc.createElement("details");
  settings.id = "slice-page-settings";
  settings.className = "slice-page-settings fold";
  const settingsSummary = doc.createElement("summary");
  const settingsName = doc.createElement("span");
  settingsName.textContent = "Printer settings";
  const settingsWordsEl = doc.createElement("span");
  settingsWordsEl.className = "slice-page-settings-words fold-says";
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

  const controls: HTMLSelectElement[] = [];
  /** Puts every control back to what the state says (a preset was picked); each choice and tick adds its own. */
  const syncs: (() => void)[] = [];
  /** Marks the preset picked as changed (set once the presets bar exists). */
  let presetsChanged = () => {};
  // Presses that come too quickly to be meant (a double-click, a held Enter) save or preview once; a changed choice lets the next through.
  const downloadRepeats = repeatGuard();
  const previewRepeats = repeatGuard();
  /** A setting changed: the old result goes and the live slice is asked for (set once the result's parts exist). */
  let settingsChanged = (words?: string) => void words;
  const addChoice = <T>(c: Choice<T>, id: string, into: HTMLElement): HTMLSelectElement => {
    const label = doc.createElement("label");
    label.className = "slice-page-choice lab-panel-row";
    const name = doc.createElement("span");
    name.textContent = c.label;
    label.append(name);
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
  /** The choices made for each print, outside the printer's settings and the presets. */
  const perPrint = doc.createElement("div");
  perPrint.className = "slice-page-choices";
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
  }, "slice-page-filament", perPrint);
  /** The choices with the filament as the file will use it, so the plain slice and the file agree on one profile. */
  const asSliced = (): PrintChoices => ({ ...choices, filament: filamentFor(choices.filament, format) });
  /**
   * Every setting as it stands at a press, read once: the slice, the file's name, the words and the print log all use
   * these, never the settings on screen by the time the slice is done (bug-reports #66, D2-1: a preset picked while it
   * sliced put its own walls and infill in the name and the log of a file made without them).
   */
  const settingsNow = () => ({ choices: asSliced(), filament: filamentFor(choices.filament, format), format, plate, nozzle });
  const numbers = (list: readonly number[], unit: string) => list.map((v) => ({ label: `${v}${unit}`, value: v }));
  addChoice({ label: "Supports", options: SUPPORT_OPTIONS, current: choices.supports, read: () => choices.supports, pick: (v: PrintChoices["supports"]) => {
      choices = { ...choices, supports: v };
    } }, "slice-page-supports", perPrint);

  // The file: the P1S's own print file (plate and nozzle matter to it only) or plain G-code for another printer.
  const plateSelect: { el: HTMLSelectElement | null } = { el: null };
  const nozzleSelect: { el: HTMLSelectElement | null } = { el: null };
  const plateAndNozzleMatter = () => {
    if (plateSelect.el) plateSelect.el.disabled = running || format !== "p1s";
    if (nozzleSelect.el) nozzleSelect.el.disabled = running || format !== "p1s";
  };
  addChoice({
    label: "Printer",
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

  const download = doc.createElement("button");
  download.type = "button";
  download.id = "slice-page-download";
  download.className = "slice-page-download lab-panel-main";
  download.textContent = SAVE_WORDS;
  download.title = "Slices the plate with these settings and saves the print file.";
  const previewButton = doc.createElement("button");
  previewButton.type = "button";
  previewButton.id = "slice-page-preview";
  previewButton.className = "slice-page-preview";
  previewButton.textContent = "Preview";
  previewButton.title = "Watch it print: the slice in 3D, layer by layer, with a time-lapse of the nozzle laying it down.";
  // The warm-up loop and Better grip, ticked as remembered; they change the file, so they are part of the choices.
  const addCheck = (id: string, label: string, says: string, title: string, key: string, on: boolean, read: () => boolean, pick: (v: boolean) => void) => {
    const wrap = doc.createElement("label");
    wrap.className = "slice-page-check lab-panel-tick";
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
    const name = doc.createElement("span");
    name.textContent = label;
    const line = doc.createElement("span");
    line.id = `${id}-says`;
    line.className = "lab-panel-says";
    line.textContent = says;
    // The name alone names the box; the line under it describes it.
    name.id = `${id}-name`;
    box.setAttribute("aria-labelledby", name.id);
    box.setAttribute("aria-describedby", line.id);
    wrap.append(box, name, line);
    controls.push(box as unknown as HTMLSelectElement);
    perPrint.append(wrap);
  };
  addCheck("slice-page-warm-up", "Warm-up loop", "Two loops first, to get the plastic flowing", "Prints two loops round the part's first layer before the part, so the nozzle's first, uneven plastic goes on a line you peel off afterwards instead of on the part. Helps when the start of the first layer doesn't stick. Your choice is remembered.", WARM_UP_KEY, choices.warmUp, () => choices.warmUp, (v) => (choices = { ...choices, warmUp: v }));
  addCheck("slice-page-grip", "Better grip", "A thin rim round the part so it sticks", "Prints a 5 mm brim round the part's first layer, and prints that layer slower and 5 °C hotter, so parts whose first layer lifts or comes loose hold on to the plate. Peel the brim off afterwards. Your choice is remembered.", GRIP_KEY, choices.betterGrip, () => choices.betterGrip, (v) => (choices = { ...choices, betterGrip: v }));
  const card = resultCard(doc, parts.storage, { slice: () => void slice(), supports: (to) => switchSupports(to) });
  // The bar while a slice runs: how far the engine has got from its own reports (no value until the first), and while it
  // writes the file, which it reports nothing of, it creeps on by itself (fileCrawl) saying how long it has been.
  // Its layer and second counts change many times a second, so it is no live region (bug-reports #52): each stage is said once,
  // without its counts, and a long file write now and then.
  const say = announcer(doc);
  // Printer presets: the settings saved under a name in this browser (slice-presets.ts, shared with the dialog), picked
  // in one row above them; picking one puts its settings in, and any change marks it changed.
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
  // Nothing to print: what is missing and the way to it, in place of the settings and the buttons.
  const empty = doc.createElement("div");
  empty.id = "slice-page-empty";
  empty.className = "lab-panel-empty";
  const emptyWhat = doc.createElement("strong");
  emptyWhat.textContent = EMPTY_WORDS;
  const emptyNext = doc.createElement("p");
  const toDesign = doc.createElement("button");
  toDesign.type = "button";
  toDesign.id = "slice-page-to-design";
  toDesign.className = "lab-panel-main";
  toDesign.textContent = "Go to DesignLab";
  toDesign.addEventListener("click", () => parts.toDesign?.());
  empty.append(emptyWhat, emptyNext, toDesign);
  const actions = doc.createElement("div");
  actions.className = "lab-panel-actions";
  const buttons = doc.createElement("div");
  buttons.className = "lab-panel-buttons";
  buttons.append(download, previewButton);
  actions.append(untested, buttons);
  element.append(heading, empty, card.element, perPrint, presets.element, presetWords, settings, actions);
  /** Everything there is no use for while the plate is empty. */
  const withBodies = [card.element, perPrint, presets.element, settings, actions];
  // Printer fits (P13): what the fits are for this nozzle, and the button that measures them (fit-calibration.ts).
  const fitsRow = doc.createElement("p");
  fitsRow.className = "slice-page-fits lab-panel-says";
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
  const fitFrame = parts.testPiece ? dialogShell(doc, { id: "fit-cal-dialog", title: "Printer fits", className: "fit-cal" }) : null;
  const fits = parts.testPiece
    ? fitCalibration(fitFrame!, parts.storage as Storage | null, {
        nozzle: () => nozzle,
        testPiece: (alive) => parts.testPiece!(choices, { format, plate, nozzle }, alive),
        changed: showFits,
      })
    : null;
  fitsRow.hidden = fits === null;
  fitsOpen.addEventListener("click", () => fits?.ask());
  settings.append(fitsRow);
  showSettings();
  /** Shows the bar and follows the engine's reports; returns the way to take it away. `aloud`: each stage is said to a screen reader. */
  const showProgress = (aloud: boolean): (() => void) => {
    let value: number | undefined;
    let words = "";
    let stageSaid = "";
    // Its layer and second counts change many times a second, so the bar is no live region: each stage is said once,
    // without its counts, and a long file write now and then.
    const show = (next: string) => {
      words = next;
      card.progress({ value, words });
      const plain = next.replace(/(: layer \d+ of \d+|…( \d+ s so far)?)$/, "…");
      if (aloud && plain !== stageSaid && !plain.startsWith(STILL_WRITING)) say((stageSaid = plain));
    };
    show(progressWords(null));
    let best = 0;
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
          value = Math.max(value ?? 0, fileCrawl(from, fileAt - started, inFile));
          show(inFile >= 1000 ? `${STILL_WRITING}… ${Math.floor(inFile / 1000)} s so far` : words);
          const due = Math.floor(inFile / STILL_WRITING_SAID_MS);
          if (aloud && due > told) {
            told = due;
            say(`${STILL_WRITING}, ${Math.floor(inFile / 1000)} seconds so far`);
          }
        }, 250) ?? null;
    };
    const stop = parts.onProgress?.((p) => {
      // Forward only: two calls (the plain slice after the file) each start from 0.
      if (!(p.fraction >= best)) return;
      best = p.fraction;
      value = Math.max(creep === null ? 0 : (value ?? 0), Math.min(1, Math.max(0, p.fraction)));
      show(creep === null || p.stage !== "file" || p.fraction >= 1 ? progressWords(p) : words);
      if (p.fraction >= 1) stopCreep();
      else if (p.stage === "file" && creep === null) startCreep();
    });
    return () => {
      stopCreep();
      stop?.();
      card.progress(null);
    };
  };

  type Sliced = Awaited<ReturnType<typeof sliceStls>> | Awaited<ReturnType<typeof printFileOfStls>>;
  /** Counts design changes, so a result kept from before one is never shown or reused. */
  let designVersion = 0;
  /** What a slice is asked for: every setting that reaches the engine or the file, and the design's version. */
  const resultKey = () => JSON.stringify([asSliced(), format, plate, nozzle, designVersion]);
  /**
   * The last result, and the last refusal, each with what it was for. The card shows one only while the settings and the
   * design on screen are those very ones, so nothing out of date can be left on it.
   */
  let kept: { key: string; done: Sliced; filament: FilamentType } | null = null;
  let refusal: { key: string; words: string } | null = null;
  /** The plate as the page last read it; null until it has. */
  let plateNow: PlateRead | null = null;
  /** The page is reading a design that may have changed. */
  let checking = false;
  /** The plate was too big to work out unasked. */
  let big = false;
  /** Slice, Preview or Save was pressed for this design: a changed setting is then followed however big the plate is. */
  let pressed = false;
  let note = { words: "", bad: false };
  let saved: { name: string; logged: boolean } | null = null;
  const isEmpty = () => plateNow?.empty ?? parts.objects().length === 0;
  const owed = () => element.getAttribute("aria-busy") === "true";
  const render = () => {
    const nothing = isEmpty();
    empty.hidden = !nothing;
    element.toggleAttribute("data-tall", !nothing); // full height, its buttons at the foot; an empty one is only as tall as its words
    for (const e of withBodies) e.hidden = nothing;
    emptyNext.textContent = plateNow?.why || EMPTY_NEXT;
    const key = resultKey();
    const result = !checking && kept?.key === key ? { facts: kept.done, filament: kept.filament } : null;
    const working = result === null && (owed() || checking || running);
    const refused = !working && result === null && refusal?.key === key ? refusal.words : null;
    download.classList.toggle("lab-panel-main", refused === null); // never lit up under "Can't be printed like this"
    card.show({ working, result, refused, note: note.words, bad: note.bad, saved, offer: result || working || refused !== null ? "no" : big ? "big" : "yes", supportsOn: choices.supports !== "off" });
  };
  const tell = (words: string, bad = false) => {
    note = { words, bad };
    saved = null;
  };
  /** Says a result that came by itself; one pressed for is on the card where the person is looking, and is said as well. */
  const sayResult = (done: Sliced) => say(resultWords(done));

  const filesOf = (objects: readonly ListedObject[]) => () => plateFiles(parts.registry, objects);
  /** The slice for the settings on screen: the P1S's file's own for it (its height limit, start routine and filament), the plain slice for plain G-code. */
  const sliceNow = (files: () => Promise<Uint8Array[]>): Promise<Sliced> =>
    format === "p1s" ? printFileOfStls(parts.kernel, files, asSliced(), plate, nozzle) : sliceStls(parts.kernel, files, asSliced());

  let endProgress: (() => void) | null = null;
  const barOver = () => {
    endProgress?.();
    endProgress = null;
  };
  /** Set by stop(): the slice under way is dropped, whatever it comes back with. */
  let stopped = false;
  const busy = (doing: "save" | "preview" | "slice" | null) => {
    const on = doing !== null;
    running = on;
    if (on) stopped = false;
    barOver();
    if (on) endProgress = showProgress(true);
    download.disabled = on;
    previewButton.disabled = on;
    for (const c of controls) c.disabled = on;
    presets.lock(on); // a preset is a change of the settings like any other
    plateAndNozzleMatter();
    download.textContent = doing === "save" ? "Making the file…" : SAVE_WORDS;
    previewButton.textContent = doing === "preview" ? "Opening…" : "Preview";
    render();
  };

  // The live result: a changed setting slices again by itself after a short pause, exactly as a press would, so what is
  // on the card is always the real result for the settings shown, never a guess. One slice at a time; the newest settings
  // win; the engine is never stopped for a change (live-result.ts).
  const timers = { set: (fn: () => void, ms: number): unknown => (win ?? globalThis).setTimeout(fn, ms), clear: (h: unknown) => (win ?? globalThis).clearTimeout(h as number) };
  /** Whether the live slice asked for is given up when the plate turns out to be a big one. */
  let onlySmall = false;
  /** The live slice with the engine now, and what it is for: a press of Preview waits for it rather than ask twice. */
  let landing: { key: string; done: Promise<Sliced> } | null = null;
  let barTimer: unknown = null;
  const noLiveBar = () => {
    if (barTimer !== null) timers.clear(barTimer);
    barTimer = null;
    if (!running) barOver();
  };
  const liveSlice = liveResult<Sliced>({
    delayMs: parts.liveDelayMs ?? LIVE_DELAY_MS,
    timers,
    run: (key) => {
      const read = filesOf(parts.objects());
      const small = onlySmall;
      const asked = choices;
      const done = sliceNow(async () => {
        const files = await read();
        if (small && !smallPlate(plateSize(files), asked)) throw new BigPlate();
        return files;
      });
      const mine = { key, done };
      landing = mine;
      const over = () => void (landing === mine && (landing = null));
      done.then(over, over);
      noLiveBar();
      barTimer = timers.set(() => {
        barTimer = null;
        if (live && !running && landing === mine && liveSlice.pending()) endProgress = showProgress(false);
      }, LIVE_BAR_MS);
      return done;
    },
    show: (key, outcome) => {
      element.removeAttribute("aria-busy");
      noLiveBar();
      if (!live || running) return;
      tell("");
      if (outcome.ok) {
        kept = { key, done: outcome.value, filament: filamentFor(choices.filament, format) };
        sayResult(outcome.value);
      } else if (outcome.error instanceof BigPlate) big = true;
      else if (!(outcome.error instanceof SliceDropped)) refusal = { key, words: refusalOf(outcome.error) };
      render();
    },
  });
  /** Asks for the live result of the settings on screen, saying `words` meanwhile. Nothing to ask with no body on the plate, or with its result still here (a setting changed and changed back). */
  const askLive = (words: string, small: boolean, delayMs?: number) => {
    noLiveBar();
    tell(words);
    refusal = null;
    big = false;
    const key = resultKey();
    if (isEmpty() || kept?.key === key) {
      liveSlice.cancel();
      element.removeAttribute("aria-busy");
      tell("");
    } else {
      onlySmall = small;
      element.setAttribute("aria-busy", "true");
      liveSlice.request(key, delayMs);
    }
    render();
  };
  settingsChanged = (words = "") => {
    parts.keep?.({ choices, format, plate, nozzle });
    sayPreset("");
    downloadRepeats.reset();
    previewRepeats.reset();
    askLive(words, !pressed);
  };
  /** A press takes over from the live slice: its result is not shown over theirs. */
  const takeOver = () => {
    liveSlice.cancel();
    element.removeAttribute("aria-busy");
    noLiveBar();
  };
  /** A design change heard while a press waited for the plate or a slice ran: what it came to is for the design before. */
  let changedWhileRunning = false;

  /** A press of one of the three buttons: waits for the plate's read under way, then runs `work` with the settings as they stood at the press. */
  const press = async (doing: "save" | "preview" | "slice", work: (asked: ReturnType<typeof settingsNow>, objects: ListedObject[], key: string, under: Promise<Sliced> | null) => Promise<void>) => {
    if (running || !live) return;
    const reading = parts.reading?.() ?? null;
    if (reading !== null) {
      busy(doing);
      await reading.catch(() => {}); // a plate that can't be read is said by the page; the slice then says what is wrong itself
      if (!live) return;
      const go = !stopped;
      changedWhileRunning = false; // what follows slices the design as it is now
      busy(null);
      if (!go) return;
    }
    const key = resultKey();
    const under = landing?.key === key ? landing.done : null;
    takeOver();
    tell("");
    refusal = null;
    big = false;
    const objects = parts.objects();
    if (objects.length === 0) {
      plateNow = { empty: true };
      render();
      return;
    }
    pressed = true;
    const asked = settingsNow();
    busy(doing);
    try {
      await work(asked, objects, key, under);
    } catch (e) {
      if (live && !stopped && !(e instanceof SliceDropped)) {
        kept = null; // a result from before never stands over what went wrong now
        refusal = { key, words: refusalOf(e) };
      }
    }
    if (!live) return;
    const again = changedWhileRunning && !stopped;
    changedWhileRunning = false;
    busy(null);
    if (again) askLive(DESIGN_CHANGED_WORDS, true); // changed beside the page while it ran: never left as this design's
  };
  const slice = () =>
    press("slice", async (asked, objects, key) => {
      const done = await sliceNow(filesOf(objects));
      if (!live || stopped) return;
      kept = { key, done, filament: asked.filament };
      sayResult(done);
    });
  const previewPrint = async () => {
    if (previewRepeats()) return;
    await press("preview", async (asked, objects, key, under) => {
      if (!parts.openPreview) return tell("The preview is not available here.");
      // The result on the card is for these very settings and design (or is on its way): the preview opens on it, with no second slice.
      const ready = kept?.key === key ? kept.done : under ? await under.catch(() => null) : null;
      if (!live || stopped) return;
      // The file the download would save: the P1S's own G-code (its time, filament and start routine), else the plain slice.
      const files = filesOf(objects);
      const keptFile = ready && "package" in ready ? ready : null;
      const file = asked.format === "p1s" ? (keptFile ?? (await printFileOfStls(parts.kernel, files, asked.choices, asked.plate, asked.nozzle))) : null;
      const moves = file ? printMovesOf(gcodeOfPackage(file.package) ?? "") : null;
      const done = file && moves !== null ? { ...file, gcode: moves } : ready && !("package" in ready) ? ready : await sliceStls(parts.kernel, files, asked.choices);
      if (!live || stopped) return;
      kept = { key, done: file ?? done, filament: asked.filament };
      const said = previewWords(done, asked.filament);
      try {
        parts.openPreview(done.gcode, said.words, said.warning, said.short, leftOutSupportsOf(done));
      } catch (e) {
        tell(`The preview didn't open: ${e instanceof Error ? e.message : String(e)}`, true); // the print itself is as good as it was
      }
    });
    previewRepeats();
  };
  const downloadFile = async () => {
    if (downloadRepeats()) return;
    await press("save", async (asked, objects, key) => {
      if (!parts.save) return tell("Saving files is not available here.");
      const files = filesOf(objects);
      const p1s = asked.format === "p1s";
      const project = parts.projectName?.();
      const done = p1s ? await printFileOfStls(parts.kernel, files, asked.choices, asked.plate, asked.nozzle) : await sliceStls(parts.kernel, files, asked.choices);
      if (!live || stopped) return;
      kept = { key, done, filament: asked.filament };
      barOver(); // the file is made: what is left is the person's own save box
      render();
      const suggestedName = p1s ? printFileName(asked.choices, asked.plate, asked.nozzle, project) : gcodeName(asked.choices, project);
      const bytes = p1s ? (done as { package: Uint8Array<ArrayBuffer> }).package : (new TextEncoder().encode((done as { gcode: string }).gcode) as Uint8Array<ArrayBuffer>);
      const r = await parts.save({ suggestedName, kind: p1s ? P1S_KIND : GCODE_KIND, bytes });
      if (!live || stopped) return;
      if (r.status === "saved") {
        const logged = parts.log?.({ name: project ?? "", settings: settingsWords(asked.choices, asked.nozzle), grams: done.filamentG, seconds: done.printTimeS }) ?? false;
        saved = { name: r.name, logged };
      } else if (r.status === "failed") tell(`Not saved: ${r.message}`, true);
      else tell("Not saved.");
    });
    downloadRepeats();
  };
  /** One tap switches Supports to what the card says; the result comes back by itself for them. */
  function switchSupports(to: SupportStyle) {
    if (running) return;
    choices = { ...choices, supports: to };
    for (const sync of syncs) sync();
    presetsChanged();
    settingsChanged(to !== "off" ? "Supports turned on (Normal)." : "Supports turned off.");
  }
  download.addEventListener("click", () => void downloadFile());
  previewButton.addEventListener("click", () => void previewPrint());
  render();
  return {
    element,
    choices: () => choices,
    file: () => ({ format, plate, nozzle }),
    slice,
    preview: previewPrint,
    download: downloadFile,
    checking(on) {
      if (checking === on) return;
      checking = on;
      render();
    },
    opened(read) {
      plateNow = read;
      checking = false;
      const small = !(read.tooBig && format === "p1s");
      const key = resultKey();
      if (read.empty) {
        takeOver();
        tell("");
      } else if (liveSlice.pending()) onlySmall &&= small;
      else if (!running && kept?.key !== key && refusal?.key !== key) return askLive(note.words, small && !pressed, 0);
      render();
    },
    designChanged() {
      designVersion++;
      pressed = false;
      big = false;
      if (running) changedWhileRunning = true;
      else if (kept || refusal || liveSlice.pending()) {
        downloadRepeats.reset();
        previewRepeats.reset();
        takeOver();
        tell(DESIGN_CHANGED_WORDS);
      }
      render();
    },
    stop() {
      const liveRunning = liveSlice.running();
      if (liveSlice.pending() && !running) tell(""); // its words would wait for a result that is not coming
      takeOver();
      if (running) stopped = true;
      if (running || liveRunning) stopSlices(); // the engine is let go at once, so DesignLab is not kept waiting behind a slice nobody will see
      render();
    },
    destroy() {
      live = false;
      takeOver();
      barOver();
      stopSlices(); // Close never leaves the engine working on a slice nobody will see
      element.remove();
      fitFrame?.dialog.remove();
    },
  };
}
