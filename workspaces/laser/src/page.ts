// The Laser page (steps L1a, L1a2 and L1b, behind `?laser`, flag.ts): Design's flat
// shapes (its sketches and ready-made profiles) laid out on the laser's bed,
// shown flat from above (flat-view.ts: laser cutting is 2D, so the view only
// slides and zooms), and saved as SVG or DXF at true size.
//
// The shapes are read through the representation registry (Design's
// "design:outlines" lister and its outline producer), never from Design's
// own code, and never copied into the project: every time the page shows
// it reads them again, so a sketch changed in Design is changed here. The
// project keeps only Laser's own choices (`LaserData`: the bed, the gap,
// the parts turned off, where parts were put by hand).
//
// The panel is about one thing: the part picked (its name for a title, what
// the laser does to it, its place), or, with none picked, the bed. What to
// check before cutting, the file's type and Save stay in sight at its bottom.
//
// Parts start in rows. Once the person moves or turns one (a drag on the
// bed, the arrows, the Turn button, or numbers typed under its name), every
// part on the bed keeps the place it has (`LaserData.placed`, by the part's
// id in Design), so nothing else shifts; parts drawn later find room in rows
// round them, and "Tidy up all parts" forgets every place. A part may be put
// anywhere, so one reaching past the bed's edge is said so in words and
// marked on the bed, never moved back silently. So are two parts that
// overlap: for each pair whose boxes overlap the kernel is asked whether the
// shapes themselves do (overlap.ts), and the answer is said in words and
// marked on both parts. Styles: src/styles/laser-page.css.

import { commaWords, NewerFormatError, readDecimalText, workLanded, type GeometryReference, type ListedObject, type MountedWorkspace, type Outline, type RepresentationRegistry, type WorkspaceContext } from "@fission/core";
import { announcer, saveFile, signKey, type SaveKind } from "@fission/ui";
import { planeSeenAs } from "@fission/viewport";
import { sheetDxf } from "./dxf.ts";
import { FILE_SAYS, keepFileType, rememberedFileType, type FileType } from "./file-type.ts";
import { createFlatView, type FlatScene } from "./flat-view.ts";
import { OP_LOOK, opOf, overlapMatters, readOps, withOp, type LaserOp } from "./ops.ts";
import { BOX_MARGIN, partsRelation, type PartsRelation } from "./overlap.ts";
import { cleanMm, flippedOnTheSpot, layOutPlaced, mirrorOutline, normalAngle, offBedWords, overlapCandidates, placementRefusal, readPlacements, turnedOnTheSpot, type LaidLayout, type LaidPart, type Placement } from "./place.ts";
import { bedRefusal, DEFAULT_BED, DEFAULT_GAP, DEFAULT_THICKNESS, listMm, mmWords, thicknessRefusal, NO_ROOM, outlineBox, outlinePath, sheetSvg, type Bed, type Layout, type SheetPart } from "./sheet.ts";

/** Design's lister for flat shapes (Design's representations.ts DESIGN_OUTLINES). */
export const OUTLINES_LISTER = "design:outlines";

export const SVG_KIND: SaveKind = { description: "SVG drawing for a laser cutter", mime: "image/svg+xml", extension: ".svg" };
export const DXF_KIND: SaveKind = { description: "DXF drawing for a laser cutter", mime: "application/dxf", extension: ".dxf" };

/** What the project keeps for Laser: its own choices only, never Design's shapes. */
export interface LaserData {
  version: 4;
  bed: Bed;
  gap: number;
  /** The sheet's thickness, mm: kept for what engraving focuses on and joints are sized by later; nothing reads it yet, so the page has no box for it. */
  thickness: number;
  /** The parts turned off, by their id in Design. */
  off: string[];
  /** Where parts were put by hand (place.ts), by their id in Design; a part not here is laid out in rows. */
  placed: Record<string, Placement>;
  /** What the beam does to each part (ops.ts), by its id in Design; a part not here is cut. */
  ops: Record<string, LaserOp>;
}

/**
 * The version of Laser's data this build writes. 1: bed, gap, thickness, off. 2: `placed` (parts placed by hand, L1b1).
 * 3: `ops` (cut, score or engrave per part, L1c). 4: a placement may hold `flip` (mirrored left to right, L1b4).
 * A change to what the data holds takes the next number and a step in `readLaserProjectData`, so a build from before
 * it refuses the data instead of storing it again without the new part.
 */
export const LASER_DATA_VERSION = 4;

export const defaultLaserData = (): LaserData => ({ version: LASER_DATA_VERSION, bed: { ...DEFAULT_BED }, gap: DEFAULT_GAP, thickness: DEFAULT_THICKNESS, off: [], placed: {}, ops: {} });

/**
 * Laser's part of a project as it is opened (the plugin's `readData`, asked by core's `projectFromJson`): brought up to
 * the version this build writes, one step at a time, with everything else it holds kept. Data from a later Laser is
 * refused as newer (core's `NewerFormatError`: the project is then kept for a build that reads it, never stored again
 * with the unknown parts dropped); data that is not Laser's is refused in words.
 */
export function readLaserProjectData(data: unknown): unknown {
  if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error("Laser data must be an object");
  let d = data as Record<string, unknown>;
  const v = d.version;
  if (typeof v !== "number") throw new Error("Laser data has no version");
  if (!Number.isInteger(v) || v < 1) throw new Error(`Laser data version ${v} is not one this SpindleLabs reads`);
  if (v > LASER_DATA_VERSION) throw new NewerFormatError(`it was saved by a newer SpindleLabs (Laser data version ${v}; this one reads up to ${LASER_DATA_VERSION})`);
  // 1 → 2: parts placed by hand arrive (L1b1). Version 1 had none.
  if (d.version === 1) d = { ...d, version: 2, placed: {} };
  // 2 → 3: layers arrive (L1c). Every part of version 2 was cut, which is what no entry says.
  if (d.version === 2) d = { ...d, version: 3, ops: {} };
  // 3 → 4: a part may be flipped (L1b4). Version 3 flipped none, which is what no `flip` says; the number goes up so a
  // build from before refuses data with a flip instead of storing it again without it.
  if (d.version === 3) d = { ...d, version: 4 };
  return d;
}

/** The project's Laser data as the page uses it, read defensively: anything missing or not usable falls back to the default, never throws. */
export function readLaserData(data: unknown): LaserData {
  const out = defaultLaserData();
  if (typeof data !== "object" || data === null) return out;
  const d = data as Record<string, unknown>;
  const bed = d.bed as Record<string, unknown> | undefined;
  const width = typeof bed?.width === "number" ? bed.width : out.bed.width;
  const height = typeof bed?.height === "number" ? bed.height : out.bed.height;
  const gap = typeof d.gap === "number" ? d.gap : out.gap;
  if (bedRefusal({ width, height }, gap) === null) {
    out.bed = { width, height };
    out.gap = gap;
  }
  if (typeof d.thickness === "number" && thicknessRefusal(d.thickness) === null) out.thickness = d.thickness;
  if (Array.isArray(d.off)) out.off = d.off.filter((x): x is string => typeof x === "string");
  out.placed = readPlacements(d.placed);
  out.ops = readOps(d.ops);
  return out;
}

/** A shape Design offers: its outline when it has one, else why not, in words. */
/** A part Design offers: its outline, or why it can't be cut; `selectAs` is what the one selection holds when it is picked (L1b3). */
export type OfferedPart = ({ id: string; label: string; outline: Outline } | { id: string; label: string; refused: string }) & { selectAs?: GeometryReference };

/** Reads every flat shape Design lists, as exact outlines, through the registry; one that can't be read says why. */
export async function readParts(registry: RepresentationRegistry, objects: readonly ListedObject[]): Promise<OfferedPart[]> {
  const out: OfferedPart[] = [];
  for (const o of objects) {
    try {
      const { representation } = await registry.deliver(o, ["outline"]);
      if (representation.kind !== "outline") throw new Error(`it came as ${representation.kind}, not an outline`);
      // A sketch seen from behind its plane (a bottom, back or left face: `side` −1) was drawn looking at the face from
      // outside, where its own x and y run mirrored; it is laid out as it was seen, by the rule Design's Look At uses
      // (viewport `planeSeenAs`), so the part on the bed and in the files is what was drawn, never its mirror (L1b4).
      const outline = representation.side === -1 ? mirrorOutline(representation.outline, planeSeenAs(representation.plane, -1)) : representation.outline;
      outlineBox(outline); // a malformed outline is refused here, in words
      out.push({ id: o.id, label: o.label, outline, ...(o.selectAs && { selectAs: o.selectAs }) });
    } catch (e) {
      out.push({ id: o.id, label: o.label, refused: e instanceof Error ? e.message : String(e), ...(o.selectAs && { selectAs: o.selectAs }) });
    }
  }
  return out;
}

/** The parts to lay out: those with an outline and not turned off. */
export const partsOn = (offered: readonly OfferedPart[], off: readonly string[]): SheetPart[] =>
  offered.flatMap((p) => ("outline" in p && !off.includes(p.id) ? [{ id: p.id, label: p.label, outline: p.outline }] : []));

/** How two parts on the bed lie, as the page keeps it: their places in `layout.placed`, and the kernel's answer (overlap.ts). */
export interface PairRelation {
  a: number;
  b: number;
  relation: PartsRelation;
}

/**
 * What a pair's answer means for the person, or null when there is nothing to say (the parts lie apart). `mark` is set
 * when both parts are marked on the bed: they overlap, or they are too close to tell a touch from an overlap. Parts
 * that only touch are said, not marked: their cuts would meet (at a point, along a line or all but), which is the person's to judge.
 */
export function pairWords(aLabel: string, bLabel: string, r: PartsRelation): { words: string; mark: boolean } | null {
  if (r.relation === "apart") return null;
  if (r.relation === "overlap") return { words: `${aLabel} and ${bLabel} overlap.`, mark: true };
  if (r.relation === "touch") return { words: `${aLabel} and ${bLabel} touch: their cuts would meet.`, mark: false };
  if (r.meet) return { words: `${aLabel} and ${bLabel} touch or overlap: they are too close to tell which.`, mark: true };
  return { words: `Couldn't check whether ${aLabel} and ${bLabel} overlap: ${r.why ?? "no answer came back"}.`, mark: false };
}

/**
 * The number typed in a box (NaN when it is empty), or in words why it can't be read. Text boxes read by core's
 * `readDecimalText`, as Design's and TestLab's are: a browser's own number box dropped a decimal comma, so 50,5 became
 * 505 and was stored (bug-reports #53).
 */
export function readBox(text: string): number | string {
  if (text.trim() === "") return Number.NaN;
  const read = readDecimalText(text);
  if (!("why" in read)) return read.value;
  return read.why === "comma" ? commaWords(text) : `"${text.trim()}" isn't a number: type the number alone (a decimal point or one decimal comma is fine).`;
}

/** A place or an angle as its box shows it: to 12 significant digits, so the last bit of a sum is not read as a size (33.3, not 33.30000000000001). */
export const boxNumber = (v: number): string => String(Number(v.toPrecision(12)));

/** The words over Save: how many parts are on the bed, and each one left off with why. What to check before cutting is said beside them (bedWarnings). */
export function layoutWords(layout: Layout, offered: number): string {
  if (offered === 0) return "Nothing to cut yet: draw a closed sketch in DesignLab and it appears here.";
  const n = layout.placed.length;
  const on = n === 0 ? "No parts on the bed." : `${n} ${n === 1 ? "part" : "parts"} on the bed.`;
  return [on, ...leftWords(layout.left)].join(" ");
}

/** Something to check before cutting, in words, and the parts it is about, by id (Show picks the first of them that isn't picked). */
export interface BedWarning {
  words: string;
  parts: string[];
}

/** Everything to check before cutting: each part reaching past the bed's edge, then each pair that overlaps, touches or couldn't be checked. */
export function bedWarnings(layout: Layout, bed: Bed, pairs: readonly PairRelation[] = []): BedWarning[] {
  const off = layout.placed.flatMap((p): BedWarning[] => {
    const words = offBedWords(p, bed);
    return words === null ? [] : [{ words, parts: [p.id] }];
  });
  const meet = pairs.flatMap((pair): BedWarning[] => {
    const [a, b] = [layout.placed[pair.a], layout.placed[pair.b]];
    const said = a && b ? pairWords(a.label, b.label, pair.relation) : null;
    return said === null ? [] : [{ words: said.words, parts: [a.id, b.id] }];
  });
  return [...off, ...meet];
}

/** Up to this many parts left off, each gets its own sentence with why; more are grouped by why (leftWords). */
export const LEFT_EACH = 3;
/** Grouped, each group names this many parts and counts the rest ("and 12 more"); the parts list beside the bed shows every part. */
export const LEFT_NAMED = 6;

/**
 * The parts left off the bed, in words. A few: one sentence each, with why. More (a big design on a small bed): one
 * count, then the parts too big for the bed by name, the parts with no room left by name (the first LEFT_NAMED of each), and any other left off with
 * its own why (website bug hunt 2026-12-11: the robot arm on a 400 mm bed gave a wall of 44 sentences, each repeating
 * the bed's size, that filled the panel).
 */
export function leftWords(left: Layout["left"]): string[] {
  if (left.length <= LEFT_EACH) return left.map((l) => `${l.label} is left off: ${l.why}.`);
  const big = left.filter((l) => /^it is .* bigger than the bed/.test(l.why));
  const full = left.filter((l) => l.why === NO_ROOM);
  const other = left.filter((l) => !big.includes(l) && !full.includes(l));
  const names = (ls: Layout["left"]) => ls.slice(0, LEFT_NAMED).map((l) => l.label).join(", ") + (ls.length > LEFT_NAMED ? ` and ${ls.length - LEFT_NAMED} more` : "");
  return [
    `${left.length} parts are left off.`,
    ...(big.length ? [`Too big for the bed: ${names(big)}.`] : []),
    ...(full.length ? [`No room left on the bed (make the bed bigger, or turn off another part): ${names(full)}.`] : []),
    ...other.map((l) => `${l.label} is left off: ${l.why}.`),
  ];
}

/** On the bed while Design has no closed shape at all: what is missing, what to do, and the button that goes there. */
export const NOTHING_YET = { title: "Nothing to cut yet", says: "Draw a closed shape in a DesignLab sketch and it appears here", go: "Go to DesignLab" };

/** Words for the middle of a bed with no part on it though Design offers some, a line each (`usable`: how many of them can be cut); none when a part is on it, or when nothing is offered (NOTHING_YET says that). */
export function emptyBedNote(layout: Layout, offered: number, usable = offered): string[] {
  if (layout.placed.length > 0 || offered === 0) return [];
  if (usable === 0) return ["No parts on the bed", "The parts list says why"];
  return layout.left.length > 0 ? ["No parts on the bed", "None of them fits"] : ["No parts on the bed", "Tick one in the parts list"];
}

/**
 * What the flat view draws: the bed, and each placed part by the path data
 * the saved SVG file gets (sheet.ts `outlinePath`, core's writer), so the
 * screen and the file can't differ, and no arc is worked out here.
 */
export function flatScene(layout: Layout, bed: Bed, offered: number, picked: string | null = null, pairs: readonly PairRelation[] = [], ops: Readonly<Record<string, LaserOp>> = {}, usable = offered): FlatScene {
  return {
    bed,
    parts: layout.placed.map((p, i) => {
      const off = offBedWords(p, bed);
      // The warnings without the part's own name ("off the bed: 5 mm past the right side", "overlaps Sketch 2"): they are said on the part itself.
      const warns = off ? [off.slice(p.label.length + 4, -1)] : [];
      for (const pair of pairs) {
        if (pair.a !== i && pair.b !== i) continue;
        const other = layout.placed[pair.a === i ? pair.b : pair.a];
        if (other && pairWords(p.label, other.label, pair.relation)?.mark) warns.push(pair.relation.relation === "overlap" ? `overlaps ${other.label}` : `touches or overlaps ${other.label}`);
      }
      return { id: p.id, label: p.label, op: opOf(ops, p.id), d: outlinePath(p.outline).d, box: { minX: p.x, minY: p.y, maxX: p.x + p.width, maxY: p.y + p.height }, ...(warns.length > 0 && { warn: warns.join("; ") }) };
    }),
    note: emptyBedNote(layout, offered, usable),
    ...(offered === 0 && { start: NOTHING_YET }),
    picked,
  };
}

/** Hands a file to the person (the browser's save box); a test passes its own. */
export type SaveText = (text: string, name: string, kind: SaveKind) => Promise<string | false>;

const browserSave =
  (doc: Document): SaveText =>
  async (text, name, kind) => {
    const r = await saveFile(doc, { suggestedName: name, kind, bytes: text });
    if (r.status === "failed") throw new Error(r.message);
    return r.status === "saved" ? r.name : false;
  };

/** Asks how two parts lie (overlap.ts `partsRelation`, the kernel's answer); a test passes its own. */
export type Relate = (a: Outline, b: Outline) => Promise<PartsRelation>;

/** The most answers about pairs of parts kept at once (each a pair of outlines as text and a word): past it the oldest go, never one for the bed as it is now. */
const ANSWERS_KEPT = 400;

/** Past this many new warnings at once a screen reader is told the first ones and how many more there are. */
const WARNINGS_READ = 3;

/** What the laser does to a part, in a few words under its choice. */
const OP_SAYS: Readonly<Record<LaserOp, string>> = {
  cut: "Cuts right through.",
  score: "Marks a thin line.",
  engrave: "Darkens the inside.",
};

/** Said while an OK pressed in Design is still being checked by the kernel: the parts are read once it lands. */
export const WAITING_WORDS = "Waiting for the last step in DesignLab to finish…";

/** The page's mounting; `save` replaces the browser's save box and `relate` the kernel's answer about two parts (tests). */
export function mountLaserPage(ctx: WorkspaceContext, save?: SaveText, relate?: Relate): MountedWorkspace {
  const doc = ctx.toolbar.ownerDocument;
  const saveText = save ?? browserSave(doc);
  const relation: Relate = relate ?? ((a, b) => partsRelation(ctx.kernel, a, b));
  /** The kernel's answers about pairs of parts as they sit (both outlines, as text), so a redraw that moved neither asks nothing again. */
  const answers = new Map<string, PartsRelation>();
  /** The pairs of the layout drawn, by the same text. */
  const needed = new Set<string>();
  /** The pairs being asked about now, by the same text. */
  const asking = new Set<string>();
  /** The pairs of the layout drawn whose answer is known. */
  let pairs: PairRelation[] = [];
  let live = true;
  let awake = true;
  let reading = 0;
  let offered: OfferedPart[] = [];
  let layout: LaidLayout = { placed: [], left: [] };
  /**
   * The part picked on the bed, by id: the one "Part" in the properties is about. It is the one selection's (L1b3): the
   * first selected thing that is a part on the bed now, so a sketch picked in Design is picked here and back. A part its
   * owner gives no reference for is picked here alone (`loose`), while nothing is selected.
   */
  let picked: string | null = null;
  let loose: string | null = null;
  /** True while this page changes the selection itself, so its own change draws once. */
  let selecting = false;
  const pickedNow = (): string | null => {
    const items = ctx.selection.items;
    for (const r of items) {
      const p = offered.find((o) => o.selectAs?.kind === r.kind && o.selectAs.id === r.id);
      if (p && layout.placed.some((q) => q.id === p.id)) return p.id; // one Design picked that isn't on the bed is passed over
    }
    return items.length === 0 ? loose : null;
  };
  /** Makes part `id` (or nothing) the selection; draws nothing. */
  const select = (id: string | null) => {
    const ref = id === null ? undefined : offered.find((o) => o.id === id)?.selectAs;
    loose = ref || id === null ? null : id;
    selecting = true;
    try {
      if (ref) ctx.selection.set([ref]);
      else ctx.selection.clear();
    } finally {
      selecting = false;
    }
    picked = pickedNow();
  };
  // Heard for as long as the page is mounted; drawn only while on screen (waking draws what was picked meanwhile).
  const stopFollowing = ctx.selection.onChange((items) => {
    if (items.length > 0) loose = null;
    if (!selecting && awake) draw(false);
  });

  const data = () => readLaserData(ctx.project.workspaces.laser);
  const store = (next: LaserData, label: string, mergeKey?: string) => {
    // Over what the project holds, so anything there beside the fields this page knows stays in the project.
    const held = ctx.project.workspaces.laser;
    ctx.project.workspaces.laser = typeof held === "object" && held !== null && !Array.isArray(held) ? { ...held, ...next } : next;
    done = null; // what was said of the last file is about the sheet before this
    ctx.projectChanged(label, mergeKey);
  };

  // The parts, in the browser: in the page only while Design offers one, so an empty bed has no empty card beside it.
  const list = doc.createElement("section");
  list.className = "laser-page lab-panel";
  list.setAttribute("aria-label", "Parts");
  list.innerHTML = `<h2>Parts</h2>`;
  const items = doc.createElement("ul");
  items.className = "laser-page-parts lab-panel-list";
  list.append(items);

  // The part picked or the bed, and the file, in the properties.
  const box = (name: string, label: string, unit = "mm") => `<label class="lab-panel-row"><span>${label}</span><input name="${name}" type="text" inputmode="decimal" autocomplete="off"><span class="lab-panel-unit">${unit}</span></label>`;
  const panel = doc.createElement("section");
  panel.className = "laser-page lab-panel";
  panel.dataset.overView = "";
  panel.dataset.saveEnters = ""; // Save takes the number still being typed (main.ts `enterTyped`)
  panel.innerHTML = `<div class="laser-page-head"><h2 tabindex="-1">Laser bed</h2><p class="laser-page-size lab-panel-says" hidden></p></div>
<div class="laser-page-part" hidden>
<label class="lab-panel-row"><span>Laser</span><span class="laser-page-layer"><span class="laser-page-swatch" aria-hidden="true"></span><select name="op" class="laser-page-does" aria-describedby="laser-page-does-says"></select></span></label>
<p class="laser-page-does-says lab-panel-says" id="laser-page-does-says"></p>
${box("x", "X")}
${box("y", "Y")}
${box("angle", "Angle", "°")}
<p class="laser-page-part-words lab-panel-bad" hidden></p>
<div class="laser-page-turns lab-panel-buttons"><button type="button" data-turn="90">Turn left</button><button type="button" data-turn="-90">Turn right</button><button type="button" data-flip>Flip</button></div>
<button type="button" data-rows>Tidy up this part</button>
</div>
<details class="laser-page-bed fold" open><summary><span>Laser bed</span><span class="fold-says"></span></summary><div class="laser-page-bed-boxes">
${box("width", "Width")}
${box("height", "Height")}
${box("gap", "Part gap")}
<button type="button" data-arrange>Tidy up all parts</button>
</div></details>
<details class="laser-page-note fold" hidden><summary><span>How parts and files work</span></summary>
<p>Drag a part on the bed to move it. X and Y are its lower-left corner, measured from the bed's.</p>
<p>SVG suits most laser programs, DXF the CAD-style ones. Sizes in the file are exact, in mm, and arcs stay arcs.</p>
<p>The laser engraves first, then scores, then cuts, so nothing drops out before it is finished.</p>
<p>Kerf (the width the beam burns away), power and speed are set in your laser program for now.</p></details>
<div class="laser-page-save lab-panel-actions" hidden>
<div class="laser-page-check"><p class="laser-page-words" role="status"></p><ul class="laser-page-warnings" aria-label="Check before cutting"></ul></div>
<div class="laser-page-type lab-panel-row" role="radiogroup" aria-label="File type"><span>File type</span><span class="laser-page-types"><label title="${FILE_SAYS.svg.who}"><input type="radio" name="file" value="svg"><span>SVG</span></label><label title="${FILE_SAYS.dxf.who}"><input type="radio" name="file" value="dxf"><span>DXF</span></label></span></div>
<p class="laser-page-type-says lab-panel-says"><span></span> <span></span></p>
<button type="button" class="lab-panel-main" data-save="svg" disabled>Save cut file</button>
</div>`;
  ctx.properties.append(panel);
  const find = <E extends HTMLElement = HTMLElement>(selector: string) => panel.querySelector<E>(selector)!;
  const input = (name: string) => find<HTMLInputElement>(`input[name="${name}"]`);
  const title = find("h2");
  const partBox = find(".laser-page-part");
  const does = find<HTMLSelectElement>("select[name=op]");
  const partWords = find(".laser-page-part-words");
  const tidyOne = find<HTMLButtonElement>("button[data-rows]");
  const bedFold = find<HTMLDetailsElement>(".laser-page-bed");
  const arrange = find<HTMLButtonElement>("button[data-arrange]");
  const saveBox = find(".laser-page-save");
  const words = find(".laser-page-words");
  const warnings = find(".laser-page-warnings");
  const saveButton = find<HTMLButtonElement>("button[data-save]");
  /** What an empty bed has no use for: hidden until Design offers a part. */
  const forParts = [find(".laser-page-note"), find(".laser-page-type"), find(".laser-page-type-says"), saveButton];

  /** The swatch before a part's choice of layer: the key's on the bed. */
  const swatchLook = (swatch: Element, op: LaserOp) => void (swatch.className = `laser-page-swatch laser-page-swatch-${op}`);
  /** Fills a list with the three layers and shows `op`. */
  const fillOps = (choice: HTMLSelectElement, op: LaserOp) => {
    if (choice.options.length === 0)
      for (const o of ["cut", "score", "engrave"] as const) {
        const option = choice.appendChild(doc.createElement("option"));
        option.value = o;
        option.textContent = OP_LOOK[o].name;
      }
    choice.value = op;
  };

  // The file's type: remembered in this browser, never in the project (file-type.ts).
  let storage: Storage | null = null;
  try {
    storage = doc.defaultView?.localStorage ?? null;
  } catch {
    storage = null; // storage off: SVG each time
  }
  let fileType: FileType = rememberedFileType(storage);
  const showFileType = () => {
    for (const i of panel.querySelectorAll<HTMLInputElement>("input[name=file]")) i.checked = i.value === fileType;
    const [who, holds] = find(".laser-page-type-says").children;
    who.textContent = FILE_SAYS[fileType].who;
    holds.textContent = FILE_SAYS[fileType].holds;
    saveButton.dataset.save = fileType;
  };
  showFileType();
  for (const i of panel.querySelectorAll<HTMLInputElement>("input[name=file]"))
    i.addEventListener("change", () => {
      if (!i.checked) return;
      fileType = i.value === "dxf" ? "dxf" : "svg";
      keepFileType(storage, fileType);
      showFileType();
    });

  // Neither the part's own line nor the warnings are live regions: a warning is said once, when it is new, whatever is
  // drawn again (`hear`; bug-reports #52), and a number refused is said by `refusePart`.
  const say = announcer(doc);
  const refusePart = (why: string) => {
    partWords.textContent = why;
    partWords.hidden = false;
    say(why);
  };

  /** Why the bed typed can't be used, while it is still in the boxes: no file is saved for the bed before it. */
  let bedRefused: string | null = null;
  const fill = () => {
    bedRefused = null;
    const d = data();
    input("width").value = String(d.bed.width);
    input("height").value = String(d.bed.height);
    input("gap").value = String(d.gap);
  };

  /** The bed's fold while a part is picked: shut unless the person opens it (with none picked the panel is about the bed). */
  let bedOpened = false;
  bedFold.addEventListener("toggle", () => {
    if (picked !== null) bedOpened = bedFold.open;
  });
  /** The file saved last, by name, or why none was; said until the sheet changes. */
  let done: { saved: string } | { why: string; bad: boolean } | null = null;
  /** The page waits for an OK still being checked in Design. */
  let waiting = false;
  /** The warnings a screen reader has been told of that still hold. */
  let heard = new Set<string>();
  /**
   * Says each warning that is new, once; one that went and came back is new again. While the kernel still has pairs to
   * answer about, only parts off the bed are said: the pairs' answers come one by one, and are said together after the
   * last. Nothing is said while another workspace is on screen.
   */
  const hear = (found: readonly BedWarning[]) => {
    if (!awake) return;
    const asked = [...needed].some((key) => asking.has(key));
    const now = found.filter((w) => !asked || w.parts.length === 1).map((w) => w.words);
    const fresh = now.filter((w) => !heard.has(w));
    heard = new Set([...found.map((w) => w.words).filter((w) => heard.has(w)), ...now]);
    if (fresh.length > 0) say([...fresh.slice(0, WARNINGS_READ), ...(fresh.length > WARNINGS_READ ? [`And ${fresh.length - WARNINGS_READ} more to check before cutting.`] : [])].join(" "));
  };
  /** The words over Save (what the file will hold, or what stops it) and the warnings, a row each. */
  const drawWords = () => {
    const empty = offered.length === 0;
    const found = bedWarnings(layout, data().bed, pairs);
    const saved = !waiting && bedRefused === null && done !== null && "saved" in done ? done.saved : null;
    const bad = !waiting && (bedRefused !== null || (done !== null && "bad" in done && done.bad));
    const line = waiting ? WAITING_WORDS : (bedRefused ?? (saved !== null ? [`Saved ${saved}.`, ...leftWords(layout.left), ...(found.length > 0 ? ["Check before cutting:"] : [])].join(" ") : done !== null && "why" in done ? done.why : layoutWords(layout, offered.length)));
    // Said of a file just saved, the warnings are part of what a screen reader hears; on screen they are the rows below.
    const also = saved !== null && found.length > 0 ? ` ${found.map((w) => w.words).join(" ")}` : "";
    if (words.textContent !== line + also) {
      // The same words put in again would be read again.
      const more = doc.createElement("span");
      more.className = "laser-page-heard";
      more.textContent = also;
      words.replaceChildren(line, ...(also ? [more] : []));
    }
    words.classList.toggle("lab-panel-bad", bad);
    words.classList.toggle("laser-page-saved", saved !== null);
    // Only the count: with a part picked a phone's short sheet leaves it out, as the bed above it shows the parts.
    words.classList.toggle("laser-page-count", !waiting && bedRefused === null && done === null && layout.placed.length > 0 && layout.left.length === 0);
    // Drawn again only when they change, so Show keeps the keyboard's place.
    const key = JSON.stringify(found);
    if (warnings.dataset.for !== key) {
      warnings.dataset.for = key;
      warnings.replaceChildren(
        ...found.map((w) => {
          const row = doc.createElement("li");
          row.className = "lab-panel-warn";
          const said = row.appendChild(doc.createElement("span"));
          said.textContent = w.words;
          const show = row.appendChild(doc.createElement("button"));
          show.type = "button";
          show.textContent = "Show";
          show.setAttribute("aria-label", `Show: ${w.words}`);
          show.addEventListener("click", () => {
            const id = w.parts.find((p) => p !== picked) ?? w.parts[0]; // of two parts, first one and then the other
            select(id);
            draw(false);
            flat.reveal(id);
          });
          return row;
        }),
      );
      warnings.hidden = found.length === 0;
    }
    hear(found);
    for (const e of forParts) e.hidden = empty;
    saveBox.hidden = empty && !waiting && bedRefused === null; // with nothing to cut, the bed says so
    saveButton.disabled = bedRefused !== null || layout.placed.length === 0;
  };

  // The view: flat, over the shared viewport's empty 2D view (the body, the 3D grid and the view cube are away meanwhile).
  const flat = createFlatView(doc, {
    // Undo and Redo too: on a phone they lie over the view's corner, or along the top of an open sheet.
    cards: () => [ctx.browser, ctx.properties, ...(doc.getElementById("undo-redo") ? [doc.getElementById("undo-redo")!] : [])],
    columns: () => [ctx.properties],
    onPick: (id) => {
      select(id);
      draw(false);
    },
    onMove: (id, dx, dy, key) => {
      const p = layout.placed.find((x) => x.id === id);
      if (p) put(p, { x: cleanMm(p.x + dx), y: cleanMm(p.y + dy), angle: p.angle, ...(p.flip && { flip: true as const }) }, `Move ${p.label} on the laser bed`, key ? `laser-move-${id}` : undefined);
    },
    onTurn: (id, degrees) => turn(id, degrees),
    onFlip: (id) => flip(id),
    // On a phone the part's numbers are in the Properties sheet: opened by its own button, as a tap on it would.
    onEdit: () => doc.getElementById("properties-toggle")?.click(),
    onStart: () => {
      const w = doc.defaultView;
      if (w) w.location.hash = "#design"; // as the app's own links to a lab do
    },
  });
  const slots = [ctx.browser, ctx.properties];
  const showView = () => {
    ctx.viewport.showImage(null);
    flat.attach(ctx.viewport.element);
    // On a phone the bed fits itself above an open sheet, so the sheet stays while parts are tapped and dragged there
    // (main.ts reads this mark): shut by the press, the bed would jump from under the finger.
    for (const slot of slots) slot.dataset.sheetStays = "true";
  };
  const hideView = () => {
    for (const slot of slots) delete slot.dataset.sheetStays;
    flat.detach();
    ctx.viewport.clearImage(); // the body and the 3D camera come back as they were
  };
  flat.show({ bed: data().bed, parts: [] }, true); // the project's own bed at once, empty until Design's shapes have been read
  showView();

  /**
   * Puts part `p` at `at` (said in words and left alone when it can't be). The first part put by hand fixes every part
   * on the bed where it is now, so nothing else shifts as the rows close up behind it.
   */
  const put = (p: LaidPart, at: Placement, label: string, mergeKey?: string): boolean => {
    const why = placementRefusal(at);
    select(p.id);
    if (why) {
      draw(false);
      refusePart(why);
      return false;
    }
    const now = data();
    const placed: Record<string, Placement> = { ...now.placed };
    for (const q of layout.placed) if (!Object.hasOwn(placed, q.id)) placed[q.id] = { x: q.x, y: q.y, angle: q.angle }; // a part not yet in `placed` is in the rows: unturned, unflipped
    placed[p.id] = { x: at.x, y: at.y, angle: normalAngle(at.angle), ...(at.flip && { flip: true as const }) };
    store({ ...now, placed }, label, mergeKey);
    draw(false);
    return true;
  };
  /** Turns part `id` to `angle` degrees (or by `by`) about the middle of its box, so it turns on the spot. */
  const turn = (id: string, by: number, to?: number) => {
    const p = layout.placed.find((x) => x.id === id);
    const source = offered.find((o) => o.id === id);
    if (!p || !source || !("outline" in source)) return;
    const angle = to ?? p.angle + by;
    if (!Number.isFinite(angle)) {
      refusePart("A part's place and angle must be numbers.");
      return;
    }
    put(p, turnedOnTheSpot(source.outline, p, angle, p.flip), `Turn ${p.label} on the laser bed`);
  };
  /** Mirrors part `id` left to right where it sits (L1b4): what was drawn on a sheet's other side, or a part wanted the other way round. */
  const flip = (id: string) => {
    const p = layout.placed.find((x) => x.id === id);
    const source = offered.find((o) => o.id === id);
    if (!p || !source || !("outline" in source)) return;
    put(p, flippedOnTheSpot(source.outline, p), `Flip ${p.label} on the laser bed`);
  };

  const draw = (frame: boolean): void => {
    const d = data();
    layout = layOutPlaced(partsOn(offered, d.off), d.bed, d.gap, d.placed);
    picked = pickedNow();
    const part = layout.placed.find((p) => p.id === picked) ?? null;
    if (!part) {
      if (picked === loose) loose = null; // a part picked here alone that is gone from the bed is let go
      picked = null; // one picked elsewhere stays in the selection: it is just not on the bed
    }
    // Pairs whose boxes overlap or all but touch (further apart, the parts are apart and nothing is asked): the answer kept
    // for them as they sit, or the kernel asked (the page is drawn again when it answers).
    pairs = [];
    needed.clear();
    for (const [a, b] of overlapCandidates(layout.placed, BOX_MARGIN)) {
      if (!overlapMatters(opOf(d.ops, layout.placed[a].id), opOf(d.ops, layout.placed[b].id))) continue; // an engraving or a score on a part is what it is for
      const key = JSON.stringify([layout.placed[a].outline, layout.placed[b].outline]);
      needed.add(key);
      const known = answers.get(key);
      if (known) pairs.push({ a, b, relation: known });
      else if (!asking.has(key)) {
        asking.add(key);
        void relation(layout.placed[a].outline, layout.placed[b].outline)
          .catch((e): PartsRelation => ({ relation: "unknown", why: e instanceof Error ? e.message : String(e) }))
          .then((answer) => {
            asking.delete(key);
            // One the bed needs now is never let go: with more pairs than are kept, each answer pushed out another, which
            // was asked again for ever, and some overlaps were never said (bug-reports #41).
            for (const old of answers.keys()) {
              if (answers.size < ANSWERS_KEPT) break;
              if (!needed.has(old)) answers.delete(old);
            }
            answers.set(key, answer);
            if (live) draw(false);
          });
      }
    }
    if (offered.length === 0) list.remove();
    else if (list.parentNode !== ctx.browser) ctx.browser.append(list);
    items.replaceChildren(
      ...offered.map((p) => {
        const li = doc.createElement("li");
        if ("refused" in p) {
          li.className = "laser-page-refused";
          li.textContent = `${p.label}: can't be cut: ${p.refused}`;
          return li;
        }
        const on = !d.off.includes(p.id);
        const label = doc.createElement("label");
        const tick = doc.createElement("input");
        tick.type = "checkbox";
        tick.checked = on;
        tick.dataset.part = p.id;
        tick.title = "Laid on the bed and saved in the file";
        tick.addEventListener("change", () => {
          if (!tick.checked && picked === p.id) select(null); // taken off the bed, it is let go
          const now = data();
          store({ ...now, off: tick.checked ? now.off.filter((x) => x !== p.id) : [...now.off, p.id] }, tick.checked ? `Put ${p.label} on the laser bed` : `Take ${p.label} off the laser bed`);
          draw(false);
        });
        const b = outlineBox(p.outline);
        const said = doc.createElement("span");
        said.className = "laser-page-name";
        const name = said.appendChild(doc.createElement("b"));
        name.textContent = p.label;
        said.append(`, ${listMm(b.maxX - b.minX)} × ${listMm(b.maxY - b.minY)} mm`);
        label.append(tick, said);
        if (layout.placed.some((q) => q.id === p.id)) {
          // Its name picks a part that is on the bed, as a press on the part does; the box beside it takes it off.
          li.className = "laser-page-pick";
          said.title = `Pick ${p.label}`;
          said.addEventListener("click", (e) => {
            e.preventDefault();
            select(p.id);
            draw(false);
            flat.reveal(p.id);
          });
        }
        if (p.id === picked) li.setAttribute("aria-current", "true");
        // What the beam does to it (L1c): cut unless said.
        const layer = doc.createElement("span");
        layer.className = "laser-page-layer";
        const swatch = layer.appendChild(doc.createElement("span"));
        swatch.setAttribute("aria-hidden", "true");
        swatchLook(swatch, opOf(d.ops, p.id));
        const op = layer.appendChild(doc.createElement("select"));
        op.className = "laser-page-op";
        op.dataset.op = p.id;
        op.setAttribute("aria-label", `What the laser does to ${p.label}`);
        fillOps(op, opOf(d.ops, p.id));
        op.addEventListener("change", () => setOp(p.id, op.value as LaserOp));
        li.append(label, layer);
        return li;
      }),
    );
    title.textContent = part ? part.label : "Laser bed";
    panel.setAttribute("aria-label", part ? part.label : "Laser bed");
    partBox.hidden = part === null;
    find(".laser-page-size").hidden = part === null;
    if (part) {
      const op = opOf(d.ops, part.id);
      find(".laser-page-size").textContent = `${listMm(part.width)} × ${listMm(part.height)} mm`;
      fillOps(does, op);
      swatchLook(partBox.querySelector(".laser-page-swatch")!, op);
      find(".laser-page-does-says").textContent = OP_SAYS[op];
      input("x").value = boxNumber(part.x);
      input("y").value = boxNumber(part.y);
      input("angle").value = boxNumber(part.angle);
      partWords.textContent = "";
      partWords.hidden = true;
      tidyOne.hidden = part.by === "rows";
    }
    bedFold.classList.toggle("laser-page-bed-alone", part === null);
    bedFold.open = part === null || bedOpened || bedRefused !== null;
    find(".laser-page-bed .fold-says").textContent = `${mmWords(d.bed.width)} × ${mmWords(d.bed.height)} mm, ${mmWords(d.gap)} mm gap`;
    arrange.hidden = Object.keys(d.placed).length === 0;
    drawWords();
    flat.show(flatScene(layout, d.bed, offered.length, picked, pairs, d.ops, offered.filter((p) => "outline" in p).length), frame);
  };

  /** Sets what the laser does to part `id`, from its row or from the panel about it. */
  const setOp = (id: string, next: LaserOp) => {
    const label = offered.find((p) => p.id === id)?.label ?? "part";
    const now = data();
    store({ ...now, ops: withOp(now.ops, id, next) }, `${OP_LOOK[next].name} ${label} on the laser`);
    draw(false);
  };
  does.addEventListener("change", () => picked !== null && setOp(picked, does.value as LaserOp));

  // The picked part's numbers, typed.
  const onPart = (name: string) => {
    const p = layout.placed.find((x) => x.id === picked);
    if (!p) return;
    const typed = readBox(input(name).value);
    if (typeof typed === "string") {
      refusePart(typed); // the box keeps its text, to be put right
      return;
    }
    if (name === "angle") return turn(p.id, 0, typed);
    put(p, { x: name === "x" ? typed : p.x, y: name === "y" ? typed : p.y, angle: p.angle, ...(p.flip && { flip: true as const }) }, `Move ${p.label} on the laser bed`);
  };
  find(".laser-page-turns").append(signKey(["x", "y", "angle"].map(input)));
  for (const name of ["x", "y", "angle"]) input(name).addEventListener("change", () => onPart(name));
  for (const b of panel.querySelectorAll<HTMLButtonElement>("button[data-turn]")) b.addEventListener("click", () => picked !== null && turn(picked, Number(b.dataset.turn)));
  find("button[data-flip]").addEventListener("click", () => picked !== null && flip(picked));
  /** Draws after a tidy, whose button then goes: the keyboard is given the panel's title, never dropped to the page. */
  const drawTidied = (button: HTMLButtonElement) => {
    const held = doc.activeElement === button;
    draw(false);
    if (held) title.focus();
  };
  tidyOne.addEventListener("click", () => {
    const p = layout.placed.find((x) => x.id === picked);
    const now = data();
    if (!p || !Object.hasOwn(now.placed, p.id)) return;
    const { [p.id]: _gone, ...placed } = now.placed;
    store({ ...now, placed }, `Tidy up ${p.label} on the laser bed`);
    drawTidied(tidyOne);
  });
  arrange.addEventListener("click", () => {
    store({ ...data(), placed: {} }, "Tidy up the laser parts");
    drawTidied(arrange);
  });

  const onBed = () => {
    const read = ["width", "height", "gap"].map((n) => readBox(input(n).value));
    const unread = read.find((r) => typeof r === "string");
    const [width, height, gap] = read as number[]; // every one a number once `unread` is none
    const why = unread !== undefined ? String(unread) : read.some(Number.isNaN) ? "Type a number of mm in each box." : bedRefusal({ width, height }, gap);
    bedRefused = why;
    if (why) return drawWords(); // the boxes keep their text, to be put right
    const before = data();
    store({ ...before, bed: { width, height }, gap }, "Change the laser bed");
    draw(width !== before.bed.width || height !== before.bed.height); // a new bed is shown whole; a new gap moves the parts, not the view
  };
  for (const name of ["width", "height", "gap"]) input(name).addEventListener("change", onBed);

  const name = () => (ctx.project.name || "laser-sheet").replace(/[\\/:*?"<>|]+/g, "-");
  saveButton.addEventListener("click", async () => {
    const svg = fileType === "svg";
    try {
      while (live && (underWay !== null || behind())) await (underWay ?? show(false, true)); // the sheet as it was is never saved for the design as it is
      if (!live || saveButton.disabled) return; // nothing left on the bed, said in words
      const d = data();
      const saved = await saveText(svg ? sheetSvg(layout, d.bed, ctx.project.name || "Laser sheet", d.ops) : sheetDxf(layout, d.bed, d.ops), name(), svg ? SVG_KIND : DXF_KIND);
      done = saved === false ? { why: "Save cancelled: nothing was saved.", bad: false } : { saved };
    } catch (e) {
      done = { why: `Could not save the file: ${e instanceof Error ? e.message : String(e)}`, bad: true };
    }
    if (live) drawWords();
  });

  /** The design (the project's own data object, replaced by every change) the newest read is of. */
  let readOf: unknown;
  /** The read that is waiting for an OK to land (its number), which reads the design it leaves; 0 when none is. */
  let landingRead = 0;
  /** The newest read still running, for Save to wait on; null when none is. */
  let underWay: Promise<void> | null = null;
  /** Reads the parts and draws them; `beside`: the design changed beside the page, so what is typed in the boxes stays. */
  const show = (frame: boolean, beside = false): Promise<void> => {
    const mine = read(frame, beside).finally(() => {
      if (underWay === mine) underWay = null;
    });
    underWay = mine;
    return mine;
  };
  /** Whether the bed may not hold the design as it is, or as an OK still being checked will leave it (bug-reports #41, #46). */
  const behind = () => ctx.history.working() || ctx.project.workspaces.design !== readOf;
  const read = async (frame: boolean, beside: boolean) => {
    const mine = ++reading;
    // An OK pressed in Design and still being checked is part of the design asked for: it lands first.
    for (let landing = workLanded(ctx.history); landing !== null; landing = workLanded(ctx.history)) {
      waiting = true;
      drawWords();
      landingRead = mine;
      await landing;
      if (!live || mine !== reading) return;
    }
    landingRead = 0;
    waiting = false;
    readOf = ctx.project.workspaces.design;
    const next = await readParts(ctx.representations, ctx.representations.objectsOf(OUTLINES_LISTER, ctx.project));
    if (!live || mine !== reading) return;
    offered = next;
    done = null;
    if (!beside) fill();
    draw(frame);
  };
  const ready = show(true);
  // The design changed while the page is on screen: an OK landed after the switch here, or an edit beside it in split view.
  const stopReading = ctx.history.onChange(() => {
    if (live && awake && landingRead !== reading && ctx.project.workspaces.design !== readOf) show(false, true).catch(() => {});
  });
  return {
    ready,
    sleep() {
      if (!awake) return;
      awake = false;
      hideView();
    },
    wake() {
      if (awake) return;
      awake = true;
      showView();
      void show(false); // the design may have changed while another workspace was on screen
    },
    unmount() {
      live = false;
      stopFollowing();
      stopReading();
      if (awake) hideView();
      awake = false;
      list.remove();
      panel.remove();
    },
  };
}
