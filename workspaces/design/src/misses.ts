// A Cut or Join that changes nothing (Ben, 11 Nov, SL #506 item 5 and
// #521): a tool body that removes nothing from the target (Cut) or adds
// nothing to it (Join). Told from the boolean's own history, never from
// volumes against a tolerance:
// - Cut: a tool removes something exactly when some face of the result
//   lies on one of its faces. If the tool T overlaps the target B in a
//   solid region, B minus T's new boundary includes the part of T's
//   boundary inside B, which is not empty (B is connected and T doesn't
//   hold all of it, else nothing would be left, which the rebuild already
//   refuses), so a result face comes from T. A tool that only touches B on
//   a face, an edge or a corner, or is far away, gives no face; one wholly
//   inside B gives the hollow's faces, so it counts as removing.
// - Join: a tool adds something exactly when one result body holds faces
//   of both the target and the tool. Far away, it is a piece of its own
//   (only its faces); wholly inside the target, none of its faces is left.
//   Tools joined through another tool count (target, A touching it, B
//   touching only A: one body holds all three).
// A face merged into another (36c1) lists every face it lies on: `also`.

import type { BodyHandle, BooleanResult } from "@fission/core";

/** One boolean whose tools change nothing: its target and those tools (body ids). */
export interface Miss {
  target: string;
  tools: string[];
  /** Of a Join's `tools`, those none of whose faces is left on the result: wholly inside the target (SL #583 item 3). */
  inside?: string[];
  /** An extrude's Join with several bodies: which of them (body ids) its own body is joined to, and which it isn't. */
  joined?: string[];
  apart?: string[];
  /** Of an extrude's own bodies when its profiles make several, how many change nothing while others do (`target` is then its own body). */
  idle?: number;
}

/** How many of an extrude's own bodies change nothing while others do (0 when each does something, or none does), and the other misses. */
export function idleParts(misses: readonly Miss[]): { idle: number; rest: Miss[] } {
  return { idle: misses.reduce((n, m) => n + (m.idle ?? 0), 0), rest: misses.filter((m) => m.idle === undefined) };
}

/** "one of its shapes", "2 of its shapes": `idle` of an extrude's own bodies, `whose` it is. */
export const shapesWords = (idle: number, whose: string): string => `${idle === 1 ? "one" : idle} of ${whose} shapes`;

/** The inputs each result body's faces lie on (first origins and merged ones). */
function facesFrom(result: Pick<BooleanResult, "history">): Set<BodyHandle>[] {
  return result.history.map((h) => new Set([...h.faces, ...(h.also ?? []).flat()].map((f) => f.body)));
}

/** The indices of the `tools` (handles) a Cut or Join of `target` with them changes nothing with; none for Intersect. */
export function missedTools(op: "cut" | "join" | "intersect", target: BodyHandle, tools: readonly BodyHandle[], result: Pick<BooleanResult, "history">): number[] {
  if (op === "intersect") return [];
  const from = facesFrom(result);
  const reaches = (tool: BodyHandle) => (op === "cut" ? from.some((s) => s.has(tool)) : from.some((s) => s.has(tool) && s.has(target)));
  return tools.flatMap((t, i) => (reaches(t) ? [] : [i]));
}

/** Which of `others` a Join's `tool` is one body with, by their places in `others`. */
export function joinedWith(tool: BodyHandle, others: readonly BodyHandle[], result: Pick<BooleanResult, "history">): number[] {
  const from = facesFrom(result);
  return others.flatMap((o, i) => (from.some((s) => s.has(tool) && s.has(o)) ? [i] : []));
}

/** Whether no face of the result lies on `tool`: a Join's tool that adds nothing lies wholly inside the target (far away, its faces are a piece of their own). */
export function leavesNoFace(tool: BodyHandle, result: Pick<BooleanResult, "history">): boolean {
  return !facesFrom(result).some((s) => s.has(tool));
}

/**
 * Whether a Join's `tool` lies wholly inside the `target` while flush with
 * a face of it, so it adds nothing (SL #677 item 3): its flush face is
 * merged into the target's, which `missedTools` reads as reaching. Told
 * from the history alone: some result body is the target unchanged, that
 * is, every one of the target's `faces` (how many it has) is still there,
 * each whole unless a face of the tool is merged into it, and no face of
 * that body lies on the tool alone.
 * Why: a tool that adds volume buries some of the target's surface (the
 * two share one body, so they meet over an area). The face that area is
 * on is then gone (a pocket filled level loses the pocket's walls), or
 * only a piece of it is left (`whole` false: a pad's footprint), and what
 * sticks out has faces of the tool's alone. A face the tool's flush face
 * is merged into is always given as a piece, so it can't be read; for the
 * rule to be wrong there the tool would have to bury part of that very
 * face from outside, lie flush in the rest of it, and have every other
 * face of the part outside hidden in the same way, which no extrude of one
 * sketch does. In doubt it answers false: no question, as before.
 */
export function joinsInside(target: BodyHandle, faces: number, tool: BodyHandle, result: Pick<BooleanResult, "history">): boolean {
  return targetFacesKept(target, tool, result).includes(faces);
}

/**
 * Whether `joinsInside` could hold whatever the target's number of faces: told from the history alone, so the caller
 * asks for the target's faces (which meshes it) only for a Join that may add nothing, never for one that adds.
 */
export function mayJoinInside(target: BodyHandle, tool: BodyHandle, result: Pick<BooleanResult, "history">): boolean {
  return targetFacesKept(target, tool, result).length > 0;
}

/** For each result body that could be the target unchanged with the tool inside it: how many of the target's faces it keeps. */
function targetFacesKept(target: BodyHandle, tool: BodyHandle, result: Pick<BooleanResult, "history">): number[] {
  return result.history.flatMap((h) => {
    const from = h.faces.map((f, i) => [f, ...(h.also?.[i] ?? [])]);
    if (!from.some((l) => l.some((x) => x.body === tool)) || from.some((l) => l.every((x) => x.body === tool))) return [];
    const there = new Set<number>();
    for (const l of from)
      for (const x of l) {
        if (x.body !== target) continue;
        if (!x.whole && !l.some((y) => y.body === tool)) return [];
        there.add(x.face);
      }
    return [there.size];
  });
}

/** Of the bodies an extrude's Cut was given (`picked`), those it takes something from: each picked body is a boolean of its own, and `misses` lists the ones it leaves whole. */
export function cutBodies(picked: readonly string[], misses: readonly Miss[]): string[] {
  const missed = new Set(misses.map((m) => m.target));
  return picked.filter((b) => !missed.has(b));
}

/** "Body 2", "Body 2 and Body 3", "Body 2, Body 3 and Body 4". */
export function listWords(names: readonly string[]): string {
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** "Body 2 or Body 3": the targets an extrude misses. */
export const orWords = (names: readonly string[]) => (names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`);

/**
 * What an extrude's Join did with each of the several bodies picked: those it is joined to, those it doesn't reach, or,
 * when it adds nothing, those it may lie `inside` of. Null for a Join of one body, whose `tools` say it all. The kernel
 * joins every other body and the extrude into the first, so by `tools` alone an extrude reaching only the second read as
 * "Body 2 and Extrude 2 add nothing to Body 1".
 */
export function joinParts(misses: readonly Miss[], own: string): { joined: string[]; apart: string[]; inside: string[] | null } | null {
  const m = misses.find((x) => x.joined !== undefined && x.apart !== undefined);
  if (m === undefined) return null;
  const [joined, apart] = [m.joined!, m.apart!];
  return { joined, apart, inside: m.inside?.includes(own) ? (joined.length > 0 ? joined : apart) : null };
}

/**
 * The row's warning for an item whose Cut or Join changes nothing (no
 * full stop): "Combine 1: Body 2 removes nothing from Body 1",
 * "Extrude 2 cuts nothing: it doesn't reach Body 1", "Extrude 2 adds nothing: it
 * lies wholly inside Body 1" (a Join's own body none of whose faces is left). `name` gives a body
 * id's words; `own` is an operation extrude's own body, and `cuts` the
 * bodies its Cut does take something from: with any, "Extrude 2 cuts Body 2
 * but doesn't reach Body 1", never that it cuts nothing; a Join with several bodies picked the same
 * (`joinParts`): "Extrude 2 joins Body 2 but doesn't reach Body 1". When its
 * profiles make several bodies and only some change anything: "one of
 * Extrude 2's shapes reaches no body, so it cuts nothing" (a capital when it stands alone).
 */
export function missWords(label: string, op: "cut" | "join", misses: readonly Miss[], name: (body: string) => string, own?: string, cuts: readonly string[] = []): string {
  const { idle, rest } = idleParts(misses);
  if (idle > 0) {
    const [some, one] = [shapesWords(idle, `${label}'s`), idle === 1];
    const said = `${some} ${one ? "reaches" : "reach"} no body, so ${one ? "it" : "they"} ${op === "cut" ? (one ? "cuts nothing" : "cut nothing") : one ? "stays a separate piece" : "stay separate pieces"}`;
    return rest.length === 0 ? said[0].toUpperCase() + said.slice(1) : `${missWords(label, op, rest, name, own, cuts)}; ${said}`;
  }
  const join = op === "join" && own !== undefined ? joinParts(misses, own) : null;
  if (join !== null) {
    if (join.inside) return `${label} adds nothing: it lies wholly inside ${orWords(join.inside.map(name))}`;
    const missed = orWords(join.apart.map(name));
    return join.joined.length > 0 ? `${label} joins ${listWords(join.joined.map(name))} but doesn't reach ${missed}` : `${label} adds nothing: it doesn't reach ${missed}`;
  }
  if (own !== undefined && misses.every((m) => m.tools.length === 1 && m.tools[0] === own)) {
    // An extrude whose own body is what misses (Cut: each target its own boolean; Join: into the first body picked).
    const targets = misses.map((m) => name(m.target));
    if (op === "join" && misses.every((m) => m.inside?.includes(own))) return `${label} adds nothing: it lies wholly inside ${orWords(targets)}`;
    if (op === "cut" && cuts.length > 0) return `${label} cuts ${listWords(cuts.map(name))} but doesn't reach ${orWords(targets)}`;
    return op === "cut" ? `${label} cuts nothing: it doesn't reach ${orWords(targets)}` : `${label} adds nothing: it doesn't reach ${orWords(targets)}`;
  }
  const parts = misses.map((m) => {
    const tools = m.tools.map(name);
    const one = tools.length === 1;
    return op === "cut" ? `${listWords(tools)} ${one ? "removes" : "remove"} nothing from ${name(m.target)}` : `${listWords(tools)} ${one ? "adds" : "add"} nothing to ${name(m.target)}`;
  });
  return `${label}: ${parts.join("; ")}`;
}
