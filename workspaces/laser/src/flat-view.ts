// The flat view (Laser's 2D sheet view): the bed seen straight from above,
// drawn as an outlined sheet at true scale with a ruler along two sides, and
// every part on it as its own outline with its name. Laser cutting is flat,
// so there is nothing to turn: the view only slides and zooms (view-box.ts).
//
// It is an SVG drawing laid over the shared viewport's empty 2D view (the
// page asks the viewport for that, so the body, the 3D grid and the view
// cube are away while Laser shows, and Design's camera comes back as it
// was). SVG keeps every outline sharp at any zoom, and the parts are drawn
// from the same path data the saved SVG file gets (sheet.ts `outlinePath`,
// core's writer), so what is on screen is what is cut: no second drawing of
// the arcs worked out here.
//
// The 3D view's row of buttons (Orbit, Top, Front, Right…) is hidden while
// this view is up (by the style sheet: it is a later sibling of this view), and a row of its own, in the same look, takes its place:
// Zoom out, Zoom in, Fit. Dragging slides the view (one finger on a touch
// screen), the wheel or a pinch zooms about the pointer, and with the
// keyboard: + and − zoom, 0 fits, the arrows slide.
//
// Parts can be picked and moved (L1b): a click or tap on a part picks it, on
// the bare bed lets it go. With a mouse a press on a part drags it; with a
// finger a drag moves the part only once it is picked, so sliding the view
// across a bed full of parts still works. A dragged part's box lands on
// whole mm. With a part picked the arrows move it 1 mm (10 with Shift), R
// turns it a quarter turn (Shift+R the other way) and Escape lets it go; the
// row of buttons gains Turn. The view only reports these (`onPick`,
// `onMove`, `onTurn`): the page keeps the places and draws the scene again.
//
// Two things lie over the drawing, plain HTML so they read and press as the
// rest of the app does: on a bed with nothing to cut, the words that say so
// with the way on (`FlatScene.start`); on a phone, a small bar naming the
// part picked with Edit (`onEdit`), as its numbers are in a sheet that is shut.
//
// Styles: src/styles/laser-flat.css.

import { OP_LOOK, OPS, type LaserOp } from "./ops.ts";
import { listMm, mmWords, type Bed, type OutlineBox } from "./sheet.ts";
import { snapMm } from "./place.ts";
import { boxesMeet, fitBox, marginsClearOf, marginsFor, marksBetween, markStep, nameFits, NAME_HEIGHT, nameSpot, panBy, partsBox, PHONE_TOP, PHONE_WIDTH, sideCrosses, toBed, toScreen, wheelZoom, wordsWidth, ZOOM_STEP, zoomAt, type BedBox, type Card, type ScreenPoint, type Size, type View } from "./view-box.ts";
import { woodPattern } from "./wood.ts";

/** A part as the view draws it: its path data in bed mm with y flipped (as the SVG file's), and its box on the bed (y up). */
export interface FlatPart {
  id: string;
  label: string;
  d: string;
  box: OutlineBox;
  /** What the beam does to it (L1c), drawn in that layer's look; left out, cut. */
  op?: LaserOp;
  /** What is wrong with where the part sits ("off the bed: 5 mm past the right side"), drawn as a warning on it. */
  warn?: string;
}

/** What the view shows: the bed, the parts on it, and words for the middle of an empty bed (one line each; `start`, when there is nothing to cut at all: what is missing, what to do, and the button that goes there). */
export interface FlatScene {
  bed: Bed;
  parts: readonly FlatPart[];
  note?: readonly string[];
  start?: { title: string; says: string; go: string };
  /** The part picked, by id (the page keeps it). */
  picked?: string | null;
}

export interface FlatView {
  /** The view's own element (class `laser-flat`), in the page while attached. */
  readonly element: HTMLElement;
  /** Puts the view over `host` (the shared viewport's element) and hides the 3D view's buttons there. */
  attach(host: HTMLElement): void;
  /** Takes the view off the page and gives the host back as it was; the zoom is kept for the next attach. */
  detach(): void;
  /** Draws `scene`; `frame` fits the whole bed in the view first. */
  show(scene: FlatScene, frame: boolean): void;
  /** Fits the whole bed in the view. */
  fit(): void;
  /** Lights part `id` up for a moment, moving the view first when it isn't wholly in sight (past the edge, or under a card). */
  reveal(id: string): void;
  /** The camera now (tests, the browser check). */
  view(): View;
}

const SVG = "http://www.w3.org/2000/svg";

/** 18 px line icons on a 24-unit grid, in the button's text colour (the 3D row's own style). */
const ICONS: Record<string, string> = {
  "zoom-out": '<circle cx="10" cy="10" r="6"/><path d="M14.5 14.5L21 21M7 10h6"/>',
  "zoom-in": '<circle cx="10" cy="10" r="6"/><path d="M14.5 14.5L21 21M7 10h6M10 7v6"/>',
  fit: '<path d="M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5"/><rect x="8" y="8" width="8" height="8"/>',
  turn: '<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 3v5h-5"/>',
  flip: '<path d="M12 3v18" stroke-dasharray="2 2"/><path d="M9 6L3 18h6zM15 6l6 12h-6z"/>',
};

const BUTTONS: readonly [string, string, string][] = [
  ["zoom-out", "Zoom out", "Zoom out: see more of the bed (scroll the wheel towards you any time)"],
  ["zoom-in", "Zoom in", "Zoom in: look closer (scroll the wheel away from you, or pinch, any time)"],
  ["fit", "Fit", "Fit: show your parts close up; press it again for the whole bed"],
];

/** The size used before the page has laid the view out (and in tests without a layout). */
const UNSIZED: Size = { width: 0, height: 0 };
/** How far an arrow key slides the view, px. */
const KEY_SLIDE = 48;
/** How far a pressed pointer may stray and still be a click or tap, px (a mouse, a finger). */
const CLICK_SLOP = { mouse: 3, touch: 8 };
/** The room the row of buttons takes at the bottom, px: the ruler's numbers stay above it. */
const BAR_ROOM = 64;

/** What the page tells the view about its surroundings. */
export interface FlatViewOptions {
  /** The view's size in px (tests pass their own; left out, the element is measured). */
  size?: () => Size;
  /** What Fit frames (left out, view-box.ts `partsBox`: the parts close up on their corner of the bed). */
  frame?: typeof partsBox;
  /** The app's cards that may lie over the view (the parts list): the fitted bed keeps clear of them. */
  cards?: () => readonly Element[];
  /**
   * Those of the cards that keep their side of a wide view to themselves however tall they are now: the panel on the
   * right, which grows and shrinks as parts are picked. The bed never goes under a short one, or a wide bed would jump
   * under the pointer that picked a part.
   */
  columns?: () => readonly Element[];
  /** A part was picked (clicked, tapped, Enter on it), or let go (`null`: the bare bed, Escape). */
  onPick?: (id: string | null) => void;
  /** The person moved part `id` by (dx, dy) mm on the bed (y up): a drag let go, or an arrow key (`key`: one of a run of presses). Left out, parts can't be dragged. */
  onMove?: (id: string, dx: number, dy: number, key: boolean) => void;
  /** The person asked for part `id` turned by `degrees` (90 or −90, counter-clockwise positive). Left out, there is no Turn button. */
  onTurn?: (id: string, degrees: number) => void;
  /** The person asked for part `id` mirrored left to right (L1b4). Left out, there is no Flip button. */
  onFlip?: (id: string) => void;
  /** The person asked for the picked part's numbers, on a phone (they are in a sheet). Left out, there is no bar naming the part. */
  onEdit?: () => void;
  /** The button on a bed with nothing to cut was pressed (`FlatScene.start`). */
  onStart?: () => void;
}

/** The side of a layer's swatch in the key, px. */
const KEY_SWATCH = 10;
/** The room between two layers in the key, and between it and the bed's name, px. */
const KEY_GAP = 14;
/** How wide a layer's swatch and name are in the key, px. */
const keyWidth = (op: LaserOp) => KEY_SWATCH + 7 + wordsWidth(OP_LOOK[op].name);
/** About how wide a letter of the bed's name is, px: it is bold. */
const BOLD_LETTER = 7.6;

/** How many views were made, so each one's wood has its own name in the page. */
let woods = 0;

/** Makes the view. */
export function createFlatView(doc: Document, options: FlatViewOptions = {}): FlatView {
  const frameOf = options.frame ?? partsBox;
  const sizeOf = options.size;
  const element = doc.createElement("div");
  element.className = "laser-flat";
  const svg = doc.createElementNS(SVG, "svg");
  svg.setAttribute("class", "laser-flat-sheet");
  svg.setAttribute("role", "group"); // not img: its parts are buttons, which an image would hide (bug-reports #52)
  svg.setAttribute("tabindex", "0");
  const world = svg.appendChild(doc.createElementNS(SVG, "g"));
  world.setAttribute("class", "laser-flat-world");
  const bedRect = world.appendChild(doc.createElementNS(SVG, "rect"));
  bedRect.setAttribute("class", "laser-flat-bed");
  const woodId = `laser-flat-wood-${++woods}`;
  svg.insertBefore(doc.createElementNS(SVG, "defs"), world).append(woodPattern(doc, woodId));
  const wood = world.appendChild(doc.createElementNS(SVG, "rect"));
  wood.setAttribute("class", "laser-flat-wood");
  wood.setAttribute("fill", `url(#${woodId})`);
  const grid = world.appendChild(doc.createElementNS(SVG, "path"));
  grid.setAttribute("class", "laser-flat-grid");
  const partsGroup = world.appendChild(doc.createElementNS(SVG, "g"));
  partsGroup.setAttribute("class", "laser-flat-parts");
  const marks = svg.appendChild(doc.createElementNS(SVG, "g"));
  marks.setAttribute("class", "laser-flat-marks");
  marks.setAttribute("aria-hidden", "true");
  element.append(svg);

  const bar = doc.createElement("div");
  bar.className = "view-controls laser-flat-bar";
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "View");
  const group = bar.appendChild(doc.createElement("span"));
  group.className = "nav-group";
  for (const [id, label, title] of BUTTONS) {
    const b = doc.createElement("button");
    b.type = "button";
    b.className = "nav-button";
    b.title = title;
    b.setAttribute("aria-label", label);
    b.dataset.view = id;
    b.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[id]}</svg>`;
    b.addEventListener("click", () => {
      if (id === "fit") return fitPressed();
      const size = measure();
      move(zoomAt(view, scene.bed, size, { x: size.width / 2, y: size.height / 2 }, id === "zoom-in" ? ZOOM_STEP : 1 / ZOOM_STEP));
    });
    group.append(b);
  }
  const turnGroup = bar.appendChild(doc.createElement("span"));
  turnGroup.className = "nav-group laser-flat-turn";
  turnGroup.hidden = true;
  {
    const b = doc.createElement("button");
    b.type = "button";
    b.className = "nav-button";
    b.title = "Turn the picked part a quarter turn (R)";
    b.setAttribute("aria-label", "Turn");
    b.dataset.view = "turn";
    b.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS.turn}</svg>`;
    b.addEventListener("click", () => {
      if (scene.picked) options.onTurn?.(scene.picked, 90);
    });
    turnGroup.append(b);
  }
  if (options.onFlip) {
    const b = doc.createElement("button");
    b.type = "button";
    b.className = "nav-button";
    b.title = "Flip the picked part left to right (F)";
    b.setAttribute("aria-label", "Flip");
    b.dataset.view = "flip";
    b.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS.flip}</svg>`;
    b.addEventListener("click", () => {
      if (scene.picked) options.onFlip?.(scene.picked);
    });
    turnGroup.append(b);
  }
  // The part picked, on a phone: its name, its size, what is wrong with where it sits, and Edit.
  const card = doc.createElement("div");
  card.className = "laser-flat-picked";
  card.setAttribute("role", "group");
  card.hidden = true;
  const cardText = card.appendChild(doc.createElement("div"));
  const cardWords = cardText.appendChild(doc.createElement("p"));
  const cardName = cardWords.appendChild(doc.createElement("strong"));
  cardWords.append(" "); // or a screen reader runs the name into the size
  const cardSize = cardWords.appendChild(doc.createElement("span"));
  const cardWarn = cardText.appendChild(doc.createElement("p"));
  cardWarn.className = "laser-flat-picked-warn";
  const edit = card.appendChild(doc.createElement("button"));
  edit.type = "button";
  edit.textContent = "Edit";
  edit.addEventListener("click", () => options.onEdit?.());
  // Nothing to cut yet: what is missing, what to do, and the button that goes there.
  const start = doc.createElement("div");
  start.className = "laser-flat-start";
  start.hidden = true;
  const startTitle = start.appendChild(doc.createElement("strong"));
  const startSays = start.appendChild(doc.createElement("p"));
  const startGo = start.appendChild(doc.createElement("button"));
  startGo.type = "button";
  startGo.addEventListener("click", () => options.onStart?.());
  element.append(start, card, bar);

  let scene: FlatScene = { bed: { width: 1, height: 1 }, parts: [] };
  /** The page has said what the bed is. Until then nothing is drawn: the view never shows a bed of its own making. */
  let shown = false;
  let view: View = { cx: 0, cy: 0, scale: 1 };
  /** The view is as Fit left it: a change of the view's size fits again, where a view the person moved stays put. */
  let fitted = true;
  /** What the last Fit framed: a view that changes size frames the same again, so a part dragged or added never moves it. */
  let framed: BedBox | null = null;
  let host: HTMLElement | null = null;
  let hostLabel: string | null = null;
  let watch: ResizeObserver | null = null;
  let switched: MutationObserver | null = null;
  /** The press under way: where it began, the part under it, whether it has strayed past a click, and (a part being dragged) how far the part has gone, mm. */
  let press: { id: number; at: ScreenPoint; part: string | null; drags: boolean; moved: boolean; by: [number, number] } | null = null;

  const measure = (): Size => {
    const size = sizeOf ? sizeOf() : { width: element.clientWidth, height: element.clientHeight };
    return size.width > 0 && size.height > 0 ? size : UNSIZED;
  };
  /** The app's window, whose width decides the phone layout (the app's own break is on the window, not on this view). */
  const windowSize = (size: Size): Size => {
    const w = doc.defaultView;
    return w && w.innerWidth > 0 ? { width: w.innerWidth, height: w.innerHeight } : size;
  };

  const text = (cls: string, words: string, at: ScreenPoint, anchor: "start" | "middle" | "end" = "start") => {
    const t = doc.createElementNS(SVG, "text");
    t.setAttribute("class", cls);
    t.setAttribute("x", at.x.toFixed(1));
    t.setAttribute("y", at.y.toFixed(1));
    if (anchor !== "start") t.setAttribute("text-anchor", anchor);
    t.textContent = words;
    return t;
  };

  /** Draws the camera's part: where the sheet sits, the ruler for this zoom, and the names. */
  const draw = () => {
    if (!shown) return;
    const size = measure();
    const { bed } = scene;
    const s = view.scale;
    // The sheet's own coordinates are the SVG file's: x in mm, y flipped. toScreen as one matrix.
    world.setAttribute("transform", `matrix(${s} 0 0 ${s} ${size.width / 2 - view.cx * s} ${size.height / 2 + view.cy * s})`);
    element.dataset.scale = String(s);
    element.dataset.centre = `${view.cx} ${view.cy}`;

    // The ruler: lines across the bed at each mark in sight, numbered below and to the left.
    const step = markStep(s);
    const low = toBed(view, size, { x: 0, y: size.height });
    const high = toBed(view, size, { x: size.width, y: 0 });
    const xs = marksBetween(low.x, high.x, bed.width, step);
    const ys = marksBetween(low.y, high.y, bed.height, step);
    grid.setAttribute("d", [...xs.map((x) => `M${x} 0V${-bed.height}`), ...ys.map((y) => `M0 ${-y}H${bed.width}`)].join(""));
    const origin = toScreen(view, size, 0, 0);
    const corner = toScreen(view, size, 0, bed.height); // the bed's top-left corner on screen
    const out: SVGElement[] = [];
    // The numbers sit just outside the bed's bottom and left sides; when those sides are out of sight they stay at the view's edge.
    const below = Math.max(14, Math.min(origin.y + 15, size.height - BAR_ROOM));
    const left = Math.max(30, origin.x - 6);
    // Written over the sheet itself (its side is out of sight), words take the sheet's own ink.
    const over = (x: number, y: number) => (x > origin.x && y > corner.y && y < origin.y ? " laser-flat-on-bed" : "");
    for (const x of xs) out.push(text(`laser-flat-mark${over(origin.x + 1, below)}`, mmWords(x), { x: toScreen(view, size, x, 0).x, y: below }, "middle"));
    for (const y of ys) if (y !== 0) out.push(text(`laser-flat-mark${over(left, corner.y + 1)}`, mmWords(y), { x: left, y: toScreen(view, size, 0, y).y + 4 }, "end"));
    const bedName = `Bed ${mmWords(bed.width)} × ${mmWords(bed.height)} mm`;
    const named = { x: Math.max(8, corner.x), y: Math.max(size.width <= PHONE_WIDTH ? PHONE_TOP - 14 : 16, corner.y - 8) }; // on a phone under the pills over the view's top
    out.push(text(`laser-flat-bed-name${over(named.x + 1, named.y)}`, bedName, named));
    // The key to the layers on the bed (L1c), above the bed's top-right corner, right to left: only the layers in use. By a
    // bed too narrow for the name and the key side by side it goes on past the corner, or up onto a line of its own.
    const inUse = OPS.filter((op) => scene.parts.some((p) => (p.op ?? "cut") === op));
    if (inUse.length > 0) {
      const wide = inUse.reduce((w, op) => w + keyWidth(op), 0) + KEY_GAP * (inUse.length - 1);
      const after = named.x + bedName.length * BOLD_LETTER + KEY_GAP + wide; // the least right end that leaves the name clear
      const beside = Math.min(size.width - 8, Math.max(after, toScreen(view, size, bed.width, bed.height).x));
      const fits = beside >= after;
      let x = fits ? beside : Math.min(size.width - 8, named.x + wide);
      const y = fits ? named.y : named.y - 18;
      for (const op of [...inUse].reverse()) {
        const name = text(`laser-flat-key laser-flat-key-${op}${over(x, y)}`, OP_LOOK[op].name, { x, y }, "end");
        x -= keyWidth(op);
        const swatch = doc.createElementNS(SVG, "rect");
        swatch.setAttribute("class", `laser-flat-swatch laser-flat-part-${op}`);
        swatch.setAttribute("x", x.toFixed(1));
        swatch.setAttribute("y", (y - KEY_SWATCH + 1).toFixed(1));
        swatch.setAttribute("width", String(KEY_SWATCH));
        swatch.setAttribute("height", String(KEY_SWATCH));
        out.push(swatch, name);
        x -= KEY_GAP;
      }
    }
    // Each part's name: inside it, or by it when it is too small for that (nameSpot), the picked part's first. A part with
    // no clear place by it goes unnamed here: the parts list names it, and its tooltip.
    const onScreen = scene.parts.map((p): Card => {
      const [gx, gy] = press?.moved && press.drags && press.part === p.id ? press.by : [0, 0]; // a part being dragged takes its name along
      const [a, b] = [toScreen(view, size, p.box.minX + gx, p.box.maxY + gy), toScreen(view, size, p.box.maxX + gx, p.box.minY + gy)];
      return { left: a.x, top: a.y, right: b.x, bottom: b.y };
    });
    const inSight = scene.parts.map((_, i) => i).filter((i) => boxesMeet(onScreen[i], { left: 0, top: 0, right: size.width, bottom: size.height }));
    const across = (i: number): boolean => {
      const [p, box] = [scene.parts[i], onScreen[i]];
      const [x, y, half] = [(box.left + box.right) / 2, (box.top + box.bottom) / 2, wordsWidth(p.label) / 2];
      const [gx, gy] = press?.moved && press.drags && press.part === p.id ? press.by : [0, 0];
      return sideCrosses(p.d, (px, py) => toScreen(view, size, px + gx, gy - py), { left: x - half, right: x + half, top: y - NAME_HEIGHT / 2, bottom: y + NAME_HEIGHT / 2 });
    };
    const inside = inSight.filter((i) => nameFits(scene.parts[i].label, onScreen[i].right - onScreen[i].left, onScreen[i].bottom - onScreen[i].top) && !across(i));
    const written: Card[] = [];
    for (const i of inside) {
      const [box, label] = [onScreen[i], scene.parts[i].label];
      const mid = { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
      const half = wordsWidth(label) / 2;
      written.push({ left: mid.x - half, right: mid.x + half, top: mid.y - NAME_HEIGHT / 2, bottom: mid.y + NAME_HEIGHT / 2 });
      out.push(text("laser-flat-part-name", label, { x: mid.x, y: mid.y + 4 }, "middle"));
    }
    const small = inSight.filter((i) => !inside.includes(i));
    const first = small.filter((i) => scene.parts[i].id === scene.picked);
    for (const i of [...first, ...small.filter((i) => !first.includes(i))]) {
      const others = inSight.filter((j) => j !== i).map((j) => onScreen[j]);
      const spot = nameSpot(scene.parts[i].label, onScreen[i], size, others, written, first.includes(i), Math.max(0, Math.min(onScreen[i].left, toScreen(view, size, 0, 0).x + 2)), Math.min(size.width, Math.max(onScreen[i].right, toScreen(view, size, bed.width, 0).x - 2)));
      if (!spot) continue;
      written.push(spot);
      out.push(text("laser-flat-part-name laser-flat-part-name-by", scene.parts[i].label, { x: (spot.left + spot.right) / 2, y: (spot.top + spot.bottom) / 2 + 4 }, "middle"));
    }
    (scene.note ?? []).forEach((line, i, all) => {
      const mid = toScreen(view, size, bed.width / 2, bed.height / 2);
      out.push(text("laser-flat-note", line, { x: mid.x, y: mid.y + (i - (all.length - 1) / 2) * 20 + 4 }, "middle"));
    });
    if (scene.start) {
      const mid = toScreen(view, size, bed.width / 2, bed.height / 2);
      start.style.left = `${mid.x.toFixed(1)}px`;
      start.style.top = `${mid.y.toFixed(1)}px`;
    }
    marks.replaceChildren(...out);
  };

  /** Draws the scene's part: the bed and the parts, in mm (the camera places them). */
  const drawScene = () => {
    const { bed, parts } = scene;
    for (const rect of [bedRect, wood]) {
      rect.setAttribute("x", "0");
      rect.setAttribute("y", String(-bed.height));
      rect.setAttribute("width", String(bed.width));
      rect.setAttribute("height", String(bed.height));
    }
    partsGroup.replaceChildren(
      ...parts.map((p) => {
        const path = doc.createElementNS(SVG, "path");
        const picked = p.id === scene.picked;
        path.setAttribute("class", `laser-flat-part laser-flat-part-${p.op ?? "cut"}${p.warn ? " laser-flat-part-warn" : ""}${picked ? " laser-flat-part-picked" : ""}`);
        path.setAttribute("d", p.d);
        path.dataset.part = p.id;
        const words = `${p.label}, ${OP_LOOK[p.op ?? "cut"].name.toLowerCase()}, ${mmWords(p.box.maxX - p.box.minX)} × ${mmWords(p.box.maxY - p.box.minY)} mm${p.warn ? `, ${p.warn}` : ""}`;
        if (options.onPick) {
          // Reachable by the keyboard: Tab to a part, Enter picks it.
          path.setAttribute("tabindex", "0");
          path.setAttribute("role", "button");
          path.setAttribute("aria-pressed", String(picked));
          path.setAttribute("aria-label", words);
        }
        const title = path.appendChild(doc.createElementNS(SVG, "title"));
        title.textContent = words;
        return path;
      }),
    );
    const n = parts.length;
    svg.setAttribute("aria-label", `The laser bed from above, ${mmWords(bed.width)} × ${mmWords(bed.height)} mm, with ${n === 0 ? "no parts" : n === 1 ? `1 part: ${parts[0].label}` : `${n} parts: ${parts.map((p) => p.label).join(", ")}`}.`);
    element.dataset.parts = String(n);
    const picked = parts.find((p) => p.id === scene.picked);
    if (picked) element.dataset.picked = picked.id;
    else delete element.dataset.picked;
    turnGroup.hidden = !picked || (!options.onTurn && !options.onFlip);
    card.hidden = !picked || !options.onEdit;
    if (picked) {
      cardName.textContent = picked.label;
      cardSize.textContent = `${listMm(picked.box.maxX - picked.box.minX)} × ${listMm(picked.box.maxY - picked.box.minY)} mm`;
      cardWarn.textContent = picked.warn ? `${picked.warn[0].toUpperCase()}${picked.warn.slice(1)}` : "";
      cardWarn.hidden = !picked.warn;
      card.setAttribute("aria-label", `${picked.label}, picked`);
      edit.setAttribute("aria-label", `Edit ${picked.label}`);
    }
    start.hidden = !scene.start;
    if (scene.start) {
      startTitle.textContent = scene.start.title;
      startSays.textContent = scene.start.says;
      startGo.textContent = scene.start.go;
    }
  };

  /** The cards' boxes in the view's own px: the app's, and the phone's bar naming the part picked. */
  const cardBoxes = (size: Size): Card[] => {
    const own = element.getBoundingClientRect();
    const wide = windowSize(size).width > PHONE_WIDTH;
    const columns = wide ? (options.columns?.() ?? []) : [];
    return [...(options.cards?.() ?? []), card].map((c) => {
      const r = c.getBoundingClientRect();
      const box = { left: r.left - own.left, top: r.top - own.top, right: r.right - own.left, bottom: r.bottom - own.top };
      return r.width > 0 && r.height > 0 && columns.includes(c) ? { ...box, top: 0, bottom: size.height } : box;
    });
  };
  const roomNow = (size: Size) => marginsClearOf(scene.bed, size, marginsFor(windowSize(size)), cardBoxes(size));
  const fit = () => {
    if (!shown) return;
    framed = frameOf(scene.bed, scene.parts.map((p) => p.box));
    refit();
  };
  /** Fit pressed: the parts; and with them already as Fit shows them, the whole bed. */
  const fitPressed = () => {
    const { bed } = scene;
    const close = frameOf(bed, scene.parts.map((p) => p.box));
    const same = fitted && framed !== null && (Object.keys(close) as (keyof BedBox)[]).every((k) => close[k] === framed![k]);
    if (!same) return fit();
    framed = frameOf(bed, []);
    refit();
  };
  /** The last Fit again, for the room there is now. */
  const refit = () => {
    if (!shown) return;
    if (!framed) return fit();
    const size = measure();
    view = fitBox(framed, size, roomNow(size));
    fitted = true;
    draw();
  };
  const reveal = (id: string) => {
    const part = scene.parts.find((p) => p.id === id);
    if (!part || !shown) return;
    const size = measure();
    const [a, b] = [toScreen(view, size, part.box.minX, part.box.maxY), toScreen(view, size, part.box.maxX, part.box.minY)];
    const at: Card = { left: a.x, top: a.y, right: b.x, bottom: b.y };
    const whole = at.left >= 0 && at.top >= 0 && at.right <= size.width && at.bottom <= size.height;
    if (!whole || cardBoxes(size).some((c) => boxesMeet(at, c))) {
      // The bed and the part together, so where the part lies on (or off) the bed is seen too.
      const { bed } = scene;
      view = fitBox({ minX: Math.min(0, part.box.minX), minY: Math.min(0, part.box.minY), maxX: Math.max(bed.width, part.box.maxX), maxY: Math.max(bed.height, part.box.maxY) }, size, roomNow(size));
      fitted = false;
      draw();
    }
    const path = partPath(id);
    path?.classList.remove("laser-flat-part-shown");
    void path?.getBoundingClientRect(); // so the light starts again when it is asked for twice
    path?.classList.add("laser-flat-part-shown");
  };
  /** A move the person made: the view stays where they put it. A move that moved nothing (the wheel turned sideways, a slide at its limit) is none. */
  const move = (next: View) => {
    if (!shown || (next.cx === view.cx && next.cy === view.cy && next.scale === view.scale)) return;
    view = next;
    fitted = false;
    draw();
  };

  // Sliding and pinching. One pointer down slides the view; two zoom about the point midway between them and slide with it.
  const pointers = new Map<number, ScreenPoint>();
  const local = (e: { clientX: number; clientY: number }): ScreenPoint => {
    const r = svg.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const partPath = (id: string) => [...partsGroup.children].find((c) => (c as SVGElement).dataset.part === id) as SVGElement | undefined;
  /** Ends the press: a part being dragged goes back to where the scene has it (the page draws the scene again when it has taken the move). */
  const endPress = () => {
    if (press?.part) partPath(press.part)?.removeAttribute("transform");
    press = null;
    delete element.dataset.moving;
  };
  const release = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    if (press?.id === e.pointerId) endPress();
    if (pointers.size === 0) delete element.dataset.dragging;
  };
  svg.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0 && e.button !== 1) return;
    if (e.isPrimary) {
      pointers.clear(); // the first pointer down: any other still held here is one whose release was never heard
      endPress();
    }
    if (pointers.size >= 2) return;
    const at = local(e);
    pointers.set(e.pointerId, at);
    element.dataset.dragging = "";
    svg.setPointerCapture?.(e.pointerId);
    if (e.button === 1) e.preventDefault(); // no auto-scroll marker under a middle-drag
    if (pointers.size > 1) return endPress(); // a second finger: a pinch, and no part is moved by it
    const part = e.button === 1 ? null : ((e.target as Element | null)?.closest?.("[data-part]") as SVGElement | null)?.dataset.part ?? null;
    // A mouse drags the part it presses; a finger or pen only the part already picked, so a drag across parts still slides the view.
    const drags = part !== null && options.onMove !== undefined && (e.pointerType === "mouse" || part === scene.picked);
    press = { id: e.pointerId, at, part, drags, moved: false, by: [0, 0] };
  });
  svg.addEventListener("pointermove", (e) => {
    const before = pointers.get(e.pointerId);
    if (!before) return;
    // A mouse or pen moving with neither the left nor the middle button held is no drag: its release went missing (as the 3D view's `releaseLost`).
    if (e.pointerType !== "touch" && (e.buttons & 5) === 0) return release(e);
    const now = local(e);
    const size = measure();
    if (press?.id === e.pointerId && !press.moved) {
      // Still a click or tap until it strays; then the whole way from where it began counts, so nothing is lost.
      if (Math.hypot(now.x - press.at.x, now.y - press.at.y) <= (e.pointerType === "mouse" ? CLICK_SLOP.mouse : CLICK_SLOP.touch)) return;
      press.moved = true;
    }
    if (press?.id === e.pointerId && press.drags && press.part) {
      pointers.set(e.pointerId, now); // where it is, for a second finger's pinch: measured from the press, the view leapt
      const part = scene.parts.find((p) => p.id === press!.part);
      if (!part) return;
      // The part follows the pointer, its box's lower-left corner landing on whole mm (y up on the bed, down on screen).
      const dx = snapMm(part.box.minX + (now.x - press.at.x) / view.scale) - part.box.minX;
      const dy = snapMm(part.box.minY - (now.y - press.at.y) / view.scale) - part.box.minY;
      press.by = [dx, dy];
      element.dataset.moving = part.id;
      partPath(part.id)?.setAttribute("transform", `translate(${dx} ${-dy})`);
      return draw();
    }
    const other = [...pointers].find(([id]) => id !== e.pointerId)?.[1];
    pointers.set(e.pointerId, now);
    if (!other) return move(panBy(view, scene.bed, size, now.x - before.x, now.y - before.y));
    const mid = (a: ScreenPoint, b: ScreenPoint) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const [m0, m1] = [mid(before, other), mid(now, other)];
    const [d0, d1] = [Math.hypot(before.x - other.x, before.y - other.y), Math.hypot(now.x - other.x, now.y - other.y)];
    const slid = panBy(view, scene.bed, size, m1.x - m0.x, m1.y - m0.y);
    move(d0 > 0 && d1 > 0 ? zoomAt(slid, scene.bed, size, m1, d1 / d0) : slid);
  });
  svg.addEventListener("pointerup", (e) => {
    const done = press?.id === e.pointerId ? press : null;
    release(e);
    if (!done) return;
    if (!done.moved) {
      // A click or tap: on a part picks it, on the bare bed lets the picked one go.
      if (done.part !== (scene.picked ?? null)) options.onPick?.(done.part);
    } else if (done.drags && done.part && (done.by[0] !== 0 || done.by[1] !== 0)) options.onMove?.(done.part, done.by[0], done.by[1], false);
  });
  svg.addEventListener("pointercancel", release);
  svg.addEventListener("lostpointercapture", release);
  svg.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault(); // the view zooms; the page never scrolls or zooms under it
      move(zoomAt(view, scene.bed, measure(), local(e), wheelZoom(e.deltaY, e.deltaMode, e.ctrlKey)));
    },
    { passive: false },
  );
  svg.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const size = measure();
    const middle = { x: size.width / 2, y: size.height / 2 };
    const slide: Record<string, [number, number]> = { ArrowLeft: [KEY_SLIDE, 0], ArrowRight: [-KEY_SLIDE, 0], ArrowUp: [0, KEY_SLIDE], ArrowDown: [0, -KEY_SLIDE] };
    const on = ((e.target as Element | null)?.closest?.("[data-part]") as SVGElement | null)?.dataset.part;
    const picked = scene.parts.some((p) => p.id === scene.picked) ? scene.picked! : null;
    const step = e.shiftKey ? 10 : 1;
    const nudge: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if ((e.key === "Enter" || e.key === " ") && on !== undefined && options.onPick) options.onPick(on);
    else if (picked !== null && e.key in nudge && options.onMove) options.onMove(picked, ...nudge[e.key], true);
    else if (picked !== null && (e.key === "r" || e.key === "R") && options.onTurn) options.onTurn(picked, e.shiftKey ? -90 : 90);
    else if (picked !== null && (e.key === "f" || e.key === "F") && options.onFlip) options.onFlip(picked);
    else if (picked !== null && e.key === "Escape" && options.onPick) options.onPick(null);
    else if (e.key === "+" || e.key === "=") move(zoomAt(view, scene.bed, size, middle, ZOOM_STEP));
    else if (e.key === "-" || e.key === "_") move(zoomAt(view, scene.bed, size, middle, 1 / ZOOM_STEP));
    else if (e.key === "0" || e.key === "Home") fit();
    else if (e.key in slide) move(panBy(view, scene.bed, size, ...slide[e.key]));
    else return;
    e.preventDefault();
    e.stopPropagation(); // these keys are the view's while it has the focus
  });

  const detach = () => {
    if (!host) return;
    watch?.disconnect();
    watch = null;
    switched?.disconnect();
    switched = null;
    pointers.clear();
    endPress();
    delete element.dataset.dragging;
    element.remove();
    if (hostLabel === null) host.removeAttribute("aria-label");
    else host.setAttribute("aria-label", hostLabel);
    host = null;
  };

  return {
    element,
    attach(to) {
      if (host === to) return;
      detach();
      host = to;
      hostLabel = to.getAttribute("aria-label");
      to.setAttribute("aria-label", "Laser bed, flat view");
      // Straight over the 3D canvas and under everything else the app lays over the view (notes, phone buttons). Being
      // before the 3D view's row of buttons is also what hides that row (laser-flat.css: a later sibling of this view).
      const canvas = to.querySelector("canvas");
      if (canvas) canvas.after(element);
      else to.prepend(element);
      // A pane whose view the app has switched off (a workspace it shows as "Coming soon") shows no bed either.
      const onOff = () => {
        element.hidden = to.dataset.drawing === "off";
      };
      onOff();
      const Mutations = doc.defaultView?.MutationObserver;
      if (Mutations) {
        switched = new Mutations(onOff);
        switched.observe(to, { attributes: true, attributeFilter: ["data-drawing"] });
      }
      if (typeof ResizeObserver === "function") {
        // The view's own size, and the cards': a list that grows, or a sheet that opens or closes over a fitted bed, fits it again.
        watch = new ResizeObserver(() => (fitted ? refit() : draw()));
        watch.observe(element);
        for (const card of options.cards?.() ?? []) watch.observe(card);
      }
      if (fitted) refit();
      else draw();
    },
    detach,
    show(next, frame) {
      const resized = next.bed.width !== scene.bed.width || next.bed.height !== scene.bed.height;
      // A part being dragged goes on being dragged through a redraw that left it as it was (a late answer about other
      // parts); if the scene moved or dropped it, the drag is over.
      const held = press?.moved && press.drags ? press.part : null;
      const same = held !== null && scene.parts.find((p) => p.id === held)?.d === next.parts.find((p) => p.id === held)?.d;
      const before = scene.parts.length;
      scene = next;
      shown = true;
      if (held !== null && !same) endPress();
      drawScene();
      if (held !== null && same && press) partPath(held)?.setAttribute("transform", `translate(${press.by[0]} ${-press.by[1]})`);
      // A view the person has not moved follows the parts in, or a new bed; a part they moved never moves the view under it.
      if (frame || (fitted && (resized || next.parts.length !== before))) return fit();
      if (fitted) return refit();
      if (resized) view = zoomAt(view, scene.bed, measure(), { x: 0, y: 0 }, 1); // the same view, kept within the new bed's limits
      draw();
    },
    fit,
    reveal,
    view: () => ({ ...view }),
  };
}
