// Where an extrude ends when its length is found from the bodies before it
// (extrude-end.ts has the rules and the words): the kernel's part, shared by
// the rebuild and Extrude's and Edit feature's previews, so what is drawn
// before OK is what OK makes. Up to a face finds the face by its name on the
// bodies as they are now; Through this wall only asks the kernel what the
// extrude, going through all of its bodies, shares with each one.

import { KernelError, type BodyHandle, type BodySpec } from "@fission/core";
import { namedBody } from "./built-body.ts";
import { designNames } from "./boolean-names.ts";
import { distanceTo, endWords, levelPlane, throughWall, wayOf, type EndRefusal, type ExtrudeEnd, type FlatFace } from "./extrude-end.ts";
import { throughDistance, throughWords, withDistance } from "./extrude-through.ts";
import { missedTools } from "./misses.ts";
import type { BodyCache, BuiltBody } from "./rebuild.ts";

/** A length found, with the kernel bodies it was found from (the rebuild keeps them, so the next one needn't ask again), or why there is none. */
export type FoundLength = { distance: number; holds: BodyHandle[] } | { why: EndRefusal; holds: BodyHandle[] };

/** The plane the face named `ref` lies in among `bodies` as they are built now, or why it can't be gone up to. */
export async function faceNow(bodies: Readonly<Record<string, BuiltBody>>, ref: string, cache: BodyCache): Promise<FlatFace | EndRefusal> {
  const list = await Promise.all(Object.entries(bodies).map(async ([id, b]) => namedBody(id, b, await cache.view(b.handle), 0)));
  const names = designNames(list);
  return levelPlane(list, (body, face, name) => names.tagFor(body, face, name), ref);
}

/**
 * What `prism` shares with `body`, one kernel body for each piece apart; none when they don't overlap. The kernel
 * refuses an Intersect that leaves nothing, so a refusal is asked again as a Cut, which says in its answer's history
 * whether the prism took anything (misses.ts); a Cut refused too, or one that did, is a real refusal, thrown as it is.
 */
async function sharedPieces(cache: BodyCache, body: BodyHandle, prism: BodyHandle): Promise<readonly BodyHandle[]> {
  try {
    return (await cache.boolean(body, [prism], "intersect")).bodies;
  } catch (e) {
    if (!(e instanceof KernelError) || e.stoppedKernel === true || e.kind === "timed-out") throw e;
    const cut = await cache.boolean(body, [prism], "subtract").catch((again: unknown) => {
      if (again instanceof KernelError && (again.stoppedKernel === true || again.kind === "timed-out")) throw again;
      return null;
    });
    if (cut !== null && missedTools("cut", body, [prism], cut).length > 0) return [];
    throw e;
  }
}

/** Between which heights along the way of `spec` (mm from its plane) the body `piece` lies. */
async function heightsOf(cache: BodyCache, spec: BodySpec, piece: BodyHandle, holds: BodyHandle[]): Promise<[number, number]> {
  const { origin, way } = wayOf(spec)!;
  const axis = [0, 1, 2].find((i) => [0, 1, 2].every((j) => j === i || way[j] === 0));
  if (axis !== undefined) {
    const [lo, hi] = (await cache.view(piece)).bounds;
    const at = [(lo[axis] - origin[axis]) * way[axis], (hi[axis] - origin[axis]) * way[axis]];
    return [Math.min(...at), Math.max(...at)];
  }
  // A tilted way: the piece turned about the sketch's origin until the way points up, where its box says how far it reaches.
  const across = Math.hypot(way[0], way[1]);
  const turned = await cache.moved(piece, [{ turn: { pivot: [origin[0], origin[1], origin[2]], axis: [way[1] / across, -way[0] / across, 0], angle: Math.atan2(across, way[2]) } }]);
  holds.push(turned);
  const [lo, hi] = (await cache.view(turned)).bounds;
  return [lo[2] - origin[2], hi[2] - origin[2]];
}

/** How far extrude `spec` goes to be through the first wall only of `bodies` (the kernel's), or why there is none. */
async function wallLength(spec: BodySpec, bodies: readonly BodyHandle[], cache: BodyCache): Promise<FoundLength> {
  const all = throughDistance(spec, await Promise.all(bodies.map(async (b) => (await cache.view(b)).bounds)));
  if (typeof all === "string") return { why: all === "behind" ? "no-wall" : all, holds: [] };
  const prism = await cache.body(withDistance(spec, all));
  const holds = [prism];
  const heights: [number, number][] = [];
  for (const body of bodies)
    for (const piece of await sharedPieces(cache, body, prism)) {
      if (piece !== body) holds.push(piece);
      heights.push(await heightsOf(cache, spec, piece, holds));
    }
  const distance = throughWall(heights);
  return typeof distance === "number" ? { distance, holds } : { why: distance, holds };
}

/**
 * How far extrude `spec` goes to end as `end` says, `all` being every body before it and `picked` those it works on;
 * null when it goes the distance typed (nothing to find, or none of the bodies picked is there: the boolean says so).
 */
export async function foundLength(end: ExtrudeEnd, spec: BodySpec, all: Readonly<Record<string, BuiltBody>>, picked: readonly BodyHandle[], cache: BodyCache): Promise<FoundLength | null> {
  if (end === "distance" || end === "through") return null;
  if (end === "wall") return picked.length === 0 ? null : wallLength(spec, picked, cache);
  const face = await faceNow(all, end.to, cache);
  const distance = typeof face === "string" ? face : distanceTo(spec, face);
  return typeof distance === "number" ? { distance, holds: [] } : { why: distance, holds: [] };
}

/**
 * `foundLength` for a preview, Through all too: the mm extrude `spec` goes, null for the distance typed, or why it can't,
 * in the words its row would show. `bodies` are those built before it, `picked` the ids it works on.
 */
export async function endLength(end: ExtrudeEnd, spec: BodySpec, bodies: Readonly<Record<string, BuiltBody>>, picked: readonly string[], label: string, cache: BodyCache): Promise<number | string | null> {
  const there = picked.flatMap((id) => (Object.hasOwn(bodies, id) ? [bodies[id].handle] : []));
  if (end === "through") {
    if (there.length === 0) return null;
    const d = throughDistance(spec, await Promise.all(there.map(async (h) => (await cache.view(h)).bounds)));
    return typeof d === "string" ? throughWords(label, d) : d;
  }
  const found = await foundLength(end, spec, bodies, there, cache);
  return found === null ? null : "why" in found ? endWords(label, found.why) : found.distance;
}
