// A Christmas gingerbread house showpiece (Ben, 2026-12-12), built through Design's real timeline the way the robot
// arm is (demo-robot.ts): every sketch drawn by the sketch tools' own calls, every body an extrude, Sphere, Move,
// Mirror, Pattern or Combine the app itself makes, each one built and checked by the real kernel. Nothing is drawn by
// hand into the file and nothing is imported as a mesh.
//
// On a round cake board under a blanket of snow: gingerbread walls with a door, four-pane windows glowing with
// candy glass, icing frames, sills and piped dots, a roof under lumpy snow with a scalloped icing trim, icicles along
// both eaves, a brick chimney with icing mortar and a snow cap, gumdrops along the ridge, Christmas lights on the
// roofline, a wreath with a bow and berries, striped candy canes by the door, a path of candy stepping stones, two
// trees with baubles and a star, presents, a gingerbread man and a snowman.
//
// What the kernel can do today shaped it: only flat solids and balls take part in booleans, so the one Combine is
// the gumdrop (a ball with its bottom cut flat); everything else is extrudes of lines and arcs and Sphere presets,
// each body touching its neighbours rather than joined to them (big Joins are slow), and each in its own colour.
// Node-only, like node-kernel.ts.

import { emptyProject, projectToJson, type KernelCalls, type SketchRegion } from "@fission/core";
import { Builder, deg, polar, type P2, type Pen, type Plane } from "./robot-builder.ts";
import { setBodyColour } from "../../../workspaces/design/src/body-colour.ts";
import type { DesignDocument } from "../../../workspaces/design/src/document.ts";

// --- the house's key sizes (mm): z up, the front faces -y ---

export const HOUSE = {
  /** Top of the snow on the board: where everything stands. */
  ground: 10,
  /** Half the house's width (x) and depth (y), walls' outer faces. */
  halfW: 80,
  halfD: 60,
  /** Wall thickness. */
  wall: 8,
  /** Eave and ridge heights above the ground (the roof's underside). */
  eave: 100,
  ridge: 170,
  /** Roof slab thickness (square to the slope) and how far it runs past the wall along the slope. */
  roof: 9,
  overhang: 22,
  /** Half the roof's length along y. */
  roofHalfY: 76,
  /** Snow on the roof, measured straight up from the roof's top. */
  snow: 8,
} as const;

const G = HOUSE.ground;
const W = HOUSE.halfW;
/** The roof's slope: run 80 over rise 70. */
const RUN = HOUSE.halfW;
const RISE = HOUSE.ridge - HOUSE.eave;
const SLOPE_LEN = Math.hypot(RUN, RISE);
const COS = RUN / SLOPE_LEN;
const SIN = RISE / SLOPE_LEN;

/** The left roof's underside height at x (x from -W outward to 0 at the ridge, and beyond -W along the overhang). */
export const underside = (x: number) => G + HOUSE.eave + ((x + W) * RISE) / RUN;
/** The left roof's top height at x: the underside raised by the slab's thickness measured straight up. */
export const roofTop = (x: number) => underside(x) + HOUSE.roof / COS;
/** The left roof snow's straight top (before its lumps). */
export const snowTop = (x: number) => roofTop(x) + HOUSE.snow;
/** The left roof's lowest corner (the eave's underside edge) and the corner square above it on the top. */
export const EAVE_LOW: P2 = [-W - HOUSE.overhang * COS, G + HOUSE.eave - HOUSE.overhang * SIN];
export const EAVE_TOP: P2 = [EAVE_LOW[0] - HOUSE.roof * SIN, EAVE_LOW[1] + HOUSE.roof * COS];
/** Where the snow on the roof starts, back from the eave's top corner. */
const SNOW_FROM = -98;
/** The ridge cap's half width and its flat top's height. */
const CAP_HALF = 16;
export const CAP_TOP = snowTop(0) + 5;
/** The chimney: across x on the left roof, along y, and its top. */
const CHIMNEY = { x0: -52, x1: -30, y0: 10, y1: 34, top: 215 } as const;

// --- colours (step 66b): each group's name ends with its colour in brackets ---

/** The colour each group's bracketed word stands for. */
export const HOUSE_COLOURS: Readonly<Record<string, string>> = {
  ginger: "#b06a34",
  toast: "#8a4f24",
  chocolate: "#4a2a17",
  icing: "#fbfaf4",
  snow: "#eef3fa",
  ice: "#d6ecfb",
  glow: "#ffc04a",
  red: "#d7263d",
  green: "#2e9e4f",
  pine: "#1d6b3c",
  yellow: "#f6cf16",
  gold: "#e8b923",
  blue: "#2f6fdb",
  purple: "#7b4fc9",
  pink: "#ec6fa8",
  orange: "#f28c28",
  silver: "#c4c8cc",
  brick: "#a8432c",
  coal: "#2b2b2e",
  bark: "#5c3a1e",
};

/** A group's colour from the word in brackets at the end of its name ("Walls (ginger)"); refused when there is none or it is unknown. */
export function houseColour(group: string): string {
  const word = /\((\w+)\)$/.exec(group)?.[1];
  const hex = word === undefined ? undefined : HOUSE_COLOURS[word];
  if (hex === undefined) throw new Error(`group "${group}" names no known colour`);
  return hex;
}

/** The design with every group's bodies given the group's colour, through Design's own Colour edit. */
export function paintHouse(doc: DesignDocument, groups: Readonly<Record<string, readonly string[]>>): DesignDocument {
  let d = doc;
  for (const [group, ids] of Object.entries(groups)) for (const id of ids) d = setBodyColour(d, id, houseColour(group));
  return d;
}

// --- outlines made of single lines and arcs ---

/** A line, or an arc anticlockwise from `a` to `b` round `c`. */
export type Seg = { a: P2; b: P2; c?: P2 };

const sub = (p: P2, q: P2): P2 => [p[0] - q[0], p[1] - q[1]];
const add = (p: P2, q: P2): P2 => [p[0] + q[0], p[1] + q[1]];
const mul = (p: P2, k: number): P2 => [p[0] * k, p[1] * k];

/**
 * The arc from `p` to `q` bulging `b` out on the right of the way from p to q, as an anticlockwise arc (from p to q
 * when the right is outward, so its centre lies on the left).
 */
export function bulgeRight(p: P2, q: P2, b: number): Seg {
  const d = sub(q, p);
  const c = Math.hypot(d[0], d[1]);
  const r = (c * c) / 4 + b * b;
  const radius = r / (2 * b);
  const right: P2 = [d[1] / c, -d[0] / c];
  const mid = mul(add(p, q), 0.5);
  return { a: p, b: q, c: sub(mid, mul(right, radius - b)) };
}

/** The same arc bulging on the left of p → q: drawn anticlockwise from q to p. */
export const bulgeLeft = (p: P2, q: P2, b: number): Seg => bulgeRight(q, p, b);

/** Draws every segment. */
function drawSegs(pen: Pen, segs: readonly Seg[]): void {
  for (const s of segs) {
    if (s.c === undefined) pen.line(s.a, s.b);
    else pen.arc(s.a, s.b, s.c);
  }
}

/** Segments through the points, closed. */
const polySegs = (pts: readonly P2[]): Seg[] => pts.map((a, i) => ({ a, b: pts[(i + 1) % pts.length] }));

/** The segments mirrored across x = 0 (an anticlockwise arc stays anticlockwise by swapping its ends). */
export const mirrorX = (segs: readonly Seg[]): Seg[] =>
  segs.map((s) => {
    const m = (p: P2): P2 => [-p[0], p[1]];
    return s.c === undefined ? { a: m(s.a), b: m(s.b) } : { a: m(s.b), b: m(s.a), c: m(s.c) };
  });

/** A steady "random" number in [0, 1) from i, the same every run. */
const jitter = (i: number) => {
  const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
};

/** Keeps the region with holes in it (a wall or frame), not the islands that fill its holes. */
const withHoles = (r: SketchRegion) => r.holes.length > 0;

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

// --- the pieces' outlines (each in its sketch's own 2D: XZ is (x, z), YZ is (y, z), XY is (x, y)) ---

/** The front and back walls' outline: a box under a gable. */
const gable = (): P2[] => [[-W, G], [W, G], [W, G + HOUSE.eave], [0, G + HOUSE.ridge], [-W, G + HOUSE.eave]];

/** The door's opening: 34 wide, its round top 69 above the ground. */
const DOOR = { half: 17, spring: 52 } as const;
const doorSegs = (half: number, base: number): Seg[] => {
  const top = G + DOOR.spring;
  const c: P2 = [0, top];
  return [
    { a: [-half, base], b: [half, base] },
    { a: [half, base], b: [half, top] },
    { a: [half, top], b: [0, top + half], c },
    { a: [0, top + half], b: [-half, top], c },
    { a: [-half, top], b: [-half, base] },
  ];
};

/** A window's square opening round `m`, `s` across. */
const square = (m: P2, s: number): P2[] => [[m[0] - s / 2, m[1] - s / 2], [m[0] + s / 2, m[1] - s / 2], [m[0] + s / 2, m[1] + s / 2], [m[0] - s / 2, m[1] + s / 2]];

/** A four-pane window frame: a square `outer` across round `m`, its four panes cut out by a cross `bar` wide inside `inner`. */
function paneFrame(pen: Pen, m: P2, outer: number, inner: number, bar: number): void {
  pen.loop(square(m, outer));
  const pane = (inner - bar) / 2;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) pen.loop(square([m[0] + (sx * (bar + pane)) / 2, m[1] + (sy * (bar + pane)) / 2], pane));
}

/** The front windows' middles (XZ) and the side windows' middles (YZ). */
const FRONT_WINDOWS: P2[] = [[-50, G + 55], [50, G + 55]];
const SIDE_WINDOWS: P2[] = [[-26, G + 55], [26, G + 55]];
const WINDOW = 30;

/** The left roof slab: from the eave's underside to the ridge, up through its thickness, back to the eave's top. */
const roofSlab = (): P2[] => [EAVE_LOW, [0, underside(0)], [0, roofTop(0)], EAVE_TOP];

/** Where the snow's lumps meet the roof (x), from the eave end to the ridge; the chimney stands between -52 and -30. */
const LUMPS = [SNOW_FROM, -84, -70, CHIMNEY.x0, CHIMNEY.x1, -CAP_HALF];

/**
 * The left roof's snow between x = `from` and `to` (both on LUMPS or 0): along the roof's top, straight up at each
 * end, back over the lumps (straight under the ridge cap).
 */
function snowSegs(from: number, to: number): Seg[] {
  const segs: Seg[] = [{ a: [from, roofTop(from)], b: [to, roofTop(to)] }, { a: [to, roofTop(to)], b: [to, snowTop(to)] }];
  const xs = [...LUMPS, 0].filter((x) => x >= from && x <= to);
  for (let i = xs.length - 1; i > 0; i--) {
    const p: P2 = [xs[i], snowTop(xs[i])];
    const q: P2 = [xs[i - 1], snowTop(xs[i - 1])];
    // Going down the slope (towards -x) the outside, up and away from the roof, is on the right.
    segs.push(xs[i] === 0 ? { a: p, b: q } : bulgeRight(p, q, 2 + 1.5 * jitter(i)));
  }
  segs.push({ a: [from, snowTop(from)], b: [from, roofTop(from)] });
  return segs;
}

/** The ridge cap of icing on the snow: its underside the two snows' straight tops, its top flat. */
const ridgeCap = (): P2[] => [[-CAP_HALF, snowTop(-CAP_HALF)], [0, snowTop(0)], [CAP_HALF, snowTop(-CAP_HALF)], [CAP_HALF, CAP_TOP], [-CAP_HALF, CAP_TOP]];

/** The gable's icing trim: over both roof slabs' end faces, with scallops hanging under the roof's underside. */
function trimSegs(): Seg[] {
  const segs: Seg[] = [];
  const pts: P2[] = [];
  // Nine scallops from the eave to 8 mm short of the ridge (the two sides' last scallops would cross there), then the
  // plain underside to the ridge.
  const n = 9;
  const end = -8;
  for (let i = 0; i <= n; i++) {
    const x = EAVE_LOW[0] + ((end - EAVE_LOW[0]) * i) / n;
    pts.push([x, underside(x)]);
  }
  const left: Seg[] = [{ a: [0, roofTop(0)], b: EAVE_TOP }, { a: EAVE_TOP, b: EAVE_LOW }];
  // Up the underside from the eave to the ridge, the scallops hang below: on the right of the way.
  for (let i = 0; i < n; i++) left.push(bulgeRight(pts[i], pts[i + 1], 4.5));
  left.push({ a: pts[n], b: [0, underside(0)] });
  segs.push(...left, ...mirrorX(left));
  return segs;
}

/** The eave's icicles (YZ): a straight top under the roof's edge, a row of points of steady "random" lengths. */
function icicles(top: number): P2[] {
  const half = 74;
  const n = 24;
  const w = (2 * half) / n;
  const pts: P2[] = [[-half, top], [half, top]];
  for (let i = n - 1; i >= 0; i--) {
    pts.push([-half + (i + 0.5) * w, top - 5 - 11 * jitter(i + 100)]);
    if (i > 0) pts.push([-half + i * w, top - 2]);
  }
  return pts;
}

/** A gumdrop-coloured candy cane (XZ): a striped shaft from the ground and a hook to the right; its stripes. */
function caneStripes(x0: number): { white: Seg[][]; red: Seg[][] } {
  const r = 3.5;
  const xl = x0 - r;
  const xr = x0 + r;
  const top = G + 70;
  const pieces: Seg[][] = [];
  const cuts = [0, ...Array.from({ length: 8 }, (_, i) => 8 * (i + 1))];
  const lean = 4;
  for (let i = 0; i < cuts.length; i++) {
    const lo = i === 0 ? [G, G] : [G + cuts[i], G + cuts[i] + lean];
    const hi = i + 1 < cuts.length ? [G + cuts[i + 1], G + cuts[i + 1] + lean] : [top, top];
    pieces.push(polySegs([[xl, lo[0]], [xr, lo[1]], [xr, hi[1]], [xl, hi[0]]]));
  }
  const c: P2 = [x0 + 9, top];
  const ro = 9 + r;
  const ri = 9 - r;
  const angles = Array.from({ length: 8 }, (_, i) => deg(180 - (220 * i) / 7));
  for (let i = 0; i + 1 < angles.length; i++) {
    const [a0, a1] = [angles[i], angles[i + 1]];
    pieces.push([
      { a: polar(c, ro, a1), b: polar(c, ro, a0), c },
      { a: polar(c, ro, a0), b: polar(c, ri, a0) },
      { a: polar(c, ri, a1), b: polar(c, ri, a0), c },
      { a: polar(c, ri, a1), b: polar(c, ro, a1) },
    ]);
  }
  return { white: pieces.filter((_, i) => i % 2 === 0), red: pieces.filter((_, i) => i % 2 === 1) };
}

/** A star of `n` points round `c`, `r` out and `inner` in, its first point at `turn` degrees. */
const star = (c: P2, r: number, inner: number, n: number, turn = 90): P2[] =>
  Array.from({ length: 2 * n }, (_, i) => polar(c, i % 2 === 0 ? r : inner, deg(turn + (180 * i) / n)));

/** The gingerbread man's outline round his middle (XZ, standing on z = -7): head, arms, legs, all rounded. */
function manSegs(): Seg[] {
  const head: P2 = [0, 31];
  const neck = 31 - Math.sqrt(64 - 9);
  const right: Seg[] = [
    { a: [3, neck], b: [6, 22] },
    { a: [6, 22], b: [16, 20] },
    { a: [16, 14], b: [19, 17], c: [16, 17] },
    { a: [19, 17], b: [16, 20], c: [16, 17] },
    { a: [16, 14], b: [7, 14] },
    { a: [7, 14], b: [8, 6] },
    { a: [8, 6], b: [11, -4] },
    { a: [5, -4], b: [8, -7], c: [8, -4] },
    { a: [8, -7], b: [11, -4], c: [8, -4] },
    { a: [5, -4], b: [0, 2] },
  ];
  return [{ a: [3, neck], b: [-3, neck], c: head }, ...right, ...mirrorX(right)];
}

/** An icing heart round `m` (about 12 wide). */
function heartSegs(m: P2): Seg[] {
  const at = (p: P2): P2 => [m[0] + p[0], m[1] + p[1]];
  const top = 2 + Math.sqrt(3.2 * 3.2 - 9);
  const lo: P2 = [-3 - 3.2 * Math.cos(deg(30)), 2 - 3.2 * Math.sin(deg(30))];
  const ro: P2 = [-lo[0], lo[1]];
  return [
    { a: at([0, -6]), b: at(lo) },
    // Over the top of each lobe: clockwise, so drawn anticlockwise the other way.
    { a: at([0, top]), b: at(lo), c: at([-3, 2]) },
    { a: at(ro), b: at([0, top]), c: at([3, 2]) },
    { a: at(ro), b: at([0, -6]) },
  ];
}

/** The gingerbread house's design, built and checked on the real kernel, and its bodies by colour group. */
export async function houseDesign(kernel: KernelCalls): Promise<{ builder: Builder; groups: Record<string, string[]> }> {
  const b = new Builder(kernel);
  const groups: Record<string, string[]> = {};
  const add = (group: string, ids: readonly string[]) => (groups[group] = [...(groups[group] ?? []), ...ids]);
  const yF = -HOUSE.halfD; // the front wall's outer face
  const yB = HOUSE.halfD;

  // ---------- Cake board and its blanket of snow ----------
  add("Cake board (silver)", await slab(b, "XY", "Cake board", 0, 6, (p) => p.circle([0, 0], 210)));
  const blanket = Array.from({ length: 60 }, (_, i): P2 => polar([0, 0], 200 + 5 * Math.sin(5 * deg(6 * i)) + 3 * Math.sin(11 * deg(6 * i) + 1), deg(6 * i)));
  add("Snow blanket (snow)", await slab(b, "XY", "Snow blanket", 6, G, (p) => p.loop(blanket)));

  // ---------- Walls: the front with a door and two windows, the back with a round window, two sides ----------
  add("Walls (ginger)", await slab(b, "XZ", "Front wall", yF, yF + HOUSE.wall, (p) => {
    // The gable's outline goes in round the door (the door's sides and top, not its foot).
    const [, ...door] = doorSegs(DOOR.half, G);
    const [, ...rest] = polySegs(gable());
    drawSegs(p, [{ a: [-W, G], b: [-DOOR.half, G] }, ...door, { a: [DOOR.half, G], b: [W, G] }, ...rest]);
    for (const m of FRONT_WINDOWS) p.loop(square(m, WINDOW));
  }, withHoles));
  const round: P2 = [0, G + 122];
  add("Walls (ginger)", await slab(b, "XZ", "Back wall", yB - HOUSE.wall, yB, (p) => {
    p.loop(gable());
    p.circle(round, 14);
  }, withHoles));
  const sideWall = await slab(b, "YZ", "Left wall", -W, -W + HOUSE.wall, (p) => {
    p.rect([-HOUSE.halfD + HOUSE.wall, G], [HOUSE.halfD - HOUSE.wall, G + HOUSE.eave]);
    for (const m of SIDE_WINDOWS) p.loop(square(m, WINDOW));
  }, withHoles);

  // ---------- Windows: candy glass in the middle of the wall, an icing frame with a cross, a sill ----------
  add("Candy glass (glow)", await slab(b, "XZ", "Front window glass", yF + 2, yF + 6, (p) => {
    for (const m of FRONT_WINDOWS) p.loop(square(m, WINDOW));
  }));
  add("Window frames (icing)", await slab(b, "XZ", "Front window frames", yF - 2.5, yF, (p) => {
    for (const m of FRONT_WINDOWS) paneFrame(p, m, WINDOW + 6, WINDOW, 3);
  }, withHoles));
  add("Window sills (toast)", await slab(b, "XZ", "Front window sills", yF - 6, yF, (p) => {
    for (const m of FRONT_WINDOWS) p.rect([m[0] - 20, m[1] - 22], [m[0] + 20, m[1] - 18]);
  }));
  const sideGlass = await slab(b, "YZ", "Side window glass", -W + 2, -W + 6, (p) => {
    for (const m of SIDE_WINDOWS) p.loop(square(m, WINDOW));
  });
  const sideFrames = await slab(b, "YZ", "Side window frames", -W - 2.5, -W, (p) => {
    for (const m of SIDE_WINDOWS) paneFrame(p, m, WINDOW + 6, WINDOW, 3);
  }, withHoles);
  const sideSills = await slab(b, "YZ", "Side window sills", -W - 6, -W, (p) => {
    for (const m of SIDE_WINDOWS) p.rect([m[0] - 20, m[1] - 22], [m[0] + 20, m[1] - 18]);
  });
  add("Candy glass (glow)", await slab(b, "XZ", "Round window glass", yB - 6, yB - 2, (p) => p.circle(round, 14)));
  add("Window frames (icing)", await slab(b, "XZ", "Round window frame", yB, yB + 2.5, (p) => {
    p.circle(round, 17);
    // Four quarter panes, a cross 3 wide between them.
    for (let k = 0; k < 4; k++) {
      const t = deg(90 * k);
      const rot = (q: P2): P2 => [round[0] + q[0] * Math.cos(t) - q[1] * Math.sin(t), round[1] + q[0] * Math.sin(t) + q[1] * Math.cos(t)];
      const far = Math.sqrt(14 * 14 - 1.5 * 1.5);
      p.line(rot([1.5, 1.5]), rot([far, 1.5]));
      p.arc(rot([far, 1.5]), rot([1.5, far]), round);
      p.line(rot([1.5, far]), rot([1.5, 1.5]));
    }
  }, withHoles));

  // ---------- The door: chocolate, an icing heart, a round knob, an icing arch round it and a step ----------
  add("Door (chocolate)", await slab(b, "XZ", "Door", yF + 2, yF + 6, (p) => drawSegs(p, doorSegs(DOOR.half, G))));
  add("Door heart (pink)", await slab(b, "XZ", "Door heart", yF + 0.5, yF + 2, (p) => drawSegs(p, heartSegs([0, G + 48]))));
  add("Door knob (gold)", [b.sphere("Door knob", 5, [10, yF + 2 - 2.5, G + 32])]);
  add("Door step (toast)", await slab(b, "XY", "Door step", G, G + 4, (p) => p.rect([-24, yF - 14], [24, yF])));
  add("Door arch (icing)", await slab(b, "XZ", "Door arch", yF - 2.5, yF, (p) => {
    const top = G + DOOR.spring;
    const base = G + 4;
    p.path([21, base], [
      { line: [21, top] },
      { arc: [0, top + 21], centre: [0, top] },
      { arc: [-21, top], centre: [0, top] },
      { line: [-21, base] },
      { line: [-17, base] },
      { line: [-17, top] },
      { cw: [0, top + 17], centre: [0, top] },
      { cw: [17, top], centre: [0, top] },
      { line: [17, base] },
      { line: [21, base] },
    ]);
  }));

  // ---------- Corner beads of icing and piped dots along the front's foot ----------
  add("Corner beads (icing)", await slab(b, "XY", "Corner beads", G, G + 95, (p) => {
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) p.rect([sx * W, sy * HOUSE.halfD], [sx * (W + 4), sy * (HOUSE.halfD + 4)]);
  }));
  const dot = b.sphere("Piped dot", 6, [-74, yF - 3, G + 3]);
  const dots = b.pattern([dot], "Piped dots along the front", { kind: "linear", direction: "X", spacing: 8.8, count: 6, join: false });
  const leftDots = [dot, ...(await b.bodiesOf(dots))];

  // ---------- Roof: two slabs, lumpy snow (split round the chimney), an icing ridge cap with gumdrops ----------
  const roofHalf = HOUSE.roofHalfY;
  const leftRoof = await slab(b, "XZ", "Left roof", -roofHalf, roofHalf, (p) => p.loop(roofSlab()));
  add("Roof (toast)", [...leftRoof, ...b.mirror(leftRoof, "YZ", "Right roof")]);
  const fullSnow = snowSegs(SNOW_FROM, 0);
  const snow: string[] = [];
  snow.push(...(await slab(b, "XZ", "Roof snow front", -roofHalf, CHIMNEY.y0, (p) => drawSegs(p, fullSnow))));
  snow.push(...(await slab(b, "XZ", "Roof snow by the chimney", CHIMNEY.y0, CHIMNEY.y1, (p) => {
    drawSegs(p, snowSegs(SNOW_FROM, CHIMNEY.x0));
    drawSegs(p, snowSegs(CHIMNEY.x1, 0));
  })));
  snow.push(...(await slab(b, "XZ", "Roof snow back", CHIMNEY.y1, roofHalf, (p) => drawSegs(p, fullSnow))));
  snow.push(...(await slab(b, "XZ", "Right roof snow", -roofHalf, roofHalf, (p) => drawSegs(p, mirrorX(fullSnow)))));
  add("Roof snow (snow)", snow);
  add("Ridge cap (icing)", await slab(b, "XZ", "Ridge cap", -roofHalf, roofHalf, (p) => p.loop(ridgeCap())));

  // A gumdrop: a ball 16 across with its bottom 5 cut flat (the one Combine), patterned along the ridge.
  const drop = b.sphere("Gumdrop", 16, [0, 0, 8]);
  const cutter = await b.part("XY", "Gumdrop base cut", 5, (p) => p.rect([-10, -10], [10, 10]));
  await b.cut(drop, [cutter], "Cut gumdrop base flat");
  b.move([drop], "Set gumdrop on the ridge", { y: -66.5, z: CAP_TOP - 5 });
  const drops = [drop, ...(await b.bodiesOf(b.pattern([drop], "Gumdrops along the ridge", { kind: "linear", direction: "Y", spacing: 19, count: 8, join: false })))];
  const dropColours = ["red", "green", "yellow", "purple", "orange", "pink", "red", "green"];
  drops.forEach((d, i) => add(`Gumdrops (${dropColours[i]})`, [d]));

  // ---------- Chimney: brick red on the left roof, icing mortar on its front, a cap and its snow ----------
  const { x0, x1, y0, y1, top } = CHIMNEY;
  add("Chimney (brick)", await slab(b, "XZ", "Chimney", y0, y1, (p) => p.loop([[x0, roofTop(x0)], [x1, roofTop(x1)], [x1, top], [x0, top]])));
  add("Chimney cap (toast)", await slab(b, "XZ", "Chimney cap", y0 - 3, y1 + 3, (p) => p.rect([x0 - 3, top], [x1 + 3, top + 6])));
  add("Chimney snow (snow)", await slab(b, "XZ", "Chimney snow", y0 - 3, y1 + 3, (p) => {
    const l: P2 = [x0 - 3, top + 11];
    const m: P2 = [(x0 + x1) / 2, top + 11];
    const r: P2 = [x1 + 3, top + 11];
    drawSegs(p, [{ a: [x0 - 3, top + 6], b: [x1 + 3, top + 6] }, { a: [x1 + 3, top + 6], b: r }, bulgeRight(r, m, 3), bulgeRight(m, l, 2.5), { a: l, b: [x0 - 3, top + 6] }]);
  }));
  add("Chimney mortar (icing)", await slab(b, "XZ", "Chimney mortar", y0 - 1, y0, (p) => {
    const lo = 180;
    p.rect([x0, lo], [x1, top]);
    const gap = 1.5;
    const brick = (x1 - x0 - 3 * gap) / 2;
    const half = (x1 - x0 - 4 * gap - brick) / 2;
    for (let row = 0, z = top - gap; z - 5 > lo + gap; row++, z -= 5 + gap) {
      const widths = row % 2 === 0 ? [brick, brick] : [half, brick, half];
      let x = x0 + gap;
      for (const w of widths) {
        p.rect([x, z - 5], [x + w, z]);
        x += w + gap;
      }
    }
  }, withHoles));

  // ---------- The gables' icing trim with scallops, and Christmas lights along it ----------
  const trim = await slab(b, "XZ", "Gable trim", -roofHalf - 2, -roofHalf, (p) => drawSegs(p, trimSegs()));
  add("Gable trim (icing)", [...trim, ...b.mirror(trim, "XZ", "Back gable trim")]);
  const lightColours = ["red", "green", "yellow", "blue", "red"];
  for (let i = 0; i < 5; i++) {
    const t = 15 + 25 * i;
    const onSlope: P2 = [EAVE_LOW[0] + t * COS - (HOUSE.roof / 2) * SIN, EAVE_LOW[1] + t * SIN + (HOUSE.roof / 2) * COS];
    for (const sx of [-1, 1]) add(`Lights (${lightColours[sx < 0 ? i : 4 - i]})`, [b.sphere("Christmas light", 5.2, [sx * onSlope[0], -roofHalf - 2 - 2.6, onSlope[1]])]);
  }

  // ---------- Icicles under both eaves ----------
  const leftIcicles = await slab(b, "YZ", "Icicles", EAVE_LOW[0], EAVE_LOW[0] + 4, (p) => p.loop(icicles(EAVE_LOW[1])));

  // ---------- The left side's kit mirrored to the right ----------
  const leftKit = [...sideWall, ...sideGlass, ...sideFrames, ...sideSills, ...leftIcicles];
  const rightKit = b.mirror(leftKit, "YZ", "Right side");
  const kit = (i: number) => [leftKit[i], rightKit[i]];
  let k = 0;
  add("Walls (ginger)", kit(k++));
  for (let i = 0; i < sideGlass.length; i++) add("Candy glass (glow)", kit(k++));
  for (let i = 0; i < sideFrames.length; i++) add("Window frames (icing)", kit(k++));
  for (let i = 0; i < sideSills.length; i++) add("Window sills (toast)", kit(k++));
  add("Icicles (ice)", kit(k++));

  // ---------- Wreath in the front gable: a leafy ring, a red bow, three berries ----------
  const wc: P2 = [0, G + 120];
  add("Wreath (pine)", await slab(b, "XZ", "Wreath", yF - 4, yF, (p) => {
    p.loop(Array.from({ length: 36 }, (_, i) => polar(wc, i % 2 === 0 ? 22 : 19, deg(10 * i))));
    p.circle(wc, 12);
  }, withHoles));
  add("Wreath bow (red)", await slab(b, "XZ", "Wreath bow", yF - 6, yF - 4, (p) => {
    const m: P2 = [wc[0], wc[1] - 17];
    p.loop(([[-14, -6], [-3, -2], [3, -2], [14, -6], [14, 6], [3, 2], [-3, 2], [-14, 6]] as P2[]).map((q) => add2(m, q)));
  }));
  for (const a of [50, 90, 130]) {
    const at = polar(wc, 17, deg(a));
    add("Berries (red)", [b.sphere("Berry", 5, [at[0], yF - 4 - 2.5, at[1]])]);
  }

  // ---------- Candy canes either side of the door, the left one mirrored ----------
  const cane = caneStripes(-32);
  const caneWhite = await slab(b, "XZ", "Candy cane white", yF - 14, yF - 7, (p) => cane.white.forEach((s) => drawSegs(p, s)));
  const caneRed = await slab(b, "XZ", "Candy cane red", yF - 14, yF - 7, (p) => cane.red.forEach((s) => drawSegs(p, s)));
  const otherCane = b.mirror([...caneWhite, ...caneRed], "YZ", "Other candy cane");
  add("Candy cane stripes (icing)", [...caneWhite, ...otherCane.slice(0, caneWhite.length)]);
  add("Candy cane stripes (red)", [...caneRed, ...otherCane.slice(caneWhite.length)]);
  const rightDots = b.mirror(leftDots, "YZ", "Piped dots, other side");
  add("Piped dots (icing)", [...leftDots, ...rightDots]);

  // ---------- A path of candy stepping stones from the step to the board's edge ----------
  const stones = await slab(b, "XY", "Stepping stones", G, G + 2, (p) => {
    for (let i = 0; i < 5; i++) p.circle([i % 2 === 0 ? -4 : 4, yF - 26 - 20 * i], 9);
  });
  const stoneColours = ["pink", "yellow", "green", "pink", "yellow"];
  stones.forEach((s, i) => add(`Stepping stones (${stoneColours[i]})`, [s]));

  // ---------- Two Christmas trees: a trunk, four star tiers, baubles, a gold star; the left one mirrored ----------
  const tc: P2 = [-135, -45];
  const trunk = await slab(b, "XY", "Tree trunk", G, G + 12, (p) => p.circle(tc, 6));
  const tiers: string[] = [];
  const sizes = [34, 27, 20, 12];
  for (let i = 0; i < 4; i++) {
    const z = G + 12 + 14 * i;
    tiers.push(...(await slab(b, "XY", `Tree tier ${i + 1}`, z, z + (i === 3 ? 12 : 14), (p) => p.loop(star(tc, sizes[i], sizes[i] * 0.62, 8, i % 2 === 0 ? 0 : 22.5)))));
  }
  const treeStar = await slab(b, "XZ", "Tree star", -45 - 1.5, -45 + 1.5, (p) => p.loop(star([tc[0], G + 66 + 9], 9, 4, 5, -90)));
  const baubles: string[][] = [];
  for (const [i, r] of [[0, 28], [1, 22]] as const) {
    // On top of a tier, in its points' directions, where the next tier (turned half a point) leaves it bare.
    const at = polar(tc, r, deg(i % 2 === 0 ? 0 : 22.5));
    const z = G + 12 + 14 * (i + 1) + 2.5;
    const one = b.sphere("Bauble", 5, [at[0], at[1], z]);
    const ring = b.pattern([one], "Baubles round the tree", { kind: "circular", axis: "Z", centre: [tc[0], tc[1], 0], count: 8, angle: 360, join: false });
    baubles.push([one, ...(await b.bodiesOf(ring))]);
  }
  const tree = [...trunk, ...tiers, ...treeStar, ...baubles[0], ...baubles[1]];
  const tree2 = b.mirror(tree, "YZ", "Other tree");
  const both = (ids: readonly string[]) => ids.flatMap((id) => [id, tree2[tree.indexOf(id)]]);
  add("Tree trunks (bark)", both(trunk));
  add("Tree tiers (pine)", both(tiers));
  add("Tree stars (gold)", both(treeStar));
  add("Baubles (red)", both(baubles[0]));
  add("Baubles (gold)", both(baubles[1]));

  // ---------- Presents under the left tree: a box, a ribbon cross on top and a ribbon down each side ----------
  for (const [m, s, h, box, ribbon] of [[[-108, -100], 18, 14, "red", "gold"], [[-82, -118], 14, 11, "blue", "icing"]] as const) {
    const [cx, cy] = m;
    const r = 2;
    add(`Presents (${box})`, await slab(b, "XY", "Present", G, G + h, (p) => p.rect([cx - s / 2, cy - s / 2], [cx + s / 2, cy + s / 2])));
    const ribbons: string[] = [];
    ribbons.push(...(await slab(b, "XY", "Ribbon on top", G + h, G + h + 1, (p) => p.loop([[cx - r, cy - s / 2], [cx + r, cy - s / 2], [cx + r, cy - r], [cx + s / 2, cy - r], [cx + s / 2, cy + r], [cx + r, cy + r], [cx + r, cy + s / 2], [cx - r, cy + s / 2], [cx - r, cy + r], [cx - s / 2, cy + r], [cx - s / 2, cy - r], [cx - r, cy - r]]))));
    ribbons.push(...(await slab(b, "XZ", "Ribbon front", cy - s / 2 - 1, cy - s / 2, (p) => p.rect([cx - r, G], [cx + r, G + h + 1]))));
    ribbons.push(...(await slab(b, "XZ", "Ribbon back", cy + s / 2, cy + s / 2 + 1, (p) => p.rect([cx - r, G], [cx + r, G + h + 1]))));
    ribbons.push(...(await slab(b, "YZ", "Ribbon left", cx - s / 2 - 1, cx - s / 2, (p) => p.rect([cy - r, G], [cy + r, G + h + 1]))));
    ribbons.push(...(await slab(b, "YZ", "Ribbon right", cx + s / 2, cx + s / 2 + 1, (p) => p.rect([cy - r, G], [cy + r, G + h + 1]))));
    add(`Ribbons (${ribbon})`, ribbons);
  }

  // ---------- A gingerbread man on the path's right: his cookie, icing eyes, smile dots and gumdrop buttons ----------
  const man: P2 = [60, G + 7];
  const manY = yF - 37;
  const at = (q: P2): P2 => [man[0] + q[0], man[1] + q[1]];
  add("Gingerbread man (ginger)", await slab(b, "XZ", "Gingerbread man", manY - 5, manY, (p) => drawSegs(p, manSegs().map((s) => (s.c === undefined ? { a: at(s.a), b: at(s.b) } : { a: at(s.a), b: at(s.b), c: at(s.c) })))));
  add("Gingerbread man icing (icing)", await slab(b, "XZ", "Gingerbread man icing", manY - 6, manY - 5, (p) => {
    p.circle(at([-3, 33]), 1.3);
    p.circle(at([3, 33]), 1.3);
    for (const x of [-3, -1, 1, 3]) p.circle(at([x, 27.5 - (x * x) / 6]), 0.7);
    for (const s of [-1, 1]) for (const z of [15, 19]) p.rect(at([s * 11.5 - 0.6, z]), at([s * 11.5 + 0.6, z + 0.01 + 1.6]));
  }));
  const buttons = await slab(b, "XZ", "Gingerbread man buttons", manY - 6.5, manY - 5, (p) => {
    for (const z of [18, 13, 8]) p.circle(at([0, z]), 1.6);
  });
  buttons.forEach((id, i) => add(`Gingerbread man buttons (${["red", "green", "red"][i]})`, [id]));

  // ---------- A snowman: three balls stacked, coal eyes and buttons, a carrot nose, stick arms, a hat ----------
  const sm = [110, -112] as const;
  const balls = [[16, 0], [11, 32], [8, 54]] as const;
  const centres = balls.map(([r, base]) => [sm[0], sm[1], G + base + r] as const);
  add("Snowman (snow)", balls.map(([r], i) => b.sphere(`Snowman ball ${i + 1}`, 2 * r, centres[i])));
  const onBall = (i: number, dir: readonly [number, number, number], r: number) => {
    const n = Math.hypot(...dir);
    const reach = balls[i][0] + r;
    return [centres[i][0] + (dir[0] / n) * reach, centres[i][1] + (dir[1] / n) * reach, centres[i][2] + (dir[2] / n) * reach] as const;
  };
  const coal: string[] = [];
  for (const sx of [-1, 1]) coal.push(b.sphere("Snowman eye", 4, onBall(2, [sx * 0.38, -0.85, 0.36], 2)));
  for (const dz of [0.45, 0, -0.45]) coal.push(b.sphere("Snowman button", 4.4, onBall(1, [0, -1, dz], 2.2)));
  add("Snowman coal (coal)", coal);
  const head = centres[2];
  add("Snowman nose (orange)", await slab(b, "XZ", "Snowman nose", head[1] - 8 - 7, head[1] - 8, (p) => p.circle([head[0], head[2] - 1], 1.4)));
  const hatTop = head[2] + 8;
  const hat = [...(await slab(b, "XY", "Hat brim", hatTop, hatTop + 1.5, (p) => p.circle([head[0], head[1]], 8)))];
  hat.push(...(await slab(b, "XY", "Hat crown", hatTop + 1.5, hatTop + 10, (p) => p.circle([head[0], head[1]], 5.5))));
  add("Snowman hat (coal)", hat);
  add("Snowman hat band (red)", await slab(b, "XY", "Hat band", hatTop + 1.5, hatTop + 3.5, (p) => {
    p.circle([head[0], head[1]], 6.2);
    p.circle([head[0], head[1]], 5.5);
  }, withHoles));
  const arms: string[] = [];
  for (const sx of [-1, 1]) {
    // A stick built up z from the origin, turned to point out along the middle ball's radius, its end on the ball.
    const stick = await b.part("XY", "Snowman arm", 20, (p) => p.rect([-0.8, -0.8], [0.8, 0.8]));
    const out = [sx * Math.cos(deg(25)), 0, Math.sin(deg(25))] as const;
    const from = onBall(1, out, 0);
    b.move([stick], "Place snowman arm", { turnY: sx * 65, x: from[0], y: from[1], z: from[2] });
    arms.push(stick);
  }
  add("Snowman arms (bark)", arms);

  b.doc = paintHouse(b.doc, groups);
  return { builder: b, groups };
}

const add2 = (p: P2, q: P2): P2 => [p[0] + q[0], p[1] + q[1]];

/** The project file shipped as Insert ▾'s Gingerbread house (workspaces/design/src/samples/gingerbread-house.spindle). */
export async function houseProject(b: Builder): Promise<string> {
  const project = emptyProject("Christmas gingerbread house");
  return projectToJson({ ...project, workspaces: { ...project.workspaces, design: b.doc } });
}
