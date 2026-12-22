// A Builder (robot-builder.ts) for designs whose parts follow each other, as a careful person links them: a sketch
// started on the flat face its part sits on (addFaceSketch, picked through Design's own `sketchSpot`), its points
// landed on earlier bodies' corners, middles and centres (`sketchEdgeTargets`, pinned by `pinNewPoints` as a click
// there is) or an earlier body's edges projected into it, and every other point tied to those with Horizontal,
// Vertical and Distance constraints. Changing an early sketch then carries the rest with it. Node-only.
//
// Coordinates: a sketch on a face square to an axis has the world's own two coordinates while nothing has been changed
// (drawnFrame): (x, y) on a level face, (x, z) on a front or back one, (y, z) on a side one.

import type { KernelCalls, SketchRegion } from "@fission/core";
import { addConstraint, readAnswer, solverRequest, type NewConstraint } from "../../../workspaces/design/src/constraints.ts";
import { sketchEdgeTargets, type EdgeTarget } from "../../../workspaces/design/src/face-edges.ts";
import { sketchSpot } from "../../../workspaces/design/src/face-pick.ts";
import { edgeShape, projectPick } from "../../../workspaces/design/src/projection.ts";
import { joinBodies, shownBodies, type Scene } from "../../../workspaces/design/src/scene.ts";
import { addFaceSketch, addSketch, drawArc, drawCircle, drawLine, drawPoint, pinNewPoints, projectEdges } from "../../../workspaces/design/src/sketch.ts";
import { toggleConstruction } from "../../../workspaces/design/src/construction.ts";
import { regionRef, sketchRegions } from "../../../workspaces/design/src/regions.ts";
import { extrudeSketch } from "../../../workspaces/design/src/extrude.ts";
import { usedSketchHidden } from "../../../workspaces/design/src/timeline-edits.ts";
import type { DesignDocument } from "../../../workspaces/design/src/document.ts";
import { Builder, type P2 } from "./robot-builder.ts";

/** Which way a flat face looks. */
export type Way = "up" | "down" | "front" | "back" | "left" | "right";
const WAYS: Record<Way, readonly [number, number, number]> = { up: [0, 0, 1], down: [0, 0, -1], front: [0, -1, 0], back: [0, 1, 0], left: [-1, 0, 0], right: [1, 0, 0] };

/** A flat face: the body's, the way it looks, the farthest that way unless `near` picks the one whose middle is nearest it. */
export interface FaceAt {
  body: string;
  way: Way;
  near?: readonly [number, number, number];
}

/** The two places are one, to well below the kernel's 10 nm. */
const SAME = 1e-6;
const same = (p: P2, q: P2) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= SAME;

/** What a linked sketch's `draw` gets. Points are named by where they are: the same place is the same point. */
export interface LinkPen {
  line(a: P2, b: P2): void;
  /** One arc from `a` anticlockwise round `centre` to `b`. */
  arc(a: P2, b: P2, centre: P2): void;
  circle(centre: P2, r: number): void;
  /** Lines through `pts`, closed. */
  loop(pts: readonly P2[]): void;
  /** `b` straight across from or straight above `a`, held there: Horizontal or Vertical, whichever holds as drawn. */
  level(a: P2, b: P2): void;
  /** `b` held at its distance from `a`. */
  apart(a: P2, b: P2): void;
  /** An arc as a construction curve: it holds `a` and `b` the same distance from `centre` and is no edge of the outline. */
  guide(a: P2, b: P2, centre: P2): void;
  /** Each of `pts` (not one following a body) held level with one of `refs`, or an earlier one of `pts`, and upright of another. */
  square(refs: readonly P2[], ...pts: P2[]): void;
  /** `b` held where it is from `a`: across then up, through a helper point when it is both. */
  from(a: P2, ...bs: P2[]): void;
}

export class LinkedBuilder extends Builder {
  /** The linked sketches (some point following a body), each with the freedoms its constraints leave: 0 when everything follows. */
  readonly loose: { sketch: string; free: number }[] = [];

  constructor(kernel: KernelCalls) {
    super(kernel);
  }

  /** What the app would show now of `bodies` (naming every body of a big design at each sketch took a minute; the finished design's rebuild says if a name is not its own). */
  private async scene(bodies: readonly string[]): Promise<{ scene: Scene; build: Awaited<ReturnType<Builder["build"]>> }> {
    const build = await this.build();
    const some = { ...build, bodies: Object.fromEntries(Object.entries(build.bodies).filter(([id]) => bodies.includes(id))) };
    return { build, scene: joinBodies(await shownBodies(this.doc, some, this.cache), build) };
  }

  /**
   * A sketch on `on` (a face, or the plane XZ through the origin), drawn by `draw`; points landing on a corner, middle or centre of the bodies in `to` follow it.
   * With `project`, the first edge each entry picks (as the sketch sees `body`'s edges) is projected in first.
   */
  async linkedSketch(on: FaceAt | "XZ", name: string, to: readonly string[], draw: (pen: LinkPen) => void, project?: { body: string; edge: (shape: ReturnType<typeof edgeShape>) => boolean }[]): Promise<{ id: string; side: 1 | -1 }> {
    const seen = [...(on === "XZ" ? [] : [on.body]), ...to, ...(project ?? []).map((p) => p.body)];
    let { scene } = await this.scene(seen);
    let made: { doc: DesignDocument; id: string };
    let side: 1 | -1 = 1;
    if (on === "XZ") made = addSketch(this.doc, on);
    else {
      const k = scene.bodies.findIndex((b) => b.body === on.body);
      if (k < 0) throw new Error(`${name}: no body ${on.body}`);
      const view = scene.bodies[k].view;
      const n = WAYS[on.way];
      const dot = (p: readonly number[]) => p[0] * n[0] + p[1] * n[1] + p[2] * n[2];
      const faces = view.face_normals.flatMap((f, i) => (f && dot(f) > 1 - 1e-9 ? [i] : []));
      const score = (i: number) => (on.near ? -Math.hypot(...view.face_centroids[i].map((c, j) => c - on.near![j])) : dot(view.face_centroids[i]));
      const face = faces.sort((i, j) => score(j) - score(i))[0];
      if (face === undefined) throw new Error(`${name}: ${on.body} has no face looking ${on.way}`);
      const spot = sketchSpot({ face: scene.faceStart[k] + face, shift: false }, scene);
      if (spot?.kind !== "face") throw new Error(`${name}: ${JSON.stringify(spot)}`);
      made = addFaceSketch(this.doc, spot.face, spot.drawn);
      side = spot.drawn.side;
    }
    const id = made.id;
    this.doc = made.doc;
    let targets: EdgeTarget[] = [];
    if (to.length > 0 || project) {
      const now = await this.scene(seen);
      scene = now.scene;
      const r = now.build.results[id];
      const plane = r?.status === "built" ? r.placement?.plane : undefined;
      const makers = new Set(to.map((b) => scene.bodies.find((x) => x.body === b)?.feature));
      targets = sketchEdgeTargets(this.doc, id, scene, plane).filter((t) => makers.has(t.feature));
      for (const p of project ?? []) {
        const j = scene.bodies.findIndex((b) => b.body === p.body);
        const from = scene.bodies[j].view;
        const picks = Array.from({ length: from.edges }, (_, e) => e).filter((e) => p.edge(edgeShape(from, e, plane!)));
        if (picks.length === 0) throw new Error(`${name}: nothing of ${p.body} to project`);
        // A straight wall's two caps show one edge twice: the first is enough.
        for (const e of picks.slice(0, 1)) {
          const got = projectPick(this.doc, id, scene, plane, { edge: scene.edgeStart[j] + e });
          if (got.note !== null) throw new Error(`${name}: ${got.note}`);
          this.doc = projectEdges(this.doc, id, got.edges).doc;
        }
      }
    }
    const wanted: NewConstraint[] = [];
    const content = () => this.doc.sketches.find((s) => s.id === id)!;
    const point = (at: P2): string => {
      const had = content().points.find((p) => same([p.x, p.y], at));
      if (had) return had.id;
      const t = targets.find((x) => same(x.at, at));
      const before = this.doc;
      const drawn = drawPoint(before, id, t ? t.at : at);
      this.doc = t ? pinNewPoints(before, drawn.doc, id, [t]) : drawn.doc;
      return content().points.at(-1)!.id;
    };
    /** The helper points `from` has made and tied: two points on one upright share theirs. */
    const vias = new Set<string>();
    const flat = (a: P2, b: P2): "horizontal" | "vertical" | null => (Math.abs(a[1] - b[1]) <= SAME ? "horizontal" : Math.abs(a[0] - b[0]) <= SAME ? "vertical" : null);
    const pen: LinkPen = {
      // The points first: `point` changes the document each draw then starts from.
      line: (a, b) => {
        const [p, q] = [point(a), point(b)];
        this.doc = drawLine(this.doc, id, p, q).doc;
      },
      arc: (a, b, c) => {
        const [p, q, m] = [point(a), point(b), point(c)];
        this.doc = drawArc(this.doc, id, p, q, m).doc;
      },
      circle: (c, r) => {
        const m = point(c);
        const d = drawCircle(this.doc, id, m, r);
        this.doc = d.doc;
        wanted.push({ kind: "diameter", circle: d.id, value: 2 * r });
      },
      loop: (pts) => pts.forEach((p, i) => pen.line(p, pts[(i + 1) % pts.length])),
      level: (a, b) => {
        const kind = flat(a, b);
        if (kind === null) throw new Error(`${name}: ${a} and ${b} are neither level nor upright`);
        wanted.push({ kind, a: point(a), b: point(b) });
      },
      apart: (a, b) => void wanted.push({ kind: "distance", a: point(a), b: point(b), value: Math.round(Math.hypot(a[0] - b[0], a[1] - b[1]) * 1e9) / 1e9 }),
      guide: (a, b, c) => {
        const [p, q, m] = [point(a), point(b), point(c)];
        const d = drawArc(this.doc, id, p, q, m);
        const t = toggleConstruction(d.doc, id, [d.id]);
        if ("refused" in t) throw new Error(`${name}: ${t.refused}`);
        this.doc = t.doc;
      },
      square: (refs, ...pts) => {
        const known: P2[] = [...refs];
        for (const p of pts) {
          if (!targets.some((t) => same(t.at, p)) && !known.some((r) => same(r, p))) {
            for (const k of [0, 1] as const) {
              const r = known.find((q) => Math.abs(q[k] - p[k]) <= SAME);
              if (r === undefined) throw new Error(`${name}: nothing to line ${p} up with`);
              pen.level(r, p);
            }
          }
          known.push(p);
        }
      },
      from: (a, ...bs) => {
        for (const b of bs) {
          const via: P2 = flat(a, b) === null ? [b[0], a[1]] : a;
          if (via !== a && !vias.has(point(via))) {
            vias.add(point(via));
            pen.level(a, via);
            pen.apart(a, via);
          }
          pen.level(via, b);
          pen.apart(via, b);
        }
      },
    };
    draw(pen);
    for (const c of wanted) {
      const got = await addConstraint(this.kernel, this.doc, id, c);
      if ("refused" in got) {
        const where = (p: string) => { const q = content().points.find((x) => x.id === p)!; return `(${q.x}, ${q.y})`; };
        throw new Error(`${name}: ${got.refused} ${JSON.stringify(c)} ${"a" in c ? `${where(c.a)} ${where(c.b)}` : ""}`);
      }
      this.doc = got.doc;
    }
    const s = content();
    if ((s.pins?.length ?? 0) + (s.projected?.length ?? 0) > 0) {
      // Every point asked for: a point no constraint ties is free too, which the solver isn't sent.
      const request = solverRequest(s);
      const answer = readAnswer(await this.kernel.call("solve_sketch", request.text));
      if (answer.result !== "solved") throw new Error(`${name}: ${JSON.stringify(answer)}`);
      // The solver counts a projected circle's radius as free; its edge holds it.
      const round = s.curves.filter((q) => q.kind === "circle" && s.projected?.some((p) => p.made === q.id)).length;
      this.loose.push({ sketch: name, free: answer.free - round + 2 * (s.points.length - request.points.length) });
    }
    this.named(id, name);
    return { id, side };
  }

  /** An extrude of regions of `sketch`, `depth` out of the face it is on (into its body when negative); its bodies. */
  async linkedExtrude(sketch: { id: string; side: 1 | -1 }, name: string, depth: number, regions?: (r: SketchRegion) => boolean): Promise<string[]> {
    const content = this.doc.sketches.find((s) => s.id === sketch.id)!;
    const found = await sketchRegions(this.kernel, content);
    const kept = found.regions.filter(regions ?? (() => true));
    if (kept.length === 0) throw new Error(`${name}: no region picked of ${found.regions.length}`);
    const bad = kept.find((r) => !r.extrudes);
    if (bad) throw new Error(`${name}: ${bad.refused}`);
    const whole = found.regions.length === 1;
    const [first, ...more] = kept.map((r) => ({ sketch: sketch.id, region: regionRef(r, found.ids) }));
    const flip = depth < 0;
    const e = extrudeSketch(this.doc, sketch.id, Math.abs(depth), flip, whole ? undefined : first.region, null, more);
    this.doc = usedSketchHidden(e.doc, sketch.id);
    this.named(e.id, name);
    return this.bodiesOf(e.id);
  }

  /** Sketch and extrude in one go: the sketch is named "<name> sketch". */
  async linked(on: FaceAt | "XZ", name: string, depth: number, to: readonly string[], draw: (pen: LinkPen) => void, o: { regions?: (r: SketchRegion) => boolean; project?: Parameters<LinkedBuilder["linkedSketch"]>[4] } = {}): Promise<string[]> {
    return this.linkedExtrude(await this.linkedSketch(on, `${name} sketch`, to, draw, o.project), name, depth, o.regions);
  }
}

export type { DesignDocument };
