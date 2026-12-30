// The flat view's camera (Laser's 2D sheet view, flat-view.ts). Pure: no DOM.
//
// Laser cutting is flat, so the view is too: the bed seen straight from
// above, never turned. A view is then only three numbers: the bed point at
// the middle of the screen (`cx`, `cy`, in mm, the bed's own coordinates:
// origin at its lower-left corner, y up) and how many screen pixels one mm
// takes (`scale`). A bed point (x, y) is drawn at
//
//   sx = W/2 + (x − cx)·scale        sy = H/2 − (y − cy)·scale
//
// (W × H the view's size in px; the minus because the screen's y points
// down). Everything here is that one rule and its inverse:
// - fit: the scale at which the bed just fills the room left inside the
//   margins, and the centre that puts it in the middle of that room;
// - zoom about a point: the bed point under the pointer stays under it;
// - pan: the centre moves by the drag, divided by the scale;
// - the rulers: marks every 1, 2 or 5 × a power of ten mm, the smallest
//   such step that keeps the marks a readable distance apart on screen.
//
// Only straight lines and whole numbers of mm are worked out here: no arcs,
// no curve maths (that lives in the kernel; packages/CLAUDE.md).

import type { Bed } from "./sheet.ts";

/** A size or a point on screen, px. */
export interface Size {
  width: number;
  height: number;
}
export interface ScreenPoint {
  x: number;
  y: number;
}

/** The flat view: the bed point (mm, y up) at the middle of the screen, and px per mm. */
export interface View {
  cx: number;
  cy: number;
  scale: number;
}

/** Room kept clear round the bed when it is fitted, px: its name above, the ruler's numbers left and below, the buttons below. */
export interface Margins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** The margins the page uses: the bed's name (top), the ruler's numbers (left, bottom) and the row of buttons (bottom). */
export const FIT_MARGINS: Margins = { top: 36, right: 20, bottom: 84, left: 48 };
/** At phone width (640 px or less, the app's own break) the app's Browser and Properties buttons lie over the view's top 56 px: the bed's name goes under them. */
export const PHONE_WIDTH = 640;
export const PHONE_TOP = 92;

/** The margins for a view this size: `FIT_MARGINS`, with the phone's deeper top at phone width. */
export const marginsFor = (size: Size): Margins => (size.width <= PHONE_WIDTH ? { ...FIT_MARGINS, top: PHONE_TOP } : FIT_MARGINS);

/** A card lying over the view (the parts list): its box in the view's px, from the view's top-left corner. */
export interface Card {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
/** The room kept between the bed and a card beside it, px: enough for what is written round the bed (its name above, the ruler's numbers left and below, half a number past its right side), so no card lies over that either. */
export const CARD_GAPS: Margins = { top: 36, right: 20, bottom: 28, left: 48 };
/** The least room the bed is fitted into, px each way: with less left, the margins or the card asking for them are passed over. */
export const LEAST_ROOM = 80;

/**
 * The margins widened so the fitted bed is clear of each card lying over
 * the view. A card can be cleared four ways: by starting the bed right of
 * it, below it, left of it or above it; the way that leaves the bed
 * largest is taken (the first of those on a tie), card after card. A card
 * that can't be cleared with LEAST_ROOM left for the bed, and one outside
 * the view, are left out. However much of the view a card takes, it is
 * cleared while that room is left: a phone's Properties sheet, 45% of the
 * view, was once passed over as too big, and lay over half the bed.
 */
export function marginsClearOf(bed: Bed, size: Size, base: Margins, cards: readonly Card[]): Margins {
  const roomOf = (m: Margins): [number, number] => [size.width - m.left - m.right, size.height - m.top - m.bottom];
  const scaleOf = (m: Margins) => Math.min(roomOf(m)[0] / bed.width, roomOf(m)[1] / bed.height);
  let margins = base;
  for (const c of cards) {
    const card = { left: Math.max(0, c.left), top: Math.max(0, c.top), right: Math.min(size.width, c.right), bottom: Math.min(size.height, c.bottom) };
    if (!(card.right > card.left) || !(card.bottom > card.top)) continue;
    const ways: Margins[] = [
      { ...margins, left: Math.max(margins.left, card.right + CARD_GAPS.left) },
      { ...margins, top: Math.max(margins.top, card.bottom + CARD_GAPS.top) },
      { ...margins, right: Math.max(margins.right, size.width - card.left + CARD_GAPS.right) },
      { ...margins, bottom: Math.max(margins.bottom, size.height - card.top + CARD_GAPS.bottom) },
    ];
    let best: Margins | null = null;
    for (const w of ways) if (Math.min(...roomOf(w)) >= LEAST_ROOM && (best === null || scaleOf(w) > scaleOf(best))) best = w;
    if (best) margins = best;
  }
  return margins;
}

/**
 * The closest the view goes: 200 px per mm, a pixel being 5 µm. Closer, a
 * 3 m bed's far corner would sit 600 000 px from the origin, where a
 * browser's single-precision drawing starts to wobble by a tenth of a pixel.
 */
export const MAX_SCALE = 200;
/** Zoomed all the way out, the bed's longer side still takes this many px (or its fitted size, when that is smaller). */
export const MIN_BED_PX = 48;
/** However the view is slid, this many px of the bed stay in sight on each axis, so the bed can't be lost. */
export const KEEP_IN_SIGHT = 40;
/** The least distance between two ruler marks, px. */
export const MARK_GAP = 56;
/** One press of Zoom in or Zoom out, and one notch of a mouse wheel. */
export const ZOOM_STEP = 1.25;

/** Where the bed point (x, y) is drawn. */
export function toScreen(view: View, size: Size, x: number, y: number): ScreenPoint {
  return { x: size.width / 2 + (x - view.cx) * view.scale, y: size.height / 2 - (y - view.cy) * view.scale };
}

/** The bed point drawn at the screen point `at`: `toScreen`'s inverse. */
export function toBed(view: View, size: Size, at: ScreenPoint): { x: number; y: number } {
  return { x: view.cx + (at.x - size.width / 2) / view.scale, y: view.cy - (at.y - size.height / 2) / view.scale };
}

/**
 * The view that shows the whole bed as large as the room inside `margins`
 * allows, in the middle of that room. A view too small for its margins
 * (under LEAST_ROOM left either way) is fitted without them; a view with no size
 * yet (not laid out) gets 1 px per mm about the bed's middle, never a
 * division by zero.
 */
export function fitView(bed: Bed, size: Size, margins: Margins = FIT_MARGINS): View {
  let m = margins;
  if (size.width - m.left - m.right < LEAST_ROOM || size.height - m.top - m.bottom < LEAST_ROOM) m = { top: 0, right: 0, bottom: 0, left: 0 };
  const roomW = size.width - m.left - m.right;
  const roomH = size.height - m.top - m.bottom;
  if (!(roomW > 0) || !(roomH > 0)) return { cx: bed.width / 2, cy: bed.height / 2, scale: 1 };
  const scale = Math.min(roomW / bed.width, roomH / bed.height, MAX_SCALE);
  // The room's middle on screen, and the centre that draws the bed's middle there (toScreen solved for cx, cy).
  const mid = { x: m.left + roomW / 2, y: m.top + roomH / 2 };
  return { cx: bed.width / 2 - (mid.x - size.width / 2) / scale, cy: bed.height / 2 + (mid.y - size.height / 2) / scale, scale };
}

/** The furthest out the view goes: the bed's longer side `MIN_BED_PX` wide, or its fitted scale when that is smaller still. */
export function minScale(bed: Bed, size: Size): number {
  return Math.min(MIN_BED_PX / Math.max(bed.width, bed.height), fitView(bed, size).scale);
}

/** The view slid no further than leaves `KEEP_IN_SIGHT` px of the bed in sight on each axis (less in a view too small for that). */
export function keepInSight(view: View, bed: Bed, size: Size): View {
  const reachX = Math.max(0, size.width / 2 - KEEP_IN_SIGHT) / view.scale;
  const reachY = Math.max(0, size.height / 2 - KEEP_IN_SIGHT) / view.scale;
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  // The bed's right edge is drawn at W/2 + (width − cx)·scale; it must stay right of KEEP_IN_SIGHT, so cx ≤ width + reach.
  // Its left edge, at W/2 − cx·scale, must stay left of W − KEEP_IN_SIGHT, so cx ≥ −reach. The same up and down.
  return { cx: clamp(view.cx, 0 - reachX, bed.width + reachX), cy: clamp(view.cy, 0 - reachY, bed.height + reachY), scale: view.scale }; // 0 − reach, so a reach of 0 gives 0, never −0
}

/** The view zoomed by `factor` (above 1: closer) with the bed point under the screen point `at` staying under it, within the zoom's limits. */
export function zoomAt(view: View, bed: Bed, size: Size, at: ScreenPoint, factor: number): View {
  if (!Number.isFinite(factor) || factor <= 0) return view;
  const scale = Math.min(MAX_SCALE, Math.max(minScale(bed, size), view.scale * factor));
  const p = toBed(view, size, at);
  return keepInSight({ cx: p.x - (at.x - size.width / 2) / scale, cy: p.y + (at.y - size.height / 2) / scale, scale }, bed, size);
}

/** The view slid by a drag of (dx, dy) px: what was under the pointer stays under it. */
export function panBy(view: View, bed: Bed, size: Size, dx: number, dy: number): View {
  return keepInSight({ cx: view.cx - dx / view.scale, cy: view.cy + dy / view.scale, scale: view.scale }, bed, size);
}

/**
 * The ruler's step, mm: the smallest of 1, 2 or 5 × a power of ten whose
 * marks are at least `gap` px apart at this scale. At 2 px per mm and 56 px
 * the marks must be 28 mm apart or more, so the step is 50.
 */
export function markStep(scale: number, gap = MARK_GAP): number {
  const least = gap / scale;
  const power = 10 ** Math.floor(Math.log10(least));
  for (const m of [1, 2, 5]) {
    const step = Number((m * power).toPrecision(12)); // 5 × 0.01 is 0.05, not 0.05000000000000001
    if (step >= least) return step;
  }
  return Number((10 * power).toPrecision(12));
}

/** The ruler's marks between `from` and `to` along a bed side `length` long: every whole `step` from 0, those in sight only. */
export function marksBetween(from: number, to: number, length: number, step: number): number[] {
  const lo = Math.max(0, Math.ceil(Math.max(0, from) / step - 1e-9));
  const hi = Math.floor(Math.min(length, to) / step + 1e-9);
  const out: number[] = [];
  for (let i = lo; i <= hi; i++) out.push(Number((i * step).toPrecision(12)));
  return out;
}

/**
 * The zoom for one wheel event, at the 3D view's own rate (its
 * navigation.ts: the scale changes by e^(0.002 · pixels scrolled), a 100 px
 * notch being ×1.22; a trackpad pinch, which arrives as a wheel event with
 * Ctrl held, counts five times; lines are 16 px and pages 800 px; one event
 * never zooms more than ×4 either way). Scrolling away (deltaY below 0)
 * zooms in. A delta that is not a finite number zooms nothing.
 */
export function wheelZoom(deltaY: number, deltaMode: number, pinch: boolean): number {
  if (!Number.isFinite(deltaY)) return 1;
  const px = deltaY * (deltaMode === 1 ? 16 : deltaMode === 2 ? 800 : 1);
  return Math.min(4, Math.max(1 / 4, Math.exp(-px * 0.002 * (pinch ? 5 : 1))));
}

/** About how wide `text` is drawn at 13 px, px: 6.8 px a character (the app's font; a little wide, so a name moves out of its part sooner rather than being cut). */
export const wordsWidth = (text: string) => text.length * 6.8;

/** Whether a part's name fits on the part: its drawn box is as wide as the name plus 8 px, and 18 px tall or more. */
export function nameFits(text: string, widthPx: number, heightPx: number): boolean {
  return wordsWidth(text) + 8 <= widthPx && heightPx >= 18;
}

/** Whether a straight side of the outline runs through the box: an L's name in the middle of its box would lie across its
 * inner corner. `d` is path data as the view draws it (M, L and Z; an arc's own curve is not looked at), `to` puts one of
 * its points on the screen. */
export function sideCrosses(d: string, to: (x: number, y: number) => ScreenPoint, box: Card): boolean {
  let first: ScreenPoint | null = null;
  let last: ScreenPoint | null = null;
  const hits = (a: ScreenPoint, b: ScreenPoint) => {
    // The part of the side between the box's left and right, then between its top and bottom: anything left of it is inside.
    let [t0, t1] = [0, 1];
    for (const [from, by, low, high] of [[a.x, b.x - a.x, box.left, box.right], [a.y, b.y - a.y, box.top, box.bottom]]) {
      if (by === 0) {
        if (from <= low || from >= high) return false;
        continue;
      }
      const [p, q] = [(low - from) / by, (high - from) / by];
      t0 = Math.max(t0, Math.min(p, q));
      t1 = Math.min(t1, Math.max(p, q));
    }
    return t0 < t1;
  };
  for (const [, letter, words] of d.matchAll(/([MLAZ])([^MLAZ]*)/gi)) {
    const n = words.trim().split(/[\s,]+/).filter(Boolean).map(Number);
    if (/z/i.test(letter)) {
      if (first && last && hits(last, first)) return true;
      last = first;
      continue;
    }
    if (n.length < 2 || n.some((v) => !Number.isFinite(v))) continue;
    const p = to(n[n.length - 2], n[n.length - 1]);
    if (/m/i.test(letter)) first = p;
    else if (/l/i.test(letter) && last && hits(last, p)) return true;
    last = p;
  }
  return false;
}

/** The view that shows the box (minX, minY) to (maxX, maxY) of the bed's plane as large as the margins allow: `fitView` for a rectangle that needn't start at the bed's corner. */
export function fitBox(box: { minX: number; minY: number; maxX: number; maxY: number }, size: Size, margins: Margins): View {
  const v = fitView({ width: box.maxX - box.minX, height: box.maxY - box.minY }, size, margins);
  return { cx: v.cx + box.minX, cy: v.cy + box.minY, scale: v.scale };
}

/** A rectangle of the bed's plane, mm. */
export interface BedBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}
/** The least of the bed's sides Fit shows, however small the parts are: enough to see where on the bed they lie. */
export const LEAST_BED_SHARE = 0.3;
/** The room Fit leaves past the parts, as a share of how far they reach. */
export const PAST_PARTS = 0.3;

/**
 * What Fit frames: from the bed's lower-left corner, where parts are laid from, out past the furthest part, so small
 * parts are seen close up and not as specks on a big sheet; the whole bed when they reach most of the way along either
 * side of it, or with none on it. Each side is worked out on its own, never past the bed's far side
 * (a part hanging over that is framed whole).
 */
export function partsBox(bed: Bed, parts: readonly BedBox[]): BedBox {
  const whole = { minX: 0, minY: 0, maxX: bed.width, maxY: bed.height };
  if (parts.length === 0) return whole;
  const far = (length: number, ends: number[]) => Math.max(...ends, Math.min(length, Math.max(LEAST_BED_SHARE * length, (1 + PAST_PARTS) * Math.max(...ends))));
  // Parts right along one side need that whole side in view, and the other then fits in with it: the bed is shown whole, not cut by the view.
  const alone = parts.every((p) => p.minX >= 0 && p.minY >= 0 && p.maxX <= bed.width && p.maxY <= bed.height);
  if (alone && (far(bed.width, parts.map((p) => p.maxX)) >= bed.width || far(bed.height, parts.map((p) => p.maxY)) >= bed.height)) return whole;
  return {
    minX: Math.min(0, ...parts.map((p) => p.minX)),
    minY: Math.min(0, ...parts.map((p) => p.minY)),
    maxX: far(bed.width, parts.map((p) => p.maxX)),
    maxY: far(bed.height, parts.map((p) => p.maxY)),
  };
}

/** How tall a part's name is taken to be, px, and how far it is kept from its part when it doesn't fit inside. */
export const NAME_HEIGHT = 14;
export const NAME_GAP = 5;
/** How far a name is kept from every other part, px: further than from its own. */
export const NAME_CLEAR = 9;

/** Whether two boxes on screen share any area. */
export const boxesMeet = (a: Card, b: Card): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/**
 * Where a part's name goes when it is too big for the part (all on screen,
 * px): above it, in its middle, else along its left or right side, else
 * beside it; the first of those clear of every other part and every name
 * already written (`taken`), and in sight. Null when none is: two names on
 * top of each other can be read as neither. `must` (the part picked): over
 * another part rather than nowhere. `from`: as far left as a name may start (the bed's left edge, so it is never over the
 * numbers beside it).
 */
export function nameSpot(text: string, part: Card, size: Size, parts: readonly Card[], taken: readonly Card[], must = false, from = 0, to = size.width): Card | null {
  const w = wordsWidth(text);
  const above = part.top - NAME_GAP - NAME_HEIGHT;
  const mid = Math.min((part.top + part.bottom - NAME_HEIGHT) / 2, part.bottom - NAME_HEIGHT); // no lower than a flat part itself: in the rows the bed's edge is under it
  const at = (left: number, top: number): Card => ({ left, top, right: left + w, bottom: top + NAME_HEIGHT });
  const spots = [at((part.left + part.right - w) / 2, above), at(part.left, above), at(part.right - w, above), at(part.right + NAME_GAP, mid)];
  const inSight = spots.filter((s) => s.left >= from && s.top >= 0 && s.right <= to && s.bottom <= size.height && !taken.some((t) => boxesMeet(s, t)));
  // Closer to another part than to its own, it would read as that one's name.
  const near = (s: Card, p: Card) => boxesMeet({ left: s.left - NAME_CLEAR, top: s.top - NAME_CLEAR, right: s.right + NAME_CLEAR, bottom: s.bottom + NAME_CLEAR }, p);
  return inSight.find((s) => !parts.some((p) => near(s, p))) ?? (must ? (inSight[0] ?? null) : null);
}
