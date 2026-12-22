// A Christmas gingerbread house showpiece (Ben, 2026-12-12), built through Design's real timeline: every sketch drawn by
// the sketch tools' own calls, every body an extrude, Move, Mirror or Pattern the app itself makes, each one built and
// checked by the real kernel. Nothing is drawn by hand into the file and nothing is imported as a mesh.
//
// Rebuilt with its parts linked (Ben, 2026-12-22: he made the cake board taller and it swallowed the house, and a
// changed door left its arch behind; every sketch had sat on an origin plane, moved into place by typed distances). Now
// each part is drawn on the face it sits on and tied to the parts it belongs to (linked-builder.ts): the snow lies on
// the board and everything stands on the snow; the wall's opening, the arch, step, heart, knob and candy canes follow the
// door; the windows follow the walls; the roof, its snow, trim, lights, icicles and chimney follow the gable.
//
// What the timeline can't link yet shaped it: a Ball can't sit on a face, so the sweets are discs, domes and
// marshmallows; an extrude can't go up to a face, so the roof's length along y is typed; a Pattern's spacing is typed.
// Node-only, like node-kernel.ts.

import { emptyProject, projectToJson, type KernelCalls, type SketchRegion } from "@fission/core";
import { deg, polar, type P2 } from "./robot-builder.ts";
import { LinkedBuilder, type LinkPen } from "./linked-builder.ts";
import { setBodyColour } from "../../../workspaces/design/src/body-colour.ts";
import type { DesignDocument } from "../../../workspaces/design/src/document.ts";

// --- the house's key sizes (mm): z up, the front faces -y ---

export const HOUSE = {
  /** The cake board's and the snow blanket's thickness, and the gingerbread floor's under the walls. */
  board: 6,
  blanket: 4,
  floor: 4,
  /** Half the house's width (x) and depth (y), walls' outer faces. */
  halfW: 80,
  halfD: 60,
  /** Wall thickness. */
  wall: 8,
  /** Eave and ridge heights above the floor (the roof's underside). */
  eave: 100,
  ridge: 170,
  /** The roof's thickness, measured straight up, and how far it runs out past the wall and down there. */
  roof: 12,
  overhang: 16,
  drop: 14,
  /** Half the roof's length along y. */
  roofHalfY: 76,
  /** Snow on the roof, measured straight up from the roof's top. */
  snow: 8,
} as const;

const W = HOUSE.halfW;
const D = HOUSE.halfD;
/** The snow's top, and the floor's: where the house stands. */
export const SNOW_TOP = HOUSE.board + HOUSE.blanket;
export const FLOOR_TOP = SNOW_TOP + HOUSE.floor;
const S = SNOW_TOP;
const T = FLOOR_TOP;
/** The front wall's outer face, and the roof's front end. */
const yF = -D;
const yR = -HOUSE.roofHalfY;

/** The left roof's underside height at x, from the ridge (x = 0) down to the eave (x = -halfW) and on along the overhang. */
export const underside = (x: number) => T + HOUSE.ridge + (x * (HOUSE.ridge - HOUSE.eave)) / W;
/** The left roof's top, and its snow's top before the lumps. */
export const roofTop = (x: number) => underside(x) + HOUSE.roof;
export const snowTop = (x: number) => roofTop(x) + HOUSE.snow;
/** The left roof's lowest corner. */
export const TIP: P2 = [-W - HOUSE.overhang, T + HOUSE.eave - HOUSE.drop];
/** The ridge cap's flat top. */
export const CAP_TOP = snowTop(0) + 5;
/** The chimney: across x on the left roof (a quarter of the slope), along y, and its top. */
const CHIMNEY = { x0: -W * 0.75, x1: -W / 2, y0: 10, y1: 34, top: 218 } as const;

/** The door: half its width, and its arch's centre above the floor. */
export const DOOR = { half: 17, spring: 52 } as const;
/** A window's square opening: its size, its height above the floor and its distance from the wall's corner. */
const WINDOW = { size: 30, up: 40, front: 15, side: 11 } as const;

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

// --- outlines ---

/** The same outline seen in the mirror x = 0. */
const flip = (sx: 1 | -1) => (p: P2): P2 => [sx * p[0] + 0, p[1]];
/** `p` moved by (dx, dy). */
const off = (p: P2, dx: number, dy: number): P2 => [p[0] + dx, p[1] + dy];
const mid = (p: P2, q: P2): P2 => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];

/** The centre of the arc of radius `r`, less than half a turn, anticlockwise from `a` to `b`: on the left of the way there. */
export function arcCentre(a: P2, b: P2, r: number): P2 {
  const d: P2 = [b[0] - a[0], b[1] - a[1]];
  const c = Math.hypot(d[0], d[1]);
  const h = Math.sqrt(r * r - (c * c) / 4);
  const m = mid(a, b);
  return [m[0] - (d[1] / c) * h, m[1] + (d[0] / c) * h];
}

/** An arc of radius `r` held at that radius, anticlockwise from `a` to `b`, or the same one mirrored (`sx` -1: from `b`'s mirror to `a`'s). */
function lump(p: LinkPen, a: P2, b: P2, r: number, sx: 1 | -1 = 1): void {
  const m = flip(sx);
  const c = arcCentre(a, b, r);
  if (sx === 1) p.arc(a, b, c);
  else p.arc(m(b), m(a), m(c));
  p.apart(m(c), m(a));
}

/** A square opening's corners from its lower left one: lower left, lower right, upper right, upper left. */
const box = (at: P2, w: number, h = w): [P2, P2, P2, P2] => [at, off(at, w, 0), off(at, w, h), off(at, 0, h)];

/** Keeps the region with holes in it (a wall or frame), not the islands that fill its holes. */
const withHoles = (r: SketchRegion) => r.holes.length > 0;

/** An icing cross `bar` wide from side to side of the opening `q`, its arms ending on the middles of the opening's sides. */
function cross(p: LinkPen, q: readonly P2[], bar: number): void {
  const [bottom, right, top, left] = [mid(q[0], q[1]), mid(q[1], q[2]), mid(q[2], q[3]), mid(q[3], q[0])];
  const h = bar / 2;
  const across = [off(bottom, -h, 0), off(bottom, h, 0)];
  const up = [off(left, 0, -h), off(left, 0, h)];
  p.from(bottom, ...across);
  p.from(left, ...up);
  const at = (x: P2, y: P2): P2 => [x[0], y[1]];
  const [b0, b1] = across;
  const [l0, l1] = up;
  const pts: P2[] = [b0, b1, at(b1, l0), at(right, l0), at(right, l1), at(b1, l1), at(b1, top), at(b0, top), at(b0, l1), l1, l0, at(b0, l0)];
  p.square([b0, b1, l0, l1, right, top], ...pts);
  p.loop(pts);
}

/** The left candy cane's stripes: a shaft up from the snow `out` left of the door and a hook to the right. */
function cane(p: LinkPen, foot: P2): void {
  const l0 = off(foot, -15 - 3.5, 0);
  const r0 = off(foot, -15 + 3.5, 0);
  const high = 74;
  p.from(foot, r0, l0);
  const lefts = [l0, ...Array.from({ length: 8 }, (_, i) => off(l0, 0, 8 * (i + 1))), off(l0, 0, high)];
  const rights = [r0, ...Array.from({ length: 8 }, (_, i) => off(r0, 0, 8 * (i + 1) + 4)), off(r0, 0, high)];
  p.from(l0, ...lefts.slice(1));
  p.from(r0, ...rights.slice(1));
  p.line(l0, r0);
  for (let i = 0; i + 1 < lefts.length; i++) {
    p.line(rights[i], rights[i + 1]);
    p.line(rights[i + 1], lefts[i + 1]);
    p.line(lefts[i + 1], lefts[i]);
  }
  const c = off(rights.at(-1)!, 5.5, 0);
  p.from(rights.at(-1)!, c);
  const at = (r: number, k: number) => (k === 0 ? off(c, -r, 0) : polar(c, r, deg(180 - (220 * k) / 7)));
  for (let k = 0; k < 7; k++) {
    for (const r of [12.5, 5.5]) {
      p.arc(at(r, k + 1), at(r, k), c);
      p.apart(at(r, k), at(r, k + 1));
    }
    p.line(at(12.5, k + 1), at(5.5, k + 1));
  }
}
/** Which stripe of the cane drawn from `foot` a region is, from the snow up and round the hook. */
function stripe(foot: P2, r: SketchRegion): number {
  const [x, z] = [r.centroid[0] - foot[0] + 15, r.centroid[1] - foot[1]];
  if (z < 74 && x < 3.5) return Math.round((z - 6) / 8);
  const turn = 180 - (Math.atan2(z - 74, x - 9) * 180) / Math.PI;
  return 9 + Math.floor(turn / (220 / 7));
}

/** A star of `n` points round `c`, `r` out and `inner` in, its first point at `turn` degrees. */
const star = (c: P2, r: number, inner: number, n: number, turn = 90): P2[] =>
  Array.from({ length: 2 * n }, (_, i) => polar(c, i % 2 === 0 ? r : inner, deg(turn + (180 * i) / n)));

/** The gingerbread man's outline, standing on z = -7: head, arms, legs, all rounded. */
function man(p: LinkPen, m: P2): void {
  const at = (x: number, z: number): P2 => [m[0] + x, m[1] + z];
  const neck = 31 - Math.sqrt(64 - 9);
  p.arc(at(3, neck), at(-3, neck), at(0, 31));
  for (const s of [1, -1] as const) {
    const line = (a: P2, b: P2) => p.line(at(s * a[0], a[1]), at(s * b[0], b[1]));
    const arc = (a: P2, b: P2, c: P2) => (s === 1 ? p.arc(at(...a), at(...b), at(...c)) : p.arc(at(-b[0], b[1]), at(-a[0], a[1]), at(-c[0], c[1])));
    line([3, neck], [6, 22]);
    line([6, 22], [16, 20]);
    arc([16, 14], [16, 20], [16, 17]);
    line([16, 14], [7, 14]);
    line([7, 14], [8, 6]);
    line([8, 6], [11, -4]);
    arc([5, -4], [11, -4], [8, -4]);
    line([5, -4], [0, 2]);
  }
}

/** The gingerbread house's design, built and checked on the real kernel, and its bodies by colour group. */
export async function houseDesign(kernel: KernelCalls): Promise<{ builder: LinkedBuilder; groups: Record<string, string[]> }> {
  const b = new LinkedBuilder(kernel);
  const groups: Record<string, string[]> = {};
  const add = (group: string, ids: readonly string[]) => (groups[group] = [...(groups[group] ?? []), ...ids]);
  const one = async (made: Promise<string[]>): Promise<string> => {
    const ids = await made;
    if (ids.length !== 1) throw new Error(`${ids.length} bodies, not one`);
    return ids[0];
  };
  const mirror = (ids: readonly string[], plane: "XZ" | "YZ", name: string) => b.mirror(ids, plane, name);

  // ---------- The cake board on the ground, the snow on the board, the gingerbread floor on the snow ----------
  const board = await b.part("XY", "Cake board", HOUSE.board, (p) => p.circle([0, 0], 210));
  add("Cake board (silver)", [board]);
  const edge = Array.from({ length: 60 }, (_, i): P2 => polar([0, 0], 200 + 5 * Math.sin(5 * deg(6 * i)) + 3 * Math.sin(11 * deg(6 * i) + 1), deg(6 * i)));
  const snow = await one(b.linked({ body: board, way: "up" }, "Snow blanket", HOUSE.blanket, [], (p) => p.loop(edge)));
  add("Snow blanket (snow)", [snow]);
  // Its middle on the board's: half the width and half the depth are its two sizes, the other halves the same by an arc.
  const floor = await one(b.linked({ body: snow, way: "up" }, "Floor", HOUSE.floor, [board], (p) => {
    const c: P2 = [0, 0];
    const [e, w, s, n]: P2[] = [[W, 0], [-W, 0], [0, -D], [0, D]];
    p.loop([[-W, -D], [W, -D], [W, D], [-W, D]]);
    p.from(c, e);
    p.from(c, s);
    p.level(c, w);
    p.level(c, n);
    p.guide(e, w, c);
    p.guide(s, n, c);
    p.square([e, w, s, n], [-W, -D], [W, -D], [W, D], [-W, D]);
  }));
  add("Floor (ginger)", [floor]);
  const frontFace = { body: floor, way: "front" } as const;

  // ---------- The door, then the front wall round it ----------
  const [doorL, doorR]: P2[] = [[-DOOR.half, T], [DOOR.half, T]];
  const [springL, springR, springC]: P2[] = [[-DOOR.half, T + DOOR.spring], [DOOR.half, T + DOOR.spring], [0, T + DOOR.spring]];
  const door = await one(b.linked(frontFace, "Door", -4, [floor], (p) => {
    const foot: P2 = [0, T];
    p.line(doorL, doorR);
    p.line(doorR, springR);
    p.arc(springR, springL, springC);
    p.line(springL, doorL);
    p.from(foot, springC);
    p.from(springC, springR);
    p.level(springC, springL);
    p.square([foot, springL, springR], doorL, doorR);
  }));
  b.move([door], "Set the door back in the wall", { y: 2 });
  add("Door (chocolate)", [door]);

  const eave = T + HOUSE.eave;
  const [footL, footR, eaveL, eaveR, ridge]: P2[] = [[-W, T], [W, T], [-W, eave], [W, eave], [0, T + HOUSE.ridge]];
  const s = WINDOW.size;
  const frontHoles = [box([-W + WINDOW.front, T + WINDOW.up], s), box([W - WINDOW.front - s, T + WINDOW.up], s)];
  /** A window hole held at its size, `from` its wall's lower corner: the hole's nearer lower corner that far from it. */
  const hole = (p: LinkPen, q: readonly P2[], from: P2) => {
    const [near, far] = Math.abs(q[0][0] - from[0]) < Math.abs(q[1][0] - from[0]) ? [q[0], q[1]] : [q[1], q[0]];
    const up: P2 = [near[0], q[2][1]];
    p.loop(q);
    p.from(from, near);
    p.from(near, far, up);
    p.square([far, up], ...[q[2], q[3]].filter((x) => x[0] !== near[0]));
  };
  const frontWall = await one(b.linked(frontFace, "Front wall", -HOUSE.wall, [floor, door], (p) => {
    p.line(footL, doorL);
    p.line(doorL, springL);
    p.arc(springR, springL, springC);
    p.line(springR, doorR);
    p.line(doorR, footR);
    p.line(footR, eaveR);
    p.line(eaveR, ridge);
    p.line(ridge, eaveL);
    p.line(eaveL, footL);
    p.from(footL, eaveL);
    p.square([eaveL, footR], eaveR);
    p.from([0, T], ridge);
    hole(p, frontHoles[0], footL);
    hole(p, frontHoles[1], footR);
  }, { regions: withHoles }));
  add("Walls (ginger)", [frontWall]);
  const onFront = { body: frontWall, way: "front" } as const;

  // ---------- The back wall with a round window, the left wall between the two ----------
  const round = off(ridge, 0, -48);
  const backWall = await one(b.linked({ body: floor, way: "back" }, "Back wall", -HOUSE.wall, [frontWall], (p) => {
    p.loop([footL, footR, eaveR, ridge, eaveL]);
    p.from(ridge, round);
    p.circle(round, 14);
  }, { regions: withHoles }));
  add("Walls (ginger)", [backWall]);
  const inner = D - HOUSE.wall;
  const sideHoles = [box([-inner + WINDOW.side, T + WINDOW.up], s), box([inner - WINDOW.side - s, T + WINDOW.up], s)];
  const leftWall = await one(b.linked({ body: floor, way: "left" }, "Left wall", -HOUSE.wall, [frontWall, backWall], (p) => {
    p.loop([[-inner, T], [inner, T], [inner, eave], [-inner, eave]]);
    hole(p, sideHoles[0], [-inner, T]);
    hole(p, sideHoles[1], [inner, T]);
  }, { regions: withHoles }));

  // ---------- Windows: candy glass filling each hole, an icing frame with a cross, a sill ----------
  const windows = async (name: string, wall: string, way: "front" | "left", holes: readonly (readonly P2[])[]) => {
    const on = { body: wall, way };
    const glass = await b.linked(on, `${name} window glass`, -4, [wall], (p) => holes.forEach((q) => p.loop(q)));
    b.move(glass, `Set the ${name.toLowerCase()} glass back in the wall`, way === "front" ? { y: 2 } : { x: 2 });
    const frames = await b.linked(on, `${name} window frames`, 2.5, [wall], (p) => {
      for (const q of holes) {
        p.loop(q);
        const refs = [off(q[0], -3, 0), off(q[0], 0, -3), off(q[2], 3, 0), off(q[2], 0, 3)];
        p.from(q[0], refs[0], refs[1]);
        p.from(q[2], refs[2], refs[3]);
        const outer = box(off(q[0], -3, -3), s + 6);
        p.square(refs, ...outer);
        p.loop(outer);
      }
    }, { regions: withHoles });
    const bars = await b.linked(on, `${name} window bars`, 2.5, [wall], (p) => holes.forEach((q) => cross(p, q, 3)));
    const sills = await b.linked(on, `${name} window sills`, 6, [wall], (p) => {
      for (const q of holes) {
        const refs = [off(q[0], 0, -3), off(q[0], 0, -7), off(q[0], -5, 0), off(q[1], 5, 0)];
        p.from(q[0], refs[0], refs[1], refs[2]);
        p.from(q[1], refs[3]);
        const sill = box(off(q[0], -5, -7), s + 10, 4);
        p.square(refs, ...sill);
        p.loop(sill);
      }
    });
    return { glass, frames, bars, sills };
  };
  const front = await windows("Front", frontWall, "front", frontHoles);
  add("Candy glass (glow)", front.glass);
  add("Window frames (icing)", [...front.frames, ...front.bars]);
  add("Window sills (toast)", front.sills);
  const side = await windows("Side", leftWall, "left", sideHoles);
  // The round window's glass is the hole itself, projected, so it follows the hole's size too.
  const onBack = { body: backWall, way: "back" } as const;
  const roundGlass = await b.linked(onBack, "Round window glass", -4, [], () => {}, { project: [{ body: backWall, edge: (e) => "kind" in e && e.kind === "circle" }] });
  b.move(roundGlass, "Set the round glass back in the wall", { y: -2 });
  add("Candy glass (glow)", roundGlass);
  const roundFrame = await one(b.linked(onBack, "Round window frame", 2.5, [backWall], (p) => {
    p.circle(round, 14);
    p.circle(round, 17);
  }, { regions: withHoles }));
  const roundBars = await one(b.linked({ body: roundFrame, way: "back" }, "Round window bars", 1.5, [roundFrame], (p) => {
    const ends = [off(round, -15.5, 0), off(round, 15.5, 0), off(round, 0, -15.5), off(round, 0, 15.5)];
    const near = [off(round, -1.5, 0), off(round, 1.5, 0), off(round, 0, -1.5), off(round, 0, 1.5)];
    p.from(round, ...ends, ...near);
    const [x, z] = round;
    const pts: P2[] = [[-1.5, -15.5], [1.5, -15.5], [1.5, -1.5], [15.5, -1.5], [15.5, 1.5], [1.5, 1.5], [1.5, 15.5], [-1.5, 15.5], [-1.5, 1.5], [-15.5, 1.5], [-15.5, -1.5], [-1.5, -1.5]].map(([dx, dz]) => [x + dx, z + dz]);
    p.square([...ends, ...near], ...pts);
    p.loop(pts);
  }));
  add("Window frames (icing)", [roundFrame, roundBars]);

  // ---------- Round the door: an icing arch on the wall, a step on the snow, a heart and a knob on the door ----------
  add("Door arch (icing)", await b.linked(onFront, "Door arch", 2.5, [door], (p) => {
    const [oL, oR, sL, sR] = [off(doorL, -4, 0), off(doorR, 4, 0), off(springL, -4, 0), off(springR, 4, 0)];
    p.line(doorR, oR);
    p.line(oR, sR);
    p.arc(sR, sL, springC);
    p.line(sL, oL);
    p.line(oL, doorL);
    p.line(doorL, springL);
    p.arc(springR, springL, springC);
    p.line(springR, doorR);
    p.from(doorR, oR);
    p.square([oR, springC], sR);
    p.level(springC, sL);
    p.square([sL, doorL], oL);
  }));
  const step = await one(b.linked({ body: snow, way: "up" }, "Door step", 4, [door, floor], (p) => {
    // Seen from above: the door's sides across, the floor's front edge and 14 in front of it.
    const [l, r, corner]: P2[] = [[-DOOR.half, yF + 2], [DOOR.half, yF + 2], [W, yF]];
    const refs = [off(l, -7, 0), off(r, 7, 0), off(corner, 0, -14)];
    p.from(l, refs[0]);
    p.from(r, refs[1]);
    p.from(corner, refs[2]);
    const pts = box([-DOOR.half - 7, yF - 14], 2 * DOOR.half + 14, 14);
    p.square([...refs, corner], ...pts);
    p.loop(pts);
  }));
  add("Door step (toast)", [step]);
  const onDoor = { body: door, way: "front" } as const;
  add("Door heart (pink)", await b.linked(onDoor, "Door heart", 1.5, [door], (p) => {
    // Each lobe's circle passes through the dip between them, 1.25 above the lobes' middles 3 out: radius √(3² + 1.25²) = 3.25.
    const m = off(springC, 0, -2);
    const dip = off(m, 0, 1.25);
    p.from(springC, m, dip, off(springC, 0, -10));
    for (const sx of [1, -1] as const) {
      const [lobe, tipX] = [off(m, 3 * sx, 0), off(m, 6.25 * sx, 0)];
      p.from(m, lobe);
      p.level(m, tipX);
      if (sx === 1) p.arc(tipX, dip, lobe);
      else p.arc(dip, tipX, lobe);
      p.line(tipX, off(springC, 0, -10));
    }
  }));
  add("Door knob (gold)", await b.linked(onDoor, "Door knob", 2.5, [door], (p) => {
    const at = off(doorR, -7, 32);
    p.from(doorR, at);
    p.circle(at, 2.5);
  }));

  // ---------- Icing strips down the walls' corners and piped dots along the front's foot ----------
  const strip = await b.linked(onFront, "Corner icing", 3, [frontWall], (p) => {
    const q: P2[] = [footL, off(footL, 4, 0), off(eaveL, 4, 0), eaveL];
    p.from(footL, q[1]);
    p.square([q[1], eaveL], q[2]);
    p.loop(q);
  });
  const strips = [...strip, ...mirror(strip, "YZ", "Corner icing, right")];
  add("Corner icing (icing)", [...strips, ...mirror(strips, "XZ", "Corner icing, back")]);
  const dot = await b.linked(onFront, "Piped dot", 2.5, [frontWall], (p) => {
    const at = off(footL, 7.5, 3);
    p.from(footL, at);
    p.circle(at, 3);
  });
  const dots = [...dot, ...(await b.bodiesOf(b.pattern(dot, "Piped dots along the front", { kind: "linear", direction: "X", spacing: 8.5, count: 6, join: false })))];
  add("Piped dots (icing)", [...dots, ...mirror(dots, "YZ", "Piped dots, other side")]);

  // ---------- Roof: the gable's corners seen on the plane across the middle of the house, from the ridge down to the eave
  // and out past the wall; set half its length back, so it stays over the middle whatever the house's depth ----------
  const roofLen = 2 * HOUSE.roofHalfY;
  const half = mid(eaveL, ridge);
  const up = (p: P2, d: number): P2 => off(p, 0, d);
  const leftRoof = await one(b.linked("XZ", "Left roof", roofLen, [frontWall], (p) => {
    const under = [TIP, eaveL, half, ridge];
    p.from(eaveL, TIP);
    for (const q of under) p.from(q, up(q, HOUSE.roof));
    p.loop([...under, ...under.map((q) => up(q, HOUSE.roof)).reverse()]);
  }));
  b.move([leftRoof], "Centre the roof over the house", { y: HOUSE.roofHalfY });
  const [rightRoof] = mirror([leftRoof], "YZ", "Right roof");
  add("Roof (toast)", [leftRoof, rightRoof]);
  const onRoof = { body: leftRoof, way: "front" } as const;

  // Where the slope is cut: the ends and middle are corners of the roof, the quarters the middles of its edges.
  const slope = [eaveL, mid(eaveL, half), half, mid(half, ridge), ridge];
  const tops = [mid(up(TIP, HOUSE.roof), up(eaveL, HOUSE.roof)), ...slope.map((q) => up(q, HOUSE.roof))];
  /** The roof's snow between tops `i` and `j` (each lump from one to the next, straight under the ridge cap), mirrored with `sx` -1. */
  const roofSnow = (p: LinkPen, sx: 1 | -1, i: number, j: number, tie: boolean) => {
    const m = flip(sx);
    // The eave's corner of the roof lies between the first two, under the first lump.
    for (let k = i; k < j; k++) p.line(m(tops[k]), m(tops[k + 1]));
    const high = tops.map((q) => up(q, HOUSE.snow));
    p.line(m(tops[j]), m(high[j]));
    p.line(m(high[i]), m(tops[i]));
    for (let k = i; k <= j; k++) if (tie && (k === i || k === j || k !== 1)) p.from(m(tops[k]), m(high[k]));
    for (let k = j; k > i; ) {
      const next = k === 2 && i === 0 ? 0 : k - 1;
      if (k === 5) p.line(m(high[k]), m(high[next]));
      else if (tie) lump(p, high[k], high[next], 28, sx);
      else {
        const c = arcCentre(high[k], high[next], 28);
        if (sx === 1) p.arc(high[k], high[next], c);
        else p.arc(m(high[next]), m(high[k]), m(c));
      }
      k = next;
    }
  };
  const snowFront = await one(b.linked(onRoof, "Roof snow, front", -(CHIMNEY.y0 - yR), [leftRoof], (p) => roofSnow(p, 1, 0, 5, true)));
  // Each next length starts on the last one's end face; the middle one leaves room for the chimney.
  const behindFront = { body: snowFront, way: "back" } as const;
  const snowMid = await b.linked(behindFront, "Roof snow by the chimney", CHIMNEY.y1 - CHIMNEY.y0, [leftRoof, snowFront], (p) => {
    roofSnow(p, 1, 0, 2, false);
    roofSnow(p, 1, 3, 5, false);
  });
  const snowBack = await one(b.linked({ body: snowMid[0], way: "back" }, "Roof snow, back", HOUSE.roofHalfY - CHIMNEY.y1, [leftRoof, snowFront], (p) => roofSnow(p, 1, 0, 5, false)));
  const rightSnow = await one(b.linked({ body: rightRoof, way: "front" }, "Right roof snow", -roofLen, [rightRoof], (p) => roofSnow(p, -1, 0, 5, true)));
  add("Roof snow (snow)", [snowFront, ...snowMid, snowBack, rightSnow]);
  const top = up(ridge, HOUSE.roof + HOUSE.snow);
  const quarter = up(slope[3], HOUSE.roof + HOUSE.snow);
  const cap = await one(b.linked({ body: snowFront, way: "front" }, "Ridge cap", -roofLen, [snowFront, rightSnow], (p) => {
    const flat = up(top, 5);
    const [l, r] = [quarter, flip(-1)(quarter)];
    p.from(top, flat);
    const [lt, rt]: P2[] = [[l[0], flat[1]], [r[0], flat[1]]];
    p.square([l, r, flat], lt, rt);
    p.loop([l, top, r, rt, lt]);
  }));
  add("Ridge cap (icing)", [cap]);

  // Jelly sweets along the ridge: a dome drawn on the cap's end, standing on its top.
  const sweet = await one(b.linked({ body: cap, way: "front" }, "Jelly sweet", -10, [cap], (p) => {
    const foot: P2 = [0, CAP_TOP];
    const c = up(foot, 6);
    const [r, l, rt, lt] = [off(foot, 7, 0), off(foot, -7, 0), off(c, 7, 0), off(c, -7, 0)];
    p.from(foot, c, r);
    p.square([r, c], rt);
    p.level(c, lt);
    p.square([lt, foot], l);
    p.line(l, r);
    p.line(r, rt);
    p.arc(rt, lt, c);
    p.line(lt, l);
  }));
  b.move([sweet], "Set the first sweet in from the end", { y: 4.5 });
  const sweets = [sweet, ...(await b.bodiesOf(b.pattern([sweet], "Jelly sweets along the ridge", { kind: "linear", direction: "Y", spacing: 19, count: 8, join: false })))];
  ["red", "green", "yellow", "purple", "orange", "pink", "red", "green"].forEach((c, i) => add(`Jelly sweets (${c})`, [sweets[i]]));

  // ---------- Chimney: standing on the roof between the snows, a cap on it, snow on that, icing mortar on its front ----------
  const { x0, x1, y0, y1 } = CHIMNEY;
  const [cl, cr]: P2[] = [[x0, CHIMNEY.top], [x1, CHIMNEY.top]];
  const chimney = await one(b.linked(behindFront, "Chimney", y1 - y0, [leftRoof], (p) => {
    p.from(tops[3], cr);
    p.square([tops[2], cr], cl);
    p.loop([tops[2], tops[3], cr, cl]);
  }));
  add("Chimney (brick)", [chimney]);
  const chimneyCap = await one(b.linked({ body: chimney, way: "front" }, "Chimney cap", -(y1 - y0 + 6), [chimney], (p) => {
    const refs = [off(cl, -3, 0), off(cr, 3, 0), off(cl, 0, 6)];
    p.from(cl, refs[0], refs[2]);
    p.from(cr, refs[1]);
    const q = box(refs[0], x1 - x0 + 6, 6);
    p.square(refs, ...q);
    p.loop(q);
  }));
  b.move([chimneyCap], "Bring the chimney cap forward", { y: -3 });
  add("Chimney cap (toast)", [chimneyCap]);
  add("Chimney snow (snow)", await b.linked({ body: chimneyCap, way: "front" }, "Chimney snow", -(y1 - y0 + 6), [chimneyCap], (p) => {
    const [l, r]: P2[] = [[x0 - 3, CHIMNEY.top + 6], [x1 + 3, CHIMNEY.top + 6]];
    const m = mid(l, r);
    const [l5, m5, r5] = [up(l, 5), up(m, 5), up(r, 5)];
    p.from(l, l5);
    p.from(m, m5);
    p.from(r, r5);
    p.line(l, r);
    p.line(r, r5);
    lump(p, r5, m5, 8);
    lump(p, m5, l5, 9);
    p.line(l5, l);
  }));
  add("Chimney mortar (icing)", await b.linked({ body: chimney, way: "front" }, "Chimney mortar", 1, [chimney], (p) => {
    // The outer edges from the chimney's corners, the middle joint from its middle, so the bricks follow its width.
    const gap = 1.5;
    const m = mid(cl, cr);
    const rows = Array.from({ length: 5 }, (_, i) => gap + i * (5 + gap));
    const low = rows.at(-1)! + 5 + gap;
    const outer: P2[] = [off(cl, 0, -low), off(cr, 0, -low), cr, cl];
    const joint = [off(m, -gap / 2, 0), off(m, gap / 2, 0)];
    const lefts = [gap, 3 * gap, 4 * gap].map((d) => off(cl, d, 0));
    const rights = [gap, 3 * gap, 4 * gap].map((d) => off(cr, -d, 0));
    const levels = rows.flatMap((d) => [off(cl, 0, -d), off(cl, 0, -d - 5)]);
    p.from(cl, outer[0], ...lefts, ...levels);
    p.from(cr, ...rights);
    p.from(m, ...joint);
    p.square([cr, outer[0]], outer[1]);
    p.loop(outer);
    rows.forEach((d, row) => {
      const across = row % 2 === 0 ? [[lefts[0], joint[0]], [joint[1], rights[0]]] : [[lefts[0], lefts[1]], [lefts[2], rights[2]], [rights[1], rights[0]]];
      for (const [x0, x1] of across) {
        const q = box([x0[0], cl[1] - d - 5], x1[0] - x0[0], 5);
        p.square([...levels, x0, x1], ...q);
        p.loop(q);
      }
    });
  }, { regions: withHoles }));

  // ---------- The gables' icing trim: scallops hanging from the roof's edge, and Christmas lights along it ----------
  const trim = await one(b.linked(onRoof, "Gable trim", 2, [leftRoof], (p) => {
    const roof = [TIP, eaveL, half, ridge].map((q) => up(q, HOUSE.roof)).reverse();
    p.line(ridge, roof[0]);
    for (let i = 0; i + 1 < roof.length; i++) p.line(roof[i], roof[i + 1]);
    p.line(roof.at(-1)!, TIP);
    const hang = [TIP, ...slope];
    for (let i = 0; i + 1 < hang.length; i++) lump(p, hang[i], hang[i + 1], 22);
  }));
  const [rightTrim] = mirror([trim], "YZ", "Gable trim, right");
  add("Gable trim (icing)", [trim, rightTrim, ...mirror([trim, rightTrim], "XZ", "Gable trim, back")]);
  const lights = await b.linked({ body: trim, way: "front" }, "Christmas lights", 2.6, [trim], (p) => {
    for (const q of [TIP, ...slope.slice(0, 4)]) {
      const at = off(q, q === TIP ? 5 : 0, q === TIP ? 9 : 6);
      p.from(q, at);
      p.circle(at, 2.6);
    }
  });
  const otherLights = mirror(lights, "YZ", "Christmas lights, right");
  const lightColours = ["red", "green", "yellow", "blue", "red"];
  lights.forEach((id, i) => add(`Lights (${lightColours[i]})`, [id, otherLights[i]]));

  // ---------- Icicles under both eaves: three at a time from the eave's edge ----------
  const spikes = await one(b.linked({ body: leftRoof, way: "left" }, "Icicles", -4, [leftRoof], (p) => {
    const corner: P2 = [yR, TIP[1]];
    const pts = ([[2, 0], [17, -12], [14, -2], [11, -16], [8, -2], [5, -9]] as P2[]).map((q) => off(corner, ...q));
    pts.splice(1, 0, off(corner, 20, 0));
    p.from(corner, ...pts);
    p.loop(pts);
  }));
  const icicles = [spikes, ...(await b.bodiesOf(b.pattern([spikes], "Icicles along the eave", { kind: "linear", direction: "Y", spacing: 18.5, count: 8, join: false })))];

  // ---------- The left side's kit mirrored to the right ----------
  const kit: [string, readonly string[]][] = [["Walls (ginger)", [leftWall]], ["Candy glass (glow)", side.glass], ["Window frames (icing)", [...side.frames, ...side.bars]], ["Window sills (toast)", side.sills], ["Icicles (ice)", icicles]];
  const left = kit.flatMap(([, ids]) => ids);
  const right = mirror(left, "YZ", "Right side");
  for (const [group, ids] of kit) add(group, ids.flatMap((id) => [id, right[left.indexOf(id)]]));

  // ---------- Wreath in the front gable, hung from the ridge: a leafy ring, a red bow, three berries ----------
  const wc = off(ridge, 0, -50);
  const wreath = await one(b.linked(onFront, "Wreath", 4, [frontWall], (p) => {
    const at = (k: number) => polar(wc, 19, deg(30 * k));
    const [c, h] = [19 * Math.cos(deg(30)), 9.5];
    const refs = [19, -19, h, -h, c, -c].flatMap((d) => [off(wc, d, 0), off(wc, 0, d)]);
    p.from(ridge, wc);
    p.from(wc, ...refs);
    const leaves = Array.from({ length: 12 }, (_, k) => at(k));
    p.square(refs, ...leaves);
    leaves.forEach((q, k) => lump(p, q, leaves[(k + 1) % 12], 6));
    p.circle(wc, 12);
  }, { regions: withHoles }));
  add("Wreath (pine)", [wreath]);
  const onWreath = { body: wreath, way: "front" } as const;
  add("Wreath bow (red)", await b.linked(onWreath, "Wreath bow", 2, [wreath], (p) => {
    const m = off(wc, 0, -16);
    const pts = ([[-14, -6], [-3, -2], [3, -2], [14, -6], [14, 6], [3, 2], [-3, 2], [-14, 6]] as P2[]).map((q) => off(m, ...q));
    const refs = [...[-14, -3, 3, 14].map((d) => off(m, d, 0)), ...[-6, -2, 2, 6].map((d) => off(m, 0, d))];
    p.from(wc, m);
    p.from(m, ...refs);
    p.square(refs, ...pts);
    p.loop(pts);
  }));
  add("Berries (red)", await b.linked(onWreath, "Berries", 2, [wreath], (p) => {
    for (const [dx, dz] of [[-10, 12], [0, 15.5], [10, 12]]) {
      p.from(wc, off(wc, dx, dz));
      p.circle(off(wc, dx, dz), 2.2);
    }
  }));

  // ---------- Candy canes either side of the door, drawn on the step's front face, the left one mirrored ----------
  const caneFoot: P2 = [-DOOR.half - 7, S];
  const caneSketch = await b.linkedSketch({ body: step, way: "front" }, "Candy cane sketch", [step], (p) => cane(p, caneFoot));
  const white = await b.linkedExtrude(caneSketch, "Candy cane white", -7, (r) => stripe(caneFoot, r) % 2 === 0);
  const red = await b.linkedExtrude(caneSketch, "Candy cane red", -7, (r) => stripe(caneFoot, r) % 2 === 1);
  const otherCane = mirror([...white, ...red], "YZ", "Other candy cane");
  add("Candy cane stripes (icing)", [...white, ...otherCane.slice(0, white.length)]);
  add("Candy cane stripes (red)", [...red, ...otherCane.slice(white.length)]);

  // ---------- A path of candy stepping stones from the step to the board's edge ----------
  const onSnow = { body: snow, way: "up" } as const;
  const stones = await b.linked(onSnow, "Stepping stones", 2, [step], (p) => {
    const front: P2 = [0, yF - 14];
    for (let i = 0; i < 5; i++) {
      const at = off(front, i % 2 === 0 ? -4 : 4, -12 - 20 * i);
      p.from(front, at);
      p.circle(at, 9);
    }
  });
  ["pink", "yellow", "green", "pink", "yellow"].forEach((c, i) => add(`Stepping stones (${c})`, [stones[i]]));

  // ---------- Two Christmas trees: a trunk, four star tiers each on the last, sweets, a gold star; the left one mirrored ----------
  const tc: P2 = [-135, -45];
  const trunk = await one(b.linked(onSnow, "Tree trunk", 12, [], (p) => p.circle(tc, 6)));
  const tiers: string[] = [];
  for (const [i, r] of [34, 27, 20, 12].entries())
    tiers.push(await one(b.linked({ body: tiers.at(-1) ?? trunk, way: "up" }, `Tree tier ${i + 1}`, i === 3 ? 12 : 14, [], (p) => p.loop(star(tc, r, r * 0.62, 8, i % 2 === 0 ? 0 : 22.5)))));
  const tierTop = S + 12 + 14 * 3 + 12;
  const post = await one(b.linked({ body: tiers[3], way: "up" }, "Tree star post", 8, [], (p) => p.loop(box(off(tc, -1.5, -1.5), 3))));
  const treeStar = await one(b.linked({ body: post, way: "front" }, "Tree star", 2, [], (p) => p.loop(star([tc[0], tierTop + 9], 9, 4, 5))));
  // On top of a tier, in its points' directions, where the next tier (turned half a point) leaves it bare.
  const baubles: string[][] = [];
  for (const [i, r] of [[0, 28], [1, 22]] as const)
    baubles.push(await b.linked({ body: tiers[i], way: "up" }, `Baubles on tier ${i + 1}`, 3, [], (p) => {
      for (let k = 0; k < 8; k++) p.circle(polar(tc, r, deg(45 * k + 22.5 * i)), 2.5);
    }));
  const tree = [trunk, ...tiers, post, treeStar, ...baubles[0], ...baubles[1]];
  const tree2 = mirror(tree, "YZ", "Other tree");
  const both = (ids: readonly string[]) => ids.flatMap((id) => [id, tree2[tree.indexOf(id)]]);
  add("Tree trunks (bark)", both([trunk]));
  add("Tree tiers (pine)", both(tiers));
  add("Tree stars (gold)", both([post, treeStar]));
  add("Baubles (red)", both(baubles[0]));
  add("Baubles (gold)", both(baubles[1]));

  // ---------- Presents: a box, a ribbon cross on its top and a ribbon down each side ----------
  for (const [m, w, h, colour, ribbon] of [[[-108, -100], 18, 14, "red", "gold"], [[-82, -118], 14, 11, "blue", "icing"]] as const) {
    const [cx, cy] = m;
    const at = box([cx - w / 2, cy - w / 2], w);
    const present = await one(b.linked(onSnow, "Present", h, [], (p) => p.loop(at)));
    add(`Presents (${colour})`, [present]);
    const ribbons = await b.linked({ body: present, way: "up" }, "Ribbon on top", 1, [present], (p) => cross(p, at, 4));
    for (const [way, c] of [["front", cx], ["back", cx], ["left", cy], ["right", cy]] as const)
      ribbons.push(...(await b.linked({ body: present, way }, `Ribbon, ${way}`, 1, [present], (p) => {
        const [low, high]: P2[] = [[c, S], [c, S + h]];
        const refs = [off(low, -2, 0), off(low, 2, 0)];
        p.from(low, ...refs);
        const q = box(refs[0], 4, h);
        p.square([...refs, high], ...q);
        p.loop(q);
      })));
    add(`Ribbons (${ribbon})`, ribbons);
  }

  // ---------- A gingerbread man on the path's right, leaning on an icing foot: icing eyes and smile, gumdrop buttons ----------
  const mc: P2 = [60, S + 7];
  const foot = await one(b.linked(onSnow, "Gingerbread man's foot", 5, [], (p) => p.loop(box([mc[0] - 8, yF - 37], 16, 6))));
  const cookie = await one(b.linked({ body: foot, way: "front" }, "Gingerbread man", 5, [], (p) => man(p, mc)));
  add("Gingerbread man (ginger)", [cookie]);
  const onMan = { body: cookie, way: "front" } as const;
  const icing = await b.linked(onMan, "Gingerbread man icing", 1, [], (p) => {
    for (const x of [-3, 3]) p.circle(off(mc, x, 33), 1.3);
    for (const x of [-3, -1, 1, 3]) p.circle(off(mc, x, 27.5 - (x * x) / 6), 0.7);
    for (const x of [-11.5, 11.5]) p.loop(box(off(mc, x - 0.6, 15.2), 1.2, 3.6));
  });
  add("Gingerbread man icing (icing)", [foot, ...icing]);
  const buttons = await b.linked(onMan, "Gingerbread man buttons", 1.5, [], (p) => [8, 13, 18].forEach((z) => p.circle(off(mc, 0, z), 1.6)));
  buttons.forEach((id, i) => add(`Gingerbread man buttons (${["red", "green", "red"][i]})`, [id]));

  // ---------- A marshmallow snowman: three stacked, coal eyes and buttons, a carrot nose, stick arms, a hat ----------
  const sc: P2 = [110, -112];
  const mallows: string[] = [];
  const sizes = [[14, 22], [11, 18], [8, 15]] as const;
  for (const [i, [r, h]] of sizes.entries())
    mallows.push(await one(b.linked({ body: mallows.at(-1) ?? snow, way: "up" }, `Marshmallow ${i + 1}`, h, [], (p) => p.loop(Array.from({ length: 8 }, (_, k) => polar(sc, r / Math.cos(deg(22.5)), deg(22.5 + 45 * k)))))));
  add("Snowman (snow)", mallows);
  const face: P2 = [sc[0], S + 22 + 18 + 8];
  const onHead = { body: mallows[2], way: "front" } as const;
  add("Snowman coal (coal)", await b.linked(onHead, "Snowman eyes", 1, [], (p) => [-2, 2].forEach((x) => p.circle(off(face, x, 3), 1.1))));
  add("Snowman nose (orange)", await b.linked(onHead, "Snowman nose", 7, [], (p) => p.circle(off(face, 0, -1), 1.3)));
  add("Snowman coal (coal)", await b.linked({ body: mallows[1], way: "front" }, "Snowman buttons", 1.5, [], (p) => [4, 9, 14].forEach((z) => p.circle([sc[0], S + 22 + z], 1.5))));
  const brim = await one(b.linked({ body: mallows[2], way: "up" }, "Hat brim", 1.5, [], (p) => p.circle(sc, 9)));
  const crown = await one(b.linked({ body: brim, way: "up" }, "Hat crown", 9, [brim], (p) => p.circle(sc, 5.5)));
  add("Snowman hat (coal)", [brim, crown]);
  add("Snowman hat band (red)", await b.linked({ body: brim, way: "up" }, "Hat band", 2, [brim], (p) => {
    p.circle(sc, 5.5);
    p.circle(sc, 6.2);
  }, { regions: withHoles }));
  for (const way of ["left", "right"] as const) {
    const arm = await one(b.linked({ body: mallows[1], way }, `Snowman arm, ${way}`, 18, [], (p) => p.loop(box([sc[1] - 0.8, S + 22 + 12], 1.6))));
    const out = way === "left" ? sc[0] - 11 - 14 : sc[0] + 11 + 12.4;
    const twig = await one(b.linked({ body: arm, way: "up" }, `Snowman twig, ${way}`, 7, [], (p) => p.loop(box([out, sc[1] - 0.8], 1.6))));
    add("Snowman arms (bark)", [arm, twig]);
  }

  b.doc = paintHouse(b.doc, groups);
  return { builder: b, groups };
}

/** The project file shipped as Insert ▾'s Gingerbread house (workspaces/design/src/samples/gingerbread-house.spindle). */
export async function houseProject(b: LinkedBuilder): Promise<string> {
  const project = emptyProject("Christmas gingerbread house");
  return projectToJson({ ...project, workspaces: { ...project.workspaces, design: b.doc } });
}
