// A small helper for building a showpiece design through Design's own document edits (the same calls the tools
// make), the way demo-drone.ts does, for the robot arm (Ben, 2026-12-10). Every item is put in by the app's own
// functions; nothing is written into the file by hand. A Combine that the kernel refuses today is taken back out and
// reported, so the design never holds a failed item, and the parts it would have joined stay as separate bodies.
// Node-only, like node-kernel.ts.

import type { KernelCalls } from "@fission/core";
import type { SketchRegion } from "@fission/core";
import { insertPreset, numberPieces, type DesignDocument } from "../../../workspaces/design/src/document.ts";
import { addSketch, drawArc, drawCircle, drawLine } from "../../../workspaces/design/src/sketch.ts";
import { drawPlan, shapePlan } from "../../../workspaces/design/src/sketch-shapes.ts";
import { extrudeSketch, setExtrudeSymmetric } from "../../../workspaces/design/src/extrude.ts";
import { insertPattern } from "../../../workspaces/design/src/pattern.ts";
import type { PatternValues } from "../../../workspaces/design/src/pattern-values.ts";
import { insertCombine } from "../../../workspaces/design/src/combine.ts";
import { insertMove, NO_MOVE } from "../../../workspaces/design/src/move.ts";
import type { MoveValues } from "../../../workspaces/design/src/move.ts";
import { insertDuplicates } from "../../../workspaces/design/src/duplicate.ts";
import { renameItem, usedSketchHidden } from "../../../workspaces/design/src/timeline-edits.ts";
import { BodyCache, rebuildTimeline } from "../../../workspaces/design/src/rebuild.ts";
import { regionRef, sketchRegions } from "../../../workspaces/design/src/regions.ts";
import { freshDesign } from "../../../workspaces/design/src/start-fresh.ts";

export type P2 = readonly [number, number];
export type Plane = "XY" | "XZ" | "YZ";

/**
 * A closed outline piece by piece, as the line and arc tools draw it: each piece starts where the last one ended. An
 * `arc` turns anticlockwise round its centre to its end, a `cw` arc clockwise (drawn as the same arc the other way).
 */
export type Piece = { line: P2 } | { arc: P2; centre: P2 } | { cw: P2; centre: P2 };

/** The drawing calls a sketch's `draw` gets. */
export interface Pen {
  /** A closed loop of lines through `pts`. */
  loop(pts: readonly P2[]): void;
  /** A closed outline starting at `start`, then each piece; the last piece must end at `start`. */
  path(start: P2, pieces: readonly Piece[]): void;
  circle(centre: P2, r: number): void;
  /** A regular polygon, `r` its corners' distance, its first corner at `turn` degrees (the Polygon tool's first corner is at 0). */
  polygon(centre: P2, r: number, sides: number, turn?: number): void;
  /** A hexagon `across` its flats, two flats square to the sketch's y. */
  hexagon(centre: P2, across: number): void;
  rect(a: P2, b: P2): void;
  /** One line, its ends new points (a loop drawn piece by piece meets where its ends lie on each other). */
  line(a: P2, b: P2): void;
  /** One arc from `a` anticlockwise round `centre` to `b`. */
  arc(a: P2, b: P2, centre: P2): void;
}

export interface ExtrudeOptions {
  symmetric?: boolean;
  flip?: boolean;
  /** Which of the sketch's regions to extrude (all the kept ones go in one extrude); every region when left out and the sketch has several. */
  regions?: (r: SketchRegion) => boolean;
  operation?: { operation: "join" | "cut" | "intersect"; bodies: string[] };
}

const close = (a: P2, b: P2) => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;

export class Builder {
  doc: DesignDocument = freshDesign();
  /** What could not be joined, in words, for the report. */
  readonly separate: string[] = [];
  readonly joined: string[] = [];
  protected readonly cache: BodyCache;
  readonly kernel: KernelCalls;
  constructor(kernel: KernelCalls) {
    this.kernel = kernel;
    this.cache = new BodyCache(kernel);
  }

  protected named(id: string, name: string): void {
    // A name already used gets the next free number, as the app's own names do ("Hose clamp 2").
    for (let n = 1; n < 1000; n++) {
      const r = renameItem(this.doc, id, n === 1 ? name : `${name} ${n}`);
      if (!("refused" in r)) {
        this.doc = r.doc;
        return;
      }
      if (!/taken|already/i.test(r.refused)) throw new Error(`${name}: ${r.refused}`);
    }
    throw new Error(`${name}: no free name`);
  }

  /** A sketch on an origin plane with `draw` in it, named; its id. */
  sketch(plane: Plane, name: string, draw: (pen: Pen) => void): string {
    const s = addSketch(this.doc, plane);
    this.doc = s.doc;
    const id = s.id;
    // A line or arc ending where another does shares its point, as a click there does: two points in one place come apart
    // when one is dragged (Ben 2026-12-22).
    const end = (at: P2): P2 | string => {
      const s = this.doc.sketches.find((x) => x.id === id)!;
      const ends = new Set(s.curves.flatMap((c) => (c.kind === "circle" ? [] : [c.start, c.end])));
      return s.points.find((p) => ends.has(p.id) && close([p.x, p.y], at))?.id ?? at;
    };
    const pen: Pen = {
      loop: (pts) => {
        for (let i = 0; i < pts.length; i++) this.doc = drawLine(this.doc, id, end(pts[i]), end(pts[(i + 1) % pts.length])).doc;
      },
      path: (start, pieces) => {
        let at = start;
        for (const p of pieces) {
          if ("line" in p) {
            this.doc = drawLine(this.doc, id, end(at), end(p.line)).doc;
            at = p.line;
          } else if ("cw" in p) {
            this.doc = drawArc(this.doc, id, end(p.cw), end(at), p.centre).doc;
            at = p.cw;
          } else {
            this.doc = drawArc(this.doc, id, end(at), end(p.arc), p.centre).doc;
            at = p.arc;
          }
        }
        if (!close(at, start)) throw new Error(`${name}: the outline ends at ${at} not ${start}`);
      },
      circle: (c, r) => {
        this.doc = drawCircle(this.doc, id, c, r).doc;
      },
      polygon: (c, r, sides, turn = 0) => {
        const a = (turn * Math.PI) / 180;
        const plan = shapePlan("polygon", [c, [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]], sides);
        if ("note" in plan) throw new Error(plan.note);
        const d = drawPlan(this.doc, id, plan);
        if (d === null) throw new Error(`${name}: the polygon tool refused it`);
        this.doc = d;
      },
      hexagon: (c, across) => pen.polygon(c, across / Math.sqrt(3), 6),
      rect: (a, b) => pen.loop([[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]]),
      line: (a, b) => {
        this.doc = drawLine(this.doc, id, end(a), end(b)).doc;
      },
      arc: (a, b, c) => {
        this.doc = drawArc(this.doc, id, end(a), end(b), c).doc;
      },
    };
    draw(pen);
    this.named(id, name);
    return id;
  }

  /** An extrude of `sketch` by `distance`, named; the body it makes (`body:<id>`). */
  async extrude(sketch: string, name: string, distance: number, o: ExtrudeOptions = {}): Promise<string> {
    let region;
    let more: { sketch: string; region: ReturnType<typeof regionRef> }[] = [];
    const content = this.doc.sketches.find((s) => s.id === sketch);
    if (content === undefined) throw new Error(`${name}: no sketch ${sketch}`);
    const found = await sketchRegions(this.kernel, content);
    if (found.regions.length > 1 || o.regions !== undefined) {
      const kept = found.regions.filter((r) => (o.regions ?? (() => true))(r));
      if (kept.length === 0) throw new Error(`${name}: no region picked of ${found.regions.length}`);
      const bad = kept.find((r) => !r.extrudes);
      if (bad) throw new Error(`${name}: a region can't be extruded: ${bad.refused}`);
      region = regionRef(kept[0], found.ids);
      more = kept.slice(1).map((r) => ({ sketch, region: regionRef(r, found.ids) }));
    }
    const e = extrudeSketch(this.doc, sketch, distance, o.flip ?? false, region, o.operation ?? null, more);
    this.doc = e.doc;
    if (o.symmetric) this.doc = setExtrudeSymmetric(this.doc, true, e.id);
    // As the app does once a solid is made from a sketch: the sketch's eye shut, so it isn't drawn where the body left.
    this.doc = usedSketchHidden(this.doc, sketch);
    this.named(e.id, name);
    return `body:${e.id}`;
  }

  /** Sketch and extrude in one go: the sketch is named "<name> sketch". */
  async part(plane: Plane, name: string, distance: number, draw: (pen: Pen) => void, o: ExtrudeOptions = {}): Promise<string> {
    return this.extrude(this.sketch(plane, `${name} sketch`, draw), name, distance, o);
  }

  /** Sketch and extrude of a sketch with several regions: every body the extrude makes (its pieces numbered). */
  async parts(plane: Plane, name: string, distance: number, draw: (pen: Pen) => void, o: ExtrudeOptions = {}): Promise<string[]> {
    const main = await this.part(plane, name, distance, draw, o);
    return this.bodiesOf(main.slice("body:".length));
  }

  /** A ball (Insert's Sphere preset) of diameter `d`, named, moved so its centre is at `at`; its body. */
  sphere(name: string, d: number, at: readonly [number, number, number]): string {
    const s = insertPreset(this.doc, "sphere", d, d, d);
    this.doc = s.doc;
    this.named(s.id, name);
    // The preset rests on the floor: its centre at height d / 2.
    if (at[0] !== 0 || at[1] !== 0 || at[2] !== d / 2) this.move([`body:${s.id}`], `Place ${name.toLowerCase()}`, { x: at[0], y: at[1], z: at[2] - d / 2 });
    return `body:${s.id}`;
  }

  move(bodies: readonly string[], name: string, v: Partial<MoveValues>, kind: "move" | "rotate" = "move"): string {
    const m = insertMove(this.doc, bodies, { ...NO_MOVE, ...v }, kind);
    this.doc = m.doc;
    this.named(m.id, name);
    return m.id;
  }

  /** Copies of `bodies` mirrored across an origin plane; the copies' bodies. */
  mirror(bodies: readonly string[], plane: Plane, name: string): string[] {
    const d = insertDuplicates(this.doc, bodies, plane);
    this.doc = d.doc;
    d.ids.forEach((id, i) => this.named(id, d.ids.length === 1 ? name : `${name} ${i + 1}`));
    return d.ids.map((id) => `body:${id}`);
  }

  /** A pattern of `bodies`; the pattern item's id. */
  pattern(bodies: readonly string[], name: string, values: PatternValues): string {
    const p = insertPattern(this.doc, bodies, values);
    this.doc = p.doc;
    this.named(p.id, name);
    return p.id;
  }

  /** Rebuilds the whole design; every item's result. */
  async build() {
    return rebuildTimeline(this.doc, this.cache, this.kernel);
  }

  /** The bodies the item `id` made, as the last build says. */
  async bodiesOf(id: string): Promise<string[]> {
    const b = await this.build();
    const r = b.results[id];
    if (r?.status !== "built") throw new Error(`${id} did not build: ${JSON.stringify(r).slice(0, 300)}`);
    // The pieces a Pattern makes get their body numbers once built, as the app numbers them after a rebuild.
    this.doc = numberPieces(this.doc, Object.keys(b.bodies));
    return r.bodies ?? [];
  }

  /**
   * A Combine joining `tools` into `target`, named, kept only when the kernel builds it; otherwise taken back out
   * and the reason kept for the report. True when it was kept.
   */
  async join(target: string, tools: readonly string[], name: string): Promise<boolean> {
    const before = this.doc;
    const c = insertCombine(this.doc, target, tools, "join");
    this.doc = c.doc;
    this.named(c.id, name);
    const b = await this.build();
    const r = b.results[c.id];
    if (r?.status === "built" && r.warning === undefined) {
      this.joined.push(name);
      return true;
    }
    this.doc = before;
    const why = r && "message" in r ? String((r as { message: unknown }).message) : JSON.stringify(r);
    this.separate.push(`${name}: ${why.replace(/^.*?can't be made: /, "")}`);
    return false;
  }

  /** A Combine cutting `tools` from `target`, named; must build. */
  async cut(target: string, tools: readonly string[], name: string): Promise<void> {
    const c = insertCombine(this.doc, target, tools, "cut");
    this.doc = c.doc;
    this.named(c.id, name);
    const b = await this.build();
    const r = b.results[c.id];
    if (r?.status !== "built") throw new Error(`${name} failed: ${JSON.stringify(r).slice(0, 400)}`);
  }

  /** Every built body's box (min and max corner), from its view's corners and display mesh. */
  async boxes(): Promise<Record<string, { min: number[]; max: number[] }>> {
    const b = await this.build();
    const out: Record<string, { min: number[]; max: number[] }> = {};
    for (const [id, body] of Object.entries(b.bodies)) {
      const v = await this.cache.view(body.handle);
      const pos = v.mesh.positions;
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], pos[i + k]);
        max[k] = Math.max(max[k], pos[i + k]);
      }
      out[id] = { min, max };
    }
    return out;
  }

  /** Every built body's view (exact volume, bounds, counts, display mesh), by body id. */
  async views(): Promise<Record<string, Awaited<ReturnType<BodyCache["view"]>>>> {
    const b = await this.build();
    const out: Record<string, Awaited<ReturnType<BodyCache["view"]>>> = {};
    for (const [id, body] of Object.entries(b.bodies)) out[id] = await this.cache.view(body.handle);
    return out;
  }

  async done(): Promise<void> {
    await this.cache.clear();
  }
}

// --- plane geometry ---

export const deg = (a: number) => (a * Math.PI) / 180;
export const polar = (c: P2, r: number, a: number): P2 => [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];

/**
 * The outline round two circles (a tapered link with round ends), anticlockwise: the outer tangent lines and the
 * far arc of each circle. As pieces from its start point.
 */
export function hull(c1: P2, r1: number, c2: P2, r2: number): { start: P2; pieces: Piece[] } {
  const dx = c2[0] - c1[0];
  const dy = c2[1] - c1[1];
  const L = Math.hypot(dx, dy);
  const th = Math.atan2(dy, dx);
  const phi = Math.acos((r1 - r2) / L);
  const a1 = polar(c1, r1, th - phi);
  const b1 = polar(c2, r2, th - phi);
  const b2 = polar(c2, r2, th + phi);
  const a2 = polar(c1, r1, th + phi);
  return { start: a1, pieces: [{ line: b1 }, { arc: b2, centre: c2 }, { line: a2 }, { arc: a1, centre: c1 }] };
}

/** The point on a line from a to b, `t` of the way along. */
export const lerp = (a: P2, b: P2, t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Point in polygon (even-odd). */
export function inside(p: P2, poly: readonly P2[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
