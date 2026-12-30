// The Settings page: a dialog of sections, each a heading over a card of
// rows. A row is its words at the left, with a small help line under them
// when it needs one, and its control at the right; on a phone a row of
// choices goes under its words. Only what works has a row, and a section
// with no rows isn't shown. `SettingsStore` keeps choices in
// the browser alone, so Settings works offline with no account; storage that
// is off or full never throws, the settings just don't stick. The frame round
// the sections is every pop-up's (dialog-shell.ts).

import { CUSTOM_NAMES, DEFAULT_CUSTOM, parseHex, toHex, type CustomColours } from "./custom-theme.ts";
import { boxShown, parseLength, wordsInUnit, type TemperatureUnit, type Unit } from "@fission/core";
import { MOUSE_PRESETS, type MousePreset } from "@fission/core";
import { THEME_CHOICES, type ThemeChoice } from "./theme-choice.ts";
import { UNIT_CHOICES } from "./unit-choice.ts";
import { TEMPERATURE_CHOICES } from "./temperature-choice.ts";
import type { MotionChoice } from "./home-backdrop.ts";
import { dialogShell, type DialogShell } from "./dialog-shell.ts";
import { iconSvg } from "./icons.ts";

export interface SettingsSection {
  id: string;
  title: string;
}

export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  { id: "appearance", title: "Appearance" },
  { id: "units", title: "Units" },
  { id: "mouse", title: "Mouse and keys" },
  { id: "design", title: "DesignLab" },
  { id: "privacy", title: "Privacy" },
  { id: "about", title: "About" },
];

/** What Settings > Privacy says, each a line of its own; the privacy page has it all (public/privacy.html). */
export const PRIVACY_POINTS: readonly string[] = [
  "Your projects are kept in this browser. They reach us only if you choose to send them, such as by keeping them in an account.",
  "You never need an account to design, slice or save. Signing in sends only what the privacy page lists.",
  "The AI assistant is optional. It sends nothing until you turn it on, and then only what you ask it, with a short summary of your project.",
];

export const SETTINGS_KEY = "spindlelabs-settings";

/** The part of Web Storage the store uses (any of it may throw: storage off, private mode, full). */
export interface SettingsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type SettingValue = string | number | boolean;

export class SettingsStore {
  /** Every stored entry, in order: the ones this app reads, and any other kept as it is (a newer app's), so writing the
   * settings back never drops what another version of SpindleLabs put there. */
  private values = new Map<string, unknown>();
  /** Choices storage refused to keep (full): they still hold until the page closes, over what is read again. */
  private readonly unsaved = new Map<string, SettingValue>();
  private readonly storage: SettingsStorage | null;
  constructor(storage: SettingsStorage | null) {
    this.storage = storage;
    this.reload();
  }
  /** Reads the stored settings again, dropping what was read before (settings brought from the account were just written). */
  reload(): void {
    this.values = this.read() ?? new Map();
    for (const [k, v] of this.unsaved) this.values.set(k, v);
  }
  /** The stored entries, or null when storage can't be read (blocked); damaged or not ours: none. */
  private read(): Map<string, unknown> | null {
    try {
      const raw = this.storage?.getItem(SETTINGS_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      return new Map(parsed && typeof parsed === "object" && !Array.isArray(parsed) ? Object.entries(parsed) : []);
    } catch (e) {
      return e instanceof SyntaxError ? new Map() : null; // damaged: start empty rather than refuse to open
    }
  }
  get<T extends SettingValue>(key: string, fallback: T): T {
    const v = this.values.get(key);
    return typeof v === typeof fallback ? (v as T) : fallback;
  }
  set(key: string, value: SettingValue): void {
    // Read again first: another tab, or settings brought from the account, may have changed other entries since.
    if (this.storage) {
      const stored = this.read();
      if (stored) {
        this.values = stored;
        for (const [k, v] of this.unsaved) this.values.set(k, v);
      }
    }
    this.values.set(key, value);
    try {
      this.storage?.setItem(SETTINGS_KEY, JSON.stringify(Object.fromEntries(this.values)));
      this.unsaved.clear();
    } catch {
      this.unsaved.set(key, value); // not kept this time; the choice still holds until the page closes
    }
  }
}

export interface SettingsParts {
  /** The app's version as What's new names it, "0.41.80"; null in a build that doesn't know it. */
  version: string | null;
  /** The kernel's own version, "0.34.13" (its releases are numbered apart from the app's); null while it loads. */
  kernel?: string | null;
  onShortcuts: () => void;
  /** The stored theme choice and the way to change it (U2a); the Theme row shows only when both are given. */
  theme?: ThemeChoice;
  onTheme?: (choice: ThemeChoice) => void;
  /** The Custom theme's three colours and the way to change them; applies at once and returns what it adjusted, in words (Ben, 2026-11-04). */
  custom?: CustomColours;
  onCustom?: (colours: CustomColours) => string[];
  /** The stored unit for lengths and the way to change it (U2c2); the Lengths row shows only when both are given. */
  unit?: Unit;
  onUnit?: (unit: Unit) => void;
  /** The stored unit for temperatures (TestLab H5c2) and the way to change it; the Temperatures row shows only when both are given. */
  temperature?: TemperatureUnit;
  onTemperature?: (unit: TemperatureUnit) => void;
  /** The grid size new sketches start with, in millimetres, and the way to change it (U2b): returns why it was refused, or null. The Grid row shows only when both are given. */
  grid?: number;
  onGrid?: (mm: number) => string | null;
  /** Whether new sketches start with Snap to grid on, and the way to change it. */
  snap?: boolean;
  onSnap?: (on: boolean) => void;
  /** Whether DesignLab shows each timeline row's build time always (design-defaults.ts), and the way to change it; the row shows only when both are given. */
  buildTimes?: boolean;
  onBuildTimes?: (on: boolean) => void;
  /** Where the AI assistant's provider settings live: a row with a button that closes Settings and shows them. */
  onAiSettings?: () => void;
  /** The stored mouse preset and the way to change it (U2d); the Mouse row and its table show only when both are given. */
  mouse?: MousePreset;
  onMouse?: (preset: MousePreset) => void;
  /**
   * Whether anonymous counting is on (usage-counts.ts, Ben 2026-12-10) and the way to change it; the Privacy card's
   * switch shows only when both are given (the shell gives them only when the build has the account service).
   */
  counts?: boolean;
  onCounts?: (on: boolean) => void;
  /** Opens Feedback (feedback.ts); the About card's row shows only when given. */
  onFeedback?: () => void;
  /** Opens Report a bug (bug-report.ts); the About card's row shows only when given. */
  onReportBug?: () => void;
  /** Opens What's new (whats-new.ts), the public list of changes; the About card's row shows only when given. */
  onWhatsNew?: () => void;
  /**
   * How the home screen's background moves (home-backdrop.ts `MotionChoice`) and the way to change it; the row shows only
   * when both are given (the shell gives them only when the home screen is built).
   */
  motion?: MotionChoice;
  onMotion?: (choice: MotionChoice) => void;
}

/** Settings > Appearance's choices for the home screen's background, each with what it does in a sentence. */
export const MOTION_ROWS: readonly { id: MotionChoice; label: string; summary: string }[] = [
  { id: "system", label: "Auto", summary: "As this computer asks: the full picture, or gentle motion when it is set to show less motion." },
  { id: "full", label: "Full", summary: "The full picture, building, lighting up and turning, even when this computer is set to show less motion." },
  { id: "gentle", label: "Gentle", summary: "A slow turn and soft fades, with no flashes or zooms." },
  { id: "still", label: "Still", summary: "One still picture." },
];

/** Settings' pop-up, appended to `doc`'s body (id `settings`), empty until `fillSettings` fills its body. */
export function settingsDialog(doc: Document): DialogShell {
  const shell = dialogShell(doc, { id: "settings", title: "Settings", className: "settings", size: "wide" });
  shell.close.classList.add("close");
  shell.body.classList.add("settings-body");
  return shell;
}

/** Fill `body` (the pop-up's) with one card of rows per section that has any, in place of what it held. */
export function fillSettings(body: HTMLElement, parts: SettingsParts): void {
  const doc = body.ownerDocument;
  const el: El = (tag, className, text) => {
    const e = doc.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  /** A button that closes Settings and opens something else. `name`: its row's words, so a list of buttons says what it opens. */
  const action = (words: string, run: () => void, id = "", name = "") => {
    const b = el("button", "settings-action", words);
    b.type = "button";
    if (id) b.id = id;
    if (name) b.setAttribute("aria-label", name);
    b.addEventListener("click", () => {
      body.closest("dialog")?.close();
      run();
    });
    return b;
  };
  /** Redraws the Grid box in the unit just chosen (Units comes before DesignLab, so this is set once that card is built). */
  let showGrid: (unit: Unit) => void = () => {};
  const rows: Record<string, () => HTMLElement[]> = {
    appearance: () => {
      const out: HTMLElement[] = [];
      if (parts.theme !== undefined && parts.onTheme) {
        const { group } = choices(el, "Theme", "choice", THEME_CHOICES, parts.theme, parts.onTheme);
        out.push(settingsRow(el, "Theme", group, "settings-theme").row);
        if (parts.custom && parts.onCustom) out.push(customBlock(el, parts.custom, parts.onCustom, () => group.querySelector<HTMLElement>('[aria-checked="true"]')?.dataset.choice ?? "", group));
      }
      if (parts.motion !== undefined && parts.onMotion) {
        const { onMotion } = parts;
        const summary = (id: MotionChoice) => MOTION_ROWS.find((m) => m.id === id)?.summary ?? "";
        const { group } = choices(el, "Home screen background", "motion", MOTION_ROWS, parts.motion, (id) => {
          onMotion(id);
          help.textContent = summary(id);
        });
        const { row, help } = settingsRow(el, "Home screen background", group, "settings-motion", summary(parts.motion));
        help.classList.add("settings-motion-summary");
        out.push(row);
      }
      return out;
    },
    units: () => {
      const out: HTMLElement[] = [];
      if (parts.unit !== undefined && parts.onUnit) {
        const { onUnit } = parts;
        const { group } = choices(el, "Lengths", "unit", UNIT_CHOICES, parts.unit, (id) => {
          onUnit(id);
          showGrid(id);
        });
        out.push(settingsRow(el, "Lengths", group, "settings-units").row);
      }
      if (parts.temperature !== undefined && parts.onTemperature) out.push(settingsRow(el, "Temperatures", choices(el, "Temperatures", "temperature", TEMPERATURE_CHOICES, parts.temperature, parts.onTemperature).group, "settings-temperature").row);
      return out;
    },
    mouse: () => [
      ...(parts.mouse !== undefined && parts.onMouse ? mouseRows(el, parts.mouse, parts.onMouse) : []),
      settingsRow(el, "Keyboard shortcuts", action("Show", () => parts.onShortcuts(), "settings-shortcuts", "Show keyboard shortcuts")).row,
    ],
    design: () => {
      const out: HTMLElement[] = [];
      if (parts.grid !== undefined && parts.onGrid) {
        const grid = gridRow(el, parts.grid, parts.unit ?? "mm", parts.onGrid);
        showGrid = grid.show;
        out.push(grid.row);
        if (parts.onSnap) out.push(switchRow(el, "Snap to grid in new sketches", parts.snap ?? false, parts.onSnap, "grid-snap"));
      }
      // Ben, 2026-12-11: how long each item took to build, on its Browser row; off, only on hover and for the picked row.
      if (parts.buildTimes !== undefined && parts.onBuildTimes) out.push(switchRow(el, "Show build times", parts.buildTimes, parts.onBuildTimes, "", "settings-build-times", "How long each step took. Off, you see it by pointing at a step."));
      if (parts.onAiSettings) out.push(settingsRow(el, "AI assistant provider", action("Open", parts.onAiSettings, "", "Open AI assistant provider"), "settings-ai").row);
      return out;
    },
    privacy: () => {
      const points = el("ul", "settings-points");
      points.append(...PRIVACY_POINTS.map((words) => el("li", undefined, words)));
      const page = el("a", "settings-action", "Read");
      page.href = "privacy.html";
      page.target = "_blank";
      page.rel = "noopener";
      page.setAttribute("aria-label", "Read the privacy page (opens in a new tab)");
      return [
        points,
        ...(parts.counts !== undefined && parts.onCounts ? [switchRow(el, "Count my visits anonymously", parts.counts, parts.onCounts, "", "settings-counts", "Only totals, like \u201cone more visit today\u201d: no cookies, nothing about you.")] : []),
        settingsRow(el, "Privacy page", page, "", "Everything that is kept or sent, in full.").row,
      ];
    },
    about: () => {
      const out: HTMLElement[] = [settingsRow(el, "SpindleLabs", el("span", "settings-value settings-version", parts.version ? `Version ${parts.version}` : "Version not known")).row];
      if (parts.kernel) out.push(settingsRow(el, "Kernel", el("span", "settings-value settings-kernel", `Version ${parts.kernel}`), "", "The geometry engine, numbered separately.").row);
      if (parts.onWhatsNew) out.push(settingsRow(el, "What's new", action("Show", parts.onWhatsNew, "settings-whats-new", "Show what's new")).row);
      const tell = el("div", "settings-pair");
      if (parts.onFeedback) tell.append(action("Send feedback", parts.onFeedback, "settings-feedback"));
      if (parts.onReportBug) tell.append(action("Report a bug", parts.onReportBug, "settings-report-bug"));
      if (tell.childElementCount > 0) out.push(tell);
      return out;
    },
  };
  const sections: HTMLElement[] = [];
  for (const s of SETTINGS_SECTIONS) {
    const own = rows[s.id]();
    if (own.length === 0) continue;
    const section = el("section", "settings-section");
    section.dataset.section = s.id;
    const title = el("h3", undefined, s.title);
    title.id = `settings-section-${s.id}`;
    section.setAttribute("aria-labelledby", title.id);
    const card = el("div", "settings-card");
    card.append(...own);
    section.append(title, card);
    sections.push(section);
  }
  // Their names down the left on a wide window (styles/settings.css): a press goes to one, and the one being read is lit.
  const nav = el("nav", "settings-nav");
  nav.setAttribute("aria-label", "Settings sections");
  const links = sections.map((section) => {
    const b = el("button", "settings-nav-item", section.querySelector("h3")!.textContent ?? "");
    b.type = "button";
    b.addEventListener("click", () => {
      section.scrollIntoView({ block: "start" });
      light(sections.indexOf(section));
    });
    return b;
  });
  const light = (at: number) => links.forEach((b, k) => (k === at ? b.setAttribute("aria-current", "true") : b.removeAttribute("aria-current")));
  nav.append(...links);
  body.onscroll = () => light(sectionAt(sections.map((x) => x.offsetTop - sections[0].offsetTop), body.scrollTop, body.scrollHeight - body.clientHeight));
  light(0);
  body.replaceChildren(nav, ...sections);
}

/**
 * Which section is being read: the last whose top (`tops`, from the first's) the page has scrolled to, or the last of all at
 * the end of the page, which a short one never reaches. Pure.
 */
export function sectionAt(tops: readonly number[], scrolled: number, most: number): number {
  if (most > 0 && scrolled >= most - 1) return tops.length - 1;
  let at = 0;
  tops.forEach((top, k) => {
    if (top <= scrolled + 8) at = k;
  });
  return at;
}

/** One row: `words` at the left, `help` small under them ("" for none), and `control` at the right. `tag` "label" makes the whole row press the control. */
function settingsRow(el: El, words: string, control: HTMLElement, className = "", help = "", tag: "div" | "label" = "div"): { row: HTMLElement; help: HTMLElement } {
  const row = el(tag, `settings-row ${className}`.trim());
  const text = el("span", "settings-words");
  const small = el("small", "settings-help", help);
  text.append(el("span", "settings-label", words), small);
  row.append(text, control);
  return { row, help: small };
}

/** A row turned on or off by a switch, which is a real tick box underneath (styles/settings-switch.css). */
function switchRow(el: El, words: string, on: boolean, change: (on: boolean) => void, className = "", id = "", help = ""): HTMLElement {
  const box = el("input", "settings-switch");
  box.type = "checkbox";
  box.setAttribute("role", "switch");
  if (id) box.id = id;
  box.checked = on;
  box.addEventListener("change", () => change(box.checked));
  return settingsRow(el, words, box, className, help, "label").row;
}

/** A joined group of choices, one picked: `data-<key>` on each is its id. */
function choices<T extends string>(el: El, name: string, key: string, list: readonly { id: T; label: string }[], start: T, choose: (id: T) => void): { group: HTMLElement } {
  const group = el("div", "settings-choices");
  group.setAttribute("role", "radiogroup");
  group.setAttribute("aria-label", name);
  const mark = (id: T) => {
    for (const b of group.children) b.setAttribute("aria-checked", String((b as HTMLElement).dataset[key] === id));
  };
  for (const c of list) {
    const b = el("button", "settings-choice", c.label);
    b.type = "button";
    b.dataset[key] = c.id;
    b.setAttribute("role", "radio");
    b.addEventListener("click", () => {
      choose(c.id);
      mark(c.id);
    });
    group.append(b);
  }
  mark(start);
  return { group };
}

/**
 * DesignLab's Grid size row (U2b). The box shows the size in the chosen unit and is read with
 * `parseLength` (so "0.5 in" and "5mm" work); a size the kernel won't take (0, negative, empty, under 1 µm, over 1 km, not a
 * number) is refused in words in that unit, under the row's own, and the last good size goes back in the box. `show` redraws it for a new unit.
 */
function gridRow(el: El, startMm: number, startUnit: Unit, apply: (mm: number) => string | null): { row: HTMLElement; show: (unit: Unit) => void } {
  let unit = startUnit;
  let good = startMm;
  const input = el("input", "grid-size");
  input.type = "text";
  input.inputMode = "decimal";
  input.setAttribute("aria-label", "Grid size");
  const name = el("span", "grid-unit", ` ${unit}`);
  const field = el("span", "grid-field");
  field.append(input, name);
  const { row, help: note } = settingsRow(el, "Grid size for new sketches", field, "settings-grid", "", "label");
  note.classList.add("grid-note");
  note.setAttribute("role", "status");
  const show = () => {
    input.value = boxShown(good, unit);
    name.textContent = ` ${unit}`;
  };
  input.addEventListener("change", () => {
    const mm = parseLength(input.value, unit);
    const why = mm === null ? "Type the grid size as a number (like 10 or 0.5 in)." : apply(mm);
    if (why === null && mm !== null) {
      good = mm;
      note.textContent = "";
    } else {
      note.textContent = `${wordsInUnit(why ?? "", unit)} The grid stays at ${boxShown(good, unit)} ${unit}.`;
    }
    show();
  });
  show();
  return {
    row,
    show: (next) => {
      unit = next;
      show();
    },
  };
}

/** The Mouse row, a choice of presets, and a closed fold under it: what each button and key does in the one chosen. */
function mouseRows(el: El, start: MousePreset, choose: (preset: MousePreset) => void): HTMLElement[] {
  const table = el("table", "settings-mouse-table");
  table.setAttribute("aria-label", "What each mouse button and key does");
  const show = (id: MousePreset) => {
    const preset = MOUSE_PRESETS.find((p) => p.id === id)!;
    help.textContent = preset.summary;
    table.replaceChildren(...preset.rows.map((r) => {
      const tr = el("tr");
      tr.append(el("th", undefined, r.gesture), el("td", undefined, r.does));
      return tr;
    }));
  };
  const { group } = choices(el, "Mouse controls", "mouse", MOUSE_PRESETS, start, (id) => {
    choose(id);
    show(id);
  });
  const { row, help } = settingsRow(el, "Mouse", group, "settings-mouse-row");
  help.classList.add("settings-mouse-summary");
  const fold = el("details", "settings-mouse");
  const summary = el("summary", undefined, "What each button does");
  summary.append(iconSvg(fold.ownerDocument, "chevron", 16));
  fold.append(summary, table);
  show(start);
  return [row, fold];
}

type El = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => HTMLElementTagNameMap[K];

/** The Custom theme's block: a colour picker and a hex box for each of primary, secondary and highlight, what was adjusted, and Reset. Shown while Custom is the chosen theme. */
function customBlock(el: El, start: CustomColours, apply: (c: CustomColours) => string[], chosen: () => string, group: HTMLElement): HTMLElement {
  const block = el("div", "settings-custom");
  const colours: CustomColours = { ...start };
  const notes = el("p", "settings-custom-notes");
  notes.setAttribute("role", "status");
  const inputs = new Map<keyof CustomColours, { picker: HTMLInputElement; hex: HTMLInputElement }>();
  const send = () => {
    notes.textContent = apply({ ...colours }).join(" ");
  };
  const hint: Record<keyof CustomColours, string> = { primary: "the page and panels", secondary: "the 3D view's sky and ground", highlight: "what is chosen, like the tool you picked" };
  for (const key of ["primary", "secondary", "highlight"] as const) {
    const row = el("label", "settings-row settings-custom-row");
    row.dataset.colour = key;
    const name = el("span", undefined, CUSTOM_NAMES[key]);
    name.append(el("small", "settings-custom-hint", ` ${hint[key]}`));
    const picker = el("input", "settings-custom-picker");
    picker.type = "color";
    picker.value = toHex(parseHex(colours[key]) ?? parseHex(DEFAULT_CUSTOM[key])!);
    picker.setAttribute("aria-label", `${CUSTOM_NAMES[key]} colour`);
    const hex = el("input", "settings-custom-hex");
    hex.type = "text";
    hex.value = colours[key];
    hex.maxLength = 7;
    hex.spellcheck = false;
    hex.setAttribute("aria-label", `${CUSTOM_NAMES[key]} hex`);
    picker.addEventListener("input", () => {
      hex.value = picker.value;
      colours[key] = picker.value;
      send();
    });
    // A hex typed in applies once it is a whole colour; a half-typed one waits.
    hex.addEventListener("input", () => {
      const rgb = parseHex(hex.value);
      if (!rgb) return;
      colours[key] = toHex(rgb);
      picker.value = colours[key];
      send();
    });
    hex.addEventListener("change", () => {
      if (!parseHex(hex.value)) notes.textContent = `${CUSTOM_NAMES[key]} "${hex.value}" is not a hex colour (like #1a2b3c); the last good one is kept.`;
    });
    inputs.set(key, { picker, hex });
    row.append(name, picker, hex);
    block.append(row);
  }
  const reset = el("button", "settings-custom-reset", "Reset to standard");
  reset.type = "button";
  reset.addEventListener("click", () => {
    for (const [key, { picker, hex }] of inputs) {
      colours[key] = DEFAULT_CUSTOM[key];
      picker.value = DEFAULT_CUSTOM[key];
      hex.value = DEFAULT_CUSTOM[key];
    }
    send();
  });
  block.append(notes, reset);
  const show = () => (block.hidden = chosen() !== "custom");
  show();
  // The choice buttons are in `group`: follow them.
  new (group.ownerDocument.defaultView?.MutationObserver ?? MutationObserver)(show).observe(group, { attributes: true, subtree: true, attributeFilter: ["aria-checked"] });
  return block;
}
