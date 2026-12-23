// What a rebuild's body (rebuild.ts `BuiltBody`) is called and where it
// sits, for the scene and the rebuild alike (step 35f1: a Combine's result
// has no spec, so both are read from what its Combine left). Its own file
// so the scene needs nothing of the rebuild but its types.

import type { BodyHandle, BodyView, BooleanResult, Plane } from "@fission/core";
import { bodyFrame, bodyMap, carried, type BodyFrame } from "./face-sketch.ts";
import { featureBody, type NamedBody } from "./boolean-names.ts";
import { featureNames, type BodyNames } from "./naming.ts";
import type { BuiltBody } from "./rebuild.ts";

/** Where the Moves so far put a plain body's own frame (face-sketch.ts `bodyFrame`); null for a Combine's result, whose faces each have their own (`frameOfFace`). */
export const frameOfBody = (b: BuiltBody): BodyFrame | null => (b.spec === null ? null : bodyFrame(b.spec, b.base));

/**
 * Where the Moves so far put the frame face `face` is carried by (35e2h,
 * 35f1e2): a plain body's own; on a Combine's result, the frame of the
 * input body the face came from, so a sketch on a face from a tool is not
 * carried by the target's Moves. Null: not moved.
 */
export const frameOfFace = (b: BuiltBody, face: number): BodyFrame | null => (b.spec === null ? (b.frames?.[face] ?? null) : bodyFrame(b.spec, b.base));

/**
 * A Combine's result body's face frames (BuiltBody `frames`) from its
 * history: each face's first origin's (`h.faces`; a face merged from
 * several takes the first's, the target's before a tool's), read on the
 * input body with that handle (`inputs`). Undefined when none moved.
 */
export function framesOfResult(h: BooleanResult["history"][number] | undefined, inputs: ReadonlyMap<BodyHandle, BuiltBody>): (Plane | null)[] | undefined {
  const frames = (h?.faces ?? []).map((from) => {
    const input = inputs.get(from.body);
    return input === undefined ? null : frameOfFace(input, from.face);
  });
  return frames.some((f) => f !== null) ? frames : undefined;
}

/**
 * SL #583 item 3: a boolean's result body's faces (BuiltBody `reversed`) from its history: each face is its first
 * origin's face turned round when their outward normals point apart (a Cut's wall from a tool: the kernel's result
 * face lies on the tool's face, the other way about), or not when they agree, after whether that origin face itself
 * was (`inputs`' own `reversed`). Two flat faces lying on one another are parallel, so the sign of their normals'
 * dot product is exact; a curved face (no normal) keeps its origin's. Undefined when none is turned round.
 */
export function reversedOfResult(h: BooleanResult["history"][number] | undefined, view: BodyView, inputs: ReadonlyMap<BodyHandle, { built: BuiltBody; view: BodyView }>): boolean[] | undefined {
  const reversed = (h?.faces ?? []).map((from, j) => {
    const input = inputs.get(from.body);
    const was = input?.built.reversed?.[from.face] ?? false;
    const [a, b] = [view.face_normals[j], input?.view.face_normals[from.face]];
    const apart = a != null && b != null && a[0] * b[0] + a[1] * b[1] + a[2] * b[2] < 0;
    return was !== apart;
  });
  return reversed.some((r) => r) ? reversed : undefined;
}

/**
 * Where the Moves since a boolean put `origin`, one input face's frame then (FaceNames `origins`), on a face whose own
 * frame was `then` (FaceNames `frame`; the first origin's) and is `now` (BuiltBody `frames`): carried as `then` was to
 * `now`, so every input face of a merged face moves with the result body after the boolean, each from its own place
 * (SL #707). Null: the world's, not moved.
 */
export function originFrameNow(now: BodyFrame | null | undefined, then: BodyFrame | undefined, origin: BodyFrame | null | undefined): BodyFrame | null {
  const k = (now?.size ?? 1) / (then?.size ?? 1);
  const move = carried(then, now ?? undefined);
  if (move === null && k === 1) return origin ?? null;
  const o = origin ?? { origin: [0, 0, 0], xAxis: [1, 0, 0], normal: [0, 0, 1] };
  // SL #759 item 3: its origin is a point of the body, carried as the body's points are (sizes too, `bodyMap`), so a
  // Scale since takes it about the Scale's centre (a rigid carry left it where it was) and a Scale about the face's own
  // origin still gives it the new size (it was dropped when the face's frame kept its origin and axes).
  const size = (origin?.size ?? 1) * k;
  const turn = move ?? ((v: readonly number[]) => [v[0], v[1], v[2]] as [number, number, number]);
  return { origin: bodyMap(then, now)(o.origin), xAxis: turn(o.xAxis, true), normal: turn(o.normal, true), ...(size !== 1 && { size }), ...(origin?.base && { base: origin.base }), ...(origin?.chamfer && { chamfer: origin.chamfer }) };
}

/**
 * The frame now of the input face named `name` on face `face` of body `b` (SL #707): on a face merged from several
 * level input faces, that input's own (`originFrameNow`), which a sketch named after it is carried by; on any other
 * face, or a name no origin holds, the face's own (`frameOfFace`: the first origin's on a merged face).
 */
export function namedFrame(b: BuiltBody, face: number, name: string): BodyFrame | null {
  const f = b.named?.faces[face];
  const k = f?.origins?.findIndex((o) => o.names.includes(name)) ?? -1;
  if (f === undefined || k <= 0) return frameOfFace(b, face);
  return originFrameNow(b.frames?.[face] ?? null, f.frame, f.origins![k].frame ?? null);
}

/** A shown body's frame for face `face` (scene.ts `ShownBody`): per face on a Combine's result, else the body's. */
export const shownFrame = (b: { frame?: Plane; frames?: readonly (Plane | null)[] }, face: number): Plane | undefined => (b.frames ? (b.frames[face] ?? undefined) : b.frame);

/** Each built body's names by its own item, kept while the body and its view are the ones they were read from: every later sketch on a face asks for them all again. */
const namesKept = new WeakMap<BuiltBody, { view: BodyView; spec: unknown; curves: unknown; profile: unknown; feature: string; names: BodyNames }>();
function ownNames(b: BuiltBody, spec: NonNullable<BuiltBody["spec"]>, view: BodyView): BodyNames {
  const had = namesKept.get(b);
  if (had && had.view === view && had.spec === spec && had.curves === b.curves && had.profile === b.profile && had.feature === b.feature) return had.names;
  const names = featureNames(b.feature, { spec, curves: b.curves, profile: b.profile }, view);
  namesKept.set(b, { view, spec, curves: b.curves, profile: b.profile, feature: b.feature, names });
  return names;
}

/**
 * A body's face and edge names on its item (naming.ts `BodyNames`). A
 * Combine's result (35f1) answers there to the names of its item's own
 * faces only, each name on the one face holding it (two holding one are
 * shared, never guessed); its edges are not named yet, nor faces that came
 * from its tools.
 */
export function namesOfBody(b: BuiltBody, view: BodyView): BodyNames {
  if (b.spec !== null) return ownNames(b, b.spec, view);
  const own = `face:${encodeURIComponent(b.feature)}/`;
  const parts = (b.named?.faces ?? []).map((f) => f.names.find((n) => n.startsWith(own))?.slice(own.length) ?? null);
  const counts = new Map<string, number>();
  for (const n of parts) if (n !== null) counts.set(n, (counts.get(n) ?? 0) + 1);
  const shared = new Map([...counts].filter(([, k]) => k > 1));
  return { feature: b.feature, faces: parts.map((n) => (n !== null && !shared.has(n) ? n : null)), edges: view.edge_faces.map(() => null), shared: { faces: shared, edges: new Map() } };
}

/**
 * A body as boolean-names.ts names it (35f1): a Combine's result with the
 * names its Combine gave; any other with its item's face names (naming.ts),
 * made order its item's place in the timeline (`place`).
 */
export function namedBody(id: string, b: BuiltBody, view: BodyView, place: number): NamedBody {
  if (b.named !== undefined) return { id, handle: b.handle, view, faces: b.named.faces, made: b.named.made };
  return featureBody(id, b.handle, view, ownNames(b, b.spec!, view), place);
}

/**
 * A face name of a Combine's result as a Duplicate `dup` of it names that
 * face (35f1f2c): the copy's faces are the Duplicate's own, as a plain
 * copy's are, and each keeps its role, with the feature it came from (and
 * its curve) as its id, so two inputs' faces of one role stay apart:
 * "face:feature-1/top" as "face:<dup>/top:feature-1",
 * "face:feature-2/side:line-4" as "face:<dup>/side:feature-2~line-4". "~"
 * is in no feature id, so no two names read the same.
 *
 * A face of the copied body's own item (`source`, its BuiltBody `feature`)
 * that holds no other item's id (`isItem`: a copy's face from another
 * body holds that body's item after its role) is named as a plain copy
 * names it (SL #538 item 5): "face:feature-1/top" as "face:<dup>/top",
 * "face:feature-1/side:line-4" as "face:<dup>/side:line-4", so the copy's
 * face keeps its name whether or not a Cut or Join changed its source. No
 * other name reads so: the others hold an item's id where these hold a
 * curve's or nothing, and ids are never shared between items and curves.
 */
export function copiedFaceName(name: string, dup: string, source?: string, isItem: (id: string) => boolean = () => false): string {
  const m = /^face:([^/]+)\/([a-z]+)(?::(.+))?$/.exec(name);
  if (m === null) throw new Error(`not a face name Design makes: ${JSON.stringify(name)}`);
  const [, feature, role, curve] = m;
  if (feature === source && (curve === undefined || !isItem(curve.split("~")[0]))) return `face:${dup}/${role}${curve === undefined ? "" : `:${curve}`}`;
  return `face:${dup}/${role}:${curve === undefined ? feature : `${feature}~${curve}`}`;
}

/**
 * A Combine's result's names (BuiltBody `named`) as Duplicate `dup`'s copy
 * of it holds them (`copiedFaceName`, the result's own item `source`). A
 * face of the source's own renamed as a plain copy's also keeps, second,
 * the name copies gave it before SL #538 item 5 ("face:<dup>/top:feature-1"),
 * so a file saved then still finds it.
 */
export function copiedNames(named: NonNullable<BuiltBody["named"]>, dup: string, source?: string, isItem?: (id: string) => boolean): NonNullable<BuiltBody["named"]> {
  const names = (n: string) => [...new Set([copiedFaceName(n, dup, source, isItem), copiedFaceName(n, dup)])];
  return {
    // A merged face's origins (SL #502) are the original's, in its place: a copy names the face by its first name.
    faces: named.faces.map((f) => ({ names: [...new Set(f.names.flatMap(names))] })),
    made: new Map([...named.made].flatMap(([n, order]) => names(n).map((x) => [x, order] as const))),
  };
}
