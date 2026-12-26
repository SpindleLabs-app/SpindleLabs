// Extrude chooses New body or Cut by itself (with Combine shown), so a
// circle drawn on a body and pushed into it is a hole, not a plug that fills
// it (5 of 16 beginner runs, 22 Dec 2026):
// - only for sketches drawn on a face of a body: that body is the host. A
//   sketch on a plane, or a face picked with no sketch, stays a new body;
// - an extrude that shares room with its host is a Cut of the host alone;
//   one that only touches it (out of the face, or down an opening it fits)
//   is a new body. A Join is never chosen: it would weld a lid to its box;
// - whether they share room is the kernel's answer (its Cut, and whether
//   that takes anything away), never the boxes'. A Cut the kernel refuses
//   stays a Cut, and OK says why: never a plug in place of a hole;
// - no other body is ever picked: those it also cuts into are named;
// - an operation picked by hand wins for that sketch while Extrude is open.
// The choice is saved as the extrude's own operation, so no later edit makes
// it again. The workspace calls these; nothing here holds the panel.

import { KernelError, type BodyHandle, type BodySpec, type KernelCalls } from "@fission/core";
import { sketchHolds } from "./body-uses.ts";
import { isSketchItem, sketchHidden, type DesignDocument } from "./document.ts";
import { faceReference, isFacePlane, isFaceSketch } from "./face-sketch.ts";
import { missedTools, listWords } from "./misses.ts";
import { findInScene, sceneHit, sceneReference, type Scene } from "./scene.ts";

/** What an extrude does to a body: goes into it, only touches it (or misses it), or the kernel refuses to say. */
export type Reach = "into" | "beside" | "refused";

/** The kernel refusals that are an answer about the two shapes (rebuild.ts says them in words); any other is no answer. */
const ANSWERS: ReadonlySet<string> = new Set(["invalid-input", "non-manifold-result", "thin-result"]);

/** Whether face `i` of shown body `b` is (part of) the face named `name` (no tag): by its own name, or one merged into it. */
function carries(scene: Scene, b: number, i: number, name: string): boolean {
  if (sceneReference("face", scene, scene.faceStart[b] + i)?.id.split("#")[0] === name) return true;
  const design = scene.design;
  return design?.bodies[design.shown.indexOf(b)]?.faces[i]?.origins?.some((o) => o.names.includes(name)) ?? false;
}

/**
 * The shown bodies sketch `id` is drawn on: the one its face is found on;
 * every one with a part of the face when it was cut in two (either half may
 * be under the sketch); else, the face gone, what is left of the body it
 * was drawn on. None for a sketch on a plane.
 */
export function hostsOf(doc: DesignDocument, id: string, scene: Scene | null): string[] {
  const f = doc.timeline.features.find((x) => x.id === id);
  if (scene === null || f === undefined || !isFaceSketch(f)) return [];
  const plane = f.intent.parameters.plane as string;
  const found = findInScene(faceReference(plane), scene);
  const on = found.status === "found" ? sceneHit(scene, "face", found.index) : null;
  if (on !== null) return [scene.bodies[on.body].body];
  const name = plane.split("#")[0];
  const parts = scene.bodies.filter((b, k) => Array.from({ length: b.view.faces }, (_, i) => i).some((i) => carries(scene, k, i, name)));
  if (parts.length > 0) return parts.map((b) => b.body);
  const holds = sketchHolds(doc, f);
  return scene.bodies.filter((b) => holds?.(b.body) === "drawn on").map((b) => b.body);
}

/** The bodies every one of these sketches is drawn on: an extrude of profiles on different bodies has no host. */
export function commonHosts(doc: DesignDocument, sketches: readonly string[], scene: Scene | null): string[] {
  const each = [...new Set(sketches)].map((id) => hostsOf(doc, id, scene));
  return each.length === 0 ? [] : each[0].filter((b) => each.every((h) => h.includes(b)));
}

/**
 * The newest sketch of `closed` (those with an outline to extrude) drawn on
 * the flat face selected as Extrude opens (`face`, its name), its eye on (an
 * extrude puts out the eyes of the sketches it uses): the circle on the
 * face, not the face under it. Null for none.
 */
export function sketchOnFace(doc: DesignDocument, face: string, closed: ReadonlySet<string>, scene: Scene | null): string | null {
  if (scene === null || !isFacePlane(face)) return null;
  const at = findInScene(faceReference(face), scene);
  if (at.status !== "found") return null;
  const on = doc.timeline.features.filter((f) => {
    if (!isSketchItem(f) || !isFaceSketch(f) || !closed.has(f.id) || sketchHidden(doc, f.id)) return false;
    const its = findInScene(faceReference(f.intent.parameters.plane as string), scene);
    return its.status === "found" && its.index === at.index;
  });
  return on.at(-1)?.id ?? null;
}

/** A body asked about: its kernel body, and whether the extrude's box shares room with its box (`touchingOnly`; boxes apart share no room for sure). */
export interface Neighbour {
  body: string;
  handle: BodyHandle | undefined;
  near: boolean;
}

/** What the extrude does: its operation, the bodies it works on (the host for a Cut) and the others it also goes into. */
export interface Chosen {
  operation: "new" | "cut";
  host: string | null;
  also: string[];
}

/** The choice from what the extrude does to each host and each other body: a pure rule, the kernel already asked. */
export function chooseFrom(hosts: readonly { body: string; reach: Reach }[], others: readonly { body: string; reach: Reach }[]): Chosen {
  // Into one host beats one the kernel can't tell about; a refusal beats touching, so a refused hole is never a plug.
  const host = hosts.find((h) => h.reach === "into") ?? hosts.find((h) => h.reach === "refused");
  if (host === undefined) return { operation: "new", host: null, also: [] };
  return { operation: "cut", host: host.body, also: [...hosts, ...others].filter((b) => b.body !== host.body && b.reach === "into").map((b) => b.body) };
}

/**
 * What the extrude does to body `target`: its `prisms` (one per profile)
 * each cut from it, until one takes something away. A refusal counts only
 * when no prism does. Throws what is no answer about the shapes (a kernel
 * that stopped, a body gone since).
 */
export async function reachInto(kernel: KernelCalls, target: BodyHandle, prisms: readonly BodyHandle[], release: (b: BodyHandle) => Promise<void>): Promise<Reach> {
  let reach: Reach = "beside";
  for (const p of prisms) {
    try {
      const cut = await kernel.call("body_boolean", target, [p], "subtract");
      await Promise.all(cut.bodies.map(release));
      if (missedTools("cut", target, [p], cut).length === 0) return "into";
    } catch (e) {
      if (!(e instanceof KernelError) || !ANSWERS.has(e.kind)) throw e;
      reach = "refused";
    }
  }
  return reach;
}

/**
 * The answers already had for one set of profiles, so a drag asks little:
 * a longer extrude the same way holds the shorter one, so what a short one
 * goes into a longer one does too, and what a long one only touches a
 * shorter one does no more to. A refusal is kept for its own length only.
 */
export class ReachMemory {
  private readonly into = new Map<string, number>();
  private readonly beside = new Map<string, number>();
  private readonly refused = new Map<string, number>();

  /** `way` names the body and the way the extrude goes ("+", "-", or both ways); `length` is its size, unsigned. */
  get(way: string, length: number): Reach | undefined {
    if (length >= (this.into.get(way) ?? Infinity)) return "into";
    if (length <= (this.beside.get(way) ?? -Infinity)) return "beside";
    return this.refused.get(way) === length ? "refused" : undefined;
  }

  set(way: string, length: number, reach: Reach): void {
    if (reach === "into") this.into.set(way, Math.min(length, this.into.get(way) ?? Infinity));
    else if (reach === "beside") this.beside.set(way, Math.max(length, this.beside.get(way) ?? -Infinity));
    else this.refused.set(way, length);
  }
}

/** Asks and chooses: `specs` are the profiles' prisms at `length` the way `way`; only bodies the boxes put near are asked about. */
export async function chooseOperation(
  kernel: KernelCalls,
  asked: { specs: readonly BodySpec[]; way: string; length: number; hosts: readonly Neighbour[]; others: readonly Neighbour[]; memory: ReachMemory; release: (b: BodyHandle) => Promise<void> },
): Promise<Chosen> {
  const prisms: BodyHandle[] = [];
  const reachOf = async (n: Neighbour): Promise<{ body: string; reach: Reach }> => {
    if (!n.near) return { body: n.body, reach: "beside" };
    if (n.handle === undefined) throw new Error(REACH_UNKNOWN);
    const way = `${asked.way}${n.handle}`;
    let reach = asked.memory.get(way, asked.length);
    if (reach === undefined) {
      if (prisms.length === 0) for (const s of asked.specs) prisms.push(await kernel.call("body_build", s));
      reach = await reachInto(kernel, n.handle, prisms, asked.release);
      asked.memory.set(way, asked.length, reach);
    }
    return { body: n.body, reach };
  };
  try {
    const hosts: { body: string; reach: Reach }[] = [];
    for (const h of asked.hosts) hosts.push(await reachOf(h));
    if (hosts.every((h) => h.reach === "beside")) return chooseFrom(hosts, []);
    const others: { body: string; reach: Reach }[] = [];
    for (const o of asked.others) others.push(await reachOf(o));
    return chooseFrom(hosts, others);
  } finally {
    await Promise.all(prisms.map(asked.release));
  }
}

/** What OK says when what the extrude goes into couldn't be found out: nothing is recorded on a guess. */
export const REACH_UNKNOWN = "What the extrude goes into couldn't be checked, so nothing was made. Press OK again, or pick the operation yourself.";

/** After the list's note: the bodies a Cut chosen by itself also goes into, left as they are unless ticked. */
export function alsoWords(labels: readonly string[]): string {
  return labels.length === 0 ? "" : ` It also goes into ${listWords(labels)}: tick ${labels.length === 1 ? "it to cut it" : "them to cut them"} too.`;
}
