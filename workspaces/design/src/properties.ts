// The properties panel: the part's parameters (size inputs labelled for its
// shape), the feature's intent and provenance, and the built body's numbers
// with their validation, staleness and STL notes. The workspace drives it;
// the panel only shows what it is given.

import { GAP_TITLE } from "./sketch-gap.ts";
import { areaIn, boxShown, commaWords, describeProvenance, readSizeText, summaryInUnit, volumeIn, type BodyView, type Feature, type Unit } from "@fission/core";
import { currentUnit, downstreamChip, formatQuantity as fmt, UNIT_EVENT, type ChipInfo } from "@fission/ui";
import { densityWords, massMaterials, massShown, readMassMaterial, SOLID_NOTE, writeMassMaterial } from "./body-mass.ts";
import { SHAPES } from "./commands.ts";
import { isSketchExtrude, type PartKind } from "./document.ts";
import { endIsFound } from "./extrude-end.ts";
import { SHAPE_LABELS } from "./toolbar.ts";
import { NAME_NOTE } from "./references.ts";
import { lengthRefused, MIN_TYPED } from "./typed-entry.ts";
import type { SelectionRow } from "./selection.ts";

export type SizeKey = "width" | "depth" | "height";
export const SIZE_KEYS: SizeKey[] = ["width", "depth", "height"];

export interface ParameterRow {
  key: SizeKey;
  label: string;
  shown: boolean;
}

/**
 * Which size inputs a shape uses and what they are called: round shapes
 * take a diameter and no depth, a sphere no height either, and an extruded
 * outline's height is how far it is extruded. An extrude of a sketch has
 * only that distance: the sketch gives its outline.
 */
export function parameterRows(shape: PartKind): ParameterRow[] {
  const round = shape === "cylinder" || shape === "sphere";
  const primitive = round || shape === "box";
  const sketched = shape === "sketch-extrude";
  return [
    { key: "width", label: round ? "Diameter" : "Width", shown: !sketched },
    { key: "depth", label: "Depth", shown: !round && !sketched },
    { key: "height", label: primitive ? "Height" : "Extrude by", shown: shape !== "sphere" },
  ];
}

/**
 * Why the Parameters boxes' sizes `typed` can't be taken for a `kind`, in the
 * box's own name, or null. Each shown box: a number (hunt 26g), more than
 * 0 mm (hunt 26h), from 0.001 mm to 1 km (`lengthRefused`, app sweep
 * 2026-10-28). Then the shape's own rules a person can break by typing
 * ordinary sizes (clumsy hunt 2026-11-04: both reached the kernel, failed in
 * its words and were recorded): a round shape's radius, half its diameter,
 * is at least 0.001 mm as the sketch's Diameter box asks (`readDiameter`);
 * a slot w × d has round ends d across joined by straights w − d long,
 * which must be at least the 0.001 mm the modeller keeps.
 */
export function panelSizeRefused(kind: PartKind, typed: Record<SizeKey, string>): string | null {
  return sizeRefusal(kind, typed)?.why ?? null;
}

/** `panelSizeRefused`'s reason with the box it is about, where the panel says it; the lower one for a rule about both the width and the depth. */
export function sizeRefusal(kind: PartKind, typed: Record<SizeKey, string>): { why: string; box: SizeKey } | null {
  let box: SizeKey = "depth";
  const why = ((): string | null => {
    for (const r of parameterRows(kind)) {
      if (!r.shown) continue;
      box = r.key;
      const text = typed[r.key];
      const label = kind === "sketch-extrude" ? "distance" : r.label.toLowerCase();
      // The boxes give millimetres as text, or the text typed when it is no size (`sizeBox`): read strictly, never by Number ("0x10").
      const read = readSizeText(text, "mm");
      if ("why" in read) return read.why === "comma" ? `The ${label}: ${commaWords(text)}` : `Type the ${label} in mm.`;
      const v = read.mm;
      if (v <= 0) return `The ${label} must be more than 0 mm.`;
      const refused = lengthRefused(v);
      if (refused !== null) return `The ${label}${refused.slice("A length".length)}`;
      if (r.label === "Diameter" && v / 2 < MIN_TYPED) return `The diameter must be at least ${2 * MIN_TYPED} mm: its radius can't be under ${MIN_TYPED} mm, the smallest piece the modeller keeps.`;
    }
    box = "depth";
    if (kind === "slot" && Number(typed.width) - Number(typed.depth) < MIN_TYPED)
      return `A slot's depth must be less than its width, by at least ${MIN_TYPED} mm: its round ends are as wide as it is deep.`;
    return presetTooSmall(kind, Number(typed.width), Number(typed.depth));
  })();
  return why === null ? null : { why, box };
}

/**
 * How far a star's nearest two sides are apart, for each mm of its smaller side (profiles.ts: outer radius r = m/2,
 * inner corners at 0.4·r, ten corners 36° apart): the inner corner at 36° from the side joining the outer corner at
 * 72° to the inner one at 108°, 0.4442·r = 0.2221·m (test/tiny-presets.test.ts works it by hand).
 */
const STAR_GAP = (() => {
  const at = (deg: number, r: number) => [r * Math.cos((deg * Math.PI) / 180), r * Math.sin((deg * Math.PI) / 180)];
  const [p, a, b] = [at(36, 0.2), at(72, 0.5), at(108, 0.2)];
  const v = [b[0] - a[0], b[1] - a[1]];
  const w = [p[0] - a[0], p[1] - a[1]];
  return Math.abs(v[0] * w[1] - v[1] * w[0]) / Math.hypot(v[0], v[1]);
})();

/**
 * Why an L-bracket, plate or star `w` × `d` mm is too small for the modeller (clumsy-user hunt 2026-11-04: it failed in
 * the kernel's words and was kept as a broken part), or null. Each piece of its outline (profiles.ts) must be at least
 * MIN_TYPED long, wide or apart: an L-bracket's arms are 0.3·m thick (m = the smaller side); a plate's holes 0.15·m in
 * radius and w/4 − 0.15·m from its ends; a star's nearest sides STAR_GAP·m apart. The size suggested is the next one up
 * that builds.
 */
export function presetTooSmall(kind: PartKind, w: number, d: number): string | null {
  const m = Math.min(w, d);
  const words = (shape: string, what: string, least: string) =>
    `${shape} this small has ${what} ${MIN_TYPED} mm, the smallest piece the modeller keeps: make its width and depth at least ${least} mm.`;
  if (kind === "l-bracket" && 0.3 * m < MIN_TYPED) return words("An L-bracket", "arms thinner than", "0.0034");
  if (kind === "plate" && (0.15 * m < MIN_TYPED || w / 4 - 0.15 * m < MIN_TYPED)) return words("A plate", "holes, or gaps beside them, under", "0.01");
  if (kind === "star" && STAR_GAP * m < MIN_TYPED) return words("A star", "points closer together than", "0.0046");
  return null;
}

// The ids are read by the e2e test (#width, #stats[data-stale], #action-note…).
export const DEFAULT_SIZES: Record<SizeKey, string> = { width: "40", depth: "30", height: "20" };
/** The panel's words for a design with no body (24f4). */
export const NO_BODY_FEATURE = "No body: nothing in the timeline builds";
export const NO_PART = "No body to change: choosing a shape or typing a size adds a new body at the marker.";
/** The Shape choice's words for a part that is no preset (U0d: the toolbar's shape buttons moved here; Insert ▾ adds a new body). */
export const EXTRUDED_SKETCH = "Extruded sketch";
export const SHAPE_TITLE = "The part's shape: choosing another changes the part in place when it is a preset, else adds a new body at the marker. Insert ▾ adds a new body.";
const NONE = "—";

/**
 * What the panel says once a refused size (`why`, typed as `typed`) has
 * given way to the one the design kept: it went back without a word
 * (beginner play-test 2026-10-28). A negative extrude distance names Flip,
 * the way to go the other way.
 */
export function revertedNote(why: string, typed: string, kept: string, extrude: boolean): string {
  const flip = extrude && Number(typed) < 0 ? " To extrude the other way, tick Flip in Edit feature." : "";
  return `${why} It is back to ${kept} mm.${flip}`;
}

/** Under a star's sizes: they are its circle's, which its five points don't fill (profiles.ts: 5 points on radius r span r + r·cos 36° by 2r·sin 72°, 45.23 × 47.55 at 50). */
export const STAR_NOTE = "A star's points sit on a circle as wide as the smaller of these two, so it measures a little less: at 50, 45.23 × 47.55.";

const HTML = `
  <h2 class="selection-quiet">Selection</h2>
  <p id="selection-empty" class="selection-quiet">Nothing selected: click a face or an edge (double-click or double-tap for its whole body), or a body in the browser.<span id="selection-about"></span></p>
  <ul id="selection-list" class="selection-list"></ul>
  <p id="selection-note" class="bad" role="alert" hidden></p>
  <div id="selection-actions" class="verbs" role="group" aria-label="Actions for the selection" hidden></div>
  <p id="action-note" role="status"></p>
  <h2>Parameters</h2>
  <p id="no-part" hidden>${NO_PART}</p>
  <label id="shape-row" title="${SHAPE_TITLE}">Shape <select id="shape" class="dark-select"><option value="" disabled hidden>—</option><option value="sketch-extrude" disabled hidden>${EXTRUDED_SKETCH}</option>${SHAPES.map((k) => `<option value="${k}">${SHAPE_LABELS[k]}</option>`).join("")}</select></label>
  ${SIZE_KEYS.map((k) => `<label id="${k}-row"><span id="${k}-label"></span> <input id="${k}" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" data-undo="app" value="${DEFAULT_SIZES[k]}" /> <span class="unit-name">mm</span></label>`).join("\n  ")}
  <p id="star-note" hidden>${STAR_NOTE}</p>
  <h2>Feature</h2>
  <dl id="feature-info">
    <dt>Feature</dt><dd id="intent">…</dd>
    <dt>Made from</dt><dd id="provenance">…</dd>
  </dl>
  <p id="feature-failure" class="bad" role="status" hidden></p>
  <h2 id="body-heading">Body</h2>
  <dl id="stats">
    <dt>Volume</dt><dd id="volume">…</dd>
    <dt>Area</dt><dd id="area">…</dd>
    <dt id="body-colour-term" hidden>Colour</dt><dd id="body-colour" hidden></dd>
    <dt><label for="mass-material">Material</label></dt><dd><select id="mass-material" class="dark-select body-mass"></select></dd>
    <dt title="${SOLID_NOTE}">Mass</dt><dd id="mass" title="${SOLID_NOTE}">…</dd>
    <dt>Topology</dt><dd id="topology">…</dd>
    <dt>Validation</dt><dd id="status">…</dd>
  </dl>
  <p id="body-problems" class="bad" role="alert" hidden></p>
  <p id="stale-note" role="status" hidden>Out of date: these numbers are for the last part that built.</p>
  <p id="error" role="alert"></p>
  <p id="kept-warning" class="kept kept-warning" role="status" hidden></p>
  <button id="kept-gap" class="sketch-look-at" type="button" title="${GAP_TITLE}" hidden></button>
  <section id="downstream" hidden>
    <h2>Downstream</h2>
    <div id="downstream-chips" role="group" aria-label="What other workspaces make from this design"></div>
  </section>`;

/** The event the properties slot gets when new words the user must see are put in it (properties-fold.ts opens a folded panel for it). */
export const WORDS_EVENT = "properties-words";

/** A verb as a button shows it: the action's id, label and one-line title. */
export interface Verb {
  id: string;
  label: string;
  title: string;
}

/**
 * A size box. The document holds millimetres, so `value` is always millimetres as text, whichever unit the box shows
 * (U2c2): reading converts what is typed, writing converts what is put in. Nothing else in the Design workspace knows
 * the box may show inches. In millimetres it is the input's own text, untouched.
 */
export interface SizeBox {
  /** The text box itself (a decimal keypad), in the unit it shows (the e2e tests and the page see this). */
  readonly el: HTMLInputElement;
  /** Millimetres as text; text that is no size (empty, "e", "2.5 cx") is returned as the input has it, for the refusal to name ("?" when Number would read it). */
  value: string;
  addEventListener(type: "input" | "change" | "blur", listener: () => void): void;
  /** The unit changed (Settings): show the same length in the new unit. */
  reshow(): void;
}

/** Each document's followers of the unit (followUnit), each held weakly; one listener a document calls them. */
const followers = new WeakMap<Document, Set<WeakRef<() => boolean>>>();

/**
 * Calls `onUnit` on each `unitchange` of `doc` while it returns true. The page has one listener a document, made
 * here, apart from any panel, so its scope holds none of the panel's elements: it holds each `onUnit` only weakly, so
 * a closed view is not kept alive by it. A follower goes when it returns false, and one whose `onUnit` was collected
 * goes when the next follower comes, so following never adds to the page's listeners: a listener each, left until
 * the unit next changed, grew by about 13 a soak cycle (#197).
 */
export function followUnit(doc: Document, onUnit: () => boolean): void {
  let all = followers.get(doc);
  if (all === undefined) {
    const mine = new Set<WeakRef<() => boolean>>();
    all = mine;
    followers.set(doc, mine);
    doc.addEventListener(UNIT_EVENT, () => {
      for (const f of [...mine]) if (f.deref()?.() !== true) mine.delete(f);
    });
  }
  for (const f of all) if (f.deref() === undefined) all.delete(f);
  all.add(new WeakRef(onUnit));
}

/**
 * A size box over `el`, showing the unit `unitNow()` gives, now and after each `reshow`. It is a text box with a decimal
 * keypad (issue #518): a number box let the browser throw away a typed unit or comma ("1,5" built 15 mm), so the box reads
 * the text itself (`readSizeText`): a unit after the number ("2.5 cm", "1in", "25.4mm" in an inch box), a decimal comma.
 * Text that is no size comes back as typed for the refusal to name, or as "?" when JavaScript's Number would still read it
 * as one ("0x10", "Infinity"), so no caller can take it.
 */
export function sizeBox(el: HTMLInputElement, unitNow: () => Unit): SizeBox {
  if (el.type !== "text") el.type = "text";
  el.inputMode = "decimal";
  el.removeAttribute("step");
  let unit: Unit = unitNow(); // the unit the text in the box is in
  /** The millimetres last put in, while the box still has the text that was put there: read back exactly, not through a division. */
  let put: { text: string; mm: string } | null = null;
  const read = (): string => {
    if (put !== null && el.value === put.text) return put.mm;
    const text = el.value;
    if (text.trim() === "") return text;
    const r = readSizeText(text, unit);
    if ("mm" in r) return String(r.mm);
    return Number.isNaN(Number(text)) ? text : "?";
  };
  const write = (mm: string) => {
    unit = unitNow();
    const n = Number(mm);
    if (unit === "mm" || mm.trim() === "" || !Number.isFinite(n)) {
      el.value = mm;
      put = null;
      return;
    }
    el.value = boxShown(n, unit);
    put = { text: el.value, mm };
  };
  return {
    el,
    get value() {
      return read();
    },
    set value(mm: string) {
      write(mm);
    },
    addEventListener: (type, listener) => el.addEventListener(type, listener),
    reshow() {
      // Text that is no size stays as typed, for the person to mend.
      if ("why" in readSizeText(el.value, unit) && !(put !== null && el.value === put.text)) return void (unit = unitNow());
      write(read());
    },
  };
}

export interface PropertiesPanel {
  /** Shows the unit now chosen (false once the panel was replaced). Held here because the page holds its listener for it only weakly. */
  onUnit: () => boolean;
  /** The size boxes, in SIZE_KEYS order. */
  inputs: SizeBox[];
  /** The Shape choice (U0d), standing for the part's shape as the toolbar's shape buttons did. */
  shapeChoice: HTMLSelectElement;
  /** Labels and shows the size inputs for this shape; the Shape choice shows the part's shape (`pressed`), or "—" for a design with no body. */
  setShape(shape: PartKind, pressed: PartKind | null): void;
  /** The part's feature, or null for a design with no body (24f4). */
  showFeature(feature: Feature | null): void;
  /** Why the feature shown failed, in the rebuild's words (#505; "" hides it). Visible text, as a phone has no tooltips. */
  showFeatureFailure(why: string): void;
  /** What is selected: one row per item, or the empty note. */
  showSelection(rows: readonly SelectionRow[]): void;
  /** Says what the last rebuild took out of the selection ("" hides the note). */
  showSelectionNote(text: string): void;
  /** A built body's name ("Body 3", the heading), numbers and validation, with its problems listed under them. */
  showBody(view: BodyView, name: string): void;
  /** No body to describe (24f4): the numbers blank and the Parameters' note on how to add one. */
  showNoBody(): void;
  /** Why the last rebuild failed, or "" once one builds; `box`: a size refused, said just under that size's box and not at the panel's foot, out of sight (beginner runs, 22 Dec 2026). */
  showError(message: string, box?: SizeKey): void;
  /** An extrude built from its kept shape (step 24d2): what happened and why, or "" for none; `gap` the button that goes to the gap it is about. */
  showWarning(message: string, gap?: { label: string; go: () => void } | null): void;
  /** Whether any step of the design failed in the last rebuild: the folded panel's button wears its mark (bug-reports #52). */
  showFailedItems(any: boolean): void;
  /** Dims the body's numbers while stale; says so in words when the rebuild failed. */
  markStale(stale: boolean, failed: boolean): void;
  /** The verbs the action registry offers for the selection, as buttons (none hides the row). */
  showActions(verbs: readonly Verb[], onRun: (id: string) => void): void;
  /**
   * What the last action said: a warning or an error, or "" for nothing. A `passing` note (a refusal, such as an export
   * asked while a tool was open) goes away after 20 s and at `clearPassingNote`; any other stays until replaced. A `mild` warning is amber, not red.
   */
  showActionNote(text: string, bad: boolean, passing?: boolean, mild?: boolean): void;
  /** Takes the passing note away, if that is what shows (a tool closed, or the selection changed). */
  clearPassingNote(): void;
  /** What other workspaces make from the design, one chip each; a click opens the chip's workspace. None hides the whole section. */
  showDownstream(chips: readonly ChipInfo[], onOpen: (target: string) => void): void;
}

const PASSING_NOTE_SECONDS = 20;

/** Fills the properties slot and returns the handle that updates it. */
export function propertiesPanel(slot: HTMLElement): PropertiesPanel {
  let passingText: string | null = null; // the passing note showing now (a refusal), if one is
  let passingTimer: ReturnType<typeof setTimeout> | null = null;
  const clearPassing = () => {
    if (passingTimer !== null) clearTimeout(passingTimer);
    passingTimer = null;
    const note = slot.querySelector<HTMLElement>("#action-note");
    if (passingText !== null && note && note.textContent === passingText) {
      note.textContent = "";
      note.className = "";
    }
    passingText = null;
  };
  slot.innerHTML = HTML;
  const $ = <T extends HTMLElement>(id: string) => slot.querySelector<T>(`#${id}`)!;
  /** New words the user must see (an action's note, a rebuild's error): a folded panel opens for them (U0b, `WORDS_EVENT`). */
  const said = () => {
    // The slot's own page's Event (a test's DOM has its own).
    const PageEvent = slot.ownerDocument.defaultView?.Event ?? Event;
    slot.dispatchEvent(new PageEvent(WORDS_EVENT));
  };
  /** The slot says when it holds a failed rebuild's words or a warning, so its folded button can show it (U0b, properties-fold.css). */
  let anyFailed = false;
  const markProblem = () => {
    if (anyFailed || $("error").textContent !== "" || !$("kept-warning").hidden) slot.dataset.problem = "";
    else delete slot.dataset.problem;
  };
  const doc = slot.ownerDocument;
  const boxes = SIZE_KEYS.map((k) => sizeBox($<HTMLInputElement>(k), () => currentUnit(doc)));
  /** The body numbers last shown, drawn again when the unit changes. */
  let shownBody: BodyView | null = null;
  /** The part's feature last shown, its summary said again when the unit changes. */
  let shownFeature: Feature | null = null;
  const drawIntent = () => {
    $("intent").textContent = shownFeature === null ? NO_BODY_FEATURE : summaryInUnit(shownFeature.intent.summary, currentUnit(doc));
  };
  const drawBody = () => {
    if (shownBody === null) return;
    const unit = currentUnit(doc);
    $("volume").textContent = `${fmt(volumeIn(shownBody.volume, unit))} ${unit}³`;
    $("area").textContent = `${fmt(areaIn(shownBody.area, unit))} ${unit}²`;
    $("mass").textContent = massShown(shownBody.volume, material, unit);
  };
  // The mass's material (step 66a): a view setting kept in this browser, never the design's, so no undo step.
  /** The page's own storage (a test's DOM has its own); none when even reaching it throws. */
  const storage = (() => {
    try {
      return doc.defaultView?.localStorage ?? null;
    } catch {
      return null;
    }
  })();
  let material = readMassMaterial(storage);
  const materialChoice = $<HTMLSelectElement>("mass-material");
  for (const m of massMaterials()) {
    const o = doc.createElement("option");
    o.value = m.id;
    o.textContent = m.name;
    materialChoice.append(o);
  }
  const showMaterial = () => {
    materialChoice.value = material.id;
    materialChoice.title = `What the mass is worked out for. ${densityWords(material)}`;
  };
  showMaterial();
  materialChoice.addEventListener("change", () => {
    material = massMaterials().find((m) => m.id === materialChoice.value) ?? material;
    writeMassMaterial(material.id, storage);
    showMaterial();
    drawBody();
  });
  /** Shows the unit now chosen; false once this panel was filled again (Design mounted anew), and it is no longer wanted. */
  const onUnit = (): boolean => {
    if (slot.querySelector("#width") !== boxes[0].el) return false;
    for (const b of boxes) b.reshow();
    for (const name of slot.querySelectorAll(".unit-name")) name.textContent = currentUnit(doc);
    drawBody();
    drawIntent();
    return true;
  };
  followUnit(doc, onUnit);
  for (const name of slot.querySelectorAll(".unit-name")) name.textContent = currentUnit(doc);
  return {
    onUnit, // kept by the panel, which the page's listener holds only weakly
    inputs: boxes,
    shapeChoice: $<HTMLSelectElement>("shape"),
    setShape(shape, pressed) {
      const choice = $<HTMLSelectElement>("shape");
      choice.value = pressed ?? "";
      // The two words that are no choice show only while they are the part's.
      for (const o of choice.options) if (o.disabled) o.hidden = o.value !== choice.value;
      for (const row of parameterRows(shape)) {
        $(`${row.key}-label`).textContent = row.label;
        $(`${row.key}-row`).hidden = !row.shown;
      }
      $("star-note").hidden = shape !== "star";
    },
    showFeature(feature) {
      shownFeature = feature;
      drawIntent();
      $("provenance").textContent = feature === null ? NONE : describeProvenance(feature.provenance);
      // An extrude whose length is found (Through all, up to a face) has no distance to type here: Edit feature lets it go first.
      if (feature !== null && isSketchExtrude(feature)) $("height-row").hidden = endIsFound(feature.intent.parameters);
      $("no-part").hidden = feature !== null;
      // With nothing selected the rest of the panel is about the last body made: said, or its sizes read as nobody's (Ben 2026-12-22).
      $("selection-about").textContent = feature === null ? "" : ` The sizes and numbers below are for ${feature.provenance.self.label}.`;
    },
    showFeatureFailure(why) {
      $("feature-failure").textContent = why === "" ? "" : `Couldn't be made: ${why}`;
      $("feature-failure").hidden = why === "";
    },
    showFailedItems(any) {
      anyFailed = any;
      markProblem();
    },
    showSelection(rows) {
      const document = slot.ownerDocument;
      $("selection-empty").hidden = rows.length > 0;
      $("selection-list").replaceChildren(
        ...rows.map((r) => {
          const li = document.createElement("li");
          li.dataset.id = r.id; // read by the e2e test
          const id = document.createElement("code");
          id.textContent = r.id;
          id.title = NAME_NOTE;
          li.append(`${r.name} · ${r.type} `, id);
          return li;
        }),
      );
    },
    showSelectionNote(text) {
      const note = $("selection-note");
      note.textContent = text;
      note.hidden = text === "";
    },
    showBody(view, name) {
      $("body-heading").textContent = name;
      shownBody = view;
      drawBody();
      $("topology").textContent = `${view.vertices} V · ${view.edges} E · ${view.faces} F`;
      const status = $("status");
      status.textContent = view.errors.length === 0 ? "valid" : `${view.errors.length} problem(s)`;
      status.className = view.errors.length === 0 ? "ok" : "bad";
      $("body-problems").textContent = view.errors.join("\n");
      $("body-problems").hidden = view.errors.length === 0;
    },
    showNoBody() {
      shownBody = null;
      $("body-heading").textContent = "Body";
      for (const id of ["volume", "area", "mass", "topology", "status"]) $(id).textContent = NONE;
      $("status").className = "";
      $("body-problems").textContent = "";
      $("body-problems").hidden = true;
    },
    showError(message, box) {
      const line = $("error");
      const was = line.textContent;
      // One line, moved: under the box it is about, else back at the foot of the body's numbers.
      const above = $(message !== "" && box !== undefined ? `${box}-row` : "stale-note");
      if (above.nextElementSibling !== line) above.after(line);
      for (const [i, k] of SIZE_KEYS.entries()) {
        if (message !== "" && k === box) boxes[i].el.setAttribute("aria-describedby", "error");
        else boxes[i].el.removeAttribute("aria-describedby");
      }
      line.textContent = message;
      markProblem();
      if (message !== "" && message !== was) {
        said();
        // On a phone the box may be the last thing its sheet shows: the words under it come into view too.
        if (box !== undefined) line.scrollIntoView?.({ block: "nearest" });
      }
    },
    showWarning(message, gap = null) {
      $("kept-warning").textContent = message;
      $("kept-warning").hidden = message === "";
      const go = $("kept-gap");
      go.hidden = gap === null;
      go.textContent = gap?.label ?? "";
      go.onclick = gap?.go ?? null;
      markProblem();
    },
    markStale(stale, failed) {
      $("stats").classList.toggle("stale", stale);
      $("stats").dataset.stale = String(stale);
      $("stale-note").hidden = !(stale && failed);
    },
    showActions(verbs, onRun) {
      const row = $("selection-actions");
      row.hidden = verbs.length === 0;
      row.replaceChildren(
        ...verbs.map((v) => {
          const b = slot.ownerDocument.createElement("button");
          b.type = "button";
          b.textContent = v.label;
          b.title = v.title;
          b.dataset.action = v.id; // read by the e2e test
          b.addEventListener("click", () => onRun(v.id));
          return b;
        }),
      );
    },
    showActionNote(text, bad, passing = false, mild = false) {
      const note = $("action-note");
      if (passingTimer !== null) clearTimeout(passingTimer);
      passingTimer = null;
      passingText = null;
      note.textContent = text;
      note.className = !bad ? "" : mild ? "action-note-mild" : "bad";
      if (text !== "") said();
      if (passing && text !== "") {
        passingText = text;
        passingTimer = setTimeout(clearPassing, PASSING_NOTE_SECONDS * 1000);
      }
    },
    clearPassingNote: () => clearPassing(),
    showDownstream(chips, onOpen) {
      $("downstream").hidden = chips.length === 0;
      const box = $("downstream-chips");
      box.innerHTML = chips.map(downstreamChip).join(""); // the chip escapes what it is given
      for (const b of box.querySelectorAll<HTMLElement>(".downstream-chip")) b.addEventListener("click", () => onOpen(b.dataset.target!));
    },
  };
}
