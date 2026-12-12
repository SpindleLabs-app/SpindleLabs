// A sci-fi starship on a display stand (Ben, 2026-12-12: "way higher effort than the other models"), built through
// Design's real timeline the way the robot arm and the gingerbread house are (demo-robot.ts, demo-gingerbread.ts):
// every sketch drawn by the sketch tools' own calls, every body an extrude, Sphere, Move or Combine the app itself
// makes, each one built and checked by the real kernel. Nothing is drawn by hand into the file and nothing is
// imported as a mesh. An original design, the "Spindle-1": no ship from any film, show or game.
//
// The hull is layered: a dark keel, the main hull with its nose chamfered (a Combine cut), an upper hull with a
// chamfered brow, and a deck of separate armour plates whose gaps are the panel lines, with greebles on them. The
// flanks carry two rows of armour plates and a row of lit portholes. Swept wings carry two octagonal engine nacelles
// banded with glowing rings, each ending in an engine bell with a plasma ball; three main engines sit on a vented
// engine block at the stern. A bridge with a band of windows, a sensor dome and a mast stands on the deck; an
// antenna array with a dish and beacon lights at the stern; twin-barrelled weapon pods and sensor balls under the
// wings; a chin sensor; four landing legs with pistons and feet; navigation lights (red to port, green to
// starboard). The stand: a two-tier hexagonal base with a glowing ring, lights round it, a nameplate whose letters
// are a dot-matrix display, and a column with collars up to a cradle under the keel.
//
// What the kernel can do today shaped it: booleans take only flat solids and balls, so the Combines are flat cuts
// (the hull's chamfers and the engine block's vents); round parts are extruded circles and Sphere presets; each body
// touches its neighbours rather than being joined to them, and each has its own colour. Node-only, like
// node-kernel.ts.

import { emptyProject, projectToJson, type KernelCalls, type SketchRegion } from "@fission/core";
import { Builder, type P2, type Pen, type Plane } from "./robot-builder.ts";
import { setBodyColour } from "../../../workspaces/design/src/body-colour.ts";
import type { DesignDocument } from "../../../workspaces/design/src/document.ts";

// --- colours (step 66b): each group's name ends with its colour in brackets ---

export const SHIP_COLOURS: Readonly<Record<string, string>> = {
  white: "#eef1f4",
  light: "#c7ced6",
  mid: "#8d98a5",
  gunmetal: "#4b5561",
  dark: "#272c34",
  black: "#16191e",
  chrome: "#dde2e8",
  red: "#d7263d",
  orange: "#ff7a1a",
  gold: "#e3b23c",
  cyan: "#33e6ff",
  blue: "#3d7dff",
  violet: "#a45cff",
  plasma: "#c8fbff",
  amber: "#ffb238",
  flame: "#ff5a1f",
  window: "#8fe0ff",
  green: "#2ee06a",
  navred: "#ff2f3f",
  strobe: "#fffbe8",
  pixel: "#f2ffff",
};

/** A group's colour from the word in brackets at the end of its name ("Nacelle rings (cyan)"). */
export function shipColour(group: string): string {
  const word = /\((\w+)\)$/.exec(group)?.[1];
  const hex = word === undefined ? undefined : SHIP_COLOURS[word];
  if (hex === undefined) throw new Error(`group "${group}" names no known colour`);
  return hex;
}

/** The design with every group's bodies given the group's colour, through Design's own Colour edit. */
export function paintShip(doc: DesignDocument, groups: Readonly<Record<string, readonly string[]>>): DesignDocument {
  let d = doc;
  for (const [group, ids] of Object.entries(groups)) for (const id of ids) d = setBodyColour(d, id, shipColour(group));
  return d;
}

// --- plane geometry ---

const sub = (p: P2, q: P2): P2 => [p[0] - q[0], p[1] - q[1]];
const add = (p: P2, q: P2): P2 => [p[0] + q[0], p[1] + q[1]];
const mul = (p: P2, k: number): P2 => [p[0] * k, p[1] * k];
const cross = (a: P2, b: P2) => a[0] * b[1] - a[1] * b[0];
const len = (p: P2) => Math.hypot(p[0], p[1]);

/** Twice the signed area: positive when anticlockwise. */
export const area2 = (poly: readonly P2[]) => poly.reduce((s, p, i) => s + cross(p, poly[(i + 1) % poly.length]), 0);

/** A convex anticlockwise polygon moved in by `d` (out when negative): each side moved along its inward normal, neighbours met again. */
export function inset(poly: readonly P2[], d: number): P2[] {
  const n = poly.length;
  const lines = poly.map((p, i) => {
    const q = poly[(i + 1) % n];
    const t = mul(sub(q, p), 1 / len(sub(q, p)));
    const inward: P2 = [-t[1], t[0]];
    return { p: add(p, mul(inward, d)), t };
  });
  return lines.map((l, i) => {
    const m = lines[(i + n - 1) % n];
    // m.p + m.t·u = l.p + l.t·v
    const u = cross(sub(l.p, m.p), l.t) / cross(m.t, l.t);
    return add(m.p, mul(m.t, u));
  });
}

/** The part of a convex polygon where a·x + b·y ≤ c (Sutherland–Hodgman), near-repeated corners dropped. */
export function clip(poly: readonly P2[], a: number, b: number, c: number): P2[] {
  const out: P2[] = [];
  const f = (p: P2) => a * p[0] + b * p[1] - c;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const fp = f(p);
    const fq = f(q);
    if (fp <= 0) out.push(p);
    if ((fp < 0 && fq > 0) || (fp > 0 && fq < 0)) out.push(add(p, mul(sub(q, p), fp / (fp - fq))));
  }
  return out.filter((p, i) => len(sub(p, out[(i + 1) % out.length])) > 0.05);
}

/** A convex polygon clipped to the box [x0, x1] × [y0, y1]. */
export const clipBox = (poly: readonly P2[], x0: number, x1: number, y0: number, y1: number) =>
  clip(clip(clip(clip(poly, 1, 0, x1), -1, 0, -x0), 0, 1, y1), 0, -1, -y0);

/** The polygon mirrored across y = 0, still anticlockwise. */
export const mirrorY = (poly: readonly P2[]): P2[] => poly.map((p): P2 => [p[0], -p[1]]).reverse();

/** A point of the polygon's inside, even-odd. */
export function insidePoly(p: P2, poly: readonly P2[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** The polygon's area. */
export const areaOf = (poly: readonly P2[]) => Math.abs(area2(poly)) / 2;

/** A steady "random" number in [0, 1) from i, the same every run. */
export const jitter = (i: number) => {
  const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
};

// --- the ship's key sizes (mm): x along the ship, the nose at +x; port (its left) is +y, starboard -y; z up ---

/** The main hull's outline, its half on +y from the nose to the stern. */
const HULL_HALF: P2[] = [[230, 0], [150, 24], [60, 42], [0, 52], [-60, 56], [-150, 56], [-180, 46], [-195, 28], [-195, 0]];

export const SHIP = {
  /** The keel's underside, the main hull's foot and top, the upper hull's top and the deck plates' top. */
  keel: 160,
  hull: 172,
  hullTop: 196,
  upperTop: 206,
  deck: 208.5,
  /** Where the main hull's nose chamfer starts (x) and how far down it is at the tip. */
  chamferFrom: 150,
  chamferDrop: 12,
  /** The upper hull is the main hull moved in this far, cut square at x = 150 and its brow chamfered from x = 128. */
  upperInset: 12,
  browFrom: 128,
  /** The keel is the main hull moved in this far. */
  keelInset: 10,
  /** The nacelles' axis (y of the port one, z), their octagon across flats, and the rings' radius. */
  nacelleY: 170,
  nacelleZ: 183,
  nacelleAcross: 40,
  ringR: 23.5,
  /** The wings' foot and top. */
  wingLow: 178,
  wingTop: 188,
  /** Where the feet stand. */
  foot: 118,
  /** How far the whole ship is turned nose up on its stand (degrees), about the middle of the saddle's top. */
  pitch: 6,
  /** The stand's middle (x) and its base's size across its flats. */
  standX: -10,
  baseAcross: 300,
} as const;

/** The main hull's whole outline, anticlockwise from the nose: along +y to the stern, across it, back along -y. */
export const HULL: P2[] = [...HULL_HALF.slice(0, -1), ...HULL_HALF.slice(1, -1).reverse().map((p): P2 => [p[0], -p[1]])];

/** The main hull's top height at x (the nose chamfer falls 12 from x = 150 to the tip at 230). */
export const hullTopAt = (x: number) => (x <= SHIP.chamferFrom ? SHIP.hullTop : SHIP.hullTop - (SHIP.chamferDrop * (x - SHIP.chamferFrom)) / (230 - SHIP.chamferFrom));

/** The main hull's half width at x (its +y side, from the outline). */
export function halfWidthAt(x: number): number {
  for (let i = 0; i + 1 < HULL_HALF.length; i++) {
    const [p, q] = [HULL_HALF[i], HULL_HALF[i + 1]];
    if (x <= p[0] && x >= q[0]) return p[1] + ((q[1] - p[1]) * (p[0] - x)) / (p[0] - q[0]);
  }
  throw new Error(`x = ${x} is off the hull`);
}

export const KEEL: P2[] = inset(HULL, SHIP.keelInset);
export const UPPER: P2[] = clip(inset(HULL, SHIP.upperInset), 1, 0, 150);

/** The bridge's upper storey (anticlockwise), its lower storey and its roof. */
export const BRIDGE: P2[] = [[70, -16], [112, -14], [122, -6], [122, 6], [112, 14], [70, 16], [60, 8], [60, -8]];
export const BRIDGE_LOW: P2[] = inset(BRIDGE, -4);
export const BRIDGE_ROOF: P2[] = inset(BRIDGE, 3);
const BRIDGE_Z = { low: SHIP.upperTop, mid: 218, top: 234, roof: 237 } as const;

/** The port (+y) wing, anticlockwise; the starboard one is its mirror. */
export const WING: P2[] = [[-144, 56], [-66, 56], [-110, 150], [-156, 150]];

// --- building helpers ---

type Groups = Record<string, string[]>;

/**
 * Sketch and extrude on `plane`, then moved so the slab spans `lo` to `hi` along the plane's normal (y for XZ, x for
 * YZ, z for XY); every body it makes.
 */
async function slab(b: Builder, plane: Plane, name: string, lo: number, hi: number, draw: (pen: Pen) => void, regions?: (r: SketchRegion) => boolean): Promise<string[]> {
  const bodies = await b.parts(plane, name, hi - lo, draw, regions ? { regions } : {});
  // An XZ sketch extrudes towards -y (it spans -d to 0); YZ towards +x and XY towards +z (0 to d).
  const by = plane === "XZ" ? hi : lo;
  if (by !== 0) b.move(bodies, `Place ${name.toLowerCase()}`, plane === "XZ" ? { y: by } : plane === "YZ" ? { x: by } : { z: by });
  return bodies;
}

/** Keeps the region with holes in it (a ring), not the disc filling its hole. */
const withHoles = (r: SketchRegion) => r.holes.length > 0;

/** A regular octagon's corner radius for `across` its flats; drawn with flats square to the sketch's axes. */
const octagon = (pen: Pen, c: P2, across: number) => pen.polygon(c, across / 2 / Math.cos(Math.PI / 8), 8, 22.5);

/**
 * Plates standing on the outside of the vertical face over the outline's side `p` → `q` (anticlockwise, so the
 * outside is on the right), each an outline in the side's own (along, z) and `t` thick: drawn on XZ at the origin,
 * turned about z to lie along the side and moved to `p`. Every body.
 */
async function sidePlates(b: Builder, name: string, p: P2, q: P2, t: number, outlines: readonly (readonly P2[])[]): Promise<string[]> {
  if (outlines.length === 0) return [];
  const bodies = await b.parts("XZ", name, t, (pen) => {
    for (const o of outlines) pen.loop(o);
  });
  const turn = (Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI;
  b.move(bodies, `Place ${name.toLowerCase()}`, { turnZ: turn, x: p[0], y: p[1] });
  return bodies;
}

/** Spans of a length `L` side split into `n` pieces with `gap` between and `end` left at each end. */
const spans = (L: number, n: number, gap: number, end: number): [number, number][] => {
  const each = (L - 2 * end - (n - 1) * gap) / n;
  return Array.from({ length: n }, (_, i) => [end + i * (each + gap), end + i * (each + gap) + each] as [number, number]);
};

/** The 5 × 7 dot-matrix letters of the nameplate, row by row from the top ('#' lit). */
const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  S: [" ####", "#    ", "#    ", " ### ", "    #", "    #", "#### "],
  P: ["#### ", "#   #", "#   #", "#### ", "#    ", "#    ", "#    "],
  I: [" ### ", "  #  ", "  #  ", "  #  ", "  #  ", "  #  ", " ### "],
  N: ["#   #", "##  #", "# # #", "#  ##", "#   #", "#   #", "#   #"],
  D: ["#### ", "#   #", "#   #", "#   #", "#   #", "#   #", "#### "],
  L: ["#    ", "#    ", "#    ", "#    ", "#    ", "#    ", "#####"],
  E: ["#####", "#    ", "#    ", "#### ", "#    ", "#    ", "#####"],
  "-": ["     ", "     ", "     ", "#### ", "     ", "     ", "     "],
  "1": ["  #  ", " ##  ", "  #  ", "  #  ", "  #  ", "  #  ", " ### "],
  "0": [" ### ", "#   #", "#  ##", "# # #", "##  #", "#   #", " ### "],
};
export const NAME = "SPINDLE-1";
/** The registry painted on each wing. */
export const REGISTRY = "SL-01";
/** The lit dots of `text`, as their squares' lower-left corners in (x, z), `pitch` apart, the whole centred on `mid`. */
export function dots(text: string, mid: P2, pitch: number): P2[] {
  const width = (text.length * 6 - 1) * pitch;
  const out: P2[] = [];
  [...text].forEach((ch, k) => {
    const g = GLYPHS[ch];
    if (g === undefined) throw new Error(`no glyph for ${ch}`);
    g.forEach((row, r) => [...row].forEach((c, col) => {
      if (c === "#") out.push([mid[0] - width / 2 + (k * 6 + col) * pitch, mid[1] + (3 - r) * pitch - pitch / 2]);
    }));
  });
  return out;
}

/** The deck's plates: the upper hull's top less a margin, cut in a grid, kept clear of the spine, bridge and antenna deck. */
export function deckPlates(): P2[][] {
  const region = clip(inset(UPPER, 2), 1, 0, SHIP.browFrom - 1.5);
  const xs = [-181, -150, -124, -98, -72, -46, -20, 6, 32, 54, 80, 104, 128];
  const plates: P2[][] = [];
  for (let i = 0; i + 1 < xs.length; i++) {
    const [x0, x1] = [xs[i] + 0.5, xs[i + 1] - 0.5];
    // Clear of the spine (|y| < 9), the bridge (x 52 to 130, |y| < 23) and the antenna deck (x < -150, |y| < 18).
    const inner = x0 >= 52 ? 23.5 : x1 <= -150 ? 19.5 : 10;
    for (const [y0, y1] of [[inner, 30], [31, 80]] as const) for (const sy of [1, -1]) {
      const piece = clipBox(region, x0, x1, sy > 0 ? y0 : -y1, sy > 0 ? y1 : -y0);
      if (piece.length >= 3 && areaOf(piece) > 30) plates.push(piece);
    }
  }
  return plates;
}

/** The ship's design, built and checked on the real kernel, and its bodies by colour group. */
export async function shipDesign(kernel: KernelCalls): Promise<{ builder: Builder; groups: Groups }> {
  const b = new Builder(kernel);
  const groups: Groups = {};
  const put = (group: string, ids: readonly string[]) => (groups[group] = [...(groups[group] ?? []), ...ids]);
  const { keel, hull, hullTop, upperTop, deck } = SHIP;

  // =================== The display stand ===================
  const sx = SHIP.standX;
  const A = SHIP.baseAcross;
  put("Stand base (black)", await slab(b, "XY", "Stand base", 0, 24, (p) => p.hexagon([sx, 0], A)));
  put("Stand tier (gunmetal)", await slab(b, "XY", "Stand tier", 24, 32, (p) => p.hexagon([sx, 0], A - 40)));
  put("Stand glow ring (cyan)", await slab(b, "XY", "Stand glow ring", 32, 34, (p) => {
    p.circle([sx, 0], 66);
    p.circle([sx, 0], 58);
  }, withHoles));
  // Six lights round the tier, between the glow ring and its edge.
  const lights = Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i + Math.PI / 6;
    return b.sphere("Stand light", 8, [sx + 100 * Math.cos(a), 100 * Math.sin(a), 36]);
  });
  put("Stand lights (amber)", lights);
  // The nameplate on the base's front (-y) and its dot-matrix name standing proud of it.
  const front = -A / 2;
  put("Nameplate (black)", await slab(b, "XZ", "Nameplate", front - 2, front, (p) => p.rect([sx - 72, 3], [sx + 72, 21])));
  const pitch = 2;
  put("Nameplate letters (pixel)", await slab(b, "XZ", "Nameplate letters", front - 3, front - 2, (p) => {
    for (const [x, z] of dots(NAME, [sx, 12], pitch)) p.rect([x + 0.25, z + 0.25], [x + pitch - 0.25, z + pitch - 0.25]);
  }));
  // Gold rails above and below the letters.
  put("Nameplate rails (gold)", await slab(b, "XZ", "Nameplate rails", front - 3, front - 2, (p) => {
    p.rect([sx - 68, 3.4], [sx + 68, 4.4]);
    p.rect([sx - 68, 19.6], [sx + 68, 20.6]);
  }));
  // The column: octagon pieces with collars between, up to a cradle under the keel.
  const col: [number, number][] = [[34, 60], [64, 100], [104, 136]];
  put("Stand column (chrome)", await slab(b, "XY", "Stand column foot", 32, 40, (p) => octagon(p, [sx, 0], 52)));
  for (const [i, [z0, z1]] of col.entries()) {
    put("Stand column (gunmetal)", await slab(b, "XY", `Stand column ${i + 1}`, i === 0 ? 40 : z0, z1, (p) => octagon(p, [sx, 0], 34)));
  }
  put("Stand collars (cyan)", await slab(b, "XY", "Stand collar", 60, 64, (p) => p.circle([sx, 0], 22)));
  put("Stand collars (cyan)", await slab(b, "XY", "Stand collar", 100, 104, (p) => p.circle([sx, 0], 22)));
  put("Stand cradle (chrome)", await slab(b, "XY", "Stand cradle plate", 136, 144, (p) => p.rect([sx - 36, -26], [sx + 36, 26])));
  // The saddle's top leans with the ship (its nose raised SHIP.pitch degrees about the saddle's middle).
  const lean = Math.tan((SHIP.pitch * Math.PI) / 180);
  put("Stand cradle (gunmetal)", await slab(b, "XZ", "Stand cradle saddle", -20, 20, (p) => p.loop([[sx - 28, 144], [sx + 28, 144], [sx + 28, keel + 28 * lean], [sx - 28, keel - 28 * lean]])));

  // =================== The hull ===================
  // Keel, its nose chamfered underneath.
  const keelBody = (await slab(b, "XY", "Keel", keel, hull, (p) => p.loop(KEEL)))[0];
  const keelNose = Math.max(...KEEL.map((q) => q[0]));
  const k0 = 120;
  const kz = (x: number) => keel + (10 * (x - k0)) / (keelNose - k0);
  const keelCut = await slab(b, "XZ", "Keel chamfer cut", -60, 60, (p) => p.loop([[k0, keel], [keelNose + 20, kz(keelNose + 20)], [keelNose + 20, keel - 10], [k0, keel - 10]]));
  await b.cut(keelBody, keelCut, "Chamfer the keel's nose");
  put("Keel (dark)", [keelBody]);

  // The main hull, its nose's top chamfered.
  const hullBody = (await slab(b, "XY", "Main hull", hull, hullTop, (p) => p.loop(HULL)))[0];
  const noseCut = await slab(b, "XZ", "Nose chamfer cut", -70, 70, (p) => p.loop([[SHIP.chamferFrom, hullTop], [250, hullTopAt(250)], [250, hullTop + 10], [SHIP.chamferFrom, hullTop + 10]]));
  await b.cut(hullBody, noseCut, "Chamfer the nose");
  put("Main hull (mid)", [hullBody]);

  // The upper hull, its brow chamfered.
  const upperBody = (await slab(b, "XY", "Upper hull", hullTop, upperTop, (p) => p.loop(UPPER)))[0];
  const browCut = await slab(b, "XZ", "Brow chamfer cut", -60, 60, (p) => p.loop([[SHIP.browFrom, upperTop], [160, upperTop - 8 * (32 / 22)], [160, upperTop + 10], [SHIP.browFrom, upperTop + 10]]));
  await b.cut(upperBody, browCut, "Chamfer the brow");
  put("Upper hull (gunmetal)", [upperBody]);

  // Deck plates (the gaps between them are the panel lines), in steady random shades.
  const plates = deckPlates();
  const shade = (i: number) => {
    const r = jitter(i + 7);
    return r < 0.62 ? "white" : r < 0.86 ? "light" : r < 0.95 ? "mid" : "orange";
  };
  const byShade: Record<string, P2[][]> = {};
  plates.forEach((pl, i) => (byShade[shade(i)] = [...(byShade[shade(i)] ?? []), pl]));
  for (const [s, list] of Object.entries(byShade)) {
    put(`Deck plates (${s})`, await slab(b, "XY", `Deck plates ${s}`, upperTop, deck, (p) => {
      for (const pl of list) p.loop(pl);
    }));
  }
  // Greebles on the bigger plates: a box or two, kept inside their plate.
  const greebles: [P2, P2][] = [];
  plates.forEach((pl, i) => {
    if (areaOf(pl) < 400) return;
    const cx = pl.reduce((s, q) => s + q[0], 0) / pl.length;
    const cy = pl.reduce((s, q) => s + q[1], 0) / pl.length;
    const w = 4 + 6 * jitter(i * 3 + 1);
    const h = 3 + 5 * jitter(i * 3 + 2);
    const box: [P2, P2] = [[cx - w, cy - h / 2], [cx + w, cy + h / 2]];
    const corners: P2[] = [box[0], [box[1][0], box[0][1]], box[1], [box[0][0], box[1][1]]];
    if (corners.every((c) => insidePoly(c, inset(pl, 1)))) greebles.push(box);
  });
  put("Deck greebles (light)", await slab(b, "XY", "Deck greebles", deck, deck + 2.5, (p) => {
    for (const [lo, hi] of greebles) p.rect(lo, hi);
  }));

  // The dorsal spine and its greebles.
  put("Spine (gunmetal)", await slab(b, "XY", "Spine", upperTop, upperTop + 8, (p) => p.rect([-148, -9], [50, 9])));
  put("Spine greebles (mid)", await slab(b, "XY", "Spine greebles", upperTop + 8, upperTop + 11, (p) => {
    for (let x = -144; x < 44; x += 12) {
      const w = 3 + 5 * jitter(x);
      p.rect([x, -7], [x + w, -1.5]);
      p.rect([x + 2, 1.5], [x + 2 + 3 + 4 * jitter(x + 99), 7]);
    }
  }));
  put("Spine lights (amber)", await slab(b, "XY", "Spine light strip", upperTop + 8, upperTop + 9, (p) => p.rect([-146, -0.8], [42, 0.8])));

  // Flank armour on the main hull: two rows of plates on each side of its outline (not the stern), clear of the
  // wings' roots, the upper row under the nose's chamfer.
  const sides = HULL.map((p, i): [P2, P2] => [p, HULL[(i + 1) % HULL.length]]).filter(([p, q]) => !(p[0] === -195 && q[0] === -195));
  const upperRows: string[] = [];
  const lowerRows: string[] = [];
  const stripe: string[] = [];
  for (const [k, [p, q]] of sides.entries()) {
    const L = len(sub(q, p));
    const n = Math.max(1, Math.round(L / 28));
    const along = (s: number): P2 => add(p, mul(sub(q, p), s / L));
    const outl: P2[][] = [];
    const low: P2[][] = [];
    const red: P2[][] = [];
    for (const [s0, s1] of spans(L, n, 1, 2)) {
      // Clear of a wing's root (on the sides at |y| = 56, x from -144 to -66).
      const [a, c] = [along(s0), along(s1)];
      if (Math.abs(a[1]) === 56 && Math.abs(c[1]) === 56 && Math.max(a[0], c[0]) > -146 && Math.min(a[0], c[0]) < -64) {
        // Beside a wing's root: a short plate above the wing and one below it.
        outl.push([[s0, SHIP.wingTop + 1.5], [s1, SHIP.wingTop + 1.5], [s1, 194.5], [s0, 194.5]]);
        low.push([[s0, 173.5], [s1, 173.5], [s1, SHIP.wingLow - 1], [s0, SHIP.wingLow - 1]]);
        continue;
      }
      const top0 = Math.min(194.5, hullTopAt(a[0]) - 2);
      const top1 = Math.min(194.5, hullTopAt(c[0]) - 2);
      if (Math.min(top0, top1) > 188) (k % 3 === 1 && n > 1 ? red : outl).push([[s0, 185], [s1, 185], [s1, top1], [s0, top0]]);
      low.push([[s0, 173.5], [s1, 173.5], [s1, Math.min(184, top1 + 0.5)], [s0, Math.min(184, top0 + 0.5)]]);
    }
    upperRows.push(...(await sidePlates(b, `Flank plates ${k + 1}`, p, q, 1.5, outl)));
    stripe.push(...(await sidePlates(b, `Flank stripe ${k + 1}`, p, q, 1.5, red)));
    lowerRows.push(...(await sidePlates(b, `Flank skirt ${k + 1}`, p, q, 1.5, low)));
  }
  put("Flank plates (white)", upperRows);
  put("Flank stripes (red)", stripe);
  put("Flank skirts (light)", lowerRows);

  // Portholes along the upper hull's sides (behind its brow).
  const upperSides = UPPER.map((p, i): [P2, P2] => [p, UPPER[(i + 1) % UPPER.length]]).filter(([p, q]) => Math.abs(p[0] - q[0]) > 20 && Math.max(p[0], q[0]) < 160);
  const portholes: string[] = [];
  for (const [k, [p, q]] of upperSides.entries()) {
    const L = len(sub(q, p));
    const holes: P2[][] = [];
    for (let s = 6; s + 4 < L - 4; s += 9) {
      const x = p[0] + ((q[0] - p[0]) * s) / L;
      const x2 = p[0] + ((q[0] - p[0]) * (s + 4)) / L;
      if (Math.max(x, x2) > SHIP.browFrom - 2) continue;
      holes.push([[s, 199], [s + 4, 199], [s + 4, 203], [s, 203]]);
    }
    portholes.push(...(await sidePlates(b, `Portholes ${k + 1}`, p, q, 0.8, holes)));
  }
  put("Portholes (amber)", portholes);

  // =================== Wings ===================
  const wings = await slab(b, "XY", "Wings", SHIP.wingLow, SHIP.wingTop, (p) => {
    p.loop(WING);
    p.loop(mirrorY(WING));
  });
  put("Wings (mid)", wings);
  const wingPlates: P2[][] = [];
  const wingStripe: P2[][] = [];
  const wingIn = inset(WING, 2);
  for (const [k, [y0, y1]] of ([[58, 80], [81, 102], [103, 124], [125, 147]] as const).entries()) {
    const piece = clipBox(wingIn, -400, 400, y0, y1);
    if (piece.length < 3) continue;
    (k === 2 ? wingStripe : wingPlates).push(piece, mirrorY(piece));
  }
  put("Wing plates (white)", await slab(b, "XY", "Wing plates", SHIP.wingTop, SHIP.wingTop + 1.5, (p) => wingPlates.forEach((w) => p.loop(w))));
  put("Wing stripes (orange)", await slab(b, "XY", "Wing stripes", SHIP.wingTop, SHIP.wingTop + 1.5, (p) => wingStripe.forEach((w) => p.loop(w))));

  // =================== Nacelles (both at once: drawn at y = ±170) ===================
  const NY = SHIP.nacelleY;
  const NZ = SHIP.nacelleZ;
  const both = (draw: (c: P2) => void) => {
    draw([NY, NZ]);
    draw([-NY, NZ]);
  };
  const segs: [number, number][] = [[-47, -34], [-72, -50], [-100, -75], [-160, -103]];
  for (const [i, [x0, x1]] of segs.entries()) {
    put("Nacelles (light)", await slab(b, "YZ", `Nacelle section ${i + 1}`, x0, x1, (p) => both((c) => octagon(p, c, SHIP.nacelleAcross))));
  }
  const rings: [number, number, string][] = [[-50, -47, "cyan"], [-75, -72, "blue"], [-103, -100, "violet"]];
  for (const [i, [x0, x1, colour]] of rings.entries()) {
    put(`Nacelle rings (${colour})`, await slab(b, "YZ", `Nacelle ring ${i + 1}`, x0, x1, (p) => both((c) => p.circle(c, SHIP.ringR))));
  }
  // The intake: a collar, then octagons stepping in to a red tip and a sensor ball.
  put("Nacelle collars (gunmetal)", await slab(b, "YZ", "Intake collar", -34, -30, (p) => both((c) => p.circle(c, 22.5))));
  put("Nacelle intakes (dark)", await slab(b, "YZ", "Intake cone 1", -30, -24, (p) => both((c) => octagon(p, c, 34))));
  put("Nacelle intakes (gunmetal)", await slab(b, "YZ", "Intake cone 2", -24, -19, (p) => both((c) => octagon(p, c, 26))));
  put("Nacelle tips (red)", await slab(b, "YZ", "Intake tip", -19, -15, (p) => both((c) => octagon(p, c, 16))));
  put("Nacelle sensors (plasma)", [b.sphere("Nacelle sensor", 8, [-11, NY, NZ]), b.sphere("Nacelle sensor", 8, [-11, -NY, NZ])]);
  // The exhaust: a collar, an engine bell (a ring), a glowing disc in it and a plasma ball.
  put("Nacelle collars (gunmetal)", await slab(b, "YZ", "Exhaust collar", -164, -160, (p) => both((c) => p.circle(c, SHIP.ringR))));
  put("Nacelle bells (dark)", await slab(b, "YZ", "Engine bell", -178, -164, (p) => both((c) => {
    p.circle(c, 23);
    p.circle(c, 16);
  }), withHoles));
  put("Nacelle glow (cyan)", await slab(b, "YZ", "Engine glow", -168, -164, (p) => both((c) => p.circle(c, 16))));
  put("Nacelle plasma (plasma)", [b.sphere("Nacelle plasma", 22, [-180, NY, NZ]), b.sphere("Nacelle plasma", 22, [-180, -NY, NZ])]);
  // Vents on each nacelle's outboard flat, and a fin on its top with a navigation light.
  const apothem = SHIP.nacelleAcross / 2;
  const ventsOn = (y0: number, y1: number) => async (name: string) =>
    slab(b, "XZ", name, y0, y1, (p) => {
      for (const [x0, x1] of segs) for (let x = x1 - 5; x - 5 > x0 + 2; x -= 7) p.rect([x - 4, NZ - 6], [x, NZ + 6]);
    });
  put("Nacelle vents (gunmetal)", await ventsOn(NY + apothem, NY + apothem + 1.5)("Nacelle vents"));
  put("Nacelle vents (gunmetal)", await ventsOn(-NY - apothem - 1.5, -NY - apothem)("Nacelle vents, other side"));
  const finTop = NZ + apothem;
  const fin: P2[] = [[-150, finTop], [-108, finTop], [-122, finTop + 29], [-142, finTop + 29]];
  put("Nacelle fins (white)", await slab(b, "XZ", "Nacelle fin", NY - 1.5, NY + 1.5, (p) => p.loop(fin)));
  put("Nacelle fins (white)", await slab(b, "XZ", "Nacelle fin, other side", -NY - 1.5, -NY + 1.5, (p) => p.loop(fin)));
  put("Port light (navred)", [b.sphere("Port light", 6, [-132, NY, finTop + 32])]);
  put("Starboard light (green)", [b.sphere("Starboard light", 6, [-132, -NY, finTop + 32])]);

  // =================== Main engines at the stern ===================
  const engineBlock = (await slab(b, "XY", "Engine block", 174, 194, (p) => p.rect([-215, -28], [-195, 28])))[0];
  const vents = await slab(b, "XY", "Engine vent cuts", 191, 200, (p) => {
    for (let x = -212; x < -197; x += 4) p.rect([x, -22], [x + 2, 22]);
  });
  await b.cut(engineBlock, vents, "Cut the engine block's vents");
  put("Engine block (gunmetal)", [engineBlock]);
  const EZ = 184;
  const engines: P2[] = [[-19, EZ], [0, EZ], [19, EZ]];
  put("Main engine collars (mid)", await slab(b, "YZ", "Main engine collars", -219, -215, (p) => engines.forEach((c) => p.circle(c, 8.5))));
  put("Main engine bells (dark)", await slab(b, "YZ", "Main engine bells", -229, -219, (p) => engines.forEach((c) => {
    p.circle(c, 9.25);
    p.circle(c, 6.5);
  }), withHoles));
  put("Main engine glow (flame)", await slab(b, "YZ", "Main engine glow", -222, -219, (p) => engines.forEach((c) => p.circle(c, 6.5))));
  put("Main engine plasma (amber)", engines.map((c) => b.sphere("Main engine plasma", 10, [-229, c[0], c[1]])));

  // =================== Bridge ===================
  put("Bridge (light)", await slab(b, "XY", "Bridge base", BRIDGE_Z.low, BRIDGE_Z.mid, (p) => p.loop(BRIDGE_LOW)));
  put("Bridge (white)", await slab(b, "XY", "Bridge", BRIDGE_Z.mid, BRIDGE_Z.top, (p) => p.loop(BRIDGE)));
  put("Bridge roof (gunmetal)", await slab(b, "XY", "Bridge roof", BRIDGE_Z.top, BRIDGE_Z.roof, (p) => p.loop(BRIDGE_ROOF)));
  // Windows on the five forward and side faces of the bridge, a pane per few mm with mullions between.
  const panes: string[] = [];
  const bridgeSides = BRIDGE.map((p, i): [P2, P2] => [p, BRIDGE[(i + 1) % BRIDGE.length]]).filter(([p, q]) => Math.max(p[0], q[0]) > 100);
  for (const [k, [p, q]] of bridgeSides.entries()) {
    const L = len(sub(q, p));
    const n = Math.max(1, Math.round(L / 7));
    panes.push(...(await sidePlates(b, `Bridge windows ${k + 1}`, p, q, 1, spans(L, n, 1.2, 1.2).map(([s0, s1]) => [[s0, 224], [s1, 224], [s1, 230], [s0, 230]]))));
  }
  put("Bridge windows (window)", panes);
  put("Bridge dome (white)", [b.sphere("Sensor dome", 14, [92, 0, BRIDGE_Z.roof + 7])]);
  put("Bridge mast (chrome)", await slab(b, "XY", "Bridge mast", BRIDGE_Z.roof, BRIDGE_Z.roof + 16, (p) => p.rect([73, -1], [75, 1])));
  put("Bridge beacon (navred)", [b.sphere("Bridge beacon", 5, [74, 0, BRIDGE_Z.roof + 18.5])]);

  // =================== Antenna array at the stern ===================
  put("Antenna deck (dark)", await slab(b, "XY", "Antenna deck", upperTop, upperTop + 6, (p) => p.rect([-178, -18], [-152, 18])));
  const deckTop = upperTop + 6;
  const masts: [number, number, number][] = [[-172, -12, 32], [-172, 12, 32], [-174, 0, 44], [-155, -13, 20], [-155, 13, 20], [-158, 0, 12]];
  for (const [i, [x, y, h]] of masts.entries()) {
    put("Antennas (chrome)", await slab(b, "XY", `Antenna ${i + 1}`, deckTop, deckTop + h, (p) => p.rect([x - 1, y - 1], [x + 1, y + 1])));
    // Beacon balls on the tall ones; the short middle one carries the dish's joint.
    if (i < 5) put(i === 2 ? "Antenna beacons (strobe)" : "Antenna beacons (navred)", [b.sphere("Antenna beacon", 5, [x, y, deckTop + h + 2.5])]);
  }
  const joint: [number, number, number] = [-158, 0, deckTop + 12 + 2.5];
  put("Dish joint (gunmetal)", [b.sphere("Dish joint", 5, joint)]);
  // The dish: a disc tilted 35° to look up and back, its underside's middle touching the joint ball's top.
  const tilt = 35;
  const dish = await slab(b, "XY", "Dish", 0, 1.5, (p) => {
    p.circle([0, 0], 10);
    p.circle([0, 0], 2.5);
  });
  // The disc spans z 0 to 1.5 round the z axis: turned about y by -35° its normal leans to -x; its underside's middle
  // stays at the origin, which goes 2.5 out from the joint ball's middle along that normal.
  const nx = -Math.sin((tilt * Math.PI) / 180);
  const nz = Math.cos((tilt * Math.PI) / 180);
  b.move(dish, "Tilt the dish", { turnY: -tilt, x: joint[0] + 2.5 * nx, y: joint[1], z: joint[2] + 2.5 * nz });
  put("Dish (white)", dish);

  // =================== Weapon pods and sensors under the wings ===================
  put("Weapon pods (gunmetal)", await slab(b, "XY", "Weapon pods", 170, SHIP.wingLow, (p) => {
    p.rect([-118, 112], [-100, 126]);
    p.rect([-118, -126], [-100, -112]);
  }));
  put("Weapon barrels (dark)", await slab(b, "YZ", "Weapon barrels", -100, -68, (p) => {
    for (const y of [114, 121, -117, -124]) p.rect([y, 172], [y + 3, 175]);
  }));
  put("Weapon muzzles (flame)", await slab(b, "YZ", "Weapon muzzles", -68, -66, (p) => {
    for (const y of [114, 121, -117, -124]) p.rect([y + 0.5, 172.5], [y + 2.5, 174.5]);
  }));
  put("Pod sensors (red)", [b.sphere("Pod sensor", 10, [-109, 119, 165]), b.sphere("Pod sensor", 10, [-109, -119, 165])]);
  put("Chin sensor (plasma)", [b.sphere("Chin sensor", 12, [88, 0, keel - 6])]);

  // =================== Landing legs ===================
  // Front pair under the keel, rear pair under the wings: a housing, a strut, a chrome piston and a hexagon foot.
  const F = SHIP.foot;
  const legs: [number, number, number, number][] = [
    [108, 13, keel, 12],
    [108, -13, keel, 12],
    [-125, 80, SHIP.wingLow, 14],
    [-125, -80, SHIP.wingLow, 14],
  ];
  const housings: [P2, P2, number, number][] = [];
  for (const [x, y, top, w] of legs) housings.push([[x - w / 2, y - w / 2], [x + w / 2, y + w / 2], top - 8, top]);
  put("Leg housings (dark)", await slab(b, "XY", "Front leg housings", keel - 8, keel, (p) => housings.slice(0, 2).forEach(([lo, hi]) => p.rect(lo, hi))));
  put("Leg housings (dark)", await slab(b, "XY", "Rear leg housings", SHIP.wingLow - 8, SHIP.wingLow, (p) => housings.slice(2).forEach(([lo, hi]) => p.rect(lo, hi))));
  put("Leg struts (mid)", await slab(b, "XY", "Front leg struts", F + 26, keel - 8, (p) => legs.slice(0, 2).forEach(([x, y]) => p.rect([x - 4, y - 4], [x + 4, y + 4]))));
  put("Leg struts (mid)", await slab(b, "XY", "Rear leg struts", F + 26, SHIP.wingLow - 8, (p) => legs.slice(2).forEach(([x, y]) => p.rect([x - 4.5, y - 4.5], [x + 4.5, y + 4.5]))));
  put("Leg pistons (chrome)", await slab(b, "XY", "Leg pistons", F + 6, F + 26, (p) => legs.forEach(([x, y]) => p.rect([x - 2.5, y - 2.5], [x + 2.5, y + 2.5]))));
  put("Leg feet (gunmetal)", await slab(b, "XY", "Leg feet", F, F + 6, (p) => legs.forEach(([x, y]) => p.hexagon([x, y], 20))));
  put("Leg lights (amber)", await slab(b, "XY", "Leg light bands", F + 18, F + 21, (p) => legs.forEach(([x, y]) => {
    p.rect([x - 4, y - 4], [x + 4, y + 4]);
    p.rect([x - 2.5, y - 2.5], [x + 2.5, y + 2.5]);
  }), withHoles));

  // =================== Nose bands: red and white bands lying on the nose's chamfer ===================
  // Drawn flat round the chamfer's top edge (x = 150) and turned down onto it about that edge: along the slope a
  // length u covers u·cos(slope) of plan, so each band's plan outline is stretched by 1 / cos(slope) to be drawn.
  const slope = Math.atan(SHIP.chamferDrop / (230 - SHIP.chamferFrom));
  const noseIn = inset([[SHIP.chamferFrom, -24], [230, 0], [SHIP.chamferFrom, 24]], 3);
  const stretched = (pl: P2[]) => pl.map((q): P2 => [SHIP.chamferFrom + (q[0] - SHIP.chamferFrom) / Math.cos(slope), q[1]]);
  for (const [name, x0, x1] of [["Nose band (red)", 156, 170], ["Nose band (white)", 173, 181], ["Nose band (red)", 184, 190]] as const) {
    const band = await b.part("XY", name.replace(/ \(.*/, ""), 1.2, (p) => p.loop(stretched(clipBox(noseIn, x0, x1, -50, 50))));
    b.move([band], `Lay ${name.replace(/ \(.*/, "").toLowerCase()} on the nose`, { turnY: (slope * 180) / Math.PI, pivotX: SHIP.chamferFrom, z: hullTop });
    put(name.replace("Nose band", "Nose bands"), [band]);
  }

  // =================== Shoulder turrets on the main hull's ledge round the upper hull ===================
  const turrets: [number, number][] = [80, 20, -40, -100].flatMap((x): [number, number][] => [[x, halfWidthAt(x) - 6], [x, -(halfWidthAt(x) - 6)]]);
  put("Turret bases (gunmetal)", await slab(b, "XY", "Turret bases", hullTop, hullTop + 3, (p) => turrets.forEach((c) => octagon(p, c, 7))));
  put("Turret heads (light)", turrets.map(([x, y]) => b.sphere("Turret head", 6, [x, y, hullTop + 6])));
  // Twin barrels pointing forward from each head, both sides' at one x in one sketch.
  for (const x of [80, 20, -40, -100]) {
    put("Turret barrels (dark)", await slab(b, "YZ", "Turret barrels", x + 3, x + 12, (p) => turrets.filter((t) => t[0] === x).forEach(([, y]) => {
      p.rect([y - 1.7, hullTop + 5.5], [y - 0.7, hullTop + 6.5]);
      p.rect([y + 0.7, hullTop + 5.5], [y + 1.7, hullTop + 6.5]);
    })));
  }

  // =================== Registry on the wings: dot-matrix letters on the second plate strip ===================
  const reg = (y: number) => dots(REGISTRY, [-118, y], 1.6);
  put("Wing registry (dark)", await slab(b, "XY", "Wing registry", SHIP.wingTop + 1.5, SHIP.wingTop + 2.1, (p) => {
    for (const [x, y] of [...reg(91.5), ...reg(-91.5)]) p.rect([x + 0.2, y + 0.2], [x + 1.4, y + 1.4]);
  }));

  // =================== Edge lights round the stand ===================
  put("Stand edge light (cyan)", await slab(b, "XY", "Stand tier edge light", 32, 33, (p) => {
    p.hexagon([sx, 0], A - 46);
    p.hexagon([sx, 0], A - 52);
  }, withHoles));
  put("Stand edge light (amber)", await slab(b, "XY", "Stand base edge light", 24, 25, (p) => {
    p.hexagon([sx, 0], A - 8);
    p.hexagon([sx, 0], A - 14);
  }, withHoles));

  // =================== Belly greebles ===================
  put("Belly greebles (gunmetal)", await slab(b, "XY", "Belly greebles", keel - 3, keel, (p) => {
    for (const [x, w] of [[30, 14], [55, 10], [76, 8], [-60, 16], [-84, 10], [-104, 12], [-140, 18]] as const) {
      p.rect([x - w / 2, 12], [x + w / 2, 22]);
      p.rect([x - w / 2, -22], [x + w / 2, -12]);
    }
  }));

  // =================== The pose: the whole ship turned nose up on the stand ===================
  const ship = Object.entries(groups).filter(([g]) => !/^(Stand|Nameplate)/.test(g)).flatMap(([, ids]) => ids);
  b.move(ship, "Pose the ship nose up", { turnY: -SHIP.pitch, pivotX: sx, pivotZ: keel });

  b.doc = paintShip(b.doc, groups);
  return { builder: b, groups };
}

/** The project file shipped as Insert ▾'s Starship (workspaces/design/src/samples/starship.spindle). */
export async function shipProject(b: Builder): Promise<string> {
  const project = emptyProject("Starship Spindle-1 on its stand");
  return projectToJson({ ...project, workspaces: { ...project.workspaces, design: b.doc } });
}

