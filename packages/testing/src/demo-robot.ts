// A showpiece six-axis industrial robot arm (Ben, 2026-12-10), built through Design's real timeline the way the
// ?demo drone is (demo-drone.ts): every sketch drawn by the sketch tools' own calls, every body an extrude, Move,
// Mirror, Pattern or Combine the app itself makes, each one built and checked by the real kernel. Nothing is drawn by
// hand into the file and nothing is imported as a mesh.
//
// Original styling, no brand: a black floor plate and plinth with raised hazard stripes, an orange turntable, turret,
// links and joint housings, a wrist and a two-finger gripper, and a generic DANGER / KEEP OUT sign. It doesn't move.
//
// What the kernel can do today shaped it (the report lists each case): curved booleans fully support balls only, so
// round parts are extrudes of circles and arcs, and a Combine is tried for each group of parts and kept only when the
// kernel builds it; the parts it refuses stay separate bodies. Parts that will take different colours (stripes, sign,
// bolts in the floor) are kept as separate bodies on purpose, ready for per-body colours (step 66).
// Node-only, like node-kernel.ts.

import { emptyProject, projectToJson, type KernelCalls, type SketchRegion } from "@fission/core";
import { Builder, deg, hull, inside, lerp, polar, type P2, type Pen } from "./robot-builder.ts";
import { PALETTE, setBodyColour } from "../../../workspaces/design/src/body-colour.ts";
import type { DesignDocument } from "../../../workspaces/design/src/document.ts";

/** Key points of the arm in the XZ plane (x across, z up, mm); the arm's links lie in y. */
export const ARM = {
  /** Shoulder axis (along y). */
  S: [80, 800] as P2,
  /** Elbow axis. */
  E: [-260, 1560] as P2,
  /** Where the forearm ends and the wrist roll starts (x), on the elbow's height. */
  wristX: 700,
  /** Wrist pitch axis. */
  P: [980, 1560] as P2,
  /** The forearm, wrist and gripper's middle in y (the forearm runs in front of the upper arm). */
  wristY: -280,
  /** The gripper's tilt below level, degrees. */
  gripperTilt: 60,
} as const;

// --- colours (step 66b): each group's name ends with its colour in brackets ---

const paletteHex = (name: string): string => {
  const hit = PALETTE.find((p) => p.name === name);
  if (!hit) throw new Error(`no ${name} in the palette`);
  return hit.hex;
};
/** The colour each group's bracketed word stands for: the palette's own, steel its Silver, and grey a dark graphite set apart from a new body's grey. */
export const GROUP_COLOURS: Readonly<Record<string, string>> = {
  black: paletteHex("Black"),
  orange: paletteHex("Orange"),
  yellow: paletteHex("Yellow"),
  white: paletteHex("White"),
  red: paletteHex("Red"),
  steel: paletteHex("Silver"),
  grey: "#5f6670",
};

/** A group's colour from the word in brackets at the end of its name ("Plinth (black)"); refused when there is none or it is unknown. */
export function groupColour(group: string): string {
  const word = /\((\w+)\)$/.exec(group)?.[1];
  const hex = word === undefined ? undefined : GROUP_COLOURS[word];
  if (hex === undefined) throw new Error(`group "${group}" names no known colour`);
  return hex;
}

/** The design with every group's bodies given the group's colour, through Design's own Colour edit (refused for an id that is no body). */
export function paintGroups(doc: DesignDocument, groups: Readonly<Record<string, readonly string[]>>): DesignDocument {
  let d = doc;
  for (const [group, ids] of Object.entries(groups)) for (const id of ids) d = setBodyColour(d, id, groupColour(group));
  return d;
}

// --- a block font for the sign, on a 5 × 7 grid: each letter an outline and its holes ---
type Glyph = { outer: P2[]; holes?: P2[][] };
const FONT: Record<string, Glyph> = {
  D: { outer: [[0, 0], [3.5, 0], [5, 1.5], [5, 5.5], [3.5, 7], [0, 7]], holes: [[[1.2, 1.2], [3.1, 1.2], [3.8, 1.9], [3.8, 5.1], [3.1, 5.8], [1.2, 5.8]]] },
  A: { outer: [[0, 0], [1.2, 0], [1.2, 2.6], [3.8, 2.6], [3.8, 0], [5, 0], [5, 5.5], [3.5, 7], [1.5, 7], [0, 5.5]], holes: [[[1.2, 3.8], [3.8, 3.8], [3.8, 5.1], [3.1, 5.8], [1.9, 5.8], [1.2, 5.1]]] },
  N: { outer: [[0, 0], [1.2, 0], [1.2, 4.6], [3.8, 0], [5, 0], [5, 7], [3.8, 7], [3.8, 2.4], [1.2, 7], [0, 7]] },
  G: { outer: [[1.5, 0], [5, 0], [5, 3.6], [2.6, 3.6], [2.6, 2.4], [3.8, 2.4], [3.8, 1.2], [1.9, 1.2], [1.2, 1.9], [1.2, 5.1], [1.9, 5.8], [5, 5.8], [5, 7], [1.5, 7], [0, 5.5], [0, 1.5]] },
  E: { outer: [[0, 0], [5, 0], [5, 1.2], [1.2, 1.2], [1.2, 2.9], [4, 2.9], [4, 4.1], [1.2, 4.1], [1.2, 5.8], [5, 5.8], [5, 7], [0, 7]] },
  R: { outer: [[0, 0], [1.2, 0], [1.2, 2.8], [2.5, 2.8], [3.8, 0], [5.1, 0], [3.7, 3.0], [5, 4.3], [5, 5.7], [3.7, 7], [0, 7]], holes: [[[1.2, 4], [3.3, 4], [3.8, 4.5], [3.8, 5.3], [3.3, 5.8], [1.2, 5.8]]] },
  K: { outer: [[0, 0], [1.2, 0], [1.2, 2.6], [3.6, 0], [5.2, 0], [2.2, 3.4], [5, 7], [3.5, 7], [1.2, 4.2], [1.2, 7], [0, 7]] },
  P: { outer: [[0, 0], [1.2, 0], [1.2, 2.6], [3.6, 2.6], [5, 4], [5, 5.6], [3.6, 7], [0, 7]], holes: [[[1.2, 3.8], [3.2, 3.8], [3.8, 4.4], [3.8, 5.2], [3.2, 5.8], [1.2, 5.8]]] },
  O: { outer: [[1.5, 0], [3.5, 0], [5, 1.5], [5, 5.5], [3.5, 7], [1.5, 7], [0, 5.5], [0, 1.5]], holes: [[[1.9, 1.2], [3.1, 1.2], [3.8, 1.9], [3.8, 5.1], [3.1, 5.8], [1.9, 5.8], [1.2, 5.1], [1.2, 1.9]]] },
  U: { outer: [[0, 1.5], [1.5, 0], [3.5, 0], [5, 1.5], [5, 7], [3.8, 7], [3.8, 1.9], [3.1, 1.2], [1.9, 1.2], [1.2, 1.9], [1.2, 7], [0, 7]] },
  T: { outer: [[1.9, 0], [3.1, 0], [3.1, 5.8], [5, 5.8], [5, 7], [0, 7], [0, 5.8], [1.9, 5.8]] },
  J: { outer: [[0, 1.5], [1.5, 0], [3.5, 0], [5, 1.5], [5, 7], [3.8, 7], [3.8, 1.9], [3.1, 1.2], [1.9, 1.2], [1.2, 1.9], [1.2, 2.4], [0, 2.4]] },
  "1": { outer: [[1, 0], [4.4, 0], [4.4, 1.2], [3.3, 1.2], [3.3, 7], [2.2, 7], [0.8, 5.6], [1.6, 4.8], [2.1, 5.3], [2.1, 1.2], [1, 1.2]] },
  "2": { outer: [[0, 0], [5, 0], [5, 1.2], [1.6, 1.2], [5, 4.2], [5, 5.5], [3.5, 7], [1.5, 7], [0, 5.5], [0, 4.8], [1.2, 4.8], [1.2, 5.1], [1.9, 5.8], [3.1, 5.8], [3.8, 5.1], [3.8, 4.6], [0, 1.2]] },
  "3": { outer: [[0, 0], [3.5, 0], [5, 1.5], [5, 2.8], [4.2, 3.5], [5, 4.2], [5, 5.5], [3.5, 7], [0, 7], [0, 5.8], [3.1, 5.8], [3.8, 5.1], [3.8, 4.6], [3.1, 4.1], [1.5, 4.1], [1.5, 2.9], [3.1, 2.9], [3.8, 2.4], [3.8, 1.9], [3.1, 1.2], [0, 1.2]] },
  "4": { outer: [[3, 0], [4.2, 0], [4.2, 1.8], [5, 1.8], [5, 3], [4.2, 3], [4.2, 7], [3, 7], [0, 3], [0, 1.8], [3, 1.8]], holes: [[[3, 3], [1.5, 3], [3, 5]]] },
  "5": { outer: [[0, 0], [3.5, 0], [5, 1.5], [5, 3.3], [3.5, 4.8], [1.2, 4.8], [1.2, 5.8], [5, 5.8], [5, 7], [0, 7], [0, 3.6], [3.1, 3.6], [3.8, 2.9], [3.8, 1.9], [3.1, 1.2], [0, 1.2]] },
  "6": { outer: [[1.5, 0], [3.5, 0], [5, 1.5], [5, 2.9], [3.5, 4.4], [1.2, 4.4], [1.2, 5.1], [1.9, 5.8], [4.6, 5.8], [4.6, 7], [1.5, 7], [0, 5.5], [0, 1.5]], holes: [[[1.9, 1.2], [3.1, 1.2], [3.8, 1.9], [3.8, 2.5], [3.1, 3.2], [1.2, 3.2], [1.2, 1.9]]] },
};

/** A joint's raised name ("J1"…), drawn on XZ at `at` (bottom-left), standing out `raise` mm towards -y from face `y`. */
async function jointLabel(b: Builder, text: string, at: P2, y: number, raise = 1.5): Promise<string[]> {
  let holes: P2[][] = [];
  const bodies = await b.parts("XZ", `${text} label`, raise, (p) => {
    holes = lettering(p, text, at, 2.4);
  }, { regions: (r) => notHoles(holes)(r) });
  b.move(bodies, `Place ${text} label`, { y });
  return bodies;
}

/** `text` drawn left to right from `at` (its bottom-left), each grid unit `u` mm; the hole loops drawn, for the region pick. */
function lettering(pen: Pen, text: string, at: P2, u: number): P2[][] {
  const holes: P2[][] = [];
  let x = at[0];
  for (const ch of text) {
    if (ch !== " ") {
      const g = FONT[ch];
      const place = (p: P2): P2 => [x + p[0] * u, at[1] + p[1] * u];
      pen.loop(g.outer.map(place));
      for (const h of g.holes ?? []) {
        const loop = h.map(place);
        pen.loop(loop);
        holes.push(loop);
      }
    }
    x += 6.4 * u;
  }
  return holes;
}

/** The text's width at unit `u` (for centring). */
const textWidth = (text: string, u: number) => (text.length - 1) * 6.4 * u + 5 * u;

/** Keeps a letter's material, not the islands that fill its holes. */
const notHoles = (holes: readonly P2[][]) => (r: SketchRegion) => r.holes.length > 0 || !holes.some((h) => inside(r.centroid, h));

/** A plus-sign outline round `c`, arms `half` long and `w` wide (the hub's cross). */
function cross(c: P2, half: number, w: number): P2[] {
  const [x, y] = c;
  const h = w / 2;
  return [[x - h, y - half], [x + h, y - half], [x + h, y - h], [x + half, y - h], [x + half, y + h], [x + h, y + h], [x + h, y + half], [x - h, y + half], [x - h, y + h], [x - half, y + h], [x - half, y - h], [x - h, y - h]];
}

/** The rectangle with its corners cut by `c`, round the middle `m`, `w` × `h`. */
function chamferedRect(m: P2, w: number, h: number, c: number): P2[] {
  const [x, y] = m;
  const a = w / 2;
  const b = h / 2;
  return [[x - a + c, y - b], [x + a - c, y - b], [x + a, y - b + c], [x + a, y + b - c], [x + a - c, y + b], [x - a + c, y + b], [x - a, y + b - c], [x - a, y - b + c]];
}

/**
 * Where the line from P touches the circle (C, r), on the side `side` (+1 the anticlockwise side seen from P).
 */
function tangentFrom(p: P2, c: P2, r: number, side: 1 | -1): P2 {
  const d = Math.hypot(p[0] - c[0], p[1] - c[1]);
  const a = Math.atan2(p[1] - c[1], p[0] - c[0]);
  return polar(c, r, a + side * Math.acos(r / d));
}

/**
 * A round joint housing on an axis along y through `c` (XZ): discs stacked outward from face `y0` in direction `dir`
 * (+1 towards +y), a ring of hex bolts on the first disc's outer face and a raised cross on the end. Joined into one
 * body where the kernel builds it. The housing's bodies.
 */
async function housing(b: Builder, name: string, c: P2, y0: number, dir: 1 | -1, discs: readonly (readonly [number, number])[], bolts: { r: number; n: number; across: number }, withCross: boolean): Promise<string[]> {
  const flip = dir > 0;
  let y = y0;
  const parts: string[] = [];
  for (const [i, [radius, depth]] of discs.entries()) {
    const body = await b.part("XZ", `${name} ${["disc", "drum", "cap", "end"][i]}`, depth, (p) => p.circle(c, radius), { flip });
    b.move([body], `Place ${name.toLowerCase()} ${["disc", "drum", "cap", "end"][i]}`, { y });
    parts.push(body);
    y += dir * depth;
  }
  const face = y0 + dir * discs[0][1];
  const bolt = await b.part("XZ", `${name} bolt`, 10, (p) => p.hexagon(polar(c, bolts.r, deg(90)), bolts.across), { flip });
  b.move([bolt], `Place ${name.toLowerCase()} bolt`, { y: face });
  const ring = b.pattern([bolt], `${name} bolt ring`, { kind: "circular", axis: "Y", centre: [c[0], 0, c[1]], count: bolts.n, angle: 360, join: false });
  const boltBodies = [bolt, ...(await b.bodiesOf(ring))];
  const extra: string[] = [];
  if (withCross) {
    const plus = await b.part("XZ", `${name} cross`, 8, (p) => p.loop(cross(c, discs.at(-1)![0] * 0.62, discs.at(-1)![0] * 0.2)), { flip });
    b.move([plus], `Place ${name.toLowerCase()} cross`, { y });
    extra.push(plus);
  }
  const [first, ...rest] = parts;
  const tools = [...rest, ...boltBodies, ...extra];
  const kept = await b.join(first, tools, `Join ${name.toLowerCase()}`);
  if (kept) return [first];
  // One at a time, keeping what the kernel builds.
  const left: string[] = [];
  for (const t of tools) if (!(await b.join(first, [t], `Join ${name.toLowerCase()} part`))) left.push(t);
  return [first, ...left];
}

/** The arm's design, built and checked on the real kernel. */
export async function robotDesign(kernel: KernelCalls): Promise<{ builder: Builder; groups: Record<string, string[]> }> {
  const b = new Builder(kernel);
  const groups: Record<string, string[]> = {};
  const { S, E, P } = ARM;

  // ---------- Floor plate: lugs on four sides, twelve anchor holes ----------
  const plateOutline: P2[] = [[-400, -520], [-120, -520], [-120, -650], [120, -650], [120, -520], [400, -520], [520, -400], [520, -120], [650, -120], [650, 120], [520, 120], [520, 400], [400, 520], [120, 520], [120, 650], [-120, 650], [-120, 520], [-400, 520], [-520, 400], [-520, 120], [-650, 120], [-650, -120], [-520, -120], [-520, -400]];
  const lugHoles: P2[] = [[585, -60], [585, 60]];
  const cornerHole: P2 = [430, 430];
  const anchors: P2[] = [];
  for (let k = 0; k < 4; k++) {
    const t = deg(90 * k);
    const rot = (p: P2): P2 => [p[0] * Math.cos(t) - p[1] * Math.sin(t), p[0] * Math.sin(t) + p[1] * Math.cos(t)];
    anchors.push(...lugHoles.map(rot), rot(cornerHole));
  }
  const floor = await b.part("XY", "Floor plate", 30, (p) => {
    p.loop(plateOutline);
    for (const h of anchors) p.circle(h, 18);
  }, { regions: (r) => r.holes.length > 0 });
  groups["Floor plate (black)"] = [floor];

  // Anchor bolts: a shank down the hole (1 mm clear all round), a washer and a hex head, three made and patterned round.
  const anchorBolts: string[] = [];
  for (const at of [lugHoles[0], lugHoles[1], cornerHole]) {
    const shank = await b.part("XY", "Anchor shank", 30, (p) => p.circle(at, 17));
    const washer = await b.part("XY", "Anchor washer", 4, (p) => p.circle(at, 30));
    b.move([washer], "Seat anchor washer", { z: 30 });
    const head = await b.part("XY", "Anchor head", 16, (p) => p.hexagon(at, 44));
    b.move([head], "Seat anchor head", { z: 34 });
    await b.join(shank, [washer, head], "Join anchor bolt");
    const ring = b.pattern([shank], "Anchor bolts round", { kind: "circular", axis: "Z", centre: [0, 0, 0], count: 4, angle: 360, join: false });
    anchorBolts.push(shank, ...(await b.bodiesOf(ring)));
  }
  groups["Anchor bolts (steel)"] = anchorBolts;

  // ---------- Plinth: a 24-sided drum, raised hazard stripes on every face ----------
  const plinth = await b.part("XY", "Plinth", 170, (p) => p.polygon([0, 0], 470, 24));
  b.move([plinth], "Seat plinth", { z: 30 });
  groups["Plinth (black)"] = [plinth];
  const apothem = 470 * Math.cos(deg(7.5));
  const stripe = await b.part("XZ", "Hazard stripe", 3, (p) => p.loop([[-50, 60], [-12, 60], [38, 170], [0, 170]]));
  b.move([stripe], "Lay stripe on a face", { turnZ: 7.5, x: apothem * Math.sin(deg(7.5)), y: -apothem * Math.cos(deg(7.5)) });
  const stripes = b.pattern([stripe], "Hazard stripes round", { kind: "circular", axis: "Z", centre: [0, 0, 0], count: 24, angle: 360, join: false });
  groups["Hazard stripes (yellow)"] = [stripe, ...(await b.bodiesOf(stripes))];

  // ---------- Turntable: three stacked rings, 24 bolts ----------
  const tBase = await b.part("XY", "Turntable base ring", 40, (p) => p.circle([0, 0], 410));
  const tBody = await b.part("XY", "Turntable drum", 90, (p) => p.circle([0, 0], 360));
  const tLip = await b.part("XY", "Turntable lip", 20, (p) => p.circle([0, 0], 372));
  b.move([tBase], "Seat turntable", { z: 200 });
  b.move([tBody], "Seat turntable drum", { z: 240 });
  b.move([tLip], "Seat turntable lip", { z: 330 });
  const tBolt = await b.part("XY", "Turntable bolt", 12, (p) => p.hexagon([388, 0], 26));
  b.move([tBolt], "Seat turntable bolt", { z: 240 });
  const tRing = b.pattern([tBolt], "Turntable bolts round", { kind: "circular", axis: "Z", centre: [0, 0, 0], count: 24, angle: 360, join: false });
  const tTools = [tBody, tLip, tBolt, ...(await b.bodiesOf(tRing))];
  groups["Turntable (orange)"] = (await b.join(tBase, tTools, "Join turntable")) ? [tBase] : [tBase, ...tTools];

  // ---------- Turret: a chamfered block, louvres both sides, a rear connector box ----------
  const turret = await b.part("XY", "Turret", 250, (p) => p.loop(chamferedRect([0, 0], 560, 440, 60)));
  b.move([turret], "Seat turret", { z: 350 });
  const louvre = await b.part("YZ", "Louvre", 20, (p) => p.rect([-110, 410], [110, 424]));
  b.move([louvre], "Place louvre", { x: 265 });
  const louvres = b.pattern([louvre], "Louvres up", { kind: "linear", direction: "Z", spacing: 32, count: 5, join: false });
  const rightLouvres = [louvre, ...(await b.bodiesOf(louvres))];
  const leftLouvres = b.mirror(rightLouvres, "YZ", "Louvres left");
  await b.cut(turret, [...rightLouvres, ...leftLouvres], "Cut louvres");
  const box = await b.part("XZ", "Connector box", 40, (p) => p.loop(chamferedRect([0, 470], 200, 110, 14)), { flip: true });
  b.move([box], "Place connector box", { y: 220 });
  const plug = await b.part("XZ", "Connector", 34, (p) => p.circle([40, 470], 28), { flip: true });
  b.move([plug], "Place connector", { y: 260 });
  const plug2 = await b.part("XZ", "Connector 2", 34, (p) => p.circle([-40, 470], 22), { flip: true });
  b.move([plug2], "Place connector 2", { y: 260 });
  const turretParts = [turret];
  if (!(await b.join(turret, [box], "Join connector box"))) turretParts.push(box);
  const connectors = [plug, plug2];
  const keptBox = turretParts.includes(box) ? box : turret;
  const leftPlugs = [];
  for (const c of connectors) if (!(await b.join(keptBox, [c], "Join connector"))) leftPlugs.push(c);
  turretParts.push(...leftPlugs);

  // Shoulder cheeks: plates with round tops on the shoulder axis, either side of the upper arm.
  const cheek = await b.part("XZ", "Shoulder cheek", 60, (p) => p.path([-100, 600], [{ line: [260, 600] }, { line: [260, 800] }, { arc: [-100, 800], centre: S }, { line: [-100, 600] }]));
  b.move([cheek], "Place shoulder cheek", { y: -150 });
  const [cheek2] = b.mirror([cheek], "XZ", "Shoulder cheek, far side");
  for (const c of [cheek, cheek2]) if (!(await b.join(turret, [c], "Join shoulder cheek"))) turretParts.push(c);
  groups["Turret and shoulder cheeks (orange)"] = turretParts;

  // ---------- Sign on the turret's front: plate, border, a red header with a warning triangle, lettering ----------
  const signY = -220;
  const plate = await b.part("XZ", "Sign plate", 2, (p) => p.rect([-115, 400], [115, 550]));
  b.move([plate], "Stick sign on", { y: signY });
  const border = await b.part("XZ", "Sign border", 1, (p) => {
    p.rect([-112, 403], [112, 547]);
    p.rect([-108, 407], [108, 543]);
  }, { regions: (r) => r.holes.length > 0 });
  b.move([border], "Place sign border", { y: signY - 2 });
  const header = await b.part("XZ", "Sign header", 1.5, (p) => p.path([-86, 504], [{ line: [86, 504] }, { arc: [86, 540], centre: [86, 522] }, { line: [-86, 540] }, { arc: [-86, 504], centre: [-86, 522] }]));
  b.move([header], "Place sign header", { y: signY - 2 });
  const tri = await b.part("XZ", "Warning triangle", 1, (p) => {
    p.loop([[-98, 511], [-72, 511], [-85, 534]]);
    p.loop([[-93.5, 514], [-76.5, 514], [-85, 529.5]]);
  }, { regions: (r) => r.holes.length > 0 });
  b.move([tri], "Place warning triangle", { y: signY - 3.5 });
  const dangerU = 3;
  const dangerAt: P2 = [-62, 522 - 3.5 * dangerU];
  let dangerHoles: P2[][] = [];
  const danger = await b.parts("XZ", "DANGER lettering", 1, (p) => {
    dangerHoles = lettering(p, "DANGER", dangerAt, dangerU);
    p.rect([-86, 518], [-84, 525]); // the "!" in the triangle
    p.rect([-86, 515], [-84, 517]);
  }, { regions: (r) => notHoles(dangerHoles)(r) });
  b.move(danger, "Place DANGER lettering", { y: signY - 3.5 });
  const keepU = 3.6;
  let keepHoles: P2[][] = [];
  const keep = await b.parts("XZ", "KEEP OUT lettering", 1, (p) => {
    keepHoles = lettering(p, "KEEP OUT", [-textWidth("KEEP OUT", keepU) / 2, 430], keepU);
  }, { regions: (r) => notHoles(keepHoles)(r) });
  b.move(keep, "Place KEEP OUT lettering", { y: signY - 2 });
  groups["Sign plate (white)"] = [plate];
  groups["Sign border, triangle and KEEP OUT (black)"] = [border, tri, ...keep];
  groups["Sign header (red)"] = [header];
  groups["DANGER lettering (white)"] = danger;
  const labels: string[] = [];
  labels.push(...(await jointLabel(b, "J1", [-14, 362], signY)));
  labels.push(...(await jointLabel(b, "J2", [140, 612], -210)));

  // ---------- Shoulder: a motor housing each side ----------
  const shoulderDiscs = [[160, 40], [120, 80], [95, 20]] as const;
  groups["Shoulder housing near (orange)"] = await housing(b, "Shoulder housing", S, -210, -1, shoulderDiscs, { r: 140, n: 8, across: 22 }, true);
  groups["Shoulder housing far (orange)"] = b.mirror(groups["Shoulder housing near (orange)"], "XZ", "Shoulder housing, far side");

  // ---------- Upper arm: a tapered link with round ends, cover panels, a dress-pack hose ----------
  const ua = hull(S, 150, E, 120);
  const upper = await b.part("XZ", "Upper arm", 280, (p) => p.path(ua.start, ua.pieces), { symmetric: true });
  const ucA = lerp(S, E, 0.33);
  const ucB = lerp(S, E, 0.72);
  const uc = hull(ucA, 85, ucB, 70);
  const uPanel = await b.part("XZ", "Upper arm cover", 10, (p) => p.path(uc.start, uc.pieces));
  b.move([uPanel], "Place upper arm cover", { y: -140 });
  const uScrews = await b.parts("XZ", "Upper cover screws", 6, (p) => {
    p.hexagon(ucA, 26);
    p.hexagon(ucB, 26);
  });
  b.move(uScrews, "Place upper cover screws", { y: -150 });
  const upperParts = [upper];
  const nearCover = (await b.join(uPanel, uScrews, "Join cover screws")) ? [uPanel] : [uPanel, ...uScrews];
  const farCover = b.mirror(nearCover, "XZ", "Upper arm cover, far side");
  for (const part of [...nearCover, ...farCover]) if (!(await b.join(upper, [part], "Join upper arm cover"))) upperParts.push(part);
  groups["Upper arm (orange)"] = upperParts;

  // The hose, a straight run down the near side, held by three clamps; built along z, turned to the arm and placed.
  const along = [E[0] - S[0], E[1] - S[1]];
  const len = Math.hypot(along[0], along[1]);
  const lean = (Math.atan2(along[0], along[1]) * 180) / Math.PI; // turnY that lays +z along the arm
  const hoseFrom = lerp(S, E, 0.3);
  const hoseLen = 0.45 * len;
  const hoseY = -172;
  const hose = await b.part("XY", "Dress-pack hose", hoseLen, (p) => p.circle([0, 0], 16));
  const clamps: string[] = [];
  for (const t of [0.2, 0.5, 0.8]) {
    // A band round the hose with a foot to the cover: one outline (the band's long arc and the foot), the hose's hole.
    const foot = Math.sqrt(21 * 21 - 8 * 8);
    const clamp = await b.part("XY", "Hose clamp", 24, (p) => {
      p.path([-8, foot], [{ arc: [8, foot], centre: [0, 0] }, { line: [8, 22] }, { line: [-8, 22] }, { line: [-8, foot] }]);
      p.circle([0, 0], 17);
    }, { regions: (r) => r.holes.length > 0 });
    b.move([clamp], "Space hose clamp", { z: t * hoseLen - 12 });
    clamps.push(clamp);
  }
  b.move([hose, ...clamps], "Lay hose along upper arm", { turnY: lean, x: hoseFrom[0], y: hoseY, z: hoseFrom[1] });
  groups["Dress-pack hose (black)"] = [hose];
  groups["Hose clamps (steel)"] = clamps;

  // ---------- Elbow: motor housing behind, spacer in front ----------
  groups["Elbow motor (orange)"] = await housing(b, "Elbow motor", E, 140, 1, [[140, 40], [105, 70], [85, 15]], { r: 124, n: 8, across: 20 }, false);
  const spacer = await b.part("XZ", "Elbow spacer", 20, (p) => p.circle(E, 110));
  b.move([spacer], "Place elbow spacer", { y: -140 });
  groups["Elbow spacer (grey)"] = [spacer];

  // ---------- Forearm: from behind the elbow to the wrist, flat end; hub, cover ----------
  const T: P2 = [E[0] - 150, E[1]];
  const rT = 125;
  const endHi: P2 = [ARM.wristX, E[1] + 95];
  const endLo: P2 = [ARM.wristX, E[1] - 95];
  const tHi = tangentFrom(endHi, T, rT, 1);
  const tLo = tangentFrom(endLo, T, rT, -1);
  const fore = await b.part("XZ", "Forearm", 240, (p) => p.path(tLo, [{ line: endLo }, { line: endHi }, { line: tHi }, { arc: tLo, centre: T }]));
  b.move([fore], "Place forearm", { y: -160 });
  const foreParts = [fore];
  const hub = await housing(b, "Elbow hub", E, -400, -1, [[120, 30], [80, 20]], { r: 102, n: 8, across: 20 }, true);
  const fcA = lerp(E, [ARM.wristX, E[1]], 0.27);
  const fcB = lerp(E, [ARM.wristX, E[1]], 0.8);
  const fc = hull(fcA, 75, fcB, 62);
  const fPanel = await b.part("XZ", "Forearm cover", 10, (p) => p.path(fc.start, fc.pieces));
  b.move([fPanel], "Place forearm cover", { y: -400 });
  const fScrews = await b.parts("XZ", "Forearm cover screws", 6, (p) => {
    p.hexagon(fcA, 24);
    p.hexagon(fcB, 24);
  });
  b.move(fScrews, "Place forearm cover screws", { y: -410 });
  const fPanelKept = await b.join(fPanel, fScrews, "Join forearm cover screws");
  for (const part of fPanelKept ? [fPanel] : [fPanel, ...fScrews]) if (!(await b.join(fore, [part], "Join forearm cover"))) foreParts.push(part);
  groups["Forearm (orange)"] = foreParts;
  labels.push(...(await jointLabel(b, "J3", [fcA[0] + 38, fcA[1] - 8], -410)));
  labels.push(...(await jointLabel(b, "J4", [600, E[1] - 75], -400)));
  groups["Elbow hub (orange)"] = hub;

  // ---------- Wrist roll: flange, drum with a ring, bolts round the flange ----------
  const wc: P2 = [ARM.wristY, E[1]];
  const roll: string[] = [];
  let x = ARM.wristX;
  for (const [i, [r, d]] of ([[112, 30], [95, 50], [101, 12], [95, 88]] as const).entries()) {
    const ring = await b.part("YZ", `Wrist roll ${["flange", "drum", "ring", "neck"][i]}`, d, (p) => p.circle(wc, r));
    b.move([ring], `Place wrist roll ${["flange", "drum", "ring", "neck"][i]}`, { x });
    roll.push(ring);
    x += d;
  }
  const rollBolt = await b.part("YZ", "Wrist flange bolt", 6, (p) => p.hexagon([wc[0], wc[1] + 104], 12));
  b.move([rollBolt], "Place wrist flange bolt", { x: ARM.wristX + 30 });
  const rollRing = b.pattern([rollBolt], "Wrist flange bolts round", { kind: "circular", axis: "X", centre: [0, wc[0], wc[1]], count: 10, angle: 360, join: false });
  const rollTools = [...roll.slice(1), rollBolt, ...(await b.bodiesOf(rollRing))];
  groups["Wrist roll (orange)"] = (await b.join(roll[0], rollTools, "Join wrist roll")) ? [roll[0]] : [roll[0], ...rollTools];
  const rollEnd = x;

  // ---------- Wrist pitch: a yoke of two cheeks and the pitch drum between them, end caps ----------
  const yoke = await b.part("XZ", "Wrist yoke cheek", 28, (p) => p.path([rollEnd, P[1] - 80], [{ line: [P[0], P[1] - 80] }, { arc: [P[0], P[1] + 80], centre: P }, { line: [rollEnd, P[1] + 80] }, { line: [rollEnd, P[1] - 80] }]));
  b.move([yoke], "Place near yoke cheek", { y: ARM.wristY - 50 });
  const yoke2 = await b.part("XZ", "Wrist yoke cheek far", 28, (p) => p.path([rollEnd, P[1] - 80], [{ line: [P[0], P[1] - 80] }, { arc: [P[0], P[1] + 80], centre: P }, { line: [rollEnd, P[1] + 80] }, { line: [rollEnd, P[1] - 80] }]), { flip: true });
  b.move([yoke2], "Place far yoke cheek", { y: ARM.wristY + 50 });
  const pitch = await b.part("XZ", "Wrist pitch drum", 100, (p) => p.circle(P, 70), { symmetric: true });
  b.move([pitch], "Place wrist pitch drum", { y: ARM.wristY });
  const capN = await b.part("XZ", "Wrist cap", 12, (p) => p.circle(P, 46));
  b.move([capN], "Place near wrist cap", { y: ARM.wristY - 78 });
  const capF = await b.part("XZ", "Wrist cap far", 12, (p) => p.circle(P, 46), { flip: true });
  b.move([capF], "Place far wrist cap", { y: ARM.wristY + 78 });
  const yokeParts = [yoke, yoke2];
  if (!(await b.join(yoke, [capN], "Join near wrist cap"))) yokeParts.push(capN);
  if (!(await b.join(yoke2, [capF], "Join far wrist cap"))) yokeParts.push(capF);
  groups["Wrist yoke (orange)"] = yokeParts;
  groups["Wrist pitch drum (grey)"] = [pitch];
  labels.push(...(await jointLabel(b, "J5", [888, P[1] - 72], ARM.wristY - 78)));

  // ---------- Gripper: built pointing straight down from the pitch axis, then tilted and placed ----------
  const stem = await b.part("XY", "Tool stem", 78, (p) => p.circle([0, 0], 50), { flip: true });
  b.move([stem], "Place tool stem", { z: -72 });
  const flange = await b.part("XY", "Tool flange", 22, (p) => p.circle([0, 0], 72), { flip: true });
  b.move([flange], "Place tool flange", { z: -150 });
  const fBolt = await b.part("XY", "Tool flange bolt", 6, (p) => p.hexagon([62, 0], 12));
  b.move([fBolt], "Place tool flange bolt", { z: -150 });
  const fBolts = b.pattern([fBolt], "Tool flange bolts round", { kind: "circular", axis: "Z", centre: [0, 0, 0], count: 6, angle: 360, join: false });
  const stemTools = [flange, fBolt, ...(await b.bodiesOf(fBolts))];
  const toolParts = (await b.join(stem, stemTools, "Join tool flange")) ? [stem] : [stem, ...stemTools];
  const gBody = await b.part("XY", "Gripper body", 90, (p) => p.loop(chamferedRect([0, 0], 190, 120, 18)), { flip: true });
  b.move([gBody], "Place gripper body", { z: -172 });
  const rail = await b.part("XY", "Gripper rail", 20, (p) => p.loop(chamferedRect([0, 0], 240, 50, 6)), { flip: true });
  b.move([rail], "Place gripper rail", { z: -262 });
  const ports = await b.parts("XZ", "Air ports", 12, (p) => {
    p.circle([-45, -205], 9);
    p.circle([-15, -205], 9);
  });
  b.move(ports, "Place air ports", { y: -60 });
  const gripParts = [gBody];
  for (const t of [rail, ...ports]) if (!(await b.join(gBody, [t], `Join ${t === rail ? "gripper rail" : "air port"}`))) gripParts.push(t);
  // A finger: a tapered jaw with teeth up its inside face.
  const fingerPts: P2[] = [[18, -282], [70, -282], [70, -335], [52, -432], [30, -432], [18, -420]];
  for (let i = 0; i < 6; i++) fingerPts.push([25, -420 + 6 + 12 * i], [18, -420 + 12 + 12 * i]);
  const finger = await b.part("XZ", "Finger", 44, (p) => p.loop(fingerPts), { symmetric: true });
  const [finger2] = b.mirror([finger], "YZ", "Finger, other side");
  // The gripper's air cylinder along its back, its rod out of one end.
  const barrel = await b.part("YZ", "Air cylinder", 140, (p) => p.circle([74, -217], 14));
  b.move([barrel], "Place air cylinder", { x: -70 });
  const rod = await b.part("YZ", "Air cylinder rod", 26, (p) => p.circle([74, -217], 6));
  b.move([rod], "Place air cylinder rod", { x: 70 });
  const air = (await b.join(barrel, [rod], "Join air cylinder rod")) ? [barrel] : [barrel, rod];
  const j6 = await jointLabel(b, "J6", [22, -236], -60);
  const gripperAll = [...toolParts, ...gripParts, finger, finger2, ...air, ...j6];
  b.move(gripperAll, "Tilt gripper and fit to wrist", { turnY: -(90 - ARM.gripperTilt), x: P[0], y: ARM.wristY, z: P[1] });
  groups["Tool flange (grey)"] = toolParts;
  groups["Gripper body (orange)"] = gripParts;
  groups["Fingers (steel)"] = [finger, finger2];
  groups["Air cylinder (steel)"] = air;
  groups["Joint labels J1-J6 (white)"] = [...labels, ...j6];
  b.doc = paintGroups(b.doc, groups);

  return { builder: b, groups };
}

/** The project file shipped as Insert ▾'s Robot arm (workspaces/design/src/samples/robot-arm.spindle). */
export async function robotProject(b: Builder): Promise<string> {
  const project = emptyProject("Six-axis robot arm");
  return projectToJson({ ...project, workspaces: { ...project.workspaces, design: b.doc } });
}
